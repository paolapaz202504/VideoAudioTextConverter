import fs from 'node:fs';
import path from 'node:path';
import { Task, TaskAction } from '../models/Task.js';

/**
 * Controller handling HTTP requests for media processing.
 */
export class MediaController {
  /**
   * @param {Object} dependencies
   * @param {import('../services/QueueManager.js').QueueManager} dependencies.queueManager
   * @param {import('../services/StorageService.js').StorageService} dependencies.storageService
   * @param {import('../services/MetadataService.js').MetadataService} dependencies.metadataService
   */
  constructor({ queueManager, storageService, metadataService }) {
    this.queueManager = queueManager;
    this.storageService = storageService;
    this.metadataService = metadataService;

    // Bind methods to maintain 'this' context
    this.compressMedia = this.compressMedia.bind(this);
    this.convertVideoToAudio = this.convertVideoToAudio.bind(this);
    this.convertVideoToVideo = this.convertVideoToVideo.bind(this);
    this.transcribeAudio = this.transcribeAudio.bind(this);
    this.getQueueStatus = this.getQueueStatus.bind(this);
    this.streamEvents = this.streamEvents.bind(this);
    this.downloadFile = this.downloadFile.bind(this);
  }

  /**
   * Enqueue compression task(s) (supports single file or batch)
   * POST /api/media/compress
   */
  async compressMedia(req, res) {
    try {
      const files = req.files || (req.file ? [req.file] : []);
      if (files.length === 0) {
        return res.status(400).json({ success: false, message: 'No se enviaron archivos para comprimir.' });
      }

      const compressionPercent = parseInt(req.body.compressionPercent, 10) || 50;
      const targetFormat = req.body.targetFormat || 'mp4';

      const tasksToEnqueue = [];

      for (const file of files) {
        const isAudioOnly = file.mimetype.startsWith('audio/') || 
          /\.(mp3|wav|ogg|aac|flac|m4a)$/i.test(file.originalname);

        const actionType = isAudioOnly ? TaskAction.COMPRESS_AUDIO : TaskAction.COMPRESS_VIDEO;

        const task = new Task({
          originalFilename: file.originalname,
          inputFilePath: file.path,
          actionType,
          originalSize: file.size,
          options: {
            compressionPercent,
            targetFormat
          }
        });

        tasksToEnqueue.push(task);
      }

      const enqueuedTasks = this.queueManager.enqueueBatch(tasksToEnqueue);

      return res.status(202).json({
        success: true,
        message: `${enqueuedTasks.length} archivo(s) añadido(s) a la cola de compresión.`,
        tasks: enqueuedTasks.map((t) => t.toJSON())
      });
    } catch (err) {
      console.error('[MediaController.compressMedia] Error:', err);
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  /**
   * Enqueue video to audio conversion task(s) (batch support)
   * POST /api/media/video-to-audio
   */
  async convertVideoToAudio(req, res) {
    try {
      const files = req.files || (req.file ? [req.file] : []);
      if (files.length === 0) {
        return res.status(400).json({ success: false, message: 'No se enviaron archivos para convertir.' });
      }

      const targetFormat = req.body.targetFormat || 'mp3';
      const audioBitrate = req.body.audioBitrate || '192k';

      const tasksToEnqueue = [];

      for (const file of files) {
        const task = new Task({
          originalFilename: file.originalname,
          inputFilePath: file.path,
          actionType: TaskAction.VIDEO_TO_AUDIO,
          originalSize: file.size,
          options: {
            targetFormat,
            audioBitrate
          }
        });

        tasksToEnqueue.push(task);
      }

      const enqueuedTasks = this.queueManager.enqueueBatch(tasksToEnqueue);

      return res.status(202).json({
        success: true,
        message: `${enqueuedTasks.length} archivo(s) añadido(s) a la cola de extracción de audio.`,
        tasks: enqueuedTasks.map((t) => t.toJSON())
      });
    } catch (err) {
      console.error('[MediaController.convertVideoToAudio] Error:', err);
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  /**
   * Enqueue video to video conversion task(s) (batch support)
   * POST /api/media/video-to-video
   */
  async convertVideoToVideo(req, res) {
    try {
      const files = req.files || (req.file ? [req.file] : []);
      if (files.length === 0) {
        return res.status(400).json({ success: false, message: 'No se enviaron archivos para convertir.' });
      }

      const targetFormat = req.body.targetFormat || 'mp4';
      const resolution = req.body.resolution || 'original';
      const videoQuality = req.body.videoQuality || 'medium';

      const tasksToEnqueue = [];

      for (const file of files) {
        const task = new Task({
          originalFilename: file.originalname,
          inputFilePath: file.path,
          actionType: TaskAction.VIDEO_TO_VIDEO,
          originalSize: file.size,
          options: {
            targetFormat,
            resolution,
            videoQuality
          }
        });

        tasksToEnqueue.push(task);
      }

      const enqueuedTasks = this.queueManager.enqueueBatch(tasksToEnqueue);

      return res.status(202).json({
        success: true,
        message: `${enqueuedTasks.length} video(s) añadido(s) a la cola de conversión Video a Video.`,
        tasks: enqueuedTasks.map((t) => t.toJSON())
      });
    } catch (err) {
      console.error('[MediaController.convertVideoToVideo] Error:', err);
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  /**
   * Enqueue audio to text transcription task(s) using Whisper (batch support)
   * POST /api/media/audio-to-text
   */
  async transcribeAudio(req, res) {
    try {
      const files = req.files || (req.file ? [req.file] : []);
      if (files.length === 0) {
        return res.status(400).json({ success: false, message: 'No se enviaron archivos para transcribir.' });
      }

      const model = req.body.model || 'base';
      const language = req.body.language || 'auto';

      const tasksToEnqueue = [];

      for (const file of files) {
        const task = new Task({
          originalFilename: file.originalname,
          inputFilePath: file.path,
          actionType: TaskAction.AUDIO_TO_TEXT,
          originalSize: file.size,
          options: {
            model,
            language,
            targetFormat: 'txt'
          }
        });

        tasksToEnqueue.push(task);
      }

      const enqueuedTasks = this.queueManager.enqueueBatch(tasksToEnqueue);

      return res.status(202).json({
        success: true,
        message: `${enqueuedTasks.length} archivo(s) añadido(s) a la cola de transcripción Audio a Texto.`,
        tasks: enqueuedTasks.map((t) => t.toJSON())
      });
    } catch (err) {
      console.error('[MediaController.transcribeAudio] Error:', err);
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  /**
   * Get list of all queued and completed tasks
   * GET /api/media/tasks
   */
  getQueueStatus(req, res) {
    const tasks = this.queueManager.getAllTasks();
    return res.json({
      success: true,
      tasks: tasks.map((t) => t.toJSON())
    });
  }

  /**
   * Server-Sent Events (SSE) endpoint for real-time progress updates
   * GET /api/media/events
   */
  streamEvents(req, res) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    // Send initial snapshot
    const initialTasks = this.queueManager.getAllTasks().map((t) => t.toJSON());
    res.write(`event: snapshot\ndata: ${JSON.stringify(initialTasks)}\n\n`);

    // Keep SSE connection alive across reverse proxies (Render / Nginx)
    const heartbeatTimer = setInterval(() => {
      res.write(': keep-alive\n\n');
    }, 25000);

    const onProgress = (data) => {
      res.write(`event: taskProgress\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const onUpdated = (task) => {
      res.write(`event: taskUpdated\ndata: ${JSON.stringify(task.toJSON())}\n\n`);
    };

    const onCompleted = (task) => {
      res.write(`event: taskCompleted\ndata: ${JSON.stringify(task.toJSON())}\n\n`);
    };

    const onFailed = (task) => {
      res.write(`event: taskFailed\ndata: ${JSON.stringify(task.toJSON())}\n\n`);
    };

    this.queueManager.on('taskProgress', onProgress);
    this.queueManager.on('taskUpdated', onUpdated);
    this.queueManager.on('taskAdded', onUpdated);
    this.queueManager.on('taskCompleted', onCompleted);
    this.queueManager.on('taskFailed', onFailed);

    req.on('close', () => {
      clearInterval(heartbeatTimer);
      this.queueManager.off('taskProgress', onProgress);
      this.queueManager.off('taskUpdated', onUpdated);
      this.queueManager.off('taskAdded', onUpdated);
      this.queueManager.off('taskCompleted', onCompleted);
      this.queueManager.off('taskFailed', onFailed);
      res.end();
    });
  }

  /**
   * Download processed file by task ID
   * GET /api/media/download/:taskId
   */
  downloadFile(req, res) {
    const { taskId } = req.params;
    const task = this.queueManager.getTask(taskId);

    if (!task) {
      return res.status(404).send('Archivo o tarea no encontrada o ha expirado (más de 24 horas).');
    }

    if (!task.outputFilePath || !fs.existsSync(task.outputFilePath)) {
      return res.status(404).send('El archivo procesado no está disponible en disco.');
    }

    return res.download(task.outputFilePath, task.outputFilename, (err) => {
      if (err && !res.headersSent) {
        console.error(`[MediaController.downloadFile] Error downloading ${taskId}:`, err);
        res.status(500).send('Error durante la descarga del archivo.');
      }
    });
  }
}
