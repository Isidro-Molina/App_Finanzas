import {
  BadRequestException,
  Injectable,
  Logger,
  PayloadTooLargeException,
} from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { PDFParse } from 'pdf-parse';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillingService } from 'src/billing/billing.service';
import { getTzMonthKey } from 'src/common/utils/date-tz.util';
import { BudgetsService } from './budgets.service';
import { ExchangeRatesService } from './exchange-rates.service';
import { ConfirmImportDto } from './dto/import-transactions.dto';
import {
  MatchableCategory,
  matchCategoryForText,
  normalizeSearchText,
  parseFlexibleDate,
  parseLocalizedAmount,
  sanitizeTextField,
} from './utils/category-matcher.util';
import { SUPPORTED_CURRENCIES } from 'src/users/user-preferences.constants';

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PREVIEW_ROWS = 300;

export interface UploadedImportFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface ImportPreviewItem {
  tempId: string;
  date: string; // ISO date
  description: string;
  amount: string; // positive decimal string "1234.50"
  currency: string;
  type: TransactionType;
  suggestedCategoryId: string | null;
  suggestedCategoryName: string;
  isDuplicate: boolean;
  duplicateReason: string | null;
}

export interface ImportPreviewResponse {
  format: 'PDF' | 'CSV';
  fileName: string;
  totalDetected: number;
  duplicatesCount: number;
  items: ImportPreviewItem[];
}

interface RawParsedMovement {
  date: Date;
  description: string;
  amount: number;
  currency: string;
  type: TransactionType;
  categoryHint?: string | null;
}

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const FORBIDDEN_BINARY_PREFIXES: Buffer[] = [
  Buffer.from([0x89, 0x50, 0x4e, 0x47]), // PNG
  Buffer.from([0xff, 0xd8, 0xff]), // JPEG
  Buffer.from([0x50, 0x4b, 0x03, 0x04]), // ZIP / DOCX / XLSX
  Buffer.from([0x4d, 0x5a]), // MZ / EXE / DLL
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF
  Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), // Mach-O
];

@Injectable()
export class ImportService {
  private readonly logger = new Logger(ImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billingService: BillingService,
    private readonly budgetsService: BudgetsService,
    private readonly exchangeRatesService?: ExchangeRatesService,
  ) {}

  async preview(
    userId: string,
    file?: UploadedImportFile,
  ): Promise<ImportPreviewResponse> {
    await this.billingService.assertCanImportStatements(userId);

    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException(
        'Debés subir un archivo PDF o CSV de resumen bancario',
      );
    }

    if (
      file.size > MAX_IMPORT_FILE_BYTES ||
      file.buffer.length > MAX_IMPORT_FILE_BYTES
    ) {
      throw new PayloadTooLargeException(
        'El archivo supera el límite máximo permitido de 5 MB',
      );
    }

    const format = this.detectAndValidateFormat(file);
    const rawMovements =
      format === 'PDF'
        ? await this.extractFromPdf(file.buffer)
        : this.extractFromCsv(file.buffer);

    if (rawMovements.length === 0) {
      throw new BadRequestException(
        'No pudimos detectar movimientos válidos en el archivo. Verificá que sea un resumen bancario con fechas y montos legibles.',
      );
    }

    const boundedMovements = rawMovements.slice(0, MAX_PREVIEW_ROWS);

    const categories: MatchableCategory[] = await this.prisma.category.findMany(
      {
        where: {
          isDeleted: false,
          OR: [{ userId: null }, { userId }],
        },
        select: { id: true, name: true, type: true, userId: true },
      },
    );

    const dates = boundedMovements.map((m) => m.date.getTime());
    const minDate = new Date(Math.min(...dates) - 24 * 60 * 60 * 1000);
    const maxDate = new Date(Math.max(...dates) + 24 * 60 * 60 * 1000);

    const existingTransactions = await this.prisma.transaction.findMany({
      where: {
        userId,
        date: { gte: minDate, lte: maxDate },
      },
      select: {
        id: true,
        date: true,
        amount: true,
        originalAmount: true,
        type: true,
        description: true,
        categoryId: true,
        category: { select: { id: true, name: true } },
      },
    });

