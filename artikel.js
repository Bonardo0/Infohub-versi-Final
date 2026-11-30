// Pratinjau berita untuk halaman baca di Infohub: gambar utama + 2-3 paragraf pertama dari situs berita aslinya.
//
// Alur: tautan berita dari Google Berita (news.google.com/rss/articles/...) -> alamat asli situs berita -> unduh halamannya
// -> ambil gambar (og:image) dan paragraf pertama. Hasilnya disimpan di memori beberapa jam, jadi satu berita hanya diunduh
// sekali, bukan setiap kali dibuka pengunjung.
//
// Prinsip:
//  - Hanya cuplikan pendek (maks. 3 paragraf dan sekitar 1.800 karakter). Selebihnya pembaca diarahkan ke situs aslinya.
//  - Server tidak pernah dibuat menyerang jaringannya sendiri: alamat ke jaringan internal/lokal ditolak (SSRF), pengalihan
//    (redirect) diperiksa ulang, ukuran unduhan dibatasi, dan ada batas waktu.
//  - Fitur ini TIDAK PERNAH membuat halaman gagal: bila apa pun salah, hasilnya {tersedia:false} dan halaman baca tetap
//    menampilkan judul, sumber, dan tombol menuju situs asli.
//  - Tanpa library tambahan (hanya modul bawaan Node).
const https = require("https"), http = require("http"), dns = require("dns"), net = require("net"), zlib = require("zlib");

const MAKS_BYTE = 1.5 * 1024 * 1024; // batas unduhan setelah dekompresi
const BATAS_WAKTU = 9000;            // per permintaan
const BATAS_TOTAL = 22000;           // seluruh proses satu artikel
const SEGAR_MS = 6 * 3600e3;         // hasil berhasil disimpan 6 jam
const GAGAL_MS = 10 * 60e3;          // hasil gagal disimpan 10 menit (supaya tidak dicoba terus-menerus)
const MAKS_CACHE = 300;
const UA = "Mozilla/5.0 (compatible; InfohubGMLS/1.0; +pratinjau berita)";

// ---------- Keamanan: tolak alamat internal ----------
function ipPribadi(ip) {
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    const peta = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); // IPv4 yang dibungkus IPv6
    if (peta) return ipPribadi(peta[1]);
    return s === "::" || s === "::1" || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith("ff") || s.startsWith("::ffff:") || s.startsWith("64:ff9b:");
  }
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && p[2] === 0) || (a === 198 && (b === 18 || b === 19));
}

