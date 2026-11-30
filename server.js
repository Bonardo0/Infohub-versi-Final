// Siaga Lebak Selatan - server
// Mengambil RSS Google Berita (dan, bila YOUTUBE_API_KEY diisi, daftar video YouTube) tentang megathrust
// Selat Sunda di Lebak. Berita/video baru MENUNGGU persetujuan admin (halaman Notifikasi) sebelum tampil di timeline publik.
require("dotenv").config(); // baca pengaturan dari file .env
const express = require("express");
const path = require("path");
const { XMLParser } = require("fast-xml-parser");
const { router: api, gabung, antrian, ambilLaporan, statusBerita } = require("./api");
const { seedAdmin, periksaAdminBawaan, wajibAdmin, pakaiUser, limiter } = require("./auth");
const { ambilArtikel, ringkasanDariCache, siapkanRingkasan } = require("./artikel");
const { init: initDb, jelaskan } = require("./db");
const { ambilYoutube, galatYoutube, youtubeAktif } = require("./youtube");
const { status: statusEmail } = require("./email");
const { keamanan, paksaHttps, tolakLintasSitus, peringatanProxy } = require("./keamanan");
const { noindexPrivat, robots, sitemap } = require("./seo");
const { catatGalat, ringkasGalat } = require("./catatan");

const PORT = process.env.PORT || 3000;
const CACHE_MS = 5 * 60 * 1000;  // data dianggap segar 5 menit
const FORCE_MIN_MS = 60 * 1000;  // tombol "Muat ulang" paling cepat 1x/menit ke Google
const RANGES = ["1d", "7d", "30d"];
const RANGE_MS = { "1d": 864e5, "7d": 7 * 864e5, "30d": 30 * 864e5 };

// ---- 1. Kueri ke Google Berita ------------------------------------------
const TOPIK = '(megathrust OR subduksi OR gempa OR tsunami OR "Selat Sunda")';
const QUERIES = [
  // trusted: Google sudah mencocokkan frasa "Lebak Selatan" di isi berita
  { area: '"Lebak Selatan"', trusted: true },
  { area: "(Bayah OR Cilograng OR Panggarangan OR Sawarna) Lebak" },
  { area: "(Malingping OR Wanasalam OR Cihara) Lebak" },
  { area: "(Cibeber OR Cigemblong OR Cijaku OR Sobang OR Banjarsari OR Cirinten) Lebak" },
  // berita tingkat regional tentang megathrust Selat Sunda (konteks bagi relawan)
  { area: '"Selat Sunda" megathrust', solo: true },
  { area: "megathrust (Banten OR Lebak)", solo: true },
];

// ---- 2. Filter topik, kategori & lokasi (berdasarkan judul) --------------
const LOKASI_PASTI = ["lebak selatan", "bayah", "cilograng", "panggarangan", "malingping", "wanasalam", "cihara", "sawarna", "selat sunda", "banten selatan"];
// Nama ini ada juga di daerah lain, jadi judul harus menyebut "Lebak"
const LOKASI_AMBIGU = ["cibeber", "cigemblong", "cijaku", "sobang", "banjarsari", "cirinten", "gunung kencana"];

