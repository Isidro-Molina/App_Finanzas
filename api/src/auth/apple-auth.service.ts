import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createPublicKey, JsonWebKey } from 'crypto';
import * as jwt from 'jsonwebtoken';

export interface VerifiedAppleTokenPayload {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  isPrivateEmail: boolean;
}

interface AppleJwk extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_JWKS_URI = 'https://appleid.apple.com/auth/keys';
const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
const APPLE_REVOKE_URL = 'https://appleid.apple.com/auth/revoke';
const DEFAULT_BUNDLE_ID = 'com.isidromolina.appfinanzas';
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class AppleAuthService {
  private readonly logger = new Logger(AppleAuthService.name);
  private cachedKeys: AppleJwk[] = [];
  private cachedAt = 0;

  private getAllowedAudiences(): string[] {
    const raw = [
      process.env.APPLE_CLIENT_ID,
      process.env.APPLE_BUNDLE_ID,
      process.env.APPLE_SERVICE_ID,
    ]
      .filter((v): v is string => Boolean(v && v.trim()))
      .flatMap((v) => v.split(',').map((s) => s.trim()))
      .filter(Boolean);

    return raw.length > 0 ? Array.from(new Set(raw)) : [DEFAULT_BUNDLE_ID];
  }

  private async fetchAppleJwks(forceRefresh = false): Promise<AppleJwk[]> {
    const now = Date.now();
    if (
      !forceRefresh &&
      this.cachedKeys.length > 0 &&
      now - this.cachedAt < JWKS_CACHE_TTL_MS
    ) {
      return this.cachedKeys;
    }

    const response = await fetch(APPLE_JWKS_URI, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`Apple JWKS respondió HTTP ${response.status}`);
    }

    const body = (await response.json()) as { keys?: AppleJwk[] };
    const keys = Array.isArray(body.keys) ? body.keys : [];
    if (keys.length === 0) {
      throw new Error('Apple JWKS no devolvió claves públicas');
    }

    this.cachedKeys = keys;
    this.cachedAt = now;
    return keys;
  }

  private async getPublicKeyPem(kid: string): Promise<string> {
    let keys = await this.fetchAppleJwks(false);
    let match = keys.find((k) => k.kid === kid);

    // Si Apple rotó claves recientemente, refrescamos una vez
    if (!match) {
      keys = await this.fetchAppleJwks(true);
      match = keys.find((k) => k.kid === kid);
    }

    if (!match) {
      throw new Error(`Clave pública de Apple no encontrada para kid=${kid}`);
    }

    const keyObj = createPublicKey({ key: match, format: 'jwk' });
    return keyObj.export({ type: 'spki', format: 'pem' }).toString();
  }

  /**
   * Verifica un identityToken JWT emitido por Apple contra las claves públicas JWKS oficiales.
   */
  async verifyIdentityToken(
    identityToken: string,
  ): Promise<VerifiedAppleTokenPayload> {
    if (!identityToken || typeof identityToken !== 'string') {
      throw new UnauthorizedException('Token de Apple inválido o ausente');
    }

    const decodedComplete = jwt.decode(identityToken, { complete: true });
    if (
      !decodedComplete ||
      typeof decodedComplete === 'string' ||
      !decodedComplete.header?.kid
    ) {
      throw new UnauthorizedException('Token de Apple con formato inválido');
    }

    let publicKey: string;
    try {
      publicKey = await this.getPublicKeyPem(decodedComplete.header.kid);
    } catch {
      throw new UnauthorizedException(
        'No se pudo validar la firma pública de Apple',
      );
    }

    const allowedAudiences = this.getAllowedAudiences();
    let payload: jwt.JwtPayload;
    let sub: string;
    try {
      const verified = jwt.verify(identityToken, publicKey, {
        algorithms: ['RS256'],
        issuer: APPLE_ISSUER,
        audience:
          allowedAudiences.length === 1
            ? allowedAudiences[0]
            : (allowedAudiences as [string, ...string[]]),
      });

      if (typeof verified === 'string' || !verified.sub) {
        throw new UnauthorizedException('Token de Apple sin identificador');
      }
      payload = verified;
      sub = verified.sub;
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      throw new UnauthorizedException('Token de Apple inválido o expirado');
    }

    const emailRaw =
      typeof payload.email === 'string'
        ? payload.email.trim().toLowerCase()
        : null;
    const emailVerified =
      payload.email_verified === true || payload.email_verified === 'true';
    const isPrivateEmail =
      payload.is_private_email === true ||
      payload.is_private_email === 'true' ||
      Boolean(emailRaw?.endsWith('@privaterelay.appleid.com'));

    return {
      sub,
      email: emailRaw,
      emailVerified,
      isPrivateEmail,
    };
  }

  /**
   * Genera un client_secret JWT (ES256) para intercambiar/revocar tokens con Apple.
   * Requiere APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY y APPLE_CLIENT_ID.
   */
  private createClientSecret(): string | null {
    const teamId = process.env.APPLE_TEAM_ID?.trim();
    const keyId = process.env.APPLE_KEY_ID?.trim();
    const privateKeyRaw = process.env.APPLE_PRIVATE_KEY?.trim();
    const clientId =
      process.env.APPLE_CLIENT_ID?.trim() ||
      process.env.APPLE_BUNDLE_ID?.trim() ||
      DEFAULT_BUNDLE_ID;

    if (!teamId || !keyId || !privateKeyRaw || !clientId) {
      return null;
    }

    const privateKey = privateKeyRaw.replace(/\\n/g, '\n');
    const now = Math.floor(Date.now() / 1000);

    try {
      return jwt.sign(
        {
          iss: teamId,
          iat: now,
          exp: now + 300,
          aud: APPLE_ISSUER,
          sub: clientId,
        },
        privateKey,
        {
          algorithm: 'ES256',
          keyid: keyId,
        },
      );
    } catch (err) {
      this.logger.warn(
        `No se pudo firmar client_secret de Apple: ${(err as Error).message}`,
      );
      return null;
    }
  }

  /**
   * Intercambia el authorizationCode de Apple por un refresh_token (necesario para revocar al eliminar cuenta).
   * Si las credenciales de servidor de Apple no están configuradas, devuelve null sin bloquear el login.
   */
  async exchangeAuthorizationCode(
    authorizationCode?: string | null,
  ): Promise<string | null> {
    if (!authorizationCode?.trim()) return null;

    const clientSecret = this.createClientSecret();
    if (!clientSecret) return null;

    const clientId =
      process.env.APPLE_CLIENT_ID?.trim() ||
      process.env.APPLE_BUNDLE_ID?.trim() ||
      DEFAULT_BUNDLE_ID;

    try {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: authorizationCode.trim(),
        grant_type: 'authorization_code',
      });

      const response = await fetch(APPLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        this.logger.warn(
          `Apple token exchange respondió HTTP ${response.status}`,
        );
        return null;
      }

      const data = (await response.json()) as { refresh_token?: string };
      return typeof data.refresh_token === 'string' ? data.refresh_token : null;
    } catch (err) {
      this.logger.warn(
        `Error intercambiando authorizationCode con Apple: ${(err as Error).message}`,
      );
      return null;
    }
  }

  /**
   * Revoca el refresh_token de Sign in with Apple al eliminar la cuenta del usuario (Guideline 5.1.1(v)).
   */
  async revokeToken(refreshToken?: string | null): Promise<boolean> {
    if (!refreshToken?.trim()) return false;

    const clientSecret = this.createClientSecret();
    if (!clientSecret) {
      this.logger.warn(
        'Credenciales de servidor de Apple no configuradas; se omite revocación remota de token.',
      );
      return false;
    }

    const clientId =
      process.env.APPLE_CLIENT_ID?.trim() ||
      process.env.APPLE_BUNDLE_ID?.trim() ||
      DEFAULT_BUNDLE_ID;

    try {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        token: refreshToken.trim(),
        token_type_hint: 'refresh_token',
      });

      const response = await fetch(APPLE_REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        this.logger.warn(
          `Apple revoke token respondió HTTP ${response.status}`,
        );
        return false;
      }

      return true;
    } catch (err) {
      this.logger.warn(
        `Error revocando token de Apple: ${(err as Error).message}`,
      );
      return false;
    }
  }
}
