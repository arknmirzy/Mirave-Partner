import { Avatar } from './avatar.js';

const $ = id => document.getElementById(id);
const bubble = $('bubble'), input = $('text'), mic = $('mic'), live = $('live'), bar = $('bar');
const api = window.mira;
const avatar = new Avatar($('stage'));
window.avatar = avatar;

// ---------- Suara keluar + lipsync ----------
const audio = new AudioContext();
const analyser = audio.createAnalyser();
analyser.fftSize = 1024;
analyser.connect(audio.destination);
const wave = new Float32Array(analyser.fftSize);
const spectrum = new Uint8Array(analyser.frequencyBinCount);
let source = null, turn = 0, smooth = 0;

avatar.mouth = () => {
  if (!source) return { level: (smooth *= 0.55), bright: 0, mid: 0 };
  analyser.getFloatTimeDomainData(wave);
  analyser.getByteFrequencyData(spectrum);
  let sumSq = 0;
  for (let i = 0; i < wave.length; i++) sumSq += wave[i] * wave[i];
  const rms = Math.sqrt(sumSq / wave.length);
  // Kalibrasi tepat untuk rentang RMS VOICEVOX Core (0.01..0.12) agar suku kata terbuka-tertutup jelas
  const gated = Math.max(0, rms - 0.008);
  const target = Math.min(Math.pow(gated * 9.5, 0.78), 1);
  const rate = target > smooth ? 0.72 : 0.52;
  smooth = smooth + (target - smooth) * rate;
  let low = 1, mid = 0, high = 0;
  for (let i = 3; i < 16; i++) low += spectrum[i];
  for (let i = 16; i < 42; i++) mid += spectrum[i];
  for (let i = 42; i < 95; i++) high += spectrum[i];
  const total = low + mid + high;
  return {
    level: smooth < 0.02 ? 0 : smooth,
    bright: Math.min((high / total) * 2.4, 1),
    mid: Math.min((mid / total) * 2.1, 1),
  };
};

let warned = false;
function warnVoice() {
  if (warned) return;
  warned = true;
  setTimeout(() => say('My voice engine is not running. Check the terminal for the error.'), 4000);
}

function stopSpeaking() {
  turn++;
  source?.stop();
  source = null;
}

