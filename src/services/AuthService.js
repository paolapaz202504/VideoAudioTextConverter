import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

/**
 * Generates a salted scrypt password hash string: scrypt$<saltHex>$<derivedKeyHex>
 * @param {string} plainPassword
 * @returns {string}
 */
export function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash using constant-time comparison.
 * @param {string} plainPassword
 * @param {string} storedHash
 * @returns {boolean}
 */
export function verifyPassword(plainPassword, storedHash) {
  if (!plainPassword || !storedHash || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;

  try {
    const derived = crypto.scryptSync(plainPassword, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Constant-time string equality check (for username & OAuth state verification).
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * OAuth 2.0 + Google OAuth + JWT Session Service.
 */
export class AuthService {
  /**
   * @param {ReturnType<import('../config/env.js').loadConfig>} config
   */
  constructor(config) {
    this.config = config;
    /** @type {Set<string>} Revoked refresh token JTIs */
    this.revokedJtis = new Set();
  }

  /**
   * Whether Google OAuth is fully configured.
   * @returns {boolean}
   */
  isGoogleEnabled() {
    return Boolean(this.config.auth.googleClientId && this.config.auth.googleClientSecret);
  }

  /**
   * Authenticate local admin credentials (OAuth 2.0 password grant).
   * @param {string} username
   * @param {string} password
   * @returns {{ id: string, username: string, name: string, email: string, role: string, provider: string, avatar: string|null } | null}
   */
  authenticateAdmin(username, password) {
    const userMatches = safeEqual(
      String(username || '').trim().toLowerCase(),
      this.config.auth.adminUsername.toLowerCase()
    );
    const passMatches = verifyPassword(String(password || ''), this.config.auth.adminPasswordHash);

    if (!userMatches || !passMatches) {
      return null;
    }

    return {
      id: `admin:${this.config.auth.adminUsername}`,
      username: this.config.auth.adminUsername,
      name: 'Administrador',
      email: `${this.config.auth.adminUsername}@local`,
      role: 'admin',
      provider: 'local',
      avatar: null
    };
  }

  /**
   * Issue short-lived access token + refresh token pair for a user.
   * @param {Object} user
   */
  issueTokenPair(user) {
    const jti = crypto.randomUUID();
    const payload = {
      sub: user.id,
      username: user.username || user.email,
      name: user.name,
      email: user.email,
      role: user.role || 'user',
      provider: user.provider || 'local',
      avatar: user.avatar || null
    };

    const accessToken = jwt.sign(
      { ...payload, type: 'access' },
      this.config.auth.jwtSecret,
      { expiresIn: this.config.auth.accessTokenTtl, algorithm: 'HS256' }
    );

    const refreshToken = jwt.sign(
      { ...payload, type: 'refresh', jti },
      this.config.auth.jwtRefreshSecret,
      { expiresIn: this.config.auth.refreshTokenTtl, algorithm: 'HS256' }
    );

    return {
      accessToken,
      refreshToken,
      expiresIn: 30 * 60, // 30 minutes in seconds
      user: payload
    };
  }

  /**
   * Verify a JWT access token.
   * @param {string} token
   */
  verifyAccessToken(token) {
    const decoded = jwt.verify(token, this.config.auth.jwtSecret, { algorithms: ['HS256'] });
    if (decoded.type !== 'access') {
      throw new Error('Tipo de token inválido.');
    }
    return decoded;
  }

  /**
   * Verify a JWT refresh token and issue a fresh token pair.
   * @param {string} refreshToken
   */
  refreshSession(refreshToken) {
    const decoded = jwt.verify(refreshToken, this.config.auth.jwtRefreshSecret, { algorithms: ['HS256'] });
    if (decoded.type !== 'refresh' || !decoded.jti) {
      throw new Error('Refresh token inválido.');
    }
    if (this.revokedJtis.has(decoded.jti)) {
      throw new Error('Refresh token revocado.');
    }

    // Rotate refresh token (revoke previous JTI)
    this.revokedJtis.add(decoded.jti);

    return this.issueTokenPair({
      id: decoded.sub,
      username: decoded.username,
      name: decoded.name,
      email: decoded.email,
      role: decoded.role,
      provider: decoded.provider,
      avatar: decoded.avatar
    });
  }

  /**
   * Revoke a refresh token on logout.
   * @param {string|undefined} refreshToken
   */
  revokeRefreshToken(refreshToken) {
    if (!refreshToken) return;
    try {
      const decoded = jwt.verify(refreshToken, this.config.auth.jwtRefreshSecret, { algorithms: ['HS256'] });
      if (decoded?.jti) {
        this.revokedJtis.add(decoded.jti);
      }
    } catch {
      // Ignore expired/invalid tokens on logout
    }
  }

  /**
   * Generates a cryptographic CSRF state token for OAuth 2.0 Authorization Code flow.
   * @returns {string}
   */
  generateOAuthState() {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Resolves the callback redirect URI based on APP_URL or incoming request headers.
   * @param {import('express').Request} req
   * @returns {string}
   */
  getGoogleRedirectUri(req) {
    if (this.config.appUrl) {
      return `${this.config.appUrl}/api/auth/google/callback`;
    }
    const host = req.get('host');
    const forwardedProto = req.get('x-forwarded-proto');
    const protocol = forwardedProto ? forwardedProto.split(',')[0].trim() : req.protocol;
    return `${protocol}://${host}/api/auth/google/callback`;
  }

  /**
   * Builds Google OAuth 2.0 authorization URL.
   * @param {import('express').Request} req
   * @param {string} state
   * @returns {string}
   */
  buildGoogleAuthUrl(req, state) {
    if (!this.isGoogleEnabled()) {
      throw new Error('Google OAuth no está configurado en el servidor (faltan GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).');
    }

    const redirectUri = this.getGoogleRedirectUri(req);
    const params = new URLSearchParams({
      client_id: this.config.auth.googleClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
      state
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  /**
   * Exchanges Google OAuth authorization code for verified user profile.
   * @param {string} code
   * @param {import('express').Request} req
   */
  async exchangeGoogleCode(code, req) {
    if (!this.isGoogleEnabled()) {
      throw new Error('Google OAuth no está configurado en el servidor.');
    }

    const redirectUri = this.getGoogleRedirectUri(req);

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.config.auth.googleClientId,
        client_secret: this.config.auth.googleClientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      throw new Error(`Error al intercambiar código con Google (${tokenRes.status}): ${errText.slice(0, 200)}`);
    }

    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      throw new Error('Google no devolvió un access_token válido.');
    }

    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });

    if (!userInfoRes.ok) {
      throw new Error(`No se pudo obtener el perfil de usuario desde Google (${userInfoRes.status}).`);
    }

    const profile = await userInfoRes.json();
    if (!profile.email || profile.email_verified === false) {
      throw new Error('La cuenta de Google no tiene un correo electrónico verificado.');
    }

    const normalizedEmail = profile.email.toLowerCase();
    if (
      this.config.auth.allowedGoogleEmails.length > 0 &&
      !this.config.auth.allowedGoogleEmails.includes(normalizedEmail)
    ) {
      throw new Error('Tu cuenta de Google no está autorizada para acceder a esta aplicación.');
    }

    return {
      id: `google:${profile.sub}`,
      username: normalizedEmail,
      name: profile.name || profile.given_name || normalizedEmail.split('@')[0],
      email: normalizedEmail,
      role: 'user',
      provider: 'google',
      avatar: profile.picture || null
    };
  }
}
