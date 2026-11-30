// Logika "Lupa password": membuat token reset, mengirimnya lewat email, dan memakainya untuk mengganti kata sandi.
// Rute HTTP-nya ada di api.js (/api/lupa-password dan /api/reset-password); halamannya public/lupa-password.html dan reset-password.html.
//
// Aturan keamanan:
//  - Token acak 256-bit. Di database hanya hash SHA-256-nya yang disimpan (sama seperti token sesi login); token asli hanya ada di email.
//  - Berlaku BERLAKU_MENIT menit dan SEKALI PAKAI. Meminta tautan baru membatalkan tautan lama.
//  - Setelah berhasil: semua sesi login akun itu dikeluarkan dan semua tautan reset lain dibatalkan.
//  - JEDA_MS: permintaan ulang untuk akun yang sama dalam jeda ini diabaikan (mencegah email dibanjiri oleh orang iseng).
const crypto = require("crypto");
const { q, tx } = require("./db");
const { hashPw } = require("./auth");
const email = require("./email");

const BERLAKU_MENIT = 30;
const JEDA_MS = 2 * 60e3;
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const TOKEN = /^[a-f0-9]{64}$/;

// Bersihkan token kedaluwarsa tiap jam
setInterval(() => { q("DELETE FROM reset_sandi WHERE exp < ?", [Date.now()]).catch(() => {}); }, 3600e3).unref();

// Dipanggil saat seseorang mengisi email di halaman "Lupa password". Jika email terdaftar: buat token dan kirim tautannya.
// Mengembalikan data akun bila email benar-benar dikirim, atau null (email tidak terdaftar / masih dalam jeda).
// PENTING: pemanggil tidak boleh membedakan jawaban untuk dua kasus itu kepada pengguna (agar email yang terdaftar tidak bisa ditebak).
async function mintaReset(emailUser) {
  const [u] = await q("SELECT id, email, nama, role FROM users WHERE email = ?", [emailUser]);
  if (!u) return null;
  const [baru] = await q("SELECT 1 AS ada FROM reset_sandi WHERE user_id = ? AND created_at > ? LIMIT 1", [u.id, Date.now() - JEDA_MS]);
  if (baru) return null;

  const token = crypto.randomBytes(32).toString("hex"), hash = sha(token), sekarang = Date.now();
  await tx(async (c) => {
    await c.query("DELETE FROM reset_sandi WHERE user_id = ?", [u.id]); // tautan lama tidak berlaku lagi
    await c.query("INSERT INTO reset_sandi (token_hash, user_id, exp, created_at) VALUES (?, ?, ?, ?)", [hash, u.id, sekarang + BERLAKU_MENIT * 60e3, sekarang]);
  });
  try {
    await email.kirim({ to: u.email, ...email.emailReset({ nama: u.nama, link: `${email.status().baseUrl}/reset-password?token=${token}`, menit: BERLAKU_MENIT }) });
  } catch (e) {
    await q("DELETE FROM reset_sandi WHERE token_hash = ?", [hash]).catch(() => {}); // gagal kirim: batalkan token agar pengguna bisa langsung mencoba lagi
    throw e;
  }
  return u;
}

// Dipanggil saat pengguna mengirim password baru dari halaman reset. Mengembalikan data akun, atau null bila tautan tidak valid/kedaluwarsa/sudah dipakai.
async function selesaikanReset(token, passwordBaru) {
  if (!TOKEN.test(token)) return null;
  const hash = hashPw(passwordBaru); // dihitung di luar transaksi (scrypt lambat) supaya kunci baris tidak ditahan lama
  const u = await tx(async (c) => {
    // FOR UPDATE: dua permintaan serentak dengan token yang sama tidak bisa sama-sama berhasil
    const [rows] = await c.query(
      "SELECT r.user_id AS id, u.email, u.nama, u.role FROM reset_sandi r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.exp >= ? FOR UPDATE",
      [sha(token), Date.now()]);
    if (!rows.length) return null;
    await c.query("UPDATE users SET hash = ? WHERE id = ?", [hash, rows[0].id]);
    await c.query("DELETE FROM reset_sandi WHERE user_id = ?", [rows[0].id]); // token ini dan semua token lain milik akun ini
    await c.query("DELETE FROM sesi WHERE user_id = ?", [rows[0].id]);        // keluarkan semua perangkat yang sedang login
    return rows[0];
  });
  if (u) email.kirim({ to: u.email, ...email.emailSandiDiubah({ nama: u.nama }) }).catch((e) => console.error("Email pemberitahuan password diubah gagal:", e.message));
  return u;
}

module.exports = { mintaReset, selesaikanReset, BERLAKU_MENIT };
