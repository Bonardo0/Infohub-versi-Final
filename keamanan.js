// Header keamanan untuk semua respons, memakai paket "helmet" (dirawat komunitas, ikut diperbarui saat praktik terbaik browser berubah).
// Header ini hanya mengatur apa yang BOLEH dilakukan BROWSER pengunjung. Pengambilan berita Google News dan video YouTube dilakukan oleh SERVER
// (server.js, youtube.js, artikel.js), jadi tidak terpengaruh sama sekali.
//
// Sumber luar yang dipakai halaman dan sengaja diizinkan:
//   - Peta Leaflet: skrip dan CSS dari server sendiri (/vendor/leaflet); gambar ubin peta dari tile.openstreetmap.org (termasuk lewat img-src https:)
//   - Gambar berita: dari situs berita mana pun (https), karena alamat gambarnya berbeda-beda -> img-src https:
//   - Video YouTube: iframe dari youtube-nocookie.com dan gambar mini dari i.ytimg.com
//   - Font: Google Fonts (fonts.googleapis.com untuk CSS, fonts.gstatic.com untuk berkas font)
// Skrip dibatasi ke server sendiri ('self'): skrip sisipan dari pihak lain tidak akan jalan, ini pertahanan utama terhadap XSS.
const helmet = require("helmet");

const produksi = process.env.NODE_ENV === "production";

const directives = {
  "default-src": ["'self'"],
  "script-src": ["'self'"],
  "script-src-attr": ["'none'"], // tidak ada onclick="..." di HTML; penetapan lewat JavaScript (el.onclick = ...) tetap jalan
  "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"], // 'unsafe-inline' untuk atribut style="..." yang dipakai beberapa halaman
  "font-src": ["'self'", "https://fonts.gstatic.com"],
  "img-src": ["'self'", "data:", "blob:", "https:"],
  "connect-src": ["'self'"],
  "frame-src": ["https://www.youtube-nocookie.com", "https://www.youtube.com"],
  "media-src": ["'self'"],
  "worker-src": ["'self'", "blob:"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
  // di komputer sendiri (http://localhost) tidak dipaksa ke HTTPS
  ...(produksi ? { "upgrade-insecure-requests": [] } : {}),
};

const helmetMw = helmet({
  contentSecurityPolicy: { useDefaults: false, directives },
  frameguard: { action: "deny" },
  // Bukan "no-referrer": ubin OpenStreetMap dan YouTube memerlukan referer asal situs
  referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  crossOriginOpenerPolicy: { policy: "same-origin" },
  crossOriginResourcePolicy: { policy: "same-origin" },
  // HSTS hanya di produksi (browser mengabaikannya lewat http://localhost)
  strictTransportSecurity: produksi ? { maxAge: 15552000, includeSubDomains: true } : false,
  // Bawaan helmet yang tetap aktif: X-Content-Type-Options: nosniff, X-DNS-Prefetch-Control: off,
  // X-Permitted-Cross-Domain-Policies: none, Origin-Agent-Cluster, dan X-Powered-By dihapus.
});

// Dua hal yang tidak diurus helmet
function tambahan(req, res, next) {
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), payment=(), usb=(), geolocation=(self)");
  // Jawaban API berisi data pribadi: jangan disimpan cache browser/proxy (rute foto dan surat mengatur cache-nya sendiri)
  if (req.path.startsWith("/api/") || req.originalUrl.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
  next();
}

const keamanan = (req, res, next) => helmetMw(req, res, (err) => (err ? next(err) : tambahan(req, res, next)));