function playBuffer(buffer, rate = 1) {
  return new Promise(done => {
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    const node = audio.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = rate;
    node.connect(analyser);
    node.onended = () => { if (source === node) source = null; done(); };
    source = node;
    node.start();
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
let hideTimer;

// Balon: Inggris di atas, Indonesia di bawah
function say(en, id = '', keep = false) {
  clearTimeout(hideTimer);
  const lines = [['en', en], ['id', id]].filter(([, t]) => t).map(([cls, t]) => {
    const p = document.createElement('p');
    p.className = cls;
    p.textContent = t;
    return p;
  });
  bubble.replaceChildren(...lines);
  bubble.classList.add('show');
  bubble.scrollTop = 0;
  if (!keep) hideTimer = setTimeout(() => bubble.classList.remove('show'), 4000 + (en.length + id.length) * 45);
}

function hideSoon(delay = 1500) {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => bubble.classList.remove('show'), delay);
}

const AUTO_EMOTION_GESTURE = {
  angry: ['hips', 'shake'],
  pout: ['lookaway', 'hips', 'headtilt'],
  sad: ['lookaway', 'shy'],
  shy: ['shy', 'love', 'headtilt', 'lookaway'],
  happy: ['nod', 'peace', 'love', 'cheer', 'headtilt'],
  surprised: ['shrug', 'headtilt'],
  calm: ['headtilt', 'nod', 'none'],
};
function pickGesture(emotion, gesture) {
  if (gesture && gesture !== 'none') return gesture;
  const pool = AUTO_EMOTION_GESTURE[emotion];
  if (!pool || !pool.length) return 'none';
  return pool[Math.floor(Math.random() * pool.length)];
}

// Antrean kalimat: suara tiap kalimat langsung dibuat begitu kalimatnya tiba.
function speaker() {
  stopSpeaking();
  const mine = turn;
  const queue = [];
  let closed = false, wake = () => {};
  const clip = segment => api.tts({ ja: segment.ja, en: segment.en }, segment.emotion)
    .then(async ({ bytes, rate }) => ({ buffer: await audio.decodeAudioData(bytes.slice().buffer), rate }))
    .catch(() => { warnVoice(); return null; });
  const done = (async () => {
    await audio.resume();
    for (let i = 0; ; i++) {
      while (i >= queue.length && !closed) await new Promise(r => { wake = r; });
      if (mine !== turn) return;
      if (i >= queue.length) break;
      const { segment, sound } = queue[i];
      const ready = await sound;
      if (mine !== turn) return;
      avatar.setEmotion(segment.emotion);
      avatar.play(pickGesture(segment.emotion, segment.gesture));
      say(segment.en, segment.id, true);
      if (ready) await playBuffer(ready.buffer, ready.rate);
      else await sleep(900 + segment.en.length * 55);
      if (mine !== turn) return;
      await sleep(120);
    }
    if (!queue.length) return;
    hideSoon();
    setTimeout(() => { if (mine === turn) avatar.setEmotion('neutral'); }, 4500);
    if (live.classList.contains('on')) listen();
  })();
  return {
    push(segment) { if (mine === turn) { queue.push({ segment, sound: clip(segment) }); wake(); } },
    close() { closed = true; wake(); return done; },
  };
}

function perform(segments) {
  const s = speaker();
  segments.forEach(s.push);
  return s.close();
}

// ---------- Tingkah saat didiamkan ----------
const line = (emotion, gesture, ja, en, id) => ({ emotion, gesture, ja, en, id });
const IDLE_MIRA = [
  line('pout', 'hips', 'ねえ…もしかして、無視してる？', 'Hey... are you ignoring me?', 'Hei... kamu cuekin aku?'),
  line('sad', 'lookaway', '静かだね…ちょっとだけ、寂しいな。', "It's so quiet... I'm a little lonely.", 'Sepi banget... aku agak kesepian.'),
  line('happy', 'wave', 'ねえねえ、お水ちゃんと飲んだ？', 'Hey, did you drink some water?', 'Hei, sudah minum air belum?'),
  line('calm', 'stretch', 'ひまだなあ。ちょっと伸びしよっと。', 'So bored. Time for a stretch.', 'Bosan. Regangin badan dulu, ah.'),
  line('shy', 'shy', 'えへへ、ちょっと考え事してたの。', 'Hehe, I was just daydreaming.', 'Hehe, aku lagi melamun.'),
  line('happy', 'cheer', '頑張ってるね。応援してるよ！', "You're working hard. I'm cheering for you!", 'Kamu rajin banget. Aku dukung, ya!'),
  line('calm', 'think', 'うーん、次は何の話をしようかな。', 'Hmm, what should we talk about next?', 'Hmm, nanti ngobrol apa lagi, ya?'),
  line('surprised', 'shrug', 'えっ、今の何！？…あ、気のせいか。', 'Wait, what was that? Oh, never mind.', 'Eh, apa tadi? Oh, perasaanku saja.'),
  line('shy', 'lookaway', 'じーっと見てたら、ちょっと照れちゃうな。', "If I stare too long, I'll get embarrassed.", 'Kalau lihatin terus, aku jadi malu nih.'),
  line('happy', 'nod', '甘いもの食べたいなあ。抹茶とかどうかな？', 'I want something sweet. Maybe matcha?', 'Pengen yang manis-manis. Matcha enak kali ya?'),
  line('calm', 'bow', '目が疲れたら、少し休んでね？', 'If your eyes get tired, take a little break, okay?', 'Kalau matamu lelah, istirahat sebentar ya?'),
  line('pout', 'shake', 'もう、画面ばっかり見てずるいよ。', 'Hmph, staring only at the screen is unfair.', 'Huh, lihat layar terus nggak adil tahu.'),
  line('sad', 'none', '面白いこと思いついたのに、話す相手がいないよ。', 'I thought of something funny, with nobody to tell.', 'Aku kepikiran hal lucu, tapi nggak ada yang dengar.'),
  line('happy', 'wave', 'いつでも話しかけていいからね。待ってるよ！', 'You can talk to me anytime. I am waiting!', 'Kapan aja ajak aku ngobrol ya. Aku tungguin!'),
];
const IDLE_YUKI = [
  line('angry', 'hips', 'ふん。別に、待ってたわけじゃないんだからね。', "Hmph. It's not like I was waiting for you.", 'Huh. Bukan berarti aku nungguin kamu, ya.'),
  line('pout', 'hips', 'ずっと他の画面ばっかり見てる。妬いちゃうよ？', "You keep looking at other windows. I'm getting jealous.", 'Kamu lihat jendela lain terus. Aku cemburu, nih.'),
  line('angry', 'shake', 'その画面、私より面白いの？ひどい！', 'Is that screen more interesting than me? Rude!', 'Layar itu lebih seru dari aku? Jahat!'),
  line('happy', 'cheer', 'よっし、今日も気合入れていこう！', "Alright, let's keep the energy up today!", 'Oke, ayo tetap semangat hari ini!'),
  line('surprised', 'shrug', 'ねえ、さっきから何やってるの？見せてよ！', 'Hey, what have you been doing? Show me!', 'Hei, dari tadi ngapain sih? Kasih lihat dong!'),
  line('shy', 'lookaway', 'べ、別に退屈なんかしてないし！ちょっとだけだよ！', "I-I'm not bored or anything! Just a tiny bit!", 'B-bukan berarti aku bosan, ya! Cuma sedikit kok!'),
  line('calm', 'stretch', 'うー、肩こってきた…ちょっと休憩しよ？', 'Ugh, my shoulders feel stiff... break time?', 'Duh, bahu pegal... istirahat sebentar yuk?'),
  line('happy', 'wave', 'ねえねえ、お腹すかない？ラーメン食べたい！', 'Hey, are you hungry? I want ramen!', 'Hei, nggak lapar? Aku pengen makan ramen!'),
  line('pout', 'lookaway', '構ってくれないと、すねちゃうからね？', "If you don't pay attention to me, I'll sulk!", 'Kalau nggak diperhatiin, aku ngambek beneran nih!'),
  line('happy', 'nod', 'なんだかんだ言って、一緒にいるの楽しいね！', "Gotta admit, hanging out like this is fun!", 'Mau gimana juga, ngobrol bareng gini seru ya!'),
];

let idleRange = [18, 35], chatter = true, lastTouch = performance.now(), nextIdle = 22000;
let idleBag = [], idleInFlight = false;
function nextIdleFallback() {
  const pool = who?.id === 'yuki' ? IDLE_YUKI : IDLE_MIRA;
  if (!idleBag.length) {
    idleBag = pool.map((_, idx) => idx);
    for (let i = idleBag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [idleBag[i], idleBag[j]] = [idleBag[j], idleBag[i]];
    }
  }
  return pool[idleBag.pop()];
}
function touched() {
  lastTouch = performance.now();
  nextIdle = (idleRange[0] + Math.random() * (idleRange[1] - idleRange[0])) * 1000;
}
setInterval(async () => {
  if (!window.ready || busy || source || recorder || opening || input.value || idleInFlight) return touched();
  if (performance.now() - lastTouch < nextIdle) return;
  touched();
  if (chatter === false) {
    const pick = nextIdleFallback();
    avatar.setEmotion(pick.emotion);
    avatar.play(pick.gesture);
    setTimeout(() => { if (!source && !busy) avatar.setEmotion('neutral'); }, 5000);
    return;
  }
  idleInFlight = true;
  try {
    let segs = null;
    if (Math.random() < 0.72) {
      segs = await api.idle().catch(() => null);
    }
    if (!busy && !source && !input.value) {
      if (Array.isArray(segs) && segs.length) {
        perform(segs);
      } else {
        const fb = nextIdleFallback();
        api.recordIdle(fb.ja && fb.id ? `${fb.ja} [${fb.id}]` : (fb.ja || fb.en || fb.id));
        perform([fb]);
      }
    }
  } finally {
    idleInFlight = false;
  }
}, 1000);
input.addEventListener('input', () => {
  touched();
  if (!busy && !source && input.value.length === 1) {
    avatar.setEmotion('happy');
    avatar.play('nod');
  }
});
api.onChatter(value => { chatter = value; });
api.settings().then(s => {
  idleRange = Array.isArray(s.idleSeconds) ? s.idleSeconds : [18, 35];
  chatter = s.chatter !== false;
  touched();
});
window.idleNow = () => { lastTouch = -1e9; };

// ---------- Obrolan ----------
let busy = false, requestId = 0, active = null;
api.onSegment(({ id, segment }) => { if (active && id === active.id) active.queue.push(segment); });

async function ask(message) {
  const trimmed = message.trim();
  if (!trimmed || busy) return;
  if (/^\/name\s+/i.test(trimmed)) {
    const nextName = trimmed.replace(/^\/name\s+/i, '').trim();
    input.value = '';
    if (nextName) await api.renameCharacter(nextName);
    return;
  }
  busy = true;
  const queue = speaker();
  const id = ++requestId;
  active = { id, queue };
  input.value = '';
  say('...', '', true);
  avatar.setEmotion('happy');
  avatar.play('nod');
  try {
    await api.chat(message, id);
    // beri kesempatan pesan kalimat terakhir sampai sebelum antrean ditutup
    await sleep(30);
    busy = false;
    active = null;
    await queue.close();
  } catch (e) {
    busy = false;
    active = null;
    stopSpeaking();
    queue.close();
    avatar.setEmotion('sad');
    say(e.message.replace(/^Error invoking remote method '[^']+': Error: /, ''));
  }
}
bar.addEventListener('submit', e => { e.preventDefault(); ask(input.value); });

// ---------- Mikrofon: berhenti sendiri setelah hening ----------
let recorder = null, opening = false;
// Whisper butuh PCM mono 16 kHz
async function toPcm(blob) {
  const decoded = await audio.decodeAudioData(await blob.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
  const node = offline.createBufferSource();
  node.buffer = decoded;
  node.connect(offline.destination);
  node.start();
  const rendered = await offline.startRendering();
  return new Uint8Array(rendered.getChannelData(0).slice().buffer);
}

async function listen() {
  if (recorder) {
    recorder._manualStop = true;
    return recorder.stop();
  }
  if (opening || busy) return;
  opening = true;
  stopSpeaking();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
  } catch {
    live.classList.remove('on');
    return say("I can't open the microphone.");
  } finally { opening = false; }
  const chunks = [];
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
  const rec = (recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined));
  const meter = audio.createAnalyser();
  const input_ = audio.createMediaStreamSource(stream);
  input_.connect(meter);
  const data = new Float32Array(meter.fftSize);
  const started = performance.now();
  let heard = false, quietSince = 0, peakRms = 0;
  const watch = setInterval(() => {
    meter.getFloatTimeDomainData(data);
    const rms = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
    if (rms > peakRms) peakRms = rms;
    const now = performance.now();
    if (rms > 0.006) { heard = true; quietSince = 0; }
    else if (!quietSince) quietSince = now;
    if ((heard && quietSince && now - quietSince > 900) || (!heard && now - started > 7000) || now - started > 30000) rec.stop();
  }, 80);
  rec.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };
  rec.onstop = async () => {
    clearInterval(watch);
    input_.disconnect();
    stream.getTracks().forEach(t => t.stop());
    const wasManual = Boolean(rec._manualStop);
    const elapsed = performance.now() - started;
    recorder = null;
    mic.classList.remove('on');
    if (!heard && !(wasManual && elapsed > 400 && peakRms > 0.002)) {
      live.classList.remove('on');
      return say("I didn't hear anything.");
    }
    say('Hold on...', '', true);
    try {
      const bytes = await toPcm(new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }));
      const text = (await api.stt(bytes) || '').trim();
      if (text) ask(text); else say('Sorry, say that again?');
    } catch { say('My voice engine is not ready. Check the terminal.'); }
  };
  await audio.resume();
  rec.start(250);
  mic.classList.add('on');
  avatar.setEmotion('neutral');
  say("I'm listening.", 'Aku dengerin.', true);
}
mic.addEventListener('click', () => { mic.blur(); listen(); });
live.addEventListener('click', () => {
  live.blur();
  live.classList.toggle('on');
  if (live.classList.contains('on') && !recorder) listen();
  else if (!live.classList.contains('on')) recorder?.stop();
});
api.onTalk(listen);
$('gear').addEventListener('click', e => { e.currentTarget.blur(); api.menu(); });
api.onVoiceChanged(() => {
  if (busy) return;
  warned = false;
  touched();
  perform([line('happy', 'wave', 'この声はどうかな？', 'How does this voice sound?', 'Suara yang ini gimana?')]);
});

