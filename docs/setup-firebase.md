# Panduan Persiapan Firebase (Fase 0)

Dokumen ini berisi daftar periksa untuk menghubungkan aplikasi ke Firebase saat Anda siap di tahap berikutnya.

## 1. Aktifkan Authentication (Email/Password)
1. Buka **Firebase Console** > pilih project tim.
2. Masuk ke **Build > Authentication > Sign-in method**.
3. Aktifkan penyedia **Email/Password**.

## 2. Buat 4 Akun Uji
Di tab **Users** pada Authentication, tambahkan 4 akun berikut dan catat **UID** masing-masing:
- `pengendara` (untuk membuka `/pengendara`)
- `petugas` (untuk membuka `/petugas` dan memajukan status penanganan)
- `tim` (untuk membuka semua halaman dan menggunakan `/uji`)
- `perangkat` (khusus untuk ESP32, tidak dipakai masuk di web)

## 3. Isi Node `/users/{uid}` di Realtime Database
Di **Build > Realtime Database > Data**, tambahkan struktur berikut sesuai UID masing-masing akun:

```json
{
  "users": {
    "<UID_PENGENDARA>": { "role": "pengendara", "name": "Pengendara Uji 01" },
    "<UID_PETUGAS>": { "role": "petugas", "name": "Petugas Uji 1" },
    "<UID_TIM>": { "role": "tim", "name": "Tim Pengembang" },
    "<UID_PERANGKAT>": { "role": "perangkat", "name": "ESP32-MTR-01" }
  }
}
```

## 4. Pasang Aturan Keamanan
1. Buka tab **Rules** pada **Realtime Database**.
2. Salin seluruh isi berkas `firebase/database.rules.json` ke editor Rules.
3. Klik **Publish**. Jangan gunakan mode uji (*test mode*).

## 5. Isi Berkas `.env` Lokal
1. Salin `.env.example` menjadi `.env`.
2. Buka **Project Settings > General > Your apps (Web)** di Firebase Console.
3. Salin nilai `apiKey`, `authDomain`, `databaseURL`, `projectId`, `storageBucket`, `messagingSenderId`, dan `appId` ke variabel `FIREBASE_*` di `.env`.
4. Pastikan `.env` **tidak pernah** di-commit ke Git.
