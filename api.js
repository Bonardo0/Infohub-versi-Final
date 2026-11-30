// Rute API: akun, pendaftaran relawan, laporan/pengumuman, moderasi dan log aktivitas (admin). Data disimpan di MySQL (db.js).
const express = require("express");
const fs = require("fs");
const path = require("path");
const { ambilBmkg } = require("./bmkg");
const { FOTO_DIR, newId, hashPw, cekPw, mulaiSesi, akhiriSesi, pakaiUser, wajibLogin, wajibAdmin, limiter, pembatasGagal } = require("./auth");
const { q, tx, UL, UP } = require("./db");
const { catatGalat, ringkasGalat } = require("./catatan");
const { mintaReset, selesaikanReset, BERLAKU_MENIT } = require("./lupa-sandi");
const { status: statusEmail } = require("./email");
const suratTemplate = require("./surat-template");

const router = express.Router();
// Hanya dua rute yang boleh membawa foto (JPEG base64) dan surat (PDF/DOCX base64, maks. 2 MB per berkas): pendaftaran relawan (POST /relawan)
// dan perbaikan pendaftaran yang ditolak (PUT /relawan/saya, formulir yang sama). Endpoint lain dibatasi kecil.
const jsonKecil = express.json({ limit: "30kb" }), jsonDaftar = express.json({ limit: "8mb" });
const bawaBerkas = (req) => (req.method === "POST" && req.path === "/relawan") || (req.method === "PUT" && (req.path === "/relawan/saya" || req.path === "/surat-template")); // PUT /surat-template: admin mengganti template PDF surat (maks. 2 MB)
router.use((req, res, next) => (bawaBerkas(req) ? jsonDaftar : jsonKecil)(req, res, next));
router.use(pakaiUser);

// ---- Aturan isian ----
const HURUF = /^[\p{L}\s]+$/u;
const NAMA_ORANG = /^[\p{L}\s.'\-]+$/u;
const NAMA_WILAYAH = /^[\p{L}\s.'\-\/]+$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STATUS = ["aktif", "tidak aktif", "dalam perjalanan"];
// Riwayat tanggal tiap perubahan status. mulai = pertama kali berstatus Aktif/Dalam perjalanan (tidak berubah lagi);
// berhenti = sejak kapan Tidak aktif (kosong lagi bila aktif kembali). Yang belum pernah aktif tidak punya tanggal berhenti.
const riwayatStatus = (r, baru, now = Date.now()) => baru === "tidak aktif"
  ? { tidak_aktif_sejak: r.mulai ? now : null }
  : { mulai_bertugas: r.mulai || now, tidak_aktif_sejak: null };
const JENIS = ["Relawan", "Lembaga"];
const JENIS_KELAMIN = ["Laki-laki", "Perempuan", "Tidak ingin menyebutkan"];
// Cluster Kebencanaan (dulu "Keahlian"). Nama kolom database dan kunci JSON tetap "keahlian"; yang berubah hanya yang dilihat pengguna.
// Harus sama dengan pilihan di public/index.html (dua dropdown) dan KEAHLIAN di public/dasbor.js.
const KEAHLIAN = ["Pencarian dan Pertolongan", "Pengungsian dan Perlindungan", "Logistik", "Kesehatan", "Pendidikan", "Pemulihan"];
// Nama kategori harus sama dengan WARNA di public/app.js dan KATEGORI di server.js
const KATEGORI = ["Megathrust", "Gempa", "Tsunami", "Tanah Longsor", "Banjir", "Mitigasi & Kesiapsiagaan", "Evakuasi & Pengungsian", "Kebutuhan Relawan", "Kajian & Riset", "Informasi Umum"];
const FOTO_MAX = 400 * 1024; // batas ukuran foto (byte) setelah dikecilkan di browser
const SURAT_MAX = 2 * 1024 * 1024; // batas ukuran satu surat (byte)
// Pilihan formulir pendaftaran (harus sama dengan public/index.html)
const HUBUNGAN = ["Orang tua", "Suami / Istri", "Anak", "Saudara kandung", "Kerabat lain", "Teman", "Rekan kerja", "Lainnya"];
const BIDANG_PENGALAMAN = [...KEAHLIAN, "Lainnya"]; // pilihan bidang pada pengalaman terakhir
const PEKERJAAN = /^[\p{L}\p{N}\s.,'&()\/\-]+$/u;
const KETERSEDIAAN = ["Hari kerja (Senin-Jumat)", "Akhir pekan (Sabtu-Minggu)", "Hari libur nasional", "Siap dipanggil kapan saja (tanggap darurat)"];
// Surat yang wajib diunggah menurut jenis pendaftar, dan namanya di pesan galat
const SURAT = { pernyataan: "Surat Pernyataan Ketersediaan", rekomendasi: "Surat Rekomendasi dari Lembaga/Organisasi", tugas: "Surat Tugas dari Lembaga/Organisasi" };
const SURAT_WAJIB = { Relawan: ["pernyataan"], Lembaga: ["rekomendasi", "tugas"] };
const MIN_USIA = 17, MAX_USIA = 100; // ubah di sini jika batas usia relawan berbeda

// Batas kasar [selatan, barat, utara, timur] dalam derajat. Hanya untuk menyaring tampilan peta, bukan batas administratif resmi.
const REGION = [-8.0, 104.0, -5.0, 107.5]; // titik laporan di luar kotak ini ditolak
const WILAYAH = {
  "Lebak Selatan": [-7.15, 105.8, -6.55, 106.6],
  "Selat Sunda & sekitarnya": [-7.6, 104.5, -5.4, 106.6],
  "Banten": [-7.05, 105.0, -5.7, 106.9],
};
function bacaTitik(b) {
  const kosong = (v) => v === undefined || v === null || String(v).trim() === "";
  if (kosong(b.lat) && kosong(b.lng)) return { ada: false };
  const angka = (v) => Number(String(v).trim().replace(",", ".")); // pengguna Indonesia sering menulis koma desimal
  const lat = angka(b.lat), lng = angka(b.lng);
  if (kosong(b.lat) || kosong(b.lng) || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < REGION[0] || lat > REGION[2] || lng < REGION[1] || lng > REGION[3]) return { galat: true };
  return { ada: true, lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 };
}

// Bungkus handler async agar galat (mis. database mati) masuk ke penangan galat di bawah, bukan membuat server berhenti
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const rapi = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const rapiBaris = (s) => String(s ?? "").replace(/\r/g, "").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim(); // pertahankan paragraf
const aman = (u) => ({ id: u.id, nama: u.nama, role: u.role, email: u.email, relawan: !!u.relawan });
const idValid = (id) => /^[\w-]{1,80}$/.test(id);

const tglValid = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t) && new Date(t + "T00:00:00Z").toISOString().slice(0, 10) === t;
function umur(t) {
  const [y, m, d] = t.split("-").map(Number), n = new Date();
  let a = n.getFullYear() - y;
  if (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d)) a--;
  return a;
}
// Nomor HP disimpan sebagai +62..., menerima input 0812..., 812..., atau +62812...
function normHp(s) {
  let d = String(s ?? "").replace(/\D/g, "");
  if (d.startsWith("62")) d = d.slice(2); else if (d.startsWith("0")) d = d.slice(1);
  return /^8\d{8,11}$/.test(d) ? "+62" + d : null;
}

// Foto dikirim sebagai data URL JPEG (browser sudah mengecilkan & membuang data EXIF/lokasi). Cek isi file, bukan hanya namanya.
function bacaFoto(s) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(s ?? ""));
  if (!m) return null;
  const buf = Buffer.from(m[1], "base64");
  const jpeg = buf.length > 1024 && buf.length <= FOTO_MAX && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
  return jpeg ? buf : null;
}
// Surat dikirim sebagai { nama, data } dengan data = isi berkas dalam base64. Jenis berkas ditentukan dari ISI berkas (bukan nama atau tipe kiriman):
// PDF diawali "%PDF-"; DOCX adalah arsip ZIP ("PK") yang memuat word/document.xml.
function bacaSurat(s) {
  if (!s || typeof s.data !== "string" || !/^[A-Za-z0-9+/=\s]+$/.test(s.data)) return null;
  const buf = Buffer.from(s.data, "base64");
  if (buf.length < 100 || buf.length > SURAT_MAX) return null;
  const pdf = buf.subarray(0, 5).toString("latin1") === "%PDF-";
  const docx = buf[0] === 0x50 && buf[1] === 0x4b && buf.includes("word/document.xml");
  if (!pdf && !docx) return null;
  const tipe = pdf ? "pdf" : "docx";
  // Nama berkas dibersihkan: tanpa folder, hanya karakter aman, ekstensi sesuai isi
  let nama = String(s.nama ?? "").split(/[\\/]/).pop().replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} ._()\-]/gu, "").trim().slice(0, 100) || "surat";
  return { buf, tipe, nama: `${nama}.${tipe}` };
}
const fotoLama = (userId) => path.join(FOTO_DIR, userId + ".jpg"); // sisa foto versi lama (satu file per akun); dibersihkan saat data relawan dihapus

// ---- Log aktivitas admin ----
// Mencatat siapa, melakukan apa, kapan, dan dari IP mana. Tidak pernah memuat kata sandi atau isi data pribadi.
async function catat(admin, req, aksi, target = null, rincian = null) {
  try {
    await q("INSERT INTO log_admin SET ?", {
      ts: Date.now(), admin_id: admin.id, admin_email: String(admin.email).slice(0, 120), aksi,
      target: target == null ? null : String(target).slice(0, 80), rincian: rincian == null ? null : String(rincian).slice(0, 255), ip: String(req.ip || "").slice(0, 45),
    });
  } catch (e) { console.error("Gagal mencatat log admin:", ringkasGalat(e)); } // pencatatan gagal tidak boleh menggagalkan pekerjaan admin
}
// Melihat data pribadi dicatat paling sering sekali per 10 menit untuk hal yang sama (supaya log tidak penuh saat halaman dimuat ulang)
const dilihat = new Map();
function catatLihat(admin, req, aksi, target, rincian) {
  const kunci = `${admin.id}|${aksi}|${target}`, sekarang = Date.now();
  if (sekarang - (dilihat.get(kunci) || 0) < 10 * 60e3) return;
  dilihat.set(kunci, sekarang);
  if (dilihat.size > 5000) for (const [k, t] of dilihat) if (sekarang - t > 10 * 60e3) dilihat.delete(k);
  return catat(admin, req, aksi, target, rincian);
}

