import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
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
import { callGeminiGenerateContent } from './utils/gemini-client.util';

export const MAX_RECEIPT_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

export interface UploadedReceiptFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface ReceiptOcrItem {
  name: string;
  quantity: number;
  unitPrice: string;
  total: string;
}

export interface ReceiptOcrRawResult {
  merchant: string;
  amount: number;
  currency: string;
  date: string;
  categoryHint?: string | null;
  items?: Array<{
    name: string;
    quantity?: number;
    unitPrice: number;
  }>;
  provider: string;
  isFallback: boolean;
}

export interface ScanReceiptResponse {
  merchant: string;
  description: string;
  amount: string;
  currency: string;
  date: string;
  suggestedCategoryId: string | null;
  suggestedCategoryName: string;
  items: ReceiptOcrItem[];
  provider: string;
  isFallback: boolean;
  quota?: {
    used: number;
    max: number | null;
  };
}

@Injectable()
export class ReceiptOcrService {
  private readonly logger = new Logger(ReceiptOcrService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billingService: BillingService,
  ) {}

  async scanReceipt(
    userId: string,
    file?: UploadedReceiptFile,
    hintText?: string,
  ): Promise<ScanReceiptResponse> {
    // 1. Verificar cupo mensual ANTES de procesar (3/mes Gratis, ilimitado Pro)
    await this.billingService.assertCanScanReceipt(userId);

    // 2. Validar archivo e imagen real por magic bytes
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException(
        'Debés subir una imagen del ticket o factura',
      );
    }

    if (
      file.size > MAX_RECEIPT_IMAGE_BYTES ||
      file.buffer.length > MAX_RECEIPT_IMAGE_BYTES
    ) {
      throw new PayloadTooLargeException(
        'La imagen del ticket supera el límite máximo permitido de 15 MB',
      );
    }

    const detectedMime = this.validateImageMagicBytes(file.buffer);

    // 3. Reservar cupo atómicamente antes de invocar IA externa para evitar bypass por concurrencia
    const hasConfiguredAiProvider = this.hasConfiguredExternalProvider();
    let reservedQuota: { used: number; max: number | null } | null = null;

    if (hasConfiguredAiProvider) {
      reservedQuota = await this.billingService.consumeReceiptScan(userId);
    }

    let extracted: ReceiptOcrRawResult;
    try {
      extracted = await this.extractWithConfiguredProvider(
        file.buffer,
        detectedMime,
        file.originalname,
        hintText,
      );
    } catch (err) {
      if (reservedQuota && this.billingService.releaseReceiptScan) {
        await this.billingService.releaseReceiptScan(userId).catch(() => {});
      }
      throw err;
    }

    // Nunca descontar cupo Gratis si el resultado terminó siendo fallback ficticio de desarrollo
    if (extracted.isFallback && reservedQuota) {
      if (this.billingService.releaseReceiptScan) {
        await this.billingService.releaseReceiptScan(userId).catch(() => {});
      }
      reservedQuota = null;
    }

    // 4. Mapear categoría sugerida a una categoría real del usuario
    const categories: MatchableCategory[] = await this.prisma.category.findMany(
      {
        where: {
          isDeleted: false,
          type: 'EXPENSE',
          OR: [{ userId: null }, { userId }],
        },
        select: { id: true, name: true, type: true, userId: true },
      },
    );

    const matchedCategory = matchCategoryForText(
      extracted.merchant,
      'EXPENSE',
      categories,
      extracted.categoryHint,
    );

    // 5. Cupo final: solo consumir si fue una extracción real (nunca en fallback)
    const quota =
      reservedQuota ??
      (!extracted.isFallback
        ? await this.billingService.consumeReceiptScan(userId)
        : undefined);

    const normalizedCurrency = (
      SUPPORTED_CURRENCIES as readonly string[]
    ).includes(extracted.currency.toUpperCase())
      ? extracted.currency.toUpperCase()
      : 'ARS';

