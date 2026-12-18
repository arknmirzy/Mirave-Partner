// Cek otak AI dan kecepatannya di komputer ini: jalankan `node cek.js`
const config = require('./config.json');
const brain = require('./app/brain');
(async () => {
  for (const question of ['Hi, who are you?', 'I finally fixed a really nasty bug!']) {
    const start = Date.now();
    let first = 0;
    console.log('\nKamu:', question);
    await brain.chat(config, [], question, config.voiceLanguage, s => {
      first = first || (Date.now() - start) / 1000;
      console.log(`Mira [${s.emotion}/${s.gesture}]\n  JA: ${s.ja}\n  EN: ${s.en}\n  ID: ${s.id}`);
    });
    console.log(`Kalimat pertama ${first.toFixed(1)} dtk, seluruhnya ${((Date.now() - start) / 1000).toFixed(1)} dtk`);
  }
  console.log('\nTES OTAK AI LULUS');
})().catch(e => { console.error('TES OTAK AI GAGAL:', e.message); process.exit(1); });
