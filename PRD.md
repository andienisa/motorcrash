# PRD — Dashboard Web Sistem Deteksi Jatuh Sepeda Motor

**Versi:** 0.3 (draf) · **Tanggal:** 5 Desember 2026
**Sumber:** (1) Proposal "Sistem Deteksi Jatuh, Pemutusan Mesin, dan Panggilan Ambulans Otomatis pada Sepeda Motor Berbasis IoT" (Kelompok 3, PENS); (2) desain FigCraft `deteksi-jatuh-motor-ui.figcraft` (15 frame); (3) jawaban tim atas pertanyaan terbuka P1–P7; (4) konsep sistem dari percakapan tim (Andin dan Raphael, 5 Desember 2026) dan keputusan konsep di bagian 2.

Dokumen ini adalah kontrak antara tim dan agen AI. Apa pun yang tidak tertulis di sini tidak boleh ditebak: agen wajib bertanya atau mencatatnya di bagian 15.

---

## 1. Tujuan dan Lingkup

Membangun dashboard web untuk prototipe kendaraan uji beroda empat yang mewakili sepeda motor. Dashboard menampilkan status kendaraan secara real-time, menerima kejadian jatuh dari ESP32 lewat Firebase, dan membantu petugas ambulans menangani kejadian itu.

**Dibangun di PRD ini:** website (login, dua peran, halaman uji) dan, pada fase lanjut, layanan panggilan Twilio yang berjalan di server Flask yang sama.
**Bukan bagian PRD ini:** firmware ESP32, skematik, mekanik.

**Di luar lingkup:** pendaftaran akun sendiri (akun dibuat tim lewat Firebase Console), GPS asli, aplikasi seluler asli, perintah jarak jauh ke mesin, integrasi layanan darurat resmi, panel admin, pelacakan rute.

## 2. Keputusan Tim

| # | Pertanyaan | Keputusan |
|---|---|---|
| P1 | Login atau tidak | **Memakai login** (Firebase Authentication, email + kata sandi). |
| P2 | Hosting | Data dan login di **Firebase**. Kode di **repo GitHub publik**. Web dijalankan dari **server di laptop** (bukan GitHub Pages / Firebase Hosting). |
| P3 | Stack | **Flask** (Python) untuk menyajikan halaman dan, di Fase 3, layanan Twilio. Tampilan memakai HTML/CSS/JavaScript biasa + Firebase Web SDK. |
| P4 | Firebase milik siapa | Satu project Firebase milik salah satu anggota tim. ESP32 mengirim data langsung ke Firebase. Anggota lain ditambahkan sebagai anggota project, bukan berbagi akun. |
| P5 | Jumlah perangkat | **Satu** (`ESP32-MTR-01`). Kode disiapkan agar bisa bertambah, tetapi tidak ada pemilih perangkat. |
| P6 | Pemegang backend dan akun Twilio | **Belum diputuskan.** Fase 3 tidak boleh dimulai sebelum dijawab (lihat bagian 15). |
| P7 | Halaman uji | **Tetap ada** di versi yang dipresentasikan. |

Akibat dari keputusan ini yang harus diingat:
- Karena web dijalankan dari laptop, HP hanya bisa membukanya bila satu jaringan Wi-Fi dengan laptop (lewat `http://<IP-laptop>:5000`), atau lewat terowongan (tunnel) seperti Cloudflare Tunnel atau ngrok.
- ESP32 tidak melewati laptop. Ia menulis langsung ke Firebase, jadi data tetap tersimpan meski laptop mati.
- Proposal menyebut backend Node.js. Keputusan P3 menggantinya dengan Flask. **Teks proposal perlu disesuaikan** (lihat bagian 5, baris 15).

### Keputusan konsep (5 Desember 2026)

1. Nama status tengah: **`WASPADA`** (menggantikan `MIRING` di proposal).
2. Ambang jatuh **65°**, sesuai proposal.
3. Sensor: **MMA845x** (sudut kemiringan) dan **Hall A3144** (putaran roda). **Tanpa GPS.**
4. Status penanganan **lima langkah**: empat langkah dari proposal (`BARU`, `DITERIMA`, `MENUJU_LOKASI`, `SELESAI`) ditambah `DI_LOKASI` dari desain. `ALARM_PALSU` tidak dibangun.
5. Memakai login dan server laptop (P1 dan P2).
6. Untuk demo 6 Desember, pemutusan mesin lewat pin kendali driver motor **L298N** (pin mana persisnya, ENA/ENB atau IN1–IN4, ditentukan pemilik firmware; lihat Q12); **relay tidak dipasang**. Versi lengkap tetap berlapis (driver L298N + relay) seperti proposal. Karena itu layar memakai kata "Mesin", bukan "Relay".

## 3. Pengguna, Peran, dan Halaman

Setiap orang masuk dengan akun. Peran tersimpan di Firebase pada `/users/{uid}/role`.

| Peran | Siapa | Boleh membuka | Boleh menulis |
|---|---|---|---|
| `pengendara` | Pengendara | `/pengendara` | Tidak ada |
| `petugas` | Petugas ambulans | `/petugas` | Status penanganan kejadian |
| `tim` | Anggota tim (uji dan presentasi) | Semua halaman, termasuk `/uji` | Data simulasi di `/demo` |
| `perangkat` | Akun milik ESP32 (bukan manusia) | Tidak membuka web | Data perangkat dan kejadian baru |

| URL | Isi |
|---|---|
| `/` | Halaman masuk. Bila sudah masuk, langsung diarahkan sesuai peran. |
| `/pengendara` | Kondisi kendaraan dan status penanganan |
| `/petugas` | Antrean dan penanganan kejadian |
| `/uji` | Simulator (hanya peran `tim`) |

