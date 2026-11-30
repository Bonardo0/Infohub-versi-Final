// Video YouTube dengan topik yang sama seperti Google Berita (megathrust, gempa, tsunami di Lebak Selatan).
// Yang diambil HANYA judul, nama kanal, waktu terbit, dan tautan. Video tidak diunduh dan tidak disematkan:
// di timeline, judul menjadi tautan biasa yang membuka video di youtube.com (tab baru).
//
// Memakai YouTube Data API v3 (search.list) dan butuh API key gratis: isi YOUTUBE_API_KEY di file .env
// (langkah membuatnya ada di README, bagian "Revisi 14"). Tanpa API key, fitur ini mati dan Google Berita
// tetap berjalan seperti biasa.
//
// KUOTA: satu pencarian = 100 unit dari jatah gratis 10.000 unit/hari. Karena itu hasil disimpan di memori
// selama CACHE_MS, dan seluruh kueri hanya dijalankan sekali per jendela cache (bukan per pengunjung).
// 4 kueri x 12 kali/hari (cache 2 jam) = 4.800 unit/hari. Jika kueri ditambah atau CACHE_MS dipersingkat, hitung ulang.
const API = "https://www.googleapis.com/youtube/v3/search";
const CACHE_MS = 2 * 3600e3;  // data video dianggap segar 2 jam (tombol "Muat ulang" tidak melewati batas ini, demi kuota)
const GALAT_MS = 10 * 60e3;   // setelah gagal, tunggu 10 menit sebelum mencoba lagi
const HARI = 30;              // selalu ambil 30 hari terakhir; rentang 1d/7d disaring di server.js
const MAKS_HASIL = 50;        // batas maksimum dari YouTube per pencarian (biayanya tetap 100 unit)

// Sintaks YouTube: spasi = semua kata, "|" = salah satu kata (tanda kurung dan "OR" ala Google TIDAK didukung).
// Satu kelompok "|" per kueri supaya hasilnya tidak melebar. Judul tetap disaring lagi di server.js
// (harus memuat megathrust/gempa/tsunami + nama lokasi), jadi kueri ini cukup untuk mencari kandidat.
const QUERIES = [
  "Lebak Selatan megathrust",
  "Lebak Selatan gempa tsunami",
  "megathrust Selat Sunda",
  "gempa Bayah|Cilograng|Panggarangan|Sawarna|Malingping|Wanasalam|Cihara",
];

let cache = null;        // { time, items }
let galat = null;        // { time, pesan } -> kegagalan terakhir (dihapus saat berhasil lagi)
let berjalan = null;     // permintaan yang sedang berlangsung, dipakai bersama agar kuota tidak terbuang

// YouTube mengirim judul dengan karakter HTML (&amp; &#39; &quot; ...). Ubah ke teks biasa.
const ENTITAS = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const bersih = (s) => String(s ?? "")
  .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return m; }
    }
    return ENTITAS[e.toLowerCase()] ?? m;
  })
  .replace(/\s+/g, " ").trim();

// Ubah satu hasil pencarian menjadi bentuk yang sama dengan berita Google (lihat build() di server.js)
function normal(it) {
  const vid = it?.id?.videoId, s = it?.snippet;
  if (!/^[\w-]{11}$/.test(vid ?? "") || !s) return null;  // ID video selalu 11 karakter; ini juga menjamin tautan aman
  if (s.liveBroadcastContent === "upcoming") return null; // siaran terjadwal belum ada isinya
  const title = bersih(s.title), ts = Date.parse(s.publishedAt);
  if (!title || !Number.isFinite(ts)) return null;
  return { id: "yt-" + vid, title, source: bersih(s.channelTitle) || "YouTube", link: "https://www.youtube.com/watch?v=" + vid, ts, platform: "youtube", ringkasan: bersih(s.description).slice(0, 300) };
}

