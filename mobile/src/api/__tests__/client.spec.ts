import * as SecureStore from 'expo-secure-store';
import apiClient, { setOnUnauthorizedCallback } from '../client';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

describe('apiClient interceptors (AUD3-02, AUD3-23)', () => {
  const onUnauthorized = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    setOnUnauthorizedCallback(onUnauthorized);
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValue('active-jwt');
  });

  it('preserva el header Authorization explícito cuando el caller lo provee (AUD3-23)', async () => {
    const reqHandler = (apiClient.interceptors.request as any).handlers[0]
      .fulfilled;
    const config = await reqHandler({
      headers: { Authorization: 'Bearer previous-user-jwt' },
    });

    expect(config.headers.Authorization).toBe('Bearer previous-user-jwt');
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
  });

  it('NO expulsa al usuario ante 401 por contraseña actual incorrecta en /users/me/password o DELETE /users/me (AUD3-02)', async () => {
    const resRejected = (apiClient.interceptors.response as any).handlers[0]
      .rejected;

    await expect(
      resRejected({
        config: { url: '/users/me/password', method: 'patch' },
        response: {
          status: 401,
          data: { message: 'La contraseña actual es incorrecta' },
        },
      }),
    ).rejects.toBeDefined();

    await expect(
      resRejected({
        config: { url: '/users/me', method: 'delete' },
        response: {
          status: 401,
          data: { message: 'La contraseña actual es incorrecta' },
        },
      }),
    ).rejects.toBeDefined();

    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('SÍ limpia sesión y dispara callback ante 401 de JWT expirado en endpoints generales', async () => {
    const resRejected = (apiClient.interceptors.response as any).handlers[0]
      .rejected;

    await expect(
      resRejected({
        config: { url: '/transactions', method: 'get' },
        response: { status: 401, data: { message: 'Unauthorized' } },
      }),
    ).rejects.toBeDefined();

    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
      'app_finanzas_token',
    );
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
