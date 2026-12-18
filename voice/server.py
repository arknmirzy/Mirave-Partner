"""Mesin suara lokal (VOICEVOX Core anime + sherpa-onnx fallback)."""
import asyncio
import io
import json
import os
import re
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import sherpa_onnx

try:
    from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile
    HAVE_VV_CORE = True
except ImportError:
    HAVE_VV_CORE = False

try:
    import edge_tts
    HAVE_EDGE = True
except ImportError:
    HAVE_EDGE = False

from models import CONFIG, JA_NAME, MODELS, TTS_NAME
from normalize import normalize

TOKEN = os.environ.get("MIRA_TOKEN", "")
THREADS = max(1, min(2, os.cpu_count() or 2))
# kecepatan bicara per emosi supaya tidak datar
SPEED = {"happy": 1.07, "surprised": 1.12, "angry": 1.06, "sad": 0.90, "calm": 0.96,
         "shy": 0.97, "pout": 0.99, "neutral": 1.02}

# Parameter AudioQuery VOICEVOX Core per emosi: (speed_scale, pitch_scale, intonation_scale, volume_scale)
VV_STYLE_PARAMS = {
    "happy": (1.08, 0.04, 1.35, 1.05),
    "surprised": (1.13, 0.06, 1.45, 1.08),
    "angry": (1.10, -0.03, 1.50, 1.12),
    "sad": (0.86, -0.05, 0.78, 0.92),
    "shy": (0.92, 0.03, 1.15, 0.94),
    "pout": (0.96, 0.02, 1.35, 1.02),
    "calm": (0.93, -0.01, 0.95, 0.98),
    "neutral": (1.02, 0.00, 1.12, 1.00),
}

# Pemetaan otomatis style akting asli per karakter VOICEVOX
VV_ACTING_MAP = {
    2: {"happy": 0, "shy": 0, "angry": 6, "pout": 6, "calm": 4},         # 四国めたん
    3: {"happy": 1, "shy": 1, "angry": 7, "pout": 7, "calm": 5},         # ずんだもん
    16: {"happy": 15, "shy": 15, "angry": 18, "pout": 18, "calm": 17},   # 九州そら
    9: {"angry": 65, "pout": 65},                                        # 波音リツ
    61: {"surprised": 62, "shy": 63, "sad": 64},                         # 中国うさぎ
}

# urutan suara perempuan Amerika di Kokoro v1.0
VOICES = ["af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole",
          "af_nova", "af_river", "af_sarah", "af_sky"]