// ---------- Kursor, klik tembus, geser, sentuhan ----------
let drag = null, ignoring = null, lastHit = { x: 0, y: 0, at: 0, body: false };
function setIgnore(value) {
  if (value !== ignoring) api.ignoreMouse((ignoring = value));
}
api.onCursor(({ x, y }) => {
  avatar.lastCursorMove = performance.now();
  avatar.pointer.x = Math.max(-1, Math.min(1, (x - innerWidth / 2) / 500));
  avatar.pointer.y = Math.max(-1, Math.min(1, (innerHeight * 0.3 - y) / 500));
  const inside = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  const element = inside && document.elementFromPoint(x, y);
  const onUi = element && element.closest('#bar, #bubble.show, #rename-box:not(.hidden)');
  // membaca piksel dari GPU itu mahal: ulangi hanya kalau kursor pindah atau sudah agak lama
  const now = performance.now();
  if (inside && !onUi && (Math.abs(x - lastHit.x) + Math.abs(y - lastHit.y) > 3 || now - lastHit.at > 400))
    lastHit = { x, y, at: now, body: avatar.hit(x, y) };
  const onBody = inside && !onUi && lastHit.body;
  document.body.classList.toggle('near', Boolean(onUi || onBody) || document.activeElement === input);
  if (!drag) setIgnore(!(onUi || onBody));
});

