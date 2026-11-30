// Koneksi ke MySQL / MariaDB (paket mysql2). Pengaturan dibaca dari file .env (lihat .env.example).
const { ringkasGalat } = require("./catatan");
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const mysql = require("mysql2/promise");

const cfg = {
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD ?? "",
  database: process.env.DB_NAME || "siaga_lebak_selatan",
};

// Koneksi terenkripsi (SSL/TLS) untuk database di cloud seperti Aiven. Diaktifkan dengan DB_SSL=true.
// Sertifikat CA dari penyedia (Aiven: "CA certificate" di halaman layanan) diisi lewat DB_SSL_CA (isi teks PEM; boleh ditulis satu baris dengan \n)
// atau DB_SSL_CA_FILE (alamat berkas, mis. /etc/secrets/ca.pem pada Render Secret Files). Tanpa DB_SSL, tidak ada perubahan (XAMPP/lokal tetap seperti biasa).
function opsiSsl() {
  if (!/^(true|1)$/i.test(process.env.DB_SSL || "")) return undefined;
  let ca = (process.env.DB_SSL_CA || "").replace(/\\n/g, "\n").trim();
  if (!ca && process.env.DB_SSL_CA_FILE) ca = fs.readFileSync(process.env.DB_SSL_CA_FILE, "utf8");
  if (!ca) console.warn("DB_SSL=true tetapi DB_SSL_CA / DB_SSL_CA_FILE kosong: server database harus memakai sertifikat yang dikenal umum. Untuk Aiven, isi sertifikat CA-nya.");
  return { ...(ca && { ca }), rejectUnauthorized: true }; // sertifikat server tetap diperiksa
}
const ssl = opsiSsl();

const pool = mysql.createPool({
  ...cfg,
  ...(ssl && { ssl }),
  connectTimeout: 30000, // database cloud gratis bisa lambat bangun setelah lama tidak dipakai
  waitForConnections: true,
  connectionLimit: 10,
  charset: "utf8mb4",
  dateStrings: true, // kolom DATE kembali sebagai teks "2000-01-31", bukan objek Date
});

// Jalankan satu query. Nilai selalu lewat tanda "?" (bukan digabung ke teks SQL) supaya aman dari SQL injection.
const q = async (sql, params) => (await pool.query(sql, params))[0];

// Query dengan prepared statement. Dipakai untuk data biner (foto) agar dikirim apa adanya, bukan sebagai teks hex yang dua kali lebih besar.
const qx = async (sql, params) => (await pool.execute(sql, params))[0];

// Jalankan beberapa query sebagai satu kesatuan: semua berhasil, atau semua dibatalkan.
async function tx(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); const hasil = await fn(c); await c.commit(); return hasil; }
  catch (e) { try { await c.rollback(); } catch {} throw e; }
  finally { c.release(); }
}

// Kolom akun (selalu: FROM users u). Sengaja ringkas: data pribadi (HP, tanggal lahir) TIDAK ikut dimuat di setiap permintaan.
//   UA = akun yang sedang login, UL = untuk proses login (butuh hash kata sandi), UP = data pribadi (hanya saat dibutuhkan)
const UA = `u.id, u.email, u.role, u.nama, EXISTS(SELECT 1 FROM relawan r WHERE r.user_id = u.id) AS relawan`;
const UL = `${UA}, u.hash`;
const UP = `u.nama_lengkap AS namaLengkap, u.jenis_kelamin AS jenisKelamin, u.hp, u.tempat_lahir AS tempatLahir, u.tanggal_lahir AS tanggalLahir`;

