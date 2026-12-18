// Mesin suara: Cartesia (online), VOICEVOX (lokal), Supertonic (lokal, Jepang), Kokoro (lokal, Inggris).
const CHARACTERS = require('./characters');
const CARTESIA = 'https://api.cartesia.ai';
const VERSION = '2026-08-14';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// [kecepatan, nada, intonasi] VOICEVOX per emosi
const STYLE = {
  happy: [1.08, 0.03, 1.3], surprised: [1.12, 0.05, 1.4], angry: [1.08, -0.01, 1.35], sad: [0.9, -0.03, 0.85],
  shy: [0.94, 0.02, 1.1], pout: [0.98, 0, 1.25], calm: [0.95, 0, 1], neutral: [1.02, 0, 1.15],
};

// Nama gaya VOICEVOX yang cocok untuk tiap emosi, dicoba berurutan
const ACTING = {
  happy: ['喜び', 'たのしい', 'あまあま'], shy: ['あまあま', 'ささやき'], calm: ['おちつき'],
  angry: ['怒り', 'ツンツン', 'ツンギレ'], pout: ['ツンツン', '不機嫌'],
  sad: ['悲しみ', 'かなしい', 'なみだめ', 'しょんぼり'], surprised: ['びっくり', '驚き'],
};

// Pilih gaya akting dari pengisi suara yang sama dengan nomor dasar.
function actingStyle(speakers, base, emotion) {
  const speaker = speakers.find(s => s.styles.some(st => st.id === base));
  for (const name of (speaker && ACTING[emotion]) || []) {
    const style = speaker.styles.find(st => st.name === name);
    if (style) return style.id;
  }
  return base;
}