const HASH_PALSU = hashPw("tidak-dipakai-" + newId(""));
const batasLogin = limiter(10, 10 * 60e3);
const gagalLogin = pembatasGagal(10, 30 * 60e3); // per email: maks. 10 login gagal dalam 30 menit
const batasDaftar = limiter(5, 60 * 60e3);
const batasStatus = limiter(20, 10 * 60e3);
const limLapor = limiter(5, 10 * 60e3);
const batasLupa = limiter(5, 15 * 60e3);   // minta tautan reset
const batasReset = limiter(10, 15 * 60e3); // kirim password baru
const batasLapor = (req, res, next) => (req.user?.role === "admin" ? next() : limLapor(req, res, next));

// ---- Akun (hanya admin dan publik) ----
router.get("/me", (req, res) => res.json({ user: req.user ? aman(req.user) : null }));

router.post("/login", batasLogin, h(async (req, res) => {
  const email = rapi(req.body?.email).toLowerCase();
  if (gagalLogin.terkunci(email)) return res.status(429).json({ error: "Terlalu banyak percobaan masuk yang gagal untuk akun ini. Coba lagi dalam 30 menit, atau gunakan Lupa password." });
  const [u] = await q(`SELECT ${UL} FROM users u WHERE u.email = ?`, [email]);
  if (!u) cekPw(String(req.body?.password ?? ""), HASH_PALSU); // waktu jawaban sama untuk email yang tidak terdaftar (tidak bisa ditebak dari lamanya jawaban)
  if (!u || !cekPw(String(req.body?.password ?? ""), u.hash)) {
    gagalLogin.catat(email);
    if (u?.role === "admin") await catat(u, req, "login_gagal", null, "Kata sandi salah"); // percobaan masuk ke akun admin yang gagal
    return res.status(401).json({ error: "Email atau kata sandi salah." });
  }
  // Halaman login publik dan admin terpisah: akun harus sesuai halaman yang dipakai
  const peran = req.body?.peran;
  if (peran === "admin" && u.role !== "admin") return res.status(403).json({ error: "Akun ini bukan akun admin. Gunakan halaman login publik." });
  if (peran === "publik" && u.role === "admin") return res.status(403).json({ error: "Akun ini adalah akun admin. Gunakan halaman login admin." });
  gagalLogin.hapus(email);
  await mulaiSesi(res, u);
  if (u.role === "admin") await catat(u, req, "login");
  res.json({ user: aman(u) });
}));

router.post("/logout", h(async (req, res) => { await akhiriSesi(req, res); res.json({ ok: true }); }));

// ---- Lupa password: minta tautan reset lewat email, lalu buat password baru dengan tautan itu (logika di lupa-sandi.js) ----
router.post("/lupa-password", batasLupa, h(async (req, res) => {
  const email = rapi(req.body?.email).toLowerCase();
  if (!EMAIL.test(email) || email.length > 120) return res.status(400).json({ error: "Email tidak valid." });
  const st = statusEmail();
  if (st.mode === "mati") return res.status(503).json({ error: "Fitur lupa password belum diaktifkan di server ini. Silakan hubungi admin GMLS." });
  // Jawabannya SAMA untuk email terdaftar maupun tidak, dan dikirim SEBELUM email diproses. Dengan begitu orang luar tidak bisa
  // menebak email mana yang punya akun, baik dari isi jawaban maupun dari lamanya jawaban.
  res.json({
    ok: true,
    pesan: `Jika email itu terdaftar, tautan untuk membuat password baru sudah dikirim. Periksa kotak masuk dan folder Spam. Tautan berlaku ${BERLAKU_MENIT} menit.`,
    ...(st.mode === "konsol" && { catatan: "Mode pengembangan: email tidak dikirim sungguhan. Tautan reset dicetak di terminal server." }),
  });
  try {
    const u = await mintaReset(email);
    if (u?.role === "admin") await catat(u, req, "minta_reset_sandi");
  } catch (e) { console.error("Lupa password:", ringkasGalat(e)); }
}));

router.post("/reset-password", batasReset, h(async (req, res) => {
  const token = String(req.body?.token ?? ""), pw = String(req.body?.password ?? "");
  if (pw.length < 8 || pw.length > 100) return res.status(400).json({ error: "Kata sandi minimal 8 karakter." });
  const u = await selesaikanReset(token, pw);
  if (!u) return res.status(400).json({ error: "Tautan reset tidak valid atau sudah kedaluwarsa. Silakan minta tautan baru." });
  if (u.role === "admin") await catat(u, req, "reset_sandi", null, "Password admin diatur ulang lewat email");
  res.json({ ok: true, peran: u.role === "admin" ? "admin" : "publik" }); // dipakai halaman untuk mengarahkan ke halaman login yang sesuai
}));

const emailAda = async (email) => (await q("SELECT 1 FROM users WHERE email = ? LIMIT 1", [email])).length > 0;
const DUP = "Email sudah terdaftar.";

// ---- Pendaftaran akun publik sederhana (halaman /daftar). Belum menjadi relawan: tidak ada baris di tabel relawan ----
router.post("/akun", batasDaftar, h(async (req, res) => {
  const b = req.body || {};
  const email = rapi(b.email).toLowerCase(), pw = String(b.password ?? "");
  const namaLengkap = rapi(b.namaLengkap), jenisKelamin = rapi(b.jenisKelamin), hp = normHp(b.hp), tanggalLahir = rapi(b.tanggalLahir), tempatLahir = rapi(b.tempatLahir);
  const usia = tglValid(tanggalLahir) ? umur(tanggalLahir) : null;
  const err =
    !EMAIL.test(email) || email.length > 120 ? "Email tidak valid."
    : pw.length < 8 || pw.length > 100 ? "Kata sandi minimal 8 karakter."
    : !namaLengkap || namaLengkap.length > 80 || !NAMA_ORANG.test(namaLengkap) ? "Nama lengkap hanya boleh berisi huruf, spasi, titik, apostrof, dan tanda hubung."
    : !JENIS_KELAMIN.includes(jenisKelamin) ? "Pilih jenis kelamin."
    : !hp ? "Nomor kontak tidak valid. Contoh: 0812 3456 7890."
    : !tempatLahir || tempatLahir.length > 60 || !NAMA_WILAYAH.test(tempatLahir) ? "Tempat lahir wajib diisi (huruf saja, maks. 60)."
    : usia === null ? "Tanggal lahir tidak valid."
    : usia < MIN_USIA ? `Usia minimal pendaftar adalah ${MIN_USIA} tahun.`
    : usia > MAX_USIA ? "Tanggal lahir tidak valid."
    : null;
  if (err) return res.status(400).json({ error: err });
  if (await emailAda(email)) return res.status(400).json({ error: DUP });
  const u = { id: newId("u-"), email, hash: hashPw(pw), role: "publik", nama: namaLengkap, nama_lengkap: namaLengkap, jenis_kelamin: jenisKelamin, hp, tempat_lahir: tempatLahir, tanggal_lahir: tanggalLahir, persetujuan: 1, created_at: Date.now() };
  try { await q("INSERT INTO users SET ?", u); }
  catch (e) { if (e.code === "ER_DUP_ENTRY") return res.status(400).json({ error: DUP }); throw e; }
  await mulaiSesi(res, u);
  res.status(201).json({ user: aman({ ...u, relawan: 0 }) });
}));

// ---- Data akun milik sendiri (dipakai untuk mengisi otomatis formulir relawan) ----
router.get("/profil", wajibLogin, h(async (req, res) => {
  const [p] = await q(`SELECT ${UP} FROM users u WHERE u.id = ?`, [req.user.id]);
  res.json({
    email: req.user.email, namaLengkap: p?.namaLengkap || req.user.nama, jenisKelamin: p?.jenisKelamin, hp: p?.hp, tempatLahir: p?.tempatLahir,
    tanggalLahir: p?.tanggalLahir, usia: p?.tanggalLahir ? umur(p.tanggalLahir) : null,
  });
}));

