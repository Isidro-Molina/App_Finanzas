import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('Finova API (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /api/v1/auth/login debe rechazar payload vacío con 400', () => {
    return request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({})
      .expect(400);
  });

  it('GET /api/v1/users/me debe rechazar petición sin token con 401', () => {
    return request(app.getHttpServer()).get('/api/v1/users/me').expect(401);
  });

  it('Flujo completo: registro, gasto 77000, resumen, presupuesto, visibilidad de categoría, CSV y baja de cuenta', async () => {
    const email1 = `e2e_${Date.now()}@finova.test`;
    const email2 = `e2e_other_${Date.now()}@finova.test`;
    const password = 'Password123!';

    // 1. Registro y login de usuario 1
    const reg1 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Usuario E2E', email: email1, password })
      .expect(201);
    const token1 = (reg1.body as { accessToken: string }).accessToken;
    expect(token1).toBeTruthy();

    const reg2 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Usuario Dos', email: email2, password })
      .expect(201);
    const token2 = (reg2.body as { accessToken: string }).accessToken;

    // 2. Obtener categorías base y crear gasto de 77000.00
    type CategoryDto = { id: string; type: string; isHidden?: boolean };
    const catsRes = await request(app.getHttpServer())
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${token1}`)
      .expect(200);
    const expenseCat = (catsRes.body as CategoryDto[]).find(
      (c) => c.type === 'EXPENSE',
    );
    expect(expenseCat).toBeDefined();
    if (!expenseCat) throw new Error('Categoría de gasto no encontrada');

    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    await request(app.getHttpServer())
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        amount: '77000.00',
        type: 'EXPENSE',
        categoryId: expenseCat.id,
        description: 'Jean E2E',
        date: now.toISOString(),
      })
      .expect(201);

    const summaryRes = await request(app.getHttpServer())
      .get(`/api/v1/transactions/summary?month=${month}&year=${year}`)
      .set('Authorization', `Bearer ${token1}`)
      .expect(200);
    expect((summaryRes.body as { totalExpense: number }).totalExpense).toBe(
      77000,
    );

    // 3. Crear límite de presupuesto y verificar spent / remaining
    await request(app.getHttpServer())
      .post('/api/v1/budgets')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        categoryId: expenseCat.id,
        amount: '100000.00',
        month,
        year,
      })
      .expect(201);

    const budgetsRes = await request(app.getHttpServer())
      .get(`/api/v1/budgets?month=${month}&year=${year}`)
      .set('Authorization', `Bearer ${token1}`)
      .expect(200);
    const budgetsBody = budgetsRes.body as Array<{
      spent: number;
      remaining: number;
    }>;
    expect(budgetsBody).toHaveLength(1);
    expect(budgetsBody[0].spent).toBe(77000);
    expect(budgetsBody[0].remaining).toBe(23000);

    // 4. Ocultar categoría base para usuario 1 sin afectar a usuario 2
    await request(app.getHttpServer())
      .patch(`/api/v1/categories/${expenseCat.id}/visibility`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ hidden: true })
      .expect(200);

    const catsAfter1 = await request(app.getHttpServer())
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${token1}`)
      .expect(200);
    expect(
      (catsAfter1.body as CategoryDto[]).find((c) => c.id === expenseCat.id)
        ?.isHidden,
    ).toBe(true);

    const catsAfter2 = await request(app.getHttpServer())
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${token2}`)
      .expect(200);
    expect(
      (catsAfter2.body as CategoryDto[]).find((c) => c.id === expenseCat.id)
        ?.isHidden,
    ).toBe(false);

    // 5. Exportar CSV por rango de fechas
    const todayStr = `${year}-${String(month).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const csvRes = await request(app.getHttpServer())
      .get(
        `/api/v1/transactions/export-csv?from=${todayStr}&to=${todayStr}&type=EXPENSE`,
      )
      .set('Authorization', `Bearer ${token1}`)
      .expect(200);
    const csvBody = csvRes.body as { count: number; csv: string };
    expect(csvBody.count).toBe(1);
    expect(csvBody.csv).toContain('Jean E2E');

    // 6. Eliminar cuenta: 400 sin confirmación, 401 contraseña errónea, 200 ok, login falla
    await request(app.getHttpServer())
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${token1}`)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${token1}`)
      .send({ confirmation: 'ELIMINAR', password: 'WrongPassword!' })
      .expect(401);

    await request(app.getHttpServer())
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${token1}`)
      .send({ confirmation: 'ELIMINAR', password })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: email1, password })
      .expect(401);
  });

  it('Grupos: strictPayments (sin bypass vía DELETE transaction), settle, grupo saldado y tope 3 grupos Gratis al aceptar invitación', async () => {
    const suffix = `${Date.now()}_grp`;
    const password = 'Password123!';

    const payerReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Pagador E2E',
        email: `payer_${suffix}@finova.test`,
        password,
      })
      .expect(201);
    const payerToken = (payerReg.body as { accessToken: string }).accessToken;
    const payerId = (payerReg.body as { user: { id: string } }).user.id;

    const debtorReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Deudor E2E',
        email: `debtor_${suffix}@finova.test`,
        password,
      })
      .expect(201);
    const debtorToken = (debtorReg.body as { accessToken: string }).accessToken;
    const debtorId = (debtorReg.body as { user: { id: string } }).user.id;

    // 1. Crear grupo e invitar a deudor (luego activar strictPayments: true)
    const grpRes = await request(app.getHttpServer())
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${payerToken}`)
      .send({ name: 'Asado Estricto' })
      .expect(201);
    const groupId = (grpRes.body as { id: string }).id;

    await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${payerToken}`)
      .send({ email: `debtor_${suffix}@finova.test` })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/invitations/accept`)
      .set('Authorization', `Bearer ${debtorToken}`)
      .expect(200);

    // 2. Activar strictPayments, configurar defaultSplitConfig (60/40) y cargar gasto de 10000
    await request(app.getHttpServer())
      .patch(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${payerToken}`)
      .send({
        strictPayments: true,
        defaultSplitConfig: {
          mode: 'PERCENTAGE',
          participants: [
            { userId: payerId, included: true, percentage: 60 },
            { userId: debtorId, included: true, percentage: 40 },
          ],
        },
      })
      .expect(200);

    const expRes = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${payerToken}`)
      .send({ description: 'Carne y bebida', amount: '10000.00' })
      .expect(201);
    const expense = expRes.body as {
      id: string;
      splits: Array<{ id: string; userId: string; isPaid: boolean }>;
    };
    const debtorSplit = expense.splits.find((s) => s.userId === debtorId);
    expect(debtorSplit).toBeDefined();
    if (!debtorSplit) throw new Error('Split de deudor no encontrado');

    // 3. No se puede saldar el grupo mientras haya deudas pendientes (AUD3-18)
    await request(app.getHttpServer())
      .patch(`/api/v1/groups/${groupId}/settle`)
      .set('Authorization', `Bearer ${payerToken}`)
      .expect(400);

    // 4. En strictPayments, el deudor no puede auto-confirmar su split (403)
    await request(app.getHttpServer())
      .patch(
        `/api/v1/groups/${groupId}/expenses/${expense.id}/splits/${debtorSplit.id}/toggle-paid`,
      )
      .set('Authorization', `Bearer ${debtorToken}`)
      .send({})
      .expect(403);

    // 5. El pagador confirma el cobro -> genera transacción personal del deudor
    const paidRes = await request(app.getHttpServer())
      .patch(
        `/api/v1/groups/${groupId}/expenses/${expense.id}/splits/${debtorSplit.id}/toggle-paid`,
      )
      .set('Authorization', `Bearer ${payerToken}`)
      .send({})
      .expect(200);
    const linkedTxId = (paidRes.body as { transactionId: string | null })
      .transactionId;
    expect(linkedTxId).toBeTruthy();

    // 6. El deudor NO puede eludir strictPayments borrando su transacción personal (AUD3-14)
    await request(app.getHttpServer())
      .delete(`/api/v1/transactions/${linkedTxId}`)
      .set('Authorization', `Bearer ${debtorToken}`)
      .expect(403);

    // 7. Ahora con deudas en 0 sí permite saldar el grupo, y un grupo saldado bloquea nuevos gastos
    await request(app.getHttpServer())
      .patch(`/api/v1/groups/${groupId}/settle`)
      .set('Authorization', `Bearer ${payerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/expenses`)
      .set('Authorization', `Bearer ${payerToken}`)
      .send({ description: 'Gasto tardío', amount: '500.00' })
      .expect(400);

    // 8. Límite Gratis: deudor crea 3 grupos activos; el 4to falla con 403 PLAN_LIMIT_GROUPS
    for (let i = 1; i <= 3; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/groups')
        .set('Authorization', `Bearer ${debtorToken}`)
        .send({ name: `Grupo Libre ${i}` })
        .expect(201);
    }

    const fourthCreate = await request(app.getHttpServer())
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${debtorToken}`)
      .send({ name: 'Grupo 4 Bloqueado' })
      .expect(403);
    expect((fourthCreate.body as { code?: string }).code).toBe(
      'PLAN_LIMIT_GROUPS',
    );

    // 9. Aceptar invitación a un 4to grupo activo también se bloquea con 403 PLAN_LIMIT_GROUPS (AUD3-18)
    const extraGrp = await request(app.getHttpServer())
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${payerToken}`)
      .send({ name: 'Grupo Invitación Extra' })
      .expect(201);
    const extraGroupId = (extraGrp.body as { id: string }).id;

    await request(app.getHttpServer())
      .post(`/api/v1/groups/${extraGroupId}/members`)
      .set('Authorization', `Bearer ${payerToken}`)
      .send({ email: `debtor_${suffix}@finova.test` })
      .expect(201);

    const blockedAccept = await request(app.getHttpServer())
      .post(`/api/v1/groups/${extraGroupId}/invitations/accept`)
      .set('Authorization', `Bearer ${debtorToken}`)
      .expect(403);
    expect((blockedAccept.body as { code?: string }).code).toBe(
      'PLAN_LIMIT_GROUPS',
    );
  });

  it('Billing, RevenueCat webhooks (orden/IDOR), Atajos, Voz Gratis (3/mes) y cambio de contraseña', async () => {
    const suffix = `${Date.now()}_bill`;
    const password = 'Password123!';
    const webhookSecret =
      process.env.REVENUECAT_WEBHOOK_SECRET || 'test_revenuecat_webhook_secret';

    const userAReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Usuario Pro',
        email: `pro_${suffix}@finova.test`,
        password,
      })
      .expect(201);
    const tokenA = (userAReg.body as { accessToken: string }).accessToken;
    const userAId = (userAReg.body as { user: { id: string } }).user.id;

    const userBReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Usuario Free',
        email: `free_${suffix}@finova.test`,
        password,
      })
      .expect(201);
    const tokenB = (userBReg.body as { accessToken: string }).accessToken;

    // 1. Webhook sin autorización válida -> 401
    await request(app.getHttpServer())
      .post('/api/v1/billing/webhooks/revenuecat')
      .set('Authorization', 'Bearer wrong-secret')
      .send({ event: { type: 'INITIAL_PURCHASE', app_user_id: userAId } })
      .expect(401);

    // 2. Webhook INITIAL_PURCHASE promueve a userA a PRO (+60 días)
    const exp60d = Date.now() + 60 * 24 * 60 * 60 * 1000;
    await request(app.getHttpServer())
      .post('/api/v1/billing/webhooks/revenuecat')
      .set('Authorization', `Bearer ${webhookSecret}`)
      .send({
        event: {
          type: 'INITIAL_PURCHASE',
          app_user_id: userAId,
          expiration_at_ms: exp60d,
        },
      })
      .expect(200);

    // 3. CANCELLATION fuera de orden con fecha anterior (+10 días) se ignora (AUD3-15)
    const exp10d = Date.now() + 10 * 24 * 60 * 60 * 1000;
    const staleCancel = await request(app.getHttpServer())
      .post('/api/v1/billing/webhooks/revenuecat')
      .set('Authorization', `Bearer ${webhookSecret}`)
      .send({
        event: {
          type: 'CANCELLATION',
          app_user_id: userAId,
          expiration_at_ms: exp10d,
        },
      })
      .expect(200);
    expect((staleCancel.body as { reason?: string }).reason).toBe(
      'STALE_CANCELLATION',
    );

    const statusA = await request(app.getHttpServer())
      .get('/api/v1/billing/status')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect((statusA.body as { isPro: boolean }).isPro).toBe(true);

    // 4. userB no puede reclamar Pro enviando el ID de userA en /billing/sync (AUD3-01)
    const syncB = await request(app.getHttpServer())
      .post('/api/v1/billing/sync')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ revenueCatAppUserId: userAId })
      .expect(200);
    expect((syncB.body as { isPro: boolean }).isPro).toBe(false);

    // 5. Atajos: rotar token, manual (Gratis OK), apple-pay (Pro 403) y revocar (401)
    const rotRes = await request(app.getHttpServer())
      .post('/api/v1/integrations/shortcut-token/rotate')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(201);
    const shortcutToken = (rotRes.body as { token: string }).token;
    expect(shortcutToken.startsWith('sc_')).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/integrations/shortcuts/manual')
      .set('x-shortcut-token', shortcutToken)
      .send({ amount: '3500', description: 'Café atajo E2E' })
      .expect(201);

    const applePayBlocked = await request(app.getHttpServer())
      .post('/api/v1/integrations/shortcuts/apple-pay')
      .set('x-shortcut-token', shortcutToken)
      .send({ amount: '4200', merchant: 'Starbucks' })
      .expect(403);
    expect((applePayBlocked.body as { code?: string }).code).toBe(
      'PLAN_LIMIT_SHORTCUTS_PRO',
    );

    await request(app.getHttpServer())
      .delete('/api/v1/integrations/shortcut-token')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/integrations/shortcuts/manual')
      .set('x-shortcut-token', shortcutToken)
      .send({ amount: '1000', description: 'Revocado' })
      .expect(401);

    // 6. Cupo de Voz Gratis (3/mes): 3 usos OK y el 4to bloqueado con 403 PLAN_LIMIT_VOICE_ENTRIES
    for (let i = 1; i <= 3; i++) {
      const voiceRes = await request(app.getHttpServer())
        .post('/api/v1/transactions/parse-voice')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ transcript: `Gasté ${i * 1000} pesos en café` })
        .expect(201);
      expect(
        (voiceRes.body as { quota?: { used: number; max: number | null } })
          .quota,
      ).toEqual({ used: i, max: 3 });
    }

    const fourthVoice = await request(app.getHttpServer())
      .post('/api/v1/transactions/parse-voice')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ transcript: 'Gasté 5000 en almuerzo' })
      .expect(403);
    expect((fourthVoice.body as { code?: string }).code).toBe(
      'PLAN_LIMIT_VOICE_ENTRIES',
    );

    const statusB = await request(app.getHttpServer())
      .get('/api/v1/billing/status')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
    expect(
      (statusB.body as { limits: { voiceUsed: number; voiceMax: number } })
        .limits,
    ).toMatchObject({ voiceUsed: 3, voiceMax: 3 });

    // 7. Cambio de contraseña: 401 contraseña actual incorrecta, 200 correcta
    await request(app.getHttpServer())
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        currentPassword: 'WrongPassword!',
        newPassword: 'NewPassword123!',
      })
      .expect(401);

    await request(app.getHttpServer())
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ currentPassword: password, newPassword: 'NewPassword123!' })
      .expect(200);
  });
});
