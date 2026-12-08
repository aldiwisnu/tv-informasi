# ITPLN Digital Information Display 2.0

Dashboard **TV Informasi Kampus Institut Teknologi PLN (ITPLN)** berbasis **Single Page Application (SPA)** ringan tanpa backend, tanpa database, dan tanpa proses build. Dirancang khusus untuk operasional *digital signage* sepanjang hari (HD 1366×768, Full HD 1920×1080, hingga 4K 3840×2160) dengan jarak baca 3–5 meter serta langsung kompatibel dengan **GitHub Pages**.

---

## 1. Deskripsi Aplikasi

Aplikasi ini menggantikan pendekatan tampilan jadwal lama dengan sistem informasi digital korporat yang modern, rapi, dan mudah dikelola oleh staf Humas ITPLN:

- **Layar TV Utama (`#/tv`)**: Layout 16:9 layar penuh tanpa scrollbar (Header 10% · Konten Utama 82% · Footer 8%), jam digital WIB real-time (`Asia/Jakarta`), agenda pimpinan dengan status otomatis & auto-pagination, pemutar multimedia multi-format (YouTube Embed, MP4, Poster Landscape/Portrait tanpa terpotong, Prestasi Mahasiswa, Berita Kampus otomatis dari `itpln.ac.id`, Countdown Event), running text kontinu, serta dukungan banyak layar TV (`#/tv?screen=lobby`, `#/tv?screen=rektorat`, `#/tv?screen=akademik`).
- **Panel Admin (`#/admin`)**: Antarmuka manajemen konten responsif (desktop & mobile) dengan CRUD lengkap, penyimpanan draft lokal (`LocalStorage`) yang terpisah dari data TV publik, Preview TV layar penuh/tertanam, uji koneksi WordPress REST API, validasi skema JSON, serta alur Import/Export `content.json` untuk publikasi via GitHub Pages.

---

## 2. Arsitektur Sistem

Aplikasi berjalan **100% di sisi browser (client-side static SPA)**:

- **Teknologi**: HTML5, Vanilla JavaScript ES6+ (ES Modules), Tailwind CSS Play CDN, Native CSS (termasuk fallback tampilan dasar jika CDN gagal dimuat), Inline SVG, Native Fetch API, Hash Routing (`window.location.hash`).
- **Pemisahan 4 Lapis Data (`js/storage.js`)**:
  1. **Published Data**: `./data/content.json` (dibaca layar TV publik dengan `cache: 'no-store'`).
  2. **Admin Draft**: `localStorage` (`itpln_tv_admin_draft_v2`), hanya untuk penyuntingan admin.
  3. **Admin Preview**: `#/tv?preview=1` membaca Draft Admin tanpa memengaruhi TV publik.
  4. **Last Known Good**: `localStorage` (`itpln_tv_last_known_good_v2`) sebagai cadangan otomatis TV apabila jaringan terputus sementara.
- **Auto-Refresh Selektif**: Layar TV mengecek `./data/content.json` setiap 60 detik. Jika hanya agenda yang berubah, video yang sedang diputar di kolom multimedia **tidak dihentikan**.

---

## 3. Struktur Folder

