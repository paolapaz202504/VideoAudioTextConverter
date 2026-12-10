import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';

/**
 * Configures OAuth 2.0 & Google OAuth authentication routes with rate limiting.
 * @param {import('../controllers/AuthController.js').AuthController} authController
 * @returns {Router}
 */
export function createAuthRouter(authController) {
  const router = Router();

  const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: 'too_many_requests',
      message: 'Demasiados intentos de inicio de sesión. Espera unos minutos e inténtalo de nuevo.'
    }
  });

  router.get('/config', authController.getPublicConfig);
  router.get('/me', authController.me);
  router.post('/token', authRateLimiter, authController.issueToken);
  router.post('/login', authRateLimiter, authController.login);
  router.post('/refresh', authController.refresh);
  router.post('/logout', authController.logout);

  // Google OAuth 2.0 Authorization Code flow
  router.get('/google', authController.googleAuthorize);
  router.get('/google/callback', authController.googleCallback);

  return router;
}
