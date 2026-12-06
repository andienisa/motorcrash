# Dashboard Web Sistem Deteksi Jatuh Sepeda Motor

Dashboard pemantauan real-time untuk prototipe sistem deteksi jatuh sepeda motor berbasis IoT (ESP32, sensor kemiringan MMA845x, dan sensor putaran roda Hall A3144), lengkap dengan mode uji sensor HP (GPS + akselerometer) sebelum perangkat keras ESP32 terpasang.

## Status Saat Ini
- **Fase 1 — Web & Integrasi Firebase Realtime Database**:
  - `/` — Halaman masuk dan pendaftaran mandiri akun `pengendara` (plus pemilih halaman khusus peran `tim`).
  - `/pengendara` — Pemantauan kondisi kendaraan (`NORMAL` / `WASPADA` / `JATUH`), peta lokasi terdaftar/GPS, grafik 60 detik, riwayat + ekspor CSV, stepper penanganan 5 langkah, status panggilan suara, serta dukungan sensor HP langsung (GPS untuk lokasi & kecepatan + akselerometer untuk kemiringan).
  - `/petugas` — Antrean kejadian (`Aktif` / `Riwayat`), alarm suara & kedip tab, stopwatch respons, kemajuan status penanganan 5 langkah satu arah, dan sinkronisasi panggilan suara mode uji (`dryRun`).
  - `/uji` — Simulator 6 skenario uji dan telemetri manual ke jalur `/demo` (khusus peran `tim`).

## Struktur Proyek
```
.
├── PRD.md                    # Kontrak spesifikasi sistem
├── README.md                 # Panduan proyek, instalasi, Cloudflare, dan ESP32
├── .gitignore                # Pengecualian berkas rahasia (.env) & sementara
├── .env.example              # Contoh variabel konfigurasi tanpa nilai rahasia
├── requirements.txt          # Dependensi Python (Flask, python-dotenv)
├── app.py                    # Server Flask dan penyedia rute halaman
├── web/
│   ├── templates/            # Template HTML (base, login, pengendara, petugas, uji)
│   └── static/
│       ├── css/              # Token warna & tata letak (tokens.css, auth.css, dashboard.css)
│       └── js/               # Modul JS (firebase-init, auth-guard, common-ui, login, pengendara, petugas, uji)
├── backend/                  # Layanan Twilio & Firebase Admin (Fase 3)
├── firebase/
│   └── database.rules.json   # Aturan keamanan Realtime Database per peran
├── referensi/                # Panduan ekspor PNG desain dari FigCraft
└── docs/
    └── setup-firebase.md     # Daftar periksa penyiapan Firebase Console
```

## Cara Menjalankan di Laptop Baru (Clone dari GitHub)
1. Pastikan **Python 3.10+** dan **Git** sudah terpasang, lalu clone repositori:
   ```powershell
   git clone <URL-REPO-GITHUB>
   cd <NAMA-FOLDER-REPO>
   ```
2. Pasang dependensi Python:
   ```powershell
   python -m pip install -r requirements.txt
   ```
3. Salin `.env.example` menjadi `.env` (file `.env` diabaikan oleh `.gitignore` agar konfigurasi tidak ter-commit ke GitHub publik):
   ```powershell
   copy .env.example .env
   ```
   Isi `.env` dengan `FLASK_PORT=5001` dan nilai konfigurasi Web SDK dari **Firebase Console → Project Settings → General → Your apps (Web)** (`FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID`).
4. Pastikan di **Firebase Console** (cukup dilakukan sekali untuk satu project bersama):
   - **Authentication → Sign-in method**: aktifkan **Email/Password** dan siapkan 4 akun (`pengendara`, `petugas`, `tim`, `perangkat`).
   - **Realtime Database → Data**: isi node `/users/{uid}` berisi `role` dan `name` untuk keempat akun tersebut.
   - **Realtime Database → Rules**: tempel isi `firebase/database.rules.json` lalu klik **Publish**.
5. Jalankan server Flask:
   ```powershell
   python app.py
   ```
6. Buka di peramban laptop: `http://127.0.0.1:5001`.

## Cara Hosting Sementara dengan Cloudflare Tunnel (untuk Tes di HP)
Peramban HP mewajibkan koneksi **HTTPS** agar izin GPS dan Akselerometer bisa berjalan. Gunakan Cloudflare Tunnel:
1. Pasang `cloudflared` di laptop (Windows PowerShell):
   ```powershell
   winget install Cloudflare.cloudflared
   ```
   *(Tutup lalu buka ulang terminal setelah pemasangan selesai.)*
