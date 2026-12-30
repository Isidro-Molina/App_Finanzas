import {
  BadRequestException,
  ForbiddenException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ImportService, MAX_IMPORT_FILE_BYTES } from './import.service';

describe('ImportService - Importador PDF y CSV bancario', () => {
  let service: ImportService;
  let mockPrisma: any;
  let mockBilling: any;
  let mockBudgets: any;

  const baseCategories = [
    { id: 'cat-comida', name: 'Comida', type: 'EXPENSE', userId: null },
    { id: 'cat-servicios', name: 'Servicios', type: 'EXPENSE', userId: null },
    { id: 'cat-salidas', name: 'Salidas', type: 'EXPENSE', userId: null },
    { id: 'cat-otros', name: 'Otros', type: 'EXPENSE', userId: null },
    { id: 'cat-sueldo', name: 'Sueldo', type: 'INCOME', userId: null },
  ];

  beforeEach(() => {
    mockPrisma = {
      category: {
        findMany: jest.fn().mockResolvedValue(baseCategories),
      },
      transaction: {
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn(),
      },
      $transaction: jest.fn((cb: (tx: any) => unknown) => cb(mockPrisma)),
    };
    mockBilling = {
      assertCanImportStatements: jest.fn().mockResolvedValue(undefined),
    };
    mockBudgets = {
      checkAndNotifyBudgetAlert: jest.fn().mockResolvedValue(undefined),
    };

    service = new ImportService(mockPrisma, mockBilling, mockBudgets);
  });

  describe('Validaciones de plan, tamaño y magic bytes', () => {
    it('debe rechazar con 403 si el usuario está en plan Gratis', async () => {
      mockBilling.assertCanImportStatements.mockRejectedValueOnce(
        new ForbiddenException({
          code: 'PLAN_LIMIT_PDF_IMPORT',
          message: 'Solo Pro / Viaje',
        }),
      );

      await expect(
        service.preview('user-free', {
          originalname: 'resumen.csv',
          mimetype: 'text/csv',
          size: 50,
          buffer: Buffer.from('Fecha,Descripcion,Monto\n10/08/2026,Coto,12000'),
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe rechazar archivos mayores a 5 MB con PayloadTooLargeException', async () => {
      const oversized = Buffer.alloc(MAX_IMPORT_FILE_BYTES + 1, 0x41);

      await expect(
        service.preview('user-pro', {
          originalname: 'grande.csv',
          mimetype: 'text/csv',
          size: oversized.length,
          buffer: oversized,
        }),
      ).rejects.toThrow(PayloadTooLargeException);
    });

    it('debe rechazar un archivo con extensión .pdf que no empieza con magic bytes %PDF-', async () => {
      await expect(
        service.preview('user-pro', {
          originalname: 'falso.pdf',
          mimetype: 'application/pdf',
          size: 20,
          buffer: Buffer.from('NOT_A_REAL_PDF_FILE'),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar un binario PNG o ejecutable renombrado como .csv', async () => {
      const pngBuffer = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]);

      await expect(
        service.preview('user-pro', {
          originalname: 'malicioso.csv',
          mimetype: 'text/csv',
          size: pngBuffer.length,
          buffer: pngBuffer,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar archivos CSV con bytes NUL', async () => {
      const binaryBuffer = Buffer.from([0x31, 0x30, 0x00, 0x32, 0x30]);

      await expect(
        service.preview('user-pro', {
          originalname: 'bin.csv',
          mimetype: 'text/csv',
          size: binaryBuffer.length,
          buffer: binaryBuffer,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Parseo CSV, categorización automática y detección de duplicados', () => {
    it('debe parsear CSV bancario, sanitizar fórmulas, sugerir categorías y detectar duplicados existentes', async () => {
      const csvContent = [
        'Fecha;Descripción;Monto',
        '15/08/2026;CARREFOUR EXPRESS;15.230,50',
        '16/08/2026;=SPOTIFY PREMIUM;4.999,00',
        '17/08/2026;ACREDITACION SUELDO;850.000,00',
      ].join('\n');

      // Ya existe el gasto de Carrefour el mismo día y por el mismo monto
      mockPrisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-existing-1',
          date: new Date('2026-08-15T12:00:00.000Z'),
          amount: '15230.50',
          originalAmount: null,
          type: 'EXPENSE',
          description: 'Carrefour',
        },
      ]);

      const preview = await service.preview('user-pro', {
        originalname: 'galicia_agosto.csv',
        mimetype: 'text/csv',
        size: Buffer.byteLength(csvContent),
        buffer: Buffer.from(csvContent, 'utf-8'),
      });

      expect(preview.format).toBe('CSV');
      expect(preview.totalDetected).toBe(3);
      expect(preview.duplicatesCount).toBe(1);

      expect(preview.items[0]).toEqual(
        expect.objectContaining({
          description: 'CARREFOUR EXPRESS',
          amount: '15230.50',
          type: 'EXPENSE',
          suggestedCategoryId: 'cat-comida',
          isDuplicate: true,
        }),
      );

      // Sanitiza el signo "=" inicial de fórmula CSV
      expect(preview.items[1]).toEqual(
        expect.objectContaining({
          description: 'SPOTIFY PREMIUM',
          amount: '4999.00',
          type: 'EXPENSE',
          suggestedCategoryId: 'cat-servicios',
          isDuplicate: false,
        }),
      );

      expect(preview.items[2]).toEqual(
        expect.objectContaining({
          description: 'ACREDITACION SUELDO',
          amount: '850000.00',
          type: 'INCOME',
          suggestedCategoryId: 'cat-sueldo',
          isDuplicate: false,
        }),
      );
    });

    it('debe decodificar nombres con %20 y respetar la columna Categoría del CSV exportado', async () => {
      const csvContent = [
        'Fecha,Tipo,Categoría,Descripción,Monto (ARS),Moneda',
        '2026-12-20,Gasto,"Salidas","Cena con amigos",18000.00,ARS',
      ].join('\n');

      const preview = await service.preview('user-pro', {
        originalname: 'Movimientos%2001-12-2026%20-%2024-12-2026.csv',
        mimetype: 'text/csv',
        size: Buffer.byteLength(csvContent),
        buffer: Buffer.from(csvContent, 'utf-8'),
      });

      expect(preview.fileName).toBe('Movimientos 01-12-2026 - 24-12-2026.csv');
      expect(preview.items[0]).toEqual(
        expect.objectContaining({
          description: 'Cena con amigos',
          suggestedCategoryId: 'cat-salidas',
          suggestedCategoryName: 'Salidas',
        }),
      );
    });

    it('debe parsear líneas extraídas de texto PDF ignorando saldos totales', () => {
      const pdfText = [
        'RESUMEN TARJETA VISA',
        'SALDO ANTERIOR 100.000,00',
        '12/08/2026 PEDIDOSYA *BURGER $ 14.500,00',
        '14/08/2026 NETFLIX.COM USD 12.99',
        'TOTAL A PAGAR 120.000,00',
      ].join('\n');

      const parsed = service.parseStatementLines(pdfText);
      expect(parsed).toHaveLength(2);
      expect(parsed[0]).toEqual(
        expect.objectContaining({
          description: 'PEDIDOSYA *BURGER',
          amount: 14500,
          currency: 'ARS',
          type: 'EXPENSE',
        }),
      );
      expect(parsed[1]).toEqual(
        expect.objectContaining({
          description: 'NETFLIX.COM',
          amount: 12.99,
          currency: 'USD',
          type: 'EXPENSE',
        }),
      );
    });
  });

  describe('confirm - Inserción masiva atómica y alertas de presupuesto', () => {
    it('debe insertar movimientos en bloque con createMany y verificar alertas de presupuesto', async () => {
      mockPrisma.category.findMany.mockResolvedValue([
        { id: 'cat-comida', type: 'EXPENSE' },
      ]);
      mockPrisma.transaction.createMany.mockResolvedValue({ count: 2 });

      const res = await service.confirm('user-pro', {
        items: [
          {
            amount: '15230.50',
            currency: 'ARS',
            type: 'EXPENSE',
            categoryId: 'cat-comida',
            description: 'Carrefour Express',
            date: '2026-08-15T12:00:00.000Z',
          },
          {
            amount: '8200.00',
            currency: 'ARS',
            type: 'EXPENSE',
            categoryId: 'cat-comida',
            description: 'Verduleria',
            date: '2026-08-18T12:00:00.000Z',
          },
        ],
      });

      expect(res.importedCount).toBe(2);
      expect(mockPrisma.transaction.createMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.transaction.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({
            userId: 'user-pro',
            amount: '15230.50',
            description: 'Carrefour Express',
          }),
          expect.objectContaining({
            userId: 'user-pro',
            amount: '8200.00',
            description: 'Verduleria',
          }),
        ]),
      });
      // Ambas en la misma categoría y mismo mes -> 1 sola verificación de alerta
      expect(mockBudgets.checkAndNotifyBudgetAlert).toHaveBeenCalledTimes(1);
    });

    it('debe rechazar si una categoría no coincide con el tipo del movimiento', async () => {
      mockPrisma.category.findMany.mockResolvedValue([
        { id: 'cat-sueldo', type: 'INCOME' },
      ]);

      await expect(
        service.confirm('user-pro', {
          items: [
            {
              amount: '5000.00',
              currency: 'ARS',
              type: 'EXPENSE',
              categoryId: 'cat-sueldo',
              description: 'Compra',
              date: '2026-08-15T12:00:00.000Z',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('clasifica débitos PDF con signo negativo como EXPENSE y rechaza overflow DECIMAL(12,2) (AUD3-22)', async () => {
      const parsed = service.parseStatementLines(
        '05/08/2026 MERPAGO*PEDIDOSYA -8.400,00\n06/08/2026 DEVOLUCION COMPRA -1.500,00',
      );
      expect(parsed).toHaveLength(2);
      expect(parsed[0].type).toBe('EXPENSE');
      expect(parsed[0].amount).toBe(8400);
      expect(parsed[1].type).toBe('INCOME');

      mockPrisma.category.findMany.mockResolvedValue([
        { id: 'cat-comida', type: 'EXPENSE' },
      ]);
      await expect(
        service.confirm('user-pro', {
          items: [
            {
              amount: '999999999999.00',
              currency: 'ARS',
              type: 'EXPENSE',
              categoryId: 'cat-comida',
              description: 'Overflow',
              date: '2026-08-15T12:00:00.000Z',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