Pemilih peran (Pengendara / Petugas) di header desain **hanya tampil untuk peran `tim`**. Akun `pengendara` dan `petugas` hanya melihat halamannya sendiri.

Catatan jujur tentang keamanan: halaman HTML itu sendiri bisa dibuka siapa saja, tetapi **datanya** dilindungi aturan Firebase (bagian 9). Penjaga halaman di JavaScript hanya untuk kenyamanan, bukan pengaman utama.

## 4. Aturan Domain (dari proposal dan keputusan tim, tidak boleh diubah agen)

- Status kendaraan: `NORMAL`, `WASPADA`, `JATUH`. (Proposal menyebut status tengah `MIRING`; tim memilih `WASPADA`.)
- Ambang awal di firmware: waspada **35°**, jatuh **65°**, durasi validasi **1 detik**, jendela riwayat gerak **3 detik**. Nilai ini akan dikalibrasi ulang. Firmware boleh mengirim nilai aktualnya ke `devices/{id}/config`; web memakai nilai itu bila ada, dan bila tidak memakai angka di atas. **Web hanya menampilkan status dari firmware, tidak menghitung sendiri status jatuh.**
- `JATUH` = kemiringan melewati ambang selama durasi validasi **dan** roda baru saja berputar. Saat `JATUH`: mesin diputus (lewat pin kendali driver L298N; pada versi lengkap relay juga dilepas), buzzer kontinu, ID kejadian unik dibuat. `WASPADA`: buzzer putus-putus. Kendaraan yang diparkir miring (roda tidak berputar) **bukan** `JATUH`: mesin tidak diputus dan tidak ada alarm jatuh.
- Mesin tidak dihidupkan kembali otomatis; reset manual di perangkat. **Web tidak boleh punya tombol atau perintah untuk menyalakan mesin.**
- Status penanganan, satu arah, lima langkah: `BARU → DITERIMA → MENUJU_LOKASI → DI_LOKASI → SELESAI`. Empat langkah dari proposal (Lampiran 5) ditambah `DI_LOKASI` dari desain. Tidak ada `ALARM_PALSU`.
- Satu kejadian = satu ID unik. Pengiriman ulang dengan ID yang sama tidak boleh membuat kejadian ganda dan tidak boleh mengembalikan status penanganan ke `BARU`.
- Lokasi pada prototipe adalah **lokasi terdaftar perangkat**, bukan GPS. GPS adalah pengembangan lanjutan.
- Panggilan hanya ke nomor telepon biasa milik petugas mitra atau anggota tim yang menyetujui simulasi. **Tidak pernah ke nomor darurat resmi.**
- Sensor: **MMA845x** (akselerometer tiga sumbu untuk sudut kemiringan) dan **Hall A3144** (RPM roda, untuk membedakan kendaraan yang berjalan dari yang diam atau diparkir). **Tanpa GPS.** Kecepatan yang tampil adalah `speedKmh` kiriman firmware (kecepatan estimasi); web tidak peduli bagaimana firmware menghitungnya. Nama sensor lain (MPU6050, GPS NEO-6M, dan sebagainya) tidak boleh muncul di tampilan.
- Tampilan memakai kata **Mesin** ("Mesin aktif" / "Mesin diputus"), tidak menulis "relay", karena demo tidak memakai relay. Data memakai `engineOn`.

## 5. Selisih Desain dengan Proposal

Desain FigCraft dibuat sebelum PRD ini, sehingga ada bagian yang berbeda dari proposal. **Aturannya: tampilan mengikuti desain; aturan, data, dan istilah mengikuti proposal dan bagian 2.** Kolom "Dibangun" adalah yang dikerjakan agen. Baris "menunggu tim" tetap memakai proposal sampai tim menyetujui perubahan, lalu kolom "Dibangun" diubah.

