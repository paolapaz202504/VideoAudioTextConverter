import ffmpeg from '../config/ffmpeg.config.js';
import { BaseMediaStrategy } from './BaseMediaStrategy.js';

/**
 * Strategy to convert video files to another video format and/or resolution/quality.
 */
export class VideoToVideoStrategy extends BaseMediaStrategy {
  /**
   * @param {import('../models/Task.js').Task} task
   * @param {(percent: number) => void} onProgress
   */
  async execute(task, onProgress) {
    const { inputFilePath, originalFilename, options = {} } = task;
    const targetFormat = (options.targetFormat || 'mp4').toLowerCase().replace('.', '');
    const resolution = options.resolution || 'original';
    const videoQuality = options.videoQuality || 'medium';

    const metadata = await this.metadataService.probe(inputFilePath);

    if (!metadata.hasVideo) {
      throw new Error('El archivo seleccionado no contiene ninguna pista de video válida para convertir.');
    }

    const { filename, filePath } = this.storageService.generateOutputPath(
      originalFilename,
      targetFormat,
      'converted'
    );

    // CRF and quality mappings
    let crf = 23;
    let vp9Crf = 31;
    let aviQscale = 4;
    let wmvBitrate = '1500k';

    if (videoQuality === 'high') {
      crf = 18;
      vp9Crf = 24;
      aviQscale = 2;
      wmvBitrate = '3000k';
    } else if (videoQuality === 'low') {
      crf = 28;
      vp9Crf = 38;
      aviQscale = 7;
      wmvBitrate = '800k';
    }

    return new Promise((resolve, reject) => {
      let command = ffmpeg(inputFilePath);

      // Resolution scaling if requested
      if (resolution && resolution !== 'original') {
        let targetHeight = null;
        if (resolution === '1080p') targetHeight = 1080;
        else if (resolution === '720p') targetHeight = 720;
        else if (resolution === '480p') targetHeight = 480;
        else if (resolution === '360p') targetHeight = 360;

        if (targetHeight) {
          // scale=-2 ensures width is divisible by 2 to prevent encoder errors with yuv420p
          command.videoFilters(`scale=-2:${targetHeight}`);
        }
      }

      // Container and codec configuration
      switch (targetFormat) {
        case 'webm':
          command
            .videoCodec('libvpx-vp9')
            .outputOptions([
              `-crf ${vp9Crf}`,
              '-b:v 0',
              '-deadline realtime',
              '-cpu-used 4'
            ]);
          if (metadata.hasAudio) {
            command.audioCodec('libopus').audioBitrate('128k');
          } else {
            command.noAudio();
          }
          break;

        case 'mkv':
          command
            .videoCodec('libx264')
            .outputOptions([
              `-crf ${crf}`,
              '-preset faster',
              '-pix_fmt yuv420p'
            ]);
          if (metadata.hasAudio) {
            command.audioCodec('aac').audioBitrate('192k');
          } else {
            command.noAudio();
          }
          break;

        case 'mov':
          command
            .videoCodec('libx264')
            .outputOptions([
              `-crf ${crf}`,
              '-preset faster',
              '-pix_fmt yuv420p'
            ]);
          if (metadata.hasAudio) {
            command.audioCodec('aac').audioBitrate('192k');
          } else {
            command.noAudio();
          }
          break;

        case 'avi':
          command
            .videoCodec('mpeg4')
            .outputOptions([
              `-qscale:v ${aviQscale}`
            ]);
          if (metadata.hasAudio) {
            command.audioCodec('libmp3lame').audioBitrate('192k');
          } else {
            command.noAudio();
          }
          break;

        case 'flv':
          command
            .videoCodec('flv')
            .outputOptions([
              `-qscale:v ${aviQscale}`
            ]);
          if (metadata.hasAudio) {
            command.audioCodec('libmp3lame').audioBitrate('128k');
          } else {
            command.noAudio();
          }
          break;

        case 'wmv':
          command
            .videoCodec('wmv2')
            .outputOptions([
              `-b:v ${wmvBitrate}`
            ]);
          if (metadata.hasAudio) {
            command.audioCodec('wmav2').audioBitrate('128k');
          } else {
            command.noAudio();
          }
          break;

        case 'mp4':
        default:
          command
            .videoCodec('libx264')
            .outputOptions([
              `-crf ${crf}`,
              '-preset faster',
              '-pix_fmt yuv420p',
              '-movflags +faststart'
            ]);
          if (metadata.hasAudio) {
            command.audioCodec('aac').audioBitrate('192k');
          } else {
            command.noAudio();
          }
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
          reject(new Error(`FFmpeg error during video conversion: ${err.message}${detail ? ' | ' + detail : ''}`));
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
