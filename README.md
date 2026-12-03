<<<<<<< HEAD
## (Revisi 1): keamanan

- **Header keamanan** (`keamanan.js`, memakai paket **helmet**; wajib `npm install` sekali): Content-Security-Policy (skrip hanya dari server sendiri), X-Frame-Options, nosniff, Referrer-Policy `strict-origin-when-cross-origin`, HSTS (production), COOP/CORP, Permissions-Policy, dan `Cache-Control: no-store` untuk jawaban `/api`. Peta Leaflet, ubin OpenStreetMap, gambar berita, video YouTube, Google Fonts, dan geolokasi peta sudah diizinkan. Berita Google News dan YouTube diambil oleh **server**, jadi tidak terkena header ini.
- **TRUST_PROXY**: isi `TRUST_PROXY=1` di `.env` bila memakai Nginx/Caddy.
- **Pembatas per akun**: 10 login gagal per email dalam 30 menit (selain pembatas per IP). Waktu jawaban untuk email tak terdaftar disamakan.
- **Tanpa akun admin bawaan**: sandi `jomox` dihapus dari kode. Isi `ADMIN_EMAIL` dan `ADMIN_PASSWORD` (min. 12 karakter) di `.env`. Bila database masih punya admin bersandi bawaan, server memberi peringatan (di production menolak menyala).

# Siaga Lebak Selatan

Website berita bencana alam Lebak Selatan untuk relawan (data dari Google Berita dan YouTube, difilter otomatis).

## Menjalankan
1. Pasang Node.js 18 atau lebih baru.
2. Di terminal VS Code: `npm install` lalu `npm start`
3. Buka http://localhost:3000

## Menyesuaikan
Semua di `server.js`:
- `QUERIES`: kueri pencarian ke Google Berita (kueri YouTube ada di `youtube.js`)
- `LOKASI_PASTI` / `LOKASI_AMBIGU`: daftar kecamatan/desa untuk filter lokasi
- `KATEGORI`: kata kunci tiap jenis bencana
- `CACHE_MS`: seberapa sering server menanyakan ulang ke Google

## (revisi 2) Siaga Lebak Selatan: megathrust Selat Sunda
Tanpa paket baru: `npm install` lalu `npm start`.

**Alur persetujuan**
- Berita Google dan laporan masyarakat TIDAK langsung tampil. Semuanya masuk ke halaman **Notifikasi** (khusus admin, ada angka merah di menu).
- Admin klik **Verifikasi** -> item tampil di timeline publik dengan tanda "Terverifikasi". Di Notifikasi ada filter Semua / Berita / Laporan.
- Di timeline, admin hanya punya tombol **Hapus**. Berita yang dihapus tidak akan muncul lagi; laporan yang dihapus hilang permanen.
- Laporan yang dikirim admin terbit langsung sebagai **Laporan GMLS**. Kiriman publik tampil sebagai **Laporan Masyarakat** setelah diverifikasi.

**Akun**
- Hanya ada dua peran: admin dan publik. Publik boleh memakai website tanpa masuk, tetapi harus masuk (atau mendaftar akun) untuk mengirim laporan (revisi 4).
- Mendaftar sebagai relawan/lembaga membuat akun publik. Status (Aktif / Tidak Aktif / Dalam Perjalanan) dan lokasi tugas hanya bisa diubah admin. Status awal: Tidak Aktif.
- Admin pertama dibuat otomatis (lihat `seedAdmin` di `auth.js`; isi lewat `ADMIN_EMAIL` dan `ADMIN_PASSWORD` di `.env`).

**Data pribadi relawan** (nama lengkap, tanggal lahir, HP, alamat, foto; NIK tidak dikumpulkan): hanya terlihat admin lewat tombol Detail. Tabel publik hanya menampilkan nama/lembaga, jenis, cluster kebencanaan, lokasi tugas, dan status.
- Data disimpan di database MySQL/MariaDB (lihat bagian "Database MySQL" di bawah); foto profil (JPEG 480px) juga di database (tabel `relawan_foto`). Satu cadangan database sudah mencakup semuanya.
- Untuk penggunaan sungguhan: pasang HTTPS, dan pertimbangkan enkripsi data pribadi.
- Batas usia pendaftar ada di `MIN_USIA` (`api.js`).

**Menyetel topik berita**: kata kunci kategori dan lokasi ada di bagian atas `server.js`.

## (revisi 3) Peta
**Wajib: jalankan `npm install` lagi** (ada paket baru: `leaflet`). Tanpa itu, kotak peta menampilkan pesan galat.

- **Library**: Leaflet, disajikan dari `node_modules` lewat `/vendor/leaflet` (tanpa CDN). **Peta dasar**: OpenStreetMap.
- **Isi peta**: gempa dirasakan dan peringatan tsunami dari BMKG (diambil server, cache 2 menit), laporan yang sudah diverifikasi dan bertitik.
  Data BMKG tampil langsung tanpa persetujuan admin (data resmi dan butuh cepat). Sumbernya selalu ditulis "BMKG".
- **Halaman Peta**: legenda (klik untuk menyembunyikan/menampilkan) dan Filter Informasi (wilayah, sumber, kategori, waktu). Kotak wilayah adalah perkiraan kasar, ada di `WILAYAH` di `api.js`.
- **Timeline** punya kartu "Situasi Terkini" dengan peta mini dan tombol "Lihat Peta Lengkap".
- **Laporan Lapangan**: pelapor boleh menandai titik (klik peta, isi koordinat, atau "Gunakan lokasi saya"). Tanpa titik, laporan tetap tampil di timeline tetapi tidak di peta.
- **Peta dasar untuk produksi**: server tile publik OpenStreetMap hanya untuk pemakaian ringan. Untuk situs yang ramai, pakai penyedia tile (mis. MapTiler, Stadia, atau tile sendiri) lewat variabel `TILE_URL` dan `TILE_ATTRIBUTION`.

## (revisi 4) Masuk dan daftar
Tidak perlu `npm install` ulang.

- **Tombol Masuk** di header membuka menu: Log in sebagai Publik, Log in sebagai Admin, dan Daftar akun.
- **Halaman terpisah** (bukan popup): `/masuk` (publik), `/masuk-admin` (admin), `/daftar` (akun baru). File ada di `public/` (`masuk.html`, `masuk-admin.html`, `daftar.html`, `akun-halaman.css`, `akun-halaman.js`).
- **Peran dicek di server**: akun admin ditolak di halaman login publik, dan sebaliknya (`/api/login` menerima `peran`).
- **Daftar akun** (`POST /api/akun`) membuat akun publik sederhana (email, password, nama lengkap, jenis kelamin, nomor kontak, tanggal lahir). Akun ini TIDAK masuk tabel Relawan & Lembaga. Pendaftaran relawan/lembaga tetap lewat formulir di halaman Relawan & Lembaga. Batas usia memakai `MIN_USIA` di `api.js`.
- **Laporan Lapangan wajib masuk**: pengunjung yang belum masuk melihat pesan untuk masuk atau membuat akun; server juga menolak `POST /api/laporan` tanpa login.
- Setelah masuk dari pesan itu, pengguna dikembalikan ke Laporan Lapangan (parameter `?lanjut=laporan`).

## (revisi 5) Database MySQL
Data (akun, laporan, keputusan admin, sesi login) sekarang disimpan di MySQL/MariaDB, tidak lagi di `data/db.json`. Tampilan website tidak berubah. **Wajib `npm install` lagi** (paket baru: `mysql2`, `dotenv`).

**Pasang di komputer sendiri (Windows + XAMPP)**
1. Buka XAMPP Control Panel, klik **Start** pada **MySQL** (Apache hanya perlu jika ingin membuka phpMyAdmin).
2. Di folder proyek: `npm install`.
3. Salin `.env.example` menjadi `.env` (bawaan XAMPP: user `root`, tanpa password, sudah cocok).
4. **Punya `db.json` dari versi file JSON?** Taruh folder `data/` lama (berisi `db.json` dan `foto/`) di folder proyek, lalu jalankan `npm run db:migrasi` SEBELUM `npm start` pertama. Jika `npm start` dijalankan lebih dulu, admin bawaan sudah terbuat dan admin lama tidak terpindah.
5. `npm start`. Database `siaga_lebak_selatan` dan semua tabel dibuat otomatis dari `schema.sql`.
6. Lihat isi data di http://localhost/phpmyadmin.

