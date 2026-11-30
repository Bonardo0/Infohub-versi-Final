// Nama kategori harus sama dengan KATEGORI di server.js dan api.js
const WARNA = {
  Megathrust: "#8b1e3f",
  Gempa: "#c62828",
  Tsunami: "#0f8b8d",
  "Tanah Longsor": "#8a5a2b",
  Banjir: "#2f4f7f",
  "Mitigasi & Kesiapsiagaan": "#2e7d32",
  "Evakuasi & Pengungsian": "#b87400",
  "Kebutuhan Relawan": "#1d6fb8",
  "Kajian & Riset": "#6b5bb5",
  "Informasi Umum": "#5b6b70",
};
// Filter timeline: Semua, Berita, Youtube, Laporan Masyarakat, Laporan Admin (laporan admin = sumber "Laporan GMLS")
const FILTER = {
  "Semua": () => true,
  "Berita": (i) => i.tipe === "berita" && i.platform !== "youtube",
  "Youtube": (i) => i.platform === "youtube",
  "Laporan Masyarakat": (i) => i.tipe === "laporan" && i.source === "Laporan Masyarakat",
  "Laporan Admin": (i) => i.tipe === "laporan" && i.source === "Laporan GMLS",
};
const REFRESH_DETIK = 300; // muat ulang otomatis tiap 5 menit

const $ = (id) => document.getElementById(id);
const rtf = new Intl.RelativeTimeFormat("id", { numeric: "auto" });
const baca = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const simpan = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

let data = null, aktif = "Semua", sisa = REFRESH_DETIK, ulangCuplikan = 0;
const dilihat = new Set(baca("dilihat", []));
const baru = new Set();

function lalu(ts) {
  const d = (ts - Date.now()) / 1000, a = Math.abs(d);
  if (a < 3600) return rtf.format(Math.round(d / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(d / 3600), "hour");
  return rtf.format(Math.round(d / 86400), "day");
}
const judulKata = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

function tandaiBaru(items) {
  if (dilihat.size) items.forEach((i) => { if (!dilihat.has(i.id) && Date.now() - i.ts < 864e5) baru.add(i.id); });
  items.forEach((i) => dilihat.add(i.id));
  simpan("dilihat", [...dilihat].slice(-500));
}

function render() {
  if (!data) return;
  const q = $("search").value.trim().toLowerCase();
  const cocok = data.items.filter((i) => !q || `${i.title} ${i.isi || ""} ${i.lokasi.join(" ")} ${i.source}`.toLowerCase().includes(q));

  // chip filter timeline + jumlah (selalu tampil, walau jumlahnya 0)
  const chips = $("chips");
  chips.replaceChildren();
  Object.entries(FILTER).map(([nama, cek]) => [nama, cocok.filter(cek).length]).forEach(([nama, n]) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.setAttribute("aria-pressed", String(aktif === nama));
    b.append(nama + " ");
    const c = document.createElement("b"); c.textContent = n; b.append(c);
    b.onclick = () => { aktif = nama; render(); };
    chips.append(b);
  });

  // daftar berita
  const feed = $("feed");
  feed.replaceChildren();
  const tampil = cocok.filter(FILTER[aktif] || FILTER.Semua);
  if (!tampil.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Belum ada informasi yang disetujui admin untuk pilihan ini. Coba perluas rentang waktu ke 7 atau 30 hari, atau hapus filter.";
    feed.append(li);
  }
  const admin = window.pengguna?.role === "admin";
  tampil.forEach((i) => feed.append(buatItem(i, admin ? tombolAdmin(i) : null)));
}

// Baris keterangan (tanda penting/terverifikasi, kategori, lokasi, sumber, waktu). Dipakai di kartu timeline dan di halaman baca.
function buatMeta(i, { tampilBaru = true } = {}) {
  const meta = document.createElement("div"); meta.className = "meta";
  const span = (cls, txt, title) => { const s = document.createElement("span"); if (cls) s.className = cls; s.textContent = txt; if (title) s.title = title; return s; };
  if (i.penting) meta.append(span("tag-penting", "PENTING"));
  if (tampilBaru && baru.has(i.id)) meta.append(span("new", "Baru"));
  if (i.verified) meta.append(span("ver", "✓ Terverifikasi"));
  if (i.platform === "youtube") meta.append(span("yt", "▶ YouTube", "Video di YouTube. Klik untuk membuka halaman videonya."));
  meta.append(span("cat", i.kategori.join(", ")));
  meta.append(span("", judulKata(i.lokasi.join(", "))));
  meta.append(span(i.source === "Laporan GMLS" ? "gmls" : "", i.source || "Sumber tidak diketahui"));
  if (i.ts) meta.append(span("", lalu(i.ts), new Date(i.ts).toLocaleString("id-ID")));
  return meta;
}

