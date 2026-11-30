// Kata sandi, sesi login (disimpan di database), pembatas permintaan, dan akun admin pertama.
// Data pengguna sendiri ada di MySQL (lihat db.js dan schema.sql).
const path = require("path"), crypto = require("crypto");
const { q, UA } = require("./db");

const FOTO_DIR = path.join(__dirname, "data", "foto"); // hanya untuk membersihkan sisa foto versi lama; foto sekarang disimpan di database
const newId = (prefix) => prefix + crypto.randomBytes(6).toString("hex");

// ---- Kata sandi: di-hash dengan scrypt, tidak pernah disimpan apa adanya ----
function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString("hex") + ":" + crypto.scryptSync(pw, salt, 64).toString("hex");
}
function cekPw(pw, stored) {
  const [salt, hash] = String(stored).split(":");
  const a = crypto.scryptSync(pw, Buffer.from(salt, "hex"), 64), b = Buffer.from(hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- Sesi login (cookie httpOnly; token di-hash sebelum masuk database, sesi bertahan saat server restart) ----
const WEEK = 7 * 864e5;
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const aman = process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "1"; // cookie hanya lewat HTTPS
const atribut = `HttpOnly; SameSite=Lax; Path=/${aman ? "; Secure" : ""}`;
const cookie = (req, name) => {
  const c = (req.headers.cookie || "").split(/;\s*/).find((x) => x.startsWith(name + "="));
  return c ? c.slice(name.length + 1) : null;
};
async function mulaiSesi(res, user) {
  const token = crypto.randomBytes(32).toString("hex");
  await q("INSERT INTO sesi (token_hash, user_id, exp) VALUES (?, ?, ?)", [sha(token), user.id, Date.now() + WEEK]);
  res.setHeader("Set-Cookie", `sid=${token}; ${atribut}; Max-Age=${WEEK / 1000}`);
}
async function akhiriSesi(req, res) {
  const token = cookie(req, "sid");
  if (token) await q("DELETE FROM sesi WHERE token_hash = ?", [sha(token)]);
  res.setHeader("Set-Cookie", `sid=; ${atribut}; Max-Age=0`);
}
async function pakaiUser(req, res, next) {
  req.user = null;
  try {
    const token = cookie(req, "sid");
    if (token) {
      const [u] = await q(`SELECT ${UA} FROM sesi s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.exp >= ?`, [sha(token), Date.now()]);
      req.user = u || null;
    }
    next();
  } catch (err) { next(err); }
}
setInterval(() => { q("DELETE FROM sesi WHERE exp < ?", [Date.now()]).catch(() => {}); }, 3600e3).unref(); // bersihkan sesi kedaluwarsa tiap jam

const wajibLogin = (req, res, next) =>
  req.user ? next() : res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
const wajibAdmin = (req, res, next) =>
  req.user?.role === "admin" ? next() : res.status(403).json({ error: "Hanya admin yang boleh melakukan ini." });

// ---- Pembatas: maks `maks` permintaan per `ms` milidetik untuk tiap alamat IP ----
function limiter(maks, ms) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const recent = (hits.get(req.ip) || []).filter((t) => now - t < ms);
    if (recent.length >= maks) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((recent[0] + ms - now) / 1000)))); // detik sampai permintaan tertua keluar dari jendela
      return res.status(429).json({ error: "Terlalu banyak percobaan. Coba lagi beberapa menit lagi." });
    }
    recent.push(now);
    hits.set(req.ip, recent);
    // Bersihkan IP yang sudah lama tidak muncul, supaya memori tidak terus bertambah (tiap pembatas menyimpan satu daftar per IP)
    if (hits.size > 5000) for (const [ip, t] of hits) if (now - t[t.length - 1] >= ms) hits.delete(ip);
    next();
  };
}