**Server sungguhan**
- Jangan pakai `root`. Buat user khusus:
  `CREATE USER 'siaga'@'localhost' IDENTIFIED BY 'sandi-yang-kuat';`
  `GRANT ALL PRIVILEGES ON siaga_lebak_selatan.* TO 'siaga'@'localhost';`
  lalu isi `DB_USER` dan `DB_PASSWORD` di `.env`. Buat databasenya lebih dulu jika user ini tidak boleh membuat database.
- Isi `NODE_ENV=production`, `ADMIN_EMAIL`, dan `ADMIN_PASSWORD` di `.env`, dan pasang HTTPS (cookie login hanya dikirim lewat HTTPS pada mode ini).
- **Cadangan rutin**: `mysqldump -u siaga -p siaga_lebak_selatan > cadangan.sql` (sudah mencakup foto). Simpan cadangan di tempat aman karena berisi data pribadi, dan uji cara memulihkannya.
- Jangan unggah `.env` dan `data/` ke GitHub (sudah ada di `.gitignore`).

**Berkas baru**: `schema.sql` (struktur tabel), `db.js` (koneksi), `scripts/migrasi-json.js`, `.env.example`.

## (Revisi 6): daftar relawan dari akun, popup konfirmasi
Tidak perlu `npm install` ulang. Cukup jalankan `npm start`: kolom baru `nama_relawan` ditambahkan ke tabel `users` otomatis dan data relawan lama disesuaikan.

- **Daftar relawan/lembaga memakai akun yang sudah login.** Email, nama lengkap, tanggal lahir, jenis kelamin, dan nomor HP diisi otomatis dari akun (tidak bisa diubah di formulir), kolom kata sandi dihapus. Pengunjung yang belum masuk diminta masuk atau membuat akun dulu; admin tidak melihat formulir. Rute baru: `POST /api/relawan` dan `GET /api/profil`. Rute lama `/api/register` dihapus.
- **Nama akun dan nama relawan dipisah**: sapaan "Halo, ..." memakai nama lengkap orangnya, sedangkan tabel Relawan & Lembaga memakai kolom `nama_relawan` (misalnya "PMI Lebak").
- **Tombol Hapus di tabel Relawan & Lembaga** kini hanya menghapus profil relawan. Akun login dan laporan orang itu tetap ada.
- **Popup biru** (`public/dialog.js` dan `dialog.css`, bisa dipakai ulang lewat `Dialog.konfirmasi(...)` dan `Dialog.info(...)`): konfirmasi keluar, konfirmasi hapus (berita, laporan, relawan), pemberitahuan laporan terkirim, pendaftaran relawan berhasil, dan akun berhasil dibuat (lanjut ke beranda).

## (Revisi 7): tabel relawan terpisah, log admin, hapus data saya
**Cadangkan database dulu** (phpMyAdmin: Export, atau `mysqldump`), lalu jalankan `npm start`. Tidak perlu `npm install` ulang. Saat pertama jalan, data relawan di tabel `users` dan foto di `data/foto/` dipindahkan otomatis ke tabel baru. Jika ada yang tidak lengkap, server berhenti dengan pesan galat dan data lama tidak diubah. Setelah memastikan foto relawan tampil, folder `data/foto/` boleh dihapus.

**Struktur data**
- `users`: akun saja (email, kata sandi ter-hash, nama, nama lengkap, jenis kelamin, HP, tanggal lahir).
- `relawan`: profil relawan/lembaga (nama, jenis, keahlian [berisi Cluster Kebencanaan], lokasi, status, domisili, alamat). Terhubung ke akun lewat `user_id` (UNIQUE: satu akun satu profil, `ON DELETE CASCADE`).
- `relawan_foto`: foto profil (MEDIUMBLOB). Terpisah agar tidak ikut terbaca saat daftar relawan dimuat.
- `log_admin`: catatan aktivitas admin.
- Pemeriksaan login (setiap permintaan) hanya membaca kolom akun yang ringkas; HP dan tanggal lahir dibaca hanya saat dibutuhkan.

**Daftar relawan** tetap wajib login. Pengunjung yang menekan tombol daftar melihat popup untuk masuk atau membuat akun, lalu dikembalikan ke halaman relawan setelah login (sama seperti Laporan Lapangan). Server juga menolak pendaftaran tanpa login.

**Hapus data saya**: relawan yang sudah terdaftar melihat tombol "Hapus data relawan saya" di halaman Relawan & Lembaga. Profil, alamat, dan foto dihapus permanen; akun login dan laporannya tetap ada. (HP dan tanggal lahir milik akun tidak ikut terhapus.)

**Log Aktivitas** (menu khusus admin, `GET /api/log`): mencatat waktu, email admin, aksi, rincian, dan IP untuk: masuk admin, percobaan masuk admin yang gagal, verifikasi/hapus item, menerbitkan Laporan GMLS, mengubah status/lokasi relawan, menghapus relawan, dan membuka data lengkap atau foto relawan (dicatat paling sering sekali per 10 menit untuk hal yang sama). Catatan lama tentang posko tetap tampil sebagai riwayat. Kata sandi dan isi data pribadi tidak pernah dicatat. Log tidak terhapus otomatis; bersihkan berkala sesuai kebijakan Anda, misalnya:
`DELETE FROM log_admin WHERE ts < (UNIX_TIMESTAMP() - 365*24*3600) * 1000;`

**Catatan MariaDB/XAMPP**: foto maksimal 400 KB, di bawah batas `max_allowed_packet` bawaan (1 MB). Jika Anda menaikkan batas ukuran foto di `api.js` (`FOTO_MAX`), naikkan juga `max_allowed_packet` di `my.ini`.

## (Revisi 8): Notifikasi, batas peta, popup peta
Tidak perlu `npm install` ulang dan tidak ada perubahan database. Cukup ganti berkas dan muat ulang browser (Ctrl+F5).

- **Halaman Notifikasi (admin)**: tiap item kini punya tombol **Verifikasi** dan **Hapus**. Keduanya meminta konfirmasi lewat popup biru lebih dulu (Hapus memakai popup yang sama dengan timeline).
- **Peta dibatasi ke Indonesia** (halaman Peta dan pemilih titik di Laporan Lapangan): peta tidak bisa digeser keluar wilayah Indonesia, dan zoom-out berhenti saat seluruh Indonesia pas di layar (tombol "-" menjadi nonaktif). Batasnya ada di `BATAS_INDONESIA` pada `public/peta.js`. Validasi titik laporan tetap hanya untuk wilayah Banten / Selat Sunda.
- **Popup penanda peta** (gempa, Laporan Masyarakat, Laporan GMLS) memakai lebar tetap dan tabel label/isi yang sama, sehingga isi laporan yang panjang tidak lagi tertekan menjadi satu huruf per baris. Popup yang sangat tinggi bisa digulir. Laporan juga menampilkan baris Status "Terverifikasi admin".

## (Revisi 9): tampilan HP/tablet dan tema hijau
Hanya tampilan yang berubah (HTML, CSS, satu file JS kecil). Tidak perlu `npm install` ulang, database dan fitur tidak tersentuh.

