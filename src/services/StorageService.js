import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const statAsync = promisify(fs.stat);
const unlinkAsync = promisify(fs.unlink);
const readdirAsync = promisify(fs.readdir);
const mkdirAsync = promisify(fs.mkdir);

/**
 * Service to manage disk storage for uploads and outputs.
 */
export class StorageService {
  /**
   * @param {string} baseDir
   */
  constructor(baseDir = process.cwd()) {
    this.uploadsDir = path.resolve(baseDir, 'storage', 'uploads');
    this.outputsDir = path.resolve(baseDir, 'storage', 'outputs');
    this.initDirectories();
  }

  /**
   * Ensure storage directories exist.
   */
  initDirectories() {
    if (!fs.existsSync(this.uploadsDir)) {
      fs.mkdirSync(this.uploadsDir, { recursive: true });
    }
    if (!fs.existsSync(this.outputsDir)) {
      fs.mkdirSync(this.outputsDir, { recursive: true });
    }
  }

  /**
   * Generates a safe output path for a processed file.
   * @param {string} originalName
   * @param {string} extension
   * @param {string} [suffix='']
   * @returns {{ filename: string, filePath: string }}
   */
  generateOutputPath(originalName, extension, suffix = '') {
    const parsed = path.parse(originalName);
    const sanitizedBase = parsed.name.replace(/[^a-zA-Z0-9_\-]/g, '_');
    const safeExt = extension.startsWith('.') ? extension : `.${extension}`;
    const filename = `${sanitizedBase}${suffix ? '_' + suffix : ''}_${Date.now()}${safeExt}`;
    const filePath = path.join(this.outputsDir, filename);
    return { filename, filePath };
  }

  /**
   * Get file size in bytes
   * @param {string} filePath
   * @returns {Promise<number>}
   */
  async getFileSize(filePath) {
    try {
      const stats = await statAsync(filePath);
      return stats.size;
    } catch {
      return 0;
    }
  }

  /**
   * Safely delete a file if exists
   * @param {string} filePath
   */
  async removeFile(filePath) {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) {
        await unlinkAsync(filePath);
      }
    } catch (err) {
      console.warn(`[StorageService] Could not remove file ${filePath}:`, err.message);
    }
  }

  /**
   * Clean up files older than maxAgeMs in both uploads and outputs.
   * Default: 24 hours.
   * @param {number} [maxAgeMs=86400000] 24 hours in ms
   * @returns {Promise<{ deletedUploads: number, deletedOutputs: number }>}
   */
  async purgeExpiredFiles(maxAgeMs = 24 * 60 * 60 * 1000) {
    const now = Date.now();
    let deletedUploads = 0;
    let deletedOutputs = 0;

    const purgeDir = async (dirPath) => {
      let count = 0;
      if (!fs.existsSync(dirPath)) return 0;
      const files = await readdirAsync(dirPath);
      for (const file of files) {
        const fullPath = path.join(dirPath, file);
        try {
          const stats = await statAsync(fullPath);
          if (now - stats.mtimeMs > maxAgeMs) {
            await unlinkAsync(fullPath);
            count++;
          }
        } catch (e) {
          console.error(`[StorageService] Error purging ${fullPath}:`, e.message);
        }
      }
      return count;
    };

    deletedUploads = await purgeDir(this.uploadsDir);
    deletedOutputs = await purgeDir(this.outputsDir);

    return { deletedUploads, deletedOutputs };
  }
}
