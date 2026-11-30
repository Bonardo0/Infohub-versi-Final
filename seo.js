// Mesin pencari: robots.txt, sitemap.xml, dan penanda "jangan diindeks" untuk halaman yang tidak boleh muncul di Google (Revisi 30).
//
// Halaman privat (login, daftar, reset password) diberi noindex lewat DUA jalur: tag <meta name="robots"> di HTML dan header X-Robots-Tag di sini.
// Sengaja TIDAK ditutup lewat Disallow di robots.txt: halaman yang diblokir robots.txt tidak bisa dibaca crawler, sehingga noindex-nya tidak terlihat dan
// alamatnya masih bisa muncul di hasil pencarian bila ada situs lain yang menautkannya. Yang ditutup lewat Disallow hanya /api/ (bukan halaman).
const PRIVAT = ["/masuk", "/masuk-admin", "/daftar", "/lupa-password", "/reset-password"];

function noindexPrivat(req, res, next) {
  const p = req.path.replace(/\.html$/, "").replace(/\/+$/, "");
  if (p === "/api" || p.startsWith("/api/") || PRIVAT.includes(p)) res.setHeader("X-Robots-Tag", "noindex, nofollow");
  next();
}

// Alamat induk situs (mis. https://infohub.example.id), diambil dari APP_URL. Alamat itu TIDAK diambil dari header Host kiriman pengunjung di production,
// karena header itu bisa dipalsukan sehingga robots.txt/sitemap menunjuk ke domain lain. Hanya di komputer sendiri (bukan production) boleh memakai Host.
function induk(req) {
  const env = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/?#<>&"']+$/.test(env)) return env;
  if (process.env.NODE_ENV === "production") return null;
  const host = String(req.headers.host || "");
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) ? `${req.protocol}://${host}` : null;
}

function robots(req, res) {
  const b = induk(req);
  const baris = ["User-agent: *", "Allow: /", "Disallow: /api/", ...(b ? ["", `Sitemap: ${b}/sitemap.xml`] : [])];
  res.type("text/plain").set("Cache-Control", "public, max-age=3600").send(baris.join("\n") + "\n");
}

// Hanya beranda yang berisi alamat unik yang bisa diindeks: tampilan lain memakai tanda # (mis. /#relawan), dan mesin pencari mengabaikan bagian itu.
// Bila nanti tiap halaman punya alamat sendiri (mis. /relawan), tambahkan di daftar ini.
const HALAMAN_PUBLIK = ["/"];
function sitemap(req, res) {
  const b = induk(req);
  if (!b) return res.status(404).type("text/plain").send("Sitemap belum tersedia: isi APP_URL di pengaturan server.\n");
  const url = HALAMAN_PUBLIK.map((p) => `  <url><loc>${b}${p}</loc><changefreq>hourly</changefreq></url>`).join("\n");
  res.type("application/xml").set("Cache-Control", "public, max-age=3600")
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${url}\n</urlset>\n`);
}

module.exports = { noindexPrivat, robots, sitemap, PRIVAT };