const stage = $('stage');
stage.addEventListener('dragover', e => {
  if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
});
stage.addEventListener('drop', e => {
  e.preventDefault();
  const file = Array.from(e.dataTransfer?.files || []).find(f => /\.vrm$/i.test(f.name || ''));
  if (file?.path) api.importModel(file.path);
});
stage.addEventListener('wheel', e => {
  e.preventDefault();
  api.setScale(e.deltaY < 0 ? 0.06 : -0.06);
}, { passive: false });
stage.addEventListener('pointerdown', e => {
  if (e.button === 2) return api.menu();
  drag = { x: e.screenX, y: e.screenY, moved: 0, at: e.clientY, when: performance.now() };
  stage.setPointerCapture(e.pointerId);
  api.dragStart();
});
stage.addEventListener('pointermove', e => {
  if (drag) drag.moved = Math.max(drag.moved, Math.abs(e.screenX - drag.x) + Math.abs(e.screenY - drag.y));
});
stage.addEventListener('lostpointercapture', () => { drag = null; api.dragEnd(); });
stage.addEventListener('pointerup', () => {
  api.dragEnd();
  if (drag && drag.moved <= 4 && performance.now() - drag.when < 600 && !busy && !source) {
    const head = drag.at < innerHeight * 0.42;
    const headLines = [
      line('shy', 'shy', 'ひゃっ、頭なでるの？…もうちょっとだけね。', 'H-hey, headpats? Fine... a little more.', 'E-eh, kepalaku dielus? Ya sudah... sedikit lagi.'),
      line('shy', 'love', 'えへへ、なでなで大好き！ありがとう！', 'Hehe, I love headpats! Thank you!', 'Hehe, aku suka banget dielus! Makasih!'),
      line('happy', 'peace', 'わーい！ご褒美のなでなでだね！', 'Yay! Reward headpats!', 'Yey! Bonus elusan kepala nih!'),
      line('shy', 'lookaway', 'も、もう…顔が赤くなっちゃうよぉ。', 'S-stop... my face is turning red.', 'I-ih... mukaku jadi merah tahu.'),
    ];
    const bodyLines = who.id === 'yuki'
      ? [
          line('happy', 'peace', 'なになに？ユキに用？はい、ピース！', 'What, what? You need me? Peace!', 'Apa, apa? Butuh aku? Peace!'),
          line('happy', 'love', 'ほら、特別にハートあげる！', 'Here, a special heart just for you!', 'Nih, kasih love spesial buat kamu!'),
          line('pout', 'hips', 'こら、勝手につつかないでよ！', 'Hey, do not poke me out of nowhere!', 'Hei, jangan colek-colek sembarangan!'),
        ]
      : [
          line('happy', 'wave', 'はーい！どうしたの？', "Hi there! What's up?", 'Hai! Ada apa?'),
          line('happy', 'love', 'いつもありがとう！大好きだよ！', 'Thank you for always being here! Love you!', 'Makasih ya selalu ada! Sayang kamu!'),
          line('happy', 'peace', 'じゃじゃーん！元気出していこうね！', 'Ta-da! Let us stay cheerful!', 'Taraa! Tetap semangat ya!'),
          line('surprised', 'headtilt', 'わっ、びっくりした！呼んだ？', 'Whoa, you startled me! Did you call?', 'Wah, kaget! Kamu manggil aku?'),
        ];
    const pool = head ? headLines : bodyLines;
    perform([pool[Math.floor(Math.random() * pool.length)]]);
  }
  drag = null;
});

