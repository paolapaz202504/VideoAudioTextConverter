import fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpeg, { FFMPEG_BIN } from '../config/ffmpeg.config.js';
import { BaseMediaStrategy } from './BaseMediaStrategy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_CLOUD_AUDIO_BYTES = 23 * 1024 * 1024; // Keep safely below Groq/OpenAI 25 MB limit
const CHUNK_DURATION_SECONDS = 1200; // 20 minutes per chunk

/**
 * Format seconds into hh:mm:ss
 * @param {number} seconds
 * @returns {string}
 */
function formatTimestamp(seconds) {
  if (seconds == null || Number.isNaN(seconds) || seconds < 0) {
    return '00:00:00';
  }
  const totalSecs = Math.round(seconds);
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Formats a YYYY-MM-DD HH:MM:SS timestamp.
 */
function formatDateTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/**
 * Strategy to transcribe audio/video files to text with timestamps.
 * - DEV / local: uses Python OpenAI Whisper (`src/scripts/transcribe.py`).
 * - PROD / cloud: uses Groq Whisper API (`whisper-large-v3-turbo`) with optional OpenAI fallback.
 */
export class AudioToTextStrategy extends BaseMediaStrategy {
  /**
   * @param {Object} deps
   * @param {import('../services/StorageService.js').StorageService} deps.storageService
   * @param {import('../services/MetadataService.js').MetadataService} deps.metadataService
   * @param {ReturnType<import('../config/env.js').loadConfig>} [deps.config]
   */
  constructor({ storageService, metadataService, config }) {
    super({ storageService, metadataService });
    this.config = config;
  }

  /**
   * @param {import('../models/Task.js').Task} task
   * @param {(percent: number) => void} onProgress
   */
  async execute(task, onProgress) {
    const metadata = await this.metadataService.probe(task.inputFilePath);
    if (!metadata.hasAudio) {
      throw new Error('El archivo seleccionado no contiene ninguna pista de audio para transcribir.');
    }

    const provider = this.config?.transcription?.provider || 'local';
    if (provider === 'groq' || provider === 'openai') {
      return this.executeCloudTranscription(task, metadata, provider, onProgress);
    }

    return this.executeLocalWhisper(task, onProgress);
  }

  /**
   * Executes cloud transcription via Groq Whisper API (primary) or OpenAI Whisper API (fallback/secondary).
   */
  async executeCloudTranscription(task, metadata, primaryProvider, onProgress) {
    const { inputFilePath, originalFilename, options = {} } = task;
    const requestedModel = (options.model || 'base').toLowerCase().trim();
    const language = (options.language || 'auto').toLowerCase().trim();

    const groqKey = this.config?.transcription?.groqApiKey || '';
    const openaiKey = this.config?.transcription?.openaiApiKey || '';

    if (primaryProvider === 'groq' && !groqKey && !openaiKey) {
      throw new Error(
        'Falta configurar GROQ_API_KEY (o OPENAI_API_KEY) en las variables de entorno para transcribir en la nube.'
      );
    }
    if (primaryProvider === 'openai' && !openaiKey && !groqKey) {
      throw new Error(
        'Falta configurar OPENAI_API_KEY (o GROQ_API_KEY) en las variables de entorno para transcribir en la nube.'
      );
    }

    const { filename, filePath } = this.storageService.generateOutputPath(
      originalFilename,
      'txt',
      'transcripcion'
    );

    const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mediapress-stt-'));
    try {
      onProgress(10);

      // Step 1: Extract and optimize audio to compact mono 16kHz 64k MP3 for fast cloud upload
      const preparedMp3 = path.join(tempDir, 'audio_prepared.mp3');
      await this.extractSpeechAudio(inputFilePath, preparedMp3);
      onProgress(25);

      const preparedStats = await fsp.stat(preparedMp3);
      let chunkFiles = [];

      if (preparedStats.size <= MAX_CLOUD_AUDIO_BYTES) {
        chunkFiles = [{ path: preparedMp3, offsetSeconds: 0 }];
      } else {
        const chunkDir = path.join(tempDir, 'chunks');
        await fsp.mkdir(chunkDir, { recursive: true });
        chunkFiles = await this.splitAudioIntoChunks(preparedMp3, chunkDir, CHUNK_DURATION_SECONDS);
      }

      onProgress(35);

      const allSegments = [];
      let detectedLanguage = language !== 'auto' ? language : 'desconocido';
      let usedEngineLabel = '';

      for (let i = 0; i < chunkFiles.length; i++) {
        const chunk = chunkFiles[i];
        const response = await this.transcribeChunkWithFallback({
          audioPath: chunk.path,
          language,
          requestedModel,
          primaryProvider
        });

        usedEngineLabel = response.engineLabel;
        if (response.language && detectedLanguage === 'desconocido') {
          detectedLanguage = response.language;
        }

        if (Array.isArray(response.segments) && response.segments.length > 0) {
          for (const seg of response.segments) {
            allSegments.push({
              start: (Number(seg.start) || 0) + chunk.offsetSeconds,
              end: (Number(seg.end) || 0) + chunk.offsetSeconds,
              text: String(seg.text || '').trim()
            });
          }
        } else if (response.text && response.text.trim()) {
          allSegments.push({
            start: chunk.offsetSeconds,
            end: chunk.offsetSeconds + (metadata.duration || 0),
            text: response.text.trim()
          });
        }

        const progressPct = 35 + Math.round(((i + 1) / chunkFiles.length) * 60);
        onProgress(Math.min(95, progressPct));
      }

      const documentContent = this.formatTranscriptDocument({
        originalFilename,
        engineLabel: usedEngineLabel,
        detectedLanguage,
        durationSeconds: metadata.duration || 0,
        segments: allSegments
      });

      await fsp.mkdir(path.dirname(filePath), { recursive: true });
      await fsp.writeFile(filePath, documentContent, 'utf8');

      const finalSize = await this.storageService.getFileSize(filePath);
      onProgress(100);

      return { filename, filePath, finalSize };
    } finally {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /**
   * Calls primary cloud provider and falls back to secondary provider if configured.
   */
  async transcribeChunkWithFallback({ audioPath, language, requestedModel, primaryProvider }) {
    const groqKey = this.config?.transcription?.groqApiKey || '';
    const openaiKey = this.config?.transcription?.openaiApiKey || '';

    const attempts = [];
    if (primaryProvider === 'openai') {
      if (openaiKey) attempts.push('openai');
      if (groqKey) attempts.push('groq');
    } else {
      if (groqKey) attempts.push('groq');
      if (openaiKey) attempts.push('openai');
    }

    let lastError = null;
    for (const provider of attempts) {
      try {
        if (provider === 'groq') {
          const groqModel = this.resolveGroqModel(requestedModel);
          const data = await this.callWhisperCompatibleApi({
            endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
            apiKey: groqKey,
            model: groqModel,
            audioPath,
            language
          });
          return {
            ...data,
            engineLabel: `Groq Cloud (${groqModel})`
          };
        }

        if (provider === 'openai') {
          const openaiModel = this.config?.transcription?.openaiWhisperModel || 'whisper-1';
          const data = await this.callWhisperCompatibleApi({
            endpoint: 'https://api.openai.com/v1/audio/transcriptions',
            apiKey: openaiKey,
            model: openaiModel,
            audioPath,
            language
          });
          return {
            ...data,
            engineLabel: `OpenAI Cloud (${openaiModel})`
          };
        }
      } catch (err) {
        lastError = err;
        console.warn(`[AudioToTextStrategy] Fallo en proveedor ${provider}:`, err.message);
      }
    }

    throw new Error(`Error en transcripción en la nube: ${lastError?.message || 'Proveedor no disponible.'}`);
  }

  /**
   * Maps UI Whisper quality choice to Groq Whisper models.
   * @param {string} requestedModel
   */
  resolveGroqModel(requestedModel) {
    if (requestedModel === 'medium' || requestedModel === 'large') {
      return 'whisper-large-v3';
    }
    return this.config?.transcription?.groqWhisperModel || 'whisper-large-v3-turbo';
  }

  /**
   * Sends an audio file to an OpenAI-compatible Whisper transcription endpoint (Groq or OpenAI).
   */
  async callWhisperCompatibleApi({ endpoint, apiKey, model, audioPath, language }) {
    const fileBuffer = await fsp.readFile(audioPath);
    const blob = new Blob([fileBuffer], { type: 'audio/mpeg' });
    const formData = new FormData();
    formData.append('file', blob, path.basename(audioPath));
    formData.append('model', model);
    formData.append('response_format', 'verbose_json');
    formData.append('timestamp_granularities[]', 'segment');

    if (language && language !== 'auto') {
      formData.append('language', language);
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`
      },
      body: formData
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`HTTP ${response.status}: ${errBody.slice(0, 300)}`);
    }

    return response.json();
  }

  /**
   * Extracts/transcodes input media into compact mono 16kHz 64kbps MP3 optimized for speech recognition.
   */
  extractSpeechAudio(inputPath, outputMp3Path) {
    return new Promise((resolve, reject) => {
      ffmpeg(inputPath)
        .noVideo()
        .audioChannels(1)
        .audioFrequency(16000)
        .audioBitrate('64k')
        .audioCodec('libmp3lame')
        .output(outputMp3Path)
        .on('end', () => resolve(outputMp3Path))
        .on('error', (err) => reject(new Error(`Error preparando audio para transcripción: ${err.message}`)))
        .run();
    });
  }

  /**
   * Splits a long audio file into fixed-duration MP3 segments using FFmpeg segment muxer.
   */
  async splitAudioIntoChunks(inputMp3Path, chunkDir, segmentSeconds) {
    const pattern = path.join(chunkDir, 'chunk_%03d.mp3');

    await new Promise((resolve, reject) => {
      ffmpeg(inputMp3Path)
        .outputOptions([
          '-f', 'segment',
          '-segment_time', String(segmentSeconds),
          '-c', 'copy'
        ])
        .output(pattern)
        .on('end', () => resolve())
        .on('error', (err) => reject(new Error(`Error dividiendo audio largo: ${err.message}`)))
        .run();
    });

    const files = (await fsp.readdir(chunkDir))
      .filter((f) => f.endsWith('.mp3'))
      .sort();

    return files.map((file, idx) => ({
      path: path.join(chunkDir, file),
      offsetSeconds: idx * segmentSeconds
    }));
  }

  /**
   * Formats transcription segments into the standard MediaPress .txt document.
   */
  formatTranscriptDocument({ originalFilename, engineLabel, detectedLanguage, durationSeconds, segments }) {
    const docLines = [
      '='.repeat(70),
      'TRANSCRIPCIÓN DE AUDIO A TEXTO',
      '='.repeat(70)
    ];

    if (originalFilename) {
      docLines.push(`Archivo de origen:  ${originalFilename}`);
    }
    docLines.push(`Motor Whisper:      ${engineLabel}`);
    docLines.push(`Idioma detectado:   ${detectedLanguage || 'desconocido'}`);
    if (durationSeconds > 0) {
      docLines.push(`Duración total:     ${formatTimestamp(durationSeconds)}`);
    }
    docLines.push(`Fecha de proceso:   ${formatDateTime()}`);
    docLines.push('='.repeat(70));
    docLines.push('');
    docLines.push('--- SEGMENTOS Y MARCAS DE TIEMPO (hh:mm:ss) ---');
    docLines.push('');

    if (segments.length > 0) {
      for (const seg of segments) {
        if (!seg.text) continue;
        docLines.push(`[${formatTimestamp(seg.start)} - ${formatTimestamp(seg.end)}]  ${seg.text}`);
      }
    } else {
      docLines.push('[00:00:00]  (Audio procesado. No se detectaron diálogos o palabras inteligibles)');
    }

    return `${docLines.join('\n')}\n`;
  }

  /**
   * Executes local Python OpenAI Whisper (`src/scripts/transcribe.py`) for DEV environments.
   */
  async executeLocalWhisper(task, onProgress) {
    const { inputFilePath, originalFilename, options = {} } = task;
    const model = (options.model || 'base').toLowerCase().trim();
    const language = (options.language || 'auto').toLowerCase().trim();

    const { filename, filePath } = this.storageService.generateOutputPath(
      originalFilename,
      'txt',
      'transcripcion'
    );

    const scriptPath = path.resolve(__dirname, '../scripts/transcribe.py');
    const ffmpegDir = path.dirname(FFMPEG_BIN);
    const pythonExecutable = this.config?.transcription?.pythonPath || process.env.PYTHON_PATH || 'python';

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
            if (!Number.isNaN(pct)) {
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
          return reject(new Error(`Error en transcripción Whisper local (código ${code}): ${detail.slice(-400)}`));
        }

        try {
          if (!fs.existsSync(filePath)) {
            return reject(new Error('El script de transcripción finalizó pero no generó el archivo de salida.'));
          }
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