- **Responsif**: halaman menyesuaikan lebar layar (HP kecil 320px sampai laptop). Di layar **1023px ke bawah** (HP, iPad tegak) menu samping disembunyikan dan dibuka dengan tombol tiga garis di bilah atas; di **1024px ke atas** (laptop, iPad mendatar) menu tampil terus. Titik ubah ada di `public/responsif.css` dan `public/menu.js` (harus sama: `1023px`).
- **Bilah atas** (tombol Menu, Masuk/akun) kini tetap terlihat saat halaman digulir, jadi menu selalu bisa dibuka.
- **Menu HP**: ditutup dengan latar gelap, tombol Esc, atau memilih halaman. Papan ketik/pembaca layar dilayani (aria-expanded, fokus tidak keluar dari menu saat terbuka).
- **Tema putih + hijau**: warna utama ada di bagian atas `public/style.css` (`--sea`, `--sea-deep`, `--mint`). Popup (`dialog.css`) dan halaman masuk/daftar (`akun-halaman.css`) ikut hijau. Warna data di peta (merah gempa, oranye tsunami, ungu GMLS, biru posko) sengaja tidak diubah supaya legenda tetap jelas.
- **Ikon menu**: folder `public/icons/` (timeline, peta, relawan, laporan, notifikasi, log, tentang, menu). Untuk mengganti ikon, timpa file PNG dengan nama yang sama.
- **iPhone**: `viewport-fit=cover` dan `env(safe-area-inset-*)` menjaga isi dari poni/sudut layar; semua kolom isian 16px agar Safari tidak memperbesar halaman saat diketuk.

## (Revisi 10): header hijau, lonceng laporan penting
Tidak perlu `npm install` ulang. Jalankan `npm start`: dua kolom baru ditambahkan otomatis ke database yang ada (`laporan.penting` dan `users.notif_dilihat`). Cadangkan database dulu seperti biasa.

- **Header hijau kembali**: bilah atas (Halo, nama, Keluar) dan kepala halaman (judul, Muat ulang) memakai warna revisi 8 (`--header: #0c4a57` di `public/style.css`). Warna hijau menu dan tombol lainnya tidak berubah.
- **Tanda penting (admin)**: di Laporan Lapangan, admin melihat kotak centang "Tandai sebagai penting / mendesak". Laporan tetap tampil di timeline dengan tanda **PENTING** (garis merah), dan di popup peta ada baris Prioritas. Akun publik tidak melihat kotak ini, dan server mengabaikan tanda penting dari akun selain admin.
- **Lonceng (pengguna publik yang sudah masuk)**: ikon kecil di samping tombol Keluar dengan lencana merah berisi jumlah laporan penting yang belum dilihat. Menekannya membuka daftar laporan penting dari admin dalam 7 hari terakhir (maksimal 20) dan menandainya sudah dilihat. Dicek ulang tiap menit dan saat tab dibuka kembali. Admin tidak memakai lonceng ini; admin tetap memakai halaman Notifikasi (antrean verifikasi).
- **Rute baru**: `GET /api/notif` dan `POST /api/notif/baca`. Log aktivitas mencatat laporan penting sebagai `[PENTING] judul`.

## (Revisi 11): menu samping bisa disembunyikan, halaman Donasi
Tidak perlu `npm install` dan tidak ada perubahan database. Cukup ganti berkas dan muat ulang browser (Ctrl+F5).

- **Menu samping di laptop** kini bisa disembunyikan dan ditampilkan dengan tombol tiga garis ("Menu") di bilah atas, sama seperti di HP. Saat disembunyikan, isi halaman (termasuk peta) melebar. Pilihan terakhir diingat di browser. Di HP dan tablet (lebar 1023px ke bawah) menu tetap berupa laci seperti sebelumnya. Logikanya ada di `public/menu.js` dan `public/responsif.css`.
- **Tombol "Donasi Sekarang!"** ada di kolom kanan Timeline, tepat di bawah tombol "Daftar sebagai relawan", dengan teks ajakan di atasnya.
- **Halaman Donasi** (`/#donasi`): profil singkat GMLS (logo, tautan Facebook, Instagram, YouTube, dan deskripsi) dalam kotak putih, lalu kotak "Berdonasi di sini" dengan tombol "Donasi lewat Saweria" ke https://saweria.co/GMLS. Semua tautan luar dibuka di tab baru. Teks dan tautan ada di `public/index.html` (cari `view-donasi`).
- **Logo GMLS**: `public/img/gmls-logo.png` dipotong dari tangkapan layar (225 px), jadi bisa tampak sedikit buram di layar tajam. Ganti dengan berkas logo asli dengan nama yang sama untuk hasil terbaik. Ikon media sosial ada di `public/icons/sosmed/`.

## (Revisi 12): menu Donasi, identitas bisa diedit, tanda wajib, konfirmasi lokasi tugas
**Cadangkan database dulu**, lalu jalankan `npm start`. Tidak perlu `npm install` ulang. Saat pertama jalan, tabel `relawan` otomatis mendapat kolom `email`, `nama_lengkap`, `jenis_kelamin`, `hp`, `tanggal_lahir` (diisi dari akun masing-masing untuk relawan yang sudah terdaftar), dan kolom `desa` menjadi opsional.

- **Menu Donasi** ada di navigasi samping (sebelum "Tentang") dan membuka halaman Donasi. Ikon hati ada di `public/icons/donasi.svg`; ganti dengan ikon Anda sendiri bila mau.
- **Identitas Dasar di formulir relawan bisa diubah**: email, nama lengkap, tanggal lahir, jenis kelamin, dan nomor HP terisi otomatis dari akun tetapi boleh diedit. Perubahan hanya berlaku untuk pendaftaran relawan itu (disimpan di tabel `relawan`) dan **tidak mengubah akun login**. Usia dihitung otomatis dari tanggal lahir. Admin melihat nilai yang diisi pendaftar di tombol Detail.
- **Tanda bintang merah (*)** menandai kolom wajib. Yang tidak wajib: Lokasi tugas yang diusulkan dan Desa/Kelurahan. Aturan yang sama dicek juga di server (`POST /api/relawan`).
- **Admin mengubah Lokasi Tugas**: muncul popup konfirmasi "Ubah lokasi tugas?" dengan lokasi lama dan baru. Batal (atau Esc) mengembalikan isian semula.

## (Revisi 13): logo Infohub, komunitas WhatsApp, alasan pemindahan lokasi tugas

- **Logo + "Infohub"** di menu samping kini menjadi tombol beranda (menuju Timeline). Berkas logo: `public/img/infohub-logo.png`. Nama di bilah atas HP/tablet dan judul tab juga menjadi "Infohub".
- **Komunitas WhatsApp:** tombol "Join Whatsapp Community" ada di popup "Pendaftaran berhasil" (di samping OK) dan di halaman Relawan & Lembaga (di bawah "Hapus data relawan saya"). Alamat grup ada di `public/akun.js` (`WA_KOMUNITAS`) dan `public/index.html` (`#btn-wa`).
- **Alasan pemindahan:** saat admin mengubah Lokasi tugas, popup konfirmasi meminta "Alasan Pemindahan"; tombol konfirmasi baru aktif setelah alasan diisi. Server juga menolak (400) bila alasan kosong, dan alasan ikut tercatat di Log Aktivitas.
- **Notifikasi untuk relawan:** relawan menerima pesan di lonceng: "Lokasi tugas anda dirubah dari X menjadi Y." + "Alasan pemindahan lokasi tugas: ...". Disimpan di tabel baru `notif_pribadi` (dibuat otomatis saat server dijalankan; data lama tidak berubah).

## (Revisi 14): video YouTube di timeline

Video YouTube tentang topik yang sama (megathrust, gempa, tsunami di Lebak Selatan / Selat Sunda) kini muncul dengan format yang sama seperti berita Google: judul, kategori, lokasi, nama kanal, dan waktu terbit. **Video tidak diunduh dan tidak disematkan.** Judul adalah tautan biasa yang membuka video di youtube.com (tab baru). Kartu video diberi lencana merah "▶ YouTube".

- **Tetap lewat persetujuan admin.** Video masuk ke halaman **Notifikasi** seperti berita Google. Hanya yang diverifikasi admin yang tampil di timeline publik. Tombol **Hapus** menyembunyikan video itu selamanya.
- **Penyaringan sama dengan berita:** judul video harus memuat kata inti (megathrust / subduksi / gempa / tsunami) **dan** nama lokasi, lalu diberi kategori otomatis (`INTI`, `KATEGORI`, `LOKASI_PASTI` di `server.js`).
- **Opsional.** Tanpa `YOUTUBE_API_KEY`, fitur ini mati dan berita Google berjalan seperti biasa. Jika YouTube bermasalah (key salah, kuota habis), berita Google tidak terganggu dan admin melihat pesannya di halaman Notifikasi.

