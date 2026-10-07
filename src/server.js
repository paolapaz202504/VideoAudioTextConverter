import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { StorageService } from './services/StorageService.js';
import { MetadataService } from './services/MetadataService.js';
import { QueueManager } from './services/QueueManager.js';
import { CleanupService } from './services/CleanupService.js';
import { MediaController } from './controllers/MediaController.js';
import { createMediaRouter } from './routes/media.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Main Application Server class following OOP and Dependency Injection.
 */
export class AppServer {
  /**
   * @param {Object} [options={}]
   * @param {number} [options.port=3000]
   * @param {number} [options.concurrency=2]
   */
  constructor({ port = 3000, concurrency = 2 } = {}) {
    this.port = process.env.PORT || port;
    this.concurrency = concurrency;
    this.app = express();
    this.server = null;

    // Initialize core services
    this.storageService = new StorageService();
    this.metadataService = new MetadataService();
    this.queueManager = new QueueManager({
      storageService: this.storageService,
      metadataService: this.metadataService,
      concurrency: this.concurrency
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

    this.setupMiddlewares();
    this.setupRoutes();
  }

  /**
   * Setup Express middlewares
   */
  setupMiddlewares() {
    this.app.use(cors());
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));

    // Serve static frontend assets
    const publicPath = path.join(__dirname, 'public');
    this.app.use(express.static(publicPath));
  }

  /**
   * Setup routes
   */
  setupRoutes() {
    const mediaRouter = createMediaRouter(this.mediaController, this.storageService);
    this.app.use('/api/media', mediaRouter);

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
        console.log(`🚀 MediaPress Studio corriendo en http://localhost:${this.port}`);
        console.log(`⚡ Concurrencia de FFmpeg: ${this.concurrency} tareas simultáneas`);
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
