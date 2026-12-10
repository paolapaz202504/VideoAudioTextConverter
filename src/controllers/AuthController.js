import { z } from 'zod';
import { safeEqual } from '../services/AuthService.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  OAUTH_STATE_COOKIE_NAME,
  extractAccessToken
} from '../middlewares/auth.middleware.js';

const oauthTokenSchema = z.discriminatedUnion('grant_type', [
  z.object({
    grant_type: z.literal('password'),
    username: z.string().trim().min(1).max(120),
    password: z.string().min(1).max(200)
  }).strict(),
  z.object({
    grant_type: z.literal('refresh_token'),
    refresh_token: z.string().min(10).optional()
  }).strict()
]);

const loginSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(200)
}).strict();

/**
 * Escapes HTML special characters for safe interpolation.
 * @param {string} str
 */
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Controller for OAuth 2.0 Password/Refresh, Google OAuth 2.0, and Session management.
 */
export class AuthController {
  /**
   * @param {Object} deps
   * @param {import('../services/AuthService.js').AuthService} deps.authService
   * @param {ReturnType<import('../config/env.js').loadConfig>} deps.config
   */
  constructor({ authService, config }) {
    this.authService = authService;
    this.config = config;

    this.getPublicConfig = this.getPublicConfig.bind(this);
    this.issueToken = this.issueToken.bind(this);
    this.login = this.login.bind(this);
    this.refresh = this.refresh.bind(this);
    this.logout = this.logout.bind(this);
    this.me = this.me.bind(this);
    this.googleAuthorize = this.googleAuthorize.bind(this);
    this.googleCallback = this.googleCallback.bind(this);
  }

