# Mirave Partner

Interactive 3D VRM desktop AI companion powered by local LLMs (Ollama) and neural Japanese/English voice synthesis (VOICEVOX Core, Kokoro, Supertonic, and Whisper STT).

## Features

- 3D VRM Avatar Engine: Smooth 60fps procedural and quaternion SLERP animations, facial expressions, 3D blush effects, reactive hand gestures (love, peace, head tilt), and lip-sync mouth movement driven by live audio.
- Multi-Character Support: Built-in official VRM characters (Shino, Shibu, Mira, Yuki) with custom VRM model import and character renaming.
- Local AI Brain: Powered by Ollama (`gemma3:4b` default) with personality-aware responses, mood tracking, real-time clock/date awareness, and natural idle conversation continuity.
- Neural Voice Synthesis and Recognition: Embedded VOICEVOX Core (lazy VVM loading for low RAM usage), Kokoro TTS, and local Whisper speech-to-text for hands-free voice chat.
- Customizable Desktop Overlay: Transparent always-on-top window with adjustable character scaling, cross-platform Linux (XWayland) and Windows support, and English settings menu.

## Requirements

- Node.js 18+
- Python 3.10+ (for local voice server)
- Ollama (`ollama pull gemma3:4b`)

## Quick Start

Linux / macOS:
```bash
./setup.sh
./run.sh
```

Windows (one-click auto-install & start):
```bat
start.bat
```
