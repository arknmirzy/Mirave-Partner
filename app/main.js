const { app, BrowserWindow, ipcMain, screen, Tray, Menu, globalShortcut, dialog, session, nativeImage, shell } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const brain = require('./brain');
const engines = require('./tts');
const CHARACTERS = require('./characters');

const root = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const token = crypto.randomBytes(24).toString('hex');
let win, tray, voiceProcess, voiceReady = Promise.resolve(false), history = [], state = {}, scale = 1;

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-transparent-visuals');
if (!app.requestSingleInstanceLock()) app.quit();

const dataFile = name => path.join(app.getPath('userData'), name);
const readJson = (name, fallback) => { try { return JSON.parse(fs.readFileSync(dataFile(name), 'utf8')); } catch { return fallback; } };
const writeJson = (name, value) => {
  const dest = dataFile(name);
  const tmp = dest + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, dest);
};

function startVoice() {
  const python = path.join(root, 'voice', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  if (!fs.existsSync(python)) return console.error('Mesin suara belum dipasang. Jalankan setup.');
  voiceProcess = spawn(python, [path.join(root, 'voice', 'server.py')], {
    stdio: 'inherit', windowsHide: true, env: { ...process.env, MIRA_TOKEN: token, PYTHONUTF8: '1' },
  });
  voiceProcess.on('error', e => console.error('Mesin suara gagal jalan:', e.message));
  voiceReady = waitVoice();
}

// Model suara butuh beberapa detik untuk dimuat; tunggu sampai siap.
async function waitVoice() {
  for (let i = 0; i < 240 && voiceProcess && voiceProcess.exitCode === null; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${config.voicePort}/health`, { headers: { 'X-Mira-Token': token } });
      if (r.ok) return true;
    } catch { /* belum siap */ }
    await new Promise(done => setTimeout(done, 500));
  }
  return false;
}

async function voice(route, options) {
  if (!(await voiceReady)) throw new Error('Mesin suara tidak aktif');
  const response = await fetch(`http://127.0.0.1:${config.voicePort}${route}`, {
    method: 'POST', ...options, headers: { ...options.headers, 'X-Mira-Token': token }, signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error('Mesin suara gagal');
  return response;
}

const speech = engines.create(config, async request => {
  const r = await voice('/tts', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
  return new Uint8Array(await r.arrayBuffer());
});

const asset = id => path.join(__dirname, 'assets', `${id}.vrm`);

function slugifyModel(filePath) {
  return path.basename(filePath, path.extname(filePath))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'custom';
}

function extractVrmName(filePath) {
  const fromFile = path.basename(filePath, path.extname(filePath))
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, c => c.toUpperCase())
    .slice(0, 32);
  try {
    const fd = fs.openSync(filePath, 'r');
    const hdr = Buffer.alloc(20);
    fs.readSync(fd, hdr, 0, 20, 0);
    const chunkLen = hdr.readUInt32LE(12);
    if (chunkLen > 0 && chunkLen < 2 * 1024 * 1024) {
      const jsonBuf = Buffer.alloc(chunkLen);
      fs.readSync(fd, jsonBuf, 0, chunkLen, 20);
      fs.closeSync(fd);
      const gltf = JSON.parse(jsonBuf.toString('utf8'));
      const metaName = (
        gltf?.extensions?.VRMC_vrm?.meta?.name ||
        gltf?.extensions?.VRM?.meta?.title ||
        ''
      ).trim();
      if (metaName && !/^(AvatarSample|VRM|Model|Sample)/i.test(metaName)) {
        return metaName.slice(0, 32);
      }
    } else {
      fs.closeSync(fd);
    }
  } catch {}
  return fromFile || 'Companion';
}

function characterId() {
  if (!state.model || !fs.existsSync(state.model)) return 'mira';
  const base = path.basename(state.model);
  if (base === 'mira.vrm') return 'mira';
  if (base === 'yuki.vrm') return 'yuki';
  if (base === 'shino.vrm') return 'shino';
  if (base === 'shibu.vrm') return 'shibu';
  return `custom-${slugifyModel(state.model)}`;
}

function profile() {
  const id = characterId();
  const base = CHARACTERS[id] || { ...CHARACTERS.custom, id, name: extractVrmName(state.model), jaName: extractVrmName(state.model) };
  const customName = state.customNames && state.customNames[id];
  return customName ? { ...base, name: customName, jaName: customName } : base;
}
const chatFile = () => `chat-${characterId()}.json`;
const savedVoice = () => (state.voices || {})[characterId()];

// Muat suara, bahasa, dan ingatan milik karakter yang sedang tampil
function loadCharacter() {
  const p = profile();
  const v = savedVoice();
  const activeChoice = v ? { ...v } : { engine: config.voiceEngine || 'auto' };
  if (state.lang && !activeChoice.lang) activeChoice.lang = state.lang;
  speech.use(p, activeChoice);
  history = readJson(chatFile(), []);
  if (win && !win.isDestroyed()) win.setTitle(p.name);
  tray?.setToolTip(p.name);
}

function chooseVoice(choice) {
  state.voices = { ...state.voices, [characterId()]: choice };
  if (choice.lang) {
    state.lang = choice.lang;
    config.voiceLanguage = choice.lang;
  }
  writeJson('state.json', state);
  loadCharacter();
  tray?.setContextMenu(menu());
  win.webContents.send('voice-changed');
}

function chooseLanguage(lang) {
  state.lang = lang;
  config.voiceLanguage = lang;
  const cur = savedVoice();
  if (cur) state.voices[characterId()] = { ...cur, lang };
  writeJson('state.json', state);
  loadCharacter();
  tray?.setContextMenu(menu());
  win.webContents.send('voice-changed');
}

function voiceMenu() {
  const now = savedVoice() || { engine: config.voiceEngine || 'auto' };
  // checkbox, bukan radio: di Linux grup radio mencentang pilihan sendiri
  const item = (label, choice, enabled = true) => ({
    label, type: 'checkbox', enabled,
    checked: now.engine === choice.engine && now.voice === choice.voice && now.lang === choice.lang,
    click: () => chooseVoice(choice),
  });
  return [
    item(`Automatic (${profile().name}'s anime voice)`, { engine: 'auto' }),
    { type: 'separator' },
    item('Shikoku Metan — Heroine (Auto Emotion)', { engine: 'vvcore', voice: 2, lang: 'ja' }),
    item('Shikoku Metan — Sweet / Gentle', { engine: 'vvcore', voice: 'exact:0', lang: 'ja' }),
    item('Shikoku Metan — Tsundere', { engine: 'vvcore', voice: 'exact:6', lang: 'ja' }),
    item('Zundamon — Cute & Cheerful (Auto Emotion)', { engine: 'vvcore', voice: 3, lang: 'ja' }),
    item('Kasukabe Tsumugi — Genki & Lively', { engine: 'vvcore', voice: 8, lang: 'ja' }),
    item('Amehare Hau — Soft & Caring', { engine: 'vvcore', voice: 10, lang: 'ja' }),
    item('Meimei Himari — Calm / Kuudere', { engine: 'vvcore', voice: 14, lang: 'ja' }),
    item('Kyushu Sora — Onee-san / Mature', { engine: 'vvcore', voice: 16, lang: 'ja' }),
    item('Namine Ritsu — Cool & Bold', { engine: 'vvcore', voice: 9, lang: 'ja' }),
    item('Chugoku Usagi — Quirky & Cute', { engine: 'vvcore', voice: 61, lang: 'ja' }),
    item('Kurono Takehiro — Anime Boy (Cool)', { engine: 'vvcore', voice: 11, lang: 'ja' }),
    item('Kenzaki Mesuo — Anime Guy (Calm)', { engine: 'vvcore', voice: 21, lang: 'ja' }),
  ];
}

function modelBytes() {
  const custom = state.model && fs.existsSync(state.model) ? state.model : asset('mira');
  return new Uint8Array(fs.readFileSync(custom));
}

function setModel(file) {
  if (!file || !fs.existsSync(file) || !/\.vrm$/i.test(file)) return;
  state.model = file;
  writeJson('state.json', state);
  loadCharacter();
  tray?.setContextMenu(menu());
  const p = profile();
  win.webContents.send('model-changed', { bytes: modelBytes(), name: p.name, jaName: p.jaName, id: p.id });
}

function clampScale(s) {
  return Math.round(Math.max(0.45, Math.min(1.4, Number(s) || 1)) * 100) / 100;
}

function resize(next) {
  scale = clampScale(next);
  state.scale = scale;
  writeJson('state.json', state);
  if (!win || win.isDestroyed()) return;
  const { workArea } = screen.getPrimaryDisplay();
  const [x, y] = win.getPosition();
  const [w, h] = win.getSize();
  const nw = Math.round(460 * scale), nh = Math.round(640 * scale);
  const nx = Math.max(workArea.x, Math.min(workArea.x + workArea.width - nw, x + w - nw));
  const ny = Math.max(workArea.y, Math.min(workArea.y + workArea.height - nh, y + h - nh));
  win.setBounds({ x: nx, y: ny, width: nw, height: nh });
  tray?.setContextMenu(menu());
}

function menu() {
  return Menu.buildFromTemplate([
    { label: 'Show / hide', click: () => (win.isVisible() ? win.hide() : win.show()) },
    { label: 'Talk (Ctrl+Alt+M)', click: () => win.webContents.send('talk') },
    { label: 'Talk when idle', type: 'checkbox', checked: state.chatter !== false, click: item => {
      state.chatter = item.checked;
      writeJson('state.json', state);
      win.webContents.send('chatter', item.checked);
    } },
    { label: 'Voice', submenu: voiceMenu() },
    { label: 'Language', submenu: [
      { label: 'Japanese Anime Voice (Sub: EN + ID)', type: 'checkbox', checked: (state.lang || config.voiceLanguage) !== 'en', click: () => chooseLanguage('ja') },
      { label: 'English Voice (Sub: EN + ID)', type: 'checkbox', checked: (state.lang || config.voiceLanguage) === 'en', click: () => chooseLanguage('en') },
    ] },
    { label: 'Character', submenu: [
      { label: 'Mira', type: 'checkbox', checked: characterId() === 'mira', click: () => setModel(asset('mira')) },
      { label: 'Yuki', type: 'checkbox', checked: characterId() === 'yuki', click: () => setModel(asset('yuki')) },
      { label: 'Shino', type: 'checkbox', checked: characterId() === 'shino', click: () => setModel(asset('shino')) },
      { label: 'Shibu', type: 'checkbox', checked: characterId() === 'shibu', click: () => setModel(asset('shibu')) },
      { type: 'separator' },
      { label: 'Import VRM model...', click: async () => {
        const r = await dialog.showOpenDialog({ filters: [{ name: 'VRM Model', extensions: ['vrm'] }], properties: ['openFile'] });
        if (!r.canceled && r.filePaths[0]) setModel(r.filePaths[0]);
      } },
      { label: `Rename "${profile().name}"...`, click: () => win?.webContents.send('open-rename', profile().name) },
    ] },
    { label: 'Size (Scroll on character)', submenu: [
      { label: 'Smaller (-10%)', click: () => resize(scale - 0.1) },
      { label: 'Larger (+10%)', click: () => resize(scale + 0.1) },
      { type: 'separator' },
      ...[['Tiny (50%)', 0.5], ['Compact (65%)', 0.65], ['Small (80%)', 0.8], ['Medium (100%)', 1], ['Large (125%)', 1.25]].map(([label, s]) => ({
        label, type: 'checkbox', checked: Math.abs(scale - s) < 0.03, click: () => resize(s),
      })),
    ] },
    { label: 'Forget conversation', click: () => { history = []; writeJson(chatFile(), history); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const nw = Math.round(460 * scale), nh = Math.round(640 * scale);
  win = new BrowserWindow({
    width: nw, height: nh,
    x: workArea.x + workArea.width - nw - 20, y: workArea.y + workArea.height - nh,
    transparent: true, frame: false, resizable: false, hasShadow: false, skipTaskbar: true,
    alwaysOnTop: true, fullscreenable: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, spellcheck: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
}

ipcMain.handle('model', modelBytes);
ipcMain.handle('import-model', (_, filePath) => {
  setModel(filePath);
  return true;
});
ipcMain.handle('rename-character', (_, newName) => {
  const clean = String(newName || '').replace(/[\r\n<>]/g, '').trim().slice(0, 32);
  if (!clean) return profile();
  const id = characterId();
  state.customNames = { ...state.customNames, [id]: clean };
  writeJson('state.json', state);
  loadCharacter();
  tray?.setContextMenu(menu());
  const p = profile();
  win.webContents.send('model-changed', { bytes: modelBytes(), name: p.name, jaName: p.jaName, id: p.id });
  return p;
});
ipcMain.handle('settings', () => {
  const p = profile();
  return { name: p.name, jaName: p.jaName, id: p.id, lang: state.lang || config.voiceLanguage || 'ja', idleSeconds: config.idleSeconds || [18, 35], chatter: state.chatter !== false };
});
ipcMain.handle('chat', async (event, message, id) => {
  const started = Date.now();
  let first = true;
  const { lang } = await speech.current();
  await brain.chat({ ...config, character: profile() }, history, String(message).slice(0, 4000), lang, segment => {
    if (first) console.log(`[waktu] kalimat pertama dari AI ${((Date.now() - started) / 1000).toFixed(1)} dtk`);
    first = false;
    event.sender.send('segment', { id, segment });
  });
  console.log(`[waktu] seluruh jawaban ${((Date.now() - started) / 1000).toFixed(1)} dtk`);
  writeJson(chatFile(), history);
});
ipcMain.handle('tts', async (_, segment, emotion) => speech.speak(segment, emotion));
ipcMain.handle('idle', async () => {
  const { lang } = await speech.current();
  const segs = await brain.idle({ ...config, character: profile() }, history, lang);
  const spoken = segs.map(s => {
    const sub = s.id || s.en;
    return (lang === 'ja' && s.ja && sub && s.ja !== sub) ? `${s.ja} [${sub}]` : (s.ja || sub);
  }).filter(Boolean).join(' ');
  if (spoken) {
    history.push({ role: 'assistant', content: spoken });
    history.splice(0, Math.max(0, history.length - 20));
    writeJson(chatFile(), history);
  }
  return segs;
});
ipcMain.on('record-idle', (_, text) => {
  const clean = String(text || '').trim().slice(0, 500);
  if (!clean) return;
  history.push({ role: 'assistant', content: clean });
  history.splice(0, Math.max(0, history.length - 20));
  writeJson(chatFile(), history);
});
ipcMain.handle('stt', async (_, bytes) => {
  const started = Date.now();
  const { text } = await (await voice('/stt', { headers: {}, body: bytes })).json();
  console.log(`[waktu] mendengar ${((Date.now() - started) / 1000).toFixed(1)} dtk`);
  return text;
});
// Posisi dihitung dari kursor asli, bukan dari event halaman yang bisa tertinggal saat jendela bergerak.
let grab = null;
ipcMain.on('drag-start', () => {
  const p = screen.getCursorScreenPoint();
  const [x, y] = win.getPosition();
  grab = { dx: p.x - x, dy: p.y - y };
});
ipcMain.on('drag-end', () => { grab = null; });
function followCursor(p) {
  if (!grab) return;
  const x = p.x - grab.dx, y = p.y - grab.dy;
  const [cx, cy] = win.getPosition();
  if (x === cx && y === cy) return;
  // ukuran ikut ditetapkan: di Windows dengan skala layar, setPosition bisa membesarkan jendela
  win.setBounds({ x, y, width: Math.round(460 * scale), height: Math.round(640 * scale) });
}
ipcMain.on('ignore', (_, value) => win.setIgnoreMouseEvents(Boolean(value)));
ipcMain.on('menu', () => menu().popup({ window: win }));
ipcMain.on('scale-step', (_, delta) => resize(scale + Number(delta || 0)));

app.whenReady().then(() => {
  state = readJson('state.json', {});
  if (state.lang) config.voiceLanguage = state.lang;
  scale = clampScale(state.scale || 1);
  loadCharacter();
  session.defaultSession.setPermissionCheckHandler((_, permission) => (
    permission === 'media' || permission === 'microphone' || permission === 'audioCapture'
  ));
  session.defaultSession.setPermissionRequestHandler((_, permission, done) => (
    done(permission === 'media' || permission === 'microphone' || permission === 'audioCapture')
  ));
  startVoice();
  brain.warmup(config);
  // Linux butuh jeda sebelum jendela transparan dibuat.
  setTimeout(() => {
    createWindow();
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
    tray.setToolTip('Mira');
    tray.setContextMenu(menu());
    globalShortcut.register('Control+Alt+M', () => win.webContents.send('talk'));
    // Posisi kursor dipakai untuk tatapan mata dan klik tembus (hanya kirim IPC saat kursor bergerak).
    let lastSent = { x: -1, y: -1 };
    setInterval(() => {
      if (win.isDestroyed() || !win.isVisible()) return;
      const p = screen.getCursorScreenPoint();
      followCursor(p);
      if (p.x === lastSent.x && p.y === lastSent.y && !grab) return;
      lastSent = { x: p.x, y: p.y };
      const b = win.getContentBounds();
      win.webContents.send('cursor', { x: p.x - b.x, y: p.y - b.y });
    }, 33);
  }, process.platform === 'linux' ? 400 : 0);
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { globalShortcut.unregisterAll(); voiceProcess?.kill(); });
