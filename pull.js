// Unduh model Ollama yang tertulis di config.json
const { spawnSync } = require('child_process');
const { model } = require('./config.json');
process.exit(spawnSync('ollama', ['pull', model], { stdio: 'inherit' }).status ?? 1);
