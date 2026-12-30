import {
  BadRequestException,
  ForbiddenException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  MAX_RECEIPT_IMAGE_BYTES,
  ReceiptOcrService,
} from './receipt-ocr.service';

describe('ReceiptOcrService - Escaneo OCR de tickets y cupo mensual', () => {
  let service: ReceiptOcrService;
  let mockPrisma: any;
  let mockBilling: any;

  const validJpegBuffer = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46,
  ]);
  const validPngBuffer = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  beforeEach(() => {
    delete process.env.RECEIPT_OCR_PROVIDER;
    delete process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.RECEIPT_OCR_ENDPOINT;

    mockPrisma = {
      category: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'cat-comida', name: 'Comida', type: 'EXPENSE', userId: null },
          { id: 'cat-otros', name: 'Otros', type: 'EXPENSE', userId: null },
        ]),
      },
    };
    mockBilling = {
      assertCanScanReceipt: jest.fn().mockResolvedValue(undefined),
      consumeReceiptScan: jest.fn().mockResolvedValue({ used: 1, max: 3 }),
    };

    service = new ReceiptOcrService(mockPrisma, mockBilling);
  });

  it('debe bloquear con 403 cuando un usuario Gratis superó los 3 escaneos mensuales', async () => {
    mockBilling.assertCanScanReceipt.mockRejectedValueOnce(
      new ForbiddenException({
        code: 'PLAN_LIMIT_RECEIPT_SCANS',
        message: 'Límite mensual alcanzado',
      }),
    );

    await expect(
      service.scanReceipt('user-free', {
        originalname: 'ticket.jpg',
        mimetype: 'image/jpeg',
        size: validJpegBuffer.length,
        buffer: validJpegBuffer,
      }),
    ).rejects.toThrow(ForbiddenException);

    expect(mockBilling.consumeReceiptScan).not.toHaveBeenCalled();
  });

  it('debe rechazar imágenes que superen el límite de 3 MB', async () => {
    const bigBuf = Buffer.alloc(MAX_RECEIPT_IMAGE_BYTES + 1, 0xff);

    await expect(
      service.scanReceipt('user-free', {
        originalname: 'grande.jpg',
        mimetype: 'image/jpeg',
        size: bigBuf.length,
        buffer: bigBuf,
      }),
    ).rejects.toThrow(PayloadTooLargeException);
  });

  it('debe rechazar archivos con magic bytes inválidos sin consumir cupo', async () => {
    await expect(
      service.scanReceipt('user-free', {
        originalname: 'fake.jpg',
        mimetype: 'image/jpeg',
        size: 16,
        buffer: Buffer.from('not-a-valid-image'),
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockBilling.consumeReceiptScan).not.toHaveBeenCalled();
  });

  it('debe devolver borrador de fallback de desarrollo, mapear categoría y NO consumir cupo Gratis en fallback (AUD3-06)', async () => {
    const res = await service.scanReceipt(
      'user-free',
      {
        originalname: 'supermercado.png',
        mimetype: 'image/png',
        size: validPngBuffer.length,
        buffer: validPngBuffer,
      },
      'Coto Digital Total: $ 18.500,00 2026-08-20',
    );

    expect(res.provider).toBe('dev-fallback');
    expect(res.isFallback).toBe(true);
    expect(res.amount).toBe('18500.00');
    expect(res.currency).toBe('ARS');
    expect(res.suggestedCategoryId).toBe('cat-comida');
    expect(res.quota).toBeUndefined();
    expect(mockBilling.consumeReceiptScan).not.toHaveBeenCalled();
  });

  it('debe lanzar ServiceUnavailableException en producción si no hay proveedor IA configurado (AUD3-06)', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(
        service.scanReceipt('user-pro', {
          originalname: 'ticket.jpg',
          mimetype: 'image/jpeg',
          size: validJpegBuffer.length,
          buffer: validJpegBuffer,
        }),
      ).rejects.toThrow('no está configurado en producción');
      expect(mockBilling.consumeReceiptScan).not.toHaveBeenCalled();
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
