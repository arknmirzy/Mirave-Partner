// Otak: jawaban Ollama dipaksa berbentuk JSON dan dibaca mengalir, tiap kalimat langsung diteruskan.
const EMOTIONS = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'calm', 'shy', 'pout'];
const GESTURES = ['none', 'wave', 'nod', 'shake', 'think', 'shrug', 'cheer', 'shy', 'bow', 'hips', 'stretch', 'lookaway', 'love', 'peace', 'headtilt'];
const KANA = /[぀-ヿ一-鿿]/;

// State mood dinamis per karakter agar tiap model punya algoritma perilaku berbeda
const characterMoods = new Map();

function updateMood(character = {}, message = '') {
  const id = character.id || character.name || 'mira';
  const mood = characterMoods.get(id) || { warmth: 50, annoyance: 0, energy: 60 };
  const msg = message.toLowerCase();

  const isPraise = /\b(cantik|lucu|imut|gemes|pintar|keren|hebat|sayang|suka|makasih|terima kasih|cute|kawaii|smart|love|thanks|thank you)\b|(好き|かわいい|ありがとう)/.test(msg);
  const isRude = /\b(bodoh|tolol|jelek|goblok|berisik|bacot|benci|ngawur|gajelas|stupid|idiot|shut up|annoying|hate|baka|urusai)\b|(ばか|うるさい|嫌い)/.test(msg);
  const isGreeting = /^(hai|halo|hi|hello|hey|pagi|siang|sore|malam|ohayou|konnichiwa|おはよう|こんにちは|こんばんは)/.test(msg.trim());

  if (isRude) {
    mood.annoyance = Math.min(100, mood.annoyance + (character.archetype === 'energetic_tsundere' ? 45 : 35));
    mood.warmth = Math.max(0, mood.warmth - 10);
  } else if (isPraise) {
    mood.warmth = Math.min(100, mood.warmth + 15);
    mood.annoyance = Math.max(0, mood.annoyance - 20);
  } else {
    mood.annoyance = Math.max(0, mood.annoyance - 15);
    if (isGreeting) mood.energy = Math.min(100, mood.energy + 10);
  }
  characterMoods.set(id, mood);

  let directive = '';
  if (mood.annoyance >= 35) {
    directive = character.archetype === 'energetic_tsundere'
      ? 'Current mood: ANNOYED / FIERY TSUNDERE. Snap back playfully or sharply with emotion "angry" or "pout" and gesture "hips" or "shake".'
      : 'Current mood: HURT / SULKING. React with genuine upset or pouting using emotion "pout", "sad", or "angry" and gesture "lookaway" or "hips".';
  } else if (isPraise) {
    directive = character.archetype === 'energetic_tsundere'
      ? 'Current mood: FLUSTERED TSUNDERE. You were just complimented—act embarrassed/flustered ("shy" or "pout", gesture "shy" or "lookaway") while secretly happy.'
      : 'Current mood: TOUCHED / BLUSHING. You were praised—react warmly and shyly with emotion "shy" or "happy" and gesture "shy" or "nod".';
  } else if (isGreeting) {
    directive = 'Current mood: WELCOMING. Greet the user warmly with emotion "happy" and gesture "wave" or "cheer".';
  } else {
    directive = `Current mood: ${mood.warmth >= 65 ? 'AFFECTIONATE & LIVELY' : 'ATTENTIVE & ENGAGED'} (warmth ${mood.warmth}/100).`;
  }
  return { mood, directive };
}

function schema(lang, maxItems = 2) {
  const properties = {
    emotion: { type: 'string', enum: EMOTIONS },
    gesture: { type: 'string', enum: GESTURES },
    ...(lang === 'ja' ? { ja: { type: 'string' } } : {}),
    en: { type: 'string' },
    id: { type: 'string' },
  };
  return {
    type: 'object',
    properties: { segments: { type: 'array', minItems: 1, maxItems, items: { type: 'object', properties, required: Object.keys(properties) } } },
    required: ['segments'],
  };
}

