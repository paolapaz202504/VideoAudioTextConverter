# MediaPress Studio 🎬🎵

> **Compresor y Extractor Multimedia Profesional** desarrollado en Node.js, Express y Vanilla JS moderno con Programación Orientada a Objetos (POO), principios SOLID, KISS y Clean Architecture.

---

## 🚀 Características Principales

1. **Compresión Multimedia de Alto Rendimiento:**
   - Compresión de video (MP4, WebM, MKV, AVI, MOV) con ajuste inteligente de CRF y optimización de bitrate.
   - Compresión de audio (MP3, AAC, OGG, OPUS, WAV) con reducción adaptativa de bitrate según el porcentaje elegido (10% a 90%).
   - Cálculo automático de ahorro de espacio (`-X%` de reducción).

2. **Extractor de Video a Audio:**
   - Extracción de pistas de audio hacia formatos populares: MP3, WAV (lossless PCM), AAC, FLAC, M4A, OGG y OPUS.
   - Selección de bitrate de salida: 96k, 128k, 192k (estándar recomendado), 256k y 320k (calidad de estudio).

3. **Sin Límite de Tamaño & Procesamiento por Lotes:**
   - Soporte para archivos de cualquier tamaño sin restricciones artificiales.
   - Subida y procesamiento de múltiples archivos simultáneos mediante cola FIFO gestionada con concurrencia configurable (por defecto 2 tareas simultáneas para proteger CPU y memoria).

4. **Eventos en Tiempo Real (Server-Sent Events - SSE):**
   - La interfaz web se actualiza reactivamente sin recargar la página.
   - Monitoreo en vivo de progreso porcentual (`0%` a `100%`), estado de la cola y descargas directas.

5. **Política de Persistencia y Retención Automática (24 Horas):**
   - Servicio en segundo plano (`CleanupService`) que purga automáticamente de disco y memoria los archivos y tareas que superen las 24 horas de vida.

---

## 🏛️ Arquitectura & Principios de Diseño

```
src/
├── config/
│   └── ffmpeg.config.js       # Configuración de binarios FFmpeg y FFprobe
├── models/
│   └── Task.js                # Entidad de dominio Task (estados, progreso, tiempos)
├── services/
│   ├── StorageService.js      # Gestión de directorios, nombres seguros y borrado
│   ├── MetadataService.js     # Inspección de resolución, FPS, duración y códecs
│   ├── QueueManager.js        # Cola FIFO con concurrencia controlada y EventEmitter
│   └── CleanupService.js      # Purga programada de retención (24 horas TTL)
├── strategies/                # Patrón Strategy (Open/Closed Principle)
│   ├── BaseMediaStrategy.js   # Contrato base abstracto
│   ├── VideoCompressStrategy.js
│   ├── AudioCompressStrategy.js
│   └── VideoToAudioStrategy.js
├── controllers/
│   └── MediaController.js     # Endpoints HTTP REST, carga Multer y SSE
├── routes/
│   └── media.routes.js        # Enrutador Express
├── public/                    # Frontend moderno responsivo
│   ├── index.html             # Interfaz web con Tailwind CSS y Lucide Icons
│   ├── css/style.css          # Estilos y animaciones
│   └── js/app.js              # Controlador cliente orientado a objetos
├── server.js                  # Clase AppServer (Inyección de dependencias)
└── index.js                   # Punto de entrada de la aplicación
```

### Principios Aplicados:
* **S (Single Responsibility):** Cada clase tiene una única razón para cambiar (`StorageService` solo maneja archivos en disco; `MetadataService` solo inspecciona metadatos; `QueueManager` solo gestiona el flujo de trabajo).
* **O (Open/Closed):** Nuevos formatos o algoritmos de compresión se añaden creando una nueva estrategia heredera de `BaseMediaStrategy` sin alterar el procesador central.
* **L (Liskov Substitution):** Cualquier estrategia puede sustituir a `BaseMediaStrategy` en `QueueManager`.
* **I (Interface Segregation):** Contratos limpios e interfaces mínimas necesarias.
* **D (Dependency Inversion):** Los controladores y gestores dependen de abstracciones y servicios inyectados.
* **KISS & DRY:** Código directo, sin dependencias pesadas innecesarias y reutilización del rastreador de progreso en FFmpeg.

---

## 📦 Instalación y Puesta en Marcha

### Prerrequisitos
* Node.js v18+ o v22+ instalado.
* Los binarios de FFmpeg y FFprobe ya vienen empaquetados en las dependencias (`@ffmpeg-installer` y `@ffprobe-installer`), por lo que **no necesitas instalar FFmpeg en el sistema operativo**.

### Pasos

1. Instalar dependencias (si no lo has hecho):
```bash
npm install
```

2. Ejecutar la suite de pruebas unitarias y de integración:
```bash
node test/e2e-test.js
```

3. Iniciar la aplicación web:
```bash
npm start
```
O en modo desarrollo con auto-reload:
```bash
npm run dev
```

4. Abrir en tu navegador:
```
http://localhost:3000
```

---

## 🌐 Endpoints de la API

| Método | Endpoint | Descripción |
|---|---|---|
| `POST` | `/api/media/compress` | Encola compresión de videos o audios (multipart/form-data) |
| `POST` | `/api/media/video-to-audio` | Encola extracción de audio a partir de videos |
| `GET`  | `/api/media/tasks` | Obtiene el estado actual de todas las tareas en cola |
| `GET`  | `/api/media/events` | Conexión Server-Sent Events (SSE) para progreso en vivo |
| `GET`  | `/api/media/download/:taskId` | Descarga el archivo procesado |

---

## 🛡️ Retención de 24 Horas
Cada archivo procesado se almacena temporalmente con una marca de tiempo. El `CleanupService` se ejecuta periódicamente cada hora y elimina de forma definitiva cualquier archivo o registro que exceda las **24 horas** desde su creación, manteniendo el servidor limpio y optimizado.
"# VideoAudioTextConverter" 
