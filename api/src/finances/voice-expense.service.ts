import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  PayloadTooLargeException,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillingService } from 'src/billing/billing.service';
import { SUPPORTED_CURRENCIES } from 'src/users/user-preferences.constants';
import {
  MatchableCategory,
  matchCategoryForText,
  parseFlexibleDate,
  parseLocalizedAmount,
  sanitizeTextField,
} from './utils/category-matcher.util';

export const MAX_VOICE_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/m4a',
  'audio/x-m4a',
  'audio/mp4',
  'audio/aac',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/3gpp',
  'application/octet-stream',
]);

export interface UploadedVoiceFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface ParsedVoiceExpenseDraft {
  transcript: string;
  description: string;
  amount: string;
  currency: string;
  type: 'EXPENSE' | 'INCOME';
  date: string;
  suggestedCategoryId: string | null;
  suggestedCategoryName: string;
  provider: string;
  isFallback: boolean;
  quota?: {
    used: number;
    max: number | null;
  };
}

interface RawVoiceExtraction {
  transcript: string;
  description: string;
  amount: number;
  currency: string;
  type: 'EXPENSE' | 'INCOME';
  date: string;
  categoryHint?: string | null;
  provider: string;
  isFallback: boolean;
}

@Injectable()
export class VoiceExpenseService {
  private readonly logger = new Logger(VoiceExpenseService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly billingService?: BillingService,
  ) {}

  async parseVoiceExpense(
    userId: string,
    file?: UploadedVoiceFile,
    transcriptHint?: string,
  ): Promise<ParsedVoiceExpenseDraft> {
    // 1. Verificar cupo mensual ANTES de procesar (3/mes Gratis, ilimitado Pro)
    if (this.billingService) {
      await this.billingService.assertCanParseVoice(userId);
    }

    const cleanHint = transcriptHint?.trim();

    if ((!file || !file.buffer || file.buffer.length === 0) && !cleanHint) {
      throw new BadRequestException(
        'Debés enviar un audio grabado o un texto dictado para interpretar el gasto',
      );
    }

    if (file && file.buffer) {
      if (
        file.size > MAX_VOICE_AUDIO_BYTES ||
        file.buffer.length > MAX_VOICE_AUDIO_BYTES
      ) {
        throw new PayloadTooLargeException(
          'El audio supera el límite máximo permitido de 10 MB',
        );
      }

      const normalizedMime = (file.mimetype || '').toLowerCase().split(';')[0];
      if (normalizedMime && !ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
        throw new BadRequestException(
          'Formato de audio no soportado. Grabá en m4a, mp4, wav, webm o mp3.',
        );
      }
    }

    let extracted: RawVoiceExtraction;
    if (cleanHint && (!file || !file.buffer || file.buffer.length === 0)) {
      extracted = this.parseTranscriptLocally(cleanHint, 'local-parser', false);
    } else {
      extracted = await this.extractFromAudioWithConfiguredProvider(
        file as UploadedVoiceFile,
        cleanHint,
      );
    }

    const categories: MatchableCategory[] = await this.prisma.category.findMany(
      {
        where: {
          isDeleted: false,
          type: extracted.type,
          OR: [{ userId: null }, { userId }],
        },
        select: { id: true, name: true, type: true, userId: true },
      },
    );

    const matchedCategory = matchCategoryForText(
      `${extracted.description} ${extracted.transcript}`,
      extracted.type,
      categories,
      extracted.categoryHint,
    );

    const normalizedCurrency = (
      SUPPORTED_CURRENCIES as readonly string[]
    ).includes(extracted.currency.toUpperCase())
      ? extracted.currency.toUpperCase()
      : 'ARS';

    const parsedDate = parseFlexibleDate(extracted.date) ?? new Date();
    const safeAmount =
      extracted.amount > 0 ? extracted.amount.toFixed(2) : '0.00';

    const quota = this.billingService
      ? await this.billingService.consumeVoiceParse(userId)
      : undefined;

    return {
      transcript: sanitizeTextField(extracted.transcript, 300) || '',
      description:
        sanitizeTextField(extracted.description, 120) || 'Gasto por voz',
      amount: safeAmount,
      currency: normalizedCurrency,
      type: extracted.type,
      date: parsedDate.toISOString(),
      suggestedCategoryId: matchedCategory?.id ?? null,
      suggestedCategoryName: matchedCategory?.name ?? 'Otros',
      provider: extracted.provider,
      isFallback: extracted.isFallback,
      ...(quota ? { quota } : {}),
    };
  }

