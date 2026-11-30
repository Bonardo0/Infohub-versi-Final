// Peta interaktif (Leaflet + OpenStreetMap): Situasi Terkini, filter, posko (admin), dan pemilih titik untuk laporan.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
  const ADA_LEAFLET = typeof L !== "undefined";
  const LEGENDA = [["gempa", "Gempa Dirasakan"], ["tsunami", "Peringatan Tsunami (BMKG)"], ["masyarakat", "Laporan Masyarakat"], ["gmls", "Laporan GMLS"], ["posko", "Posko Aktif"]];
  const NAMA = Object.fromEntries(LEGENDA);
  const SUMBER = ["BMKG", "Laporan Masyarakat", "Laporan GMLS", "Posko"];
  const PUSAT = [-6.9, 106.1];            // tampilan awal: Selat Sunda dan pesisir Lebak Selatan
  const REGION0 = [-8.0, 104.0, -5.0, 107.5];
  // Peta dibatasi ke Indonesia: tidak bisa digeser ke luar wilayah ini, dan zoom-out berhenti saat seluruh Indonesia sudah terlihat
  const BATAS_INDONESIA = [[-11.5, 94.5], [6.5, 141.5]]; // [selatan, barat], [utara, timur]
  const OPSI_BATAS = { maxBounds: BATAS_INDONESIA, maxBoundsViscosity: 1, minZoom: 3 };
  let data = null, besar = null, mini = null, grupBesar = null, grupMini = null, pilih = null;
  let modePosko = false, titikPosko = null, terbuka = null, menggambar = false, kontrolChip = null, lokasiku = null;
  const matikan = new Set();              // jenis yang disembunyikan lewat legenda
  const f = { sumber: "", jam: 24 };
  const admin = () => window.pengguna?.role === "admin";
  const waktu = (ts) => new Date(ts).toLocaleString("id-ID");
  const galatPeta = (box) => box.replaceChildren(el("p", { className: "peta-galat", textContent: 'Peta belum bisa dimuat. Jalankan "npm install", lalu mulai ulang server.' }));

  function tambahTile(m) {
    const t = data?.tile || { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: "&copy; OpenStreetMap contributors" };
    L.tileLayer(t.url, { attribution: t.attribution, maxZoom: 18, noWrap: true }).addTo(m);
  }

  // Zoom-out terjauh = zoom di mana seluruh Indonesia pas di layar (dihitung ulang saat ukuran peta berubah).
  // Nilainya boleh pecahan agar pas; begitu pengguna zoom-in, zoom kembali ke bilangan bulat.
  function batasiZoom(m) {
    const [[s, w], [n, e]] = BATAS_INDONESIA;
    const a = L.CRS.EPSG3857.latLngToPoint(L.latLng(n, w), 0), b = L.CRS.EPSG3857.latLngToPoint(L.latLng(s, e), 0);
    const sesuaikan = () => {
      const u = m.getSize();
      if (!u.x || !u.y) return; // peta sedang tersembunyi: tunggu sampai terlihat
      m.setMinZoom(Math.max(3, Math.log2(Math.min(u.x / (b.x - a.x), u.y / (b.y - a.y)))));
    };
    sesuaikan();
    m.on("resize", sesuaikan);
  }

  // ---- Data ----
  async function muat() {
    try {
      const r = await fetch("/api/peta");
      if (!r.ok) throw new Error();
      data = await r.json();
    } catch { if (!data) $("peta-info").textContent = "Data peta belum bisa dimuat."; }
    gambar();
  }

  // Satukan semua sumber menjadi satu daftar titik
  function semuaTitik() {
    const t = [];
    data.bmkg.items.forEach((g) => t.push({
      id: g.id, jenis: g.jenis, lat: g.lat, lng: g.lng, ts: g.ts, mag: g.mag, sumber: "BMKG",
      kategori: g.jenis === "tsunami" ? ["Tsunami", "Gempa"] : ["Gempa"],
      judul: `${g.mag ? "M " + g.mag.toFixed(1) + " - " : ""}${g.wilayah}`,
      wilayah: g.wilayah, kedalaman: g.kedalaman, potensi: g.potensi, rasa: g.rasa,
    }));
    data.laporan.forEach((l) => t.push({
      id: l.id, jenis: l.sumber === "Laporan GMLS" ? "gmls" : "masyarakat", lat: l.lat, lng: l.lng, ts: l.ts, sumber: l.sumber,
      kategori: [l.kategori], judul: l.judul, kat: l.kategori, lokasi: l.lokasi, isi: l.isi, penting: l.penting,
    }));
    data.posko.forEach((p) => t.push({
      id: p.id, jenis: "posko", lat: p.lat, lng: p.lng, ts: 0, sumber: "Posko", kategori: [], aktif: p.aktif, judul: p.nama, nama: p.nama,
      ket: p.keterangan || "",
    }));
    return t;
  }

  // Posko selalu tampil (tidak terkena filter waktu)
  function lolos(t, s) {
    if (s.sumber && t.sumber !== s.sumber) return false;
    if (t.jenis !== "posko") {
      if (Date.now() - t.ts > s.jam * 36e5) return false;
    }
    return true;
  }

  // ---- Penanda ----
  const SEJAM = 36e5;
  const lalu = (ts) => {
    const m = Math.max(0, Math.round((Date.now() - ts) / 6e4));
    if (m < 1) return "Baru saja";
    if (m < 60) return `${m} menit lalu`;
    if (m < 1440) return `${Math.floor(m / 60)} jam lalu`;
    return `${Math.floor(m / 1440)} hari lalu`;
  };
  // Skala kekuatan gempa (standar umum magnitudo)
  const kekuatan = (m) => !m ? null : m < 3 ? ["Kecil", "k1"] : m < 4 ? ["Ringan", "k2"] : m < 5 ? ["Sedang", "k3"] : m < 6 ? ["Cukup kuat", "k4"] : ["Kuat", "k5"];
  const perlu = (t) => t.jenis === "tsunami" || (t.jenis === "gempa" && Date.now() - t.ts < SEJAM) || t.penting; // titik yang berdenyut

  function ikon(t, terpilih) {
    const quake = t.jenis === "gempa" || t.jenis === "tsunami";
    const s = quake ? Math.max(20, Math.min(40, Math.round(10 + (t.mag || 4) * 4))) : 26;
    const isiPin = t.jenis === "posko" ? "P" : (t.jenis === "gempa" && s >= 26 && t.mag) ? t.mag.toFixed(1) : "";
    return L.divIcon({
      className: "pin-wrap" + (terpilih ? " terpilih" : ""), iconSize: [s, s], iconAnchor: [s / 2, s / 2], popupAnchor: [0, -s / 2 - 2],
      html: `<span class="pin-halo halo-${t.jenis}${perlu(t) ? " berdenyut" : ""}"></span>`
        + `<span class="pin pin-${t.jenis}${t.aktif === false ? " mati" : ""}" style="width:${s}px;height:${s}px">${isiPin}</span>`
        + (t.penting ? '<span class="pin-lencana" aria-hidden="true">!</span>' : ""),
    });
  }

  async function ubahPosko(id, method, body) {
    try { await window.apiSiaga(`/api/posko/${id}`, { method, body }); await muat(); } catch (e) { alert(e.message); }
  }

  // Ikon kartu: "lokasi", "kategori", "waktu", "status" = file di /icons/peta/<nama>.svg; selain itu dianggap emoji
  const IKON_SVG = ["lokasi", "kategori", "waktu", "status"];
  const ik = (nama) => IKON_SVG.includes(nama) ? el("img", { src: `/icons/peta/${nama}.svg`, alt: "", width: 16, height: 16, className: "pop-svg" }) : nama;
  const baris = (ikonNama, label, nilai) => nilai ? el("div", { className: "pop-baris" },
    el("span", { className: "pop-ik", "aria-hidden": "true" }, ik(ikonNama)),
    el("span", { className: "pop-lbl", textContent: label }),
    el("span", { className: "pop-val", textContent: nilai })) : null;
  const rinciBox = (...r) => el("div", { className: "pop-rinci" }, ...r.filter(Boolean)); // baris kosong dibuang
  const lencana = (teks, kls) => el("span", { className: "pop-lencana " + (kls || ""), textContent: teks });

  // Kartu detail. Dibuat dengan DOM (bukan string HTML) supaya isi laporan tidak bisa menyisipkan kode
  function isiPopup(t) {
    const kartu = el("div", { className: `pop pop-${t.jenis}` });
    const kepala = el("div", { className: "pop-kepala" }, lencana(NAMA[t.jenis], "jenis"));
    if (t.ts) kepala.append(lencana(lalu(t.ts), "waktu"));
    if (t.jenis === "posko") kepala.append(lencana(t.aktif ? "● Aktif" : "○ Nonaktif", t.aktif ? "ok" : "mati"));
    kartu.append(kepala, el("h3", { className: "pop-judul", textContent: t.jenis === "gempa" || t.jenis === "tsunami" ? t.wilayah : t.judul }));
    if (t.lokasi) kartu.append(el("p", { className: "pop-lok" }, el("span", { className: "pop-ik", "aria-hidden": "true" }, ik("lokasi")), t.lokasi));

    if (t.jenis === "gempa" || t.jenis === "tsunami") {
      const k = kekuatan(t.mag);
      kartu.append(el("div", { className: "pop-mag" },
        el("div", { className: "pop-mag-angka" }, el("small", { textContent: "M" }), el("b", { textContent: t.mag ? t.mag.toFixed(1) : "-" })),
        el("div", { className: "pop-mag-info" },
          k ? el("span", { className: "pop-skala " + k[1], textContent: k[0] }) : "",
          el("span", { className: "pop-mag-ket", textContent: t.kedalaman ? "Kedalaman " + t.kedalaman : "Kedalaman tidak tersedia" }))));
      if (t.jenis === "tsunami") kartu.append(el("div", { className: "pop-alert bahaya" }, el("b", { textContent: "⚠ Berpotensi tsunami" }), el("span", { textContent: t.potensi || "Ikuti arahan BMKG dan BPBD setempat." })));
      else if (t.potensi) kartu.append(el("div", { className: "pop-alert aman", textContent: "✔ " + t.potensi }));
      kartu.append(rinciBox(baris("waktu", "Waktu", waktu(t.ts)), baris("lokasi", "Dirasakan", t.rasa)));
    } else if (t.jenis === "posko") {
      kartu.append(rinciBox(baris("📝", "Keterangan", t.ket || "Belum ada keterangan.")));
    } else {
      if (t.penting) kartu.append(el("div", { className: "pop-alert bahaya" }, el("b", { textContent: "⚠ Laporan prioritas" }), el("span", { textContent: "Ditandai penting oleh admin." })));
      kartu.append(rinciBox(baris("kategori", "Kategori", t.kat), baris("waktu", "Waktu", waktu(t.ts)), baris("status", "Status", "Terverifikasi admin")));
      if (t.isi) kartu.append(el("p", { className: "pop-isi", textContent: t.isi }));
    }

    const aksi = el("div", { className: "pop-aksi" });
    if (t.jenis === "masyarakat" || t.jenis === "gmls") aksi.append(el("a", { className: "pop-tbl utama", href: "#baca/" + encodeURIComponent(t.id), textContent: "Baca selengkapnya →" }));
    aksi.append(el("a", { className: "pop-tbl", href: `https://www.google.com/maps/dir/?api=1&destination=${t.lat},${t.lng}`, target: "_blank", rel: "noopener noreferrer", textContent: "Petunjuk arah" }));
    kartu.append(aksi);

    if (t.jenis === "posko" && admin()) {
      kartu.append(el("div", { className: "aksi pop-admin" },
        el("button", { type: "button", className: "btn sekunder", textContent: t.aktif ? "Nonaktifkan" : "Aktifkan", onclick: () => ubahPosko(t.id, "PATCH", { aktif: !t.aktif }) }),
        el("button", { type: "button", className: "btn sekunder", textContent: "Hapus", onclick: async () => { if (await Dialog.konfirmasi({ judul: "Hapus posko ini?", isi: `Posko "${t.nama}" akan dihapus dari peta.`, ya: "Ya, hapus", batal: "Batal" })) ubahPosko(t.id, "DELETE"); } })));
    }
    return kartu;
  }

  // ---- Legenda ----
  const pin = (j) => el("span", { className: `pin pin-${j} sw` });
  const hitung = (titik, j) => titik.filter((t) => t.jenis === j).length;

  function gambarLegenda(titik) {
    const ul = $("legenda"); ul.replaceChildren();
    LEGENDA.forEach(([j, label]) => {
      const b = el("button", { type: "button", className: "leg-btn", onclick: () => { matikan.has(j) ? matikan.delete(j) : matikan.add(j); gambar(); } }, pin(j), label + " ", el("b", { textContent: hitung(titik, j) }));
      b.setAttribute("aria-pressed", String(!matikan.has(j)));
      ul.append(el("li", {}, b));
    });
  }

  // ---- Kontrol melayang di atas peta ----
  function ringkasan(titik) { // chip di pojok kiri atas peta: jumlah per jenis, bisa diklik untuk menyaring (sama dengan legenda)
    if (!kontrolChip) return;
    kontrolChip.replaceChildren(...LEGENDA.map(([j, label]) => {
      const b = el("button", { type: "button", className: "chip-peta", title: label + ": klik untuk tampil/sembunyikan", onclick: () => { matikan.has(j) ? matikan.delete(j) : matikan.add(j); gambar(); } },
        el("span", { className: `pin pin-${j} sw` }), el("span", { className: "chip-nama", textContent: label.replace("Peringatan ", "").replace("Laporan ", "Lap. ") }), el("b", { textContent: hitung(titik, j) }));
      b.setAttribute("aria-pressed", String(!matikan.has(j)));
      return b;
    }));
  }

  function pasangKontrol(m) {
    const Chip = L.Control.extend({ options: { position: "topleft" }, onAdd() {
      kontrolChip = L.DomUtil.create("div", "chip-bar"); L.DomEvent.disableClickPropagation(kontrolChip); L.DomEvent.disableScrollPropagation(kontrolChip); return kontrolChip;
    } });
    new Chip().addTo(m);

    const Alat = L.Control.extend({ options: { position: "topright" }, onAdd() {
      const w = L.DomUtil.create("div", "alat-peta");
      const tbl = (teks, aria, fn) => { const b = el("button", { type: "button", className: "alat-tbl", textContent: teks, onclick: fn }); b.setAttribute("aria-label", aria); return b; };
      const cari = tbl("⌖ Cari Lokasi Saya", "Cari lokasi saya", () => {
        if (!navigator.geolocation) return alert("Peramban ini tidak mendukung pencarian lokasi.");
        cari.textContent = "Mencari lokasi..."; cari.disabled = true;
        navigator.geolocation.getCurrentPosition((p) => {
          cari.textContent = "⌖ Cari Lokasi Saya"; cari.disabled = false;
          const ll = [p.coords.latitude, p.coords.longitude];
          lokasiku?.remove();
          lokasiku = L.layerGroup([
            L.circle(ll, { radius: Math.min(p.coords.accuracy || 50, 2000), color: "#1f6feb", weight: 1, fillOpacity: .1, interactive: false }),
            L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: "pin-wrap", iconSize: [18, 18], iconAnchor: [9, 9], html: '<span class="saya-titik"></span>' }) }),
          ]).addTo(m);
          m.flyTo(ll, Math.max(m.getZoom(), 13), { duration: .8 });
        }, () => { cari.textContent = "⌖ Cari Lokasi Saya"; cari.disabled = false; alert("Lokasi tidak bisa dibaca. Periksa izin lokasi di peramban."); }, { timeout: 10000, enableHighAccuracy: true });
      });
      w.append(cari, tbl("⟲ Tampilan awal", "Kembali ke tampilan awal", () => m.flyTo(PUSAT, 9, { duration: .8 })));
      L.DomEvent.disableClickPropagation(w);
      return w;
    } });
    new Alat().addTo(m);
    m.zoomControl.setPosition("bottomright");
  }

  // ---- Menggambar ulang kedua peta ----
  function gambar() {
    if (!data) return;
    const semua = semuaTitik();
    if (mini) { // ringkasan 7 hari untuk halaman Timeline
      const m = semua.filter((t) => lolos(t, { sumber: "", jam: 168 }));
      grupMini.clearLayers();
      m.forEach((t) => L.marker([t.lat, t.lng], { icon: ikon(t), interactive: false, keyboard: false }).addTo(grupMini));
      const ul = $("legenda-mini"); ul.replaceChildren();
      LEGENDA.forEach(([j, label]) => ul.append(el("li", {}, pin(j), label + " ", el("b", { textContent: hitung(m, j) }))));
    }
    if (besar) {
      const cocok = semua.filter((t) => lolos(t, f));
      const tampil = cocok.filter((t) => !matikan.has(t.jenis));
      menggambar = true; grupBesar.clearLayers();
      tampil.forEach((t) => {
        const mk = L.marker([t.lat, t.lng], { icon: ikon(t), title: `${NAMA[t.jenis]}: ${t.judul}`, keyboard: true, riseOnHover: true })
          .bindPopup(isiPopup(t), { className: "popup-kartu", minWidth: 270, maxWidth: 300, autoPanPaddingTopLeft: [24, 80], autoPanPaddingBottomRight: [24, 24] })
          .addTo(grupBesar);
        mk.on("popupopen", () => { terbuka = t.id; mk.setIcon(ikon(t, true)); });
        mk.on("popupclose", () => { if (!menggambar) { terbuka = null; } mk.setIcon(ikon(t, false)); });
        if (t.id === terbuka) setTimeout(() => mk.openPopup(), 0); // data diperbarui otomatis: jangan tutup kartu yang sedang dibaca
      });
      menggambar = false;
      ringkasan(cocok);
      gambarLegenda(cocok);
      const bm = data.bmkg;
      const jam = bm.updatedAt ? new Date(bm.updatedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "";
      $("peta-info").textContent = (bm.galat ? bm.galat : `Data gempa: BMKG (diperbarui ${jam}${bm.stale ? ", data terakhir" : ""}).`)
        + " Laporan tampil setelah diverifikasi admin, di titik yang ditandai pelapor."
        + (tampil.length ? "" : " Tidak ada titik untuk filter ini.");
    }
  }

  // ---- Inisialisasi peta ----
  function siapMini() {
    const box = $("mini-peta");
    if (mini || !box) return;
    if (!ADA_LEAFLET) return galatPeta(box);
    mini = L.map(box, { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false }).setView(PUSAT, 8);
    tambahTile(mini);
    grupMini = L.layerGroup().addTo(mini);
    mini.on("click", () => { location.hash = "#peta"; });
    gambar();
  }

  function siapBesar() {
    const box = $("peta");
    if (besar || !box) return;
    if (!ADA_LEAFLET) return galatPeta(box);
    besar = L.map(box, OPSI_BATAS).setView(PUSAT, 9);
    tambahTile(besar);
    batasiZoom(besar);
    pasangKontrol(besar);
    grupBesar = L.layerGroup().addTo(besar);
    besar.on("click", (e) => { // admin: klik titik untuk posko baru
      if (!modePosko || !admin()) return;
      titikPosko = e.latlng;
      $("posko-titik").textContent = `Titik: ${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`;
      $("posko-err").textContent = "";
      $("dlg-posko").showModal();
    });
    gambar();
  }

  // ---- Filter ----
  const isi = (id, opsi, nilai) => $(id).replaceChildren(...opsi.map(([v, l]) => new Option(l, v, false, String(v) === String(nilai))));
  function siapFilter() {
    isi("f-sumber", [["", "Semua Sumber"], ...SUMBER.map((s) => [s, s])], "");
    isi("f-jam", [[24, "24 Jam Terakhir"], [168, "7 Hari Terakhir"], [720, "30 Hari Terakhir"]], 24);
    $("f-sumber").onchange = (e) => { f.sumber = e.target.value; gambar(); };
    $("f-jam").onchange = (e) => { f.jam = Number(e.target.value); gambar(); };
  }

  // ---- Posko (admin) ----
  function setModePosko(on) {
    modePosko = on;
    const b = $("posko-tambah");
    b.setAttribute("aria-pressed", String(on));
    b.textContent = on ? "Batal tambah posko" : "Tambah posko";
    $("peta").classList.toggle("mode-tambah", on);
  }
  $("posko-tambah").onclick = () => setModePosko(!modePosko);
  $("posko-batal").onclick = () => $("dlg-posko").close();
  $("form-posko").addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    try {
      await window.apiSiaga("/api/posko", { method: "POST", body: { nama: d.nama, keterangan: d.keterangan, lat: titikPosko.lat, lng: titikPosko.lng } });
      e.target.reset(); $("dlg-posko").close(); setModePosko(false); await muat();
    } catch (err) { $("posko-err").textContent = err.message; }
  });

  // ---- Pemilih titik untuk formulir laporan ----
  function siapPilih() {
    const box = $("peta-pilih");
    if (pilih || !box) return;
    if (!ADA_LEAFLET) return galatPeta(box);
    pilih = L.map(box, OPSI_BATAS).setView(PUSAT, 9);
    tambahTile(pilih);
    batasiZoom(pilih);
    let mk = null;
    const ket = (t) => { $("pilih-ket").textContent = t; };
    const dalam = (lat, lng) => { const [s, w, n, e] = data?.region || REGION0; return lat >= s && lat <= n && lng >= w && lng <= e; };
    const tulis = (lat, lng) => { $("lapor-lat").value = lat.toFixed(5); $("lapor-lng").value = lng.toFixed(5); $("pilih-hapus").hidden = false; };
    const taruh = (lat, lng, fokus) => {
      if (!dalam(lat, lng)) { ket("Titik di luar wilayah Banten / Selat Sunda. Pilih titik lain."); return false; }
      if (mk) mk.setLatLng([lat, lng]);
      else {
        mk = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ className: "pin-wrap", iconSize: [24, 24], iconAnchor: [12, 12], html: '<span class="pin pin-masyarakat" style="width:24px;height:24px"></span>' }) }).addTo(pilih);
        mk.on("dragend", () => { const p = mk.getLatLng(); tulis(p.lat, p.lng); });
      }
      if (fokus) pilih.setView([lat, lng], Math.max(pilih.getZoom(), 13));
      return true;
    };
    const hapus = () => { if (mk) { pilih.removeLayer(mk); mk = null; } $("lapor-lat").value = ""; $("lapor-lng").value = ""; $("pilih-hapus").hidden = true; };
    pilih.on("click", (e) => { if (taruh(e.latlng.lat, e.latlng.lng, false)) tulis(e.latlng.lat, e.latlng.lng); });
    const dariInput = () => { // mengetik koordinat (cadangan tanpa mouse)
      const lat = Number($("lapor-lat").value.trim().replace(",", ".")), lng = Number($("lapor-lng").value.trim().replace(",", "."));
      if ($("lapor-lat").value.trim() && $("lapor-lng").value.trim() && Number.isFinite(lat) && Number.isFinite(lng)) { if (taruh(lat, lng, true)) $("pilih-hapus").hidden = false; }
    };
    $("lapor-lat").addEventListener("input", dariInput);
    $("lapor-lng").addEventListener("input", dariInput);
    $("pilih-hapus").onclick = hapus;
    $("pilih-lokasiku").onclick = () => {
      if (!navigator.geolocation) return ket("Peramban ini tidak mendukung lokasi. Klik peta atau isi koordinat.");
      ket("Membaca lokasi...");
      navigator.geolocation.getCurrentPosition(
        (p) => { if (taruh(p.coords.latitude, p.coords.longitude, true)) { tulis(p.coords.latitude, p.coords.longitude); ket("Lokasi Anda ditandai. Geser penanda bila perlu."); } },
        () => ket("Lokasi tidak bisa dibaca. Klik peta atau isi koordinat."), { timeout: 10000 });
    };
    $("form-lapor").addEventListener("reset", () => setTimeout(hapus, 0));
  }

  // ---- Dipanggil dari akun.js ----
  window.petaSiaga = {
    tampilPeta() { siapBesar(); setTimeout(() => besar?.invalidateSize(), 50); muat(); },
    tampilPilih() { siapPilih(); setTimeout(() => pilih?.invalidateSize(), 50); },
    userBerubah() { $("posko-admin").hidden = !admin(); if (!admin()) setModePosko(false); muat(); },
  };

  siapFilter();
  muat().then(() => { siapFilter(); siapMini(); gambar(); });
  setInterval(muat, 120000); // segarkan data peta tiap 2 menit
})();
