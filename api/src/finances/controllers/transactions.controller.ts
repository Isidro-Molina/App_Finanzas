import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { getTzYearMonthDay } from 'src/common/utils/date-tz.util';
import { TransactionsService } from '../transactions.service';
import {
  ImportService,
  MAX_IMPORT_FILE_BYTES,
  type UploadedImportFile,
} from '../import.service';
import {
  MAX_RECEIPT_IMAGE_BYTES,
  ReceiptOcrService,
  type UploadedReceiptFile,
} from '../receipt-ocr.service';
import {
  MAX_VOICE_AUDIO_BYTES,
  VoiceExpenseService,
  type UploadedVoiceFile,
} from '../voice-expense.service';
import { CreateTransactionDto } from '../dto/create-transaction.dto';
import { UpdateTransactionDto } from '../dto/update-transaction.dto';
import { TransactionQueryDto } from '../dto/transaction-query.dto';
import { ExportCsvQueryDto } from '../dto/export-csv-query.dto';
import { ConfirmImportDto } from '../dto/import-transactions.dto';
import { ScanReceiptDto } from '../dto/scan-receipt.dto';
import { ParseVoiceDto } from '../dto/parse-voice.dto';

@UseGuards(JwtAuthGuard)
@Controller('transactions')
export class TransactionsController {
  constructor(
    private readonly transactionsService: TransactionsService,
    private readonly importService: ImportService,
    private readonly receiptOcrService: ReceiptOcrService,
    private readonly voiceExpenseService: VoiceExpenseService,
  ) {}

  /**
   * GET /api/v1/transactions
   * Query params opcionales: month, year, type, categoryId
   * Ej: /transactions?month=7&year=2026&type=EXPENSE
   */
  @Get()
  findAll(
    @Request() req: { user: { userId: string } },
    @Query() query: TransactionQueryDto,
  ) {
    return this.transactionsService.findAll(req.user.userId, query);
  }

  /**
   * GET /api/v1/transactions/summary?month=7&year=2026
   * Devuelve: { totalIncome, totalExpense, balance, byCategory[] }
   * Esta ruta debe ir ANTES de :id para que NestJS no interprete
   * "summary" como un UUID de transacción.
   */
  @Get('summary')
  getSummary(
    @Request() req: { user: { userId: string } },
    @Query() query: TransactionQueryDto,
  ) {
    const { year, month } = getTzYearMonthDay(new Date());
    return this.transactionsService.getSummary(
      req.user.userId,
      query.month ?? month,
      query.year ?? year,
    );
  }

  /**
   * GET /api/v1/transactions/analytics?year=2026&month=12
   * Devuelve evolución anual de 12 meses, comparativa mensual y tabla detallada por categoría.
   */
  @Get('analytics')
  getAnalytics(
    @Request() req: { user: { userId: string } },
    @Query() query: TransactionQueryDto,
  ) {
    const { year } = getTzYearMonthDay(new Date());
    return this.transactionsService.getAnalytics(
      req.user.userId,
      query.year ?? year,
      query.month,
    );
  }

  /**
   * GET /api/v1/transactions/export-csv
   * Exporta las transacciones del usuario en formato CSV (con filtro opcional de fechas y tipo)
   */
  @Get('export-csv')
  exportCsv(
    @Request() req: { user: { userId: string } },
    @Query() query: ExportCsvQueryDto,
  ) {
    return this.transactionsService.exportCsv(req.user.userId, query);
  }

  /**
   * POST /api/v1/transactions/import/preview
   * Recibe un PDF o CSV bancario (máximo 5 MB) y devuelve movimientos previsualizados con duplicados y categoría sugerida.
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('import/preview')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMPORT_FILE_BYTES },
    }),
  )
  previewImport(
    @Request() req: { user: { userId: string } },
    @UploadedFile() file?: UploadedImportFile,
  ) {
    return this.importService.preview(req.user.userId, file);
  }

  /**
   * POST /api/v1/transactions/import/confirm
   * Confirma e inserta atómicamente los movimientos seleccionados del importador.
   */
  @Post('import/confirm')
  confirmImport(
    @Request() req: { user: { userId: string } },
    @Body() dto: ConfirmImportDto,
  ) {
    return this.importService.confirm(req.user.userId, dto);
  }

  /**
   * POST /api/v1/transactions/scan-receipt
   * Recibe una foto de ticket (máximo 3 MB), controla cupo mensual (3/mes Gratis, ilimitado Pro) y devuelve borrador OCR.
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('scan-receipt')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_RECEIPT_IMAGE_BYTES },
    }),
  )
  scanReceipt(
    @Request() req: { user: { userId: string } },
    @UploadedFile() file?: UploadedReceiptFile,
    @Body() body?: ScanReceiptDto,
  ) {
    return this.receiptOcrService.scanReceipt(
      req.user.userId,
      file,
      body?.hintText,
    );
  }

  /**
   * POST /api/v1/transactions/scan-receipt/sample
   * Solo en desarrollo: procesa documentation/IMG_7265.jpeg a través del pipeline real de OCR
   * para poder probar el escaneo de tickets en el Simulador de iOS.
   */
  @Post('scan-receipt/sample')
  scanSampleReceipt(@Request() req: { user: { userId: string } }) {
    return this.receiptOcrService.scanSampleReceipt(req.user.userId);
  }

  /**
   * POST /api/v1/transactions/parse-voice
   * Recibe un audio grabado (expo-audio) o texto dictado y devuelve un borrador estructurado de movimiento.
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('parse-voice')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_VOICE_AUDIO_BYTES },
    }),
  )
  parseVoice(
    @Request() req: { user: { userId: string } },
    @UploadedFile() file?: UploadedVoiceFile,
    @Body() body?: ParseVoiceDto,
  ) {
    return this.voiceExpenseService.parseVoiceExpense(
      req.user.userId,
      file,
      body?.transcript,
    );
  }

  /** POST /api/v1/transactions */
  @Post()
  create(
    @Request() req: { user: { userId: string } },
    @Body() dto: CreateTransactionDto,
  ) {
    return this.transactionsService.create(req.user.userId, dto);
  }

  /** PATCH /api/v1/transactions/:id */
  @Patch(':id')
  update(
    @Request() req: { user: { userId: string } },
    @Param('id') id: string,
    @Body() dto: UpdateTransactionDto,
  ) {
    return this.transactionsService.update(req.user.userId, id, dto);
  }

  /** DELETE /api/v1/transactions/:id */
  @Delete(':id')
  remove(
    @Request() req: { user: { userId: string } },
    @Param('id') id: string,
  ) {
    return this.transactionsService.remove(req.user.userId, id);
  }
}
