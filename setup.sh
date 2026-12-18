#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
for c in node npm python3 ollama; do command -v $c >/dev/null || { echo "Pasang dulu: $c"; exit 1; }; done
python3 -m venv voice/.venv
voice/.venv/bin/pip install -r voice/requirements.txt
voice/.venv/bin/pip install https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.1/voicevox_core-0.17.1-cp310-abi3-manylinux_2_34_x86_64.whl
if [ ! -f voice/voicevox_data/models/vvms/0.vvm ]; then
  mkdir -p voice/voicevox
  curl -L -o voice/voicevox/download https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.1/download-linux-x64
  chmod +x voice/voicevox/download
  printf "y\n" | voice/voicevox/download --exclude c-api --exclude additional-libraries --models-pattern '[0-4].vvm' -o voice/voicevox_data
fi
voice/.venv/bin/python voice/models.py
(cd app && npm install && npx install-electron)
node pull.js
echo "Mengunduh dan mengetes suara..."
voice/.venv/bin/python voice/server.py --selftest
node cek.js
echo "Selesai. Jalankan: ./run.sh"
