import ffmpeg from '../config/ffmpeg.config.js';
import { BaseMediaStrategy } from './BaseMediaStrategy.js';

/**
 * Strategy to extract audio track from video files and convert to popular audio formats.
 */
export class VideoToAudioStrategy extends BaseMediaStrategy {
  /**
   * @param {import('../models/Task.js').Task} task
   * @param {(percent: number) => void} onProgress
   */
  async execute(task, onProgress) {
    const { inputFilePath, originalFilename, options = {} } = task;
    const targetFormat = (options.targetFormat || 'mp3').toLowerCase().replace('.', '');
    const audioBitrate = options.audioBitrate || '192k';

    const metadata = await this.metadataService.probe(inputFilePath);

    if (!metadata.hasAudio) {
      throw new Error('El archivo seleccionado no contiene ninguna pista de audio para extraer.');
    }

    const { filename, filePath } = this.storageService.generateOutputPath(
      originalFilename,
      targetFormat,
      'audio_extracted'
    );

    return new Promise((resolve, reject) => {
      let command = ffmpeg(inputFilePath).noVideo();

      switch (targetFormat) {
        case 'wav':
          command.audioCodec('pcm_s16le');
          break;
        case 'flac':
          command.audioCodec('flac');
          break;
        case 'aac':
        case 'm4a':
          command.audioCodec('aac').audioBitrate(audioBitrate);
          break;
        case 'ogg':
          command.audioCodec('libvorbis').audioBitrate(audioBitrate);
          break;
        case 'opus':
          command.audioCodec('libopus').audioBitrate(audioBitrate);
          break;
        case 'mp3':
        default:
          command.audioCodec('libmp3lame').audioBitrate(audioBitrate);
          break;
      }

      this.setupProgressTracker(command, metadata.duration, onProgress);

      const stderrLines = [];
      command.on('stderr', (line) => {
        stderrLines.push(line);
        if (stderrLines.length > 5) stderrLines.shift();
      });

      command
        .on('error', (err) => {
          const detail = stderrLines.join(' ').trim();
          reject(new Error(`FFmpeg error: ${err.message}${detail ? ' | ' + detail : ''}`));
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