| # | Hal | Di desain | Di proposal / keputusan tim | Dibangun | Status |
|---|---|---|---|---|---|
| 1 | Login | "Tanpa Login", ada pemilih peran terbuka | Proposal: berautentikasi. P1: login | Login. Pemilih peran hanya untuk `tim`. **Layar masuk belum ada di desain**: dibuat dengan token tampilan yang sama | Diputuskan tim |
| 2 | Hosting | Teks "GitHub Pages" | P2: laptop + Flask | Abaikan teks GitHub Pages | Diputuskan tim |
| 3 | Nama status tengah | `WASPADA` | Proposal: `MIRING` | Nilai data dan teks layar **`WASPADA`**, sama dengan desain. Teks proposal disesuaikan | Diputuskan tim |
| 4 | Ambang | Garis 30° dan 55°, tulisan "Ambang 55°" | 35° dan 65° | Ambang dibaca dari `devices/{id}/config` bila ada, jika tidak memakai 35° dan **65°**. Tulisan di layar mengikuti nilai itu, jadi tulisan "55°" di desain tidak dipakai | Diputuskan tim (jatuh 65°) |
| 5 | Sensor | MPU6050, GPS NEO-6M | MMA845x, A3144, tanpa GPS | Tulis MMA845x untuk sudut dan A3144 untuk putaran roda. Semua tulisan MPU6050 dan GPS dihapus | Diputuskan tim |
| 6 | Peta dan GPS | Peta, "GPS VALID", koordinat hidup, "GPS Tidak Valid" | Lokasi terdaftar (teks) | Panel peta **tetap ada**, tetapi isinya lokasi terdaftar tetap (`locationLat`, `locationLng`), judulnya "Lokasi terdaftar perangkat". Tombol **Salin Koordinat** dan **Buka Google Maps** tetap. Tidak ada tulisan GPS valid/tidak valid. Bila koordinat kosong: "Lokasi belum tersedia", penanda 0,0 dilarang digambar | Menunggu tim |
| 7 | Langkah penanganan | 5 langkah + `ALARM_PALSU` | Proposal: 4 langkah | 5 langkah (`DI_LOKASI` ikut). Tombol **Alarm Palsu** tidak dibuat | Diputuskan tim (`ALARM_PALSU` menunggu tim) |
| 8 | ID perangkat | `ESP32-MTR-01`, plat `L 1234 XY`, antrean berisi `MTR-02`, `MTR-04` | Satu perangkat (P5) | `ESP32-MTR-01`. Antrean hanya berisi perangkat itu. Data lain di desain hanyalah ilustrasi | Diputuskan tim |
| 9 | Format ID kejadian | `EVT-MTR01-04-1733304248` | `{deviceId}-{epoch ms}`, dibuat pengirim | Web menganggap ID sebagai teks biasa dan **tidak pernah membedah isinya**. Format ID ditentukan pemilik firmware | Menunggu tim |
| 10 | Jalur data | `/events`, `/demo` | `/incidents` | `/incidents` untuk data nyata, `/demo` untuk simulasi | Diputuskan tim |
| 11 | Skenario simulasi | 5. "GPS Tidak Valid" | Tidak ada GPS | Diganti "Perangkat Offline" (bagian 8.4) | Menunggu tim |
| 12 | Stepper di halaman pengendara | Tidak ada (hanya kolom riwayat) | Pengendara perlu melihat status penanganan | Tambah stepper 5 langkah (hanya baca) di bawah kartu status. **Belum ada di desain**: pakai gaya stepper dari halaman petugas | Menunggu desain |
| 13 | Nomor kontak | `+62 812-0000-0101` terlihat penuh | Nomor tujuan tidak boleh berasal dari Firebase | Tampilkan hanya empat digit terakhir ("kontak uji …0101") dari `call.toMasked` | Diputuskan tim |
| 14 | "Hanya melihat kejadian yang ditugaskan" | Ada | Tidak ada konsep penugasan, satu perangkat | Petugas melihat semua kejadian | Diputuskan tim |
| 15 | Backend | (tidak ada) | Proposal asli: Node.js | Flask. Teks proposal sudah diperbarui di berkas revisi (Bab 2.5, Bab 3 langkah 6, Lampiran 3) | Diputuskan tim |
| 16 | Huruf | Bahnschrift dan Cascadia Mono | (tidak ada) | Keduanya hanya ada di Windows. Pengganti untuk HP dipilih di pertanyaan terbuka Q3 | Menunggu tim |
| 17 | Kata "Relay" | "Relay Engine Cut-Off" | Proposal: L298N + relay berlapis. Demo tanpa relay (kata pemilik firmware) | Tulis "Mesin aktif" / "Mesin diputus". Data `engineOn` | Diputuskan tim |
| 18 | Tambahan desain di luar proposal | Mode Gelap/Terang, Ekspor CSV, panel "Aturan akses Firebase", suara alert | Tidak disebut | Dibangun sebagai prioritas S/C (bagian 6) | Diputuskan tim |

## 6. Fitur

Prioritas: **M** = wajib (Fase 1), **S** = sebaiknya, **C** = opsional. Acuan tampilan ditulis dalam kurung (nama frame di Lampiran A).

### 6.1 Umum (semua halaman)

- **M1. Halaman masuk `/`.** Email dan kata sandi, tombol Masuk, pesan kesalahan yang jelas (kata sandi salah, jaringan putus). Tidak ada tombol daftar. Banner: "Prototipe penelitian. Bukan layanan darurat. Hubungi 112 untuk keadaan darurat sungguhan." *(Belum ada di desain.)*
- **M2. Penjaga halaman.** Tanpa login, kembali ke `/`. Peran salah, tampilkan "Anda tidak punya akses ke halaman ini" dan tombol kembali. Ada tombol Keluar.
- **M3. Header** *(01A, 01E)*: nama halaman, ID perangkat, status Online/Offline beserta jam WIB, penanda **SIMULASI** bila sumber data = simulasi, pemilih peran (hanya `tim`), pilihan Gelap/Terang, dan tombol Suara (Aktif/Mati).
- **M4. Keadaan tampilan** *(03A, 03B)*: kosong, memuat, offline, error/akses ditolak (dengan tombol "Coba Lagi"), dan modal konfirmasi (tutup dengan Esc atau Batal). Layar tidak boleh kosong saat koneksi putus: tampilkan "Terputus" dan data terakhir.
- **S0. Mode Gelap/Terang** mengikuti desain; pilihan diingat di peramban.

### 6.2 Pengendara `/pengendara` *(01A–01D, 02A–02D)*

