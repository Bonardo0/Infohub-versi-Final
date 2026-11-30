// Pengiriman email untuk fitur "Lupa password". Pengaturan dibaca dari file .env (lihat .env.example):
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM, APP_URL
//
// Tiga mode (ditentukan otomatis oleh status()):
//   "smtp"   : SMTP_HOST diisi -> email dikirim sungguhan lewat paket nodemailer.
//   "konsol" : SMTP_HOST kosong dan BUKAN production -> email TIDAK dikirim, isinya (termasuk tautan reset) dicetak di terminal
//              server. Cocok untuk mencoba di komputer sendiri (XAMPP) tanpa menyiapkan SMTP.
//   "mati"   : production tanpa SMTP/APP_URL -> fitur lupa password nonaktif (halamannya menjawab 503).
//
// APP_URL (alamat website, mis. https://infohub.example.id) dipakai untuk membuat tautan di email. Sengaja TIDAK diambil dari
// header Host permintaan, karena header itu bisa dipalsukan penyerang agar tautan reset mengarah ke situs lain.
const env = (k) => (process.env[k] || "").trim();

function status() {
  const prod = process.env.NODE_ENV === "production";
  const url = env("APP_URL").replace(/\/+$/, "");
  const urlOk = /^https?:\/\/[^\s/?#]+$/.test(url); // hanya alamat induk, tanpa folder
  const lokal = `http://localhost:${process.env.PORT || 3000}`;
  if (env("SMTP_HOST")) {
    if (prod && !urlOk) return { mode: "mati", alasan: "APP_URL belum diisi atau salah (contoh: https://situsanda.id)" };
    return { mode: "smtp", baseUrl: urlOk ? url : lokal };
  }
  // Mode konsol mencetak tautan reset (yang memuat token) ke terminal/log. Hanya untuk komputer sendiri: bila APP_URL menunjuk ke alamat sungguhan
  // (berarti ini server sungguhan, mungkin NODE_ENV lupa diisi "production"), token tidak boleh sampai ke log hosting, jadi fitur dinonaktifkan.
  const lokalSaja = !urlOk || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);
  if (!prod && lokalSaja) return { mode: "konsol", baseUrl: urlOk ? url : lokal };
  return { mode: "mati", alasan: prod ? "SMTP_HOST dan APP_URL belum diisi di .env" : "APP_URL bukan alamat lokal tetapi SMTP_HOST kosong (isi SMTP_* atau NODE_ENV=production); tautan reset tidak dicetak ke log demi keamanan" };
}

let transport = null;
function pengirim() {
  if (transport) return transport;
  let nodemailer;
  try { nodemailer = require("nodemailer"); }
  catch { throw new Error('Paket "nodemailer" belum terpasang. Jalankan: npm install'); }
  const port = Number(env("SMTP_PORT")) || 587;
  transport = nodemailer.createTransport({
    host: env("SMTP_HOST"), port,
    secure: env("SMTP_SECURE") === "true" || port === 465, // 465 = TLS langsung; 587 = STARTTLS
    ...(env("SMTP_USER") && { auth: { user: env("SMTP_USER"), pass: process.env.SMTP_PASS ?? "" } }),
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true, // isi email hanya teks yang kita buat sendiri; tidak boleh membaca berkas/URL
  });
  return transport;
}
const dari = () => env("SMTP_FROM") || `Infohub GMLS <${env("SMTP_USER") || "noreply@localhost"}>`;

// Alamat tujuan harus berbentuk sederhana (huruf/angka/. _ % + - lalu @domain). Pola email di pendaftaran sengaja longgar dan meloloskan
// bentuk aneh seperti "a"@b.com(x)c.com, yang pernah membuat penguraian alamat nodemailer menghasilkan penerima yang janggal
// (GHSA-g57g-f23g-4646). Alamat seperti itu tidak akan dikirimi email, apa pun versi nodemailer yang terpasang.
const ALAMAT_AMAN = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}$/;

// Kirim satu email. Melempar galat bila gagal (pemanggil yang memutuskan apa yang dilakukan).
async function kirim({ to, subject, text, html }) {
  const { mode, alasan } = status();
  if (mode === "mati") throw new Error("Pengiriman email nonaktif: " + alasan);
  if (typeof to !== "string" || to.length > 254 || !ALAMAT_AMAN.test(to)) throw new Error("Alamat email tujuan tidak memenuhi format aman, email tidak dikirim.");
  if (mode === "konsol") {
    console.log(`\n=== EMAIL (mode pengembangan, TIDAK dikirim sungguhan) ===\nKe     : ${to}\nSubjek : ${subject}\n\n${text}\n==========================================================\n`);
    return;
  }
  await pengirim().sendMail({ from: dari(), to, subject, text, html });
}

// ---- Isi email ----
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const bingkai = (isi) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#0f2a30;max-width:520px">${isi}<p style="color:#53686d;font-size:13px;margin-top:24px">Infohub &ndash; Siaga Lebak Selatan (GMLS)</p></div>`;

function emailReset({ nama, link, menit }) {
  const text = `Halo ${nama},\n\nKami menerima permintaan untuk membuat password baru bagi akun Anda di Infohub - Siaga Lebak Selatan.\n\nBuka tautan ini untuk membuat password baru (berlaku ${menit} menit, hanya bisa dipakai sekali):\n${link}\n\nJika Anda tidak merasa memintanya, abaikan email ini. Password Anda tidak berubah dan akun Anda tetap aman.\n\nInfohub - Siaga Lebak Selatan (GMLS)`;
  const html = bingkai(`<p>Halo ${esc(nama)},</p><p>Kami menerima permintaan untuk membuat password baru bagi akun Anda di Infohub &ndash; Siaga Lebak Selatan.</p>` +
    `<p><a href="${esc(link)}" style="display:inline-block;background:#09685e;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">Buat password baru</a></p>` +
    `<p>Tautan berlaku ${menit} menit dan hanya bisa dipakai sekali. Jika tombol tidak berfungsi, salin alamat ini ke browser:<br><span style="word-break:break-all">${esc(link)}</span></p>` +
    `<p>Jika Anda tidak merasa memintanya, abaikan email ini. Password Anda tidak berubah dan akun Anda tetap aman.</p>`);
  return { subject: "Buat password baru - Infohub GMLS", text, html };
}

function emailSandiDiubah({ nama }) {
  const text = `Halo ${nama},\n\nPassword akun Anda di Infohub - Siaga Lebak Selatan baru saja diubah, dan semua perangkat yang sedang login sudah dikeluarkan.\n\nJika ini memang Anda, tidak ada yang perlu dilakukan. Jika BUKAN Anda, segera minta reset password lagi lewat halaman "Lupa password" dan hubungi admin GMLS.\n\nInfohub - Siaga Lebak Selatan (GMLS)`;
  const html = bingkai(`<p>Halo ${esc(nama)},</p><p>Password akun Anda di Infohub &ndash; Siaga Lebak Selatan baru saja diubah, dan semua perangkat yang sedang login sudah dikeluarkan.</p>` +
    `<p>Jika ini memang Anda, tidak ada yang perlu dilakukan. Jika <b>bukan</b> Anda, segera minta reset password lagi lewat halaman &ldquo;Lupa password&rdquo; dan hubungi admin GMLS.</p>`);
  return { subject: "Password Anda telah diubah - Infohub GMLS", text, html };
}

module.exports = { status, kirim, emailReset, emailSandiDiubah };
