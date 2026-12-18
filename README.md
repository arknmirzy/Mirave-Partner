# Mira

Teman AI berkarakter anime 3D yang melayang di desktop. Windows dan Linux. Semua proses AI jalan di komputer sendiri.

## Kebutuhan
- Node.js 20+, Python 3.10 sampai 3.13, Ollama
- RAM 8 GB minimal, 16 GB lebih nyaman. GPU tidak wajib.
- Internet hanya saat pemasangan (unduh beberapa GB)

## Pasang dan jalankan
| | Windows | Linux |
|---|---|---|
| Sekali di awal | klik `setup.bat` | `./setup.sh` |
| Setiap kali | klik `run.bat` | `./run.sh` |

## Cara pakai
- Dekatkan kursor ke Mira untuk memunculkan kolom chat.
- Tombol mikrofon atau `Ctrl+Alt+M` untuk bicara; berhenti sendiri saat kamu diam.
- Tombol gelombang: ngobrol terus tanpa klik.
- Klik kepala atau badan untuk reaksi. Tahan lalu geser untuk memindahkan.
- Klik kanan (atau ikon tray): ganti karakter, ukuran, lupakan obrolan, keluar.

## Suara
Ganti suara langsung dari Mira: tombol pengaturan di kolom chat, atau klik kanan > Voice.

Bawaan (`"voiceEngine": "auto"`): Cartesia kalau ada kunci, kalau tidak VOICEVOX yang sedang berjalan,
kalau tidak ada juga suara Jepang bawaan (Supertonic). Dengan `voiceLanguage: en` dipakai Kokoro.
Mira dan Yuki punya suara dan kepribadian berbeda; pilihan suara disimpan per karakter.
Ubah bawaannya di `app/characters.js`.

- **Cartesia (suara Aiko, online):** daftar di https://play.cartesia.ai, buat API key, tempel ke `cartesiaKey`.
  Teks jawaban dikirim ke server Cartesia. Paket gratis punya kuota bulanan dan untuk pemakaian pribadi.
  Jangan bagikan `config.json` yang berisi kunci.
- **VOICEVOX (Jepang, lokal):** pasang dari https://voicevox.hiroshiba.jp dan buka sekali sampai selesai mengunduh mesinnya.
  Setelah itu aplikasinya tidak perlu dibuka: Mira menyalakan mesinnya sendiri. Kalau tidak ketemu, isi `voicevoxEngine`
  dengan lokasi file `run` (Linux) atau `run.exe` (Windows).
  Mira memakai 四国めたん dan Yuki memakai ずんだもん; gayanya berganti mengikuti emosi.
  Ikuti syarat pakai tiap karakter dan cantumkan kredit (mis. "VOICEVOX:四国めたん") kalau hasilnya dipublikasikan.
- `voiceLanguage`: `ja` atau `en`.

## Atur (`config.json`, lalu jalankan ulang)
- `model`: model Ollama. Lebih kecil = lebih cepat, tapi bahasa Jepang dan Indonesianya lebih lemah.
- `listenLanguage`: bahasa yang kamu ucapkan ke mikrofon (`en`, `id`, atau `ja`).
- `whisper`: `base` (cepat) atau `small` (lebih akurat).
- `idleSeconds`: jeda acak sebelum Mira bertingkah sendiri.
- `userName`: namamu.

## Kalau lambat
Lihat baris `[waktu]` di terminal: terlihat bagian mana yang lama (mendengar, AI, atau suara).
`ollama ps` menunjukkan apakah model jalan di GPU atau CPU.

## Karakter sendiri
Buat di VRoid Studio, ekspor VRM, lalu klik kanan > Karakter > Pilih file VRM.

## Kalau bermasalah
- Latar hitam di Linux: aktifkan compositor di desktop environment.
- Ikon tray tidak muncul di GNOME: pasang ekstensi AppIndicator. Klik kanan pada karakter tetap bisa.
- Tidak ada suara: cek pesan di terminal, lalu `voice/.venv/bin/python voice/server.py --selftest`.

## Lisensi pihak ketiga
- Model karakter: AvatarSample_A dan AvatarSample_B oleh VRoid Project / pixiv Inc. Bukan CC0; ikuti syarat
  https://vroid.pixiv.help/hc/en-us/articles/4402614652569 dan jangan dijual ulang.
- Suara: Supertonic 3 (OpenRAIL-M), Kokoro v1.0 (Apache 2.0), dan Whisper, dijalankan dengan sherpa-onnx.

## Tes ulang
`node cek.js` untuk otak AI, `voice/.venv/bin/python voice/server.py --selftest` untuk suara.

Mira bicara dalam bahasa Jepang (atau Inggris), balon teksnya Inggris dan Indonesia.
