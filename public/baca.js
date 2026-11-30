// Halaman baca: satu berita, video YouTube, atau laporan, dibuka dari timeline (alamat #baca/<id>).
//  - Berita : judul, gambar, keterangan (kategori, sumber, waktu), 2-3 paragraf pertama, lalu tombol menuju situs aslinya.
//  - Video  : gambar sampul (diputar di tempat setelah diklik), ringkasan, dan tombol menuju YouTube.
//  - Laporan: judul, keterangan, isi lengkap laporan, dan titik lokasi bila ada.
// Isinya diambil dari /api/baca/<id>. Fungsi buatMeta() dan variabel WARNA berasal dari app.js.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
  const JUDUL_DASAR = document.title;
  const kotak = $("baca-isi");
  let idSekarang = null, status = "kosong", nomor = 0; // status: kosong | memuat | siap | galat

  function rangka() {
    const garis = (cls) => el("div", { className: "rangka " + cls });
    kotak.replaceChildren(el("div", { className: "baca-artikel baca-memuat", role: "status", "aria-label": "Memuat..." },
      garis("r-judul"), garis("r-gambar"), garis("r-meta"), garis("r-teks"), garis("r-teks"), garis("r-teks r-pendek")));
  }

  function galat(pesan) {
    status = "galat";
    document.title = JUDUL_DASAR;
    kotak.replaceChildren(el("div", { className: "baca-artikel baca-galat" },
      el("h2", { textContent: "Informasi tidak dapat dibuka" }),
      el("p", { textContent: pesan }),
      el("a", { className: "btn", href: "#timeline", textContent: "Ke Timeline" })));
  }

  // Tombol menuju situs sumber (tab baru). Alamat sudah diperiksa server, di sini dipastikan hanya http/https.
  function tombolSumber(href, teks) {
    let ok = false; try { ok = /^https?:$/.test(new URL(href).protocol); } catch {}
    return ok ? el("a", { className: "btn", href, target: "_blank", rel: "noopener noreferrer", textContent: teks }) : null;
  }

  function videoYoutube(d) {
    const idv = d.videoId;
    if (!/^[\w-]{11}$/.test(idv || "")) return null;
    const bungkus = el("div", { className: "baca-video" });
    const putar = el("button", { type: "button", className: "baca-putar", "aria-label": "Putar video: " + d.title },
      el("img", { src: `https://i.ytimg.com/vi/${idv}/hqdefault.jpg`, alt: "", referrerPolicy: "no-referrer", loading: "lazy" }),
      el("span", { className: "ikon-putar", "aria-hidden": "true", textContent: "▶" }));
    putar.onclick = () => {
      const f = el("iframe", { src: `https://www.youtube-nocookie.com/embed/${idv}?autoplay=1&rel=0`, title: d.title, allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin" });
      f.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
      bungkus.replaceChildren(f);
    };
    bungkus.append(putar);
    return bungkus;
  }

  function tampilkan(d) {
    status = "siap";
    document.title = d.title + " - Infohub";
    const art = el("article", { className: "baca-artikel" });
    art.style.setProperty("--c", WARNA[d.kategori?.[0]] || "#5b6b70");
    if (d.penting) art.classList.add("penting");
    art.append(el("h2", { textContent: d.title }));

    const meta = buatMeta(d, { tampilBaru: false });
    if (!d.verified) meta.prepend(el("span", { className: "belum-ver", textContent: "Belum diverifikasi (hanya terlihat oleh admin)" }));

    if (d.tipe === "laporan") {
      art.append(meta, el("div", { className: "baca-teks" }, el("p", { className: "isi-laporan", textContent: d.isi })));
      if (Number.isFinite(d.lat) && Number.isFinite(d.lng)) {
        const lat = d.lat.toFixed(5), lng = d.lng.toFixed(5);
        art.append(el("p", { className: "baca-lokasi" },
          el("span", { textContent: `Titik lokasi laporan: ${lat}, ${lng} ` }),
          el("a", { href: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, target: "_blank", rel: "noopener noreferrer", textContent: "Buka di Google Maps ↗" })));
      }
    } else if (d.platform === "youtube") {
      const v = videoYoutube(d);
      if (v) art.append(v);
      art.append(meta);
      if (d.isi) art.append(el("div", { className: "baca-teks" }, el("p", { textContent: d.isi })));
      const t = tombolSumber(d.link, "Tonton di YouTube ↗");
      if (t) art.append(el("div", { className: "baca-lanjut" }, el("p", { textContent: "Ingin menonton langsung di YouTube?" }), t));
    } else {
      if (d.gambar) {
        const img = el("img", { src: d.gambar, alt: "", loading: "eager", referrerPolicy: "no-referrer" });
        const fig = el("figure", { className: "baca-gambar" }, img);
        img.onerror = () => fig.remove(); // gambar dari situs lain bisa gagal dimuat; halaman tetap rapi tanpa gambar
        art.append(fig);
      }
      art.append(meta);
      if (d.paragraf?.length) art.append(el("div", { className: "baca-teks" }, ...d.paragraf.map((p) => el("p", { textContent: p }))));
      const t = tombolSumber(d.linkAsli || d.link, `Buka di ${d.source || "situs sumber"} ↗`);
      const bagian = el("div", { className: "baca-lanjut" });
      bagian.append(el("p", { textContent: d.tersedia ? "Ingin membaca versi lengkapnya?" : "Pratinjau berita ini belum bisa ditampilkan. Anda dapat membacanya langsung di situs sumbernya." }));
      if (t) bagian.append(t);
      art.append(bagian);
      if (d.tersedia) art.append(el("p", { className: "baca-hakcipta", textContent: `Cuplikan dari ${d.source || "situs sumber"}. Hak cipta isi berita ada pada penerbit aslinya.` }));
    }
    kotak.replaceChildren(art);
  }

  async function buka(id) {
    if (!id) return galat("Alamat informasi tidak lengkap.");
    if (id === idSekarang && status !== "galat") return; // sudah dimuat (tampil() bisa terpanggil lagi saat status login berubah)
    idSekarang = id; status = "memuat";
    const saya = ++nomor;
    rangka();
    try {
      const r = await fetch("/api/baca/" + encodeURIComponent(id));
      const d = await r.json().catch(() => ({}));
      if (saya !== nomor) return; // pengguna sudah pindah ke informasi lain
      if (!r.ok) return galat(d.error || `Terjadi kesalahan (${r.status}).`);
      tampilkan(d);
    } catch {
      if (saya === nomor) galat("Tidak dapat terhubung ke server. Periksa koneksi internet lalu coba lagi.");
    }
  }

  function tutup() { nomor++; idSekarang = null; status = "kosong"; kotak.replaceChildren(); document.title = JUDUL_DASAR; } // keluar dari halaman baca

  // Kembali: bila datang dari timeline/notifikasi, pakai riwayat browser (posisi gulir ikut kembali); bila dibuka dari tautan langsung, ke Timeline
  $("baca-kembali").onclick = () => { if (window.posisiKembali) history.back(); else location.hash = "#timeline"; };

  window.bacaSiaga = { buka, tutup };
})();