// DNS dengan pemeriksaan: koneksi hanya boleh ke alamat publik (alamat yang diperiksa = alamat yang dipakai)
function lookupAman(host, opsi, cb) {
  dns.lookup(host, { all: true, verbatim: true }, (err, daftar) => {
    if (err) return cb(err);
    const ok = daftar.filter((a) => !ipPribadi(a.address));
    if (!ok.length) return cb(new Error("Alamat tidak diizinkan."));
    if (opsi && opsi.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

// ---------- Unduh satu halaman (GET/POST) dengan semua batasan di atas ----------
function ambil(alamat, { method = "GET", body = null, headers = {}, sisa = 4 } = {}) {
  return new Promise((selesai, gagal) => {
    let u;
    try { u = new URL(alamat); } catch { return gagal(new Error("Alamat tidak valid.")); }
    if (u.protocol !== "https:" && u.protocol !== "http:") return gagal(new Error("Alamat tidak valid."));
    if (u.port && u.port !== "80" && u.port !== "443") return gagal(new Error("Port tidak diizinkan."));
    if (u.username || u.password) return gagal(new Error("Alamat tidak valid."));
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && ipPribadi(host)) return gagal(new Error("Alamat tidak diizinkan."));
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(u, {
      method, lookup: lookupAman,
      headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "id,en;q=0.7", "Accept-Encoding": "gzip, deflate, br", ...headers },
    }, (res) => {
      const kode = res.statusCode || 0;
      if (kode >= 300 && kode < 400 && res.headers.location) {
        res.resume();
        if (method !== "GET" || sisa <= 0) return gagal(new Error("Terlalu banyak pengalihan."));
        let tujuan; try { tujuan = new URL(res.headers.location, u).href; } catch { return gagal(new Error("Pengalihan tidak valid.")); }
        return ambil(tujuan, { headers, sisa: sisa - 1 }).then(selesai, gagal); // alamat tujuan diperiksa ulang dari awal
      }
      if (kode < 200 || kode >= 300) { res.resume(); return gagal(new Error("HTTP " + kode)); }
      const jenis = String(res.headers["content-type"] || "");
      if (jenis && !/text\/|html|xml|json/i.test(jenis)) { res.resume(); return gagal(new Error("Bukan halaman web.")); }
      const enc = String(res.headers["content-encoding"] || "").toLowerCase();
      const dekode = enc === "gzip" ? zlib.createGunzip() : enc === "br" ? zlib.createBrotliDecompress() : enc === "deflate" ? zlib.createInflate() : null;
      const alir = dekode ? res.pipe(dekode) : res;
      const potongan = []; let total = 0, selesaiSudah = false;
      const tutup = () => {
        if (selesaiSudah) return; selesaiSudah = true;
        const buf = Buffer.concat(potongan);
        let label = (jenis.match(/charset=([\w-]+)/i) || buf.subarray(0, 4096).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1] || "utf-8";
        let teks; try { teks = new TextDecoder(label).decode(buf); } catch { teks = buf.toString("utf8"); }
        selesai({ teks, urlAkhir: u.href });
      };
      alir.on("data", (c) => {
        total += c.length; potongan.push(c);
        if (total > MAKS_BYTE) { res.destroy(); if (dekode) dekode.destroy(); tutup(); } // cukup: bagian awal halaman sudah memuat artikel
      });
      alir.on("end", tutup);
      alir.on("close", tutup);
      alir.on("error", (e) => (selesaiSudah ? null : (selesaiSudah = true, gagal(e))));
    });
    req.setTimeout(BATAS_WAKTU, () => req.destroy(new Error("Waktu habis.")));
    req.on("error", gagal);
    if (body) req.write(body);
    req.end();
  });
}

// ---------- Google Berita: tautan pembungkus -> alamat situs asli ----------
// Format lama: alamat asli ada di dalam kode (base64). Format baru ("AU_yqL...") harus ditanyakan ke Google.
function dekodeLama(id) {
  try {
    let b = Buffer.from(String(id).replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (b[0] === 0x08 && b[1] === 0x13 && b[2] === 0x22) b = b.subarray(3);
    if (b.length >= 3 && b[b.length - 3] === 0xd2 && b[b.length - 2] === 0x01 && b[b.length - 1] === 0x00) b = b.subarray(0, -3);
    let panjang = b[0], mulai = 1;
    if (panjang >= 0x80) { panjang = (b[0] & 0x7f) | (b[1] << 7); mulai = 2; }
    const s = b.subarray(mulai, mulai + panjang).toString("utf8");
    return /^https?:\/\/[^\s]+$/.test(s) ? s : null;
  } catch { return null; }
}

async function dekodeBaru(id) {
  let sg = null, ts = null;
  for (const jalur of [`https://news.google.com/rss/articles/${id}`, `https://news.google.com/articles/${id}`]) {
    try {
      const { teks } = await ambil(jalur);
      sg = (teks.match(/data-n-a-sg="([^"]+)"/) || [])[1];
      ts = (teks.match(/data-n-a-ts="([^"]+)"/) || [])[1];
      if (sg && ts) break;
    } catch {}
  }
  if (!sg || !ts) return null;
  const dalam = JSON.stringify(["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(ts), sg]);
  const badan = "f.req=" + encodeURIComponent(JSON.stringify([[["Fbv4je", dalam, null, "generic"]]]));
  const { teks } = await ambil("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
    method: "POST", body: badan,
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "Content-Length": Buffer.byteLength(badan) },
  });
  const m = teks.match(/\["wrb\.fr","Fbv4je","((?:[^"\\]|\\.)*)"/);
  if (!m) return null;
  const hasil = JSON.parse(JSON.parse('"' + m[1] + '"'))[1];
  return /^https?:\/\/[^\s]+$/.test(hasil || "") ? hasil : null;
}

async function urlAsli(link) {
  let u; try { u = new URL(link); } catch { return null; }
  if (u.hostname !== "news.google.com") return u.href; // bukan tautan pembungkus
  const id = (u.pathname.match(/\/(?:rss\/)?articles\/([^/?]+)/) || [])[1];
  if (!id) return null;
  const lama = dekodeLama(id);
  if (lama && !/^https?:\/\/news\.google\.com\//.test(lama)) return lama;
  try {
    const baru = await dekodeBaru(id);
    return baru && !/^https?:\/\/news\.google\.com\//.test(baru) ? baru : null;
  } catch { return null; }
}

// ---------- Ekstraksi isi halaman ----------
const ENTITAS = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };
const dekodeEntitas = (s) => String(s ?? "").replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === "#") {
    const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    try { return String.fromCodePoint(n); } catch { return m; }
  }
  return ENTITAS[e.toLowerCase()] ?? m;
});
const teksBersih = (html) => dekodeEntitas(String(html).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

function metaIsi(html, nama) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const atr = {};
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) atr[m[1].toLowerCase()] = m[2] ?? m[3];
    if ((atr.property || atr.name || "").toLowerCase() === nama && atr.content) return dekodeEntitas(atr.content).trim();
  }
  return "";
}