### Membuat API key (gratis, sekali saja)
1. Buka https://console.cloud.google.com lalu buat proyek baru (atau pakai proyek yang ada).
2. Menu **APIs & Services > Library**, cari **YouTube Data API v3**, klik **Enable**.
3. Menu **APIs & Services > Credentials > Create credentials > API key**. Salin key-nya.
4. (Disarankan) Klik key tersebut > **API restrictions** > pilih **YouTube Data API v3**. Jika server punya IP tetap, tambahkan juga **IP addresses** restriction. Jangan pakai restriction "Websites/HTTP referrers" karena permintaan dikirim dari server, bukan dari browser.
5. Tambahkan ke file `.env` (jangan diunggah ke GitHub): `YOUTUBE_API_KEY=isi_key_anda`
6. Jalankan ulang server. Terminal akan menampilkan "YouTube: aktif".

### Kuota
Jatah gratis YouTube API adalah 10.000 unit/hari, dan satu pencarian memakai 100 unit. Server menyimpan hasil YouTube selama **2 jam** (`CACHE_MS` di `youtube.js`) dan memakainya bersama untuk semua pengunjung dan semua rentang waktu. Dengan 4 kueri, pemakaian sekitar 4.800 unit/hari. Tombol "Muat ulang" di timeline **tidak** melewati batas 2 jam ini (agar kuota aman). Hati-hati: setiap server dijalankan ulang, cache memori kosong dan YouTube ditanya lagi (4 kueri = 400 unit), jadi jangan terlalu sering restart.

### Menyesuaikan
Di `youtube.js`: `QUERIES` (kata pencarian), `CACHE_MS` (seberapa sering bertanya ke YouTube). Sintaks YouTube berbeda dari Google: spasi berarti semua kata, `|` berarti salah satu kata, dan tanda kurung / `OR` tidak didukung.

## (Revisi 15): lupa password

Di halaman login (publik dan admin) ada tautan **Lupa password?**. Alurnya:
1. Pengguna mengisi email di `/lupa-password`. Jika email terdaftar, server mengirim tautan `/reset-password?token=...` (berlaku **30 menit**, **sekali pakai**).
2. Pengguna membuka tautan, mengisi password baru dua kali, lalu diarahkan ke halaman login yang sesuai (publik atau admin).

**Pasang paket baru dulu:** jalankan `npm install` (ada tambahan `nodemailer` versi 10, yang **butuh Node 20 atau lebih baru**; cek dengan `node -v`). Tabel `reset_sandi` dibuat otomatis saat server dijalankan; data lama tidak berubah.

### Mencoba di komputer sendiri (tanpa SMTP)
Tidak perlu mengisi apa pun. Saat meminta reset, **tautan dicetak di terminal server** (email tidak dikirim sungguhan). Salin tautan itu ke browser.

### Mengirim email sungguhan (SMTP)
Isi di `.env` (jangan diunggah ke GitHub), contoh memakai Gmail:
```
APP_URL=https://alamat-website-anda
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=alamat.pengirim@gmail.com
SMTP_PASS=app_password_16_karakter
SMTP_FROM=Infohub GMLS <alamat.pengirim@gmail.com>
```
- Untuk Gmail, aktifkan **Verifikasi 2 Langkah** di akun Google pengirim, lalu buat **App password** (Akun Google > Keamanan > Sandi aplikasi). Pakai sandi 16 karakter itu sebagai `SMTP_PASS`, bukan password Gmail biasa. Penyedia lain (hosting, Brevo, dsb.) memakai nilai `SMTP_*` dari penyedianya.
- `APP_URL` **wajib** di server sungguhan. Alamat di email sengaja tidak diambil dari permintaan pengunjung, karena header itu bisa dipalsukan agar tautan reset mengarah ke situs lain.
- Saat `NODE_ENV=production` dan SMTP/APP_URL belum diisi, fitur ini nonaktif dan halamannya menjawab "belum diaktifkan". Status juga tampil di terminal saat server mulai.

### (Revisi 16) Keamanan (sudah ditangani)
- Token acak 256-bit; di database hanya **hash**-nya (tabel `reset_sandi`). Meminta tautan baru membatalkan tautan lama.
- Jawaban halaman "Lupa password" **sama** untuk email terdaftar maupun tidak, sehingga orang luar tidak bisa menebak siapa yang punya akun.
- Permintaan berulang untuk akun yang sama dalam 2 menit diabaikan, dan ada batas per alamat IP (5 permintaan / 15 menit).
- Setelah password diganti: **semua perangkat yang sedang login dikeluarkan**, semua tautan reset lain dibatalkan, dan pemilik akun menerima email pemberitahuan.
- **Admin juga bisa reset lewat email**, dan keduanya tercatat di **Log Aktivitas** ("Meminta tautan reset password" dan "Reset password lewat email"). Pastikan email akun admin adalah email yang benar-benar Anda kuasai, karena tautan reset dikirim ke sana. Cek `ADMIN_EMAIL` di `.env`.
- Email hanya dikirim ke alamat berbentuk sederhana (huruf, angka, `. _ % + -`, lalu `@domain`). Pola email di pendaftaran lebih longgar, jadi alamat yang ganjil tetap bisa mendaftar tetapi tidak akan menerima email reset.

### Catatan `npm audit`
- **nodemailer:** pakai versi 10.1.5 atau lebih baru. Seri 9.x terkena beberapa advisori (antara lain penguraian alamat penerima dan DoS pada pengurai alamat).
- **fast-xml-parser** (4.5.x, dipakai `server.js` untuk membaca RSS Google Berita) ditandai "moderate" karena celah di `XMLBuilder`, yang **tidak dipakai** project ini (hanya `XMLParser`). Memperbaikinya berarti loncat ke versi 5 (perubahan besar). Aman ditunda; kalau ingin audit bersih, naikkan sendiri dengan `npm install fast-xml-parser@latest`, lalu pastikan berita Google masih tampil di timeline.

## (Revisi 17): halaman baca untuk berita, video, dan laporan

Mengklik kartu di timeline (atau di halaman Notifikasi admin) kini membuka halaman baca di dalam Infohub, alamatnya `#baca/<id>`. Tombol **Kembali** (atau tombol Kembali browser) membawa pembaca kembali ke posisi gulir semula.

- **Berita:** judul, gambar utama (bila situs sumbernya menyediakan), baris keterangan (kategori, lokasi, sumber, waktu), 2-3 paragraf pertama, lalu "Ingin membaca versi lengkapnya?" dengan tombol menuju situs aslinya.
- **Video YouTube:** gambar sampul (video baru dimuat setelah diklik), ringkasan, dan tombol "Tonton di YouTube".
- **Laporan:** judul, keterangan, isi laporan lengkap, dan tautan titik lokasi bila ada. Di timeline, isi laporan dipendekkan menjadi 3 baris.
- Tautan lonceng notifikasi (laporan penting) juga membuka halaman baca.
- Publik hanya bisa membuka yang sudah disetujui admin. Admin bisa membuka yang belum diverifikasi (diberi tanda khusus).

### Cara kerja pratinjau berita (`artikel.js`)
Server mengubah tautan Google Berita menjadi alamat situs aslinya, mengunduh halamannya, lalu mengambil gambar (`og:image`) dan paragraf pertama. Hasilnya disimpan di memori 6 jam, jadi satu berita hanya diunduh sekali.
- **Tidak ada library baru.** Tidak perlu `npm install` ulang.
- **Gagal tidak merusak halaman:** bila alamat asli tidak bisa didapat atau situsnya menolak, halaman tetap menampilkan judul, sumber, dan tombol menuju situs sumber.
- **Aman:** alamat ke jaringan internal/lokal ditolak, pengalihan diperiksa ulang, ukuran unduhan dan waktu dibatasi, dan jumlah permintaan per alamat IP dibatasi.
- **Hak cipta:** hanya cuplikan pendek yang ditampilkan, dengan nama sumber dan tautan ke situs aslinya. Bila ada penerbit yang berkeberatan, cukup kosongkan fungsi `ambilArtikel` di `artikel.js`; halaman baca tetap berjalan tanpa cuplikan.
- Google dapat mengubah format tautannya kapan saja. Bila suatu hari pratinjau berita tidak muncul lagi, pembaca tetap melihat tombol menuju sumber.

