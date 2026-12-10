import fs from 'node:fs';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import ffprobeInstaller from '@ffprobe-installer/ffprobe';

/**
 * Resolve FFmpeg and FFprobe binary paths.
 * Prefers explicit FFMPEG_PATH / FFPROBE_PATH (e.g. native Alpine binary in Docker)
 * and falls back to bundled @ffmpeg-installer / @ffprobe-installer binaries for local dev.
 */
function resolveBinary(envPath, installerPath) {
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }
  return installerPath;
}

export const FFMPEG_BIN = resolveBinary(process.env.FFMPEG_PATH, ffmpegInstaller.path);
export const FFPROBE_BIN = resolveBinary(process.env.FFPROBE_PATH, ffprobeInstaller.path);

ffmpeg.setFfmpegPath(FFMPEG_BIN);
ffmpeg.setFfprobePath(FFPROBE_BIN);

export default ffmpeg;
