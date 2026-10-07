import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';

/**
 * Configure media routes with Multer file storage.
 * @param {import('../controllers/MediaController.js').MediaController} mediaController
 * @param {import('../services/StorageService.js').StorageService} storageService
 * @returns {Router}
 */
export function createMediaRouter(mediaController, storageService) {
  const router = Router();

  // Disk storage configured for raw incoming files
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, storageService.uploadsDir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname);
      const safeBase = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_\-]/g, '_');
      const uniqueSuffix = `${Date.now()}_${Math.round(Math.random() * 1e9)}`;
      cb(null, `${safeBase}_${uniqueSuffix}${ext}`);
    }
  });

  // No file size limit as requested: "sin límite de tamaño, trabaja por lotes y colas"
  const upload = multer({
    storage,
    limits: {
      files: 50 // Max 50 files per batch
    }
  });

  // Endpoints
  router.post('/compress', upload.array('files', 50), mediaController.compressMedia);
  router.post('/video-to-audio', upload.array('files', 50), mediaController.convertVideoToAudio);
  router.post('/video-to-video', upload.array('files', 50), mediaController.convertVideoToVideo);
  router.post('/audio-to-text', upload.array('files', 50), mediaController.transcribeAudio);
  router.get('/tasks', mediaController.getQueueStatus);
  router.get('/events', mediaController.streamEvents);
  router.get('/download/:taskId', mediaController.downloadFile);

  return router;
}