```text
itpln-tv-information/
├── index.html                   # Entry point SPA tunggal
├── .nojekyll                    # Mencegah GitHub Pages memproses Jekyll
├── README.md                    # Dokumentasi lengkap (file ini)
├── assets/
│   ├── images/
│   │   ├── logo-itpln.png       # Logo resmi ITPLN (horizontal, transparan)
│   │   ├── logo-itpln-icon.png  # Ikon/logomark resmi ITPLN (favicon)
│   │   ├── default-poster.svg   # Poster fallback jika semua media gagal
│   │   └── news-placeholder.svg # Gambar cadangan berita
│   ├── posters/                 # Folder poster kegiatan (JPG/PNG/WEBP/SVG)
│   └── videos/                  # Folder video MP4 lokal (< 25 MB disarankan)
├── css/
│   └── style.css                # Design tokens, signage layout, animasi, fallback CSS
├── js/
│   ├── app.js                   # Entry point, daftar route SPA, error boundary
│   ├── router.js                # Hash router + pembersihan resource otomatis
│   ├── auth.js                  # Client-side SHA-256 login & SessionStorage 30 menit
│   ├── storage.js               # Manajemen 4-lapis data, validasi JSON, deteksi konflik
│   ├── dashboard.js             # Orkestrator TV, jam WIB, 6 mode rotasi, auto-refresh
│   ├── agenda.js                # Engine status WIB, merge pimpinan, auto-pagination
│   ├── media.js                 # Player YouTube/MP4/Poster/Prestasi/Berita/Countdown
│   ├── news.js                  # Integrasi WP REST API itpln.ac.id + fallback JSON
│   ├── ticker.js                # Running text kontinu + identitas itpln.ac.id/@itpln
│   ├── github.js                # 1-Klik Publish content.json & upload poster via GitHub API
│   ├── admin.js                 # Panel Admin lengkap + CRUD + Preview + Backup/Export
│   └── utils.js                 # Formatter WIB, sanitasi DOM aman, validasi URL, SVG
└── data/
    └── content.json             # Penyimpanan data utama aplikasi
```

---

## 4. Cara Menjalankan Melalui Static HTTP Server

Karena aplikasi menggunakan **JavaScript ES Modules** (`<script type="module">`) dan `fetch('./data/content.json')`, file `index.html` **harus dijalankan melalui HTTP server** (bukan dibuka langsung via `file://`).

Pilih salah satu cara di komputer lokal:

- **VS Code Live Server**: Klik kanan `index.html` → **Open with Live Server**.
- **Python 3** (jika terpasang):
  ```bash
  cd itpln-tv-information
  python -m http.server 8080
  ```
  Buka `http://localhost:8080/`.
- **Windows PowerShell (tanpa instalasi tambahan)**: Jalankan static server ringan atau buka folder proyek melalui server HTTP statis pilihan Anda (Nginx, Caddy, Apache, IIS, atau GitHub Pages).

---

## 5. Cara Menggunakan Dashboard TV

- **URL Utama**: `#/tv` (default otomatis saat membuka halaman utama).
- **URL Multi-Layar**:
  - `#/tv?screen=default` — Layar Utama
  - `#/tv?screen=lobby` — Lobby Utama Menara PLN
  - `#/tv?screen=rektorat` — Lantai Rektorat (filter Rektor & WR I–II)
  - `#/tv?screen=akademik` — Area Layanan Akademik & Mahasiswa (filter WR I & WR III + mode rotasi layar penuh)
- **Pintasan Keyboard**:
  - Tekan `F` untuk masuk/keluar mode **Fullscreen**.
  - Tekan `A` untuk membuka **Panel Admin** (`#/admin`).
- **Kontrol Mouse**: Arahkan kursor ke area tengah atas layar untuk memunculkan tombol **Fullscreen** dan **Admin** yang tersembunyi otomatis saat idle.

---

## 6. Cara Login Admin

1. Buka rute `#/login` (atau klik tombol **Admin** / tekan `A` dari layar TV).
2. Masukkan kredensial demo default:
   - **Username**: `admin_humas`
   - **Password**: `ItplnHumas2026!`
3. Klik **Masuk ke Panel Admin**.
4. Sesi berlaku selama **30 menit** di `sessionStorage` dan akan otomatis mengarahkan kembali ke halaman login saat habis atau tab browser ditutup.

---

## 7. Cara Mengganti Password Admin

1. Buka browser (Chrome/Edge), tekan `F12` → tab **Console**.
2. Jalankan perintah berikut untuk menghasilkan hash SHA-256 dari password baru Anda:
   ```javascript
   crypto.subtle.digest('SHA-256', new TextEncoder().encode('PASSWORD_BARU_ANDA'))
     .then(buf => console.log([...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')));
   ```