## (Revisi 18): Selesai bertugas

- Tombol **Saya sudah selesai bertugas** kini otomatis mengubah status menjadi **Tidak Aktif**, mengosongkan lokasi tugas, dan mencatat tanggalnya. Kolom **Masa Bertugas** di tabel menampilkan "Bertugas A – B, Lama: N hari, Tidak aktif sejak B", sama seperti baris yang datanya dihapus.

## (Revisi 19): hapus data sensitif tanpa menghapus riwayat, tanggal bertugas, grafik status

- **"Hapus data relawan saya"** kini hanya menghapus data sensitif: identitas, kontak, alamat, kontak darurat, pengalaman, foto, dan surat. Baris di tabel tetap ada (nama, jenis, keahlian, lokasi tugas) dengan status **Tidak Aktif**. Baris dilepas dari akun (`user_id` NULL), jadi orangnya bisa mendaftar lagi. Tercatat di Log Aktivitas ("Relawan menghapus data sensitifnya").
- **Tanggal**: kolom baru `mulai_bertugas`, `tidak_aktif_sejak`, `data_dihapus_at` (dibuat otomatis saat server menyala; relawan yang sudah Aktif/Dalam perjalanan dianggap mulai pada tanggal daftarnya). Tabel punya kolom **Masa Bertugas** yang terlihat publik dan admin: "Aktif sejak ...", atau "Bertugas A – B, Lama: N hari, Tidak aktif sejak B".
- **Grafik baru "Status kehadiran"**: batang Aktif / Dalam perjalanan / Tidak aktif; sorot atau fokus batang untuk melihat jumlahnya. Baris yang datanya dihapus tidak lagi dihitung di Ready, Sedang bertugas, dan sebaran lokasi.
- Admin tidak bisa mengubah atau mengonfirmasi baris riwayat; admin masih bisa menghapus barisnya sepenuhnya.
- Perbaikan: komentar di `schema.sql` tidak boleh memuat tanda titik koma, karena berkas ini dipecah per titik koma saat server menyala (penyebab galat SQL syntax pada zip revisi 22 pertama).
- Catatan: nama relawan perorangan tetap tampil publik di baris riwayat. Data akun login (users) tidak ikut dihapus.

## (Revisi 20): urutan daftar, status otomatis, penyesuaian formulir

- Daftar Relawan & Lembaga diurutkan berdasarkan waktu mendaftar (yang mendaftar lebih dulu di atas), bukan abjad.
- Saat admin menekan **Konfirmasi tugas**, status relawan otomatis menjadi **Dalam Perjalanan** (selain Sedang bertugas). Ini tercatat di Log Aktivitas dan disebut di notifikasi relawan. Relawan dan admin tetap bisa mengubah status sesudahnya.
- Contoh isian Pengalaman dipersingkat (tanpa "bagian dapur umum").
- **Pekerjaan** sekarang wajib diisi (bintang merah; juga divalidasi di server).
- Kotak Nama kontak darurat diberi keterangan "Nama pemilik nomor kontak darurat."

## (Revisi 21): tempat lahir, pekerjaan, bidang pengalaman, template surat baru

- **Tempat lahir**: wajib diisi di halaman daftar akun (di atas Tanggal Lahir) dan di formulir relawan (di samping Tanggal lahir; terisi otomatis dari akun). Akun lama yang belum punya tempat lahir mengisinya di formulir relawan.
- **Pekerjaan** (opsional, kotak teks): di Identitas Dasar, setelah Jenis kelamin dan Nomor HP, sebelum Kontak Darurat.
- **Pengalaman** kini punya kotak **Bidang pada pengalaman tersebut** (pilihan sama dengan Keahlian ditambah "Lainnya"). Memilih "Lainnya" memunculkan kotak untuk menyebutkan bidangnya.
- **Ketersediaan waktu**: hanya satu pilihan (radio). Data relawan lama yang memilih beberapa tetap tampil utuh di Detail admin.
- **Kesejajaran**: tinggi kotak isian seragam dan kotak pada satu baris sejajar di bawah, walau label-nya dua baris (mis. "Lokasi tugas yang diusulkan" dan "Hubungan dengan kontak darurat").
- **Template surat baru** (`public/surat/template-pernyataan-relawan.pdf`): halaman 1 tanpa titik-titik. Surat otomatis kini mengisi Tempat, tanggal lahir dan Pekerjaan. Posisi isian ada di `public/surat.js` (`BARIS`, `P2`); bila template diganti lagi, sesuaikan angka di sana.
- Database: kolom `tempat_lahir` (users dan relawan), `pekerjaan`, `pengalaman_bidang` ditambahkan otomatis saat server dijalankan.

## (Revisi 22): pendaftaran Individu / Lembaga, status oleh relawan, statistik publik

- **Statistik terlihat oleh semua pengunjung** (termasuk yang belum masuk). Hanya jumlah; daftar publik kini membawa `bertugas` (Ready / Sedang bertugas), tanpa data pribadi.
- **Relawan mengubah status sendiri** (kotak "Status Anda" di halaman Relawan & Lembaga) lewat popup konfirmasi. Admin tetap bisa mengubahnya di tabel. Perubahan oleh relawan tercatat di Log Aktivitas (`ubah_status_sendiri`). Popup tidak memuat peringatan kejujuran karena dari beberapa platform relawan dan responden darurat yang diperiksa tidak ada yang menampilkannya.
- **Formulir pendaftaran**: pilih **Individu** atau **Lembaga** dulu; isi formulir baru tampil setelahnya.
  - Peran: Individu = Keahlian, Detail keahlian, Lokasi tugas (opsional), Pengalaman, Ketersediaan waktu. Lembaga = ditambah Nama Lembaga.
  - Identitas Dasar: ditambah **Kontak Darurat** (nama, nomor, hubungan). Nomor kontak darurat tidak boleh sama dengan nomor HP pendaftar.
  - **Surat** (PDF atau DOCX, maks. 2 MB): Individu = Surat Pernyataan Ketersediaan; Lembaga = Surat Rekomendasi dan Surat Tugas. Jenis berkas diperiksa dari isinya di server. Admin mengunduh surat dari baris Detail (tercatat di log).
  - Tanda `*` hanya pada isian wajib. Opsional: Lokasi tugas, Desa/Kelurahan.
  - Individu disimpan dengan jenis `Relawan`; nama yang tampil di tabel = nama lengkap.
- **Tombol "Buat surat otomatis (PDF)"** (Individu): mengisi template surat GMLS (`public/surat/template-pernyataan-relawan.pdf`) dengan data dari formulir, dibuat di browser. Untuk mengganti template, ganti berkas itu; posisi isian ada di `public/surat.js` (`BARIS`, `P2`). Tempat lahir dan pekerjaan/instansi tidak ada di formulir sehingga dibiarkan titik-titik untuk ditulis tangan.
- Pustaka `pdf-lib` 1.17.1 (lisensi MIT) disertakan di `public/vendor/pdf-lib.min.js`, tidak perlu `npm install`.
- Database: kolom baru di tabel `relawan` dan tabel `relawan_surat` dibuat otomatis saat server dijalankan (`schema.sql` dan `db.js`). Relawan lama tidak berubah; kolom barunya tampil "-".
- Batas isi permintaan pendaftaran dinaikkan menjadi 8 MB (hanya untuk `POST /api/relawan`).

## Revisi 23

