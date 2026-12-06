# Dashboard Web Sistem Deteksi Jatuh Sepeda Motor

Prototipe dashboard web untuk memantau status kendaraan uji secara real-time, menerima kejadian jatuh dari ESP32 melalui Firebase Realtime Database, dan membantu petugas ambulans mencatat penanganan kejadian.

Spesifikasi lengkap proyek berada di [PRD.md](PRD.md).

## Struktur Proyek

- `app.py` — pintu masuk server Flask
- `web/` — halaman HTML, CSS, dan JavaScript
- `backend/` — layanan panggilan Twilio dan Firebase Admin (Fase 3)
- `firebase/database.rules.json` — aturan keamanan Firebase Realtime Database
- `referensi/` — gambar acuan tampilan (PNG)
- `docs/` — catatan uji dan dokumentasi tambahan

## Persiapan Awal (Fase 0)

1. Pasang dependensi Python:
   ```bash
   pip install -r requirements.txt
   ```
2. Salin `.env.example` menjadi `.env`, lalu isi konfigurasi Web App Firebase:
   ```bash
   cp .env.example .env
   ```
3. Pada Firebase Console:
   - Aktifkan **Authentication** (metode Email/Password) dan buat 4 akun uji (`pengendara`, `petugas`, `tim`, `perangkat`).
   - Aktifkan **Realtime Database** (mode terkunci), isi `/users/{uid}` untuk tiap akun, lalu tempel dan **Publish** isi `firebase/database.rules.json` pada tab **Rules**.
4. Jalankan server lokal:
   ```bash
   python app.py
   ```
   Buka `http://localhost:5000` (atau `http://<IP-laptop>:5000` dari perangkat lain pada jaringan Wi-Fi yang sama).