    const items: ReceiptOcrItem[] = (extracted.items ?? [])
      .filter((it) => it.name && it.unitPrice > 0)
      .slice(0, 50)
      .map((it) => {
        const qty =
          it.quantity && it.quantity > 0 ? +it.quantity.toFixed(2) : 1;
        const unit = +it.unitPrice.toFixed(2);
        const total = +(qty * unit).toFixed(2);
        return {
          name: sanitizeTextField(it.name, 120) || 'Ítem',
          quantity: qty,
          unitPrice: unit.toFixed(2),
          total: total.toFixed(2),
        };
      });

    const merchantClean =
      sanitizeTextField(extracted.merchant, 140) || 'Ticket escaneado';
    const parsedDate = parseFlexibleDate(extracted.date) ?? new Date();
    const safeAmount =
      extracted.amount > 0 ? extracted.amount.toFixed(2) : '0.00';

    return {
      merchant: merchantClean,
      description: merchantClean,
      amount: safeAmount,
      currency: normalizedCurrency,
      date: parsedDate.toISOString(),
      suggestedCategoryId: matchedCategory?.id ?? null,
      suggestedCategoryName: matchedCategory?.name ?? 'Otros',
      items,
      provider: extracted.provider,
      isFallback: extracted.isFallback,
      quota,
    };
  }

  async scanSampleReceipt(userId: string): Promise<ScanReceiptResponse> {
    if (process.env.NODE_ENV === 'production') {
      throw new NotFoundException('Endpoint solo disponible en desarrollo');
    }

    const candidates = [
      path.resolve(process.cwd(), '..', 'documentation', 'IMG_7265.jpeg'),
      path.resolve(process.cwd(), 'documentation', 'IMG_7265.jpeg'),
    ];
    const samplePath = candidates.find((p) => fs.existsSync(p));
    if (!samplePath) {
      throw new NotFoundException(
        'No se encontró la foto de prueba en documentation/IMG_7265.jpeg',
      );
    }

    const buffer = fs.readFileSync(samplePath);
    const sampleFile: UploadedReceiptFile = {
      originalname: 'IMG_7265.jpeg',
      mimetype: 'image/jpeg',
      size: buffer.length,
      buffer,
    };

    return this.scanReceipt(userId, sampleFile);
  }

  validateImageMagicBytes(buffer: Buffer): string {
    // JPEG: FF D8 FF
    if (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    ) {
      return 'image/jpeg';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png';
    }

    // WEBP: RIFF....WEBP
    if (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }

    // HEIC / HEIF: ....ftyp(heic|heix|hevc|mif1)
    if (
      buffer.length >= 12 &&
      buffer.subarray(4, 8).toString('ascii') === 'ftyp'
    ) {
      const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
      if (
        brand.startsWith('hei') ||
        brand.startsWith('hev') ||
        brand === 'mif1' ||
        brand === 'msf1'
      ) {
        return 'image/heic';
      }
    }

    throw new BadRequestException(
      'Imagen inválida. Subí una foto del ticket en formato JPG, PNG, WEBP o HEIC.',
    );
  }

  // ─── Providers desacoplados por env var ─────────────────────────────────────

  private hasConfiguredExternalProvider(): boolean {
    const provider = (process.env.RECEIPT_OCR_PROVIDER || 'mock')
      .toLowerCase()
      .trim();
    return Boolean(
      (provider === 'openai' && process.env.OPENAI_API_KEY?.trim()) ||
      (provider === 'gemini' && process.env.GEMINI_API_KEY?.trim()) ||
      (provider === 'http' && process.env.RECEIPT_OCR_ENDPOINT?.trim()),
    );
  }

  private async extractWithConfiguredProvider(
    buffer: Buffer,
    mimeType: string,
    fileName?: string,
    hintText?: string,
  ): Promise<ReceiptOcrRawResult> {
    const provider = (process.env.RECEIPT_OCR_PROVIDER || 'mock')
      .toLowerCase()
      .trim();
    const isProduction = process.env.NODE_ENV === 'production';

    if (provider === 'openai' && process.env.OPENAI_API_KEY?.trim()) {
      try {
        return await this.extractWithOpenAi(buffer, mimeType);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Error en OpenAI OCR: ${msg}`);
        if (isProduction) {
          throw new ServiceUnavailableException(
            'El servicio de escaneo de tickets no está disponible en este momento. Intentá nuevamente en unos minutos.',
          );
        }
      }
    }

    if (provider === 'gemini' && process.env.GEMINI_API_KEY?.trim()) {
      try {
        return await this.extractWithGemini(buffer, mimeType);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Error en Gemini OCR: ${msg}`);
        if (isProduction) {
          throw new ServiceUnavailableException(
            'El servicio de escaneo de tickets no está disponible en este momento. Intentá nuevamente en unos minutos.',
          );
        }
      }
    }

    if (provider === 'http' && process.env.RECEIPT_OCR_ENDPOINT?.trim()) {
      try {
        return await this.extractWithHttpEndpoint(buffer, mimeType);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Error en HTTP OCR: ${msg}`);
        if (isProduction) {
          throw new ServiceUnavailableException(
            'El servicio de escaneo de tickets no está disponible en este momento. Intentá nuevamente en unos minutos.',
          );
        }
      }
    }

    if (isProduction) {
      throw new ServiceUnavailableException(
        'El servicio de escaneo de tickets no está configurado en producción.',
      );
    }

    return this.buildDevelopmentFallback(fileName, hintText);
  }

  private async extractWithOpenAi(
    buffer: Buffer,
    mimeType: string,
  ): Promise<ReceiptOcrRawResult> {
    const apiKey = process.env.OPENAI_API_KEY!.trim();
    const model = process.env.OPENAI_OCR_MODEL?.trim() || 'gpt-4o-mini';
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Extrae los datos de este ticket o factura en JSON estricto con claves: merchant (nombre comercial limpio en español UTF-8, capitalización normal), amount (number total final pagado descontando ahorros/descuentos), currency (codigo ISO como ARS/USD/EUR), date (YYYY-MM-DD), categoryHint (string opcional: Comida, Servicios, Salidas, Otros), items (array opcional de { name, quantity, unitPrice }). Corregí errores de impresoras fiscales donde Ñ/ñ o tildes (á, é, í, ó, ú) aparecen como "?" o caracteres rotos (ej: "PA?UELOS" -> "Pañuelos"). Nunca devuelvas "?" ni símbolos rotos dentro de palabras.',
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Analizá este comprobante y devolvé solo el JSON.',
              },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenAI OCR respondió estado ${res.status}`);
    }

    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = payload.choices?.[0]?.message?.content;
    if (!rawContent) {
      throw new Error('OpenAI OCR devolvió una respuesta vacía');
    }

    return this.parseProviderJson(rawContent, 'openai');
  }

  private async extractWithGemini(
    buffer: Buffer,
    mimeType: string,
  ): Promise<ReceiptOcrRawResult> {
    const apiKey = process.env.GEMINI_API_KEY!.trim();
    const model =
      process.env.GEMINI_OCR_MODEL?.trim() || 'gemini-3.5-flash-lite';
    const rawContent = await callGeminiGenerateContent({
      apiKey,
      model,
      label: 'Gemini OCR',
      timeoutMs: 30_000,
      body: {
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: 'Analiza esta foto de ticket o factura (puede estar rotada). Extrae los datos en JSON estricto en español UTF-8 con las claves: merchant (nombre comercial limpio con capitalización normal, sin razón social larga), amount (numero total final pagado, descontando ahorros/descuentos), currency (codigo ISO como ARS, USD, EUR), date (YYYY-MM-DD), categoryHint (Comida, Servicios, Salidas u Otros), items (array de objetos { name, quantity, unitPrice } con cada producto positivo y nombre limpio en español con capitalización normal). IMPORTANTE: las impresoras fiscales suelen imprimir Ñ/ñ o vocales con tilde (á, é, í, ó, ú) como "?" o símbolos rotos (ej: "PA?UELOS" -> "Pañuelos"); corregí siempre esas palabras al español correcto en UTF-8 y nunca dejes "?" ni caracteres rotos en nombres.',
              },
              {
                inlineData: {
                  mimeType,
                  data: buffer.toString('base64'),
                },
              },
            ],
          },
        ],
        generationConfig: { responseMimeType: 'application/json' },
      },
    });

    return this.parseProviderJson(rawContent, 'gemini');
  }

  private async extractWithHttpEndpoint(
    buffer: Buffer,
    mimeType: string,
  ): Promise<ReceiptOcrRawResult> {
    const endpoint = process.env.RECEIPT_OCR_ENDPOINT!.trim();
    const apiKey = process.env.RECEIPT_OCR_API_KEY?.trim();

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        mimeType,
        imageBase64: buffer.toString('base64'),
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP OCR respondió estado ${res.status}`);
    }

    const rawText = await res.text();
    return this.parseProviderJson(rawText, 'http');
  }

  private parseProviderJson(
    rawJson: string,
    provider: string,
  ): ReceiptOcrRawResult {
    const cleaned = rawJson
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;

    const amount =
      parseLocalizedAmount(
        typeof parsed.amount === 'number' || typeof parsed.amount === 'string'
          ? parsed.amount
          : 0,
      ) ?? 0;

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items = rawItems
      .filter(
        (it): it is Record<string, unknown> =>
          Boolean(it) && typeof it === 'object',
      )
      .map((it) => ({
        name: typeof it.name === 'string' ? it.name : 'Ítem',
        quantity: typeof it.quantity === 'number' ? it.quantity : 1,
        unitPrice:
          parseLocalizedAmount(
            typeof it.unitPrice === 'number' || typeof it.unitPrice === 'string'
              ? it.unitPrice
              : 0,
          ) ?? 0,
      }))
      .filter((it) => it.unitPrice > 0);

    return {
      merchant:
        typeof parsed.merchant === 'string' && parsed.merchant.trim()
          ? parsed.merchant.trim()
          : 'Comercio',
      amount: Math.abs(amount),
      currency:
        typeof parsed.currency === 'string' && parsed.currency.trim()
          ? parsed.currency.trim().toUpperCase()
          : 'ARS',
      date:
        typeof parsed.date === 'string' && parsed.date.trim()
          ? parsed.date.trim()
          : new Date().toISOString().slice(0, 10),
      categoryHint:
        typeof parsed.categoryHint === 'string' ? parsed.categoryHint : null,
      items,
      provider,
      isFallback: false,
    };
  }

  private buildDevelopmentFallback(
    fileName?: string,
    hintText?: string,
  ): ReceiptOcrRawResult {
    const combined = `${hintText ?? ''} ${fileName ?? ''}`.trim();
    const amountMatch = /(?:total|monto|importe|\$)\s*:?\s*(\d[\d.,]*)/i.exec(
      combined,
    );
    const parsedHintAmount = amountMatch
      ? parseLocalizedAmount(amountMatch[1])
      : null;

    const dateMatch = /(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})/.exec(
      combined,
    );
    const date = dateMatch
      ? dateMatch[1]
      : new Date().toISOString().slice(0, 10);

    const amount =
      parsedHintAmount && parsedHintAmount > 0 ? parsedHintAmount : 12450;

    const baseMerchant =
      hintText && hintText.trim().length > 0
        ? sanitizeTextField(hintText.split(/\n/)[0], 80)
        : 'Supermercado';

    return {
      merchant: baseMerchant || 'Ticket escaneado',
      amount,
      currency: 'ARS',
      date,
      categoryHint: 'Comida',
      items:
        amount === 12450
          ? [
              { name: 'Producto 1', quantity: 1, unitPrice: 7450 },
              { name: 'Producto 2', quantity: 1, unitPrice: 5000 },
            ]
          : [],
      provider: 'dev-fallback',
      isFallback: true,
    };
  }
}
