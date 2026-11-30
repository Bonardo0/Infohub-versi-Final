// Template PDF Surat Pernyataan Relawan yang dapat diganti admin (tombol "Update PDF" di halaman Relawan & Lembaga).
// Admin mengunggah PDF baru lalu menandai letak tiap data di halaman (penempatan). Saat relawan membuat surat, browser mengisi PDF itu
// dengan datanya (public/surat.js). Bila admin belum pernah mengganti, dipakai template bawaan public/surat/template-pernyataan-relawan.pdf.
const FIELDS = {
  nama: "Nama lengkap", ttl: "Tempat, tanggal lahir", alamat: "Alamat domisili", hp: "Nomor telepon/WhatsApp", email: "Alamat email", pekerjaan: "Pekerjaan",
  kota: "Kota/kabupaten (tempat surat dibuat)", tanggal: "Tanggal surat (contoh: 24 November 2026)", hari: "Tanggal surat: hari (dd)", bulan: "Tanggal surat: bulan (mm)", tahun: "Tanggal surat: tahun (yyyy)",
};
// Posisi pada template bawaan (satuan poin PDF, halaman 612 x 792; y = garis dasar teks dari bawah halaman; l = lebar maksimal; a = rata l/c/r; w = tutup tulisan di bawahnya dengan kotak putih)
const BAWAAN = {
  halaman: 2,
  penempatan: [
    { k: "nama", p: 1, x: 254, y: 522.3, l: 251.5, a: "l", u: 10, w: false },
    { k: "ttl", p: 1, x: 254, y: 506.9, l: 251.5, a: "l", u: 10, w: false },
    { k: "alamat", p: 1, x: 254, y: 491.7, l: 251.5, a: "l", u: 10, w: false },
    { k: "hp", p: 1, x: 254, y: 476.6, l: 251.5, a: "l", u: 10, w: false },
    { k: "email", p: 1, x: 254, y: 461.2, l: 251.5, a: "l", u: 10, w: false },
    { k: "pekerjaan", p: 1, x: 254, y: 446.1, l: 251.5, a: "l", u: 10, w: false },
    { k: "kota", p: 2, x: 350.5, y: 410.8, l: 98.8, a: "c", u: 11, w: true },
    { k: "hari", p: 2, x: 455, y: 410.8, l: 24.5, a: "c", u: 11, w: true },
    { k: "bulan", p: 2, x: 488.3, y: 410.8, l: 24.5, a: "c", u: 11, w: true },
    { k: "tahun", p: 2, x: 521.3, y: 410.8, l: 33, a: "c", u: 11, w: true },
    { k: "nama", p: 2, x: 363.7, y: 244.4, l: 186.8, a: "c", u: 11, w: true },
  ],
};
const MAKS_PDF = 2 * 1024 * 1024, MAKS_HALAMAN = 20, MAKS_TANDA = 40;
const angka = (v, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10) / 10 : null; };

// Memeriksa kiriman admin. Mengembalikan { ok, data: { halaman, penempatan } } atau { ok: false, error }.
function periksa(b) {
  if (!b || typeof b !== "object") return { ok: false, error: "Data tidak valid." };
  const halaman = Number.isInteger(b.halaman) ? b.halaman : 0;
  if (halaman < 1 || halaman > MAKS_HALAMAN) return { ok: false, error: `Jumlah halaman template harus 1 sampai ${MAKS_HALAMAN}.` };
  if (!Array.isArray(b.penempatan) || !b.penempatan.length) return { ok: false, error: "Tandai minimal satu data di halaman template (misalnya Nama lengkap)." };
  if (b.penempatan.length > MAKS_TANDA) return { ok: false, error: `Terlalu banyak penanda (maks. ${MAKS_TANDA}).` };
  const penempatan = [];
  for (const t of b.penempatan) {
    const k = String(t?.k), p = t?.p, x = angka(t?.x, 0, 3000), y = angka(t?.y, 0, 3000), u = angka(t?.u, 5, 30), l = angka(t?.l, 10, 3000);
    if (!Object.hasOwn(FIELDS, k)) return { ok: false, error: "Ada penanda dengan jenis data yang tidak dikenal." };
    if (!Number.isInteger(p) || p < 1 || p > halaman) return { ok: false, error: `Penanda "${FIELDS[k]}" berada di halaman yang tidak ada.` };
    if (x == null || y == null || u == null || l == null) return { ok: false, error: `Ukuran atau posisi penanda "${FIELDS[k]}" tidak valid.` };
    penempatan.push({ k, p, x, y, l, u, a: ["l", "c", "r"].includes(t.a) ? t.a : "l", w: t.w === true });
  }
  if (!penempatan.some((t) => t.k === "nama")) return { ok: false, error: "Tandai minimal letak Nama lengkap." };
  return { ok: true, data: { halaman, penempatan } };
}
// Memeriksa berkas PDF base64. Mengembalikan { ok, buf } atau { ok: false, error }.
function periksaPdf(b64) {
  if (typeof b64 !== "string" || !b64) return { ok: false, error: "Berkas PDF tidak ada." };
  const buf = Buffer.from(b64, "base64");
  if (buf.length < 100 || buf.subarray(0, 5).toString("latin1") !== "%PDF-") return { ok: false, error: "Berkas bukan PDF yang valid." };
  if (buf.length > MAKS_PDF) return { ok: false, error: "Ukuran PDF maksimal 2 MB." };
  return { ok: true, buf };
}
module.exports = { FIELDS, BAWAAN, periksa, periksaPdf, MAKS_PDF };
