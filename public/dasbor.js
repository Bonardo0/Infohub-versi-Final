// Statistik di halaman Relawan & Lembaga (terlihat oleh semua pengunjung; hanya jumlah, tanpa data pribadi). Tiga tampilan dari data tabel relawan (tanpa library):
//  1. Kesiapan penugasan : Ready vs Sedang bertugas (angka + satu batang proporsi)
//  2. Sebaran lokasi tugas: batang per lokasi, terbagi "Sedang bertugas" dan "Menunggu konfirmasi"
//  3. Cluster Kebencanaan: diagram lingkaran (pie) + batang per cluster; warna tiap cluster sama di keduanya
//  4. Status kehadiran   : batang Aktif / Dalam perjalanan / Tidak aktif (jumlah muncul saat disorot)
// Ready = belum ada lokasi tugas yang dikonfirmasi admin. Sedang bertugas = lokasi tugas sudah dikonfirmasi admin.
// Dipanggil dari akun.js: window.dasborRelawan.render(daftar)
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
  // Cluster Kebencanaan (dulu "Keahlian"). Harus sama dengan KEAHLIAN di api.js. Isian lain yang mungkin ada di data lama ikut ditampilkan di bawahnya (abu-abu).
  const KEAHLIAN = ["Pencarian dan Pertolongan", "Pengungsian dan Perlindungan", "Logistik", "Kesehatan", "Pendidikan", "Pemulihan"];
  // Warna per cluster (palet kategorikal yang sudah divalidasi; satu cluster = satu warna di diagram dan batang). Enam warnanya sama dengan sebelumnya, jadi tabel SKOR di bawah tetap berlaku.
  const WARNA_KEAHLIAN = { "Pencarian dan Pertolongan": "#eb6834", "Pengungsian dan Perlindungan": "#008300", "Logistik": "#e87ba4", "Kesehatan": "#6250d6", "Pendidikan": "#2a78d6", "Pemulihan": "#eda100" };
  const WARNA_LAINNYA = "#8a9a9e"; // cluster di luar daftar (data lama)
  // Skor keterbedaan tiap pasang warna (terkecil dari selisih untuk buta warna dan penglihatan normal; hasil validate_palette.js).
  // Dipakai untuk menempatkan irisan: pasangan warna yang mirip tidak ditaruh bersebelahan.
  const SKOR = { "#eb6834|#008300": 3.2, "#6250d6|#2a78d6": 4.5, "#e87ba4|#eda100": 5.8, "#eb6834|#e87ba4": 7.6, "#008300|#2a78d6": 7.6, "#6250d6|#008300": 7.6,
    "#eb6834|#eda100": 9.7, "#e87ba4|#2a78d6": 13, "#008300|#eda100": 16.2, "#e87ba4|#008300": 17.6, "#6250d6|#e87ba4": 19.9, "#eb6834|#2a78d6": 24.7,
    "#eb6834|#6250d6": 29.1, "#eda100|#2a78d6": 29.6, "#6250d6|#eda100": 32.8 };
  const skor = (a, b) => (a === b ? 0 : (SKOR[a + "|" + b] ?? SKOR[b + "|" + a] ?? 8)); // pasangan tak dikenal (abu-abu) dianggap cukup
  const MAKS_LOKASI = 8; // lokasi di atas ini dilipat menjadi "Lainnya"
  const judulKata = (s) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  const persen = (n, total) => (total ? Math.round((n / total) * 100) : 0);

  // ---- Tooltip: satu elemen dipakai bersama; muncul saat disorot mouse atau difokus keyboard ----
  let tip = null;
  function tipEl() {
    if (!tip) { tip = el("div", { className: "dv-tip", role: "tooltip", hidden: true }); document.body.append(tip); }
    return tip;
  }
  function pasangTip(elemen, baris) {
    const tampil = (x, y) => {
      const t = tipEl();
      t.replaceChildren(...baris.map((b, i) => el(i ? "span" : "strong", { textContent: b })));
      t.hidden = false;
      const w = t.offsetWidth, h = t.offsetHeight;
      t.style.left = Math.max(8, Math.min(x + 12, window.innerWidth - w - 8)) + "px";
      t.style.top = Math.max(8, y - h - 12 < 8 ? y + 16 : y - h - 12) + "px";
    };
    const sembunyi = () => { if (tip) tip.hidden = true; };
    elemen.addEventListener("mousemove", (e) => tampil(e.clientX, e.clientY));
    elemen.addEventListener("mouseleave", sembunyi);
    elemen.addEventListener("focus", () => { const r = elemen.getBoundingClientRect(); tampil(r.left + r.width / 2, r.top); });
    elemen.addEventListener("blur", sembunyi);
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && tip) tip.hidden = true; });

  const kosong = (teks) => el("p", { className: "dv-kosong", textContent: teks });
  const kunci = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();

  // ---- 1. Kesiapan penugasan ----
  // Yang data pribadinya sudah dihapus (riwayat saja) tidak lagi dihitung sebagai Ready, menunggu konfirmasi, atau bertugas.
  function gambarStatus(semua) {
    const daftar = semua.filter((r) => !r.dihapus);
    const w = $("dv-status"); w.replaceChildren();
    const total = daftar.length;
    if (!total) return w.append(kosong("Belum ada relawan atau lembaga terdaftar."));
    const tugas = daftar.filter((r) => r.bertugas).length, ready = total - tugas;
    const menunggu = daftar.filter((r) => !r.bertugas && r.lokasi).length; // Ready yang sudah punya lokasi dan menunggu konfirmasi
    const tile = (cls, nama, angka, ket) => el("div", { className: "dv-tile" },
      el("span", { className: "dv-kunci " + cls, "aria-hidden": "true" }),
      el("div", {}, el("div", { className: "dv-nama", textContent: nama }), el("div", { className: "dv-angka", textContent: String(angka) }), el("div", { className: "dv-ket", textContent: ket })));
    w.append(el("div", { className: "dv-tiles" },
      tile("c-ready", "Ready", ready, `${persen(ready, total)}% dari ${total} terdaftar`),
      tile("c-tugas", "Sedang bertugas", tugas, `${persen(tugas, total)}% dari ${total} terdaftar`)));

    // Batang proporsi (100%) dengan celah 2px antarsegmen
    const bar = el("div", { className: "dv-prop", role: "img", "aria-label": `Ready ${ready} dari ${total}, sedang bertugas ${tugas} dari ${total}` });
    [["c-ready", "Ready", ready], ["c-tugas", "Sedang bertugas", tugas]].forEach(([cls, nama, n]) => {
      if (!n) return;
      const seg = el("div", { className: "dv-seg " + cls, tabIndex: 0 });
      seg.style.flexGrow = String(n);
      seg.setAttribute("aria-label", `${nama}: ${n} (${persen(n, total)}%)`);
      pasangTip(seg, [nama, `${n} dari ${total} (${persen(n, total)}%)`]);
      bar.append(seg);
    });
    w.append(bar);
    if (menunggu && window.pengguna?.role !== "admin") { // pengunjung lain: hanya keterangan, tanpa tombol ke tabel admin
      w.append(el("p", { className: "dv-catatan" }, `${menunggu} dari ${ready} Ready sudah punya lokasi tugas dan menunggu konfirmasi admin.`));
    } else if (menunggu) {
      const tombol = el("button", { type: "button", className: "btn sekunder dv-tombol", textContent: "Lihat tabel" });
      tombol.onclick = () => { const t = $("tabel-judul"); t?.scrollIntoView({ behavior: "smooth", block: "start" }); };
      w.append(el("p", { className: "dv-catatan" },
        `${menunggu} dari ${ready} Ready sudah punya lokasi tugas dan menunggu konfirmasi Anda. `, tombol));
    }
  }

  // Baris batang bersama untuk grafik lokasi dan keahlian: label | batang | angka
  function baris(label, segmen, total, maks, deskripsi, tooltip) {
    const r = el("div", { className: "dv-baris", tabIndex: 0, role: "img", "aria-label": deskripsi });
    const track = el("div", { className: "dv-track" });
    const isi = el("div", { className: "dv-isi" });
    isi.style.width = maks ? (total / maks) * 100 + "%" : "0";
    segmen.forEach(([cls, n]) => {
      if (!n) return;
      const s = el("div", { className: "dv-seg" + (cls.startsWith("#") ? "" : " " + cls) }); // "#rrggbb" = warna langsung
      if (cls.startsWith("#")) s.style.background = cls;
      s.style.flexGrow = String(n); isi.append(s);
    });
    track.append(isi);
    r.append(el("span", { className: "dv-label", textContent: label, title: label }), track, el("span", { className: "dv-nilai" + (total ? "" : " nol"), textContent: String(total) }));
    pasangTip(r, tooltip);
    return r;
  }

  // ---- 2. Sebaran lokasi tugas ----
  function gambarLokasi(semua) {
    const daftar = semua.filter((r) => !r.dihapus); // penugasan yang berlaku saja
    const w = $("dv-lokasi"); w.replaceChildren();
    const per = new Map();
    let tanpa = 0;
    daftar.forEach((r) => {
      if (!r.lokasi || !r.lokasi.trim()) { tanpa++; return; }
      const k = kunci(r.lokasi);
      const e = per.get(k) || { nama: judulKata(r.lokasi.trim().replace(/\s+/g, " ")), tugas: 0, menunggu: 0 };
      if (r.bertugas) e.tugas++; else e.menunggu++;
      per.set(k, e);
    });
    if (!per.size) return w.append(kosong("Belum ada relawan dengan lokasi tugas."), ...(tanpa ? [el("p", { className: "dv-catatan", textContent: `${tanpa} relawan belum punya lokasi tugas.` })] : []));
    let lokasi = [...per.values()].sort((a, b) => (b.tugas + b.menunggu) - (a.tugas + a.menunggu) || a.nama.localeCompare(b.nama, "id"));
    if (lokasi.length > MAKS_LOKASI) {
      const sisa = lokasi.slice(MAKS_LOKASI - 1);
      lokasi = [...lokasi.slice(0, MAKS_LOKASI - 1), { nama: `Lainnya (${sisa.length} lokasi)`, tugas: sisa.reduce((a, e) => a + e.tugas, 0), menunggu: sisa.reduce((a, e) => a + e.menunggu, 0) }];
    }
    const maks = Math.max(...lokasi.map((e) => e.tugas + e.menunggu));
    w.append(el("div", { className: "dv-legenda" },
      el("span", {}, el("i", { className: "dv-kunci kecil c-tugas", "aria-hidden": "true" }), " Sedang bertugas"),
      el("span", {}, el("i", { className: "dv-kunci kecil c-ready", "aria-hidden": "true" }), " Menunggu konfirmasi")));
    const daftarEl = el("div", { className: "dv-daftar" });
    lokasi.forEach((e) => {
      const n = e.tugas + e.menunggu;
      daftarEl.append(baris(e.nama, [["c-tugas", e.tugas], ["c-ready", e.menunggu]], n, maks,
        `${e.nama}: ${n} relawan, ${e.tugas} sedang bertugas, ${e.menunggu} menunggu konfirmasi`,
        [e.nama, `${n} relawan`, `Sedang bertugas: ${e.tugas}`, `Menunggu konfirmasi: ${e.menunggu}`]));
    });
    w.append(daftarEl);
    if (tanpa) w.append(el("p", { className: "dv-catatan", textContent: `${tanpa} relawan belum punya lokasi tugas dan tidak ada di grafik ini.` }));
  }

  // ---- 3. Cluster Kebencanaan: diagram lingkaran + batang ----
  const NS = "http://www.w3.org/2000/svg";
  const svg = (tag, atr = {}) => { const e = document.createElementNS(NS, tag); for (const k in atr) e.setAttribute(k, atr[k]); return e; };
  // Susunan irisan: yang terbesar di atas, lalu urutan yang membuat warna mirip tidak bersebelahan (termasuk irisan terakhir dengan yang pertama)
  function susunIrisan(item) {
    if (item.length < 3) return item;
    const [awal, ...sisa] = item;
    let terbaik = item, nilai = -1;
    const coba = (urut, rest) => {
      if (!rest.length) {
        const sc = Math.min(...urut.map((x, i) => skor(x.warna, urut[(i + 1) % urut.length].warna)));
        if (sc > nilai) { nilai = sc; terbaik = urut; }
        return;
      }
      rest.forEach((x, i) => coba([...urut, x], rest.filter((_, k) => k !== i)));
    };
    coba([awal], sisa);
    return terbaik;
  }
  const kontras = (hex) => { // pilih tulisan putih atau gelap, mana yang lebih terbaca di atas warna irisan
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return 1.05 / (L + 0.05) >= (L + 0.05) / 0.0147 ? "#fff" : "#0f2a30"; // 0.0147 = luminansi relatif #0f2a30 + 0.05
  };
  function gambarPie(item, total) {
    const urut = susunIrisan(item);
    const R = 92, C = 100;
    const tampil = el("div", { className: "dv-pie" });
    const g = svg("svg", { viewBox: "0 0 200 200", role: "img", "aria-label": "Diagram lingkaran cluster kebencanaan: " + urut.map((x) => `${x.nama} ${x.n}`).join(", ") });
    const titik = (sudut) => [C + R * Math.cos(sudut), C + R * Math.sin(sudut)];
    let sudut = -Math.PI / 2; // mulai dari atas, searah jarum jam
    urut.forEach((x) => {
      const bagian = x.n / total, akhir = sudut + bagian * 2 * Math.PI;
      let irisan;
      if (urut.length === 1) irisan = svg("circle", { cx: C, cy: C, r: R });
      else {
        const [x1, y1] = titik(sudut), [x2, y2] = titik(akhir);
        irisan = svg("path", { d: `M${C},${C} L${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 ${bagian > 0.5 ? 1 : 0} 1 ${x2.toFixed(2)},${y2.toFixed(2)} Z` });
      }
      irisan.setAttribute("fill", x.warna); irisan.setAttribute("stroke", "#fff"); irisan.setAttribute("stroke-width", "2"); irisan.setAttribute("stroke-linejoin", "round"); // celah 2px antarirsan
      irisan.setAttribute("class", "dv-irisan"); irisan.setAttribute("tabindex", "0");
      irisan.setAttribute("aria-label", `${x.nama}: ${x.n} (${persen(x.n, total)}%)`);
      pasangTip(irisan, [x.nama, `${x.n} dari ${total} (${persen(x.n, total)}%)`]);
      g.append(irisan);
      if (bagian >= 0.1 && urut.length > 1) { // angka persen hanya di irisan yang cukup lebar
        const tengah = (sudut + akhir) / 2, t = svg("text", { x: (C + R * 0.62 * Math.cos(tengah)).toFixed(1), y: (C + R * 0.62 * Math.sin(tengah)).toFixed(1), "text-anchor": "middle", "dominant-baseline": "central", "class": "dv-pie-angka", "pointer-events": "none" });
        t.setAttribute("fill", kontras(x.warna)); t.textContent = persen(x.n, total) + "%"; g.append(t);
      }
      sudut = akhir;
    });
    tampil.append(g);
    return tampil;
  }

  function gambarKeahlian(daftar) {
    const w = $("dv-keahlian"); w.replaceChildren();
    if (!daftar.length) return w.append(kosong("Belum ada relawan atau lembaga terdaftar."));
    const hitung = new Map(KEAHLIAN.map((k) => [k, 0]));
    daftar.forEach((r) => { const k = (r.keahlian || "").trim() || "Belum diisi"; hitung.set(k, (hitung.get(k) || 0) + 1); });
    const urut = [...hitung.entries()].sort((a, b) => b[1] - a[1] || KEAHLIAN.indexOf(a[0]) - KEAHLIAN.indexOf(b[0]));
    const maks = Math.max(...urut.map(([, n]) => n), 1), total = daftar.length;
    const warna = (nama) => WARNA_KEAHLIAN[nama] || WARNA_LAINNYA;
    w.append(gambarPie(urut.filter(([, n]) => n > 0).map(([nama, n]) => ({ nama, n, warna: warna(nama) })), total));
    const daftarEl = el("div", { className: "dv-daftar" });
    urut.forEach(([nama, n]) => daftarEl.append(baris(nama, [[warna(nama), n]], n, maks,
      `${nama}: ${n} relawan`, [nama, `${n} dari ${total} (${persen(n, total)}%)`])));
    w.append(daftarEl);
  }

  // ---- 4. Status kehadiran: Aktif / Dalam perjalanan / Tidak aktif (semua baris tabel, termasuk riwayat) ----
  // Warna dari palet yang sudah divalidasi; setiap batang juga berlabel dan berangka, jadi warna bukan satu-satunya penanda.
  const STATUS = [["aktif", "Aktif", "#008300"], ["dalam perjalanan", "Dalam perjalanan", "#eda100"], ["tidak aktif", "Tidak aktif", "#eb6834"]];
  function gambarKehadiran(daftar) {
    const w = $("dv-kehadiran"); if (!w) return; w.replaceChildren();
    if (!daftar.length) return w.append(kosong("Belum ada relawan atau lembaga terdaftar."));
    const total = daftar.length;
    const n = (k) => daftar.filter((r) => r.status === k).length;
    const maks = Math.max(...STATUS.map(([k]) => n(k)), 1);
    const el_ = el("div", { className: "dv-daftar" });
    STATUS.forEach(([k, nama, warna]) => {
      const jml = n(k);
      el_.append(baris(nama, [[warna, jml]], jml, maks, `${nama}: ${jml} relawan dan lembaga`, [nama, `${jml} dari ${total} (${persen(jml, total)}%)`]));
    });
    w.append(el_);
    const dihapus = daftar.filter((r) => r.dihapus).length;
    if (dihapus) w.append(el("p", { className: "dv-catatan", textContent: `Termasuk ${dihapus} yang sudah menghapus data pribadinya (tercatat Tidak aktif).` }));
  }

  window.dasborRelawan = {
    render(daftar) {
      if (!$("dv-status")) return;
      gambarStatus(daftar); gambarLokasi(daftar); gambarKeahlian(daftar); gambarKehadiran(daftar);
    },
  };
})();
