import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig } from './config/env.js';
import { StorageService } from './services/StorageService.js';
import { MetadataService } from './services/MetadataService.js';
import { QueueManager } from './services/QueueManager.js';
import { CleanupService } from './services/CleanupService.js';
import { AuthService } from './services/AuthService.js';
import { MediaController } from './controllers/MediaController.js';
import { AuthController } from './controllers/AuthController.js';
import { createMediaRouter } from './routes/media.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createRequireAuth } from './middlewares/auth.middleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Main Application Server class following OOP, Clean Architecture and Dependency Injection.
 */
export class AppServer {
  /**
   * @param {Object} [options={}]
   * @param {number} [options.port]
   * @param {number} [options.concurrency]
   * @param {ReturnType<typeof loadConfig>} [options.config]
   */
  constructor({ port, concurrency, config } = {}) {
    this.config = config || loadConfig();
    this.port = port ?? this.config.port;
    this.concurrency = concurrency ?? this.config.concurrency;
    this.app = express();
    this.server = null;

    // Initialize core services
    this.storageService = new StorageService();
    this.metadataService = new MetadataService();
    this.authService = new AuthService(this.config);
    this.queueManager = new QueueManager({
      storageService: this.storageService,
      metadataService: this.metadataService,
      concurrency: this.concurrency,
      config: this.config
    });

    // 24 hours retention cleanup service
    this.cleanupService = new CleanupService({
      storageService: this.storageService,
      queueManager: this.queueManager,
      intervalMs: 60 * 60 * 1000, // Sweep every 1 hour
      retentionMs: 24 * 60 * 60 * 1000 // 24 hours TTL
    });

    this.mediaController = new MediaController({
      queueManager: this.queueManager,
      storageService: this.storageService,
      metadataService: this.metadataService
    });

    this.authController = new AuthController({
      authService: this.authService,
      config: this.config
    });

    this.requireAuth = createRequireAuth(this.authService);

    this.setupMiddlewares();
    this.setupRoutes();
  }

  /**
   * Setup Express security & parsing middlewares
   */
  setupMiddlewares() {
    // Trust Render / reverse proxy headers (X-Forwarded-Proto, X-Forwarded-For)
    this.app.set('trust proxy', 1);
    this.app.disable('x-powered-by');

    // Defensive HTTP headers & CSP
    this.app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: [
              "'self'",
              "'unsafe-inline'",
              'https://cdn.tailwindcss.com',
              'https://unpkg.com'
            ],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", 'data:', 'https://lh3.googleusercontent.com', 'https://*.googleusercontent.com'],
            connectSrc: ["'self'"],
            fontSrc: ["'self'", 'data:'],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            frameAncestors: ["'none'"]
          }
        },
        crossOriginEmbedderPolicy: false
      })
    );

    // Restrictive CORS with credentials support
    const allowedOrigins = this.config.corsOrigins;
    this.app.use(
      cors({
        origin: (origin, callback) => {
          // Allow same-origin / server-to-server / curl / UptimeRobot requests with no Origin header
          if (!origin) return callback(null, true);
          if (!this.config.isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
            return callback(null, true);
          }
          if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
            return callback(null, true);
          }
          return callback(new Error('Origen CORS no autorizado.'));
        },
        credentials: true
      })
    );

    this.app.use(cookieParser());
    this.app.use(express.json({ limit: '1mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '1mb' }));

    // Serve static frontend assets
    const publicPath = path.join(__dirname, 'public');
    this.app.use(express.static(publicPath));
  }

  /**
   * Setup public health/auth routes and protected media routes
   */
  setupRoutes() {
    // Public Health Check endpoints for Render & UptimeRobot (HEAD + GET)
    this.app.head('/api/health', (req, res) => res.status(200).end());
    this.app.get('/api/health', (req, res) => {
      res.status(200).json({
        status: 'ok',
        service: 'VideoAudioTextConverter',
        version: this.config.version,
        environment: this.config.nodeEnv,
        transcriptionProvider: this.config.transcription.provider,
        googleOAuthEnabled: this.authService.isGoogleEnabled(),
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString()
      });
    });

    // Public OAuth 2.0 & Google OAuth routes
    const authRouter = createAuthRouter(this.authController);
    this.app.use('/api/auth', authRouter);

    // Protected Media API routes (require valid OAuth / JWT session)
    const mediaRouter = createMediaRouter(this.mediaController, this.storageService);
    this.app.use('/api/media', this.requireAuth, mediaRouter);

    // Return 404 JSON for unknown /api/* paths
    this.app.use('/api', (req, res) => {
      res.status(404).json({ success: false, message: 'Endpoint de API no encontrado.' });
    });

    // Fallback handler for SPA index.html
    this.app.use((req, res) => {
      res.sendFile(path.join(__dirname, 'public', 'index.html'));
    });
  }

  /**
   * Start HTTP server and background retention service
   * @returns {Promise<number>}
   */
  start() {
    return new Promise((resolve) => {
      this.cleanupService.start();
      this.server = this.app.listen(this.port, () => {
        console.log(`=======================================================`);
        console.log(`🚀 MediaPress Studio v${this.config.version} corriendo en http://localhost:${this.port}`);
        console.log(`🌎 Ambiente: ${this.config.nodeEnv.toUpperCase()} | Transcripción: ${this.config.transcription.provider.toUpperCase()}`);
        console.log(`🔐 Seguridad OAuth 2.0 activa | Google Sign-In: ${this.authService.isGoogleEnabled() ? 'Habilitado' : 'Pendiente de credenciales'}`);
        console.log(`⚡ Concurrencia de FFmpeg: ${this.concurrency} tarea(s) simultánea(s)`);
        console.log(`🧹 Retención de archivos: 24 horas (auto-limpieza activa)`);
        console.log(`=======================================================`);
        resolve(this.port);
      });
    });
  }

  /**
   * Graceful stop
   */
  async stop() {
    this.cleanupService.stop();
    if (this.server) {
      await new Promise((resolve) => this.server.close(resolve));
      console.log('AppServer stopped gracefully.');
    }
  }
}