  /**
   * Parser determinístico local para frases naturales en español (e inglés básico).
   * Ej: "Gasté 18500 pesos en supermercado Coto ayer", "Pagué 25 dólares en Uber", "Cobré 850 mil de sueldo".
   */
  parseTranscriptLocally(
    transcript: string,
    provider = 'local-parser',
    isFallback = false,
  ): RawVoiceExtraction {
    const clean = transcript.replace(/\s+/g, ' ').trim();
    const lower = clean
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    // 1. Detectar tipo (INCOME vs EXPENSE)
    const isIncome =
      /\b(cobre|ingrese|ingreso|sueldo|salario|me pagaron|recibi|venta|honorarios|aguinaldo|reintegro)\b/.test(
        lower,
      );
    const type: 'EXPENSE' | 'INCOME' = isIncome ? 'INCOME' : 'EXPENSE';

    // 2. Detectar moneda
    let currency = 'ARS';
    if (/\b(dolares|dolar|usd|us\$|u\$s|bucks|dollars?)\b/.test(lower)) {
      currency = 'USD';
    } else if (/\b(euros?|eur|€)\b/.test(lower)) {
      currency = 'EUR';
    } else if (/\b(reales|real|brl|r\$)\b/.test(lower)) {
      currency = 'BRL';
    }

    // 3. Detectar fecha relativa
    const date = new Date();
    if (/\banteayer\b/.test(lower)) {
      date.setDate(date.getDate() - 2);
    } else if (/\bayer\b/.test(lower)) {
      date.setDate(date.getDate() - 1);
    }

    // 4. Detectar monto (soporta "15 mil", "15k", "18.500,50", "12500", "$4.500")
    let amount = 0;
    const milMatch = lower.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:mil\b|k\b)/i);
    if (milMatch) {
      const base = parseFloat(milMatch[1].replace(',', '.'));
      if (Number.isFinite(base) && base > 0) {
        amount = +(base * 1000).toFixed(2);
      }
    } else {
      const amountMatch = clean.match(
        /(?:\$|US\$|U\$S|R\$|€)?\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/,
      );
      if (amountMatch) {
        const parsed = parseLocalizedAmount(amountMatch[1]);
        if (parsed && parsed > 0) {
          amount = parsed;
        }
      }
    }

    // 5. Extraer descripción limpia removiendo verbos de inicio, montos, monedas y fechas
    let desc = clean
      .replace(
        /^(hola\s+)?(anota|anotá|registra|registrá|carga|cargá|agrega|agregá|gaste|gasté|pague|pagué|compre|compré|cobre|cobré|recibi|recibí|ingrese|ingresé|me\s+pagaron)\b/i,
        '',
      )
      .replace(
        /(?:\$|US\$|U\$S|R\$|€)?\s*\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?/g,
        '',
      )
      .replace(
        /(?:\$|US\$|U\$S|R\$|€)?\s*\d+(?:[.,]\d{1,2})?\s*(?:mil\b|k\b)?/gi,
        '',
      )
      .replace(
        /\b(pesos?|ars|d[oó]lares?|usd|euros?|eur|reales|brl|hoy|ayer|anteayer)\b/gi,
        '',
      )
      .replace(
        /\b(un|una|el|la|los|las|en|de|del|por|para|con|al)\b/gi,
        (m, _g, offset) => (offset < 4 ? '' : m),
      )
      .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')
      .replace(/^(en|de|del|por|para)\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (desc.length > 0) {
      desc = desc.charAt(0).toUpperCase() + desc.slice(1);
    } else {
      desc = isIncome ? 'Ingreso por voz' : 'Gasto por voz';
    }

    return {
      transcript: clean,
      description: desc,
      amount,
      currency,
      type,
      date: date.toISOString(),
      categoryHint: desc,
      provider,
      isFallback,
    };
  }

  private resolveProvider(): 'gemini' | 'openai' | 'fallback' {
    const explicit = process.env.VOICE_PROVIDER?.trim().toLowerCase();
    if (
      explicit === 'gemini' ||
      explicit === 'openai' ||
      explicit === 'fallback'
    ) {
      return explicit;
    }
    if (process.env.GEMINI_API_KEY?.trim()) return 'gemini';
    if (process.env.OPENAI_API_KEY?.trim()) return 'openai';
    return 'fallback';
  }

  private async extractFromAudioWithConfiguredProvider(
    file: UploadedVoiceFile,
    transcriptHint?: string,
  ): Promise<RawVoiceExtraction> {
    const provider = this.resolveProvider();

    if (provider === 'gemini' && process.env.GEMINI_API_KEY?.trim()) {
      try {
        return await this.extractWithGeminiAudio(file);
      } catch (err) {
        this.logger.warn(
          `Fallo proveedor Gemini Voice, usando fallback seguro: ${(err as Error).message}`,
        );
      }
    }

    if (provider === 'openai' && process.env.OPENAI_API_KEY?.trim()) {
      try {
        return await this.extractWithOpenAiWhisper(file);
      } catch (err) {
        this.logger.warn(
          `Fallo proveedor OpenAI Whisper, usando fallback seguro: ${(err as Error).message}`,
        );
      }
    }

    if (transcriptHint) {
      return this.parseTranscriptLocally(transcriptHint, 'fallback', true);
    }

    return this.buildSafeDevelopmentFallback();
  }

  private async extractWithGeminiAudio(
    file: UploadedVoiceFile,
  ): Promise<RawVoiceExtraction> {
    const apiKey = process.env.GEMINI_API_KEY!.trim();
    const model =
      process.env.GEMINI_VOICE_MODEL?.trim() ||
      process.env.GEMINI_OCR_MODEL?.trim() ||
      'gemini-3.5-flash-lite';
    const mimeType =
      file.mimetype && file.mimetype !== 'application/octet-stream'
        ? file.mimetype.split(';')[0]
        : 'audio/mp4';

    const prompt = [
      'Transcribí el audio en español sobre un gasto o ingreso personal y devolvé SOLO un JSON válido sin markdown:',
      '{"transcript":"texto completo","description":"nombre corto del comercio o concepto","amount":1234.50,"currency":"ARS","type":"EXPENSE","date":"YYYY-MM-DD","categoryHint":"Supermercado"}',
      'Reglas: amount numérico positivo; currency en ISO 4217 (ARS por defecto); type es EXPENSE o INCOME; date hoy si no menciona fecha.',
    ].join('\n');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: mimeType,
                  data: file.buffer.toString('base64'),
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini Audio respondió HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const rawText =
      payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '';

    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Gemini Audio no devolvió JSON parseable');
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      transcript?: string;
      description?: string;
      amount?: number | string;
      currency?: string;
      type?: string;
      date?: string;
      categoryHint?: string;
    };

    const transcript =
      typeof parsed.transcript === 'string' && parsed.transcript.trim()
        ? parsed.transcript.trim()
        : parsed.description || '';
    const numericAmount =
      typeof parsed.amount === 'number'
        ? parsed.amount
        : (parseLocalizedAmount(String(parsed.amount ?? '')) ?? 0);

    // Si Gemini no extrajo monto pero sí transcribió, completar con parser local
    if (numericAmount <= 0 && transcript) {
      return this.parseTranscriptLocally(transcript, 'gemini-hybrid', false);
    }

    return {
      transcript,
      description: parsed.description?.trim() || 'Gasto por voz',
      amount: numericAmount,
      currency: (parsed.currency || 'ARS').toUpperCase(),
      type: parsed.type === 'INCOME' ? 'INCOME' : 'EXPENSE',
      date: parsed.date || new Date().toISOString(),
      categoryHint: parsed.categoryHint ?? parsed.description ?? null,
      provider: 'gemini',
      isFallback: false,
    };
  }

  private async extractWithOpenAiWhisper(
    file: UploadedVoiceFile,
  ): Promise<RawVoiceExtraction> {
    const apiKey = process.env.OPENAI_API_KEY!.trim();
    const form = new FormData();
    const blob = new Blob([new Uint8Array(file.buffer)], {
      type: file.mimetype || 'audio/mp4',
    });
    form.append('file', blob, file.originalname || 'voice-expense.m4a');
    form.append('model', process.env.OPENAI_VOICE_MODEL?.trim() || 'whisper-1');
    form.append('language', 'es');

    const response = await fetch(
      'https://api.openai.com/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      },
    );

    if (!response.ok) {
      throw new Error(`OpenAI Whisper respondió HTTP ${response.status}`);
    }

    const data = (await response.json()) as { text?: string };
    const transcript = data.text?.trim();
    if (!transcript) {
      throw new Error('OpenAI Whisper devolvió transcripción vacía');
    }

    return this.parseTranscriptLocally(transcript, 'openai-whisper', false);
  }

  private buildSafeDevelopmentFallback(): RawVoiceExtraction {
    const sampleTranscript = 'Gasté 12500 pesos en supermercado';
    return this.parseTranscriptLocally(sampleTranscript, 'fallback', true);
  }
}