// Buat database (jika belum ada dan akun MySQL berhak) lalu buat tabel dari schema.sql
async function init() {
  if (!/^\w+$/.test(cfg.database)) throw new Error("DB_NAME hanya boleh berisi huruf, angka, dan garis bawah.");
  try {
    const c = await mysql.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, ...(ssl && { ssl }), connectTimeout: 30000 });
    await c.query(`CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await c.end();
  } catch (e) {
    // Akun tanpa hak membuat database: anggap database sudah dibuat manual
    if (!["ER_DBACCESS_DENIED_ERROR", "ER_ACCESS_DENIED_ERROR", "ER_SPECIFIC_ACCESS_DENIED_ERROR"].includes(e.code)) throw e;
  }
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8").replace(/^\s*--.*$/gm, "");
  for (const stmt of sql.split(";").map((s) => s.trim()).filter(Boolean)) await pool.query(stmt);
  await pisahRelawan();
  await tambahKolomPenting();
  await tambahIdentitasRelawan();
  await tambahKonfirmasiTugas();
  await tambahDataPendaftaran();
  await tambahRiwayatStatus();
  await tambahVerifikasi();
  await ubahKeahlianKeCluster();
  await hapusTabelPosko();
}

// Fitur Posko dihapus dari website: tabel posko (titik posko di peta) ikut dihapus dari database. Aman dijalankan berulang: tidak melakukan apa pun bila tabelnya sudah tidak ada.
// PERHATIAN: data posko yang ada ikut hilang dan tidak bisa dikembalikan. Cadangkan dulu bila perlu: mysqldump <nama_database> posko > posko-cadangan.sql
// Riwayat di Log Aktivitas (aksi posko_tambah, posko_ubah, posko_hapus) sengaja TIDAK dihapus karena itu catatan audit.
async function hapusTabelPosko() {
  const ada = await q("SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posko'");
  if (!Number(ada[0].n)) return;
  const [{ n }] = await q("SELECT COUNT(*) AS n FROM posko");
  await q("DROP TABLE posko");
  console.log(`Fitur Posko dihapus: tabel posko dibuang dari database (${Number(n)} baris).`);
}

// Revisi 19: kolom kontak darurat, pengalaman, detail keahlian, dan ketersediaan waktu. Relawan lama tetap NULL (tampil "-" di detail admin).
// Tabel relawan_surat dibuat oleh schema.sql. Aman dijalankan berulang.
async function tambahDataPendaftaran() {
  const kol = (await q("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'relawan'")).map((r) => r.c);
  const baru = [["keahlian_detail", "VARCHAR(200)"], ["pengalaman", "VARCHAR(500)"], ["ketersediaan", "VARCHAR(200)"],
    ["kontak_darurat_nama", "VARCHAR(80)"], ["kontak_darurat_hp", "VARCHAR(20)"], ["kontak_darurat_hubungan", "VARCHAR(30)"],
    ["tempat_lahir", "VARCHAR(60)"], ["pekerjaan", "VARCHAR(80)"], ["pengalaman_bidang", "VARCHAR(80)"]].filter(([c]) => !kol.includes(c)); // tiga terakhir: revisi 20
  if (baru.length) await q(`ALTER TABLE relawan ${baru.map(([c, t]) => `ADD COLUMN ${c} ${t} NULL`).join(", ")}`);
  // Revisi 20: tempat lahir juga disimpan di akun (diisi saat membuat akun)
  const kolUsers = (await q("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'")).map((r) => r.c);
  if (!kolUsers.includes("tempat_lahir")) await q("ALTER TABLE users ADD COLUMN tempat_lahir VARCHAR(60) NULL AFTER hp");
}

// Verifikasi pendaftaran relawan oleh admin (menunggu / diterima / ditolak). Relawan yang sudah ada otomatis berstatus diterima
// (nilai DEFAULT ikut mengisi baris lama), jadi tidak ada yang hilang dari daftar. Aman dijalankan berulang.
async function tambahVerifikasi() {
  const kol = (await q("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'relawan'")).map((r) => r.c);
  const baru = [["verifikasi", "ENUM('menunggu','diterima','ditolak') NOT NULL DEFAULT 'diterima'"], ["verifikasi_at", "BIGINT NULL"],
    ["alasan_tolak", "VARCHAR(300) NULL"], ["diperbarui_at", "BIGINT NULL"]].filter(([c]) => !kol.includes(c));
  if (baru.length) await q(`ALTER TABLE relawan ${baru.map(([c, t]) => `ADD COLUMN ${c} ${t}`).join(", ")}`);
}

// "Keahlian" diganti "Cluster Kebencanaan" (enam pilihan baru). Data lama yang padanannya jelas disesuaikan otomatis (kolom keahlian dan pengalaman_bidang).
// Yang tidak punya padanan jelas (Psikolog, Konstruksi dan Infrastruktur, Komunikasi & Teknologi) TIDAK diubah: tetap tampil apa adanya sampai admin memutuskan.
// Aman dijalankan berulang.
const CLUSTER_LAMA = { "Pencarian & Penyelamatan": "Pencarian dan Pertolongan", "Kesehatan & Medis": "Kesehatan", "Logistik & Dapur": "Logistik" };
async function ubahKeahlianKeCluster() {
  let n = 0;
  for (const [lama, baru] of Object.entries(CLUSTER_LAMA)) {
    for (const kolom of ["keahlian", "pengalaman_bidang"]) {
      const [h] = await pool.query(`UPDATE relawan SET ${kolom} = ? WHERE ${kolom} = ?`, [baru, lama]);
      n += h.affectedRows;
    }
  }
  if (n) console.log(`Cluster Kebencanaan: ${n} isian lama disesuaikan ke nama cluster baru.`);
}

// Revisi 22: riwayat tanggal status + hapus data sensitif tanpa menghapus baris. user_id boleh NULL (baris dilepas dari akun).
// Relawan yang sudah berstatus Aktif/Dalam perjalanan dianggap mulai pada tanggal daftarnya. Aman dijalankan berulang.
async function tambahRiwayatStatus() {
  const kol = await q("SELECT COLUMN_NAME AS c, IS_NULLABLE AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'relawan'");
  const punya = (c) => kol.some((r) => r.c === c);
  const baru = ["mulai_bertugas", "tidak_aktif_sejak", "data_dihapus_at"].filter((c) => !punya(c));
  if (baru.length) await q(`ALTER TABLE relawan ${baru.map((c) => `ADD COLUMN ${c} BIGINT NULL`).join(", ")}`);
  if (kol.some((r) => r.c === "user_id" && r.n === "NO")) {
    await q("ALTER TABLE relawan DROP FOREIGN KEY fk_relawan_user");
    await q("ALTER TABLE relawan MODIFY user_id VARCHAR(40) NULL");
    await q("ALTER TABLE relawan ADD CONSTRAINT fk_relawan_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE");
  }
  if (baru.includes("mulai_bertugas")) await q("UPDATE relawan SET mulai_bertugas = created_at WHERE status <> 'tidak aktif' AND mulai_bertugas IS NULL");
}

// Kolom konfirmasi lokasi tugas (Ready / Sedang bertugas). Relawan yang sudah ada tetap NULL = Ready sampai admin mengonfirmasi. Aman dijalankan berulang.
async function tambahKonfirmasiTugas() {
  const ada = await q("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'relawan' AND COLUMN_NAME = 'tugas_dikonfirmasi'");
  if (!ada.length) await q("ALTER TABLE relawan ADD COLUMN tugas_dikonfirmasi BIGINT NULL AFTER lokasi");
}

// Database yang dibuat sebelum fitur "laporan penting" belum punya dua kolom ini: tambahkan (aman dijalankan berulang).
async function tambahKolomPenting() {
  const ada = await q(`SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND ((TABLE_NAME = 'laporan' AND COLUMN_NAME = 'penting') OR (TABLE_NAME = 'users' AND COLUMN_NAME = 'notif_dilihat'))`);
  const punya = (t, c) => ada.some((r) => r.t === t && r.c === c);
  if (!punya("laporan", "penting")) {
    await q("ALTER TABLE laporan ADD COLUMN penting TINYINT(1) NOT NULL DEFAULT 0 AFTER status");
    await q("ALTER TABLE laporan ADD KEY ix_laporan_penting (penting, status, ts)");
  }
  if (!punya("users", "notif_dilihat")) await q("ALTER TABLE users ADD COLUMN notif_dilihat BIGINT NOT NULL DEFAULT 0 AFTER persetujuan");
}

// Data kontak (email, nama lengkap, jenis kelamin, HP, tanggal lahir) kini disimpan juga di tabel relawan, supaya pendaftar boleh mengubahnya
// tanpa mengubah akun login. Desa/Kelurahan menjadi opsional. Relawan lama disalin datanya dari akun mereka. Aman dijalankan berulang.
async function tambahIdentitasRelawan() {
  const kol = await q("SELECT COLUMN_NAME AS c, IS_NULLABLE AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'relawan'");
  const punya = (c) => kol.some((r) => r.c === c);
  const tambah = [["email", "VARCHAR(120)"], ["nama_lengkap", "VARCHAR(80)"], ["jenis_kelamin", "VARCHAR(30)"], ["hp", "VARCHAR(20)"], ["tanggal_lahir", "DATE"]].filter(([c]) => !punya(c));
  if (tambah.length) await q(`ALTER TABLE relawan ${tambah.map(([c, t]) => `ADD COLUMN ${c} ${t} NULL`).join(", ")}`);
  if (kol.some((r) => r.c === "desa" && r.n === "NO")) await q("ALTER TABLE relawan MODIFY desa VARCHAR(60) NULL");
  await q(`UPDATE relawan r JOIN users u ON u.id = r.user_id
    SET r.email = u.email, r.nama_lengkap = COALESCE(u.nama_lengkap, u.nama), r.jenis_kelamin = u.jenis_kelamin, r.hp = u.hp, r.tanggal_lahir = u.tanggal_lahir
    WHERE r.nama_lengkap IS NULL`);
}

const FOTO_LAMA = path.join(__dirname, "data", "foto"); // folder foto versi lama (satu file per akun)
const KOLOM_RELAWAN_LAMA = ["nama_relawan", "jenis", "keahlian", "lokasi", "status", "provinsi", "kabupaten", "kecamatan", "desa", "alamat", "ada_foto"];

// Database lama menyimpan data relawan di tabel users (dan foto sebagai file). Pindahkan ke tabel relawan dan relawan_foto,
// periksa bahwa semuanya terpindah, baru hapus kolom relawan dari users. Aman dijalankan berulang; tidak melakukan apa-apa jika sudah dipisah.
async function pisahRelawan() {
  const kol = (await q("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'")).map((r) => r.c);
  if (!kol.includes("jenis")) return;
  const lama = await q(`SELECT id, ${kol.includes("nama_relawan") ? "COALESCE(nama_relawan, nama)" : "nama"} AS namaRel, jenis, keahlian, lokasi, status,
    provinsi, kabupaten, kecamatan, desa, alamat, persetujuan, created_at AS createdAt FROM users WHERE jenis IS NOT NULL`);
  let foto = 0;
  for (const r of lama) {
    const baru = "rel-" + crypto.randomBytes(6).toString("hex");
    await tx(async (c) => {
      const [h] = await c.query("INSERT IGNORE INTO relawan SET ?", {
        id: baru, user_id: r.id, nama: r.namaRel, jenis: r.jenis, keahlian: r.keahlian || "-", lokasi: r.lokasi || null,
        status: r.status || "tidak aktif", provinsi: r.provinsi || "-", kabupaten: r.kabupaten || "-", kecamatan: r.kecamatan || "-",
        desa: r.desa || "-", alamat: r.alamat || "-", persetujuan: r.persetujuan ? 1 : 0, created_at: r.createdAt,
      });
      const berkas = path.join(FOTO_LAMA, r.id + ".jpg");
      if (h.affectedRows && fs.existsSync(berkas)) { await c.execute("INSERT INTO relawan_foto (relawan_id, foto) VALUES (?, ?)", [baru, fs.readFileSync(berkas)]); foto++; }
    });
  }
  const sisa = await q("SELECT COUNT(*) AS n FROM users u WHERE u.jenis IS NOT NULL AND NOT EXISTS (SELECT 1 FROM relawan r WHERE r.user_id = u.id)");
  if (Number(sisa[0].n) !== 0) throw new Error("Pemindahan data relawan belum lengkap. Data lama TIDAK diubah. Periksa pesan galat di atas.");
  // Nama akun (sapaan "Halo, ...") = nama lengkap orangnya, bukan nama lembaga
  if (!kol.includes("nama_relawan")) await q("UPDATE users SET nama = COALESCE(nama_lengkap, nama) WHERE jenis IS NOT NULL");
  await q(`ALTER TABLE users ${KOLOM_RELAWAN_LAMA.filter((k) => kol.includes(k)).map((k) => `DROP COLUMN ${k}`).join(", ")}`);
  console.log(`Data relawan dipindahkan ke tabel baru: ${lama.length} relawan/lembaga, ${foto} foto. Folder data/foto/ tidak dipakai lagi; hapus setelah Anda memastikan foto tampil.`);
}

// Pesan galat yang mudah dipahami saat server gagal terhubung
function jelaskan(e) {
  if (e.code === "ECONNREFUSED") return `Tidak bisa terhubung ke MySQL di ${cfg.host}:${cfg.port}. Pastikan MySQL sudah menyala (XAMPP: klik Start pada MySQL).`;
  if (e.code === "ER_ACCESS_DENIED_ERROR") return `MySQL menolak user "${cfg.user}". Periksa DB_USER dan DB_PASSWORD di file .env.`;
  if (e.code === "ER_BAD_DB_ERROR") return `Database "${cfg.database}" belum ada. Buat dulu di phpMyAdmin, atau beri akun MySQL hak membuat database.`;
  return ringkasGalat(e); // bukan e.message mentah: pesan MySQL bisa memuat nilai data
}

module.exports = { pool, q, qx, tx, UA, UL, UP, init, jelaskan };
