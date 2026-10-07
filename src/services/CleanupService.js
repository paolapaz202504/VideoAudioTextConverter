/**
 * Service to periodically purge media files and memory tasks older than 24 hours.
 */
export class CleanupService {
  /**
   * @param {Object} options
   * @param {import('./StorageService.js').StorageService} options.storageService
   * @param {import('./QueueManager.js').QueueManager} options.queueManager
   * @param {number} [options.intervalMs=3600000] Run every hour
   * @param {number} [options.retentionMs=86400000] Retain files for 24 hours
   */
  constructor({ storageService, queueManager, intervalMs = 60 * 60 * 1000, retentionMs = 24 * 60 * 60 * 1000 }) {
    this.storageService = storageService;
    this.queueManager = queueManager;
    this.intervalMs = intervalMs;
    this.retentionMs = retentionMs;
    this.timer = null;
  }

  /**
   * Start recurring cleanup schedule
   */
  start() {
    if (this.timer) return;
    // Initial run
    this.executeCleanup();
    // Schedule periodic execution
    this.timer = setInterval(() => {
      this.executeCleanup();
    }, this.intervalMs);
    console.log(`[CleanupService] Started 24h retention cleaner (Interval: ${this.intervalMs / 1000}s)`);
  }

  /**
   * Stop cleanup schedule
   */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      console.log('[CleanupService] Stopped retention cleaner.');
    }
  }

  /**
   * Run a cleanup sweep
   */
  async executeCleanup() {
    try {
      const { deletedUploads, deletedOutputs } = await this.storageService.purgeExpiredFiles(this.retentionMs);
      this.queueManager.purgeExpiredTasks();
      if (deletedUploads > 0 || deletedOutputs > 0) {
        console.log(`[CleanupService] Purged expired files (>24h): ${deletedUploads} uploads, ${deletedOutputs} outputs.`);
      }
    } catch (err) {
      console.error('[CleanupService] Error during retention cleanup:', err.message);
    }
  }
}
