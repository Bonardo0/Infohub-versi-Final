// Pencatatan galat yang aman. Tanpa dependensi, boleh dipakai dari file mana pun.
//
// KENAPA: objek galat dari mysql2 membawa properti `sql` berisi query LENGKAP dengan nilainya (email, hash kata sandi, data pribadi relawan, dst.),
// karena db.js memakai pool.query yang menyisipkan nilai di sisi klien. Menulis `console.error(err)` mencetak semuanya ke terminal dan berkas log hosting,
// yang bisa dibaca banyak orang dan sering disimpan lama. Pesan galat MySQL juga bisa memuat nilai yang dikutip, mis.
// "Duplicate entry 'budi@example.com' for key ...". Karena itu SEMUA pencatatan galat memakai catatGalat()/ringkasGalat() di bawah.

// Nomor galat MySQL yang pesannya memuat NILAI data (nilai itu selalu segmen kutip pertama):
// 1062 Duplicate entry '<nilai>' ..., 1064 syntax ... near '<potongan query>' ..., 1292 Incorrect ... value: '<nilai>' ..., 1366 Incorrect string value: '<nilai>' ...
const ERRNO_BERNILAI = new Set([1062, 1064, 1292, 1366]);

// Samarkan pola yang tidak boleh muncul di log dalam bentuk apa pun
function bersihkan(teks) {
  return String(teks ?? "")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "***@***")   // alamat email
    .replace(/\b[a-f0-9]{32,}\b/gi, "***")                   // token sesi/reset, hash kata sandi (heksadesimal panjang)
    .replace(/\s+/g, " ");
}

// Satu baris ringkas: KODE: pesan (nilai disamarkan)  lokasi-di-kode. TIDAK pernah memuat err.sql, err.config, atau isi permintaan.
function ringkasGalat(err) {
  if (!err || typeof err !== "object") return bersihkan(err).slice(0, 300);
  const kode = err.code || err.name || "Error";
  let pesan = String(err.sqlMessage || err.message || "");
  if (ERRNO_BERNILAI.has(err.errno)) pesan = pesan.replace(/'[^']*'/, "'***'");
  const lokasi = String(err.stack || "").split("\n").slice(1).map((l) => l.trim())
    .find((l) => l.startsWith("at ") && !l.includes("node_modules") && !l.includes("node:internal"));
  return bersihkan(`${kode}: ${pesan}`).slice(0, 300) + (lokasi ? `  ${lokasi}` : "");
}

const catatGalat = (konteks, err) => console.error(`[galat] ${konteks}: ${ringkasGalat(err)}`);

module.exports = { bersihkan, ringkasGalat, catatGalat };
