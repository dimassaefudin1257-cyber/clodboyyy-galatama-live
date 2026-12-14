# CLODBOYYY GALATAMA LIVE LEADERBOARD

Starter project Node.js + Express untuk leaderboard galatama, avatar Roblox, admin, webhook bot, dan overlay OBS/TikTok LIVE Studio.

## Fitur
- Top 3 dan leaderboard dua kolom, maksimal 20 peserta.
- Tambah peserta dengan username Roblox; server mencari User ID dan avatar headshot melalui Roblox public APIs.
- Dashboard admin: tambah/hapus peserta, edit poin manual, reset poin, tema, judul, kapasitas, aturan poin, riwayat event.
- Webhook bot: `POST /api/webhook/fish`, autentikasi `X-Webhook-Secret`, idempotensi berdasarkan `eventId`.
- Overlay transparan: `/overlay.html`, real-time melalui Server-Sent Events.
- Data tersimpan di `data/db.json`.

## Menjalankan lokal
Butuh Node.js 18 atau lebih baru.

```bash
npm install
cp .env.example .env
```

Isi `.env` dengan password admin dan webhook secret yang kuat, lalu jalankan:

```bash
npm start
```

Buka `http://localhost:3000`.

## Deploy ke Render
1. Upload seluruh isi folder project ke repository GitHub.
2. Render → New → Web Service → hubungkan repository.
3. Build Command: `npm install`
4. Start Command: `npm start`
5. Tambahkan environment variables:
   - `ADMIN_PASSWORD` = password admin kuat
   - `WEBHOOK_SECRET` = secret acak panjang
   - `MAX_PARTICIPANTS` = `20`
6. Gunakan persistent disk pada `/opt/render/project/src/data` agar `data/db.json` tetap tersimpan saat deploy/restart. Tanpa persistent disk, file lokal dapat hilang saat instance diganti.

## Webhook contract

Endpoint: `POST https://DOMAIN-ANDA/api/webhook/fish`

Header:
```http
Content-Type: application/json
X-Webhook-Secret: SECRET_YANG_SAMA_DENGAN_ENV
```

Contoh body:
```json
{
  "eventId": "bot-catch-000001",
  "username": "RobloxUsername",
  "fishName": "Megalodon",
  "rarity": "secret",
  "weight": 125.5,
  "price": 250000
}
```

Nama rarity yang dikenali: `common`, `uncommon`, `rare`, `epic`, `legendary`, `mythical`, `secret`.

Respons sukses:
```json
{
  "ok": true,
  "awardedPoints": 100,
  "totalPoints": 100,
  "participant": "RobloxUsername"
}
```

`eventId` wajib unik per hasil tangkapan. Jika bot mengirim ulang event yang sama, server tidak akan menambah poin dua kali. Username harus sudah terdaftar di leaderboard.

## Rumus poin custom
Dari admin → Aturan Poin:

`poin = poin_rarity + (berat × pengali_berat) + (harga ÷ pembagi_harga)`

- Poin rarity diatur terpisah untuk tiap tingkat rarity.
- Pengali berat `0` menonaktifkan kontribusi berat.
- Pembagi harga `0` menonaktifkan kontribusi harga.
- Poin minimum berlaku per event tangkapan.
- Hasil dibulatkan 2 angka desimal.

## Menghubungkan bot
Konfigurasikan bot agar mengirim satu POST request per tangkapan yang valid ke endpoint di atas. Mapping nama field bot ke `eventId`, `username`, `fishName`, `rarity`, `weight`, dan `price` perlu disesuaikan dengan format bot yang dipakai. Jangan pernah menaruh `WEBHOOK_SECRET` di frontend, overlay, atau kode yang dibagikan publik.

## Overlay TikTok / OBS
Tambahkan Browser Source di OBS atau TikTok LIVE Studio dan isi URL:
`https://DOMAIN-ANDA/overlay.html`

Atur lebar sesuai layout live (misalnya 900 px) dan tinggi sesuai jumlah peserta. Halaman overlay transparan; gunakan opsi background transparan pada Browser Source jika tersedia.

## Catatan penting
- Project ini menyediakan endpoint penerima webhook, bukan bot pendeteksi tangkapan. Bot pihak ketiga harus memang memiliki fitur mengirim webhook dan akses data tangkapan.
- Roblox username/avatar lookup memakai public Roblox APIs; layanan Roblox atau jaringan dapat membatasi permintaan sewaktu-waktu.
- Login admin sederhana berbasis token in-memory. Token login akan berakhir ketika server restart. Untuk penggunaan produksi skala besar, tambahkan rate limiting, HTTPS (disediakan Render), database terkelola, dan sesi admin persisten.
- Jangan gunakan password default. Ganti semua secret sebelum dipublikasikan.