- **M5. Kartu status besar** dengan warna berbeda untuk `NORMAL` / `WASPADA` / `JATUH`, berubah tanpa refresh. Saat ada kejadian aktif, judulnya "JATUH TERKONFIRMASI" disertai ID kejadian dan waktu deteksi.
- **M6. Telemetri:** sudut kemiringan, kecepatan estimasi (km/jam), RPM roda, dan batang skala 0°–90° dengan penanda ambang. Saat `JATUH`: sudut puncak, kecepatan dan RPM sebelum jatuh (RPM menjadi 0).
- **M7. Aktuator:** mesin (Mesin aktif / Mesin diputus) dan buzzer (Siaga / Putus-putus / Kontinu). Teks tetap: "Kontrol lokal ESP32, tanpa kendali jarak jauh". **Tidak ada tombol untuk menyalakan mesin.**
- **M8. Online/Offline:** Online bila `lastSeen` ≤ 10 detik dari waktu server Firebase; selain itu Offline beserta waktu terakhir terlihat. Jangan membandingkan dengan jam komputer pengguna (lihat bagian 7).
- **M9. Panel lokasi** *(lihat bagian 5, baris 6)*.
- **M10. Panel panggilan suara:** status panggilan, tiga langkah (Antre, Berdering, Diangkat), kontak tersamar, SID panggilan, dan catatan "Bukan panggilan ke layanan darurat resmi (112/118/119)". Pemetaan status Twilio di bagian 8.3.
- **M11. Panel penanganan:** stepper 5 langkah, hanya baca *(lihat bagian 5, baris 12)*.
- **S1. Riwayat kejadian** (tabel: waktu WIB, ID, sudut puncak, kecepatan roda, lokasi terdaftar, panggilan, penanganan). Di layar kecil menjadi kartu ringkas.
- **S2. Grafik sudut dan RPM 60 detik terakhir** dengan garis ambang. Grafik dibuat dari data yang masuk selama halaman terbuka, tidak disimpan.
- **C1. Ekspor riwayat ke CSV.**
- **S6. Panel simulasi** di bagian bawah (hanya `tim`), memakai komponen yang sama dengan `/uji`.

### 6.3 Petugas `/petugas` *(01E, 01F, 02E, 02F)*

- **M12. Antrean kejadian:** tab **Aktif** (belum `SELESAI`) dan **Riwayat**, terbaru di atas. Setiap kartu: status, waktu dan "x mnt lalu", perangkat, sudut puncak, kecepatan roda, status panggilan.
- **M13. Kejadian baru muncul otomatis** tanpa refresh, dengan penanda "BARU", bunyi, dan judul tab berkedip. Notifikasi peramban (Notification API) hanya dipakai bila halaman dibuka lewat HTTPS atau `localhost`.
- **M14. Detail kejadian:** ID, waktu, perangkat, sudut puncak, kecepatan dan RPM saat jatuh, "Engine-stop lokal: AKTIF", peta lokasi terdaftar, profil minimal pengendara, panel panggilan, dan stepper.
- **M15. Tombol "Maju ke status berikutnya"** (bertuliskan sesuai langkah: "Terima Kejadian", "Menuju Lokasi", "Tiba di Lokasi", "Selesai (Konfirmasi)"). Hanya satu arah, tidak bisa melompat atau mundur. Langkah `SELESAI` meminta konfirmasi lewat modal. Perubahan terlihat di halaman pengendara.
- **S3. Nama petugas** diambil dari akun (`/users/{uid}/name`) dan dicatat pada setiap perubahan status, beserta waktu WIB.
- **S4. Stopwatch respons:** hitungan waktu sejak kejadian.
- **S7. Profil minimal pengendara** (nama dan plat), hanya tampil selama kejadian belum `SELESAI`. Isinya **data fiktif berlabel [SIMULASI]**. Tidak boleh ada identitas asli.
- **C2. Panel "Hak akses peran"** berisi penjelasan singkat aturan Firebase (tulis `/incidents`, bukan `/events`).
- **Tampilan ponsel:** dua tab "Antrean" dan "Detail Aktif".

### 6.4 Penguji `/uji` *(Sim Panel di 01A/01B, 03A)*

- **M16. Enam skenario siap pakai** (tabel di bagian 8.4). Skenario yang sedang aktif ditandai.
- **M17. Pengisi telemetri manual:** slider sudut, slider RPM, tombol "Roda berputar/berhenti", dan tombol "Simulasikan WASPADA" dan "Simulasikan JATUH". Semuanya menulis ke `/demo` dengan format yang **persis sama** seperti ESP32.
- **M18. Tombol "Reset simulasi"** menghapus `/demo` saja, tidak menyentuh data perangkat nyata.
- **M19. Label "Data simulasi"** pada semua data dari halaman ini (`source: "simulasi"`).
- **S5. Pengukur latensi:** selisih antara waktu kejadian ditulis dan waktu tampil di dashboard (target proposal: median ≤ 5 detik).

## 7. Alur Data dan Arsitektur

```
ESP32 --(HTTPS/REST)--> Firebase Realtime DB --(listener realtime)--> Web (pengendara, petugas)
                              |
                              +--> Flask di laptop (Fase 3) --> Twilio Voice --> telepon uji
                                        ^                                |
                                        +---- status panggilan <---------+
Halaman /uji --(format yang sama dengan ESP32, ke /demo)--> Firebase
```

- Web membaca dengan **listener realtime** (`onValue`), bukan polling. Listener dilepas saat halaman ditinggalkan.
- Web hanya **menulis** pada: status penanganan (`/petugas`) dan data simulasi (`/uji`).
- **Sumber data:** `perangkat` (membaca `/devices` dan `/incidents`) atau `simulasi` (membaca `/demo/devices` dan `/demo/incidents`). Awalnya `perangkat`. Dipilih lewat parameter `?sumber=simulasi` atau klik penanda SIMULASI di header; pilihan diingat di peramban. Penanda SIMULASI wajib tampil selama mode simulasi.
- **Waktu:** web menghitung "sekarang" dari `Date.now() + serverTimeOffset` (nilai `.info/serverTimeOffset` dari Firebase). ESP32 menulis `lastSeen` dengan nilai server `{".sv": "timestamp"}` agar jam ESP32 yang kurang tepat tidak membuat status Online/Offline salah.
- **Zona waktu tampilan:** WIB (`Asia/Jakarta`), format 24 jam, contoh `16:24:08 WIB`, `04/12 16:24:08 WIB`. Angka desimal memakai titik seperti di desain (`78.4°`).
- **Server Flask** menyajikan halaman dan menyuntikkan konfigurasi web Firebase dari `.env`. Flask **tidak** menyediakan alamat yang bisa dipakai untuk memicu panggilan; panggilan hanya dipicu oleh kejadian baru di Firebase (Fase 3).