// local(request) memanggil mesin suara Python: { model, text, emotion, voice, pitch }
function create(config, local, log = console.log) {
  const key = process.env.CARTESIA_API_KEY || config.cartesiaKey;
  const voiceIds = new Map();
  let profile = CHARACTERS.mira, choice = { engine: config.voiceEngine || 'auto' };
  let engine = null, checked = 0;

  const headers = { Authorization: `Bearer ${key}`, 'Cartesia-Version': VERSION };
  const language = () => choice.lang || (config.voiceLanguage === 'en' ? 'en' : 'ja');

  async function cartesiaVoice(lang) {
    // nama di config hanya mengganti suara karakter utama
    const override = profile === CHARACTERS.mira ? (lang === 'ja' ? config.cartesiaVoiceJa : config.cartesiaVoiceEn) : '';
    const wanted = override || (lang === 'ja' ? profile.cartesiaJa : profile.cartesiaEn);
    if (UUID.test(wanted)) return wanted;
    if (voiceIds.has(wanted)) return voiceIds.get(wanted);
    const r = await fetch(`${CARTESIA}/voices?limit=50&q=${encodeURIComponent(wanted)}`, { headers, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`Cartesia menolak (${r.status}). Periksa cartesiaKey.`);
    const body = await r.json();
    const list = Array.isArray(body) ? body : body.data || [];
    const name = wanted.toLowerCase();
    const found = list.find(v => v.name.toLowerCase() === name) || list.find(v => v.name.toLowerCase().startsWith(name));
    if (!found) throw new Error(`Suara Cartesia "${wanted}" tidak ketemu. Salin ID suaranya ke config.json.`);
    voiceIds.set(wanted, found.id);
    return found.id;
  }

  async function cartesia(text, lang) {
    const r = await fetch(`${CARTESIA}/tts/bytes`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model_id: 'sonic-3.6', transcript: text, voice: await cartesiaVoice(lang), language: lang,
        output_format: { container: 'wav', encoding: 'pcm_s16le', sample_rate: 44100 },
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error(`Cartesia gagal (${r.status}): ${(await r.text()).slice(0, 200)}`);
    return new Uint8Array(await r.arrayBuffer());
  }

  let speakers = null;
  async function voicevox(text, emotion) {
    if (!speakers?.length) {
      const r = await fetch(`${config.voicevoxUrl}/speakers`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      speakers = r?.ok ? await r.json().catch(() => []) : [];
    }
    // gaya yang dipilih sendiri di menu dipakai apa adanya
    const speaker = choice.engine === 'voicevox' ? Number(choice.voice) : actingStyle(Array.isArray(speakers) ? speakers : [], profile.voicevox, emotion);
    const q = await fetch(`${config.voicevoxUrl}/audio_query?speaker=${speaker}&text=${encodeURIComponent(text)}`, { method: 'POST', signal: AbortSignal.timeout(30000) });
    if (!q.ok) throw new Error(`VOICEVOX gagal (${q.status})`);
    const query = await q.json();
    [query.speedScale, query.pitchScale, query.intonationScale] = STYLE[emotion] || STYLE.neutral;
    const r = await fetch(`${config.voicevoxUrl}/synthesis?speaker=${speaker}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query), signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) throw new Error(`VOICEVOX gagal (${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  }

  async function pick() {
    const wanted = choice.engine, lang = language();
    if (wanted === 'vvcore') return { name: 'vvcore', lang: 'ja' };
    if (wanted === 'edge') return { name: 'edge', lang };
    if (wanted === 'supertonic') return { name: 'supertonic', lang: 'ja' };
    if (wanted === 'kokoro') return { name: 'kokoro', lang: 'en' };
    if (wanted === 'auto') {
      return lang === 'ja' ? { name: 'vvcore', lang: 'ja' } : { name: 'edge', lang: 'en' };
    }
    return { name: 'vvcore', lang: 'ja' };
  }

  // Selama memakai suara bawaan, sesekali cek apakah layanan lain sudah tersedia.
  async function current() {
    if (!engine) {
      engine = await pick();
      log(`Mesin suara: ${engine.name} (${engine.lang})`);
    }
    return engine;
  }

  async function speak(segment, emotion) {
    const e = await current();
    const spokenJa = segment.ja || segment.en || segment.id || '';
    const english = async () => ({
      bytes: await local({ model: 'kokoro', text: segment.en, emotion, voice: profile.kokoro, pitch: 1.0 }),
      rate: 1,
    });
    const japanese = async () => ({
      bytes: await local({ model: 'supertonic', text: spokenJa, emotion, voice: profile.supertonic, pitch: 1.0 }),
      rate: 1,
    });
    // Jangan pernah melompat ke suara Inggris di tengah percakapan Jepang
    const isJaMode = e.lang === 'ja' || e.name === 'vvcore';
    try {
      const started = Date.now();
      let result;
      if (e.name === 'vvcore' && isJaMode) {
        const vvVoice = choice.engine === 'vvcore' && choice.voice !== undefined ? choice.voice : (profile.vvStyle ?? profile.voicevox ?? 2);
        result = { bytes: await local({ model: 'vvcore', text: spokenJa, emotion, voice: vvVoice, pitch: 1.0 }), rate: 1 };
      } else if (e.name === 'edge') {
        const edgeVoice = isJaMode ? (profile.edgeJa || 'ja-JP-NanamiNeural') : (profile.edgeEn || 'en-US-AvaNeural');
        result = { bytes: await local({ model: 'edge', text: isJaMode ? spokenJa : segment.en, emotion, voice: edgeVoice, pitch: 1.0 }), rate: 1 };
      } else {
        result = await (isJaMode ? japanese() : english());
      }
      log(`[waktu] suara ${((Date.now() - started) / 1000).toFixed(1)} dtk`);
      return result;
    } catch (error) {
      log(error.message);
      return isJaMode ? japanese() : english();
    }
  }

  // Ganti karakter atau suara saat aplikasi berjalan
  function use(nextProfile, nextChoice) {
    profile = nextProfile;
    choice = nextChoice || { engine: config.voiceEngine || 'auto' };
    engine = null;
  }

  return { current, speak, use, hasCartesia: Boolean(key) };
}

module.exports = { create, actingStyle };