// ---- Akun admin pertama (dibuat sekali saat server pertama jalan) ----
// Tidak ada lagi akun admin bawaan dengan sandi yang bisa ditebak. ADMIN_EMAIL + ADMIN_PASSWORD (min. 12 karakter) diisi di .env.
// Jika tidak diisi (hanya di komputer sendiri, bukan production): dibuat sandi acak yang dicetak SEKALI di terminal.
async function seedAdmin() {
  if ((await q("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1")).length) return;
  const produksi = process.env.NODE_ENV === "production";
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (produksi && (!email || !process.env.ADMIN_PASSWORD))
    throw new Error("Mode production: isi ADMIN_EMAIL dan ADMIN_PASSWORD di file .env sebelum menjalankan pertama kali.");
  if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 12)
    throw new Error("ADMIN_PASSWORD minimal 12 karakter. Perbarui di file .env.");
  const adaPw = !!process.env.ADMIN_PASSWORD;
  const emailAdmin = email || "admin@infohub.local";
  const pw = adaPw ? process.env.ADMIN_PASSWORD : crypto.randomBytes(12).toString("base64url");
  await q("INSERT INTO users SET ?", { id: newId("u-"), email: emailAdmin, hash: hashPw(pw), role: "admin", nama: "Admin", created_at: Date.now() });
  console.log("\n=== AKUN ADMIN DIBUAT ===\n  Email   : " + emailAdmin + (adaPw ? "\n  Sandi   : (sesuai ADMIN_PASSWORD di .env)\n" : "\n  Sandi   : " + pw + "\n  (sandi acak ini hanya tampil sekali. Untuk instalasi sungguhan, isi ADMIN_EMAIL dan ADMIN_PASSWORD di .env sebelum pertama kali menjalankan.)\n"));
}

// Versi lama membuat admin dengan sandi bawaan "jomox". Jika akun admin di database masih memakai sandi itu (atau sandi bawaan lain), beri peringatan keras;
// di production server menolak menyala sampai sandinya diganti (lewat "Lupa password").
const SANDI_BAWAAN = ["jomox", "admin", "password", "12345678"];
async function periksaAdminBawaan() {
  const admins = await q("SELECT email, hash FROM users WHERE role = 'admin'");
  const lemah = admins.filter((a) => SANDI_BAWAAN.some((p) => { try { return cekPw(p, a.hash); } catch { return false; } })).map((a) => a.email);
  if (!lemah.length) return;
  const pesan = `AKUN ADMIN MEMAKAI SANDI BAWAAN YANG MUDAH DITEBAK: ${lemah.join(", ")}. Ganti sekarang lewat halaman "Lupa password".`;
  if (process.env.NODE_ENV === "production") throw new Error(pesan);
  console.warn("\n!!! PERINGATAN KEAMANAN: " + pesan + "\n");
}

// ---- Pembatas per akun: hitung login GAGAL per email (selain pembatas per IP), supaya serangan dari banyak IP tetap tertahan ----
// Hanya percobaan gagal yang dihitung; login berhasil menghapus hitungan. Email yang tidak terdaftar dihitung sama (tidak membocorkan email mana yang ada).
function pembatasGagal(maks, ms) {
  const gagal = new Map(); // kunci -> daftar waktu gagal
  const baru = (k, now) => (gagal.get(k) || []).filter((t) => now - t < ms);
  return {
    terkunci: (k) => baru(k, Date.now()).length >= maks,
    catat(k) {
      const now = Date.now(), l = baru(k, now); l.push(now); gagal.set(k, l);
      if (gagal.size > 20000) for (const [x, t] of gagal) if (now - t[t.length - 1] > ms) gagal.delete(x);
    },
    hapus: (k) => gagal.delete(k),
  };
}

module.exports = { FOTO_DIR, newId, hashPw, cekPw, mulaiSesi, akhiriSesi, pakaiUser, wajibLogin, wajibAdmin, limiter, seedAdmin, periksaAdminBawaan, pembatasGagal };
