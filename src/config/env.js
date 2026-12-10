import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const cwd = process.cwd();
const rawNodeEnv = (process.env.NODE_ENV || 'development').toLowerCase();

// In local/non-production environments, prioritize .env.dev, then fall back to .env.
// Never override variables already injected by the host (e.g. Render PROD).
if (rawNodeEnv !== 'production') {
  const envDevPath = path.resolve(cwd, '.env.dev');
  const envPath = path.resolve(cwd, '.env');
  if (fs.existsSync(envDevPath)) {
    dotenv.config({ path: envDevPath, override: false });
  }
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

export const APP_VERSION = '1.1.0';

/**
 * Loads and validates runtime configuration with fail-fast Zero-Trust checks.
 * No hardcoded credentials or production secret fallbacks are permitted.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function loadConfig(env = process.env) {
  const nodeEnv = (env.NODE_ENV || 'development').toLowerCase();
  const isProduction = nodeEnv === 'production';

  const requiredVars = [
    'JWT_SECRET',
    'JWT_REFRESH_SECRET',
    'ADMIN_USERNAME',
    'ADMIN_PASSWORD_HASH'
  ];

  const missing = requiredVars.filter((key) => !env[key] || !String(env[key]).trim());
  if (missing.length > 0) {
    throw new Error(
      `[Config] Variables de entorno obligatorias faltantes (fail-fast): ${missing.join(', ')}. ` +
      `Configúralas en .env.dev (local) o en las variables de entorno de Render (PROD).`
    );
  }

  if (String(env.JWT_SECRET).length < 32 || String(env.JWT_REFRESH_SECRET).length < 32) {
    throw new Error(
      '[Config] JWT_SECRET y JWT_REFRESH_SECRET deben tener al menos 32 caracteres.'
    );
  }

  const parsedConcurrency = parseInt(env.CONCURRENCY, 10);
  const concurrency = Number.isFinite(parsedConcurrency) && parsedConcurrency > 0
    ? parsedConcurrency
    : (isProduction ? 1 : 2);

  const groqApiKey = (env.GROQ_API_KEY || '').trim();
  const openaiApiKey = (env.OPENAI_API_KEY || '').trim();

  let transcriptionProvider = (env.TRANSCRIPTION_PROVIDER || '').toLowerCase().trim();
  if (!transcriptionProvider) {
    if (isProduction) {
      transcriptionProvider = groqApiKey ? 'groq' : (openaiApiKey ? 'openai' : 'groq');
    } else {
      transcriptionProvider = 'local';
    }
  }

  const allowedGoogleEmails = (env.ALLOWED_GOOGLE_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  const corsOrigins = (env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const appUrl = (env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl && !corsOrigins.includes(appUrl)) {
    corsOrigins.push(appUrl);
  }

  return Object.freeze({
    version: APP_VERSION,
    nodeEnv,
    isProduction,
    port: parseInt(env.PORT, 10) || 3000,
    concurrency,
    appUrl,
    corsOrigins,
    auth: Object.freeze({
      jwtSecret: env.JWT_SECRET,
      jwtRefreshSecret: env.JWT_REFRESH_SECRET,
      accessTokenTtl: env.JWT_ACCESS_TTL || '30m',
      refreshTokenTtl: env.JWT_REFRESH_TTL || '7d',
      adminUsername: env.ADMIN_USERNAME.trim(),
      adminPasswordHash: env.ADMIN_PASSWORD_HASH.trim(),
      googleClientId: (env.GOOGLE_CLIENT_ID || '').trim(),
      googleClientSecret: (env.GOOGLE_CLIENT_SECRET || '').trim(),
      allowedGoogleEmails
    }),
    transcription: Object.freeze({
      provider: transcriptionProvider, // 'local' | 'groq' | 'openai'
      groqApiKey,
      groqWhisperModel: (env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo').trim(),
      openaiApiKey,
      openaiWhisperModel: (env.OPENAI_WHISPER_MODEL || 'whisper-1').trim(),
      pythonPath: (env.PYTHON_PATH || 'python').trim()
    })
  });
}
