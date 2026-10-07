import { randomUUID } from 'node:crypto';

/**
 * Task state constants
 */
export const TaskStatus = Object.freeze({
  QUEUED: 'queued',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  FAILED: 'failed'
});

/**
 * Task action types
 */
export const TaskAction = Object.freeze({
  COMPRESS_VIDEO: 'compress-video',
  COMPRESS_AUDIO: 'compress-audio',
  VIDEO_TO_AUDIO: 'video-to-audio',
  VIDEO_TO_VIDEO: 'video-to-video',
  AUDIO_TO_TEXT: 'audio-to-text'
});

/**
 * Represents a media processing task in the queue.
 */
export class Task {
  /**
   * @param {Object} params
   * @param {string} params.originalFilename
   * @param {string} params.inputFilePath
   * @param {string} params.actionType
   * @param {Object} [params.options={}]
   * @param {number} [params.originalSize=0]
   */
  constructor({
    originalFilename,
    inputFilePath,
    actionType,
    options = {},
    originalSize = 0
  }) {
    this.id = randomUUID();
    this.originalFilename = originalFilename;
    this.inputFilePath = inputFilePath;
    this.outputFilename = null;
    this.outputFilePath = null;
    this.actionType = actionType;
    this.options = options;
    this.status = TaskStatus.QUEUED;
    this.progress = 0;
    this.originalSize = originalSize;
    this.finalSize = null;
    this.errorMessage = null;
    this.createdAt = new Date();
    this.completedAt = null;
    // Expire 24 hours after creation
    this.expiresAt = new Date(this.createdAt.getTime() + 24 * 60 * 60 * 1000);
  }

  /**
   * Set task as processing
   */
  markProcessing() {
    this.status = TaskStatus.PROCESSING;
    this.progress = 0;
  }

  /**
   * Update task progress
   * @param {number} percent
   */
  updateProgress(percent) {
    this.progress = Math.min(100, Math.max(0, Math.round(percent)));
  }

  /**
   * Set task as completed
   * @param {string} outputFilename
   * @param {string} outputFilePath
   * @param {number} finalSize
   */
  markCompleted(outputFilename, outputFilePath, finalSize) {
    this.status = TaskStatus.COMPLETED;
    this.progress = 100;
    this.outputFilename = outputFilename;
    this.outputFilePath = outputFilePath;
    this.finalSize = finalSize;
    this.completedAt = new Date();
  }

  /**
   * Set task as failed
   * @param {string} errorMessage
   */
  markFailed(errorMessage) {
    this.status = TaskStatus.FAILED;
    this.errorMessage = errorMessage;
    this.completedAt = new Date();
  }

  /**
   * Serialize task to plain JSON for client transmission
   * @returns {Object}
   */
  toJSON() {
    return {
      id: this.id,
      originalFilename: this.originalFilename,
      outputFilename: this.outputFilename,
      actionType: this.actionType,
      options: this.options,
      status: this.status,
      progress: this.progress,
      originalSize: this.originalSize,
      finalSize: this.finalSize,
      errorMessage: this.errorMessage,
      createdAt: this.createdAt.toISOString(),
      completedAt: this.completedAt ? this.completedAt.toISOString() : null,
      expiresAt: this.expiresAt.toISOString(),
      downloadUrl: this.outputFilename ? `/api/media/download/${this.id}` : null
    };
  }
}