// Pesan galat yang mudah dipahami. API key TIDAK PERNAH dimasukkan ke pesan (key ada di alamat permintaan).
function pesanGalat(status, j) {
  const e = j?.error, alasan = e?.errors?.[0]?.reason || e?.details?.[0]?.reason || "";
  if (/quota|limitExceeded/i.test(alasan)) return "kuota harian YouTube API habis, akan pulih otomatis (reset tengah malam waktu Pasifik)";
  if (/keyInvalid|API_KEY_INVALID/i.test(alasan) || /API key not valid/i.test(e?.message ?? "")) return "YOUTUBE_API_KEY tidak valid";
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(alasan) || /has not been used|is disabled/i.test(e?.message ?? "")) return "YouTube Data API v3 belum diaktifkan di proyek Google Cloud";
  if (/ipRefererBlocked|API_KEY_(HTTP|IP|ANDROID|IOS)/i.test(alasan)) return "API key dibatasi (restriction) sehingga ditolak oleh server ini";
  return `HTTP ${status}${alasan ? ` (${alasan})` : ""}`;
}

async function cari(q, key, sejak) {
  const params = new URLSearchParams({
    part: "snippet", type: "video", q, order: "date", publishedAfter: sejak,
    maxResults: String(MAKS_HASIL), regionCode: "ID", relevanceLanguage: "id", key,
  });
  const res = await fetch(`${API}?${params}`, { signal: AbortSignal.timeout(10000) });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(pesanGalat(res.status, j));
  return (j?.items ?? []).map(normal).filter(Boolean);
}

async function muatSemua(key) {
  const sejak = new Date(Date.now() - HARI * 864e5).toISOString();
  const hasil = await Promise.allSettled(QUERIES.map((q) => cari(q, key, sejak)));
  const berhasil = hasil.filter((h) => h.status === "fulfilled");
  if (!berhasil.length) {
    const pesan = hasil[0].reason?.message || "tidak diketahui";
    console.warn("YouTube: gagal memuat video (" + pesan + ")");
    galat = { time: Date.now(), pesan };
    return { items: cache?.items ?? [], galat: pesan }; // pakai data lama jika ada
  }
  const peta = new Map(); // satu video bisa muncul di beberapa kueri
  berhasil.flatMap((h) => h.value).forEach((v) => peta.set(v.id, v));
  const items = [...peta.values()].sort((a, b) => b.ts - a.ts);
  const sebagian = berhasil.length < hasil.length; // sebagian kueri gagal: simpan lebih singkat agar segera dicoba lagi
  if (sebagian) console.warn("YouTube: " + (hasil.length - berhasil.length) + " dari " + hasil.length + " kueri gagal (" + hasil.find((h) => h.status === "rejected").reason?.message + ")");
  cache = { time: Date.now() - (sebagian ? CACHE_MS - GALAT_MS : 0), items };
  galat = null;
  return { items };
}

// Hasil: { items, galat? }. TIDAK PERNAH melempar galat, supaya masalah di YouTube tidak mengganggu Google Berita.
async function ambilYoutube() {
  const key = (process.env.YOUTUBE_API_KEY || "").trim();
  if (!key) return { items: [] }; // fitur belum diaktifkan
  if (cache && Date.now() - cache.time < CACHE_MS) return { items: cache.items };
  if (galat && Date.now() - galat.time < GALAT_MS) return { items: cache?.items ?? [], galat: galat.pesan };
  if (!berjalan) berjalan = muatSemua(key).catch((e) => { console.error("YouTube:", e.message); return { items: cache?.items ?? [], galat: e.message }; }).finally(() => { berjalan = null; });
  return berjalan;
}

// Dipakai halaman Notifikasi admin untuk menampilkan masalah YouTube (null jika tidak ada masalah / fitur mati)
const galatYoutube = () => galat?.pesan ?? null;
const youtubeAktif = () => !!(process.env.YOUTUBE_API_KEY || "").trim();

module.exports = { ambilYoutube, galatYoutube, youtubeAktif, QUERIES };
