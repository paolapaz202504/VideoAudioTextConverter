import ffmpeg from '../config/ffmpeg.config.js';
import { BaseMediaStrategy } from './BaseMediaStrategy.js';

/**
 * Strategy to compress video files with custom compression factor and format conversion.
 */
export class VideoCompressStrategy extends BaseMediaStrategy {
  /**
   * @param {import('../models/Task.js').Task} task
   * @param {(percent: number) => void} onProgress
   */
  async execute(task, onProgress) {
    const { inputFilePath, originalFilename, options = {} } = task;
    const compressionPercent = Number(options.compressionPercent) || 50; // 10 to 90
    const targetFormat = (options.targetFormat || 'mp4').toLowerCase().replace('.', '');

    // Probe media for duration and resolution
    const metadata = await this.metadataService.probe(inputFilePath);

    // Destination file setup
    const { filename, filePath } = this.storageService.generateOutputPath(
      originalFilename,
      targetFormat,
      `compressed_${compressionPercent}pct`
    );

    // Calculate compression parameters
    // H.264 CRF scale: 18 (visually lossless) to 36 (aggressive compression)
    // Map compressionPercent [10, 90] to CRF [20, 35]
    const crf = Math.round(20 + ((compressionPercent - 10) / 80) * 15);
    const audioBitrate = compressionPercent >= 60 ? '96k' : compressionPercent >= 40 ? '128k' : '160k';

    return new Promise((resolve, reject) => {
      let command = ffmpeg(inputFilePath);

      const audioFormats = ['mp3', 'aac', 'ogg', 'opus', 'wav', 'flac', 'm4a'];

      if (audioFormats.includes(targetFormat)) {
        // User wants an audio format from video/audio input
        if (!metadata.hasAudio) {
          return reject(new Error('El archivo seleccionado no contiene ninguna pista de audio para extraer.'));
        }

        command.noVideo();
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
      } else {
        // Video target format
        switch (targetFormat) {
          case 'webm':
            command
              .videoCodec('libvpx-vp9')
              .outputOptions([
                `-crf ${Math.min(45, crf + 10)}`,
                '-b:v 0',
                '-deadline realtime',
                '-cpu-used 4'
              ]);
            if (metadata.hasAudio) {
              command.audioCodec('libopus').audioBitrate(audioBitrate);
            } else {
              command.noAudio();
            }
            break;

          case 'mkv':
            command
              .videoCodec('libx264')
              .outputOptions([
                `-crf ${crf}`,
                '-preset faster'
              ]);
            if (metadata.hasAudio) {
              command.audioCodec('aac').audioBitrate(audioBitrate);
            } else {
              command.noAudio();
            }
            break;

          case 'avi':
            command
              .videoCodec('mpeg4')
              .outputOptions([
                `-qscale:v ${Math.round(3 + (compressionPercent / 100) * 7)}`
              ]);
            if (metadata.hasAudio) {
              command.audioCodec('libmp3lame').audioBitrate(audioBitrate);
            } else {
              command.noAudio();
            }
            break;

          case 'mp4':
          case 'mov':
          default:
            command
              .videoCodec('libx264')
              .outputOptions([
                `-crf ${crf}`,
                '-preset faster',
                '-movflags +faststart',
                '-pix_fmt yuv420p'
              ]);
            if (metadata.hasAudio) {
              command.audioCodec('aac').audioBitrate(audioBitrate);
            } else {
              command.noAudio();
            }
            break;
        }

        // Resolution scaling if heavy compression requested and source is high-res
        if (compressionPercent >= 70 && metadata.video?.height && metadata.video.height > 720) {
          command.size('?x720');
        } else if (compressionPercent >= 50 && metadata.video?.height && metadata.video.height > 1080) {
          command.size('?x1080');
        }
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