## 8. Model Data (Firebase Realtime Database)

Proposal menyebut node `/devices`, `/incidents`, `/users`. Node `/demo` menyalin bentuk `/devices` dan `/incidents` untuk simulasi.

### 8.1 Contoh data

```json
{
  "users": {
    "<uid>": { "role": "petugas", "name": "Petugas Uji 1" }
  },
  "devices": {
    "ESP32-MTR-01": {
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
      "lastSeen": 1796467000000,
      "source": "esp32",
      "config": { "tiltWarnDeg": 35, "tiltFallDeg": 65, "confirmMs": 1000, "motionWindowMs": 3000 },
      "rider": { "name": "[SIMULASI] Pengendara Uji 01", "plate": "L 1234 XY" }
    }
  },
  "incidents": {
    "ESP32-MTR-01-1796467123456": {
      "deviceId": "ESP32-MTR-01",
      "createdAt": 1796467123456,
      "peakTiltDeg": 78.4,
      "rpmAtFall": 270,
      "speedKmhAtFall": 28.0,
      "locationLabel": "Lab PENS, Surabaya",
      "source": "esp32",
      "handling": { "status": "BARU", "updatedAt": 1796467123456, "updatedBy": null },
      "call": { "status": "pending", "sid": null, "updatedAt": null, "toMasked": null, "dryRun": false }
    }
  }
}
```

Catatan: `engineOn` bernilai `true` bila mesin boleh jalan dan `false` bila diputus (pada demo: pin kendali L298N; pada versi lengkap: L298N + relay). `locationLat`, `locationLng`, `config`, dan `rider` bersifat opsional dan hanya tambahan dari desain (lihat bagian 5). Koordinat adalah titik **tetap** lokasi terdaftar, bukan pembacaan GPS. Daftar `handling.log` (opsional, S3) berisi `{status, by, at}` per perubahan.

### 8.2 Nilai yang diizinkan

- `state`: `NORMAL | WASPADA | JATUH`. `buzzer`: `OFF | INTERMITTENT | CONTINUOUS`.
- `handling.status`: `BARU | DITERIMA | MENUJU_LOKASI | DI_LOKASI | SELESAI` (tampil sebagai "MENUJU LOKASI" dan "DI LOKASI").
- `call.status` mengikuti Twilio: `pending | queued | ringing | in-progress | completed | busy | failed | no-answer | canceled`.
- Waktu disimpan sebagai epoch milidetik. ID kejadian dibuat oleh pengirim (disarankan `{deviceId}-{epoch ms}`).

### 8.3 Pemetaan status panggilan ke tampilan

| `call.status` | Tampilan | Langkah yang menyala |
|---|---|---|
| `pending` | Siaga / menunggu pemicu | tidak ada |
| `queued` | Antre | 1 |
| `ringing` | Berdering | 1–2 |
| `in-progress` | Diangkat | 1–3 |
| `completed` | Selesai (diangkat lalu ditutup) | 1–3 |
| `busy`, `no-answer`, `failed`, `canceled` | Tidak tersambung + alasan | berhenti di langkah terakhir yang tercapai |

Panggilan simulasi (`dryRun: true`) menampilkan SID berawalan `SIM-` dan catatan "Mode uji dry-run".

### 8.4 Skenario simulasi (menulis ke `/demo`)

| # | Skenario | tiltDeg | rpm / speedKmh | state | buzzer | engineOn | Kejadian |
|---|---|---|---|---|---|---|---|
| 1 | Berkendara Normal | 4.2 | 312 / 32.4 | NORMAL | OFF | true | Tidak ada |
| 2 | Belok Tajam | 52 | 300 / 30.0 | WASPADA | INTERMITTENT | true | Tidak ada |
| 3 | Parkir Miring | 70 | 0 / 0 | NORMAL (miring tetapi roda diam, bukan JATUH) | OFF | true | Tidak ada |
| 4 | Jatuh Setelah Bergerak | puncak 78.4 | 270 → 0 / 28.0 | JATUH | CONTINUOUS | false | Satu kejadian baru: `handling=BARU`, `call=pending` |
| 5 | Perangkat Offline | (tetap) | (tetap) | (tetap) | (tetap) | (tetap) | `lastSeen` diubah menjadi 30 detik yang lalu |
| 6 | Kirim Ulang (5×) | — | — | — | — | — | Mengirim **ID kejadian yang sama** lima kali. Hasil harus tetap satu kejadian dan status penanganan tidak kembali ke `BARU` |

Penolakan aturan Firebase karena ID sudah ada dianggap **berhasil** (kejadian sudah terkirim), bukan galat.

## 9. Aturan Keamanan Firebase

Mode uji ("test mode") Firebase berhenti berlaku sekitar 30 hari dan terbuka untuk siapa pun. **Tidak dipakai.** Aturan ditulis di `firebase/database.rules.json`:

