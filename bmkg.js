// Data gempa resmi BMKG (data.bmkg.go.id). Diambil dari server (bukan dari browser) karena BMKG
// tidak mengizinkan permintaan langsung dari halaman web (CORS). Wajib mencantumkan sumber: BMKG.
const BASE = "https://data.bmkg.go.id/DataMKG/TEWS/";
const CACHE_MS = 2 * 60 * 1000;
let cache = null;

// "Berpotensi tsunami" -> ya. "Tidak berpotensi tsunami" -> tidak.
const tsunami = (p) => /tsunami/i.test(p) && !/tidak\s+berpotensi/i.test(p);

function koordinat(g) {
  const [a, b] = String(g.Coordinates ?? "").split(",").map((x) => parseFloat(x)); // "lintang,bujur" bertanda
  if (Number.isFinite(a) && Number.isFinite(b)) return [a, b];
  const lat = parseFloat(g.Lintang), lng = parseFloat(g.Bujur); // cadangan: "6.90 LS", "105.59 BT"
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [/LU/i.test(g.Lintang) ? lat : -lat, /BB/i.test(g.Bujur) ? -lng : lng];
}

function normal(g, dirasakan) {
  const c = koordinat(g), ts = Date.parse(g.DateTime);
  if (!c || !Number.isFinite(ts)) return null;
  const potensi = String(g.Potensi ?? "");
  return {
    id: `bmkg-${ts}-${c[0]}-${c[1]}`, jenis: tsunami(potensi) ? "tsunami" : "gempa", dirasakan,
    lat: c[0], lng: c[1], ts, mag: parseFloat(g.Magnitude) || null,
    kedalaman: String(g.Kedalaman ?? ""), wilayah: String(g.Wilayah ?? ""), potensi, rasa: String(g.Dirasakan ?? ""),
  };
}

async function ambilJson(file) {
  const res = await fetch(BASE + file, { headers: { "User-Agent": "Mozilla/5.0 (SiagaLebakSelatan)" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error("BMKG HTTP " + res.status);
  return res.json();
}
const daftar = (j) => [].concat(j?.Infogempa?.gempa ?? []); // autogempa berisi satu objek, lainnya berisi daftar

// Hasil: gempa yang dirasakan (15 terakhir) + gempa yang berpotensi tsunami dari ketiga feed BMKG.
async function ambilBmkg() {
  if (cache && Date.now() - cache.time < CACHE_MS) return cache.data;
  const hasil = await Promise.allSettled(["gempadirasakan.json", "gempaterkini.json", "autogempa.json"].map(ambilJson));
  if (!hasil.some((h) => h.status === "fulfilled")) {
    return cache ? { ...cache.data, stale: true } : { items: [], galat: "Data BMKG belum bisa dimuat." };
  }
  const peta = new Map();
  hasil.forEach((h, i) => {
    if (h.status !== "fulfilled") return;
    daftar(h.value).forEach((g) => {
      const n = normal(g, i === 0);
      if (!n) return;
      const lama = peta.get(n.id);
      if (!lama) peta.set(n.id, n);
      else { lama.dirasakan = lama.dirasakan || n.dirasakan; lama.rasa = lama.rasa || n.rasa; }
    });
  });
  const items = [...peta.values()].filter((n) => n.jenis === "tsunami" || n.dirasakan).sort((a, b) => b.ts - a.ts);
  const data = { items, updatedAt: Date.now() };
  cache = { time: Date.now(), data };
  return data;
}

module.exports = { ambilBmkg };
