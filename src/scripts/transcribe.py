import os
import sys
import argparse
import math
from datetime import datetime

def format_timestamp(seconds: float) -> str:
    """Format seconds into hh:mm:ss."""
    if seconds is None or math.isnan(seconds) or seconds < 0:
        return "00:00:00"
    total_secs = int(round(seconds))
    hrs = total_secs // 3600
    mins = (total_secs % 3600) // 60
    secs = total_secs % 60
    return f"{hrs:02d}:{mins:02d}:{secs:02d}"

def main():
    parser = argparse.ArgumentParser(description="Transcribe audio to text with timestamps using Whisper")
    parser.add_argument("--input", required=True, help="Path to input audio/video file")
    parser.add_argument("--output", required=True, help="Path to destination .txt file")
    parser.add_argument("--model", default="base", help="Whisper model: tiny, base, small, medium")
    parser.add_argument("--language", default="auto", help="Language code (e.g. es, en) or 'auto'")
    parser.add_argument("--ffmpeg-dir", default="", help="Directory containing ffmpeg.exe")
    parser.add_argument("--original-name", default="", help="Original filename for document header")

    args = parser.parse_args()

    # Prepend ffmpeg directory to PATH if provided
    if args.ffmpeg_dir and os.path.exists(args.ffmpeg_dir):
        os.environ["PATH"] = args.ffmpeg_dir + os.pathsep + os.environ.get("PATH", "")

    print(f"PROGRESS:5", flush=True)

    import whisper

    print(f"PROGRESS:15", flush=True)
    model_name = args.model.lower().strip() or "base"
    print(f"STATUS:Cargando modelo Whisper '{model_name}'...", flush=True)
    model = whisper.load_model(model_name)
    print(f"PROGRESS:25", flush=True)

    # Transcription options
    transcribe_options = {
        "verbose": False
    }
    if args.language and args.language.lower() != "auto":
        transcribe_options["language"] = args.language.lower().strip()

    print(f"STATUS:Transcribiendo audio...", flush=True)
    
    # Load audio to get duration for accurate progress tracking
    try:
        audio = whisper.load_audio(args.input)
        duration_seconds = len(audio) / whisper.audio.SAMPLE_RATE
    except Exception:
        duration_seconds = 0

    print(f"PROGRESS:30", flush=True)

    result = model.transcribe(args.input, **transcribe_options)

    segments = result.get("segments", [])
    detected_lang = result.get("language", args.language or "desconocido")

    # Generate output text document
    doc_lines = []
    doc_lines.append("=" * 70)
    doc_lines.append("TRANSCRIPCIÓN DE AUDIO A TEXTO")
    doc_lines.append("=" * 70)
    if args.original_name:
        doc_lines.append(f"Archivo de origen:  {args.original_name}")
    doc_lines.append(f"Modelo Whisper:     {model_name}")
    doc_lines.append(f"Idioma detectado:   {detected_lang}")
    if duration_seconds > 0:
        doc_lines.append(f"Duración total:     {format_timestamp(duration_seconds)}")
    doc_lines.append(f"Fecha de proceso:   {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    doc_lines.append("=" * 70)
    doc_lines.append("")
    doc_lines.append("--- SEGMENTOS Y MARCAS DE TIEMPO (hh:mm:ss) ---")
    doc_lines.append("")

    for seg in segments:
        start_ts = format_timestamp(seg.get("start", 0))
        end_ts = format_timestamp(seg.get("end", 0))
        text = seg.get("text", "").strip()
        doc_lines.append(f"[{start_ts} - {end_ts}]  {text}")

    # Fallback if no segments but text exists or if audio has no speech
    if not segments:
        if result.get("text") and result.get("text").strip():
            doc_lines.append(f"[00:00:00]  {result.get('text', '').strip()}")
        else:
            doc_lines.append("[00:00:00]  (Audio procesado. No se detectaron diálogos o palabras inteligibles)")

    # Ensure output directory exists
    out_dir = os.path.dirname(os.path.abspath(args.output))
    if not os.path.exists(out_dir):
        os.makedirs(out_dir, exist_ok=True)

    with open(args.output, "w", encoding="utf-8") as f:
        f.write("\n".join(doc_lines) + "\n")

    print(f"PROGRESS:100", flush=True)
    print("DONE:Transcripción completada con éxito.", flush=True)

if __name__ == "__main__":
    main()