  /**
   * Sets secure HttpOnly auth cookies on the response.
   */
  setAuthCookies(res, { accessToken, refreshToken }) {
    const isProd = this.config.isProduction;

    res.cookie(ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 60 * 1000 // 30 minutes
    });

    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    });
  }

  clearAuthCookies(res) {
    const isProd = this.config.isProduction;
    res.clearCookie(ACCESS_COOKIE_NAME, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/' });
    res.clearCookie(REFRESH_COOKIE_NAME, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/api/auth' });
  }

  /**
   * GET /api/auth/config
   */
  getPublicConfig(req, res) {
    return res.json({
      success: true,
      googleEnabled: this.authService.isGoogleEnabled(),
      transcriptionProvider: this.config.transcription.provider,
      environment: this.config.nodeEnv,
      version: this.config.version
    });
  }

  /**
   * POST /api/auth/token (OAuth 2.0 Password & Refresh Token grant)
   */
  issueToken(req, res) {
    const parsed = oauthTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: 'invalid_request',
        message: 'Solicitud OAuth inválida. Verifica grant_type y credenciales.'
      });
    }

    const data = parsed.data;

    if (data.grant_type === 'password') {
      const user = this.authService.authenticateAdmin(data.username, data.password);
      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'invalid_grant',
          message: 'Usuario o contraseña incorrectos.'
        });
      }

      const session = this.authService.issueTokenPair(user);
      this.setAuthCookies(res, session);

      return res.json({
        success: true,
        access_token: session.accessToken,
        token_type: 'Bearer',
        expires_in: session.expiresIn,
        user: session.user
      });
    }

    // grant_type === 'refresh_token'
    const refreshToken = data.refresh_token || req.cookies?.[REFRESH_COOKIE_NAME];
    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        error: 'invalid_grant',
        message: 'No se encontró un token de actualización válido.'
      });
    }

    try {
      const session = this.authService.refreshSession(refreshToken);
      this.setAuthCookies(res, session);
      return res.json({
        success: true,
        access_token: session.accessToken,
        token_type: 'Bearer',
        expires_in: session.expiresIn,
        user: session.user
      });
    } catch {
      this.clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        error: 'invalid_grant',
        message: 'Tu sesión expiró. Inicia sesión nuevamente.'
      });
    }
  }

  /**
   * POST /api/auth/login (Convenience wrapper for Admin OAuth login)
   */
  login(req, res) {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: 'invalid_request',
        message: 'Ingresa usuario y contraseña válidos.'
      });
    }

    const user = this.authService.authenticateAdmin(parsed.data.username, parsed.data.password);
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'invalid_grant',
        message: 'Usuario o contraseña incorrectos.'
      });
    }

    const session = this.authService.issueTokenPair(user);
    this.setAuthCookies(res, session);

    return res.json({
      success: true,
      access_token: session.accessToken,
      token_type: 'Bearer',
      expires_in: session.expiresIn,
      user: session.user
    });
  }

  /**
   * POST /api/auth/refresh
   */
  refresh(req, res) {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refresh_token;
    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        error: 'invalid_grant',
        message: 'No existe sesión activa para renovar.'
      });
    }

    try {
      const session = this.authService.refreshSession(refreshToken);
      this.setAuthCookies(res, session);
      return res.json({
        success: true,
        access_token: session.accessToken,
        token_type: 'Bearer',
        expires_in: session.expiresIn,
        user: session.user
      });
    } catch {
      this.clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        error: 'invalid_grant',
        message: 'La sesión expiró. Por favor inicia sesión nuevamente.'
      });
    }
  }

  /**
   * POST /api/auth/logout
   */
  logout(req, res) {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    this.authService.revokeRefreshToken(refreshToken);
    this.clearAuthCookies(res);
    return res.json({ success: true, message: 'Sesión cerrada correctamente.' });
  }

  /**
   * GET /api/auth/me
   */
  me(req, res) {
    const token = extractAccessToken(req);
    if (!token) {
      return res.status(401).json({ success: false, authenticated: false });
    }

    try {
      const user = this.authService.verifyAccessToken(token);
      return res.json({
        success: true,
        authenticated: true,
        user: {
          sub: user.sub,
          username: user.username,
          name: user.name,
          email: user.email,
          role: user.role,
          provider: user.provider,
          avatar: user.avatar
        }
      });
    } catch {
      return res.status(401).json({ success: false, authenticated: false });
    }
  }

  /**
   * GET /api/auth/google
   * Initiates Google OAuth 2.0 Authorization Code flow with CSRF state cookie.
   */
  googleAuthorize(req, res) {
    if (!this.authService.isGoogleEnabled()) {
      return res.status(503).send(this.renderOAuthResultPage({
        ok: false,
        title: 'Google OAuth no configurado',
        message: 'Faltan las variables GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el servidor. Puedes iniciar sesión con el usuario administrador.'
      }));
    }

    const state = this.authService.generateOAuthState();
    res.cookie(OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: 10 * 60 * 1000 // 10 minutes
    });

    const authUrl = this.authService.buildGoogleAuthUrl(req, state);
    return res.redirect(authUrl);
  }

  /**
   * GET /api/auth/google/callback
   * Validates CSRF state, exchanges code with Google, sets HttpOnly JWT cookies,
   * notifies opener popup (same-origin) or redirects to app root.
   */
  async googleCallback(req, res) {
    const { code, state, error } = req.query;
    const expectedState = req.cookies?.[OAUTH_STATE_COOKIE_NAME];

    res.clearCookie(OAUTH_STATE_COOKIE_NAME, {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: 'lax',
      path: '/api/auth'
    });

    if (error) {
      return res.status(400).send(this.renderOAuthResultPage({
        ok: false,
        title: 'Acceso cancelado',
        message: `Google canceló o denegó el inicio de sesión (${error}).`
      }));
    }

    if (!code || !state || !expectedState || !safeEqual(String(state), String(expectedState))) {
      return res.status(400).send(this.renderOAuthResultPage({
        ok: false,
        title: 'Validación de seguridad fallida',
        message: 'El estado de seguridad OAuth (CSRF state) no coincide o expiró. Intenta iniciar sesión nuevamente.'
      }));
    }

    try {
      const user = await this.authService.exchangeGoogleCode(String(code), req);
      const session = this.authService.issueTokenPair(user);
      this.setAuthCookies(res, session);

      return res.status(200).send(this.renderOAuthResultPage({
        ok: true,
        title: '¡Autenticación Exitosa!',
        message: `Bienvenido, ${session.user.name}. Redirigiendo a MediaPress Studio...`,
        user: session.user
      }));
    } catch (err) {
      console.error('[AuthController.googleCallback] OAuth error:', err.message);
      return res.status(401).send(this.renderOAuthResultPage({
        ok: false,
        title: 'No se pudo iniciar sesión con Google',
        message: err.message
      }));
    }
  }

  /**
   * Renders a clean, self-contained HTML response for the OAuth popup/redirect callback.
   */
  renderOAuthResultPage({ ok, title, message, user = null }) {
    const safeTitle = escapeHtml(title);
    const safeMessage = escapeHtml(message);
    const safeUserJson = user ? JSON.stringify(user).replace(/</g, '\\u003c') : 'null';

    return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
  <style>
    body {
      font-family: system-ui, -apple-system, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
      background: linear-gradient(135deg, #020617, #0f172a, #1e1b4b);
      color: #f8fafc;
    }
    .card {
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid rgba(99, 102, 241, 0.3);
      padding: 28px 32px;
      border-radius: 16px;
      max-width: 400px;
      text-align: center;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.4);
    }
    h3 { margin: 0 0 10px; color: ${ok ? '#34d399' : '#fb7185'}; }
    p { margin: 0 0 18px; font-size: 14px; color: #cbd5e1; line-height: 1.5; }
    a, button {
      display: inline-block;
      background: #4f46e5;
      color: #fff;
      text-decoration: none;
      border: none;
      padding: 10px 18px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h3>${safeTitle}</h3>
    <p>${safeMessage}</p>
    <a href="/">Volver a MediaPress Studio</a>
  </div>
  <script>
    (function () {
      var ok = ${ok ? 'true' : 'false'};
      var user = ${safeUserJson};
      if (window.opener && !window.opener.closed) {
        try {
          window.opener.postMessage(
            { type: ok ? 'MEDIAPRESS_OAUTH_SUCCESS' : 'MEDIAPRESS_OAUTH_ERROR', user: user, message: ${JSON.stringify(message).replace(/</g, '\\u003c')} },
            window.location.origin
          );
        } catch (e) {}
        if (ok) {
          setTimeout(function () { window.close(); }, 350);
        }
      } else if (ok) {
        setTimeout(function () { window.location.replace('/'); }, 500);
      }
    })();
  </script>
</body>
</html>`;
  }
}