- Dasbor admin, kartu **Keahlian relawan**: ditambahkan **diagram lingkaran (pie)** tepat di bawah judul, di atas batang per keahlian.
- Satu keahlian = satu warna tetap, sama di irisan dan di batang (batang berfungsi sebagai legenda). Warna sudah diuji untuk penglihatan normal dan buta warna; angka persen tampil di irisan yang cukup lebar, dan tiap irisan punya tooltip (nama, jumlah, persen) serta label aksesibilitas.
- Irisan disusun otomatis agar warna yang mirip tidak bersebelahan. Keahlian dengan 0 relawan tidak digambar sebagai irisan tetapi tetap tampil di daftar batang. Satu kategori saja = lingkaran penuh. Keahlian di luar daftar (data lama) berwarna abu-abu.
- Warna keahlian ada di `WARNA_KEAHLIAN` pada `public/dasbor.js`.
- Hanya `public/dasbor.js` dan `public/dasbor.css` yang berubah.

## (Revisi 24): statistik admin dan status Ready / Sedang bertugas

### Status penugasan
- **Ready** = relawan belum punya lokasi tugas yang dikonfirmasi admin (termasuk yang baru mendaftar, dan yang sudah mengisi lokasi tetapi belum dikonfirmasi).
- **Sedang bertugas** = admin menekan **Konfirmasi tugas** di kolom Penugasan pada tabel. Relawan menerima notifikasi di lonceng: "Lokasi tugas anda di X telah dikonfirmasi oleh admin. Status anda sekarang: Sedang bertugas."
- Relawan yang sedang bertugas melihat kartu **Penugasan Anda** di halaman Relawan & Lembaga dengan tombol **Saya sudah selesai bertugas**. Setelah dikonfirmasi, ia kembali Ready dan lokasi tugasnya dikosongkan. Kejadian ini tercatat di Log Aktivitas.
- Aturan lokasi: memindahkan lokasi relawan yang sudah bertugas tidak membatalkan konfirmasi (admin sudah memberi alasan dan relawan mendapat notifikasi). Mengosongkan lokasi membatalkan konfirmasi. Mengubah **Status** (Aktif / Tidak Aktif / Dalam Perjalanan) tidak mempengaruhi Ready / Sedang bertugas; keduanya terpisah.
- **Database:** kolom baru `relawan.tugas_dikonfirmasi` ditambahkan otomatis saat server dijalankan. Relawan yang sudah ada tercatat **Ready** sampai admin mengonfirmasi lokasinya.

### (Revisi 25) Statistik (hanya admin)
Di atas tabel pada halaman Relawan & Lembaga, dihitung dari data tabel:
1. **Kesiapan penugasan:** jumlah Ready dan Sedang bertugas, batang proporsi, dan catatan berapa Ready yang menunggu konfirmasi.
2. **Sebaran lokasi tugas:** batang per lokasi, dibagi Sedang bertugas dan Menunggu konfirmasi. Delapan lokasi teratas, sisanya digabung menjadi "Lainnya". Ejaan huruf besar/kecil disamakan ("cihara" dan "Cihara" dihitung satu).
3. **Keahlian:** jumlah per keahlian, termasuk yang masih 0.
Arahkan mouse (atau fokus dengan Tab) ke sebuah batang untuk melihat rincian. Warna sudah diperiksa dengan validator palet (aman untuk buta warna umum, ada label di setiap batang). Kode: `public/dasbor.js` dan `public/dasbor.css`.

## (revisi 26) Penyempurnaan UI/UX
Tanpa `npm install` ulang. Palet warna dan tata letak halaman TIDAK diubah. Semua perbaikan ada di dua berkas baru yang dimuat paling akhir:
- `public/ux.css`: status hover/fokus/nonaktif yang jelas, transisi halus, kartu timeline, tabel (header menempel, baris disorot), formulir (fokus, penanda galat setelah diisi), kerangka pemuatan, keadaan kosong, dialog, dan dukungan `prefers-reduced-motion`.
- `public/ux.js`: pesan sementara (toast) pengganti `alert()`, kerangka pemuatan di timeline, judul tab per halaman, tautan "Lewati ke konten", tombol kembali ke atas, spanduk offline, penghitung huruf di kolom teks panjang, tombol tampilkan/sembunyikan password, dan perapian format nomor HP.
- Halaman masuk/daftar/lupa/reset memuat kedua berkas ini juga; `akun-halaman.css` hanya ketambahan nama variabel warna yang sama dengan palet yang sudah ada.
- **Membatalkan semuanya**: hapus baris `ux.css` dan `ux.js` dari `index.html` dan halaman akun.

## (Revisi 27): lokasi tugas, logo baru, halaman masuk/daftar
- **Lokasi tugas kosong = penugasan, bukan pemindahan.** Bila relawan belum punya lokasi tugas dan admin mengisinya, dialog berjudul "Tetapkan lokasi tugas?" (tanpa kolom alasan), relawan menerima notifikasi "Lokasi tugas ditetapkan", dan log mencatat `tetapkan_lokasi`. Mengubah lokasi yang sudah ada (atau mengosongkannya) tetap wajib disertai alasan, seperti sebelumnya. Aturannya dijaga juga di server (`PATCH /api/relawan/:id` di `api.js`), bukan hanya di tampilan.
- Kolom lokasi kosong tampil "Belum ditentukan" untuk pengunjung; untuk admin kolomnya bergaris putus dengan petunjuk "Belum ada. Ketik untuk menugaskan". Baris yang baru diubah disorot sebentar.
- Logo baru: `public/img/infohub-logo.png` (+ `infohub-favicon.png`). Logo sudah memuat tulisan INFOHUB, jadi teks "Infohub" di samping logo sidebar dihapus.
- Halaman masuk, masuk admin, daftar, lupa dan reset password ditata ulang (kartu berlogo, ikon di kolom, tombol "Kembali" bentuk pil, fokus HIJAU bukan emas). Nama kolom, id, dan alur kirim formulir tidak berubah.
- Berkas keamanan (`keamanan.js`, `auth.js`, `server.js`, `.env`, `package.json`) tidak disentuh. Semua berkas JS/CSS baru mematuhi CSP yang ada (tanpa skrip inline, tanpa sumber luar baru).

## (Revisi 28): halaman Tentang

Menu **Tentang** di menu samping (sebelumnya "Segera hadir") kini membuka halaman `/#tentang`: satu kartu berisi tiga bagian bertumpuk yang dipisah ruang kosong.
1. **Tentang Infohub**: penjelasan singkat website dan catatan bahwa informasi tampil setelah diperiksa admin GMLS.
2. **Tentang GMLS**: logo GMLS dan deskripsi singkat (di HP, logo di atas teks).
3. **Tentang Developer**: tiga developer berurutan kiri, tengah, dan kanan; masing-masing foto dengan kotak teks singkat tepat di bawahnya (di layar lebih sempit dari 700px, ketiganya menumpuk ke bawah).

**Mengganti isi:** semua teks ada di `public/index.html`, di bagian `<main id="view-tentang">` (ada komentar petunjuk di atasnya). Foto developer saat ini memakai logo GMLS dan namanya masih "Developer 1", "Developer 2", "Developer 3": untuk tiap developer, ganti `src="/img/gmls-logo.png"` dengan berkas foto baru yang disimpan di `public/img/`, lalu ubah nama dan keterangan di kotak teksnya (`<figcaption class="tt-kotak">`). Menambah atau mengurangi developer: salin atau hapus satu blok `<figure class="tt-foto">` (maksimal 3 kolom per baris). Foto dipotong bulat; foto potret persegi paling cocok. Gayanya ada di akhir `public/style.css` (kelas berawalan `tt-`).

**Berkas yang berubah:** `public/index.html` (menu dan halaman), `public/akun.js` (daftar halaman), `public/ux.js` (judul tab), `public/style.css` (gaya).