const rx = (words) => new RegExp(`\\b(${words.join("|")})\\b`, "i");
// Judul HARUS menyebut salah satu kata inti ini, supaya berita bencana lain (banjir, dll.) tidak ikut masuk
const INTI = rx(["megathrust", "subduksi", "seismic gap", "gempa", "gempabumi", "tsunami"]);
// Nama kategori harus sama dengan WARNA di public/app.js dan KATEGORI di api.js
const KATEGORI = Object.entries({
  Megathrust: ["megathrust", "zona subduksi", "subduksi", "seismic gap"],
  Gempa: ["gempa", "gempa bumi", "gempabumi", "gempa susulan"],
  Tsunami: ["tsunami", "gelombang tsunami", "peringatan dini tsunami"],
  "Tanah Longsor": ["longsor", "tanah longsor", "pergerakan tanah"],
  Banjir: ["banjir", "banjir bandang", "genangan"],
  "Mitigasi & Kesiapsiagaan": ["mitigasi", "kesiapsiagaan", "simulasi", "jalur evakuasi", "tempat evakuasi", "shelter", "sirine", "peringatan dini", "siaga"],
  "Evakuasi & Pengungsian": ["evakuasi", "pengungsi", "pengungsian", "tanggap darurat", "korban", "terdampak"],
  "Kebutuhan Relawan": ["relawan", "posko", "donasi", "bantuan logistik"],
  "Kajian & Riset": ["pakar", "peneliti", "ahli", "kajian", "riset", "penelitian", "brin"],
}).map(([nama, w]) => [nama, rx(w)]);

const kategoriDari = (title) => KATEGORI.filter(([, r]) => r.test(title)).map(([n]) => n);

function lokasiDari(title, trusted) {
  const t = title.toLowerCase();
  const found = LOKASI_PASTI.filter((k) => t.includes(k));
  if (/\blebak\b/.test(t)) found.push(...LOKASI_AMBIGU.filter((k) => t.includes(k)));
  if (/\bbanten\b/.test(t) && /megathrust|subduksi/.test(t)) found.push("banten"); // "Banten" saja terlalu luas, kecuali soal megathrust
  if (!found.length && trusted) found.push("lebak selatan");
  return [...new Set(found)];
}

// ---- 3. Ambil & parse RSS -----------------------------------------------
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });

async function fetchQuery(q, range) {
  const text = `${q.area} ${q.solo ? "" : TOPIK} when:${range}`.replace(/\s+/g, " ");
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(text)}&hl=id&gl=ID&ceid=ID:id`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (SiagaLebakSelatan)" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Google Berita HTTP ${res.status}`);
  const items = [].concat(parser.parse(await res.text())?.rss?.channel?.item ?? []);
  return items.map((it) => {
    const source = String(it.source?.["#text"] ?? it.source ?? "").trim();
    let title = String(it.title ?? "").trim();
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    return { title, source, link: it.link, ts: Date.parse(it.pubDate) || 0, trusted: !!q.trusted };
  });
}

async function build(range) {
  // YouTube diambil bersamaan; fungsi ini tidak pernah gagal (tanpa API key atau saat error, hasilnya kosong)
  const [results, yt] = await Promise.all([Promise.allSettled(QUERIES.map((q) => fetchQuery(q, range))), ambilYoutube()]);
  const ok = results.filter((r) => r.status === "fulfilled");
  if (!ok.length) throw new Error("Tidak dapat menghubungi Google Berita. Coba lagi sebentar.");

  // Video YouTube selalu diambil 30 hari terakhir (hemat kuota), jadi disaring sesuai rentang yang diminta di sini
  const batas = Date.now() - RANGE_MS[range];
  const kandidat = [...ok.flatMap((r) => r.value), ...yt.items.filter((v) => v.ts >= batas)];

  const seen = new Set();
  const items = [];
  for (const it of kandidat) {
    if (!INTI.test(it.title)) continue; // bukan soal megathrust/gempa/tsunami
    const kategori = kategoriDari(it.title);
    const lokasi = lokasiDari(it.title, it.trusted);
    if (!kategori.length || !lokasi.length) continue;
    // Berita: id dari judul (judul sama dari beberapa sumber dianggap satu). Video: id "yt-<idVideo>" dari youtube.js
    const id = it.platform === "youtube" ? it.id : it.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, title: it.title, source: it.source, link: it.link, ts: it.ts, kategori, lokasi, ...(it.platform && { platform: it.platform }), ...(it.ringkasan && { ringkasan: it.ringkasan }) });
  }
  items.sort((a, b) => b.ts - a.ts);
  return { range, updatedAt: Date.now(), count: items.length, items };
}