1. Akar: `.read` dan `.write` bernilai `false`. Semua jalur dibuka satu per satu.
2. `/users/{uid}`: hanya pemilik akun yang boleh membaca miliknya. Tidak ada penulisan dari web.
3. `/devices/{id}`: dibaca peran `pengendara`, `petugas`, `tim`, `perangkat`. Ditulis hanya peran `perangkat`, dengan pemeriksaan bentuk dan tipe (`state` dan `buzzer` sesuai daftar, `tiltDeg` angka, dan seterusnya).
4. `/incidents/{id}`: dibaca `pengendara`, `petugas`, `tim`. **Dibuat hanya oleh `perangkat`, hanya bila belum ada** (`!data.exists()`), dengan `handling.status = "BARU"` dan `call.status = "pending"`, dan ID harus berawalan `deviceId`.
5. `/incidents/{id}/handling`: hanya peran `petugas` yang boleh mengubah, hanya **satu langkah maju** (`BARU→DITERIMA→MENUJU_LOKASI→DI_LOKASI→SELESAI`), dan `updatedBy` wajib terisi.
6. `/incidents/{id}/call`: **tidak ada penulisan dari web.** Hanya layanan backend (Admin SDK) yang menulis.
7. `/demo/**`: bentuk sama seperti jalur nyata. Dibuat dan dihapus oleh peran `tim`. Penanganan boleh diubah `petugas` agar alur lengkap bisa diuji.
8. Field yang tidak dikenal ditolak (`$other: false`).
9. Peran dibaca dari `root.child('users').child(auth.uid).child('role')`.

Akun ESP32: `perangkat` masuk memakai akun Firebase Authentication khusus (email dan kata sandi lewat REST), lalu mengirim data dengan token tersebut. Kredensialnya hanya ada di firmware, **tidak pernah** di repo ini.

## 10. Panduan Tampilan

Tampilan harus **sama dengan desain**. Sumber kebenaran adalah gambar di `referensi/` (diekspor dari FigCraft) dan nilai di bawah ini. Agen tidak boleh membaca atau menyalin berkas `.figcraft`.

### 10.1 Token

| Token | Gelap | Terang (soft pastel) |
|---|---|---|
| Latar permukaan 1 / 2 / 3 | `#121413` / `#1A1E1C` / `#171A18` | `#F6F4EF` / `#FCFBF8` / `#FAF8F4` |
| Aksen (tombol utama) | `#FF6A13` | `#F09667` |
| Status NORMAL | `#7FB069` | `#C5DFBF` |
| Status WASPADA | `#F2B705` | `#F3DFA2` |
| Status JATUH | `#E5322D` | `#EEB2AF` |
| Teks utama / redup (gelap) | `#E8E6DF` / `#9E9D96` | warna teks terang diambil dari gambar referensi |

Warna lain di gambar (misalnya `#202422`, `#242825`, `#1B201E`) dipakai untuk garis dan permukaan; ambil dari gambar bila dibutuhkan.

- **Skala huruf:** Hero 52 px · Status 30 px · Judul bagian 13 px · Meta 11 px. Teks lain 10–15 px sesuai desain.
- **Huruf:** judul dan teks Bahnschrift; angka dan ID Cascadia Mono (lihat pertanyaan Q3 untuk pengganti di HP).
- **Radius** 2–4 px. **Grid** kelipatan 4 px. **Target sentuh** ≥ 44 px. **Kontras** memenuhi WCAG AA di kedua mode.

### 10.2 Tata letak

| Layar | Lebar | Susunan |
|---|---|---|
| Desktop | 1440 | Header 72 px. Isi selebar 1280 px, jarak antar panel 32 px. Pengendara: baris 1 = status (744) + lokasi (504); baris 2 = grafik (744) + panggilan (504); lalu riwayat (1280) dan simulasi (1280). Petugas: antrean (384) + detail (864) |
| Tablet | 768 | Panel bertumpuk satu kolom |
| Ponsel | 375 | Isi selebar 339 px. Pengendara: bilah bawah dengan empat menu (Kondisi, Lokasi, Riwayat, Simulasi). Petugas: dua tab (Antrean, Detail Aktif) |

### 10.3 Larangan (agar tidak menjadi "slop")

- Jangan menambah elemen, kartu, atau fitur yang tidak ada di desain atau bagian 6.
- Tanpa emoji, tanpa efek bercahaya, tanpa gradasi, tanpa bayangan tebal, tanpa label kapsul di semua tempat.
- Huruf kapital semua hanya di tempat yang kapital di desain.
- Jangan memakai data karangan. Data contoh (fixture) memakai **angka dari desain**: 78.4°, 28.0 km/jam, 270 RPM → 0, 4.2°, 32.4 km/jam, 312 RPM. Tujuannya agar render pertama mudah dibandingkan dengan desain.
- Semua teks antarmuka berbahasa Indonesia.

## 11. Struktur Proyek dan Teknologi

```
motorcrash/
├── PRD.md
├── README.md
├── .gitignore
├── .env.example            # contoh nama variabel, tanpa nilai rahasia
├── requirements.txt        # versi dipin
├── app.py                  # pintu masuk Flask
├── referensi/              # PNG dari FigCraft + URL contoh; bukan kode produksi
├── web/                    # tampilan: templates/, static/css, static/js
├── backend/                # layanan Twilio dan Firebase Admin (Fase 3)
├── firebase/               # database.rules.json
└── docs/                   # catatan uji, keputusan, fixture
```

Pemisahan `web/` dan `backend/` disengaja agar dua orang bisa bekerja tanpa bentrok berkas.

- **Server:** Flask. Dijalankan dengan `host="0.0.0.0"` agar HP di jaringan yang sama dapat membuka web.
- **Tampilan:** HTML, CSS, dan JavaScript modul (tanpa framework berat). Firebase Web SDK dan pustaka peta (Leaflet + OpenStreetMap) dimuat dengan **versi yang dipin**, bukan "latest".
- **Backend (Fase 3):** `firebase-admin` dan `twilio` untuk Python, `python-dotenv` untuk membaca `.env`.
- **Repo publik:** konfigurasi web Firebase (apiKey dan sejenisnya) memang tidak rahasia, tetapi tetap disimpan di `.env`. Aturan Firebase (bagian 9) adalah pelindung datanya.

## 12. Persyaratan Non-Fungsional