**Perbaikan terkait:** judul tab sebelumnya salah (tetap judul bawaan) jika halaman selain Timeline dibuka langsung lewat tautan, misalnya `/#donasi` atau `/#relawan`, karena `baca.js` mengembalikan judul bawaan setiap kali `akun.js` memasang halaman. `ux.js` kini memasang ulang judul halaman yang sedang terbuka setiap kali judul tab berubah. Berlaku untuk semua halaman, tanpa mengubah perilaku fokus yang sudah ada.

**Perbaikan: dua ikon "lihat password" di Microsoft Edge.** Edge menambahkan tombol mata bawaannya sendiri di kolom password begitu ada teks, sehingga di halaman masuk, daftar, dan reset muncul dua ikon (satu milik Edge, satu milik situs di `ux.js`). Aturan `.sandi input::-ms-reveal { display: none; }` di `public/ux.css` menyembunyikan yang bawaan Edge. Aturan ini hanya berlaku pada kolom yang memang punya tombol situs: jika skrip gagal jalan, tombol bawaan browser tetap tersedia. Peramban lain mengabaikan aturan ini. Jika ikon ganda masih muncul di peramban lain, kemungkinan itu ikon ekstensi pengelola password (bukan dari situs ini) dan tidak bisa disembunyikan lewat CSS.

## (Revisi 29): perkuatan keamanan

Perubahan di sisi kode (tanpa paket baru, tidak perlu `npm install`):

| Perubahan | Berkas | Keterangan |
|---|---|---|
| **Log bebas data sensitif** | `catatan.js`, `api.js`, `server.js`, `db.js` | Objek galat `mysql2` membawa query lengkap beserta nilainya (email, hash sandi, data relawan). Dulu `console.error(err)` mencetak semuanya ke terminal/log hosting. Kini semua pencatatan memakai `catatGalat()`: hanya kode galat, pesan (nilai disamarkan), dan lokasi di kode. Email dan token heksadesimal panjang juga disamarkan. Galat tak tertangkap (`uncaughtException`/`unhandledRejection`) ditangani sama, lalu proses berhenti seperti bawaan Node. |
| **Pengalihan http -> https** | `keamanan.js` | Aktif di `NODE_ENV=production`. Memakai `APP_URL` sebagai tujuan, bukan header Host dari pengunjung. Metode POST memakai 308. Jalur `/.well-known/acme-challenge/` dikecualikan. Matikan dengan `PAKSA_HTTPS=0` hanya jika terjadi pengalihan tanpa akhir. |
| **Tolak CSRF lintas situs** | `keamanan.js` | POST/PATCH/DELETE ke `/api` ditolak (403) bila `Sec-Fetch-Site` bukan `same-origin`/`none`, atau (browser lama) `Origin` tidak cocok dengan situs. Tambahan di atas cookie `SameSite=Lax`. |
| **Pembatas umum `/api`** | `server.js`, `auth.js` | 600 permintaan / 5 menit per IP untuk semua rute `/api`, di samping pembatas khusus login/daftar/dll. Respons 429 memuat `Retry-After`. Pembatas kini membersihkan IP lama agar memori tidak terus bertambah. |
| **noindex halaman akun** | `public/*.html`, `seo.js` | `masuk`, `masuk-admin`, `daftar`, `lupa-password`, `reset-password`: tag `<meta robots>` dan header `X-Robots-Tag`. `/api/*` juga `noindex`. |
| **robots.txt dan sitemap.xml** | `seo.js` | Dibuat otomatis dari `APP_URL`. `robots.txt` hanya menutup `/api/`. Halaman akun **sengaja tidak** ditutup lewat `Disallow`, karena halaman yang diblokir tidak bisa dibaca crawler sehingga `noindex`-nya tidak terlihat. Sitemap hanya memuat beranda, karena tampilan lain memakai `#` yang diabaikan mesin pencari. |
| **Deteksi salah setelan** | `keamanan.js`, `server.js`, `email.js` | Peringatan di log bila: ada header `X-Forwarded-For` tetapi `TRUST_PROXY` kosong (semua pengunjung terbaca satu IP); `APP_URL` berawalan https tetapi `NODE_ENV` bukan production. Mode konsol email (yang mencetak tautan reset) kini hanya jalan untuk `localhost`; selain itu dinonaktifkan agar token tidak masuk log hosting. |

### Yang harus diisi di pengaturan server (tidak bisa diatur dari kode)
```
NODE_ENV=production
TRUST_PROXY=1
APP_URL=https://alamat-situs-anda
```
Di Hostinger isi lewat **Environment variables** di panel, bukan file `.env`. Setelah itu lihat log awal server: harus muncul "HTTPS: semua permintaan http dialihkan ke https", dan **tidak** ada peringatan `TRUST_PROXY`/`NODE_ENV`.

### (Revisi 30) Akun database dengan hak terbatas
Jangan memakai `root` di server sungguhan. Aplikasi membuat dan mengubah tabel sendiri saat mulai, jadi hak yang dibutuhkan:
```sql
CREATE USER 'siaga_app'@'localhost' IDENTIFIED BY 'ganti-dengan-password-panjang';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON nama_database.* TO 'siaga_app'@'localhost';
FLUSH PRIVILEGES;
```
Lalu isi `DB_USER`/`DB_PASSWORD` dengan akun itu. Di Hostinger, user yang dibuat lewat hPanel sudah terbatas pada satu database; yang penting bukan `root`.

## (Revisi 31) Verifikasi pendaftaran relawan oleh admin
Pendaftar baru tidak langsung masuk ke tabel **Daftar Relawan & Lembaga**. Alurnya:
1. Pendaftar mengisi formulir. Barisnya berstatus `menunggu` (kolom `verifikasi` di tabel `relawan`) dan belum tampil di tabel publik maupun statistik.
2. Admin melihatnya di tabel **Pendaftar Relawan Baru** (di atas Daftar Relawan & Lembaga, hanya terlihat admin) lalu menekan **Terima** atau **Tolak** (alasan wajib).
3. **Terima**: pindah ke Daftar Relawan & Lembaga, pendaftar mendapat notifikasi. Penugasan lokasi dan Konfirmasi tugas berjalan seperti biasa setelah itu.
4. **Tolak**: baris TIDAK dihapus. Tetap di tabel Pendaftar Relawan Baru dengan status Ditolak dan alasannya, sebagai catatan siapa yang ditolak. Pendaftar mendapat notifikasi berisi alasan.
5. Pendaftar yang ditolak melihat alasannya di halaman Relawan & Lembaga dan menekan **Perbaiki pendaftaran**: formulir yang sama terisi data lamanya (foto dan surat lama tidak perlu diunggah ulang). Setelah dikirim ulang, statusnya kembali `menunggu`. Admin masih bisa melihat alasan penolakan sebelumnya.

Database: kolom baru `verifikasi`, `verifikasi_at`, `alasan_tolak`, `diperbarui_at` di tabel `relawan` ditambahkan otomatis saat `npm start` (tidak perlu `npm install` ulang). Relawan yang sudah ada otomatis berstatus `diterima`, jadi tidak ada yang hilang dari daftar.
Rute baru: `POST /api/relawan/:id/terima`, `POST /api/relawan/:id/tolak` (admin), `GET /api/relawan/saya/data` dan `PUT /api/relawan/saya` (pendaftar yang ditolak). Pendaftar yang belum diterima tidak bisa mengubah status, tidak bisa ditugaskan, dan tidak tampil di publik. Bila pendaftar menghapus datanya sebelum diterima, barisnya dihapus total.

## (Revisi 32) Perbaikan: kirim ulang pendaftaran yang ditolak (PUT /api/relawan/saya)
- **Penyebab galat "Terjadi kesalahan di server" / `PayloadTooLargeError`:** batas ukuran kiriman 8 MB (untuk foto dan surat) hanya berlaku untuk `POST /relawan`. `PUT /relawan/saya` (formulir yang sama, setelah ditolak) ikut batas kecil 30 KB, jadi begitu foto atau surat diunggah ulang, kirimannya ditolak sebelum menyentuh database. Sekarang kedua rute memakai batas 8 MB (`bawaBerkas` di `api.js`). Batas per berkas tetap: foto 400 KB, surat 2 MB.
- **Foto/surat tidak hilang dari database.** Yang tersimpan tetap dipakai bila tidak diunggah ulang. Yang kosong hanya kolom file di browser (browser tidak mengizinkan kolom file terisi otomatis). Sekarang formulir perbaikan menampilkan foto yang tersimpan dan tautan ke surat yang tersimpan.
- Pesan galat untuk kiriman terlalu besar kini jelas (HTTP 413), dan browser memeriksa total ukuran lebih dulu sebelum mengirim.

