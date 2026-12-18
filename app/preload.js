const { contextBridge, ipcRenderer } = require('electron');
const on = channel => callback => ipcRenderer.on(channel, (_, data) => callback(data));

contextBridge.exposeInMainWorld('mira', {
  chat: (message, id) => ipcRenderer.invoke('chat', message, id),
  idle: () => ipcRenderer.invoke('idle'),
  recordIdle: text => ipcRenderer.send('record-idle', text),
  onSegment: on('segment'),
  tts: (segment, emotion) => ipcRenderer.invoke('tts', segment, emotion),
  stt: bytes => ipcRenderer.invoke('stt', bytes),
  model: () => ipcRenderer.invoke('model'),
  importModel: filePath => ipcRenderer.invoke('import-model', filePath),
  renameCharacter: newName => ipcRenderer.invoke('rename-character', newName),
  dragStart: () => ipcRenderer.send('drag-start'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  ignoreMouse: value => ipcRenderer.send('ignore', value),
  settings: () => ipcRenderer.invoke('settings'),
  onChatter: on('chatter'),
  onVoiceChanged: on('voice-changed'),
  menu: () => ipcRenderer.send('menu'),
  onCursor: on('cursor'),
  onTalk: on('talk'),
  onModel: on('model-changed'),
  onOpenRename: on('open-rename'),
  setScale: delta => ipcRenderer.send('scale-step', delta),
});
