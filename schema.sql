-- Skema database Siaga Lebak Selatan (MySQL / MariaDB).
-- Dijalankan otomatis saat server mulai (aman diulang), atau bisa diimpor lewat phpMyAdmin.
-- Waktu (ts, created_at, exp) disimpan sebagai milidetik sejak 1970, sama seperti versi file JSON.

CREATE TABLE IF NOT EXISTS users (
  id            VARCHAR(40)  NOT NULL,
  email         VARCHAR(120) NOT NULL,
  hash          VARCHAR(200) NOT NULL,
  role          ENUM('admin','publik') NOT NULL DEFAULT 'publik',
  nama          VARCHAR(80)  NOT NULL,   -- nama untuk sapaan "Halo, ..."
  nama_lengkap  VARCHAR(80)  NULL,
  jenis_kelamin VARCHAR(30)  NULL,
  hp            VARCHAR(20)  NULL,
  tempat_lahir  VARCHAR(60)  NULL,
  tanggal_lahir DATE         NULL,
  persetujuan   TINYINT(1)   NOT NULL DEFAULT 0,
  notif_dilihat BIGINT       NOT NULL DEFAULT 0,   -- kapan pengguna terakhir membuka notifikasi laporan penting
  created_at    BIGINT       NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Data relawan/lembaga dipisah dari akun. Satu akun paling banyak satu profil relawan (user_id UNIQUE).
-- Jika akun dihapus, profil relawannya ikut terhapus (ON DELETE CASCADE).
CREATE TABLE IF NOT EXISTS relawan (
  id         VARCHAR(40)  NOT NULL,
  user_id    VARCHAR(40)  NULL,       -- NULL = data sensitif sudah dihapus relawan, baris tetap sebagai riwayat (revisi 22)
  nama       VARCHAR(80)  NOT NULL,   -- nama relawan atau lembaga yang tampil di tabel
  -- Data kontak untuk pendaftaran relawan ini. Diisi otomatis dari akun, tetapi boleh diubah pendaftar (tidak mengubah akun login).
  email         VARCHAR(120) NULL,
  nama_lengkap  VARCHAR(80)  NULL,
  jenis_kelamin VARCHAR(30)  NULL,
  hp            VARCHAR(20)  NULL,
  tanggal_lahir DATE         NULL,
  jenis      ENUM('Relawan','Lembaga') NOT NULL,
  keahlian   VARCHAR(60)  NOT NULL,
  lokasi     VARCHAR(60)  NULL,
  tugas_dikonfirmasi BIGINT   NULL,       -- waktu admin mengonfirmasi lokasi tugas. NULL = belum dikonfirmasi (dihitung Ready), terisi = Sedang bertugas
  status     ENUM('aktif','tidak aktif','dalam perjalanan') NOT NULL DEFAULT 'tidak aktif',
  provinsi   VARCHAR(60)  NOT NULL,
  kabupaten  VARCHAR(60)  NOT NULL,
  kecamatan  VARCHAR(60)  NOT NULL,
  desa       VARCHAR(60)  NULL,       -- opsional
  alamat     VARCHAR(200) NOT NULL,
  -- Revisi 19: data tambahan pendaftaran (NULL pada relawan yang mendaftar sebelum revisi ini)
  keahlian_detail VARCHAR(200) NULL,  -- penjelasan keahlian (teks bebas)
  tempat_lahir    VARCHAR(60)  NULL,  -- Revisi 20
  pekerjaan       VARCHAR(80)  NULL,  -- Revisi 20, opsional
  pengalaman_bidang VARCHAR(80) NULL, -- Revisi 20: bidang/keahlian pada pengalaman terakhir
  pengalaman      VARCHAR(500) NULL,  -- boleh hanya pengalaman terakhir
  ketersediaan    VARCHAR(200) NULL,  -- satu pilihan (sebelum revisi 20 boleh beberapa, dipisah koma)
  kontak_darurat_nama      VARCHAR(80) NULL,
  kontak_darurat_hp        VARCHAR(20) NULL,
  kontak_darurat_hubungan  VARCHAR(30) NULL,
  persetujuan TINYINT(1)  NOT NULL DEFAULT 0,
  created_at BIGINT       NOT NULL,
  -- Revisi 22: riwayat tanggal (ms)
  mulai_bertugas    BIGINT NULL,      -- pertama kali berstatus Aktif / Dalam perjalanan
  tidak_aktif_sejak BIGINT NULL,      -- sejak kapan Tidak aktif (NULL bila aktif atau belum pernah aktif)
  data_dihapus_at   BIGINT NULL,      -- waktu relawan menghapus data sensitifnya
  -- Verifikasi pendaftaran oleh admin: menunggu -> diterima (tampil di Daftar Relawan dan Lembaga) atau ditolak (tetap tersimpan, pendaftar boleh memperbaiki lalu mengirim ulang)
  -- Baris yang sudah ada sebelum fitur ini otomatis berstatus diterima (DEFAULT). Pendaftaran baru dimasukkan oleh api.js dengan status menunggu.
  verifikasi        ENUM('menunggu','diterima','ditolak') NOT NULL DEFAULT 'diterima',
  verifikasi_at     BIGINT NULL,      -- waktu admin menerima atau menolak
  alasan_tolak      VARCHAR(300) NULL, -- alasan penolakan terakhir (dikirim ke pendaftar sebagai notifikasi)
  diperbarui_at     BIGINT NULL,      -- waktu pendaftar mengirim ulang pendaftarannya setelah ditolak
  PRIMARY KEY (id),
  UNIQUE KEY uq_relawan_user (user_id),
  CONSTRAINT fk_relawan_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Foto profil relawan (JPEG 480px, maks. 400 KB). Tabel terpisah agar foto tidak ikut terbaca saat daftar relawan dimuat.
-- Surat pendaftaran (PDF atau DOCX, maks. 2 MB per berkas). Individu: pernyataan. Lembaga: rekomendasi dan tugas.
-- Tabel terpisah agar isi berkas tidak ikut terbaca saat daftar relawan dimuat.
CREATE TABLE IF NOT EXISTS relawan_surat (
  relawan_id VARCHAR(40)  NOT NULL,
  jenis      ENUM('pernyataan','rekomendasi','tugas') NOT NULL,
  nama_file  VARCHAR(120) NOT NULL,
  tipe       ENUM('pdf','docx') NOT NULL,
  ukuran     INT          NOT NULL,
  isi        MEDIUMBLOB   NOT NULL,
  created_at BIGINT       NOT NULL,
  PRIMARY KEY (relawan_id, jenis),
  CONSTRAINT fk_surat_relawan FOREIGN KEY (relawan_id) REFERENCES relawan (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS relawan_foto (
  relawan_id VARCHAR(40) NOT NULL,
  foto       MEDIUMBLOB  NOT NULL,
  PRIMARY KEY (relawan_id),
  CONSTRAINT fk_foto_relawan FOREIGN KEY (relawan_id) REFERENCES relawan (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Catatan aktivitas admin (siapa melakukan apa dan kapan). admin_email disalin agar catatan tetap terbaca walau akun admin dihapus.
CREATE TABLE IF NOT EXISTS log_admin (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ts          BIGINT          NOT NULL,
  admin_id    VARCHAR(40)     NULL,
  admin_email VARCHAR(120)    NOT NULL,
  aksi        VARCHAR(40)     NOT NULL,
  target      VARCHAR(80)     NULL,
  rincian     VARCHAR(255)    NULL,
  ip          VARCHAR(45)     NULL,
  PRIMARY KEY (id),
  KEY ix_log_ts (ts),
  CONSTRAINT fk_log_admin FOREIGN KEY (admin_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS laporan (
  id       VARCHAR(40)  NOT NULL,
  kategori VARCHAR(40)  NOT NULL,
  lokasi   VARCHAR(80)  NOT NULL,
  judul    VARCHAR(100) NOT NULL,
  isi      TEXT         NOT NULL,
  ts       BIGINT       NOT NULL,
  sumber   VARCHAR(40)  NOT NULL,
  status   VARCHAR(20)  NOT NULL DEFAULT 'menunggu',
  penting  TINYINT(1)   NOT NULL DEFAULT 0,   -- 1 = ditandai penting/mendesak oleh admin (memunculkan notifikasi bagi pengguna)
  user_id  VARCHAR(40)  NULL,
  lat      DOUBLE       NULL,
  lng      DOUBLE       NULL,
  PRIMARY KEY (id),
  KEY ix_laporan_status_ts (status, ts),
  KEY ix_laporan_user (user_id),
  KEY ix_laporan_penting (penting, status, ts),
  CONSTRAINT fk_laporan_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Keputusan admin untuk berita Google: 'disetujui' atau 'dihapus'
CREATE TABLE IF NOT EXISTS moderasi (
  id     VARCHAR(80) NOT NULL,
  status VARCHAR(20) NOT NULL,
  ts     BIGINT      NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sesi login. Yang disimpan adalah hash (SHA-256) token, bukan token aslinya.
-- Dengan tabel ini, pengguna tidak otomatis keluar saat server dimulai ulang.
CREATE TABLE IF NOT EXISTS sesi (
  token_hash CHAR(64)    NOT NULL,
  user_id    VARCHAR(40) NOT NULL,
  exp        BIGINT      NOT NULL,
  PRIMARY KEY (token_hash),
  KEY ix_sesi_exp (exp),
  CONSTRAINT fk_sesi_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Notifikasi pribadi untuk satu pengguna (mis. admin mengubah lokasi tugas relawan). Tampil di lonceng pengguna itu.
CREATE TABLE IF NOT EXISTS notif_pribadi (
  id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(40)     NOT NULL,
  jenis   VARCHAR(20)     NOT NULL,
  judul   VARCHAR(100)    NOT NULL,
  isi     VARCHAR(600)    NOT NULL,
  ts      BIGINT          NOT NULL,
  PRIMARY KEY (id),
  KEY ix_notif_pribadi_user (user_id, ts),
  CONSTRAINT fk_notif_pribadi_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Token "Lupa password". Yang disimpan adalah hash (SHA-256) token, bukan token aslinya (token asli hanya ada di email).
-- Sekali pakai dan berlaku singkat (lihat lupa-sandi.js). Jika akun dihapus, tokennya ikut terhapus.
CREATE TABLE IF NOT EXISTS reset_sandi (
  token_hash CHAR(64)    NOT NULL,
  user_id    VARCHAR(40) NOT NULL,
  exp        BIGINT      NOT NULL,
  created_at BIGINT      NOT NULL,
  PRIMARY KEY (token_hash),
  KEY ix_reset_user (user_id, created_at),
  KEY ix_reset_exp (exp),
  CONSTRAINT fk_reset_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pengaturan umum (kunci -> JSON). Dipakai antara lain untuk isi Surat Pernyataan Relawan yang dapat diubah admin.
CREATE TABLE IF NOT EXISTS pengaturan (
  kunci       VARCHAR(60)  NOT NULL,
  nilai       MEDIUMTEXT   NOT NULL,
  diubah_at   BIGINT       NOT NULL,
  diubah_oleh VARCHAR(120) NULL,
  PRIMARY KEY (kunci)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