- Responsif; prioritas layar ponsel (petugas dan pengendara membuka lewat HP).
- Pembaruan tampilan dari tulis Firebase: **median ≤ 5 detik** (Tabel 3.3 proposal).
- Tetap berguna saat koneksi putus: tampilkan "Terputus" dan data terakhir; jangan layar kosong. Gunakan `.info/connected` untuk mendeteksinya.
- Rahasia (token Twilio, kunci service account Firebase, kredensial akun ESP32, nomor telepon nyata) **tidak pernah** ada di repo atau di `web/`. Semuanya lewat `.env` (tidak di-commit) dan `.env.example` berisi nama variabel saja.
- Bunyi alert: peramban mewajibkan satu klik pengguna sebelum suara boleh diputar. Tombol "Suara" di header sekaligus menjadi klik itu.
- Fokus papan ketik terlihat, modal bisa ditutup dengan Esc.

## 13. Risiko dan Mitigasi

- **R1. Panggilan palsu.** Siapa pun yang menulis kejadian palsu bisa memicu telepon nyata. Mitigasi wajib di backend: hanya `deviceId` terdaftar; batas panggilan per jam (nilai di `.env`); **nomor tujuan hanya dari daftar putih di `.env`, bukan dari data Firebase**; satu ID kejadian = maksimal satu panggilan (klaim atomik: ubah `call.status` dari `pending` ke `queued` lewat transaksi sebelum menelepon); hanya memproses kejadian yang `createdAt`-nya baru (misalnya ≤ 5 menit) agar kejadian lama tidak memicu panggilan saat server dihidupkan ulang.
- **R2. Aturan Firebase.** Wajib memakai aturan sendiri (bagian 9), bukan test mode.
- **R3. Data pribadi.** Tidak ada identitas atau lokasi nyata siapa pun. Nama, plat, dan nomor di prototipe adalah data fiktif berlabel SIMULASI.
- **R4. Akun Twilio trial** hanya dapat menelepon nomor yang sudah diverifikasi. Uji panggilan hanya ke nomor tim.
- **R5. Server di laptop.** Bila laptop mati, tidur, atau berpindah jaringan, web tidak bisa dibuka. Matikan mode tidur saat presentasi dan siapkan alamat IP yang jelas.
- **R6. Panggilan balik Twilio butuh alamat publik.** Laptop biasanya tidak punya alamat publik. Pilihannya: terowongan (Cloudflare Tunnel/ngrok), atau backend **memeriksa status panggilan sendiri** ke Twilio setiap beberapa detik memakai SID. Pilihan kedua tidak butuh alamat publik. Bila memakai panggilan balik, wajib memeriksa tanda tangan `X-Twilio-Signature`.
- **R7. Login dari HP lewat alamat IP laptop** mungkin diblokir Firebase. Coba lebih awal. Bila gagal, pakai terowongan HTTPS.
- **R8. Notifikasi peramban** tidak jalan di HTTP biasa lewat IP. Cadangannya: bunyi dan judul tab berkedip (M13).

## 14. Fase dan Kriteria Penerimaan

**Prioritas bila waktu sempit (demo 6 Desember).** Kerjakan hanya Fase 0, lalu Fase 1 dengan fitur berprioritas **M** saja, urutan `/` → `/uji` → `/petugas` → `/pengendara`. Tunda: semua fitur **S** dan **C** (grafik, ekspor CSV, panel hak akses, stopwatch, mode Terang), peta (cukup tampilkan teks lokasi terdaftar), dan seluruh Fase 2–4. Data awal memakai fixture dari desain (bagian 10.3).

**Fase 0 — Persiapan.** Selesai bila: project Firebase dan Authentication aktif; empat akun uji ada (`pengendara`, `petugas`, `tim`, `perangkat`) dengan peran di `/users`; aturan bagian 9 terpasang; Flask berjalan dan menampilkan halaman kosong; `.env.example` dan `.gitignore` ada; PNG desain ada di `referensi/`.

**Fase 1 — Web + simulator (tanpa perangkat keras).** Kerjakan **satu halaman per sesi**, dengan urutan: `/` (masuk) → `/uji` → `/petugas` → `/pengendara`. Selesai bila:
- login berhasil dan peran diarahkan ke halaman yang benar; akun tanpa peran yang cocok ditolak;
- dari `/uji` sebuah `JATUH` muncul di `/petugas` dalam ≤ 5 detik tanpa refresh;
- petugas dapat memajukan status melalui kelima langkah (`BARU → DITERIMA → MENUJU_LOKASI → DI_LOKASI → SELESAI`) dan `/pengendara` menampilkan perubahan itu;
- satu ID kejadian tidak membuat dua kejadian (skenario 6) dan status tidak kembali ke `BARU`;
- akun `pengendara` tidak bisa menulis status penanganan, dan akun `petugas` tidak bisa menulis telemetri;
- tampilan layak di lebar 360 px dan mirip gambar di `referensi/`.

**Fase 2 — Integrasi ESP32.** Selesai bila: ESP32 menulis format bagian 8 dan dashboard menampilkannya tanpa perubahan kode web; status Offline muncul saat perangkat dimatikan.

**Fase 3 — Backend + Twilio.** Hanya dimulai setelah P6 terjawab. Selesai bila: kejadian baru memicu tepat satu panggilan ke nomor uji; status panggilan tampil di dashboard; panggilan ganda tidak terjadi saat kejadian dikirim ulang; mitigasi R1 berjalan.

**Fase 4 — Pengujian.** Mengisi Tabel 3.3 (Firebase/website: median ≤ 5 detik; Twilio: berhasil ≥ 90%, median ≤ 20 detik; gangguan jaringan tanpa duplikasi; hak akses per peran), dengan data dicatat di `docs/`.

