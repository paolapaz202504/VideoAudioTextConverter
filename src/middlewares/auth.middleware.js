export const ACCESS_COOKIE_NAME = 'mp_access_token';
export const REFRESH_COOKIE_NAME = 'mp_refresh_token';
export const OAUTH_STATE_COOKIE_NAME = 'mp_oauth_state';

/**
 * Extracts JWT access token from Authorization Bearer header or HttpOnly cookie.
 * @param {import('express').Request} req
 * @returns {string | null}
 */
export function extractAccessToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  if (req.cookies && req.cookies[ACCESS_COOKIE_NAME]) {
    return req.cookies[ACCESS_COOKIE_NAME];
  }

  return null;
}

/**
 * Express middleware enforcing OAuth 2.0 / JWT authentication.
 * @param {import('../services/AuthService.js').AuthService} authService
 */
export function createRequireAuth(authService) {
  return (req, res, next) => {
    const token = extractAccessToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'unauthorized',
        message: 'Se requiere iniciar sesión para acceder a este recurso.'
      });
    }

    try {
      const user = authService.verifyAccessToken(token);
      req.user = user;
      return next();
    } catch {
      return res.status(401).json({
        success: false,
        error: 'invalid_token',
        message: 'Tu sesión expiró o el token no es válido. Inicia sesión nuevamente.'
      });
    }
  };
}