    const existingBySignature = new Map<
      string,
      { categoryId: string; categoryName: string }
    >();
    for (const tx of existingTransactions) {
      const dayKey = this.toDayKey(tx.date);
      const amtKey = Math.abs(Number(tx.amount)).toFixed(2);
      const catInfo = {
        categoryId: tx.category?.id ?? tx.categoryId,
        categoryName: tx.category?.name ?? 'Sin categoría',
      };
      existingBySignature.set(`${dayKey}|${amtKey}|${tx.type}`, catInfo);
      if (tx.originalAmount != null) {
        const origKey = Math.abs(Number(tx.originalAmount)).toFixed(2);
        existingBySignature.set(`${dayKey}|${origKey}|${tx.type}`, catInfo);
      }
    }

    const seenInFile = new Set<string>();
    let duplicatesCount = 0;

    const items: ImportPreviewItem[] = boundedMovements.map((mov, index) => {
      const dayKey = this.toDayKey(mov.date);
      const amountStr = mov.amount.toFixed(2);
      const signature = `${dayKey}|${amountStr}|${mov.type}`;
      const fileSignature = `${signature}|${normalizeSearchText(mov.description)}`;

      const existingMatch = existingBySignature.get(signature);
      let isDuplicate = false;
      let duplicateReason: string | null = null;

      if (existingMatch) {
        isDuplicate = true;
        duplicateReason = 'Ya existe un movimiento con la misma fecha y monto';
      } else if (seenInFile.has(fileSignature)) {
        isDuplicate = true;
        duplicateReason = 'Movimiento repetido dentro del mismo archivo';
      }

      const matchedCategory = matchCategoryForText(
        mov.description,
        mov.type,
        categories,
        mov.categoryHint ?? existingMatch?.categoryName,
      );

      seenInFile.add(fileSignature);
      if (isDuplicate) duplicatesCount += 1;

      return {
        tempId: `imp-${index + 1}`,
        date: mov.date.toISOString(),
        description: mov.description,
        amount: amountStr,
        currency: mov.currency,
        type: mov.type,
        suggestedCategoryId:
          matchedCategory?.id ?? existingMatch?.categoryId ?? null,
        suggestedCategoryName:
          matchedCategory?.name ??
          existingMatch?.categoryName ??
          'Sin categoría',
        isDuplicate,
        duplicateReason,
      };
    });