## 15. Pertanyaan Terbuka

| # | Pertanyaan | Default sementara |
|---|---|---|
| P6 | Siapa memegang `backend/` dan akun Twilio? | Belum ada. Karena web berjalan di laptop, `.env` berada di laptop yang menjalankan Flask |
| Q2 | Apakah `ALARM_PALSU` (kejadian ternyata bukan jatuh) ikut dibangun? | Tidak dibangun |
| Q3 | Huruf pengganti untuk HP (Bahnschrift dan Cascadia Mono hanya ada di Windows)? | Agen mengusulkan beberapa huruf berlisensi terbuka, tim memilih |
| Q4 | Siapa mengubah desain sesuai bagian 5 (ambang 65°, nama sensor dan tulisan GPS, kata "Relay", layar masuk, stepper pengendara)? | Desain tidak diubah dulu; PRD yang dipatuhi |
| Q5 | Apakah ID perangkat `ESP32-MTR-01` dan format ID kejadian sudah disepakati dengan pemilik firmware? | `ESP32-MTR-01`; format `{deviceId}-{epoch ms}` |
| Q6 | Apakah ESP32 bisa memakai akun Firebase Authentication dan nilai waktu server (`{".sv":"timestamp"}`)? | Ya (bagian 7 dan 9); pemilik firmware perlu menyetujui |
| Q7 | Siapa menyesuaikan teks proposal (Node.js → Flask, login, hosting, `MIRING` → `WASPADA`, tambahan `DI_LOKASI`)? | Belum ada |
| Q8 | Ambang dan waktu apa yang benar-benar dipakai firmware? Pesan tim menyebut jatuh pada kemiringan di atas 60° selama lebih dari 2 detik dan peringatan sekitar 50°, sedangkan proposal 65°, 1 detik, dan 35° | Angka proposal dipakai sebagai cadangan. Web memakai nilai aktual dari `devices/{id}/config` bila firmware mengirimnya |
| Q9 | Untuk kendaraan yang diparkir miring, status dan buzzer apa yang dikirim firmware? | `NORMAL`, buzzer `OFF`, mesin aktif (sesuai penjelasan tim) |
| Q10 | Apakah pemilik firmware setuju mengganti nama field `relayOn` menjadi `engineOn`? | `engineOn` |
| Q12 | Pada alat, motor dihentikan lewat pin apa: ENA/ENB atau IN1–IN4? (Jumper ENA/ENB di modul masih terpasang atau tidak?) | Web tidak peduli; tampilan hanya memakai `engineOn` dan kata "Mesin diputus". Tulisan di dokumen memakai "pin kendali driver L298N" |
| Q11 | Pesan tim menyebut panggilan ke "nomor darurat seperti ambulans terdekat". Pada prototipe, panggilan hanya ke nomor uji | Nomor uji saja (bagian 4) |

## 16. Aturan untuk Agen AI

1. Baca PRD ini sampai habis sebelum bekerja. Jangan menambah fitur di luar bagian 6.
2. Kerjakan **satu fase, satu halaman** dalam satu sesi. Buat rencana, **tunggu persetujuan**, baru menulis kode.
3. Bila dua dokumen bertentangan (PRD, proposal, desain), **berhenti dan tanya**. Urutan prioritas: aturan domain (bagian 4) > keputusan tim (bagian 2) > PRD > desain (hanya untuk tampilan).
4. Jangan mengubah aturan domain (bagian 4), model data (bagian 8), atau aturan keamanan (bagian 9) tanpa persetujuan manusia; usulkan perubahan di bagian 15.
5. Jangan menaruh rahasia di kode atau repo. Pakai `.env` (tidak di-commit) dan sediakan `.env.example`. Repo ini publik.
6. Pakai gambar di `referensi/` hanya untuk memahami tampilan dan alur. Jangan menyalin kode dari sana. Jangan membuka berkas `.figcraft`.
7. Setelah selesai, **jelaskan perubahan per berkas** dengan bahasa sederhana agar manusia dapat memahami dan menjelaskannya kepada dosen. Bila ada bagian yang sulit dijelaskan, sederhanakan.
8. Setelah satu langkah selesai dan diperiksa, sarankan pesan commit yang jelas. Jangan menggabungkan banyak perubahan dalam satu commit.

---

## Lampiran A. Peta Referensi Desain

Ekspor tiap frame dari FigCraft sebagai PNG (skala 2x) ke `referensi/` dengan nama berikut.

| Berkas | Frame di FigCraft | Dipakai untuk |
|---|---|---|
| `00-design-system.png` | 00 Design System & Components | Warna, huruf, komponen |
| `01a-pengendara-normal-gelap.png` | 01A Pengendara NORMAL (1440) | M5–M10, S1, S2 |
| `01b-pengendara-jatuh-gelap.png` | 01B Pengendara JATUH (1440) | Kondisi kejadian aktif |
| `01c-pengendara-jatuh-tablet-gelap.png` | 01C (768) | Tata letak tablet |
| `01d-pengendara-jatuh-ponsel-gelap.png` | 01D (375) | Tata letak ponsel |
| `01e-petugas-desktop-gelap.png` | 01E Petugas (1440) | M12–M15 |
| `01f-petugas-ponsel-gelap.png` | 01F Petugas (375) | Tata letak ponsel |
| `02a`–`02f-...-terang.png` | 02A–02F | Versi mode Terang dari 01A–01F |
| `03a-state-gelap.png`, `03b-state-terang.png` | 03A, 03B State Eksplisit & Modal | M4 |

Layar **masuk (login)** belum ada di desain. Sampai dibuat, agen membangunnya sederhana dengan token bagian 10.