// Pemeriksaan data pendaftaran relawan/lembaga, dipakai oleh pendaftaran baru (POST /relawan) dan perbaikan setelah ditolak (PUT /relawan/saya).
// `ada` = yang sudah tersimpan di server: { foto: true/false, surat: [jenis, ...] }. Saat memperbaiki pendaftaran, foto dan surat yang sudah ada
// boleh tidak diunggah lagi. Mengembalikan { err } bila ada isian yang salah, atau { d } berisi data yang sudah dirapikan.
function periksaPendaftaran(b, ada) {
  const jenis = rapi(b.jenis), keahlian = rapi(b.keahlian), lokasi = rapi(b.lokasi);
  const email = rapi(b.email).toLowerCase(), namaLengkap = rapi(b.namaLengkap), jenisKelamin = rapi(b.jenisKelamin), hp = normHp(b.hp), tanggalLahir = rapi(b.tanggalLahir);
  const nama = jenis === "Lembaga" ? rapi(b.nama) : namaLengkap; // Individu tidak punya nama lembaga: tabel menampilkan nama lengkapnya
  const keahlianDetail = rapi(b.keahlianDetail), pengalaman = rapiBaris(b.pengalaman);
  const tempatLahir = rapi(b.tempatLahir), pekerjaan = rapi(b.pekerjaan);
  const bidangPilih = rapi(b.pengalamanBidang), bidangLain = rapi(b.pengalamanBidangLain);
  const pengalamanBidang = bidangPilih === "Lainnya" ? bidangLain : bidangPilih; // "Lainnya": bidang yang diketik pendaftar
  const waktu = typeof b.ketersediaan === "string" ? rapi(b.ketersediaan) : ""; // satu pilihan
  const kontakNama = rapi(b.kontakNama), kontakHp = normHp(b.kontakHp), kontakHubungan = rapi(b.kontakHubungan);
  const suratWajib = SURAT_WAJIB[jenis] || [];
  const surat = {}; for (const k of suratWajib) surat[k] = bacaSurat(b.surat?.[k]);
  const provinsi = rapi(b.provinsi), kabupaten = rapi(b.kabupaten), kecamatan = rapi(b.kecamatan), desa = rapi(b.desa), alamat = rapiBaris(b.alamat);
  const foto = bacaFoto(b.foto);
  const usia = tglValid(tanggalLahir) ? umur(tanggalLahir) : null;
  const wilayahSalah = [provinsi, kabupaten, kecamatan].some((w) => !w || w.length > 60 || !NAMA_WILAYAH.test(w)) || (desa && (desa.length > 60 || !NAMA_WILAYAH.test(desa))); // desa boleh kosong
  const err =
    !EMAIL.test(email) || email.length > 120 ? "Email tidak valid."
    : !namaLengkap || namaLengkap.length > 80 || !NAMA_ORANG.test(namaLengkap) ? "Nama lengkap hanya boleh berisi huruf, spasi, titik, apostrof, dan tanda hubung."
    : usia === null ? "Tanggal lahir tidak valid."
    : usia < MIN_USIA ? `Usia minimal pendaftar adalah ${MIN_USIA} tahun.`
    : usia > MAX_USIA ? "Tanggal lahir tidak valid."
    : !JENIS_KELAMIN.includes(jenisKelamin) ? "Pilih jenis kelamin."
    : !hp ? "Nomor HP tidak valid. Contoh: 812 3456 7890."
    : !tempatLahir || tempatLahir.length > 60 || !NAMA_WILAYAH.test(tempatLahir) ? "Tempat lahir wajib diisi (huruf saja, maks. 60)."
    : !pekerjaan || pekerjaan.length > 80 || !PEKERJAAN.test(pekerjaan) ? "Pekerjaan wajib diisi (maks. 80 karakter, tanpa simbol aneh)."
    : !kontakNama || kontakNama.length > 80 || !NAMA_ORANG.test(kontakNama) ? "Nama kontak darurat hanya boleh berisi huruf, spasi, titik, apostrof, dan tanda hubung."
    : !kontakHp ? "Nomor kontak darurat tidak valid. Contoh: 812 3456 7890."
    : kontakHp === hp ? "Nomor kontak darurat harus nomor orang lain, bukan nomor HP Anda sendiri."
    : !HUBUNGAN.includes(kontakHubungan) ? "Pilih hubungan dengan kontak darurat."
    : !JENIS.includes(jenis) ? "Pilih pendaftaran sebagai Individu atau Lembaga."
    : jenis === "Lembaga" && (!nama || nama.length > 80 || !HURUF.test(nama)) ? "Nama Lembaga wajib diisi dan hanya boleh berisi huruf."
    : !KEAHLIAN.includes(keahlian) ? "Pilih cluster kebencanaan dari daftar."
    : keahlianDetail.length < 3 || keahlianDetail.length > 200 ? "Detail cluster kebencanaan wajib diisi (3-200 karakter)."
    : pengalaman.length < 3 || pengalaman.length > 500 ? "Pengalaman wajib diisi (3-500 karakter). Boleh hanya pengalaman terakhir."
    : !BIDANG_PENGALAMAN.includes(bidangPilih) ? "Pilih bidang pada pengalaman terakhir."
    : bidangPilih === "Lainnya" && (bidangLain.length < 2 || bidangLain.length > 60 || !NAMA_WILAYAH.test(bidangLain)) ? "Tulis bidang pengalaman Anda yang lain (huruf saja, maks. 60)."
    : !KETERSEDIAAN.includes(waktu) ? "Pilih satu ketersediaan waktu."
    : lokasi && (lokasi.length > 60 || !HURUF.test(lokasi)) ? "Lokasi tugas hanya boleh berisi huruf."
    : wilayahSalah ? "Provinsi, Kabupaten/Kota, dan Kecamatan wajib diisi (huruf saja, maks. 60). Desa/Kelurahan boleh dikosongkan."
    : alamat.length < 10 || alamat.length > 200 ? "Alamat lengkap harus 10-200 karakter."
    : !foto && !ada.foto ? "Foto profil wajib diunggah (JPG/PNG, maksimal sekitar 400 KB setelah dikecilkan)."
    : suratWajib.find((k) => !surat[k] && !ada.surat.includes(k)) ? `${SURAT[suratWajib.find((k) => !surat[k] && !ada.surat.includes(k))]} wajib diunggah dalam format PDF atau DOCX (Word), maksimal 2 MB.`
    : b.persetujuan !== true ? "Anda harus menyetujui penggunaan data untuk koordinasi relawan."
    : null;
  return { err, d: { jenis, keahlian, lokasi, email, namaLengkap, jenisKelamin, hp, tanggalLahir, nama, keahlianDetail, pengalaman, tempatLahir, pekerjaan,
    pengalamanBidang, waktu, kontakNama, kontakHp, kontakHubungan, suratWajib, surat, provinsi, kabupaten, kecamatan, desa, alamat, foto } };
}

