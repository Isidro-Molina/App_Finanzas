import { UnauthorizedException } from '@nestjs/common';
import { generateKeyPairSync } from 'crypto';
import * as jwt from 'jsonwebtoken';
import { AppleAuthService } from './apple-auth.service';

describe('AppleAuthService', () => {
  let service: AppleAuthService;
  const originalFetch = global.fetch;

  beforeEach(() => {
    service = new AppleAuthService();
    process.env.APPLE_CLIENT_ID = 'com.isidromolina.appfinanzas';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.APPLE_TEAM_ID;
    delete process.env.APPLE_KEY_ID;
    delete process.env.APPLE_PRIVATE_KEY;
    jest.restoreAllMocks();
  });

  it('verifica un identityToken RS256 válido contra JWKS de Apple y detecta Hide My Email', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const publicJwk = {
      ...publicKey.export({ format: 'jwk' }),
      kid: 'apple-key-1',
      alg: 'RS256',
      use: 'sig',
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ keys: [publicJwk] }),
    });

    const token = jwt.sign(
      {
        sub: '001234.abcdef.5678',
        email: 'hidden@privaterelay.appleid.com',
        email_verified: 'true',
        is_private_email: 'true',
      },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'apple-key-1',
        issuer: 'https://appleid.apple.com',
        audience: 'com.isidromolina.appfinanzas',
        expiresIn: '10m',
      },
    );

    const result = await service.verifyIdentityToken(token);

    expect(result).toEqual({
      sub: '001234.abcdef.5678',
      email: 'hidden@privaterelay.appleid.com',
      emailVerified: true,
      isPrivateEmail: true,
    });
  });

  it('rechaza un token firmado con audiencia incorrecta', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const publicJwk = {
      ...publicKey.export({ format: 'jwk' }),
      kid: 'apple-key-2',
      alg: 'RS256',
      use: 'sig',
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ keys: [publicJwk] }),
    });

    const badToken = jwt.sign(
      { sub: 'apple-sub', email: 'user@example.com' },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'apple-key-2',
        issuer: 'https://appleid.apple.com',
        audience: 'com.otra.app',
        expiresIn: '10m',
      },
    );

    await expect(service.verifyIdentityToken(badToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('revoca el refresh token llamando al endpoint oficial de Apple cuando hay credenciales ES256', async () => {
    const { privateKey } = generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    process.env.APPLE_TEAM_ID = 'TEAM123456';
    process.env.APPLE_KEY_ID = 'KEY1234567';
    process.env.APPLE_PRIVATE_KEY = privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString();

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
    });
    global.fetch = fetchMock;

    const revoked = await service.revokeToken('refresh-token-abc');

    expect(revoked).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://appleid.apple.com/auth/revoke',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