// ---- 4. Server ------------------------------------------------------------
const app = express();
app.disable("x-powered-by"); // jangan memberi tahu penyerang bahwa ini Express
// Di belakang Nginx/Caddy/hosting: isi TRUST_PROXY=1 di .env supaya alamat IP pengunjung yang asli terbaca (dipakai pembatas percobaan dan log).
// Jangan diisi bila server menerima koneksi langsung dari internet, karena IP bisa dipalsukan lewat header.
if (process.env.TRUST_PROXY) app.set("trust proxy", /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
app.use(peringatanProxy(app)); // beri peringatan sekali bila di belakang proxy tetapi TRUST_PROXY belum diisi
app.use(paksaHttps()); // di production: alihkan http -> https (lihat keamanan.js; PAKSA_HTTPS=0 untuk mematikan)
app.use(keamanan); // header keamanan untuk semua respons (lihat keamanan.js)
app.use(noindexPrivat); // halaman login/daftar/reset dan /api tidak boleh diindeks mesin pencari (lihat seo.js)
app.get("/robots.txt", robots);
app.get("/sitemap.xml", sitemap);
const cache = new Map(); // range -> { time, data }
// Pembatas UMUM untuk semua rute /api per alamat IP (di samping pembatas khusus login, daftar, dll.): 600 permintaan / 5 menit (rata-rata 2 per detik).
// Cukup longgar untuk pemakaian normal (termasuk banyak orang di satu jaringan), tetapi menahan pengikisan data dan permintaan massal.
app.use("/api", limiter(600, 5 * 60e3), tolakLintasSitus); // tolakLintasSitus: tolak POST/PATCH/DELETE dari situs lain (CSRF)
app.use("/api", api); // akun, relawan, laporan, moderasi (lihat api.js)

async function ambilBerita(range, force = false) {
  const c = cache.get(range);
  if (c && Date.now() - c.time < (force ? FORCE_MIN_MS : CACHE_MS)) return { data: c.data, stale: false };
  try {
    const data = await build(range);
    cache.set(range, { time: Date.now(), data });
    return { data, stale: false };
  } catch (err) {
    if (c) return { data: c.data, stale: true }; // pakai data lama jika Google gagal
    throw err;
  }
}

// Caption singkat video YouTube untuk kartu timeline, diambil dari deskripsi video yang sudah ikut dalam hasil pencarian
// (tanpa permintaan tambahan, jadi tidak memakai kuota YouTube API). Tautan, #hashtag, @sebutan, dan kalimat ajakan
// (subscribe, like, follow, dll.) dibuang; hasilnya dipotong di akhir kalimat. Kosong bila isinya hanya promosi.
const PROMO = /subscribe|berlangganan|langganan|like\b|share\b|bagikan|follow|ikuti|channel|kanal|notifikasi|lonceng|donasi|sponsor|hubungi|kerja ?sama|instagram|tiktok|facebook|whatsapp|©/i;
function captionVideo(teks, maks = 200) {
  const s0 = String(teks || "").replace(/https?:\/\/\S+/g, " ").replace(/(^|\s)[#@][\p{L}0-9_]+/gu, " ").replace(/\s+/g, " ").trim();
  // 1) buang kalimat ajakan; 2) bila semuanya ikut terbuang (deskripsi tanpa tanda baca), ambil bagian sebelum kata ajakan pertama
  let s = s0.split(/(?<=[.!?])\s+/).filter((k) => !PROMO.test(k)).join(" ").trim();
  const m = s0.search(PROMO);
  if (s.length < 20 && m >= 20) s = s0.slice(0, m).replace(/[\s,;:|\-–—]+$/, "");
  if (s.length < 20) return "";
  if (s.length <= maks) return s;
  const potong = s.slice(0, maks), titik = Math.max(potong.lastIndexOf(". "), potong.lastIndexOf("? "), potong.lastIndexOf("! "));
  return titik > maks * 0.5 ? potong.slice(0, titik + 1) : potong.replace(/\s+\S*$/, "") + "…";
}

// Cuplikan di kartu timeline, dikirim lewat kolom "isi" yang sama dengan laporan.
// Berita: paragraf pertama dari situs aslinya (artikel.js). Hanya berita yang sudah disetujui (isi timeline) yang diunduh; yang belum siap
// dalam beberapa detik menyusul pada muat ulang berikutnya, jadi timeline tidak pernah tertahan lama.
// Video YouTube: caption singkat dari deskripsinya (captionVideo di atas).
async function denganCuplikan(g) {
  const berita = g.items.filter((i) => i.tipe === "berita" && i.platform !== "youtube" && i.link);
  if (berita.length) await siapkanRingkasan(berita.map((i) => i.link));
  const ada = new Set(berita);
  return { ...g, items: g.items.map((i) => {
    const r = ada.has(i) ? ringkasanDariCache(i.link) : i.platform === "youtube" ? captionVideo(i.ringkasan) : "";
    return r ? { ...i, isi: r } : i;
  }) };
}

// Timeline publik: hanya yang sudah disetujui admin
app.get("/api/news", async (req, res) => {
  const range = RANGES.includes(req.query.range) ? req.query.range : "7d";
  let hasil = null, galatGoogle = null;
  try { hasil = await ambilBerita(range, req.query.force === "1"); } catch (err) { galatGoogle = err; }
  try {
    if (hasil) return res.json({ ...(await denganCuplikan(await gabung(hasil.data, range))), ...(hasil.stale && { stale: true }) });
    // Google gagal, tetapi laporan yang sudah disetujui tetap bisa ditampilkan
    const g = await gabung({ range, updatedAt: Date.now(), items: [] }, range);
    if (g.count) return res.json({ ...g, stale: true }); // tanpa Google, tidak ada berita baru untuk dicuplik
    res.status(502).json({ error: galatGoogle.message });
  } catch (err) {
    catatGalat("GET /api/news", err);
    res.status(500).json({ error: "Terjadi kesalahan di server." });
  }
});

// Halaman baca: satu berita, video, atau laporan. Publik hanya boleh membuka yang sudah disetujui admin.
// Untuk berita, server mengambil gambar + 2-3 paragraf pertama dari situs aslinya (artikel.js). Bila gagal, tetap ada judul dan tautan ke sumber.
const batasBaca = limiter(90, 5 * 60e3);
function cariBeritaDiCache(id) {
  for (const c of cache.values()) { const f = c.data.items.find((i) => i.id === id); if (f) return f; }
  return null;
}
app.get("/api/baca/:id", pakaiUser, batasBaca, async (req, res) => {
  const id = req.params.id, admin = req.user?.role === "admin";
  if (!/^[\w-]{1,80}$/.test(id)) return res.status(400).json({ error: "ID tidak valid." });
  const tidakAda = () => res.status(404).json({ error: "Informasi ini tidak ditemukan atau sudah tidak tersedia." });
  try {
    if (id.startsWith("lap-")) { const l = await ambilLaporan(id, admin); return l ? res.json(l) : tidakAda(); }
    let item = cariBeritaDiCache(id);
    if (!item) { try { item = (await ambilBerita("30d")).data.items.find((i) => i.id === id); } catch {} }
    if (!item) return tidakAda();
    const st = await statusBerita(id);
    if (st === "dihapus" || (st !== "disetujui" && !admin)) return tidakAda();
    const dasar = { tipe: "berita", id, title: item.title, source: item.source, ts: item.ts, kategori: item.kategori, lokasi: item.lokasi, link: item.link, verified: st === "disetujui", platform: item.platform || null };
    if (item.platform === "youtube") return res.json({ ...dasar, videoId: id.slice(3), isi: item.ringkasan || "" });
    const a = await ambilArtikel(item.link);
    res.json({ ...dasar, gambar: a.gambar || null, paragraf: a.paragraf || [], tersedia: !!a.tersedia, linkAsli: a.urlAsli || item.link });
  } catch (err) { catatGalat("GET /api/baca", err); res.status(500).json({ error: "Terjadi kesalahan di server." }); }
});

// Antrean persetujuan (khusus admin): berita Google + laporan yang belum disetujui
app.get("/api/antrian", wajibAdmin, async (req, res) => {
  let data = null, galat = null, stale = false;
  try { ({ data, stale } = await ambilBerita("30d")); } catch (e) { galat = e.message; }
  try { res.json({ ...(await antrian(data)), stale, galat, youtubeGalat: galatYoutube() }); }
  catch (err) { catatGalat("GET /api/antrian", err); res.status(500).json({ error: "Terjadi kesalahan di server." }); }
});

// Leaflet (library peta) disajikan dari paket npm "leaflet", jadi tidak bergantung pada CDN pihak ketiga
app.use("/vendor/leaflet", express.static(path.join(__dirname, "node_modules", "leaflet", "dist")));
// extensions: /masuk -> masuk.html, /daftar -> daftar.html, dst.
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));
// Galat yang lolos dari semua penanganan: catat RINGKASNYA saja (tanpa isi query/data pribadi), lalu berhenti seperti perilaku bawaan Node
// (hosting akan menyalakan ulang). Tanpa ini, Node mencetak seluruh objek galat, termasuk properti sql milik mysql2.
process.on("uncaughtException", (err) => { catatGalat("uncaughtException", err); process.exit(1); });
process.on("unhandledRejection", (err) => { catatGalat("unhandledRejection", err); process.exit(1); });

// Siapkan database dulu (buat tabel jika belum ada), baru terima permintaan
(async () => {
  await initDb();
  await seedAdmin();
  await periksaAdminBawaan();
  app.listen(PORT, () => console.log(`Siaga Lebak Selatan berjalan di http://localhost:${PORT}`));
  const em = statusEmail();
  console.log(em.mode === "smtp" ? `Lupa password: aktif, email dikirim lewat SMTP (${process.env.SMTP_HOST}).`
    : em.mode === "konsol" ? "Lupa password: mode pengembangan (tautan reset dicetak di terminal, email TIDAK dikirim). Isi SMTP_HOST dkk. di .env untuk mengirim email sungguhan."
    : `Lupa password: NONAKTIF (${em.alasan}).`);
  // Pemeriksaan konfigurasi: salah setelan yang paling sering terjadi saat memasang di hosting
  const produksi = process.env.NODE_ENV === "production";
  if (!produksi && /^https:\/\//.test(process.env.APP_URL || "")) console.warn("\n!!! PERINGATAN: APP_URL memakai https:// (server sungguhan?) tetapi NODE_ENV belum \"production\". Cookie login tidak aman, HSTS dan pengalihan HTTPS mati. Isi NODE_ENV=production.\n");
  if (produksi && !process.env.TRUST_PROXY) console.warn("Catatan: TRUST_PROXY belum diisi. Bila server di belakang proxy/hosting, isi TRUST_PROXY=1 agar IP pengunjung terbaca benar (dipakai pembatas login).");
  console.log(produksi ? (process.env.PAKSA_HTTPS === "0" ? "HTTPS: pengalihan http->https dimatikan (PAKSA_HTTPS=0)." : "HTTPS: semua permintaan http dialihkan ke https.") : "HTTPS: tidak dipaksa (bukan production).");
  console.log(youtubeAktif() ? "YouTube: aktif (video ikut masuk antrean Notifikasi)." : "YouTube: nonaktif (isi YOUTUBE_API_KEY di .env untuk mengaktifkan).");
})().catch((err) => { console.error("\nGagal memulai server: " + jelaskan(err) + "\n"); process.exit(1); });
