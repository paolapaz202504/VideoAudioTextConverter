import { EventEmitter } from 'node:events';
import { TaskStatus, TaskAction } from '../models/Task.js';
import { VideoCompressStrategy } from '../strategies/VideoCompressStrategy.js';
import { AudioCompressStrategy } from '../strategies/AudioCompressStrategy.js';
import { VideoToAudioStrategy } from '../strategies/VideoToAudioStrategy.js';
import { VideoToVideoStrategy } from '../strategies/VideoToVideoStrategy.js';
import { AudioToTextStrategy } from '../strategies/AudioToTextStrategy.js';

/**
 * Manages FIFO queue processing for media tasks with controlled concurrency.
 * Follows Single Responsibility and Dependency Inversion Principles.
 */
export class QueueManager extends EventEmitter {
  /**
   * @param {Object} options
   * @param {import('./StorageService.js').StorageService} options.storageService
   * @param {import('./MetadataService.js').MetadataService} options.metadataService
   * @param {number} [options.concurrency=2] Max simultaneous FFmpeg processes
   */
  constructor({ storageService, metadataService, concurrency = 2, config = null }) {
    super();
    this.storageService = storageService;
    this.metadataService = metadataService;
    this.concurrency = concurrency;
    this.config = config;

    /** @type {Map<string, import('../models/Task.js').Task>} */
    this.tasks = new Map();
    /** @type {string[]} Task IDs queued for execution */
    this.queue = [];
    /** @type {Set<string>} Task IDs currently running */
    this.running = new Set();

    // Strategy registry
    this.strategies = {
      [TaskAction.COMPRESS_VIDEO]: new VideoCompressStrategy({ storageService, metadataService }),
      [TaskAction.COMPRESS_AUDIO]: new AudioCompressStrategy({ storageService, metadataService }),
      [TaskAction.VIDEO_TO_AUDIO]: new VideoToAudioStrategy({ storageService, metadataService }),
      [TaskAction.VIDEO_TO_VIDEO]: new VideoToVideoStrategy({ storageService, metadataService }),
      [TaskAction.AUDIO_TO_TEXT]: new AudioToTextStrategy({ storageService, metadataService, config })
    };
  }

  /**
   * Enqueue a new task
   * @param {import('../models/Task.js').Task} task
   */
  enqueue(task) {
    this.tasks.set(task.id, task);
    this.queue.push(task.id);
    this.emit('taskAdded', task);
    this.processNext();
    return task;
  }

  /**
   * Enqueue multiple tasks at once (Batch processing)
   * @param {import('../models/Task.js').Task[]} taskList
   * @returns {import('../models/Task.js').Task[]}
   */
  enqueueBatch(taskList) {
    const enqueued = [];
    for (const task of taskList) {
      this.tasks.set(task.id, task);
      this.queue.push(task.id);
      enqueued.push(task);
      this.emit('taskAdded', task);
    }
    this.processNext();
    return enqueued;
  }

  /**
   * Retrieve task by ID
   * @param {string} taskId
   * @returns {import('../models/Task.js').Task|undefined}
   */
  getTask(taskId) {
    return this.tasks.get(taskId);
  }

  /**
   * Get all tasks as an array
   * @returns {import('../models/Task.js').Task[]}
   */
  getAllTasks() {
    return Array.from(this.tasks.values()).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );
  }

  /**
   * Process next available tasks within concurrency limits
   */
  async processNext() {
    if (this.running.size >= this.concurrency || this.queue.length === 0) {
      return;
    }

    const taskId = this.queue.shift();
    const task = this.tasks.get(taskId);

    if (!task) {
      return this.processNext();
    }

    this.running.add(taskId);
    task.markProcessing();
    this.emit('taskUpdated', task);

    try {
      const strategy = this.strategies[task.actionType];
      if (!strategy) {
        throw new Error(`Unsupported action type: ${task.actionType}`);
      }

      // Execute with real-time progress reporting
      const result = await strategy.execute(task, (percent) => {
        task.updateProgress(percent);
        this.emit('taskProgress', { id: task.id, progress: task.progress });
      });

      task.markCompleted(result.filename, result.filePath, result.finalSize);
      this.emit('taskCompleted', task);
    } catch (error) {
      console.error(`[QueueManager] Task ${task.id} failed:`, error.message);
      task.markFailed(error.message);
      this.emit('taskFailed', task);
    } finally {
      this.running.delete(taskId);
      // Clean up raw uploaded file after processing is done or failed
      await this.storageService.removeFile(task.inputFilePath);
      // Continue next in queue
      this.processNext();
    }
  }

  /**
   * Purge expired tasks from memory after 24 hours
   */
  purgeExpiredTasks() {
    const now = Date.now();
    for (const [id, task] of this.tasks.entries()) {
      if (task.expiresAt && task.expiresAt.getTime() < now) {
        this.tasks.delete(id);
      }
    }
  }
}