def clean_audio(samples, sample_rate):
    arr = np.asarray(samples, dtype=np.float32)
    if arr.size == 0:
        return arr
    # Trim leading/trailing near-silence
    mask = np.abs(arr) > 0.008
    if np.any(mask):
        idx = np.where(mask)[0]
        pad = int(sample_rate * 0.04)
        arr = arr[max(0, idx[0] - pad):min(arr.size, idx[-1] + pad)]
    # Smooth 8ms fade-in/out to remove clicks/pops
    fade = min(int(sample_rate * 0.008), arr.size // 4)
    if fade > 1:
        ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
        arr[:fade] *= ramp
        arr[-fade:] *= ramp[::-1]
    peak = float(np.max(np.abs(arr))) if arr.size else 1.0
    if peak > 0.01:
        arr = arr * (0.90 / max(peak, 0.90))
    return arr


# Pemetaan style_id -> file VVM agar VVM lain dimuat hanya saat dipakai (hemat RAM)
VV_STYLE_VVM = {
    14: "1.vvm",
    15: "2.vvm", 16: "2.vvm", 17: "2.vvm", 18: "2.vvm",
    9: "3.vvm", 65: "3.vvm", 61: "3.vvm", 62: "3.vvm", 63: "3.vvm", 64: "3.vvm",
    11: "4.vvm", 21: "4.vvm",
}

def find_vv_ort_lib(vv_dir: Path):
    for sub in (vv_dir / "onnxruntime" / "lib", vv_dir / "onnxruntime" / "bin", vv_dir / "onnxruntime"):
        if not sub.exists():
            continue
        for pat in ("voicevox_onnxruntime.dll", "libvoicevox_onnxruntime.so*", "libvoicevox_onnxruntime*.dylib"):
            found = list(sub.glob(pat))
            if found:
                return found[0]
    return None

class Engine:
    def __init__(self):
        self._tts = None
        self._ja = None
        self._asr = None
        self.voice = VOICES.index("af_heart")
        self.tts_lock, self.asr_lock, self.vv_lock = threading.Lock(), threading.Lock(), threading.Lock()
        self.vv = None
        self._vv_models_dir = None
        self._vv_loaded = set()
        if HAVE_VV_CORE:
            vv_dir = Path(__file__).parent / "voicevox_data"
            ort_lib = find_vv_ort_lib(vv_dir)
            dict_dirs = [p for p in (vv_dir / "dict").iterdir() if p.is_dir()] if (vv_dir / "dict").exists() else []
            vvm_dir = vv_dir / "models" / "vvms"
            if ort_lib and dict_dirs and vvm_dir.exists():
                try:
                    ort = Onnxruntime.load_once(filename=str(ort_lib))
                    ojt = OpenJtalk(dict_dirs[0])
                    self.vv = Synthesizer(ort, ojt)
                    self._vv_models_dir = vvm_dir
                    if (vvm_dir / "0.vvm").exists():
                        with VoiceModelFile.open(vvm_dir / "0.vvm") as m:
                            self.vv.load_voice_model(m)
                        self._vv_loaded.add("0.vvm")
                    print("VOICEVOX Core siap (hemat RAM: lazy VVM).", file=sys.stderr)
                except Exception as err:
                    print("VOICEVOX Core gagal dimuat:", err, file=sys.stderr)

    def _get_kokoro(self):
        if self._tts is None:
            t = MODELS / TTS_NAME
            self._tts = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
                kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
                    model=str(t / "model.onnx"), voices=str(t / "voices.bin"), tokens=str(t / "tokens.txt"),
                    data_dir=str(t / "espeak-ng-data"), lexicon=str(t / "lexicon-us-en.txt")),
                num_threads=THREADS)))
        return self._tts

    def _get_supertonic(self):
        if self._ja is None:
            j = MODELS / JA_NAME
            self._ja = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
                supertonic=sherpa_onnx.OfflineTtsSupertonicModelConfig(
                    duration_predictor=str(j / "duration_predictor.int8.onnx"),
                    text_encoder=str(j / "text_encoder.int8.onnx"),
                    vector_estimator=str(j / "vector_estimator.int8.onnx"),
                    vocoder=str(j / "vocoder.int8.onnx"),
                    tts_json=str(j / "tts.json"),
                    unicode_indexer=str(j / "unicode_indexer.bin"),
                    voice_style=str(j / "voice.bin")),
                num_threads=THREADS)))
        return self._ja

    def _get_asr(self):
        if self._asr is None:
            size = CONFIG["whisper"]
            w = MODELS / f"sherpa-onnx-whisper-{size}"
            self._asr = sherpa_onnx.OfflineRecognizer.from_whisper(
                encoder=str(w / f"{size}-encoder.int8.onnx"), decoder=str(w / f"{size}-decoder.int8.onnx"),
                tokens=str(w / f"{size}-tokens.txt"), language=CONFIG.get("listenLanguage", "en"), num_threads=THREADS)
        return self._asr

    def _ensure_vv_style(self, style_id):
        vvm_name = VV_STYLE_VVM.get(style_id, "0.vvm")
        if vvm_name not in self._vv_loaded and self._vv_models_dir:
            p = self._vv_models_dir / vvm_name
            if p.exists():
                with VoiceModelFile.open(p) as m:
                    self.vv.load_voice_model(m)
                self._vv_loaded.add(vvm_name)

    def speak_vvcore(self, text, emotion, voice=None):
        if not self.vv:
            raise RuntimeError("VOICEVOX Core not initialized")
        raw = str(voice if voice is not None else 2)
        exact = raw.startswith("exact:")
        base_id = int(raw.split(":", 1)[1]) if exact else int(raw)
        style_id = base_id if exact else VV_ACTING_MAP.get(base_id, {}).get(emotion or "neutral", base_id)
        cleaned = text.replace("<", "").replace(">", "").strip()
        if not cleaned:
            raise ValueError("empty text")
        spd, pch, into, vol = VV_STYLE_PARAMS.get(emotion or "neutral", (1.02, 0.0, 1.12, 1.0))
        with self.vv_lock:
            self._ensure_vv_style(style_id)
            q = self.vv.create_audio_query(cleaned, style_id)
            q.speed_scale = spd
            q.pitch_scale = pch
            q.intonation_scale = into
            q.volume_scale = vol
            wav = self.vv.synthesis(q, style_id)
        return bytes(wav), "audio/wav"

    def speak_edge(self, text, emotion, voice=None):
        if not HAVE_EDGE:
            raise RuntimeError("edge-tts not installed")
        v = str(voice or "ja-JP-NanamiNeural").split("|", 1)[0]
        cleaned = text.replace("<", "").replace(">", "").strip()
        if not cleaned:
            raise ValueError("empty text")

        async def _run():
            comm = edge_tts.Communicate(cleaned, v)
            buf = io.BytesIO()
            async for chunk in comm.stream():
                if chunk["type"] == "audio":
                    buf.write(chunk["data"])
            return buf.getvalue()

        data = asyncio.run(_run())
        if not data:
            raise RuntimeError("edge-tts returned empty audio")
        return data, "audio/mpeg"

    def speak(self, text, emotion, voice=None, model="vvcore", pitch=None):
        if model == "vvcore":
            try:
                return self.speak_vvcore(text, emotion, voice)
            except Exception as err:
                print("VOICEVOX Core fallback:", err, file=sys.stderr)
                model = "supertonic"
                voice = 1
        if model == "edge":
            try:
                return self.speak_edge(text, emotion, voice)
            except Exception as err:
                print("Edge TTS fallback ke lokal:", err, file=sys.stderr)
                model = "supertonic" if str(voice or "").startswith("ja-") else "kokoro"
                voice = 1 if model == "supertonic" else "af_heart"
        g = sherpa_onnx.GenerationConfig()
        g.speed = SPEED.get(emotion, 1.02)
        if model == "supertonic":
            # 0..4 adalah suara perempuan; num_steps=24 agar jauh lebih jernih dan tidak robotik
            g.sid, g.num_steps, g.extra = max(0, min(4, int(voice or 0))), 24, {"lang": "ja"}
            engine, spoken = self._get_supertonic(), text.replace("<", "").replace(">", "")
        else:
            g.sid = VOICES.index(voice) if voice in VOICES else self.voice
            engine, spoken = self._get_kokoro(), normalize(text)
        with self.tts_lock:
            audio = engine.generate(spoken, g)
        samples = clean_audio(audio.samples, audio.sample_rate)
        pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
        out = io.BytesIO()
        with wave.open(out, "wb") as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(audio.sample_rate)
            f.writeframes(pcm.tobytes())
        return out.getvalue(), "audio/wav"

    def listen(self, samples, rate=16000):
        # Whisper membaca maksimal 30 detik per potongan
        if len(samples) < int(rate * 0.2):
            return ""
        texts = []
        asr = self._get_asr()
        with self.asr_lock:
            for start in range(0, len(samples), rate * 29):
                stream = asr.create_stream()
                stream.accept_waveform(rate, samples[start:start + rate * 29])
                asr.decode_stream(stream)
                raw = stream.result.text.strip()
                cleaned = re.sub(r"\[(?:BLANK_AUDIO|SILENCE|MUSIC|NOISE)\]", "", raw, flags=re.IGNORECASE).strip()
                if cleaned:
                    texts.append(cleaned)
        return " ".join(texts).strip()


