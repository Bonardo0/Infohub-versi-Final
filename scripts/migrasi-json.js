// Memindahkan data lama dari data/db.json (versi file JSON) ke MySQL. Aman dijalankan berulang (data yang sudah ada dilewati).
// Hanya perlu jika Anda masih punya data/db.json dari versi lama. Jalankan SEBELUM npm start pertama:  npm run db:migrasi
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { pool, q, qx, init, jelaskan } = require("../db");

const FILE = path.join(__dirname, "..", "data", "db.json");
const FOTO = path.join(__dirname, "..", "data", "foto");
const tgl = (t) => (/^\d{4}-\d{2}-\d{2}$/.test(String(t ?? "")) ? t : null);
const potong = (s, n) => (s == null ? null : String(s).slice(0, n));

(async () => {
  if (!fs.existsSync(FILE)) { console.log("Tidak ada data/db.json. Tidak ada yang dipindahkan."); return; }
  const lama = JSON.parse(fs.readFileSync(FILE, "utf8"));
  await init();
  const hitung = { users: 0, relawan: 0, foto: 0, laporan: 0, moderasi: 0 };
  const idUser = new Set();

  for (const u of lama.users || []) {
    idUser.add(u.id);
    const jenis = ["Relawan", "Lembaga"].includes(u.jenis) ? u.jenis : null;
    const r = await q("INSERT IGNORE INTO users SET ?", {
      id: u.id, email: String(u.email).toLowerCase(), hash: u.hash, role: u.role === "admin" ? "admin" : "publik",
      nama: potong((jenis && u.namaLengkap) || u.nama || u.namaLengkap || "Pengguna", 80), nama_lengkap: potong(u.namaLengkap, 80),
      jenis_kelamin: potong(u.jenisKelamin, 30), hp: potong(u.hp, 20), tanggal_lahir: tgl(u.tanggalLahir),
      persetujuan: u.persetujuan ? 1 : 0, created_at: u.createdAt || Date.now(),
    });
    hitung.users += r.affectedRows;
    if (!jenis) continue;
    const idRel = "rel-" + crypto.randomBytes(6).toString("hex");
    const rr = await q("INSERT IGNORE INTO relawan SET ?", {
      id: idRel, user_id: u.id, nama: potong(u.nama, 80), jenis, keahlian: potong(Array.isArray(u.keahlian) ? u.keahlian.join(", ") : u.keahlian, 60) || "-",
      lokasi: potong(u.lokasi, 60) || null, status: ["aktif", "tidak aktif", "dalam perjalanan"].includes(u.status) ? u.status : "tidak aktif",
      provinsi: potong(u.provinsi, 60) || "-", kabupaten: potong(u.kabupaten, 60) || "-", kecamatan: potong(u.kecamatan, 60) || "-", desa: potong(u.desa, 60) || "-",
      alamat: potong(u.alamat, 200) || "-", persetujuan: u.persetujuan ? 1 : 0, created_at: u.createdAt || Date.now(),
    });
    hitung.relawan += rr.affectedRows;
    const berkas = path.join(FOTO, u.id + ".jpg");
    if (rr.affectedRows && fs.existsSync(berkas)) { await qx("INSERT INTO relawan_foto (relawan_id, foto) VALUES (?, ?)", [idRel, fs.readFileSync(berkas)]); hitung.foto++; }
  }
  for (const l of lama.laporan || []) {
    const r = await q("INSERT IGNORE INTO laporan SET ?", {
      id: l.id, kategori: potong(l.kategori || "Informasi Umum", 40), lokasi: potong(l.lokasi, 80), judul: potong(l.judul || String(l.isi || "").slice(0, 80), 100),
      isi: l.isi || "", ts: l.ts || Date.now(), sumber: potong(l.sumber || "Laporan Masyarakat", 40), status: potong(l.status || "menunggu", 20),
      user_id: idUser.has(l.userId) ? l.userId : null, lat: l.lat ?? null, lng: l.lng ?? null,
    });
    hitung.laporan += r.affectedRows;
  }
  for (const [id, m] of Object.entries(lama.moderasi || {})) {
    const r = await q("INSERT IGNORE INTO moderasi SET ?", { id, status: m.status, ts: m.ts || Date.now() });
    hitung.moderasi += r.affectedRows;
  }
  // Catatan: data posko di db.json lama tidak dipindahkan karena fitur Posko sudah dihapus.
  console.log("Selesai. Baris baru dipindahkan:", hitung);
  console.log("File data/db.json dan folder data/foto/ tidak dihapus. Simpan sebagai cadangan, lalu hapus setelah semuanya berjalan baik (foto sekarang ada di database).");
})().catch((e) => { console.error("Migrasi gagal: " + jelaskan(e)); process.exitCode = 1; }).finally(() => pool.end());