3. Salin hasil hash 64 karakter hex tersebut.
4. Buka file `js/auth.js`, lalu ubah konstanta `DEMO_USERNAME` dan `DEMO_PASSWORD_SHA256`.
5. Simpan dan commit perubahan `js/auth.js` ke repository GitHub.

> **Penting**: Jangan gunakan password rahasia akun institusi atau token GitHub di `js/auth.js` karena kode JavaScript dapat dilihat publik di browser.

---

## 8. Cara Mengelola Konten (Agenda, Video, Poster, Playlist)

### Menambahkan Agenda Pimpinan
1. Masuk ke menu **Agenda Pimpinan** (`#/admin/agenda`) → klik **Tambah Agenda**.
2. Isi Nama Kegiatan, Tanggal, Jam Mulai (WIB), Jam Selesai (boleh dikosongkan untuk kegiatan *"– Selesai"*), Lokasi, Prioritas, serta pilih satu atau lebih pimpinan (Rektor / Wakil Rektor I–IV).
3. Centang **Disetujui untuk publikasi TV** agar tampil di layar publik.
4. Klik **Simpan Agenda**.

### Menambahkan Video (YouTube atau MP4 Lokal)
1. Masuk ke menu **Multimedia** (`#/admin/media`) → klik **Tambah Multimedia**.
2. Untuk **YouTube**: pilih tipe `YouTube Embed`, tempel URL YouTube (misal `https://www.youtube.com/watch?v=...`), dan tentukan durasi rotasi dalam detik.
3. Untuk **MP4 Lokal**: pilih tipe `Video MP4`, pilih file lokal pada kotak **Preview File Lokal** untuk melihat pratinjau sekaligus mengisi path otomatis `./assets/videos/nama-file.mp4`. Unggah file MP4 tersebut ke folder `assets/videos/` di repository GitHub.

### Menambahkan Poster
1. Di menu **Multimedia**, klik **Tambah Multimedia** → pilih tipe `Poster / Gambar`.
2. Pilih file gambar (JPG, PNG, WEBP, atau SVG) untuk pratinjau lokal dan pengisian path otomatis `./assets/posters/nama-poster.jpg`.
3. Pilih orientasi `Otomatis` atau `Portrait` (poster portrait otomatis tampil utuh dengan `object-fit: contain` tanpa terpotong).
4. Unggah file gambar ke folder `assets/posters/` di repository GitHub saat publikasi.

### Mengatur Playlist & Urutan Tayang
- Ubah angka **Urutan Playlist** (`1, 2, 3, ...`), **Durasi (detik)**, **Tanggal Mulai/Berakhir**, dan tombol **Aktif/Nonaktif** pada tabel Multimedia.
- Untuk mengatur playlist per lokasi TV (misal Lobby vs Rektorat), buka menu **Pengaturan & Layar** (`#/admin/settings`) → bagian **Konfigurasi Multiple Layar TV**.

### Menghapus Data Simulasi Demo Sebelum Produksi
- Buka menu **Overview** (`#/admin`), klik tombol merah **Hapus Semua Data Demo** pada kotak peringatan simulasi, lalu export `content.json` baru.

---

## 9. Cara Mengganti Logo & Mengubah Warna

### Mengganti Logo Resmi ITPLN
- Logo resmi ITPLN sudah terpasang di `assets/images/logo-itpln.png` (dan ikon favicon di `assets/images/logo-itpln-icon.png`).
- Jika ingin memperbarui versi logo di masa depan, cukup timpa `assets/images/logo-itpln.png` atau ubah kolom **Path / URL Logo Resmi** di menu **Pengaturan & Layar**.

### Mengubah Warna Desain (Brand Guideline ITPLN)
- Warna utama aplikasi sudah mengikuti **Brand Guideline Resmi ITPLN (VI. Pemakaian Warna)**:
  - **Biru Gelap**: `#035B71` (R3 G91 B113 / C98 M64 Y49 K7)
  - **Biru Terang**: `#00B6B9` (C74 M15 Y26 K0)