def make_handler(engine, token, port):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, code, data=b"", kind="application/json"):
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def allowed(self):
            host_ok = self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")
            return host_ok and token and self.headers.get("X-Mira-Token") == token

        def do_GET(self):
            if self.path == "/health" and self.allowed():
                return self.reply(200, json.dumps({"ok": True, "vvcore": bool(engine.vv), "edge": HAVE_EDGE}).encode())
            self.reply(403)

        def do_POST(self):
            if not self.allowed():
                return self.reply(403)
            length = int(self.headers.get("Content-Length") or 0)
            if not 0 < length <= 4_000_000:
                return self.reply(400)
            body = self.rfile.read(length)
            try:
                if self.path == "/tts":
                    data = json.loads(body)
                    audio_bytes, mime = engine.speak(str(data["text"])[:2000], data.get("emotion"), data.get("voice"),
                                                     data.get("model"), data.get("pitch"))
                    return self.reply(200, audio_bytes, mime)
                if self.path == "/stt":
                    text = engine.listen(np.frombuffer(body, dtype="<f4"))
                    return self.reply(200, json.dumps({"text": text}).encode())
                self.reply(404)
            except Exception as error:
                print("Suara gagal:", error, file=sys.stderr)
                self.reply(500)

        def log_message(self, *args):
            pass

    return Handler


def selftest():
    engine = Engine()
    sentence = "Hi, I am Mira. I am really happy to meet you today."
    data, _ = engine.speak(sentence, "happy")
    out = Path(__file__).parent.parent / "tes-suara.wav"
    out.write_bytes(data)
    with wave.open(io.BytesIO(data)) as f:
        samples = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2").astype("float32") / 32768
        rate = f.getframerate()
    heard = engine.listen(samples, rate)
    print("Diucapkan :", sentence)
    print("Terdengar :", heard)
    print("Contoh suara:", out)
    if "happy" not in heard.lower():
        sys.exit("TES SUARA GAGAL")
    japanese, _ = engine.speak("こんにちは、ミラです。", "happy", 1, "supertonic")
    (out.parent / "tes-suara-jepang.wav").write_bytes(japanese)
    print("TES SUARA LULUS")


class LocalHTTPServer(ThreadingHTTPServer):
    daemon_threads = True


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
    else:
        port = int(CONFIG["voicePort"])
        # buka port setelah model siap, jadi /health berarti benar-benar siap
        engine = Engine()
        try:
            LocalHTTPServer(("127.0.0.1", port), make_handler(engine, TOKEN, port)).serve_forever()
        except KeyboardInterrupt:
            pass