// Paragraf yang jelas bukan isi berita (iklan, ajakan, hak cipta, dll.)
const BUKAN_ISI = /baca juga|baca:|simak juga|simak video|lihat juga|advertisement|iklan|scroll to continue|ikuti (kami|saluran)|follow (us|kami)|subscribe|berlangganan|cookie|hak cipta|copyright|©|all rights reserved|download aplikasi|whatsapp channel|google news|dapatkan (update|berita)|klik di sini|artikel ini telah tayang|javascript/i;

function potongKalimat(s, maks) {
  if (s.length <= maks) return s;
  const potong = s.slice(0, maks);
  const titik = Math.max(potong.lastIndexOf(". "), potong.lastIndexOf("? "), potong.lastIndexOf("! "));
  return titik > maks * 0.5 ? potong.slice(0, titik + 1) : potong.replace(/\s+\S*$/, "") + "…";
}

function ekstrak(html, urlDasar) {
  const jadiUrl = (v) => { try { const u = new URL(v, urlDasar); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch { return ""; } };
  const gambar = jadiUrl(metaIsi(html, "og:image") || metaIsi(html, "og:image:url") || metaIsi(html, "twitter:image"));
  const deskripsi = metaIsi(html, "og:description") || metaIsi(html, "description");
  const judul = metaIsi(html, "og:title");

  let badan = html.replace(/<!--[\s\S]*?-->/g, "");
  for (const t of ["script", "style", "noscript", "svg", "iframe", "form", "nav", "header", "footer", "aside", "figure", "button", "select", "template"])
    badan = badan.replace(new RegExp(`<${t}\\b[\\s\\S]*?</${t}>`, "gi"), " ");
  // Utamakan isi <article> (yang terpanjang); bila tidak ada, pakai <main>, lalu seluruh halaman
  const kandidat = [...badan.matchAll(/<article\b[\s\S]*?<\/article>/gi)].map((m) => m[0]).sort((a, b) => b.length - a.length);
  const wadah = kandidat[0] || (badan.match(/<main\b[\s\S]*?<\/main>/i) || [])[0] || badan;

  const paragraf = [], lihat = new Set();
  for (const m of wadah.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const t = teksBersih(m[1]);
    if (t.length < 50 || BUKAN_ISI.test(t) || lihat.has(t)) continue;
    lihat.add(t);
    paragraf.push(potongKalimat(t, 700));
    if (paragraf.length >= 3) break;
  }
  if (!paragraf.length && deskripsi.length >= 30) paragraf.push(potongKalimat(deskripsi, 700));
  return { gambar, paragraf, deskripsi: potongKalimat(deskripsi, 300), judul };
}

// ---------- Antarmuka: satu fungsi untuk server.js ----------
const cache = new Map(); // link -> { t, ok, v }
const berjalan = new Map();

async function proses(link) {
  const asli = await urlAsli(link);
  if (!asli) return { tersedia: false, urlAsli: null };
  const { teks, urlAkhir } = await ambil(asli);
  const e = ekstrak(teks, urlAkhir);
  return { tersedia: e.paragraf.length > 0, gambar: e.gambar, paragraf: e.paragraf, urlAsli: urlAkhir };
}

function ambilArtikel(link) {
  if (typeof link !== "string" || !link) return Promise.resolve({ tersedia: false, urlAsli: null });
  const c = cache.get(link);
  if (c && Date.now() - c.t < (c.ok ? SEGAR_MS : GAGAL_MS)) return Promise.resolve(c.v);
  if (berjalan.has(link)) return berjalan.get(link); // beberapa pengunjung bersamaan memakai satu unduhan
  const p = (async () => {
    let v, ok = true;
    try {
      v = await Promise.race([proses(link), new Promise((_, no) => setTimeout(() => no(new Error("Waktu habis.")), BATAS_TOTAL).unref())]);
    } catch { v = { tersedia: false, urlAsli: null }; ok = false; }
    if (!v.tersedia) ok = false;
    cache.set(link, { t: Date.now(), ok, v });
    while (cache.size > MAKS_CACHE) cache.delete(cache.keys().next().value);
    return v;
  })().finally(() => berjalan.delete(link));
  berjalan.set(link, p);
  return p;
}

// ---------- Ringkasan untuk kartu timeline: paragraf pertama saja ----------
// Berita sering dibuka dengan "JAKARTA, KOMPAS.com - ..." (nama kota dan media). Bagian itu dibuang supaya cuplikan langsung berisi isi berita.
const KEPALA_BERITA = [
  /^(?:[A-Z][\p{L} ]{1,25},\s*)?[\p{L}0-9 ]{2,25}\.(?:com|co\.id|id|tv)\s*[-–—]{1,2}\s+/iu, // "LEBAK, KOMPAS.com - " / "TRIBUNBANTEN.COM - " (huruf besar/kecil sama saja)
  /^[\p{L}0-9]+\.(?:com|co\.id|id|tv),\s*[A-Z][\p{L} ]{1,25}\s*[-–—]{1,2}\s+/iu,              // "Liputan6.com, Jakarta - "
  /^[A-Z][\p{L} ]{1,25},\s*[A-Z][\p{L}0-9.]*(?: [A-Z][\p{L}0-9.]*){0,3}\s*[-–—]{1,2}\s+/u,   // "Jakarta, CNBC Indonesia - "
];
function tanpaKepala(t) {
  for (const re of KEPALA_BERITA) { const sisa = t.replace(re, ""); if (sisa !== t && sisa.length >= 40) return sisa; }
  return t;
}

// Hanya membaca hasil yang sudah ada di memori (tidak mengunduh apa pun). Kosong bila belum/tidak tersedia.
function ringkasanDariCache(link, maks = 280) {
  const c = cache.get(link);
  const p = c && c.ok && c.v.paragraf && c.v.paragraf[0];
  return p ? potongKalimat(tanpaKepala(p), maks) : "";
}

// Menyiapkan cuplikan beberapa berita sekaligus (paling banyak \"serentak\" unduhan bersamaan, supaya situs berita dan server tidak terbebani).
// Menunggu paling lama \"tunggu\" ms; yang belum selesai terus berjalan di latar belakang dan siap pada permintaan berikutnya.
function siapkanRingkasan(links, { tunggu = 4000, serentak = 4 } = {}) {
  const perlu = [...new Set(links)].filter((l) => { const c = cache.get(l); return !(c && Date.now() - c.t < (c.ok ? SEGAR_MS : GAGAL_MS)); });
  if (!perlu.length) return Promise.resolve();
  let i = 0;
  const pekerja = async () => { while (i < perlu.length) await ambilArtikel(perlu[i++]); }; // ambilArtikel tidak pernah melempar galat
  const semua = Promise.all(Array.from({ length: Math.min(serentak, perlu.length) }, pekerja));
  return Promise.race([semua, new Promise((selesai) => { const t = setTimeout(selesai, tunggu); t.unref?.(); })]);
}

module.exports = { ambilArtikel, ringkasanDariCache, siapkanRingkasan, ekstrak, dekodeLama, ipPribadi, ambil, urlAsli };