## (Revisi 33) Pendaftar ditolak: tombol Hapus, dan Unduh CSV
- **Pendaftar Relawan Baru:** baris yang berstatus **Ditolak** kini menampilkan tombol **Hapus** (bukan Terima). Hapus meminta konfirmasi, lalu menghapus baris beserta foto dan suratnya lewat rute admin yang sudah ada (`DELETE /api/relawan/:id`). Akun login pendaftar tetap ada, jadi ia boleh mendaftar lagi. Yang berstatus Menunggu tetap Detail, Terima, dan Tolak.
- **Unduh CSV (hanya admin):** tombol di pojok kanan atas kartu *Daftar Relawan & Lembaga* (yang sudah diterima) dan kartu *Pendaftar Relawan Baru* (menunggu + ditolak). Rutenya `GET /api/relawan/ekspor?kelompok=diterima|pendaftar` di `api.js`.
  - Hanya data teks: foto profil dan berkas surat tidak ikut. Relawan yang sudah menghapus data pribadinya hanya muncul dengan kolom non-pribadi.
  - File UTF-8 dengan BOM. Pemisah kolom dipilih otomatis dari bahasa browser: titik koma untuk Excel Indonesia, koma untuk lainnya.
  - Nomor HP ditulis `0812-3456-789` agar Excel tetap menganggapnya teks. Sel yang berawalan `=`, `+`, `-`, `@` diberi awalan `'` supaya tidak dibaca sebagai rumus (CSV injection dari isian pendaftar).
  - Tiap unduhan dicatat di Log Aktivitas (`ekspor_relawan`) dan dibatasi 10 kali per 10 menit per IP.

## (Revisi 34) Cluster Kebencanaan (dulu "Keahlian")
"Keahlian" diganti **Cluster Kebencanaan** dengan enam pilihan, urutannya: Pencarian dan Pertolongan, Pengungsian dan Perlindungan, Logistik, Kesehatan, Pendidikan, Pemulihan.
- Berubah di semua tampilan: dropdown formulir pendaftaran, dropdown "Cluster Kebencanaan pada pengalaman tersebut" (enam cluster + Lainnya), label "Detail cluster kebencanaan", kolom tabel (publik dan admin), kartu statistik, pesan galat, dan judul kolom unduhan CSV.
- Daftar pilihannya ada di tiga tempat yang harus sama: `KEAHLIAN` di `api.js`, dua `<select>` di `public/index.html`, dan `KEAHLIAN` + `WARNA_KEAHLIAN` di `public/dasbor.js`.
- Nama kolom database (`keahlian`) dan kunci JSON sengaja TIDAK diganti supaya tidak ada yang rusak. Yang berubah hanya yang dilihat pengguna.
- Data lama: saat `npm start`, isian yang padanannya jelas disesuaikan otomatis (Pencarian & Penyelamatan -> Pencarian dan Pertolongan, Kesehatan & Medis -> Kesehatan, Logistik & Dapur -> Logistik). Psikolog, Konstruksi dan Infrastruktur, serta Komunikasi & Teknologi tidak punya padanan jelas, jadi tidak diubah dan tampil abu-abu di statistik sampai admin memutuskan.

## (Revisi 35) Fitur Posko dihapus
Fitur Posko (titik posko di peta, tombol "Tambah posko", dan rute `/api/posko`) sudah dihapus dari website. Peta hanya menampilkan gempa, peringatan tsunami, Laporan Masyarakat, dan Laporan GMLS.
- Tabel `posko` dibuang dari database otomatis saat `npm start` (data posko yang ada ikut hilang; cadangkan dulu dengan `mysqldump <nama_database> posko > posko-cadangan.sql` bila perlu).
- Catatan lama di Log Aktivitas tentang posko tidak dihapus (itu catatan audit).
- Kata "posko" di pencarian berita (`server.js`, kelompok "Kebutuhan Relawan", dan `public/find.js`, pilihan "Relawan & posko") hanya kata kunci untuk mencari berita, bukan fitur Posko.

## (Revisi 36) Revisi: link WhatsApp baru, tombol setelah diterima, kategori Tanah Longsor dan Banjir
- **Link grup WhatsApp baru** (`https://chat.whatsapp.com/JGRjsY5MUk68j9pGSpC4VR`). Alamat grup cukup diganti di satu tempat: konstanta `WA_KOMUNITAS` di `public/akun.js` (tombol di halaman Relawan & Lembaga mengambil alamatnya dari konstanta itu). Alamat cadangan di `public/index.html` (`#btn-wa`) sudah ikut diperbarui.
- **Tombol hanya muncul setelah pendaftaran DITERIMA admin.** Popup "Pendaftaran terkirim" tidak lagi memuat tombol (hanya menyebutnya). Kartu **Komunitas WhatsApp Relawan** di halaman Relawan & Lembaga tersembunyi selama status Menunggu atau Ditolak, lalu tampil di bagian paling atas setelah diterima (dulu ada di bawah tombol "Hapus data relawan saya").
- **Notifikasi saat diterima** kini menyebut komunitas WhatsApp dan memuat tombol **Join Whatsapp Community** di panel lonceng (`jenis` notifikasi baru: `relawan_diterima`, kolom `jenis` VARCHAR(20) cukup, tanpa migrasi). Notifikasi diterima yang sudah terkirim sebelumnya (dalam 7 hari) juga ikut mendapat tombol.
- **Kategori baru `Tanah Longsor` dan `Banjir`:** muncul di filter kategori halaman Peta, pilihan kategori formulir Laporan Lapangan, validasi di server (`KATEGORI` di `api.js`), pewarnaan (`WARNA` di `public/app.js`), topik "Cari langsung", dan penandaan kategori berita (`server.js`). Catatan: berita tetap harus lolos filter inti `INTI` (judul memuat megathrust/gempa/tsunami), jadi berita banjir atau longsor murni tidak ikut masuk. Itu aturan lama Anda dan tidak diubah.
- Berkas di akar proyek `akun.js`, `index.html`, `find.js`, `peta.js` (versi lama): `server.js` tidak memakainya. Yang dipakai adalah folder `public/`.

## (Revisi 37) Update PDF: mengganti template surat pernyataan relawan (admin)
Di halaman **Relawan & Lembaga** (login admin) ada baris **Surat Pernyataan Relawan** dengan tombol **Update PDF**:
1. Unggah file PDF template baru (maks. 2 MB, tanpa kata sandi).
2. Pilih jenis data (nama, tempat/tanggal lahir, alamat, telepon, email, pekerjaan, kota, tanggal, nama), lalu klik di halaman pada tempat data itu dicetak. Penanda bisa digeser (atau tombol panah), diatur ukuran huruf/lebar/rata, dan diberi kotak putih untuk menutup titik-titik.
3. **Pratinjau PDF terisi** (data contoh), lalu **Simpan**. Relawan berikutnya mengunduh surat dari template baru yang sudah terisi datanya. **Kembalikan ke bawaan** memulihkan template awal.
- Template dan letak penanda disimpan di tabel `pengaturan` (dibuat otomatis oleh `schema.sql`). API: `GET /api/surat-template`, `GET /api/surat-template/berkas` (publik), `PUT`/`DELETE /api/surat-template` (admin, tercatat di Log Aktivitas).
- Pratinjau halaman memakai pdf.js (`public/vendor/pdfjs/`, lisensi Apache-2.0); pengisian PDF memakai pdf-lib di browser pendaftar.
=======
# Infohub-versi-Final
>>>>>>> 59059221e219862d669f07aa3b0be9523e8edc75