// ---- Pengalihan http -> https (Revisi 30) ----
// Aktif hanya di production (PAKSA_HTTPS=0 untuk mematikan, mis. jika hosting sudah mengalihkan sendiri). HSTS saja tidak cukup: browser baru
// mematuhinya SETELAH satu kunjungan https berhasil, jadi kunjungan pertama lewat http harus dialihkan oleh server.
// Penentuan "sudah https": req.secure (koneksi langsung, atau trust proxy aktif) ATAU header X-Forwarded-Proto dari proxy hosting. Header itu sengaja dibaca
// langsung walau TRUST_PROXY belum diisi, supaya salah setelan tidak membuat pengalihan tanpa akhir. Memalsukan header ini hanya melewatkan pengalihan
// untuk permintaan si pemalsu sendiri, dan tidak merugikan pengunjung lain.
function paksaHttps() {
  const aktif = produksi && process.env.PAKSA_HTTPS !== "0";
  const induk = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  const indukHttps = /^https:\/\/[^\s/?#]+$/.test(induk) ? induk : null;
  return (req, res, next) => {
    if (!aktif) return next();
    const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
    if (req.secure || proto === "https") return next();
    if (req.path.startsWith("/.well-known/acme-challenge/")) return next(); // verifikasi sertifikat (Let's Encrypt) memang lewat http
    let tujuan;
    if (indukHttps) tujuan = indukHttps + req.originalUrl; // alamat resmi dari APP_URL: tidak bergantung pada header Host kiriman pengunjung
    else {
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().replace(/:\d+$/, "");
      if (!/^[a-z0-9.-]+$/i.test(host)) return res.status(400).type("text/plain").send("Host tidak valid.");
      tujuan = "https://" + host + req.originalUrl;
    }
    res.redirect(req.method === "GET" || req.method === "HEAD" ? 301 : 308, tujuan); // 308 menjaga metode dan isi permintaan
  };
}

// ---- Tolak permintaan pengubah data yang berasal dari situs lain (CSRF), lapisan tambahan di atas SameSite=Lax (Revisi 30) ----
// Browser modern mengirim Sec-Fetch-Site pada setiap permintaan: "same-origin" untuk situs ini sendiri. Browser lama memakai header Origin sebagai cadangan.
// Klien tanpa kedua header (curl, uji otomatis) tidak membawa cookie dari situs lain, jadi tetap dilayani. GET/HEAD tidak mengubah data dan tidak diperiksa.
function tolakLintasSitus(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const tolak = () => res.status(403).json({ error: "Permintaan ditolak karena berasal dari situs lain." });
  const sfs = req.headers["sec-fetch-site"];
  if (sfs) return sfs === "same-origin" || sfs === "none" ? next() : tolak();
  const origin = req.headers.origin;
  if (!origin) return next();
  let host;
  try { host = new URL(origin).host; } catch { return tolak(); }
  const boleh = new Set([req.headers.host, String(req.headers["x-forwarded-host"] || "").split(",")[0].trim()]);
  try { if (process.env.APP_URL) boleh.add(new URL(process.env.APP_URL).host); } catch { /* APP_URL salah format: diabaikan */ }
  return boleh.has(host) ? next() : tolak();
}

// ---- Peringatan sekali bila server di belakang proxy tetapi TRUST_PROXY belum diisi (Revisi 30) ----
// Tandanya: ada header X-Forwarded-For. Akibatnya semua pengunjung terbaca satu IP (IP proxy), sehingga batas login/daftar/reset dihitung BERSAMA untuk semua orang.
function peringatanProxy(app) {
  let sudah = false;
  return (req, res, next) => {
    if (!sudah && produksi && !app.get("trust proxy") && req.headers["x-forwarded-for"]) {
      sudah = true;
      console.warn("\n!!! PERINGATAN: ada header X-Forwarded-For (server berada di belakang proxy/hosting) tetapi TRUST_PROXY belum diisi.\n" +
        "    Semua pengunjung terbaca satu IP, sehingga pembatas login dan pendaftaran berlaku bersama untuk semua orang. Isi TRUST_PROXY=1 di pengaturan server.\n");
    }
    next();
  };
}

module.exports = { keamanan, directives, paksaHttps, tolakLintasSitus, peringatanProxy };