- Anda dapat menyesuaikan variabel warna di blok `:root` pada `css/style.css`:
  ```css
  :root {
    --color-navy: #035B71;
    --color-toska: #00B6B9;
    --color-gold: #FFC72C;
    --color-bg: #F2F7F9;
  }
  ```

---

## 10. Cara Import & Export JSON

1. Buka menu **Import/Export & Publikasi** (`#/admin/backup`).
2. **Export**: Klik **Export content.json** untuk mengunduh file JSON versi terbaru (`version` otomatis bertambah bila ada perubahan dibanding data terpublikasi).
3. **Import**: Klik **Import content.json** dan pilih file `.json`. Sistem akan memvalidasi seluruh skema (versi, array wajib, format tanggal, keamanan protokol URL) dan menolak file rusak tanpa merusak draft.
4. **Backup & Restore**: Gunakan **Buat Backup JSON** untuk menyimpan cadangan lokal + file arsip tanggal hari ini.

---

## 11. Cara Upload Media & Deployment ke GitHub Pages

1. Buat repository baru di GitHub (misal `itpln-tv-information`).
2. Unggah seluruh isi folder `itpln-tv-information/` (pastikan `index.html`, `.nojekyll`, `css/`, `js/`, `data/`, dan `assets/` berada di root repository).
3. Pada repository GitHub, buka **Settings → Pages**.
4. Pada bagian **Build and deployment**:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` (folder `/ (root)`) → klik **Save**.
5. Tunggu 1–2 menit hingga URL GitHub Pages aktif, misalnya:
   `https://<username-atau-org>.github.io/itpln-tv-information/`
6. Karena seluruh aset menggunakan *relative path* (`./assets/...`, `./data/content.json`), aplikasi langsung berjalan mulus di URL subdirectory tersebut.

---

## 12. Cara Memperbarui Konten pada Seluruh TV

### Cara Otomatis (1 Klik dari Panel Admin — Disarankan)
1. Buat **Fine-Grained Personal Access Token (PAT)** di `https://github.com/settings/personal-access-tokens/new`:
   - Pada **Repository access**, pilih **Only select repositories** → pilih khusus repo `tv-informasi`.
   - Pada **Repository permissions**, ubah **Contents** menjadi **Read and write** → klik **Generate token**.
2. Login ke Panel Admin (`#/login`), buka **Import/Export & Publikasi** (`#/admin/backup`) atau klik tombol **Publikasikan ke GitHub** di pojok kanan atas.
3. Tempel token (hanya disimpan di `sessionStorage`, otomatis terhapus saat Logout / tutup tab, tidak pernah disimpan di kode atau `content.json`).
4. Setelah mengedit agenda, poster, berita, atau running text:
   - Untuk poster/gambar baru, Anda dapat langsung menekan tombol **Upload Langsung ke GitHub (`assets/posters/`)** pada modal Tambah/Edit Multimedia.
   - Klik **Publikasikan ke GitHub** → `data/content.json` otomatis ter-commit & ter-push ke branch `main`, badge status langsung menjadi hijau (**Sinkron dengan Published**), dan GitHub Pages otomatis deploy dalam ±1–2 menit.

### Cara Manual (Cadangan Tanpa Token)
1. Admin login di `#/login`, ubah konten, lalu cek via **Preview TV** (`#/admin/preview`).
2. Klik **Export content.json**.
3. Jika ada poster/video baru, unggah file ke folder `assets/posters/` atau `assets/videos/` di GitHub.
4. Ganti file `data/content.json` pada repository GitHub lalu lakukan **Commit**.
5. Setelah GitHub Pages selesai deploy (±1–2 menit), **seluruh TV kampus akan mengambil konten terbaru secara otomatis dalam 60 detik** tanpa perlu menyentuh remote TV.

---

## 13. Cara Menjalankan Mode Kiosk (Operasional TV 24 Jam)