function currentDateTimeContext() {
  const now = new Date();
  const daysEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const daysId = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthsId = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const d = now.getDay();
  const m = now.getMonth();
  const dd = String(now.getDate()).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${daysEn[d]} (${daysId[d]}), ${dd} ${monthsEn[m]} (${monthsId[m]}) ${yyyy}, ${hh}:${min} local time`;
}

function persona(name, lang, character = {}, moodDirective = '') {
  const userLabel = name || 'the user';
  const charName = character.name || 'Mira';
  const charJa = character.jaName || charName;
  return `You are ${charName} (${charJa}), an anime companion on ${userLabel}'s desktop. Stay in character as ${charName}.
Now: ${currentDateTimeContext()}.
Traits: ${character.personality || 'warm, lively, playful'}. Style: ${character.speechStyle || 'casual anime Japanese'}.
${moodDirective}
Rules:
- Reply directly in 1-2 short natural sentences (no markdown/emoji). Understand Indonesian slang naturally.
- For casual/roleplay questions (daydreaming, favorites), answer playfully in-character; never say "I don't know".
- For time/day/date/year, use the exact "Now" above. Never claim you ran commands or edited files.
- Output ONLY valid JSON: {"segments":[{"emotion":"...","gesture":"...","ja":${lang === 'ja' ? '"REQUIRED Japanese kana/kanji"' : '""'},"en":"English","id":"Indonesian"}]}.
- Example (if asked "kamu suka makan apa?"): {"segments":[{"emotion":"happy","gesture":"nod","ja":"甘いチョコが大好きだよ！","en":"I really love sweet chocolate!","id":"Aku suka banget sama cokelat manis!"}]}
- emotion: neutral|happy|sad|angry|surprised|calm|shy|pout. gesture: none|wave|nod|shake|think|shrug|cheer|shy|bow|hips|stretch|lookaway|love|peace|headtilt.
- Keep "ja", "en", "id" matching in meaning and using "${charName}".`;
}

function clean(item, lang = 'ja') {
  if (!item || typeof item !== 'object') return null;
  const text = key => (typeof item[key] === 'string'
    ? item[key]
        .replace(/[*_#`<>]/g, '')
        .replace(/[”"]\s*,\s*[“"](?:emotion|gesture|ja|en|id)[”"]\s*:[\s\S]*$/i, '')
        .replace(/\}\s*\]\s*\}[\s\S]*$/, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '');
  let ja = text('ja');
  let en = text('en');
  const id = text('id');
  // Jika model tertukar menaruh teks Jepang di kolom "en"
  if (!KANA.test(ja) && KANA.test(en)) {
    const tmp = ja;
    ja = en;
    en = tmp;
  }
  if (lang === 'ja' && !ja) ja = en || id;
  if (KANA.test(en)) en = '';
  if (!ja && !en && !id) return null;
  return {
    emotion: EMOTIONS.includes(item.emotion) ? item.emotion : 'neutral',
    gesture: GESTURES.includes(item.gesture) ? item.gesture : 'none',
    ja,
    en: en || id || ja,
    id: id || en,
  };
}

// Ambil objek segmen yang sudah lengkap dari JSON yang masih mengalir (mendukung {"segments":[...]} maupun objek datar).
function collector(onObject) {
  let text = '', pos = 0, depth = 0, start = -1, quoted = false, escaped = false;
  return piece => {
    text += piece;
    for (; pos < text.length; pos++) {
      const c = text[pos];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === '{') {
        if (depth === 0) start = pos;
        else if (depth === 1 && text.slice(0, pos).includes('"segments"')) start = pos;
        depth++;
      } else if (c === '}' && depth > 0) {
        depth--;
        if (depth === 1 && text.slice(0, start).includes('"segments"')) {
          try { onObject(JSON.parse(text.slice(start, pos + 1))); } catch {}
        } else if (depth === 0 && !text.includes('"segments"')) {
          try { onObject(JSON.parse(text.slice(start, pos + 1))); } catch {}
        }
      }
    }
  };
}

