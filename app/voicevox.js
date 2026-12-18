// Menyalakan mesin VOICEVOX di belakang layar, tanpa membuka aplikasinya.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ENGINE_ID = 'VOICEVOX_Engine+074fc39e-678b-4c13-8916-ffca8d505d1d';

function candidates(config) {
  const home = os.homedir();
  const exe = process.platform === 'win32' ? 'run.exe' : 'run';
  const list = [config.voicevoxEngine, process.env.VOICEVOX_ENGINE];
  if (process.platform === 'win32') {
    const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    list.push(path.join(roaming, 'voicevox', 'vvpp-engines', ENGINE_ID, exe), path.join(local, 'Programs', 'VOICEVOX', 'vv-engine', exe));
  } else {
    list.push(
      path.join(home, '.config', 'voicevox', 'vvpp-engines', ENGINE_ID, exe),
      path.join(home, '.voicevox', 'vv-engine', exe),
      path.join(home, '.voicevox', 'squashfs-root', 'vv-engine', exe),
      path.join(home, '.voicevox', 'VOICEVOX', 'vv-engine', exe),
    );
  }
  return list.filter(Boolean);
}

const find = config => candidates(config).find(file => fs.existsSync(file) && fs.statSync(file).isFile()) || null;

async function running(config) {
  try { return (await fetch(`${config.voicevoxUrl}/version`, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; }
}

function start(config, log = console.log) {
  let child = null;
  const ready = (async () => {
    if (await running(config)) return true;
    const file = find(config);
    if (!file) { log('Mesin VOICEVOX tidak ditemukan di komputer ini.'); return false; }
    const url = new URL(config.voicevoxUrl);
    log('Menyalakan VOICEVOX:', file);
    child = spawn(file, ['--host', url.hostname, '--port', url.port || '50021'], { cwd: path.dirname(file), stdio: 'ignore', windowsHide: true });
    child.on('error', e => log('VOICEVOX gagal jalan:', e.message));
    for (let i = 0; i < 120 && child.exitCode === null; i++) {
      if (await running(config)) return true;
      await new Promise(r => setTimeout(r, 500));
    }
    log('VOICEVOX tidak merespons.');
    return false;
  })();
  return { ready, stop: () => child?.kill() };
}

async function speakers(config) {
  try {
    const r = await fetch(`${config.voicevoxUrl}/speakers`, { signal: AbortSignal.timeout(3000) });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}

module.exports = { find, start, speakers };
