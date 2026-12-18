"""Unduh model suara dari rilis resmi sherpa-onnx dan periksa keutuhannya."""
import hashlib
import json
import sys
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
MODELS = ROOT / "models"
BASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
TTS_NAME = "kokoro-multi-lang-v1_0"
TTS_SHA = "60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4"
JA_NAME = "sherpa-onnx-supertonic-3-tts-int8-2026-05-11"
JA_SHA = "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427"
WHISPER_SHA = {"base": "911b2083efd7c0dca2ac3b358b75222660dc09fb716d64fbfc417ba6c99ff3de", "small": "486a46afbb7ba798507190ffe02fea2dd726049af212e774537efac6afb210a6"}
CONFIG = json.loads((ROOT.parent / "config.json").read_text(encoding="utf-8"))


def fetch(url, folder, sha=None):
    if (MODELS / folder / ".lengkap").exists():
        return
    MODELS.mkdir(exist_ok=True)
    archive = MODELS / (folder + ".tar.bz2")
    print("Mengunduh", folder)

    def progress(blocks, size, total):
        if total > 0:
            print(f"\r  {min(100, blocks * size * 100 // total)}%", end="", flush=True)

    urllib.request.urlretrieve(url, archive, progress)
    print()
    print("  Memeriksa dan mengekstrak, bisa beberapa menit...", flush=True)
    if sha:
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        if digest != sha:
            archive.unlink()
            sys.exit(f"Unduhan rusak atau berubah: {folder}")
    with tarfile.open(archive) as tar:
        for member in tar.getmembers():
            parts = Path(member.name).parts
            if member.name.startswith("/") or ".." in parts or not (member.isfile() or member.isdir()):
                sys.exit(f"Isi arsip mencurigakan: {member.name}")
        tar.extractall(MODELS)
    archive.unlink()
    # hemat disk: yang dipakai hanya versi int8
    for extra in (MODELS / folder).glob("*coder.onnx"):
        if folder.startswith("sherpa-onnx-whisper") and ".int8." not in extra.name:
            extra.unlink()
    (MODELS / folder / ".lengkap").touch()


if __name__ == "__main__":
    size = CONFIG["whisper"]
    fetch(f"{BASE}tts-models/{TTS_NAME}.tar.bz2", TTS_NAME, TTS_SHA)
    fetch(f"{BASE}tts-models/{JA_NAME}.tar.bz2", JA_NAME, JA_SHA)
    fetch(f"{BASE}asr-models/sherpa-onnx-whisper-{size}.tar.bz2", f"sherpa-onnx-whisper-{size}", WHISPER_SHA.get(size))
    print("Model suara siap.")