2. Buka **2 terminal** di folder proyek:
   - **Terminal 1** (biarkan server Flask tetap menyala):
     ```powershell
     python app.py
     ```
   - **Terminal 2** (buka terowongan HTTPS ke port `5001`):
     ```powershell
     cloudflared tunnel --url http://127.0.0.1:5001
     ```
3. Buka alamat `https://xxxx.trycloudflare.com` yang muncul di Terminal 2 melalui peramban HP.
4. **Catatan penting:**
   - Jangan biarkan laptop masuk mode *sleep* saat demo.
   - Alamat `trycloudflare.com` berubah setiap kali `cloudflared` dijalankan ulang. Jika Firebase Auth menolak login dari domain baru, tambahkan host `xxxx.trycloudflare.com` ke **Firebase Console → Authentication → Settings → Authorized domains**.

## Cara Menghubungkan ESP32 ke Aplikasi
ESP32 menulis **langsung ke Firebase Realtime Database** melalui HTTPS REST API (tidak melewati laptop/Flask), sehingga dashboard `/pengendara` dan `/petugas` langsung menampilkan data perangkat secara real-time.

1. **Autentikasi ESP32 (`role: "perangkat"`):**
   - Kirim `POST` ke:
     ```
     https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=<FIREBASE_API_KEY>
     ```
     Body JSON:
     ```json
     {
       "email": "perangkat@motorcrash.test",
       "password": "<PASSWORD_AKUN_PERANGKAT>",
       "returnSecureToken": true
     }
     ```
   - Simpan `idToken` dari respons dan perbarui sebelum masa berlaku 1 jam habis menggunakan `refreshToken`.

2. **Kirim Telemetri Berkala (`PUT`):**
   - Tujuan:
     ```
     https://<PROJECT_RTDB_HOST>/devices/ESP32-MTR-01.json?auth=<idToken>
     ```
   - Format JSON wajib mengikuti `firebase/database.rules.json` (`$other: false` — jangan menambah field di luar daftar yang diizinkan):
     ```json
     {
       "name": "Prototipe Kendaraan Uji 1",
       "locationLabel": "Lab PENS, Surabaya",
       "locationLat": -7.27564,
       "locationLng": 112.793755,
       "state": "NORMAL",
       "tiltDeg": 4.2,
       "rpm": 312,
       "speedKmh": 32.4,
       "engineOn": true,
       "buzzer": "OFF",
       "lastSeen": { ".sv": "timestamp" },
       "source": "esp32",
       "config": {
         "tiltWarnDeg": 35,
         "tiltFallDeg": 65,
         "confirmMs": 1000,
         "motionWindowMs": 3000
       }
     }
     ```
   - Nilai valid `state`: `"NORMAL"`, `"WASPADA"`, `"JATUH"`. Nilai valid `buzzer`: `"OFF"`, `"INTERMITTENT"`, `"CONTINUOUS"`.
   - Selama `"source": "esp32"` aktif (`lastSeen <= 10 detik`), dashboard `/pengendara` otomatis memprioritaskan data ESP32 dan menampilkan status **ESP32: Online**.

3. **Kirim Kejadian Jatuh Baru (`PUT`):**
   - Tujuan (ID kejadian wajib diawali `ESP32-MTR-01-`):
     ```
     https://<PROJECT_RTDB_HOST>/incidents/ESP32-MTR-01-<epochMs>.json?auth=<idToken>
     ```
   - Format JSON (jangan sertakan `updatedBy` di dalam `handling` saat kejadian baru dibuat):
     ```json
     {
       "deviceId": "ESP32-MTR-01",
       "createdAt": { ".sv": "timestamp" },
       "peakTiltDeg": 78.4,
       "rpmAtFall": 270,
       "speedKmhAtFall": 28.0,
       "locationLabel": "Lab PENS, Surabaya",
       "source": "esp32",
       "handling": {
         "status": "BARU",
         "updatedAt": { ".sv": "timestamp" }
       },
       "call": {
         "status": "ringing",
         "sid": "SIM-ESP32",
         "updatedAt": { ".sv": "timestamp" },
         "toMasked": "kontak uji …0101",
         "dryRun": true
       }
     }
     ```

4. **Pengamanan Akhir Saat Memakai ESP32 Penuh:**
   Jika sudah tidak lagi memakai mode uji sensor HP di `/pengendara`, kembalikan aturan `.write` pada `/devices/$deviceId` dan `/incidents/$incidentId` di `firebase/database.rules.json` menjadi khusus `role == 'perangkat'`, lalu klik **Publish** di Firebase Console.