async function chat(config, history, message, lang, onSegment, attempt = 0) {
  // Keep only recent 6 clean turns for fast prompt evaluation
  const cleanHistory = history.slice(-6).map(h => {
    if (h.role === 'assistant' && typeof h.content === 'string' && h.content.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(h.content);
        if (Array.isArray(parsed.segments)) {
          return { role: 'assistant', content: parsed.segments.map(s => (lang === 'ja' ? (s.ja || s.en) : (s.en || s.id))).filter(Boolean).join(' ') };
        }
      } catch {}
    }
    return h;
  });
  const { directive } = updateMood(config.character, message);
  const messages = [{ role: 'system', content: persona(config.userName, lang, config.character, directive) }, ...cleanHistory, { role: 'user', content: message }];
  const baseTemp = config.character?.temperature ?? 0.48;
  let response;
  try {
    response = await fetch(config.ollamaUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.model,
        stream: true,
        keep_alive: '15m',
        format: 'json',
        messages,
        options: {
          temperature: attempt > 0 ? Math.min(0.75, baseTemp + 0.18) : baseTemp,
          top_p: config.character?.topP ?? 0.9,
          repeat_penalty: attempt > 0 ? 1.24 : 1.15,
          num_ctx: 1024,
          num_predict: 180,
        },
      }),
      signal: AbortSignal.timeout(180000),
    });
  } catch { throw new Error("I can't reach Ollama. Please start it first."); }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(`Ollama: ${data.error || response.status}. Try: ollama pull ${config.model}`);
  }

  const segments = [];
  let abortedRepeat = false;
  const feed = collector(item => {
    const segment = clean(item, lang);
    if (!segment || segments.length >= 2) return;
    segments.push(segment);
    onSegment?.(segment);
  });
  const read = line => {
    if (!line.trim()) return;
    const data = JSON.parse(line);
    if (data.error) {
      if (/repeat limit/i.test(data.error)) {
        abortedRepeat = true;
        return;
      }
      throw new Error('Ollama: ' + data.error);
    }
    feed(data.message?.content || '');
  };
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    lines.forEach(read);
    if (abortedRepeat) break;
  }
  if (!abortedRepeat) read(buffer);
  if (!segments.length && attempt === 0) {
    return chat(config, history, message, lang, onSegment, 1);
  }
  if (!segments.length) throw new Error('I blanked out. Ask me again?');
  const plainReply = segments.map(s => {
    const sub = s.id || s.en;
    return (lang === 'ja' && s.ja && sub && s.ja !== sub) ? `${s.ja} [${sub}]` : (s.ja || sub);
  }).filter(Boolean).join(' ');
  history.push({ role: 'user', content: message }, { role: 'assistant', content: plainReply });
  history.splice(0, Math.max(0, history.length - 20));
  return segments;
}

// Muat model ke memori sejak awal dengan num_ctx sama agar tidak realokasi KV-cache.
function warmup(config) {
  fetch(config.ollamaUrl + '/api/generate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.model, keep_alive: '15m', options: { num_ctx: 1024 } }),
  }).catch(() => {});
}

const IDLE_TOPICS = [
  'playfully complain that the user has been quiet or ignoring you for a bit',
  'share a cute random daydream or silly shower thought',
  'ask what the user is focusing on right now on their screen',
  'remind the user gently to take a sip of water or rest their eyes',
  'crave a snack or drink (like matcha, ramen, melonpan, or iced coffee)',
  'comment on the current time of day naturally',
  'do a sleepy stretch or yawn because it feels cozy and quiet',
  'tease the user lightly in your character style',
  'wonder aloud about something fun you want to talk about next',
  'act a little shy after realizing you were staring at the user',
  'cheer the user on warmly with whatever they are working on',
  'make a cute observation about how peaceful or busy the desktop feels',
];

async function idle(config, history, lang) {
  const hour = new Date().getHours();
  const timeOfDay = hour < 11 ? 'morning' : hour < 15 ? 'afternoon' : hour < 19 ? 'evening' : 'late night';
  const topic = IDLE_TOPICS[Math.floor(Math.random() * IDLE_TOPICS.length)];
  const recent = history.slice(-4).map(h => h.content).filter(Boolean).join(' | ');
  const prompt = `[SPONTANEOUS IDLE THOUGHT - ${timeOfDay}]
You haven't heard from the user for a little while. Say ONE short, spontaneous, natural anime line to break the silence.
Topic inspiration: ${topic}.
${recent ? `Recent context (optional to reference lightly): ${recent.slice(0, 240)}` : ''}
Pick a fitting emotion and gesture. Make it feel fresh, natural, and in-character.`;

  const messages = [
    { role: 'system', content: persona(config.userName, lang, config.character, 'Current mode: SPONTANEOUS IDLE. Keep it 1 short lively sentence.') },
    { role: 'user', content: prompt },
  ];
  const response = await fetch(config.ollamaUrl + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      stream: false,
      keep_alive: '15m',
      format: 'json',
      messages,
      options: {
        temperature: Math.min(0.85, (config.character?.temperature ?? 0.5) + 0.25),
        top_p: 0.94,
        repeat_penalty: 1.18,
        num_ctx: 1024,
        num_predict: 120,
      },
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('idle failed');
  const data = await response.json();
  const parsed = JSON.parse(data.message?.content || '{}');
  const list = Array.isArray(parsed.segments) ? parsed.segments.map(s => clean(s, lang)).filter(Boolean) : [];
  if (!list.length) throw new Error('empty idle');
  return [list[0]];
}

module.exports = { chat, idle, warmup, clean, collector };