    return {
      format,
      fileName: sanitizeTextField(
        this.decodeFileName(file.originalname || 'resumen'),
        120,
      ),
      totalDetected: items.length,
      duplicatesCount,
      items,
    };
  }

  async confirm(userId: string, dto: ConfirmImportDto) {
    await this.billingService.assertCanImportStatements(userId);

    const uniqueCategoryIds = Array.from(
      new Set(dto.items.map((item) => item.categoryId)),
    );

    const categories = await this.prisma.category.findMany({
      where: {
        id: { in: uniqueCategoryIds },
        isDeleted: false,
        OR: [{ userId: null }, { userId }],
      },
      select: { id: true, type: true },
    });

    const categoryMap = new Map(categories.map((c) => [c.id, c]));

    for (const item of dto.items) {
      const cat = categoryMap.get(item.categoryId);
      if (!cat) {
        throw new BadRequestException(
          `Categoría no encontrada o no disponible (${item.categoryId})`,
        );
      }
      if (cat.type !== item.type) {
        throw new BadRequestException(
          `El tipo de movimiento (${item.type}) no coincide con la categoría seleccionada`,
        );
      }
    }

    let liveRates: Array<{
      rateType: string;
      currency: string;
      sell: number;
    }> = [];
    const hasForeignItems = dto.items.some(
      (i) => (i.currency || 'ARS').toUpperCase() !== 'ARS',
    );
    if (hasForeignItems && this.exchangeRatesService) {
      try {
        const fetched = await this.exchangeRatesService.getRates();
        liveRates = fetched.rates;
      } catch {
        // Fallback 1:1 si no hay cotización en vivo
      }
    }

    const rowsToInsert: Array<{
      userId: string;
      amount: string;
      currency: string;
      originalAmount: string | null;
      exchangeRate: string | null;
      rateType: string | null;
      type: TransactionType;
      categoryId: string;
      description: string;
      date: Date;
    }> = [];

    for (const item of dto.items) {
      const cleanDesc =
        sanitizeTextField(item.description, 200) || 'Movimiento importado';
      const txDate = new Date(item.date);
      if (isNaN(txDate.getTime())) {
        throw new BadRequestException(
          `Fecha inválida en movimiento: ${item.date}`,
        );
      }

      const currency = (item.currency || 'ARS').toUpperCase();
      const isForeign = currency !== 'ARS';

      let amountArs = item.amount;
      let originalAmount = isForeign ? (item.originalAmount ?? null) : null;
      let exchangeRate = isForeign ? (item.exchangeRate ?? null) : null;
      let rateType = isForeign ? (item.rateType ?? null) : null;

      if (isForeign && !originalAmount) {
        const foreignNum = parseFloat(item.amount);
        const matchedRate =
          currency === 'USD'
            ? (liveRates.find((r) => r.rateType === 'TARJETA') ??
              liveRates.find((r) => r.currency === 'USD'))
            : liveRates.find((r) => r.currency === currency);
        if (
          !matchedRate ||
          !Number.isFinite(matchedRate.sell) ||
          matchedRate.sell <= 0
        ) {
          throw new BadRequestException(
            `No se pudo obtener una cotización válida para convertir ${currency} a ARS. Reintentá en unos segundos.`,
          );
        }
        const sellRate = matchedRate.sell;
        originalAmount = foreignNum.toFixed(2);
        exchangeRate = sellRate.toFixed(2);
        rateType =
          matchedRate.rateType ?? (currency === 'USD' ? 'TARJETA' : currency);
        amountArs = (foreignNum * sellRate).toFixed(2);
      }

      const parsedAmountArs = parseFloat(amountArs);
      if (
        !Number.isFinite(parsedAmountArs) ||
        parsedAmountArs <= 0 ||
        parsedAmountArs > 9999999999.99
      ) {
        throw new BadRequestException(
          `El monto convertido en ARS para "${cleanDesc}" supera el máximo permitido (9.999.999.999,99).`,
        );
      }

      rowsToInsert.push({
        userId,
        amount: amountArs,
        currency,
        originalAmount,
        exchangeRate,
        rateType,
        type: item.type,
        categoryId: item.categoryId,
        description: cleanDesc,
        date: txDate,
      });
    }

    const insertResult = await this.prisma.transaction.createMany({
      data: rowsToInsert,
    });

    // Verificar alertas de presupuesto por cada (categoría, mes, año) afectado
    const budgetCheckKeys = new Map<
      string,
      { categoryId: string; date: Date }
    >();
    for (const row of rowsToInsert) {
      if (row.type !== 'EXPENSE') continue;
      const key = `${row.categoryId}|${getTzMonthKey(row.date)}`;
      if (!budgetCheckKeys.has(key)) {
        budgetCheckKeys.set(key, {
          categoryId: row.categoryId,
          date: row.date,
        });
      }
    }

    await Promise.all(
      Array.from(budgetCheckKeys.values()).map((entry) =>
        this.budgetsService.checkAndNotifyBudgetAlert(
          userId,
          entry.categoryId,
          entry.date,
        ),
      ),
    );

    return {
      importedCount: insertResult.count,
    };
  }

  // ─── Validación de Magic Bytes ──────────────────────────────────────────────

  detectAndValidateFormat(file: UploadedImportFile): 'PDF' | 'CSV' {
    const buf = file.buffer;
    const ext = (file.originalname || '').toLowerCase().trim();
    const mime = (file.mimetype || '').toLowerCase().trim();

    const startsWithPdf =
      buf.length >= PDF_MAGIC.length &&
      buf.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);

    if (startsWithPdf) {
      if (ext.endsWith('.csv')) {
        throw new BadRequestException(
          'El archivo tiene extensión CSV pero su contenido binario es un PDF',
        );
      }
      return 'PDF';
    }

    // Si dice ser PDF pero no empieza con %PDF- -> rechazar
    if (ext.endsWith('.pdf') || mime === 'application/pdf') {
      throw new BadRequestException(
        'Archivo PDF inválido o dañado (encabezado %PDF- no detectado)',
      );
    }

    // Rechazar binarios prohibidos (imágenes, ejecutables, zips)
    for (const prefix of FORBIDDEN_BINARY_PREFIXES) {
      if (
        buf.length >= prefix.length &&
        buf.subarray(0, prefix.length).equals(prefix)
      ) {
        throw new BadRequestException(
          'Formato de archivo no soportado. Solo se admiten archivos PDF o CSV.',
        );
      }
    }

    // Rechazar bytes NUL (binario disfrazado de CSV)
    if (buf.includes(0x00)) {
      throw new BadRequestException(
        'El archivo contiene datos binarios no válidos para un CSV UTF-8',
      );
    }

    // Validar que sea texto UTF-8 válido
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      throw new BadRequestException(
        'El archivo CSV debe estar codificado en UTF-8 válido',
      );
    }

    const isAllowedCsvExtOrMime =
      ext.endsWith('.csv') ||
      ext.endsWith('.txt') ||
      mime.includes('csv') ||
      mime === 'text/plain' ||
      mime === 'application/vnd.ms-excel' ||
      mime === 'application/octet-stream' ||
      mime === '';

    if (!isAllowedCsvExtOrMime) {
      throw new BadRequestException(
        'Solo se admiten resúmenes en formato PDF o CSV',
      );
    }

    return 'CSV';
  }

  // ─── Extracción de PDF ──────────────────────────────────────────────────────

  private async extractFromPdf(buffer: Buffer): Promise<RawParsedMovement[]> {
    let text = '';
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      text = result?.text ?? '';
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`No se pudo parsear el PDF: ${msg}`);
      throw new BadRequestException(
        'No se pudo leer el contenido del PDF. Verificá que no esté protegido con contraseña ni sea solo una imagen escaneada.',
      );
    } finally {
      await parser.destroy().catch(() => {});
    }

    return this.parseStatementLines(text);
  }

  parseStatementLines(text: string): RawParsedMovement[] {
    const movements: RawParsedMovement[] = [];
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l.length >= 6);

    // Captura líneas del estilo:
    // "12/08/2026 CARREFOUR EXPRESS $ 15.230,50"
    // "05/08 MERPAGO*PEDIDOSYA -8.400,00"
    // "2026-08-10 SPOTIFY USD 9.99"
    const lineRegex =
      /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)\s+(.+?)\s+((?:(?:ARS|USD|EUR|BRL|US\$|U\$S|\$)\s*)?[+-]?\s*\d[\d.,]*(?:[.,]\d{1,2})?-?)$/i;

    for (const line of lines) {
      const lower = normalizeSearchText(line);
      if (
        lower.includes('saldo anterior') ||
        lower.includes('saldo actual') ||
        lower.includes('total a pagar') ||
        lower.includes('total consumos') ||
        lower.includes('pago minimo') ||
        lower.includes('limite de compra') ||
        lower.includes('su pago en') ||
        lower.includes('pago de resumen')
      ) {
        continue;
      }

      const match = lineRegex.exec(line);
      if (!match) continue;

      const [, rawDate, rawDesc, rawAmountPart] = match;
      const date = parseFlexibleDate(rawDate);
      if (!date) continue;

      const parsedAmount = parseLocalizedAmount(rawAmountPart);
      if (parsedAmount === null || Math.abs(parsedAmount) <= 0) continue;

      const currency = this.detectCurrencyInText(`${rawDesc} ${rawAmountPart}`);
      const description = this.cleanPdfDescription(rawDesc);
      if (!description || description.length < 2) continue;

      // En resúmenes bancarios los débitos suelen llevar signo "-"; solo clasificar como INCOME
      // ante devoluciones/reintegros explícitos, keywords de ingreso o signo "+" explícito.
      const isCreditCardRefund =
        lower.includes('dev.imp') ||
        lower.includes('devolucion') ||
        lower.includes('reintegro') ||
        lower.includes('nota de credito') ||
        lower.includes('bonificacion');
      const isIncome =
        isCreditCardRefund ||
        this.looksLikeIncome(description) ||
        rawAmountPart.trim().startsWith('+');

      movements.push({
        date,
        description,
        amount: +Math.abs(parsedAmount).toFixed(2),
        currency,
        type: isIncome ? 'INCOME' : 'EXPENSE',
      });
    }

    return movements;
  }

  private cleanPdfDescription(rawDesc: string): string {
    let text = rawDesc.trim();
    text = text.replace(/^(?:[*KF])\s+/i, '');
    text = text.replace(/\s+\d{6}\s*$/, '');
    text = text.replace(/(?:USD|EUR|BRL)\s*\d[\d.,]*\s*$/i, '');
    text = text.replace(/\s+[A-Za-z0-9]{7,12}\*?$/i, (m) =>
      /[0-9]/.test(m) && /[A-Za-z]/.test(m) ? '' : m,
    );
    text = text.replace(/\*+$/, '').trim();
    return sanitizeTextField(text, 200);
  }

  // ─── Extracción de CSV ──────────────────────────────────────────────────────

  extractFromCsv(buffer: Buffer): RawParsedMovement[] {
    const rawText = buffer.toString('utf-8').replace(/^\uFEFF/, '');
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) return [];

    const delimiter = this.detectCsvDelimiter(lines[0]);
    const rows = lines.map((line) => this.splitCsvLine(line, delimiter));

    // Detectar fila de encabezados si la primera fila contiene palabras clave
    const firstRowNorm = rows[0].map((c) => normalizeSearchText(c));
    const hasHeader = firstRowNorm.some(
      (c) =>
        c.includes('fecha') ||
        c.includes('date') ||
        c.includes('monto') ||
        c.includes('importe') ||
        c.includes('amount') ||
        c.includes('descripcion') ||
        c.includes('concepto') ||
        c.includes('detalle'),
    );

    let dateCol = 0;
    let descCol = 1;
    let amountCol = 2;
    let debitCol = -1;
    let creditCol = -1;
    let typeCol = -1;
    let currencyCol = -1;
    let categoryCol = -1;
    let startIndex = 0;

    if (hasHeader) {
      startIndex = 1;
      dateCol = firstRowNorm.findIndex(
        (c) => c.includes('fecha') || c === 'date',
      );
      descCol = firstRowNorm.findIndex(
        (c) =>
          c.includes('descripcion') ||
          c.includes('concepto') ||
          c.includes('detalle') ||
          c.includes('comercio') ||
          c.includes('merchant') ||
          c.includes('description'),
      );
      amountCol = firstRowNorm.findIndex(
        (c) =>
          c.includes('monto') ||
          c.includes('importe') ||
          c.includes('amount') ||
          c.includes('valor'),
      );
      debitCol = firstRowNorm.findIndex(
        (c) => c.includes('debito') || c.includes('egreso') || c === 'debit',
      );
      creditCol = firstRowNorm.findIndex(
        (c) => c.includes('credito') || c.includes('ingreso') || c === 'credit',
      );
      typeCol = firstRowNorm.findIndex(
        (c) => c === 'tipo' || c === 'type' || c.includes('movimiento'),
      );
      currencyCol = firstRowNorm.findIndex(
        (c) => c.includes('moneda') || c === 'currency',
      );
      categoryCol = firstRowNorm.findIndex(
        (c) => c.includes('categoria') || c === 'category',
      );

      if (dateCol < 0) dateCol = 0;
      if (descCol < 0) descCol = Math.min(1, rows[0].length - 1);
      if (amountCol < 0 && debitCol < 0 && creditCol < 0) {
        amountCol = Math.min(2, rows[0].length - 1);
      }
    }

    const movements: RawParsedMovement[] = [];

    for (let i = startIndex; i < rows.length; i++) {
      const cols = rows[i];
      if (cols.length < 2) continue;

      const rawDate = cols[dateCol] ?? '';
      const date = parseFlexibleDate(rawDate);
      if (!date) continue;

      const rawCategory = categoryCol >= 0 ? (cols[categoryCol] ?? '') : '';
      const categoryHint = rawCategory
        ? sanitizeTextField(rawCategory, 60)
        : null;

      const rawDesc = cols[descCol] ?? '';
      const description = sanitizeTextField(rawDesc, 200) || categoryHint || '';
      if (!description) continue;

      let signedAmount: number | null = null;
      let explicitType: TransactionType | null = null;

      if (debitCol >= 0 || creditCol >= 0) {
        const debitVal =
          debitCol >= 0 ? parseLocalizedAmount(cols[debitCol] ?? '') : null;
        const creditVal =
          creditCol >= 0 ? parseLocalizedAmount(cols[creditCol] ?? '') : null;
        if (debitVal !== null && Math.abs(debitVal) > 0) {
          signedAmount = -Math.abs(debitVal);
          explicitType = 'EXPENSE';
        } else if (creditVal !== null && Math.abs(creditVal) > 0) {
          signedAmount = Math.abs(creditVal);
          explicitType = 'INCOME';
        }
      }

      if (signedAmount === null && amountCol >= 0) {
        signedAmount = parseLocalizedAmount(cols[amountCol] ?? '');
      }

      if (signedAmount === null || Math.abs(signedAmount) <= 0) continue;

      if (!explicitType && typeCol >= 0) {
        const typeStr = normalizeSearchText(cols[typeCol] ?? '');
        if (
          typeStr.includes('ingreso') ||
          typeStr.includes('income') ||
          typeStr.includes('credito') ||
          typeStr.includes('abono')
        ) {
          explicitType = 'INCOME';
        } else if (
          typeStr.includes('gasto') ||
          typeStr.includes('expense') ||
          typeStr.includes('debito') ||
          typeStr.includes('egreso')
        ) {
          explicitType = 'EXPENSE';
        }
      }

      const rawAmountCell =
        amountCol >= 0 ? (cols[amountCol] ?? '').trim() : '';
      const type: TransactionType =
        explicitType ??
        (rawAmountCell.startsWith('+')
          ? 'INCOME'
          : signedAmount < 0
            ? 'EXPENSE'
            : this.looksLikeIncome(description)
              ? 'INCOME'
              : 'EXPENSE');

      const rawCurrency =
        currencyCol >= 0
          ? (cols[currencyCol] ?? '')
          : `${rawDesc} ${cols[amountCol] ?? ''}`;
      const currency = this.detectCurrencyInText(rawCurrency);

      movements.push({
        date,
        description,
        amount: +Math.abs(signedAmount).toFixed(2),
        currency,
        type,
        categoryHint,
      });
    }

    return movements;
  }

  private detectCsvDelimiter(headerLine: string): string {
    const counts: Record<string, number> = {
      ';': (headerLine.match(/;/g) ?? []).length,
      ',': (headerLine.match(/,/g) ?? []).length,
      '\t': (headerLine.match(/\t/g) ?? []).length,
    };
    if (counts[';'] > counts[','] && counts[';'] >= counts['\t']) return ';';
    if (counts['\t'] > counts[','] && counts['\t'] > counts[';']) return '\t';
    return ',';
  }

  private splitCsvLine(line: string, delimiter: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  }

  private detectCurrencyInText(text: string): string {
    const upper = text.toUpperCase();
    for (const code of SUPPORTED_CURRENCIES) {
      if (code === 'ARS') continue;
      if (
        new RegExp(`\\b${code}\\b`).test(upper) ||
        new RegExp(`${code}\\s*\\d`).test(upper) ||
        (code === 'USD' && (upper.includes('U$S') || upper.includes('US$'))) ||
        (code === 'EUR' && upper.includes('€')) ||
        (code === 'BRL' && upper.includes('R$'))
      ) {
        return code;
      }
    }
    return 'ARS';
  }

  private looksLikeIncome(description: string): boolean {
    const norm = normalizeSearchText(description);
    return (
      norm.includes('sueldo') ||
      norm.includes('haberes') ||
      norm.includes('acreditacion') ||
      norm.includes('reintegro') ||
      norm.includes('devolucion') ||
      norm.includes('transferencia recibida') ||
      norm.includes('deposito en cuenta')
    );
  }

  private toDayKey(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private decodeFileName(rawName: string): string {
    try {
      return decodeURIComponent(rawName);
    } catch {
      return rawName.replace(/%20/g, ' ');
    }
  }
}
