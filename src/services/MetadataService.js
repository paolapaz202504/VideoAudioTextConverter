import ffmpeg from '../config/ffmpeg.config.js';

/**
 * Service to extract multimedia metadata using ffprobe.
 */
export class MetadataService {
  /**
   * Probe a media file to inspect streams, format, duration, and dimensions.
   * @param {string} filePath
   * @returns {Promise<Object>}
   */
  async probe(filePath) {
    return new Promise((resolve, reject) => {
      ffmpeg.ffprobe(filePath, (err, metadata) => {
        if (err) {
          return reject(err);
        }

        const durationSeconds = metadata.format?.duration ? parseFloat(metadata.format.duration) : 0;
        const videoStream = metadata.streams?.find((s) => s.codec_type === 'video');
        const audioStream = metadata.streams?.find((s) => s.codec_type === 'audio');

        resolve({
          format: metadata.format?.format_name || 'unknown',
          duration: durationSeconds,
          durationFormatted: this.formatSeconds(durationSeconds),
          bitrate: metadata.format?.bit_rate ? parseInt(metadata.format.bit_rate, 10) : null,
          hasVideo: Boolean(videoStream),
          hasAudio: Boolean(audioStream),
          video: videoStream
            ? {
                codec: videoStream.codec_name,
                width: videoStream.width,
                height: videoStream.height,
                resolution: videoStream.width ? `${videoStream.width}x${videoStream.height}` : null,
                fps: this.parseFps(videoStream.avg_frame_rate || videoStream.r_frame_rate)
              }
            : null,
          audio: audioStream
            ? {
                codec: audioStream.codec_name,
                sampleRate: audioStream.sample_rate,
                channels: audioStream.channels
              }
            : null
        });
      });
    });
  }

  /**
   * Convert seconds to mm:ss or hh:mm:ss format
   * @param {number} totalSeconds
   * @returns {string}
   */
  formatSeconds(totalSeconds) {
    if (!totalSeconds || isNaN(totalSeconds)) return '00:00';
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = Math.floor(totalSeconds % 60);

    const pad = (n) => String(n).padStart(2, '0');
    if (hrs > 0) {
      return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
  }

  /**
   * Parse frame rate string (e.g. "30000/1001" or "30/1") to number
   * @param {string} fpsStr
   * @returns {number|null}
   */
  parseFps(fpsStr) {
    if (!fpsStr || typeof fpsStr !== 'string') return null;
    const parts = fpsStr.split('/');
    if (parts.length === 2) {
      const num = parseFloat(parts[0]);
      const den = parseFloat(parts[1]);
      if (den > 0) return Math.round((num / den) * 100) / 100;
    }
    const val = parseFloat(fpsStr);
    return isNaN(val) ? null : val;
  }
}