// Satu kartu berita/laporan. Dipakai di timeline dan di halaman Notifikasi (admin).
// Mengkliknya membuka halaman baca di dalam Infohub (#baca/<id>); tautan ke situs sumber ada di halaman itu.
function buatItem(i, aksi) {
  const li = document.createElement("li");
  li.className = "item";
  li.style.setProperty("--c", WARNA[i.kategori[0]] || "#5b6b70");
  if (i.tipe === "laporan") li.classList.add("laporan");
  if (i.penting) li.classList.add("penting");
  const a = document.createElement("a");
  a.href = "#baca/" + encodeURIComponent(i.id);
  a.onclick = () => { window.posisiKembali = { hash: location.hash || "#timeline", y: window.scrollY }; }; // supaya tombol Kembali mengembalikan posisi gulir
  const h = document.createElement("h2"); h.textContent = i.title; a.append(h);
  if (i.isi) { const p = document.createElement("p"); p.className = "isi"; p.textContent = i.isi; a.append(p); }
  li.append(a, buatMeta(i));
  if (aksi) li.append(aksi);
  return li;
}

// Tombol aksi admin: jalankan, lalu segarkan timeline dan jumlah notifikasi
function tombolAksi(teks, fn, cls = "") {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = teks; b.className = cls;
  b.onclick = async () => {
    b.disabled = true;
    try { await fn(); await muat(); await window.muatAntrian?.(); }
    catch (e) { if (e.message !== "Dibatalkan.") alert(e.message); b.disabled = false; }
  };
  return b;
}

// Judul untuk teks konfirmasi (dipotong bila terlalu panjang)
const potongJudul = (i) => (i.title.length > 80 ? i.title.slice(0, 80) + "..." : i.title);

// Tombol "Hapus" dengan popup konfirmasi. Dipakai di timeline dan di halaman Notifikasi.
function tombolHapus(i) {
  return tombolAksi("Hapus", async () => {
    const laporan = i.tipe === "laporan";
    const ya = await Dialog.konfirmasi({
      judul: laporan ? "Hapus laporan ini?" : "Hapus berita ini?",
      isi: laporan ? `"${potongJudul(i)}" akan dihapus permanen dan tidak bisa dikembalikan.` : `"${potongJudul(i)}" tidak akan ditampilkan lagi di website.`,
      ya: "Ya, hapus", batal: "Batal",
    });
    if (!ya) throw new Error("Dibatalkan.");
    return window.apiSiaga(`/api/item/${i.id}`, { method: "DELETE" });
  }, "bahaya");
}

// Tombol "Verifikasi" dengan popup konfirmasi. Dipakai di halaman Notifikasi.
function tombolVerifikasi(i) {
  return tombolAksi("Verifikasi", async () => {
    const ya = await Dialog.konfirmasi({
      judul: i.tipe === "laporan" ? "Verifikasi laporan ini?" : "Verifikasi berita ini?",
      isi: `"${potongJudul(i)}" akan ditampilkan di timeline publik dengan tanda Terverifikasi.`,
      ya: "Ya, verifikasi", batal: "Batal",
    });
    if (!ya) throw new Error("Dibatalkan.");
    return window.apiSiaga(`/api/item/${i.id}/verifikasi`, { method: "POST" });
  }, "btn");
}

// Timeline admin: hanya tombol Hapus (persetujuan dilakukan di halaman Notifikasi)
function tombolAdmin(i) {
  const box = document.createElement("div");
  box.className = "aksi";
  box.append(tombolHapus(i));
  return box;
}

function status(pesan, galat = false) {
  $("dot").classList.toggle("err", galat);
  $("updated").textContent = pesan;
}
function info(teks) { $("notice").hidden = !teks; $("notice").textContent = teks || ""; }

async function muat(paksa = false) {
  const range = $("range").value;
  $("refresh").disabled = true;
  try {
    const r = await fetch(`/api/news?range=${range}${paksa ? "&force=1" : ""}`);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || `Server error ${r.status}`);
    tandaiBaru(d.items);
    data = d;
    simpan("terakhir-" + range, d);
    info(d.stale ? "Google Berita sedang tidak bisa dijangkau. Menampilkan data terakhir yang berhasil dimuat." : "");
    // Cuplikan berita diunduh server di latar belakang: bila sebagian belum siap, minta lagi sebentar lagi (paling banyak 2 kali)
    if (d.items.some((i) => i.tipe === "berita" && i.platform !== "youtube" && !i.isi) && ulangCuplikan < 2) { ulangCuplikan++; setTimeout(() => muat(), 7000); }
    status("Diperbarui " + new Date(d.updatedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }));
  } catch (e) {
    status("Gagal memuat", true);
    info(`${e.message} ${data ? "Menampilkan data terakhir." : "Periksa koneksi internet lalu coba lagi."}`);
  } finally {
    $("refresh").disabled = false;
    sisa = REFRESH_DETIK;
    render();
  }
}

$("refresh").onclick = () => { ulangCuplikan = 0; muat(true); };
$("range").onchange = () => { ulangCuplikan = 0; aktif = "Semua"; data = baca("terakhir-" + $("range").value, null); render(); muat(); };
$("search").oninput = render;

setInterval(() => {
  sisa--;
  if (sisa <= 0) muat();
  const m = Math.floor(sisa / 60), s = String(sisa % 60).padStart(2, "0");
  $("countdown").textContent = `Muat ulang otomatis dalam ${m}:${s}`;
}, 1000);
setInterval(render, 60000); // segarkan label "x menit lalu"

// Tampilkan data tersimpan dulu (berguna saat sinyal lemah), lalu ambil yang terbaru
data = baca("terakhir-" + $("range").value, null);
render();
muat();