### Google Chrome / Microsoft Edge (Windows)
Buat shortcut desktop dengan target perintah berikut:
```bat
"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk --autoplay-policy=no-user-gesture-required --disable-infobars --noerrdialogs "https://<org>.github.io/itpln-tv-information/#/tv?screen=lobby"
```
Untuk layar Rektorat, cukup ganti parameter menjadi `#/tv?screen=rektorat`.

### Tips Operasional Perangkat TV / Mini PC
- Matikan mode *Sleep* / *Screen Saver* pada pengaturan daya sistem operasi.
- Pasang shortcut Chrome Kiosk di folder Startup (`shell:startup`) agar TV langsung menampilkan dashboard secara otomatis setelah listrik/PC menyala kembali.
- Tekan `Alt + F4` jika perlu menutup mode kiosk untuk pemeliharaan.

---

## 14. Troubleshooting

| Gejala | Penyebab Umum | Solusi |
| :--- | :--- | :--- |
| Halaman kosong / gagal memuat `content.json` | Membuka `index.html` langsung via `file://` | Jalankan lewat HTTP server statis atau GitHub Pages. |
| Berita dari `itpln.ac.id` tidak muncul | Jaringan offline / firewall kampus memblokir `itpln.ac.id` | Aplikasi otomatis menampilkan berita manual dari `content.json`. Cek via tombol **Uji Koneksi WP API** di `#/admin/news`. |
| Perubahan Admin tidak muncul di TV publik | Perubahan baru tersimpan di Draft Lokal (`LocalStorage`) | Lakukan **Export content.json** dan commit ke `data/content.json` di GitHub. |
| Muncul peringatan **Konflik Versi** | Admin lain sudah memperbarui `content.json` di GitHub | Export draft sebagai cadangan atau klik **Muat Ulang Data Terpublikasi**. |
| Video MP4 lokal tidak diputar | Path salah, file belum diunggah ke `assets/videos/`, atau codec tidak didukung | Pastikan path `./assets/videos/nama.mp4`, codec H.264/MP4, dan ukuran file di bawah batas GitHub. |
| YouTube tidak memutar otomatis | Kebijakan browser pada audio tidak mute | Aplikasi sudah memakai `autoplay=1&mute=1`; gunakan flag `--autoplay-policy=no-user-gesture-required` pada mode kiosk. |

---

## 15. Keterbatasan Sistem (Transparansi Arsitektur)

1. **Keterbatasan Sistem Tanpa Backend**:
   - Publikasi perubahan ke seluruh TV bersifat manual (Export `content.json` → Commit GitHub), bukan klik publish otomatis langsung ke server.
   - Tidak terdapat pemantauan status online/offline real-time seluruh perangkat TV secara terpusat.
   - Tidak ada upload file media langsung dari browser ke server; media lokal harus diunggah ke folder `assets/` di repository GitHub.
2. **Keterbatasan Tailwind Play CDN**:
   - Memerlukan koneksi internet saat pertama kali memuat halaman untuk menghasilkan kelas utilitas Tailwind. File `css/style.css` sudah menyediakan *native CSS fallback* agar layout TV dan admin tetap terbaca rapi apabila CDN sedang lambat atau terputus.
   - Tailwind Play CDN dirancang untuk kemudahan tanpa build process; untuk skala enterprise dengan kebijakan jaringan tertutup (offline intranet penuh), Tailwind dapat diganti dengan CSS statis terkompilasi di masa depan.
3. **Keterbatasan Client-Side Authentication**:
   - Login di `js/auth.js` menggunakan SHA-256 + `sessionStorage` di sisi browser sehingga **hanya berfungsi sebagai pembatas antarmuka** dan dapat dilewati oleh pengguna teknis melalui DevTools.
   - Keamanan publikasi sesungguhnya dijaga sepenuhnya oleh **izin akses (write permission / branch protection) pada repository GitHub**.
   - Jangan pernah memasukkan data rahasia, jadwal privat, password asli institusi, atau GitHub Personal Access Token ke dalam source code maupun `content.json`.