const renameBox = $('rename-box'), renameInput = $('rename-input');
api.onOpenRename(currentName => {
  if (!renameBox || !renameInput) return;
  renameInput.value = currentName || who.name || '';
  renameBox.classList.remove('hidden');
  renameInput.focus();
  renameInput.select();
});
$('rename-cancel')?.addEventListener('click', () => renameBox?.classList.add('hidden'));
renameBox?.addEventListener('submit', async e => {
  e.preventDefault();
  const next = (renameInput?.value || '').trim();
  renameBox.classList.add('hidden');
  if (next) await api.renameCharacter(next);
});

let who = { id: 'mira', name: 'Mira', jaName: 'ミラ' };
function greet() {
  input.placeholder = `Chat with ${who.name}`;
  const { name, jaName } = who;
  return perform([who.id === 'yuki'
    ? line('happy', 'cheer', `やっほー！${jaName}だよ。よろしくね！`, `Yo! I'm ${name}. Let's have some fun!`, `Yo! Aku ${name}. Ayo seru-seruan!`)
    : line('happy', 'wave', `こんにちは、${jaName}です。会えて嬉しいな。`, `Hi! I'm ${name}. Nice to see you!`, `Hai! Aku ${name}. Senang ketemu kamu.`)]);
}
api.onModel(async data => {
  try {
    stopSpeaking();
    await avatar.load(data.bytes.slice().buffer);
    who = data;
    idleBag = [];
    avatar.setProfile(who);
    touched();
    greet();
  } catch (e) { say(e.message); }
});
(async () => {
  const bytes = await api.model();
  await avatar.load(bytes.slice().buffer);
  who = await api.settings();
  avatar.setProfile(who);
  window.ready = true;
  greet();
})().catch(e => say('Could not load the character: ' + e.message));
