import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { VoiceExpenseService } from './voice-expense.service';

describe('VoiceExpenseService', () => {
  const mockPrisma = {
    category: {
      findMany: jest.fn(),
    },
  };

  let service: VoiceExpenseService;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.VOICE_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    service = new VoiceExpenseService(mockPrisma as any);
    mockPrisma.category.findMany.mockResolvedValue([
      { id: 'cat-super', name: 'Supermercado', type: 'EXPENSE', userId: null },
      { id: 'cat-trans', name: 'Transporte', type: 'EXPENSE', userId: null },
      { id: 'cat-sueldo', name: 'Sueldo', type: 'INCOME', userId: null },
    ]);
  });

  it('parsea una frase natural en español con monto, moneda USD, fecha relativa y categoría', async () => {
    const result = await service.parseVoiceExpense(
      'user-1',
      undefined,
      'Pagué 25 dólares en Uber ayer',
    );

    expect(result.amount).toBe('25.00');
    expect(result.currency).toBe('USD');
    expect(result.type).toBe('EXPENSE');
    expect(result.description.toLowerCase()).toContain('uber');
    expect(result.suggestedCategoryId).toBe('cat-trans');
    expect(result.isFallback).toBe(false);
  });

  it('detecta ingresos con sufijo "mil"', async () => {
    const result = await service.parseVoiceExpense(
      'user-1',
      undefined,
      'Cobré 850 mil de sueldo',
    );

    expect(result.amount).toBe('850000.00');
    expect(result.currency).toBe('ARS');
    expect(result.type).toBe('INCOME');
    expect(result.suggestedCategoryId).toBe('cat-sueldo');
  });

  it('usa fallback seguro de desarrollo cuando se sube audio sin API key configurada', async () => {
    const fakeAudio = {
      originalname: 'nota.m4a',
      mimetype: 'audio/m4a',
      size: 128,
      buffer: Buffer.from('fake-m4a-bytes'),
    };

    const result = await service.parseVoiceExpense('user-1', fakeAudio);

    expect(result.provider).toBe('fallback');
    expect(result.isFallback).toBe(true);
    expect(Number(result.amount)).toBeGreaterThan(0);
    expect(result.suggestedCategoryId).toBe('cat-super');
  });

  it('rechaza solicitud sin audio ni transcripción', async () => {
    await expect(service.parseVoiceExpense('user-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('bloquea con 403 cuando se supera el cupo de 3 usos por mes del plan Gratis y consume cupo al procesar', async () => {
    const mockBilling = {
      assertCanParseVoice: jest.fn().mockRejectedValueOnce(
        new ForbiddenException({
          code: 'PLAN_LIMIT_VOICE_ENTRIES',
          message: 'Límite alcanzado',
        }),
      ),
      consumeVoiceParse: jest.fn().mockResolvedValue({ used: 1, max: 3 }),
    };
    const serviceWithBilling = new VoiceExpenseService(
      mockPrisma as any,
      mockBilling as any,
    );

    await expect(
      serviceWithBilling.parseVoiceExpense(
        'user-free',
        undefined,
        'Gasté 5000 en café',
      ),
    ).rejects.toThrow(ForbiddenException);

    mockBilling.assertCanParseVoice.mockResolvedValueOnce(undefined);
    const res = await serviceWithBilling.parseVoiceExpense(
      'user-free',
      undefined,
      'Gasté 5000 en café',
    );
    expect(mockBilling.consumeVoiceParse).toHaveBeenCalledWith('user-free');
    expect(res.quota).toEqual({ used: 1, max: 3 });
  });
});
