# Kredit MCP

Mod Claude Code yang menampilkan sisa kredit dan pemakaian layanan AI di panel samping, diperbarui tiap 60 detik:

- **Claude**: sisa batas pemakaian paket (sesi 5 jam dan mingguan), isi konteks sesi, estimasi biaya sesi (perkiraan, bukan tagihan).
- **Creative Claw**: saldo kredit, pemakaian sesi ini dan hari ini.
- **ElevenLabs**: sisa karakter, waktu reset, laju pemakaian per hari, voice slot, agent aktif, overage.
- **Pemakaian terakhir**: daftar pemakaian, termasuk yang terjadi di luar Claude (ditandai kuning).

Warna bar: hijau kalau sisa ≥ 30%, kuning di bawah 30%, merah di bawah 10%. Saat saldo menipis muncul notifikasi.

Selain panel, mod ini menambah:

- chip kecil di samping kotak chat, misalnya `CC 88 · EL 98% · Claude 77%`;
- baris **Buka Kredit MCP** di menu klik kanan (aplikasi desktop);
- perintah `/kredit-mcp` untuk membuka panel dan mengecek saldo.

## Syarat

Konektor (MCP) Creative Claw dan/atau ElevenLabs sudah tersambung di Claude. Mod mencari sendiri konektor yang punya tool `get_credits_balance` (Creative Claw) dan `account_get_usage` (ElevenLabs); layanan yang belum tersambung ditampilkan sebagai "belum terhubung". Data batas pemakaian Claude hanya ada di akun langganan.

Semua angka dibaca dari akun Anda sendiri dan disimpan lokal. Mod ini tidak mengirim data ke mana pun.

## Pasang

```
/plugin install kredit-mcp --marketplace dhiepraaa/kredit-mcp
```

Jawab `y` untuk menambahkan marketplace, lalu pilih cakupan pemasangan. Panel tidak terbuka sendiri: buka dengan `/kredit-mcp` atau lewat menu klik kanan. Chip saldo dan notifikasi tetap aktif tanpa membuka panel.

## Lisensi

MIT
