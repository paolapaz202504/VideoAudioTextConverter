/**
 * Abstract Base Class for media processing strategies.
 * Follows Open/Closed Principle (SOLID).
 */
export class BaseMediaStrategy {
  /**
   * @param {Object} services
   * @param {import('../services/StorageService.js').StorageService} services.storageService
   * @param {import('../services/MetadataService.js').MetadataService} services.metadataService
   */
  constructor({ storageService, metadataService }) {
    if (new.target === BaseMediaStrategy) {
      throw new TypeError('Cannot construct BaseMediaStrategy instances directly.');
    }
    this.storageService = storageService;
    this.metadataService = metadataService;
  }

  /**
   * Execute the processing strategy.
   * @param {import('../models/Task.js').Task} task
   * @param {(percent: number) => void} onProgress
   * @returns {Promise<{ filename: string, filePath: string, finalSize: number }>}
   */
  async execute(task, onProgress) {
    throw new Error('Method "execute" must be implemented by subclass.');
  }

  /**
   * Helper to attach standard ffmpeg progress handler based on known duration.
   * @param {any} command Fluent-FFmpeg command
   * @param {number} totalDuration Duration in seconds
   * @param {(percent: number) => void} onProgress Callback
   */
  setupProgressTracker(command, totalDuration, onProgress) {
    command.on('progress', (progress) => {
      if (progress.percent && !isNaN(progress.percent)) {
        onProgress(Math.min(99, Math.max(1, progress.percent)));
      } else if (progress.timemark && totalDuration > 0) {
        // Fallback: calculate percentage from timemark "HH:MM:SS.ms"
        const parts = progress.timemark.split(':');
        if (parts.length === 3) {
          const currentSec = parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
          const calculated = (currentSec / totalDuration) * 100;
          onProgress(Math.min(99, Math.max(1, calculated)));
        }
      }
    });
  }
}
