import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import { BaseMediaStrategy } from './BaseMediaStrategy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Strategy to transcribe audio/video files to text using OpenAI Whisper with timestamps.
 */
export class AudioToTextStrategy extends BaseMediaStrategy {
  /**
   * @param {import('../models/Task.js').Task} task
   * @param {(percent: number) => void} onProgress
   */
  async execute(task, onProgress) {
    const { inputFilePath, originalFilename, options = {} } = task;
    const model = (options.model || 'base').toLowerCase().trim();
    const language = (options.language || 'auto').toLowerCase().trim();

    // Verify media has audio
    const metadata = await this.metadataService.probe(inputFilePath);
    if (!metadata.hasAudio) {
      throw new Error('El archivo seleccionado no contiene ninguna pista de audio para transcribir.');
    }

    const { filename, filePath } = this.storageService.generateOutputPath(
      originalFilename,
      'txt',
      'transcripcion'
    );

    const scriptPath = path.resolve(__dirname, '../scripts/transcribe.py');
    const ffmpegDir = path.dirname(ffmpegInstaller.path);
    const pythonExecutable = process.env.PYTHON_PATH || 'python';

    return new Promise((resolve, reject) => {
      onProgress(5);

      const args = [
        scriptPath,
        '--input', inputFilePath,
        '--output', filePath,
        '--model', model,
        '--language', language,
        '--ffmpeg-dir', ffmpegDir,
        '--original-name', originalFilename
      ];

      const pyProcess = spawn(pythonExecutable, args, {
        windowsHide: true,
        env: {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          PYTHONUNBUFFERED: '1'
        }
      });

      let stderrOutput = '';
      let stdoutOutput = '';

      pyProcess.stdout.on('data', (data) => {
        const text = data.toString();
        stdoutOutput += text;

        const lines = text.split(/\r?\n/);
        for (const line of lines) {
          if (line.startsWith('PROGRESS:')) {
            const pct = parseInt(line.replace('PROGRESS:', '').trim(), 10);
            if (!isNaN(pct)) {
              onProgress(Math.min(99, Math.max(1, pct)));
            }
          }
        }
      });

      pyProcess.stderr.on('data', (data) => {
        stderrOutput += data.toString();
      });

      pyProcess.on('error', (err) => {
        reject(new Error(`No se pudo ejecutar el proceso de transcripción Python: ${err.message}`));
      });

      pyProcess.on('close', async (code) => {
        if (code !== 0) {
          const detail = stderrOutput.trim() || stdoutOutput.trim();
          return reject(new Error(`Error en transcripción Whisper (código ${code}): ${detail.slice(-400)}`));
        }

        try {
          const finalSize = await this.storageService.getFileSize(filePath);
          onProgress(100);
          resolve({
            filename,
            filePath,
            finalSize
          });
        } catch (statErr) {
          reject(statErr);
        }
      });
    });
  }
}