// ---- Mendaftar sebagai relawan (Individu) / lembaga (wajib login). Pendaftaran berstatus MENUNGGU sampai admin menerimanya; status kehadiran awal Tidak Aktif ----
// Individu (jenis "Relawan"): nama yang tampil = nama lengkap, surat wajib: pernyataan ketersediaan.
// Lembaga: nama lembaga wajib, surat wajib: rekomendasi dan surat tugas dari lembaga.
// Data kontak (email, nama lengkap, jenis kelamin, HP, tanggal lahir) diisi otomatis dari akun di formulir, tetapi boleh diubah pendaftar.
// Nilainya disimpan di profil relawan ini saja dan tidak mengubah akun login.
router.post("/relawan", wajibLogin, batasDaftar, h(async (req, res) => {
  const u = req.user;
  if (u.role === "admin") return res.status(403).json({ error: "Admin tidak dapat mendaftar sebagai relawan." });
  if (u.relawan) return res.status(400).json({ error: "Anda sudah terdaftar sebagai relawan atau lembaga." });
  const p = periksaPendaftaran(req.body || {}, { foto: false, surat: [] });
  if (p.err) return res.status(400).json({ error: p.err });
  const { jenis, keahlian, lokasi, email, namaLengkap, jenisKelamin, hp, tanggalLahir, nama, keahlianDetail, pengalaman, tempatLahir, pekerjaan,
    pengalamanBidang, waktu, kontakNama, kontakHp, kontakHubungan, suratWajib, surat, provinsi, kabupaten, kecamatan, desa, alamat, foto } = p.d;
  const id = newId("rel-");
  try { // profil dan foto disimpan bersamaan: keduanya berhasil, atau tidak sama sekali
    await tx(async (c) => {
      await c.query("INSERT INTO relawan SET ?", {
        id, user_id: u.id, nama, jenis, keahlian, lokasi: lokasi || null, status: "tidak aktif", provinsi, kabupaten, kecamatan, desa: desa || null, alamat,
        verifikasi: "menunggu", // menunggu persetujuan admin; belum tampil di Daftar Relawan & Lembaga
        email, nama_lengkap: namaLengkap, jenis_kelamin: jenisKelamin, hp, tanggal_lahir: tanggalLahir, persetujuan: 1, created_at: Date.now(),
        keahlian_detail: keahlianDetail, pengalaman, pengalaman_bidang: pengalamanBidang, ketersediaan: waktu,
        tempat_lahir: tempatLahir, pekerjaan,
        kontak_darurat_nama: kontakNama, kontak_darurat_hp: kontakHp, kontak_darurat_hubungan: kontakHubungan,
      });
      await c.execute("INSERT INTO relawan_foto (relawan_id, foto) VALUES (?, ?)", [id, foto]);
      for (const k of suratWajib) await c.execute("INSERT INTO relawan_surat (relawan_id, jenis, nama_file, tipe, ukuran, isi, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [id, k, surat[k].nama, surat[k].tipe, surat[k].buf.length, surat[k].buf, Date.now()]);
    });
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY") return res.status(400).json({ error: "Anda sudah terdaftar sebagai relawan atau lembaga." }); // user_id UNIQUE: mencegah daftar dua kali
    throw e;
  }
  res.status(201).json({ user: aman({ ...u, relawan: 1 }) });
}));

// Publik (termasuk tamu) hanya melihat relawan yang SUDAH DITERIMA admin. Admin melihat semua (menunggu, diterima, ditolak).
// Publik (termasuk tamu) melihat kolom ini saja: nama, jenis, cluster kebencanaan, lokasi, status, dan apakah sedang bertugas (untuk statistik).
// Data identitas, alamat, kontak darurat, pengalaman, dan surat HANYA untuk admin.
router.get("/relawan", h(async (req, res) => {
  const admin = req.user?.role === "admin";
  const rows = admin
    ? await q(`SELECT r.id, r.nama, r.jenis, r.keahlian, r.lokasi, r.tugas_dikonfirmasi AS tugasTs, r.status, r.mulai_bertugas AS mulai, r.tidak_aktif_sejak AS berhenti, r.data_dihapus_at AS dihapusTs, r.provinsi,
        r.verifikasi, r.alasan_tolak AS alasanTolak, r.verifikasi_at AS verifikasiTs, r.diperbarui_at AS diperbaruiTs,
        r.keahlian_detail AS keahlianDetail, r.pengalaman, r.pengalaman_bidang AS pengalamanBidang, r.pekerjaan, COALESCE(r.tempat_lahir, u.tempat_lahir) AS tempatLahir, r.ketersediaan, r.kontak_darurat_nama AS kontakNama, r.kontak_darurat_hp AS kontakHp, r.kontak_darurat_hubungan AS kontakHubungan, r.kabupaten, r.kecamatan, r.desa, r.alamat, r.created_at AS createdAt,
        COALESCE(r.email, u.email) AS email, COALESCE(r.nama_lengkap, u.nama_lengkap) AS namaLengkap, COALESCE(r.jenis_kelamin, u.jenis_kelamin) AS jenisKelamin,
        COALESCE(r.hp, u.hp) AS hp, COALESCE(r.tanggal_lahir, u.tanggal_lahir) AS tanggalLahir,
        EXISTS(SELECT 1 FROM relawan_foto f WHERE f.relawan_id = r.id) AS adaFoto FROM relawan r LEFT JOIN users u ON u.id = r.user_id ORDER BY r.created_at, r.id`)
    : await q("SELECT r.id, r.nama, r.jenis, r.keahlian, r.lokasi, r.tugas_dikonfirmasi AS tugasTs, r.status, r.mulai_bertugas AS mulai, r.tidak_aktif_sejak AS berhenti, r.data_dihapus_at AS dihapusTs FROM relawan r WHERE r.verifikasi = 'diterima' ORDER BY r.created_at, r.id"); // tanpa menyentuh tabel users. Urutan: yang mendaftar lebih dulu di atas
  const surat = {}; // berkas surat tiap relawan (tanpa isi berkas), hanya untuk admin
  if (admin) for (const s of await q("SELECT relawan_id AS id, jenis, nama_file AS nama, tipe FROM relawan_surat")) (surat[s.id] ||= []).push({ jenis: s.jenis, nama: s.nama, tipe: s.tipe });
  const items = rows.map((r) => ({
    id: r.id, nama: r.nama, jenis: r.jenis, keahlian: r.keahlian, lokasi: r.lokasi, status: r.status,
    // Tanggal (ms) hanya berisi waktu: mulai aktif pertama kali dan sejak kapan Tidak aktif. Aman dilihat publik (bukan data pribadi).
    mulai: r.mulai ? Number(r.mulai) : null, berhenti: r.berhenti ? Number(r.berhenti) : null,
    dihapus: !!r.dihapusTs, // data pribadinya sudah dihapus sendiri oleh relawan; baris tabel tetap sebagai riwayat
    bertugas: !!r.tugasTs && !!r.lokasi, // Sedang bertugas = lokasi sudah dikonfirmasi admin; kalau tidak, Ready
    ...(admin && {
      verifikasi: r.verifikasi, alasanTolak: r.alasanTolak, verifikasiTs: r.verifikasiTs ? Number(r.verifikasiTs) : null, diperbaruiTs: r.diperbaruiTs ? Number(r.diperbaruiTs) : null,
      tugasTs: r.tugasTs ? Number(r.tugasTs) : null,
      keahlianDetail: r.keahlianDetail, pengalaman: r.pengalaman, pengalamanBidang: r.pengalamanBidang, pekerjaan: r.pekerjaan, tempatLahir: r.tempatLahir,
      ketersediaan: r.ketersediaan ? r.ketersediaan.split(",").join(", ") : null, // relawan lama boleh memilih beberapa
      kontakNama: r.kontakNama, kontakHp: r.kontakHp, kontakHubungan: r.kontakHubungan, surat: surat[r.id] || [],

      email: r.email, namaLengkap: r.namaLengkap, tanggalLahir: r.tanggalLahir, usia: r.tanggalLahir ? umur(r.tanggalLahir) : null,
      jenisKelamin: r.jenisKelamin, hp: r.hp, provinsi: r.provinsi, kabupaten: r.kabupaten, kecamatan: r.kecamatan,
      desa: r.desa, alamat: r.alamat, adaFoto: !!r.adaFoto, createdAt: r.createdAt, dihapusTs: r.dihapusTs ? Number(r.dihapusTs) : null,
    }),
  }));
  if (admin && items.length) await catatLihat(req.user, req, "lihat_relawan", "daftar", `Membuka data lengkap ${items.length} relawan/lembaga`);
  res.json({ items });
}));

// ---- Unduh data relawan/lembaga sebagai CSV (hanya admin) ----
// Hanya data TEKS: foto profil dan berkas surat tidak ikut. Kelompok: "diterima" (isi tabel Daftar Relawan & Lembaga) atau "pendaftar" (menunggu + ditolak).
// Tiap unduhan dicatat di Log Aktivitas karena berisi data pribadi. Baris yang datanya sudah dihapus pemiliknya hanya berisi kolom non-pribadi.
const batasEkspor = limiter(10, 10 * 60e3);
const wibTs = (ms) => (ms ? new Date(Number(ms) + 7 * 3600e3).toISOString().slice(0, 16).replace("T", " ") : ""); // waktu WIB, mudah diurutkan di Excel
const hpLokal = (hp) => { const m = /^\+62(8\d{8,11})$/.exec(hp || ""); return m ? ("0" + m[1]).replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3") : hp || ""; }; // +628123456789 -> 0812-3456-789 (tetap teks di Excel)
const LABEL_STATUS = { aktif: "Aktif", "tidak aktif": "Tidak Aktif", "dalam perjalanan": "Dalam Perjalanan" };
const LABEL_VERIF = { diterima: "Diterima", menunggu: "Menunggu verifikasi", ditolak: "Ditolak" };
const KOLOM_CSV = [
  ["Nama / Lembaga", (r) => r.nama], ["Jenis", (r) => r.jenis], ["Nama Lengkap", (r) => r.namaLengkap], ["Email", (r) => r.email], ["Nomor HP", (r) => hpLokal(r.hp)],
  ["Jenis Kelamin", (r) => r.jenisKelamin], ["Tempat Lahir", (r) => r.tempatLahir], ["Tanggal Lahir", (r) => r.tanggalLahir], ["Usia", (r) => (r.tanggalLahir ? umur(r.tanggalLahir) : "")],
  ["Pekerjaan", (r) => r.pekerjaan], ["Cluster Kebencanaan", (r) => r.keahlian], ["Detail Cluster Kebencanaan", (r) => r.keahlianDetail], ["Pengalaman Terakhir", (r) => r.pengalaman],
  ["Cluster pada Pengalaman", (r) => r.pengalamanBidang], ["Ketersediaan Waktu", (r) => (r.ketersediaan ? r.ketersediaan.split(",").join(", ") : "")],
  ["Kontak Darurat (Nama)", (r) => r.kontakNama], ["Kontak Darurat (Hubungan)", (r) => r.kontakHubungan], ["Kontak Darurat (HP)", (r) => hpLokal(r.kontakHp)],
  ["Provinsi", (r) => r.provinsi], ["Kabupaten/Kota", (r) => r.kabupaten], ["Kecamatan", (r) => r.kecamatan], ["Desa/Kelurahan", (r) => r.desa], ["Alamat Lengkap", (r) => r.alamat],
  ["Lokasi Tugas", (r) => r.lokasi], ["Status Kehadiran", (r) => LABEL_STATUS[r.status] || r.status], ["Sedang Bertugas", (r) => (r.tugasTs && r.lokasi ? "Ya" : "Tidak")],
  ["Mulai Bertugas (WIB)", (r) => wibTs(r.mulai)], ["Tidak Aktif Sejak (WIB)", (r) => wibTs(r.berhenti)],
  ["Status Verifikasi", (r) => LABEL_VERIF[r.verifikasi] || r.verifikasi], ["Alasan Penolakan", (r) => r.alasanTolak], ["Terdaftar (WIB)", (r) => wibTs(r.createdAt)], ["Diajukan Ulang (WIB)", (r) => wibTs(r.diperbaruiTs)],
  ["Data Pribadi Dihapus", (r) => (r.dihapusTs ? "Ya" : "")],
];
// Satu sel CSV: diberi tanda kutip bila perlu, dan diawali ' bila berawalan = + - @ (tab/CR) supaya tidak dibaca sebagai RUMUS oleh Excel/Sheets (CSV injection dari isian pendaftar)
function selCsv(v, pemisah) {
  let t = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /["\r\n]/.test(t) || t.includes(pemisah) || /^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
// Jumlah pendaftar yang menunggu verifikasi (untuk lencana merah di menu Relawan & Lembaga). Yang sudah ditolak tidak dihitung.
router.get("/relawan/jumlah-menunggu", wajibAdmin, h(async (req, res) => {
  const [r] = await q("SELECT COUNT(*) AS n FROM relawan WHERE verifikasi = 'menunggu'");
  res.json({ count: Number(r?.n) || 0 });
}));

router.get("/relawan/ekspor", wajibAdmin, batasEkspor, h(async (req, res) => {
  const pendaftar = req.query.kelompok === "pendaftar";
  const pemisah = req.query.pemisah === "titik-koma" ? ";" : ",";
  const rows = await q(`SELECT r.nama, r.jenis, r.keahlian, r.lokasi, r.status, r.provinsi, r.kabupaten, r.kecamatan, r.desa, r.alamat, r.verifikasi, r.alasan_tolak AS alasanTolak,
      r.created_at AS createdAt, r.diperbarui_at AS diperbaruiTs, r.tugas_dikonfirmasi AS tugasTs, r.mulai_bertugas AS mulai, r.tidak_aktif_sejak AS berhenti, r.data_dihapus_at AS dihapusTs,
      r.keahlian_detail AS keahlianDetail, r.pengalaman, r.pengalaman_bidang AS pengalamanBidang, r.pekerjaan, COALESCE(r.tempat_lahir, u.tempat_lahir) AS tempatLahir, r.ketersediaan,
      r.kontak_darurat_nama AS kontakNama, r.kontak_darurat_hp AS kontakHp, r.kontak_darurat_hubungan AS kontakHubungan,
      COALESCE(r.email, u.email) AS email, COALESCE(r.nama_lengkap, u.nama_lengkap) AS namaLengkap, COALESCE(r.jenis_kelamin, u.jenis_kelamin) AS jenisKelamin,
      COALESCE(r.hp, u.hp) AS hp, COALESCE(r.tanggal_lahir, u.tanggal_lahir) AS tanggalLahir
    FROM relawan r LEFT JOIN users u ON u.id = r.user_id WHERE ${pendaftar ? "r.verifikasi IN ('menunggu', 'ditolak')" : "r.verifikasi = 'diterima'"} ORDER BY r.created_at, r.id`);
  const baris = [KOLOM_CSV.map(([judul]) => selCsv(judul, pemisah)).join(pemisah), ...rows.map((r) => KOLOM_CSV.map(([, f]) => selCsv(f(r), pemisah)).join(pemisah))];
  const tgl = wibTs(Date.now()).slice(0, 10);
  await catat(req.user, req, "ekspor_relawan", pendaftar ? "pendaftar" : "diterima", `Mengunduh CSV ${rows.length} baris (tanpa foto dan surat)`);
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${pendaftar ? "pendaftar-relawan" : "relawan-lembaga"}-${tgl}.csv"`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Jumlah-Baris": String(rows.length),
  });
  res.send("\uFEFF" + baris.join("\r\n") + "\r\n"); // BOM supaya Excel membaca UTF-8 (nama dengan huruf khusus tidak rusak)
}));

// Data pendaftaran milik sendiri untuk mengisi ulang formulir. Hanya untuk pendaftar yang DITOLAK admin (yang berhak memperbaiki pendaftarannya).
router.get("/relawan/saya/data", wajibLogin, h(async (req, res) => {
  const [r] = await q(`SELECT id, nama, jenis, keahlian, lokasi, email, nama_lengkap AS namaLengkap, jenis_kelamin AS jenisKelamin, hp, tanggal_lahir AS tanggalLahir, tempat_lahir AS tempatLahir,
    pekerjaan, keahlian_detail AS keahlianDetail, pengalaman, pengalaman_bidang AS pengalamanBidang, ketersediaan, kontak_darurat_nama AS kontakNama, kontak_darurat_hp AS kontakHp,
    kontak_darurat_hubungan AS kontakHubungan, provinsi, kabupaten, kecamatan, desa, alamat, verifikasi, alasan_tolak AS alasanTolak FROM relawan WHERE user_id = ?`, [req.user.id]);
  if (!r) return res.status(404).json({ error: "Anda belum terdaftar sebagai relawan atau lembaga." });
  if (r.verifikasi !== "ditolak") return res.status(400).json({ error: "Pendaftaran hanya dapat diperbaiki setelah ditolak admin." });
  // url: alamat unduhan milik sendiri (rute foto/surat mengizinkan pemilik), supaya formulir perbaikan bisa menampilkan foto dan surat yang sudah tersimpan
  const surat = (await q("SELECT jenis, nama_file AS nama, tipe FROM relawan_surat WHERE relawan_id = ?", [r.id])).map((x) => ({ ...x, url: `/api/relawan/${r.id}/surat/${x.jenis}` }));
  const adaFoto = (await q("SELECT 1 FROM relawan_foto WHERE relawan_id = ?", [r.id])).length > 0;
  res.json({ ...r, id: undefined, verifikasi: undefined, surat, adaFoto, fotoUrl: adaFoto ? `/api/relawan/${r.id}/foto` : null });
}));

// Pendaftar yang DITOLAK memperbaiki datanya dan mengirim ulang: status kembali "menunggu" untuk diperiksa admin lagi.
// Isian diperiksa dengan aturan yang sama seperti pendaftaran baru. Foto dan surat yang sudah tersimpan boleh tidak diunggah lagi.
router.put("/relawan/saya", wajibLogin, batasDaftar, h(async (req, res) => {
  if (req.user.role === "admin") return res.status(403).json({ error: "Admin tidak dapat mendaftar sebagai relawan." });
  const [r] = await q("SELECT id, nama, verifikasi FROM relawan WHERE user_id = ?", [req.user.id]);
  if (!r) return res.status(404).json({ error: "Anda belum terdaftar sebagai relawan atau lembaga." });
  if (r.verifikasi !== "ditolak") return res.status(400).json({ error: "Pendaftaran hanya dapat diperbaiki setelah ditolak admin." });
  const ada = {
    foto: (await q("SELECT 1 FROM relawan_foto WHERE relawan_id = ?", [r.id])).length > 0,
    surat: (await q("SELECT jenis FROM relawan_surat WHERE relawan_id = ?", [r.id])).map((x) => x.jenis),
  };
  const p = periksaPendaftaran(req.body || {}, ada);
  if (p.err) return res.status(400).json({ error: p.err });
  const d = p.d, now = Date.now();
  const ok = await tx(async (c) => {
    const [hasil] = await c.query("UPDATE relawan SET ? WHERE id = ? AND verifikasi = 'ditolak'", [{
      nama: d.nama, jenis: d.jenis, keahlian: d.keahlian, lokasi: d.lokasi || null, provinsi: d.provinsi, kabupaten: d.kabupaten, kecamatan: d.kecamatan, desa: d.desa || null, alamat: d.alamat,
      email: d.email, nama_lengkap: d.namaLengkap, jenis_kelamin: d.jenisKelamin, hp: d.hp, tanggal_lahir: d.tanggalLahir, persetujuan: 1,
      keahlian_detail: d.keahlianDetail, pengalaman: d.pengalaman, pengalaman_bidang: d.pengalamanBidang, ketersediaan: d.waktu, tempat_lahir: d.tempatLahir, pekerjaan: d.pekerjaan,
      kontak_darurat_nama: d.kontakNama, kontak_darurat_hp: d.kontakHp, kontak_darurat_hubungan: d.kontakHubungan,
      verifikasi: "menunggu", diperbarui_at: now, // alasan_tolak sengaja dibiarkan: admin masih bisa melihat alasan penolakan sebelumnya
    }, r.id]);
    if (!hasil.affectedRows) return false; // status berubah di tengah jalan (mis. admin baru saja menerima)
    if (d.foto) await c.execute("INSERT INTO relawan_foto (relawan_id, foto) VALUES (?, ?) ON DUPLICATE KEY UPDATE foto = VALUES(foto)", [r.id, d.foto]);
    await c.query("DELETE FROM relawan_surat WHERE relawan_id = ? AND jenis NOT IN (?)", [r.id, d.suratWajib]); // surat milik jenis pendaftar yang lama (bila jenis diganti)
    for (const k of d.suratWajib) if (d.surat[k]) await c.execute(
      "INSERT INTO relawan_surat (relawan_id, jenis, nama_file, tipe, ukuran, isi, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE nama_file = VALUES(nama_file), tipe = VALUES(tipe), ukuran = VALUES(ukuran), isi = VALUES(isi), created_at = VALUES(created_at)",
      [r.id, k, d.surat[k].nama, d.surat[k].tipe, d.surat[k].buf.length, d.surat[k].buf, now]);
    return true;
  });
  if (!ok) return res.status(409).json({ error: "Status pendaftaran Anda baru saja berubah. Muat ulang halaman." });
  await catat(req.user, req, "perbarui_pendaftaran", r.id, `${d.nama} memperbaiki pendaftaran dan mengirim ulang untuk diverifikasi`);
  res.json({ ok: true, user: aman({ ...req.user, relawan: 1 }) });
}));

// Admin menerima pendaftar: pindah ke Daftar Relawan & Lembaga, pendaftar menerima notifikasi. Boleh juga untuk yang sebelumnya ditolak (admin berubah pikiran).
router.post("/relawan/:id/terima", wajibAdmin, h(async (req, res) => {
  const [r] = await q("SELECT id, user_id AS userId, nama, verifikasi, data_dihapus_at AS dihapusTs FROM relawan WHERE id = ?", [req.params.id]);
  if (!r) return res.status(404).json({ error: "Data tidak ditemukan." });
  if (r.dihapusTs) return res.status(400).json({ error: "Data pribadi pendaftar ini sudah dihapus oleh yang bersangkutan." });
  if (r.verifikasi === "diterima") return res.status(400).json({ error: "Pendaftar ini sudah diterima." });
  const ok = await tx(async (c) => {
    const [hasil] = await c.query("UPDATE relawan SET verifikasi = 'diterima', verifikasi_at = ? WHERE id = ? AND verifikasi <> 'diterima'", [Date.now(), r.id]);
    if (!hasil.affectedRows) return false;
    if (r.userId) await c.query("INSERT INTO notif_pribadi (user_id, jenis, judul, isi, ts) VALUES (?, 'relawan_diterima', ?, ?, ?)",
      [r.userId, "Pendaftaran relawan diterima", "Pendaftaran Anda diterima admin. Anda sekarang tampil di daftar Relawan & Lembaga dan dapat mengubah status sendiri di halaman Relawan & Lembaga. Lokasi tugas akan ditetapkan dan dikonfirmasi admin.\n\nAnda kini juga dapat bergabung ke Komunitas WhatsApp Relawan GMLS: tekan tombol Join Whatsapp Community di bawah ini, atau kapan saja di halaman Relawan & Lembaga.", Date.now()]);
    return true;
  });
  if (!ok) return res.status(409).json({ error: "Data baru saja berubah. Muat ulang halaman lalu coba lagi." });
  await catat(req.user, req, "terima_relawan", r.id, `${r.nama}: pendaftaran diterima (sebelumnya ${r.verifikasi})`);
  res.json({ ok: true });
}));

// Admin menolak pendaftar yang masih menunggu. Baris TIDAK dihapus: tetap di tabel Pendaftar Relawan Baru sebagai catatan siapa yang ditolak.
// Alasan wajib dan dikirim ke pendaftar sebagai notifikasi supaya ia tahu apa yang perlu diperbaiki.
router.post("/relawan/:id/tolak", wajibAdmin, h(async (req, res) => {
  const alasan = rapi(req.body?.alasan);
  if (alasan.length < 3) return res.status(400).json({ error: "Alasan penolakan wajib diisi (minimal 3 karakter)." });
  if (alasan.length > 300) return res.status(400).json({ error: "Alasan penolakan terlalu panjang (maks. 300 karakter)." });
  const [r] = await q("SELECT id, user_id AS userId, nama, verifikasi, data_dihapus_at AS dihapusTs FROM relawan WHERE id = ?", [req.params.id]);
  if (!r) return res.status(404).json({ error: "Data tidak ditemukan." });
  if (r.dihapusTs) return res.status(400).json({ error: "Data pribadi pendaftar ini sudah dihapus oleh yang bersangkutan." });
  if (r.verifikasi !== "menunggu") return res.status(400).json({ error: r.verifikasi === "ditolak" ? "Pendaftar ini sudah ditolak." : "Pendaftar ini sudah diterima dan tidak bisa ditolak. Gunakan tombol Hapus di Daftar Relawan & Lembaga bila perlu." });
  const ok = await tx(async (c) => {
    const [hasil] = await c.query("UPDATE relawan SET verifikasi = 'ditolak', verifikasi_at = ?, alasan_tolak = ? WHERE id = ? AND verifikasi = 'menunggu'", [Date.now(), alasan, r.id]);
    if (!hasil.affectedRows) return false;
    if (r.userId) await c.query("INSERT INTO notif_pribadi (user_id, jenis, judul, isi, ts) VALUES (?, 'verifikasi_relawan', ?, ?, ?)",
      [r.userId, "Pendaftaran relawan belum dapat diterima", `Alasan: ${alasan}\nAnda dapat memperbaiki data pendaftaran di halaman Relawan & Lembaga, lalu mengirimkannya kembali.`, Date.now()]);
    return true;
  });
  if (!ok) return res.status(409).json({ error: "Data baru saja berubah. Muat ulang halaman lalu coba lagi." });
  await catat(req.user, req, "tolak_relawan", r.id, `${r.nama}: pendaftaran ditolak. Alasan: ${alasan}`);
  res.json({ ok: true });
}));

// Penugasan saya: lokasi tugas dan apakah sudah dikonfirmasi admin (Sedang bertugas) atau belum (Ready)
router.get("/relawan/saya", wajibLogin, h(async (req, res) => {
  const [r] = await q("SELECT lokasi, status, tugas_dikonfirmasi AS tugasTs, verifikasi, alasan_tolak AS alasanTolak FROM relawan WHERE user_id = ?", [req.user.id]);
  if (!r) return res.status(404).json({ error: "Anda belum terdaftar sebagai relawan atau lembaga." });
  res.json({ lokasi: r.lokasi, status: r.status, bertugas: !!r.tugasTs && !!r.lokasi, tugasTs: r.tugasTs ? Number(r.tugasTs) : null, verifikasi: r.verifikasi, alasanTolak: r.verifikasi === "ditolak" ? r.alasanTolak : null });
}));

// Relawan mengubah status (Aktif / Tidak Aktif / Dalam Perjalanan) miliknya sendiri. Admin tetap boleh mengubahnya lewat tabel.
// Tercatat di Log Aktivitas. (Harus didaftarkan sebelum rute /relawan/:id agar kata "saya" tidak dibaca sebagai id.)
router.patch("/relawan/saya/status", wajibLogin, batasStatus, h(async (req, res) => {
  if (req.user.role === "admin") return res.status(403).json({ error: "Admin mengubah status relawan lewat tabel." });
  const s = rapi(req.body?.status).toLowerCase();
  if (!STATUS.includes(s)) return res.status(400).json({ error: "Status tidak valid." });
  const [r] = await q("SELECT id, nama, status, mulai_bertugas AS mulai, verifikasi FROM relawan WHERE user_id = ?", [req.user.id]);
  if (!r) return res.status(404).json({ error: "Anda belum terdaftar sebagai relawan atau lembaga." });
  if (r.verifikasi !== "diterima") return res.status(403).json({ error: "Pendaftaran Anda belum diterima admin, jadi status belum bisa diubah." });
  if (r.status === s) return res.status(400).json({ error: "Status Anda sudah " + s + "." });
  await q("UPDATE relawan SET ? WHERE id = ?", [{ status: s, ...riwayatStatus(r, s) }, r.id]);
  await catat(req.user, req, "ubah_status_sendiri", r.id, `${r.nama}: ${r.status} -> ${s}`);
  res.json({ ok: true, status: s });
}));

// Relawan menandai tugasnya selesai: status otomatis Tidak aktif (tanggalnya tercatat: lama bertugas dan sejak kapan tidak aktif), lokasi tugas dikosongkan. Tercatat di Log Aktivitas.
router.post("/relawan/saya/selesai-tugas", wajibLogin, h(async (req, res) => {
  const [r] = await q("SELECT id, nama, lokasi, status, mulai_bertugas AS mulai, tugas_dikonfirmasi AS tugasTs, verifikasi FROM relawan WHERE user_id = ?", [req.user.id]);
  if (!r) return res.status(404).json({ error: "Anda belum terdaftar sebagai relawan atau lembaga." });
  if (r.verifikasi !== "diterima") return res.status(403).json({ error: "Pendaftaran Anda belum diterima admin." });
  if (!r.tugasTs) return res.status(400).json({ error: "Anda sedang tidak bertugas." });
  const now = Date.now();
  const hasil = await q("UPDATE relawan SET ? WHERE id = ? AND tugas_dikonfirmasi IS NOT NULL", [{ lokasi: null, tugas_dikonfirmasi: null, status: "tidak aktif", mulai_bertugas: r.mulai || r.tugasTs || now, tidak_aktif_sejak: now }, r.id]);
  if (!hasil.affectedRows) return res.status(400).json({ error: "Anda sedang tidak bertugas." }); // sudah diakhiri (mis. klik ganda atau admin lebih dulu)
  await catat(req.user, req, "selesai_tugas", r.id, `${r.nama} menandai tugas di ${r.lokasi || "(lokasi kosong)"} selesai; status ${r.status} -> tidak aktif`);
  res.json({ ok: true });
}));

// "Hapus data saya": hanya data sensitif yang dihapus (identitas, kontak, alamat, kontak darurat, pengalaman, foto, surat).
// Baris di tabel Relawan & Lembaga TETAP ada sebagai riwayat: nama, jenis, cluster kebencanaan, lokasi tugas, status (dipaksa Tidak aktif), dan tanggalnya.
// Baris dilepas dari akun (user_id NULL) sehingga orangnya dapat mendaftar lagi. Akun login dan laporannya tetap ada.
// (Harus didaftarkan sebelum rute /relawan/:id agar kata "saya" tidak dibaca sebagai id.)
router.delete("/relawan/saya", wajibLogin, h(async (req, res) => {
  const [r] = await q("SELECT id, nama, status, mulai_bertugas AS mulai, verifikasi FROM relawan WHERE user_id = ?", [req.user.id]);
  if (!r) return res.status(404).json({ error: "Anda belum terdaftar sebagai relawan atau lembaga." });
  // Pendaftar yang belum pernah diterima (menunggu/ditolak) belum punya riwayat bertugas: barisnya dihapus seluruhnya (foto dan surat ikut terhapus)
  if (r.verifikasi !== "diterima") {
    await q("DELETE FROM relawan WHERE id = ?", [r.id]);
    fs.rm(fotoLama(req.user.id), { force: true }, () => {});
    await catat(req.user, req, "hapus_data_sendiri", r.id, `${r.nama} menghapus seluruh data pendaftarannya (status verifikasi: ${r.verifikasi}); baris dihapus`);
    return res.json({ ok: true, user: aman({ ...req.user, relawan: 0 }) });
  }
  const now = Date.now();
  await tx(async (c) => {
    await c.query("DELETE FROM relawan_foto WHERE relawan_id = ?", [r.id]);
    await c.query("DELETE FROM relawan_surat WHERE relawan_id = ?", [r.id]);
    await c.query("UPDATE relawan SET ? WHERE id = ?", [{
      user_id: null, email: null, nama_lengkap: null, jenis_kelamin: null, hp: null, tanggal_lahir: null, tempat_lahir: null, pekerjaan: null,
      provinsi: "", kabupaten: "", kecamatan: "", desa: null, alamat: "",
      keahlian_detail: null, pengalaman: null, pengalaman_bidang: null, ketersediaan: null,
      kontak_darurat_nama: null, kontak_darurat_hp: null, kontak_darurat_hubungan: null,
      tugas_dikonfirmasi: null, status: "tidak aktif", tidak_aktif_sejak: now, data_dihapus_at: now,
    }, r.id]);
  });
  fs.rm(fotoLama(req.user.id), { force: true }, () => {});
  await catat(req.user, req, "hapus_data_sendiri", r.id, `${r.nama} menghapus data sensitifnya; baris tabel tetap, status ${r.status} -> tidak aktif`);
  res.json({ ok: true, user: aman({ ...req.user, relawan: 0 }) });
}));

// Hanya admin yang boleh mengubah status dan lokasi tugas
router.patch("/relawan/:id", wajibAdmin, h(async (req, res) => {
  const [r] = await q("SELECT id, user_id AS userId, nama, status, lokasi, mulai_bertugas AS mulai, data_dihapus_at AS dihapusTs, verifikasi FROM relawan WHERE id = ?", [req.params.id]);
  if (!r) return res.status(404).json({ error: "Data tidak ditemukan." });
  if (r.verifikasi !== "diterima") return res.status(400).json({ error: "Pendaftar ini belum diterima. Terima dulu di tabel Pendaftar Relawan Baru." });
  if (r.dihapusTs) return res.status(400).json({ error: "Data pribadi relawan ini sudah dihapus oleh yang bersangkutan. Barisnya hanya tersisa sebagai riwayat dan tidak bisa diubah." });
  const b = req.body || {}, set = {};
  if ("status" in b) {
    const s = rapi(b.status).toLowerCase();
    if (!STATUS.includes(s)) return res.status(400).json({ error: "Status tidak valid." });
    set.status = s;
    if (s !== r.status) Object.assign(set, riwayatStatus(r, s));
  }
  if ("lokasi" in b) {
    const l = rapi(b.lokasi);
    if (l.length > 60 || (l && !HURUF.test(l))) return res.status(400).json({ error: "Lokasi tugas hanya boleh berisi huruf (maks. 60)." });
    set.lokasi = l || null;
    if (!l) set.tugas_dikonfirmasi = null; // tanpa lokasi tidak bisa berstatus Sedang bertugas: kembali Ready
  }
  // Pemindahan lokasi tugas wajib disertai alasan; alasan ini dikirim ke relawan sebagai notifikasi.
  // Bila lokasinya tadinya KOSONG (relawan belum mengisi), ini penugasan pertama, bukan pemindahan: tidak perlu alasan.
  const lokasiBerubah = "lokasi" in set && (set.lokasi || "") !== (r.lokasi || "");
  const penugasanBaru = lokasiBerubah && !r.lokasi && !!set.lokasi;
  let alasan = "";
  if (lokasiBerubah && !penugasanBaru) {
    alasan = rapi(b.alasan);
    if (alasan.length < 3) return res.status(400).json({ error: "Alasan pemindahan lokasi tugas wajib diisi." });
    if (alasan.length > 300) return res.status(400).json({ error: "Alasan pemindahan terlalu panjang (maks. 300 karakter)." });
  }
  if (Object.keys(set).length) {
    if (lokasiBerubah && r.userId) {
      const dari = r.lokasi || "(belum ditentukan)", ke = set.lokasi || "(dikosongkan)";
      const [judulNotif, isiNotif] = penugasanBaru
        ? ["Lokasi tugas ditetapkan", `Admin menetapkan lokasi tugas Anda di ${ke}.\nAnda tercatat Ready sampai admin mengonfirmasi penugasan ini.`]
        : ["Lokasi tugas diubah", `Lokasi tugas anda dirubah dari ${dari} menjadi ${ke}.\nAlasan pemindahan lokasi tugas: ${alasan}`];
      await tx(async (c) => {
        await c.query("UPDATE relawan SET ? WHERE id = ?", [set, r.id]);
        await c.query("INSERT INTO notif_pribadi (user_id, jenis, judul, isi, ts) VALUES (?, 'lokasi_tugas', ?, ?, ?)",
          [r.userId, judulNotif, isiNotif, Date.now()]);
      });
    } else await q("UPDATE relawan SET ? WHERE id = ?", [set, r.id]);
    if ("status" in set && set.status !== r.status) await catat(req.user, req, "ubah_status", r.id, `${r.nama}: ${r.status} -> ${set.status}`);
    if ("lokasi" in set && (set.lokasi || "") !== (r.lokasi || "")) await catat(req.user, req, penugasanBaru ? "tetapkan_lokasi" : "ubah_lokasi", r.id, (penugasanBaru ? `${r.nama}: lokasi tugas ditetapkan di ${set.lokasi} (sebelumnya kosong)` : `${r.nama}: ${r.lokasi || "(kosong)"} -> ${set.lokasi || "(kosong)"}. Alasan: ${alasan}`).slice(0, 255));
  }
  res.json({ ok: true });
}));

// Admin mengonfirmasi lokasi tugas: relawan berstatus Sedang bertugas, status kehadirannya otomatis menjadi Dalam Perjalanan, dan ia menerima notifikasi.
// (Memindahkan lokasi relawan yang sudah bertugas tidak membatalkan konfirmasi; mengosongkan lokasi membatalkannya.)
router.post("/relawan/:id/konfirmasi-tugas", wajibAdmin, h(async (req, res) => {
  const [r] = await q("SELECT id, user_id AS userId, nama, lokasi, status, tugas_dikonfirmasi AS tugasTs, data_dihapus_at AS dihapusTs, verifikasi FROM relawan WHERE id = ?", [req.params.id]);
  if (!r) return res.status(404).json({ error: "Data tidak ditemukan." });
  if (r.verifikasi !== "diterima") return res.status(400).json({ error: "Pendaftar ini belum diterima. Terima dulu di tabel Pendaftar Relawan Baru." });
  if (r.dihapusTs) return res.status(400).json({ error: "Data pribadi relawan ini sudah dihapus; tugas tidak bisa dikonfirmasi." });
  if (!r.lokasi) return res.status(400).json({ error: "Isi lokasi tugas terlebih dahulu sebelum mengonfirmasi." });
  if (r.tugasTs) return res.status(400).json({ error: "Lokasi tugas ini sudah dikonfirmasi." });
  const ok = await tx(async (c) => {
    const [hasil] = await c.query("UPDATE relawan SET tugas_dikonfirmasi = ?, status = 'dalam perjalanan', mulai_bertugas = COALESCE(mulai_bertugas, ?), tidak_aktif_sejak = NULL WHERE id = ? AND tugas_dikonfirmasi IS NULL AND lokasi IS NOT NULL", [Date.now(), Date.now(), r.id]);
    if (!hasil.affectedRows) return false; // admin lain sudah mengonfirmasi, atau lokasi baru saja dikosongkan
    await c.query("INSERT INTO notif_pribadi (user_id, jenis, judul, isi, ts) VALUES (?, 'tugas_konfirmasi', ?, ?, ?)",
      [r.userId, "Lokasi tugas dikonfirmasi", `Lokasi tugas anda di ${r.lokasi} telah dikonfirmasi oleh admin. Status anda sekarang: Sedang bertugas, dan status kehadiran anda otomatis menjadi Dalam Perjalanan.`, Date.now()]);
    return true;
  });
  if (!ok) return res.status(409).json({ error: "Data baru saja berubah. Muat ulang halaman lalu coba lagi." });
  await catat(req.user, req, "konfirmasi_tugas", r.id, `${r.nama}: ${r.lokasi}; status ${r.status} -> dalam perjalanan`);
  res.json({ ok: true });
}));

// Admin menghapus relawan dari daftar: hanya profil relawan (dan foto). Akun login dan laporan orang itu tetap ada.
router.delete("/relawan/:id", wajibAdmin, h(async (req, res) => {
  const [r] = await q("SELECT id, user_id AS userId, nama FROM relawan WHERE id = ?", [req.params.id]);
  if (!r) return res.status(404).json({ error: "Data tidak ditemukan." });
  await q("DELETE FROM relawan WHERE id = ?", [r.id]);
  if (r.userId) fs.rm(fotoLama(r.userId), { force: true }, () => {});
  await catat(req.user, req, "hapus_relawan", r.id, r.nama);
  res.json({ ok: true });
}));

// Foto profil: hanya admin (atau pemilik profil itu sendiri) yang boleh melihat
router.get("/relawan/:id/foto", wajibLogin, h(async (req, res) => {
  const [f] = await q("SELECT r.user_id AS userId, r.nama, f.foto FROM relawan r JOIN relawan_foto f ON f.relawan_id = r.id WHERE r.id = ?", [req.params.id]);
  const admin = req.user.role === "admin";
  if (!f || (!admin && req.user.id !== f.userId)) return res.status(404).json({ error: "Foto tidak ditemukan." });
  if (admin) await catatLihat(req.user, req, "lihat_foto", req.params.id, f.nama);
  res.set({ "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" });
  res.end(f.foto);
}));

// Surat pendaftaran: hanya admin (atau pemilik profil itu sendiri) yang boleh mengunduh
router.get("/relawan/:id/surat/:jenis", wajibLogin, h(async (req, res) => {
  const [f] = await q("SELECT r.user_id AS userId, r.nama, s.nama_file AS berkas, s.tipe, s.isi FROM relawan r JOIN relawan_surat s ON s.relawan_id = r.id WHERE r.id = ? AND s.jenis = ?", [req.params.id, req.params.jenis]);
  const admin = req.user.role === "admin";
  if (!f || (!admin && req.user.id !== f.userId)) return res.status(404).json({ error: "Surat tidak ditemukan." });
  if (admin) await catatLihat(req.user, req, "lihat_surat", `${req.params.id}/${req.params.jenis}`, f.nama);
  res.set({
    "Content-Type": f.tipe === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.berkas)}`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  });
  res.end(f.isi);
}));

// ---- Template PDF Surat Pernyataan Relawan (publik boleh membaca karena PDF diisi di browser pendaftar; hanya admin yang boleh mengganti) ----
const K_TEMPLATE = "surat_template", K_PDF = "surat_template_pdf";
async function bacaSuratTemplate() {
  const rows = await q("SELECT kunci, nilai, diubah_at AS diubahAt, diubah_oleh AS diubahOleh FROM pengaturan WHERE kunci IN (?, ?)", [K_TEMPLATE, K_PDF]);
  const conf = rows.find((r) => r.kunci === K_TEMPLATE), pdf = rows.find((r) => r.kunci === K_PDF);
  const dasar = { fields: suratTemplate.FIELDS, batasPdf: suratTemplate.MAKS_PDF };
  if (conf) { try { const p = suratTemplate.periksa(JSON.parse(conf.nilai)); if (p.ok) return { ...dasar, ...p.data, bawaan: false, pdfKustom: !!pdf, diubahAt: Number(conf.diubahAt), diubahOleh: conf.diubahOleh || null }; } catch { /* isi rusak: pakai bawaan */ } }
  return { ...dasar, ...suratTemplate.BAWAAN, bawaan: true, pdfKustom: false, diubahAt: null, diubahOleh: null };
}
router.get("/surat-template", h(async (req, res) => { res.set("Cache-Control", "no-store"); res.json(await bacaSuratTemplate()); }));
router.get("/surat-template/berkas", h(async (req, res) => {
  const [r] = await q("SELECT nilai FROM pengaturan WHERE kunci = ?", [K_PDF]);
  if (!r) return res.status(404).json({ error: "Template belum diganti." });
  res.set({ "Content-Type": "application/pdf", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" });
  res.end(Buffer.from(r.nilai, "base64"));
}));
router.put("/surat-template", wajibAdmin, h(async (req, res) => {
  const p = suratTemplate.periksa(req.body);
  if (!p.ok) return res.status(400).json({ error: p.error });
  const sekarang = Date.now(), oleh = String(req.user.email).slice(0, 120);
  const simpan = (kunci, nilai) => q("INSERT INTO pengaturan (kunci, nilai, diubah_at, diubah_oleh) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE nilai = VALUES(nilai), diubah_at = VALUES(diubah_at), diubah_oleh = VALUES(diubah_oleh)", [kunci, nilai, sekarang, oleh]);
  const baruPdf = req.body.pdf != null;
  if (baruPdf) {
    const f = suratTemplate.periksaPdf(req.body.pdf);
    if (!f.ok) return res.status(400).json({ error: f.error });
    await simpan(K_PDF, f.buf.toString("base64"));
  } else if (!(await bacaSuratTemplate()).pdfKustom && p.data.halaman !== suratTemplate.BAWAAN.halaman) {
    return res.status(400).json({ error: "Unggah file PDF template terlebih dahulu." });
  }
  await simpan(K_TEMPLATE, JSON.stringify(p.data));
  await catat(req.user, req, "ganti_template_surat", null, baruPdf ? `Template PDF surat pernyataan relawan diganti (${p.data.halaman} halaman, ${p.data.penempatan.length} penanda data)` : `Letak data pada template surat pernyataan diubah (${p.data.penempatan.length} penanda)`);
  res.json(await bacaSuratTemplate());
}));
router.delete("/surat-template", wajibAdmin, h(async (req, res) => {
  await q("DELETE FROM pengaturan WHERE kunci IN (?, ?)", [K_TEMPLATE, K_PDF]);
  await catat(req.user, req, "reset_template_surat", null, "Template surat pernyataan relawan dikembalikan ke bawaan");
  res.json(await bacaSuratTemplate());
}));

// ---- Log aktivitas admin (hanya admin; yang terbaru dulu, dimuat bertahap) ----
router.get("/log", wajibAdmin, h(async (req, res) => {
  const sebelum = Number(req.query.sebelum) > 0 ? Number(req.query.sebelum) : Number.MAX_SAFE_INTEGER;
  const rows = await q("SELECT id, ts, admin_email AS admin, aksi, target, rincian, ip FROM log_admin WHERE id < ? ORDER BY id DESC LIMIT 51", [sebelum]);
  res.json({ items: rows.slice(0, 50), lagi: rows.length > 50 });
}));

// ---- Laporan / pengumuman (wajib login: publik atau admin) ----
// Publik -> "Laporan Masyarakat", menunggu persetujuan. Admin -> "Laporan GMLS", langsung tampil.
router.post("/laporan", wajibLogin, batasLapor, h(async (req, res) => {
  const b = req.body || {};
  const admin = req.user.role === "admin";
  const kategori = rapi(b.kategori), lokasi = rapi(b.lokasi), judul = rapi(b.judul), isi = rapiBaris(b.isi);
  const titik = bacaTitik(b);
  const err =
    titik.galat ? "Titik di peta tidak valid. Pilih titik di wilayah Banten / Selat Sunda."
    :
    !KATEGORI.includes(kategori) ? "Pilih kategori."
    : judul.length < 5 || judul.length > 100 ? "Judul harus 5-100 karakter."
    : lokasi.length < 3 || lokasi.length > 80 ? "Lokasi harus 3-80 karakter."
    : isi.length < 10 || isi.length > 1000 ? "Isi harus 10-1000 karakter."
    : null;
  if (err) return res.status(400).json({ error: err });
  const status = admin ? "disetujui" : "menunggu";
  const penting = admin && b.penting === true ? 1 : 0; // hanya admin yang bisa menandai penting; dari akun publik diabaikan
  const idLap = newId("lap-");
  await q("INSERT INTO laporan SET ?", {
    id: idLap, kategori, lokasi, judul, isi, ts: Date.now(),
    sumber: admin ? "Laporan GMLS" : "Laporan Masyarakat", status, penting, user_id: req.user.id,
    lat: titik.ada ? titik.lat : null, lng: titik.ada ? titik.lng : null,
  });
  if (admin) await catat(req.user, req, "terbit_laporan", idLap, penting ? `[PENTING] ${judul}` : judul);
  res.status(201).json({ ok: true, status, penting: !!penting });
}));

// ---- Notifikasi laporan penting untuk pengguna publik (ikon lonceng di samping tombol Keluar) ----
// Isinya Laporan GMLS yang ditandai penting oleh admin dan pesan pribadi untuk pengguna (mis. lokasi tugas diubah) dalam 7 hari terakhir. "baru" = terbit setelah pengguna terakhir membuka notifikasi.
router.get("/notif", wajibLogin, h(async (req, res) => {
  if (req.user.role === "admin") return res.json({ items: [], baru: 0 }); // admin memakai halaman Notifikasi (antrean verifikasi)
  const [u] = await q("SELECT notif_dilihat AS dilihat FROM users WHERE id = ?", [req.user.id]);
  const dilihat = Number(u?.dilihat) || 0;
  const rows = await q("SELECT id, judul, kategori, lokasi, LEFT(isi, 160) AS isi, ts FROM laporan WHERE penting = 1 AND status = 'disetujui' AND ts >= ? ORDER BY ts DESC LIMIT 20", [Date.now() - 7 * 864e5]);
  const laporanItems = rows.map((r) => ({ tipe: "laporan", id: r.id, judul: r.judul, kategori: r.kategori, lokasi: r.lokasi, isi: r.isi, ts: r.ts, baru: r.ts > dilihat }));
  // pesan pribadi dari admin (mis. lokasi tugas diubah), hanya milik pengguna ini
  const pribadi = await q("SELECT id, jenis, judul, isi, ts FROM notif_pribadi WHERE user_id = ? AND ts >= ? ORDER BY ts DESC LIMIT 20", [req.user.id, Date.now() - 7 * 864e5]);
  const pribadiItems = pribadi.map((r) => ({ tipe: "pribadi", id: "p" + r.id, jenis: r.jenis, judul: r.judul, isi: r.isi, ts: Number(r.ts), baru: Number(r.ts) > dilihat }));
  const items = [...laporanItems, ...pribadiItems].sort((a, b) => b.ts - a.ts).slice(0, 30);
  res.json({ items, baru: items.filter((i) => i.baru).length });
}));
// Pengguna membuka daftar notifikasi: tandai sudah dilihat
router.post("/notif/baca", wajibLogin, h(async (req, res) => {
  await q("UPDATE users SET notif_dilihat = ? WHERE id = ?", [Date.now(), req.user.id]);
  res.json({ ok: true });
}));

// Riwayat kiriman milik pengguna yang sedang login
router.get("/laporan/saya", wajibLogin, h(async (req, res) => {
  const items = await q("SELECT id, judul, kategori, lokasi, sumber, ts, status FROM laporan WHERE user_id = ? ORDER BY ts DESC", [req.user.id]);
  res.json({ items });
}));

// ---- Moderasi (admin) ----
// Simpan keputusan untuk berita Google (tabel moderasi); kalau sudah ada, perbarui.
const putusan = (id, status) => {
  const ts = Date.now();
  return q("INSERT INTO moderasi (id, status, ts) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE status = ?, ts = ?", [id, status, ts, status, ts]);
};

// Verifikasi = setujui: item mulai tampil di timeline dengan tanda "Terverifikasi".
router.post("/item/:id/verifikasi", wajibAdmin, h(async (req, res) => {
  const { id } = req.params;
  if (!idValid(id)) return res.status(400).json({ error: "ID tidak valid." });
  let nama = "Berita Google";
  if (id.startsWith("lap-")) {
    const [l] = await q("SELECT judul FROM laporan WHERE id = ?", [id]);
    if (!l) return res.status(404).json({ error: "Laporan tidak ditemukan." });
    nama = l.judul;
    await q("UPDATE laporan SET status = 'disetujui' WHERE id = ?", [id]);
  } else await putusan(id, "disetujui");
  await catat(req.user, req, "verifikasi", id, nama);
  res.json({ ok: true });
}));

// Hapus: laporan dihapus permanen; berita Google disembunyikan agar tidak muncul lagi.
router.delete("/item/:id", wajibAdmin, h(async (req, res) => {
  const { id } = req.params;
  if (!idValid(id)) return res.status(400).json({ error: "ID tidak valid." });
  let nama = "Berita Google";
  if (id.startsWith("lap-")) {
    const [l] = await q("SELECT judul FROM laporan WHERE id = ?", [id]);
    if (l) nama = l.judul;
    await q("DELETE FROM laporan WHERE id = ?", [id]);
  } else await putusan(id, "dihapus");
  await catat(req.user, req, "hapus_item", id, nama);
  res.json({ ok: true });
}));

// ---- Peta: gempa BMKG + laporan yang sudah disetujui (bertitik) ----
router.get("/peta", h(async (req, res) => {
  const bmkg = await ambilBmkg(); // tidak pernah melempar galat; bila gagal, items kosong + pesan
  const batas = Date.now() - 30 * 864e5;
  const laporan = await q("SELECT id, judul, LEFT(isi, 300) AS isi, kategori, lokasi, sumber, ts, lat, lng, penting FROM laporan WHERE status = 'disetujui' AND lat IS NOT NULL AND lng IS NOT NULL AND ts >= ? ORDER BY ts DESC", [batas]);
  res.json({
    updatedAt: Date.now(), region: REGION, wilayah: WILAYAH, bmkg,
    tile: { // ganti lewat TILE_URL dan TILE_ATTRIBUTION bila memakai penyedia peta lain
      url: process.env.TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution: process.env.TILE_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
    laporan: laporan.map((l) => ({ ...l, penting: !!l.penting })),
  });
}));

router.use((err, req, res, next) => {
  if (err.status !== 400) catatGalat(`${req.method} ${req.path}`, err); // galat database/server dicatat di terminal (ringkas, tanpa isi query/data pribadi)
  if (err.status === 413 || err.type === "entity.too.large") return res.status(413).json({ error: "Data yang dikirim terlalu besar. Foto dan surat jika digabung maksimal sekitar 6 MB. Kecilkan berkasnya lalu coba lagi." });
  res.status(err.status || 500).json({ error: err.status === 400 ? "Data yang dikirim tidak valid." : "Terjadi kesalahan di server." });
});

// ---- Penggabungan data untuk timeline & notifikasi ----
const MS = { "1d": 864e5, "7d": 7 * 864e5, "30d": 30 * 864e5 };
const keItem = (l) => ({
  id: l.id, title: l.judul, isi: l.isi, source: l.sumber, link: null, ts: l.ts,
  kategori: [l.kategori], lokasi: [l.lokasi.toLowerCase()], tipe: "laporan", penting: !!l.penting,
});
// Keputusan admin untuk daftar id berita: Map id -> status
async function keputusan(ids) {
  if (!ids.length) return new Map();
  return new Map((await q("SELECT id, status FROM moderasi WHERE id IN (?)", [ids])).map((r) => [r.id, r.status]));
}

// Timeline publik: hanya item yang sudah disetujui admin (semuanya bertanda Terverifikasi)
async function gabung(data, range) {
  const batas = Date.now() - (MS[range] || MS["7d"]);
  const putus = await keputusan(data.items.map((i) => i.id));
  const berita = data.items.filter((i) => putus.get(i.id) === "disetujui").map((i) => ({ ...i, tipe: "berita", verified: true }));
  const rows = await q("SELECT id, judul, isi, sumber, ts, kategori, lokasi, penting FROM laporan WHERE status = 'disetujui' AND ts >= ?", [batas]);
  const laporan = rows.map((l) => ({ ...keItem(l), verified: true }));
  const items = [...berita, ...laporan].sort((a, b) => b.ts - a.ts);
  return { ...data, items, count: items.length };
}

// Antrean admin: berita Google yang belum diputuskan + laporan yang menunggu
async function antrian(data) {
  const semua = data?.items || [];
  const putus = await keputusan(semua.map((i) => i.id));
  const berita = semua.filter((i) => !putus.has(i.id)).map((i) => ({ ...i, tipe: "berita", verified: false }));
  const rows = await q("SELECT id, judul, isi, sumber, ts, kategori, lokasi, penting FROM laporan WHERE status = 'menunggu'");
  const laporan = rows.map((l) => ({ ...keItem(l), verified: false }));
  const items = [...laporan, ...berita].sort((a, b) => b.ts - a.ts);
  return { count: items.length, items };
}

// Satu laporan untuk halaman baca. Publik hanya boleh melihat yang sudah disetujui; admin boleh melihat yang menunggu juga.
// (user_id pelapor sengaja tidak disertakan.)
async function ambilLaporan(id, adalahAdmin) {
  const [l] = await q("SELECT id, judul, isi, sumber, ts, kategori, lokasi, penting, status, lat, lng FROM laporan WHERE id = ?", [id]);
  if (!l || (l.status !== "disetujui" && !adalahAdmin)) return null;
  return {
    tipe: "laporan", id: l.id, title: l.judul, isi: l.isi, source: l.sumber, ts: Number(l.ts), kategori: [l.kategori], lokasi: [String(l.lokasi).toLowerCase()],
    penting: !!l.penting, verified: l.status === "disetujui", lat: l.lat == null ? null : Number(l.lat), lng: l.lng == null ? null : Number(l.lng),
  };
}
// Keputusan admin untuk satu berita: "disetujui", "dihapus", atau null (belum diputuskan)
async function statusBerita(id) { return (await keputusan([id])).get(id) || null; }

module.exports = { router, gabung, antrian, ambilLaporan, statusBerita };
