import ffmpeg from '../config/ffmpeg.config.js';
import { BaseMediaStrategy } from './BaseMediaStrategy.js';

/**
 * Strategy to compress standalone audio files.
 */
export class AudioCompressStrategy extends BaseMediaStrategy {
  /**
   * @param {import('../models/Task.js').Task} task
   * @param {(percent: number) => void} onProgress
   */
  async execute(task, onProgress) {
    const { inputFilePath, originalFilename, options = {} } = task;
    const compressionPercent = Number(options.compressionPercent) || 50;
    const targetFormat = (options.targetFormat || 'mp3').toLowerCase().replace('.', '');

    const metadata = await this.metadataService.probe(inputFilePath);

    const { filename, filePath } = this.storageService.generateOutputPath(
      originalFilename,
      targetFormat,
      `compressed_${compressionPercent}pct`
    );

    // Map compressionPercent to audio bitrate
    let targetBitrate = '128k';
    if (compressionPercent >= 75) {
      targetBitrate = '64k';
    } else if (compressionPercent >= 50) {
      targetBitrate = '96k';
    } else if (compressionPercent >= 25) {
      targetBitrate = '128k';
    } else {
      targetBitrate = '192k';
    }

    return new Promise((resolve, reject) => {
      let command = ffmpeg(inputFilePath).noVideo();

      switch (targetFormat) {
        case 'aac':
        case 'm4a':
          command.audioCodec('aac').audioBitrate(targetBitrate);
          break;
        case 'ogg':
          command.audioCodec('libvorbis').audioBitrate(targetBitrate);
          break;
        case 'opus':
          command.audioCodec('libopus').audioBitrate(targetBitrate);
          break;
        case 'wav':
          // WAV is uncompressed PCM; to compress we lower sample rate or depth
          command.audioCodec('pcm_s16le');
          if (compressionPercent >= 50) {
            command.audioFrequency(22050);
          }
          break;
        case 'mp3':
        default:
          command.audioCodec('libmp3lame').audioBitrate(targetBitrate);
          break;
      }

      this.setupProgressTracker(command, metadata.duration, onProgress);

      command
        .on('error', (err) => {
          reject(new Error(`FFmpeg error during audio compression: ${err.message}`));
        })
        .on('end', async () => {
          try {
            const finalSize = await this.storageService.getFileSize(filePath);
            resolve({
              filename,
              filePath,
              finalSize
            });
          } catch (statErr) {
            reject(statErr);
          }
        })
        .save(filePath);
    });
  }
}
