// Login, halaman Relawan & Lembaga, Laporan Lapangan, dan Notifikasi (admin).
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
  const LABEL = { aktif: "Aktif", "tidak aktif": "Tidak Aktif", "dalam perjalanan": "Dalam Perjalanan" };
  const WARNA_STATUS = { aktif: "hijau", "tidak aktif": "merah", "dalam perjalanan": "oranye" };
  const IKON = { aktif: "✓", "tidak aktif": "✕", "dalam perjalanan": "➜" };
  const NAMA_SURAT = { pernyataan: "Surat Pernyataan Ketersediaan", rekomendasi: "Surat Rekomendasi Lembaga", tugas: "Surat Tugas Lembaga" };
  const HALAMAN = { "#peta": "peta", "#relawan": "relawan", "#laporan": "laporan", "#notifikasi": "notifikasi", "#log": "log", "#donasi": "donasi", "#tentang": "tentang" };
  let nomorTugas = 0; // permintaan penugasan terbaru (supaya jawaban lama tidak menimpa)
  let fotoTersimpan = null, suratTersimpan = {}; // foto dan surat yang sudah tersimpan di server (hanya saat memperbaiki pendaftaran)
  let modeEdit = false, verifikasiSaya = null; // perbaikan pendaftaran yang ditolak sedang dibuka / status verifikasi pendaftar yang login
  let user = null, daftar = [], antrian = { count: 0, items: [] }, filterNotif = "Semua", fotoData = null;
  const sudahDiterima = (r) => !r.verifikasi || r.verifikasi === "diterima"; // publik hanya menerima yang sudah diterima, jadi datanya tanpa kolom verifikasi
  const terbuka = new Set(); // baris detail relawan yang sedang dibuka (admin)
  const admin = () => user?.role === "admin";

  async function api(url, opsi = {}) {
    const r = await fetch(url, {
      method: opsi.method || "GET",
      headers: opsi.body ? { "Content-Type": "application/json" } : undefined,
      body: opsi.body ? JSON.stringify(opsi.body) : undefined,
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Kesalahan server (${r.status})`);
    return d;
  }
  window.apiSiaga = api; // dipakai juga oleh app.js

  const pesan = (id, teks, galat = false) => { const e = $(id); e.textContent = teks; e.className = galat ? "galat" : "ok"; };
  const data = (form) => Object.fromEntries(new FormData(form));
  const tgl = (t) => new Date(t + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });

  // ---- Akun ----
  function setUser(u) {
    user = u; window.pengguna = u;
    const pertama = !sesiSiap; sesiSiap = true;
    // Keluar/belum masuk saat berada di Laporan Lapangan: kembali ke timeline tanpa pesan
    if (!u && HALAMAN[location.hash] === "laporan") history.replaceState(null, "", "#timeline");
    const box = $("akun"); box.replaceChildren();
    if (u) {
      box.append(el("span", {}, "Halo, " + u.nama), el("span", { className: "peran", textContent: u.role === "admin" ? "Admin" : "Publik" }),
        ...(u.role === "admin" ? [] : [buatBel()]), // lonceng laporan penting hanya untuk pengguna publik
        el("button", { className: "btn", type: "button", textContent: "Keluar", onclick: async () => {
          const ya = await Dialog.konfirmasi({ judul: "Keluar dari akun?", isi: "Apakah Anda yakin ingin keluar dari akun ini?", ya: "Ya, keluar", batal: "Batal" });
          if (!ya) return;
          await api("/api/logout", { method: "POST" }); setUser(null);
        } }));
    } else {
      box.append(menuMasuk());
    }
    // Formulir relawan: hanya untuk akun publik yang belum terdaftar. Tamu diminta masuk, admin tidak mendaftar.
    const bisaDaftar = !!u && !admin() && !u.relawan;
    $("form-reg").hidden = !bisaDaftar;
    $("perlu-masuk").hidden = !!u;
    $("sudah-masuk").hidden = !u || bisaDaftar;
    if (u && !bisaDaftar) $("sudah-masuk").textContent = admin()
      ? "Anda masuk sebagai Admin. Anda dapat mengubah status, menentukan dan mengonfirmasi lokasi tugas, melihat detail, dan menghapus relawan di tabel di bawah."
      : "Anda sudah terdaftar sebagai relawan atau lembaga. Anda dapat mengubah status Anda sendiri di kotak \"Status Anda\" di bawah; admin juga dapat mengubahnya.";
    $("data-saya").hidden = !(u && !admin() && u.relawan);
    muatPenugasan();
    if (bisaDaftar) isiDariAkun();
    $("lapor-info").textContent = admin()
      ? "Terbit langsung sebagai Laporan GMLS dan tampil di timeline."
      : "Tampil sebagai Laporan Masyarakat setelah diverifikasi admin.";
    $("saya-box").hidden = !u;
    $("nav-notif").hidden = !admin(); // Notifikasi dan Log Aktivitas hanya untuk admin
    $("nav-log").hidden = !admin();
    if (!admin() && ["notifikasi", "log"].includes(HALAMAN[location.hash])) location.hash = "#timeline";
    antrian = { count: 0, items: [] }; setBadge(0); setBadgeRelawan(0);
    notif = { items: [], baru: 0 }; renderBel(); if (u && !admin()) muatNotif();
    $("lapor-penting-box").hidden = !admin(); // tanda "penting" hanya untuk admin
    if (typeof render === "function") render(); // gambar ulang timeline (tombol admin)
    muatRelawan(); muatSaya(); muatAntrian(); muatBadgeRelawan();
    window.petaSiaga?.userBerubah(); // muat ulang data peta saat pengguna berganti
    if (pertama || !u) tampil(); // tentukan halaman setelah status login diketahui
  }

  // ---- Notifikasi laporan penting (pengguna publik): lonceng kecil di samping tombol Keluar ----
  const WA_KOMUNITAS = "https://chat.whatsapp.com/JGRjsY5MUk68j9pGSpC4VR";
  $("btn-wa").href = WA_KOMUNITAS; // satu-satunya tempat alamat grup; ubah di sini saja bila grupnya berganti
  let notif = { items: [], baru: 0 };
  function buatBel() {
    const wrap = el("div", { className: "menu-notif" });
    const tombol = el("button", { className: "btn-bel", type: "button", id: "btn-bel", title: "Notifikasi" },
      el("img", { src: "/icons/notifikasi.png", alt: "", width: 18, height: 18 }), el("span", { className: "lencana-bel", id: "bel-badge", hidden: true }));
    tombol.setAttribute("aria-haspopup", "true"); tombol.setAttribute("aria-expanded", "false"); tombol.setAttribute("aria-controls", "panel-notif");
    const panel = el("div", { className: "panel-notif", id: "panel-notif", hidden: true });
    tombol.onclick = (e) => {
      e.stopPropagation();
      const buka = panel.hidden; panel.hidden = !buka; tombol.setAttribute("aria-expanded", String(buka));
      if (buka && notif.baru) tandaiBaca();
    };
    wrap.append(tombol, panel);
    return wrap;
  }
  function tutupBel(kembali) {
    const p = $("panel-notif"); if (!p || p.hidden) return;
    p.hidden = true; $("btn-bel").setAttribute("aria-expanded", "false"); if (kembali) $("btn-bel").focus();
  }
  document.addEventListener("click", (e) => { const p = $("panel-notif"); if (p && !p.hidden && !p.parentElement.contains(e.target)) tutupBel(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") tutupBel(true); });
  function renderBadgeBel() {
    const b = $("bel-badge"), t = $("btn-bel"); if (!b) return;
    b.hidden = !notif.baru; b.textContent = notif.baru > 9 ? "9+" : String(notif.baru);
    t.setAttribute("aria-label", notif.baru ? `Notifikasi, ${notif.baru} baru` : "Notifikasi");
  }
  function renderBel() {
    const panel = $("panel-notif"); if (!panel) return;
    renderBadgeBel();
    const isi = [el("h3", { textContent: "Notifikasi" })];
    if (!notif.items.length) isi.push(el("p", { className: "kosong", textContent: "Belum ada notifikasi dalam 7 hari terakhir." }));
    else isi.push(el("ul", { className: "daftar-notif" }, ...notif.items.map((n) => el("li", {},
      n.tipe === "pribadi"
        // pesan pribadi (mis. lokasi tugas diubah): tidak mengarah ke timeline; baris baru pada isi tetap ditampilkan
        ? el("div", { className: "item-notif" },
          ...(n.baru ? [el("span", { className: "tag-baru", textContent: "Baru" })] : []),
          el("strong", { textContent: n.judul }),
          el("span", { className: "meta-notif", textContent: lalu(n.ts) }),
          el("span", { className: "isi-notif isi-pribadi", textContent: n.isi }),
          ...(n.jenis === "relawan_diterima" || n.judul === "Pendaftaran relawan diterima"
            ? [el("a", { className: "btn btn-wa-notif", href: WA_KOMUNITAS, target: "_blank", rel: "noopener noreferrer", textContent: "Join Whatsapp Community" })] : []))
        : el("a", { href: "#baca/" + encodeURIComponent(n.id), onclick: () => { window.posisiKembali = { hash: location.hash || "#timeline", y: window.scrollY }; tutupBel(false); } },
          ...(n.baru ? [el("span", { className: "tag-baru", textContent: "Baru" })] : []),
          el("strong", { textContent: n.judul }),
          el("span", { className: "meta-notif", textContent: `${judulKata(n.lokasi)} · ${lalu(n.ts)}` }),
          el("span", { className: "isi-notif", textContent: n.isi }))))));
    isi.push(el("p", { className: "kecil", textContent: "Laporan penting dan pesan dari admin GMLS dalam 7 hari terakhir. Ketuk satu laporan untuk membacanya selengkapnya." }));
    panel.replaceChildren(...isi);
  }
  async function muatNotif() {
    if (!user || admin()) return;
    try { notif = await api("/api/notif"); renderBel(); } catch {}
  }
  async function tandaiBaca() {
    try { await api("/api/notif/baca", { method: "POST" }); notif.baru = 0; renderBadgeBel(); } catch {}
  }
  setInterval(muatNotif, 60000); // cek laporan penting baru tiap menit
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { muatNotif(); muatPenugasan(); muatBadgeRelawan(); } });

  // ---- Menu "Masuk": pilihan login publik / admin, dan daftar akun ----
  function menuMasuk() {
    const wrap = el("div", { className: "menu-masuk" });
    const tombol = el("button", { className: "btn", type: "button", textContent: "Masuk \u25BE", id: "btn-masuk" });
    tombol.setAttribute("aria-haspopup", "true"); tombol.setAttribute("aria-expanded", "false"); tombol.setAttribute("aria-controls", "menu-masuk-isi");
    const menu = el("ul", { className: "menu-isi", id: "menu-masuk-isi", hidden: true },
      el("li", {}, el("a", { href: "/masuk", textContent: "Log in sebagai Publik" })),
      el("li", {}, el("a", { href: "/masuk-admin", textContent: "Log in sebagai Admin" })),
      el("li", { className: "pemisah", role: "separator" }),
      el("li", { className: "tanya", textContent: "Belum punya akun?" }),
      el("li", {}, el("a", { href: "/daftar", textContent: "Daftar akun" })));
    const tutup = () => { menu.hidden = true; tombol.setAttribute("aria-expanded", "false"); };
    tombol.onclick = (e) => { e.stopPropagation(); const buka = menu.hidden; menu.hidden = !buka; tombol.setAttribute("aria-expanded", String(buka)); if (buka) menu.querySelector("a").focus(); };
    document.addEventListener("click", (e) => { if (!wrap.contains(e.target)) tutup(); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { tutup(); tombol.focus(); } });
    wrap.append(tombol, menu);
    return wrap;
  }

  // ---- Pesan: harus masuk dulu (membuat laporan / mendaftar relawan). Pengunjung diarahkan ke login lalu dikembalikan ke halaman asal ----
  const dlgWajib = $("dlg-wajib-masuk");
  const WAJIB = {
    laporan: { judul: "Masuk dulu untuk membuat laporan", isi: "Anda harus masuk terlebih dahulu untuk membuat laporan lapangan. Jika belum punya akun, silakan buat akun terlebih dahulu." },
    relawan: { judul: "Masuk dulu untuk mendaftar relawan", isi: "Anda harus masuk terlebih dahulu untuk mendaftar sebagai relawan atau lembaga. Jika belum punya akun, silakan buat akun terlebih dahulu." },
  };
  function bukaWajib(konteks) {
    const w = WAJIB[konteks];
    $("wm-judul").textContent = w.judul; $("wm-isi").textContent = w.isi;
    $("wm-masuk").href = `/masuk?lanjut=${konteks}`; $("wm-daftar").href = `/daftar?lanjut=${konteks}`; $("wm-admin").href = `/masuk-admin?lanjut=${konteks}`;
    if (!dlgWajib.open) dlgWajib.showModal();
  }
  $("wm-tutup").onclick = () => dlgWajib.close();
  $("btn-daftar-tamu").onclick = () => bukaWajib("relawan");

  // ---- Pindah halaman (Peta dan Tentang belum aktif) ----
  const SEMUA = ["timeline", "peta", "relawan", "laporan", "notifikasi", "log", "donasi", "tentang", "baca"];
  let tadiBaca = false; // true bila halaman sebelumnya adalah halaman baca (untuk mengembalikan posisi gulir saat Kembali)
  let sesiSiap = false; // true setelah /api/me selesai, supaya pengguna yang sudah masuk tidak dikira belum masuk
  function tampil() {
    let v = location.hash.startsWith("#baca/") ? "baca" : (HALAMAN[location.hash] || "timeline");
    if ((v === "notifikasi" || v === "log") && !admin()) v = "timeline";
    if (v === "laporan" && !user) { // laporan wajib masuk
      v = "timeline";
      if (sesiSiap) { history.replaceState(null, "", "#timeline"); bukaWajib("laporan"); }
    }
    SEMUA.forEach((n) => { $("view-" + n).hidden = n !== v; });
    const menuAktif = v === "baca" ? "timeline" : v; // halaman baca dianggap bagian dari Timeline
    document.querySelectorAll("#sidebar [data-view]").forEach((a) => a.dataset.view === menuAktif ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
    if (v === "baca") {
      let id = ""; try { id = decodeURIComponent(location.hash.slice(6)); } catch {}
      window.bacaSiaga?.buka(id);
      window.scrollTo(0, 0);
    } else {
      window.bacaSiaga?.tutup();
      const p = window.posisiKembali;
      if (tadiBaca && p && p.hash === (location.hash || "#timeline")) requestAnimationFrame(() => window.scrollTo(0, p.y));
      window.posisiKembali = null;
    }
    tadiBaca = v === "baca";
    if (v === "relawan") { muatRelawan(); muatPenugasan(); }
    if (v === "laporan") { muatSaya(); window.petaSiaga?.tampilPilih(); }
    if (v === "peta") window.petaSiaga?.tampilPeta();
    if (v === "notifikasi") muatAntrian();
    if (v === "log") muatLog(true);
  }
  document.querySelectorAll("#sidebar .belum").forEach((a) => a.addEventListener("click", (e) => e.preventDefault()));
  window.addEventListener("hashchange", tampil);

  // ---- Notifikasi (admin): antrean yang menunggu verifikasi ----
  function setBadge(n) {
    const b = $("badge-notif");
    b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n);
    $("link-notif").setAttribute("aria-label", n ? `Notifikasi, ${n} menunggu verifikasi` : "Notifikasi");
  }
  async function muatAntrian() {
    if (!admin()) return;
    try { antrian = await api("/api/antrian"); } catch (e) { antrian = { count: 0, items: [], galat: e.message }; }
    setBadge(antrian.count);
    renderAntrian();
  }
  window.muatAntrian = muatAntrian;

  // Lencana merah di menu "Relawan & Lembaga" (admin): jumlah pendaftar baru yang menunggu verifikasi
  function setBadgeRelawan(n) {
    const b = $("badge-relawan"), a = document.querySelector('#sidebar a[data-view="relawan"]');
    if (!b) return;
    b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n);
    if (a) { if (n) a.setAttribute("aria-label", `Relawan dan Lembaga, ${n} pendaftar menunggu verifikasi`); else a.removeAttribute("aria-label"); }
  }
  async function muatBadgeRelawan() {
    if (!admin()) return;
    try { setBadgeRelawan((await api("/api/relawan/jumlah-menunggu")).count); } catch {}
  }

  function renderAntrian() {
    const info = $("notif-info");
    const teksGoogle = antrian.galat ? `Berita Google belum bisa dimuat (${antrian.galat}). Laporan tetap ditampilkan.` : antrian.stale ? "Google Berita sedang tidak bisa dijangkau. Menampilkan data terakhir." : "";
    const teksYoutube = antrian.youtubeGalat ? `Video YouTube belum bisa dimuat (${antrian.youtubeGalat}).` : "";
    const teks = [teksGoogle, teksYoutube].filter(Boolean).join(" ");
    info.hidden = !teks; info.textContent = teks;
    $("notif-jml").textContent = antrian.count ? `(${antrian.count})` : "";
    // Filter: Semua / Berita / Youtube / Laporan (Berita dan Youtube dipisah, sama seperti chip di timeline)
    const jenisNotif = (i) => (i.tipe === "laporan" ? "Laporan" : i.platform === "youtube" ? "Youtube" : "Berita");
    const hitung = { Berita: 0, Youtube: 0, Laporan: 0 };
    antrian.items.forEach((i) => { hitung[jenisNotif(i)]++; });
    const chips = $("notif-chips"); chips.replaceChildren();
    [["Semua", antrian.items.length], ["Berita", hitung.Berita], ["Youtube", hitung.Youtube], ["Laporan", hitung.Laporan]].forEach(([nama, n]) => {
      const c = el("button", { type: "button", className: "chip", onclick: () => { filterNotif = nama; renderAntrian(); } }, nama + " ", el("b", { textContent: n }));
      c.setAttribute("aria-pressed", String(filterNotif === nama));
      chips.append(c);
    });
    const tampilkan = antrian.items.filter((i) => filterNotif === "Semua" || jenisNotif(i) === filterNotif);
    const ol = $("antrian"); ol.replaceChildren();
    if (!tampilkan.length) { ol.append(el("li", { className: "empty", textContent: antrian.items.length ? "Tidak ada item untuk filter ini." : "Tidak ada yang menunggu. Semua sudah diverifikasi." })); return; }
    // Tiap item punya Verifikasi dan Hapus, keduanya meminta konfirmasi dulu
    tampilkan.forEach((i) => {
      const aksi = el("div", { className: "aksi" }, tombolVerifikasi(i), tombolHapus(i));
      ol.append(buatItem(i, aksi));
    });
  }
  setInterval(() => { if (admin()) { muatAntrian(); muatBadgeRelawan(); } }, 60000); // cek kiriman dan pendaftar baru tiap menit

  // ---- Daftar relawan ----
  async function muatRelawan() {
    try { daftar = (await api("/api/relawan")).items; renderTabel(); if (admin()) setBadgeRelawan(daftar.filter((r) => r.verifikasi === "menunggu").length); } // terima/tolak memuat ulang daftar, jadi lencana ikut turun
    catch (e) { pesan("relawan-msg", e.message, true); }
  }
  async function ubah(id, body, ket) {
    try {
      await api("/api/relawan/" + id, { method: "PATCH", body });
      const teks = ket || (body.alasan ? "Lokasi tugas diubah dan relawan sudah diberi notifikasi." : "Perubahan disimpan.");
      pesan("relawan-msg", teks);
      window.toastSiaga?.(teks, "ok");
      sorotBaris = id; // baris yang baru diubah disorot sebentar setelah tabel dimuat ulang
    }
    catch (e) { pesan("relawan-msg", e.message, true); }
    muatRelawan();
  }
  let sorotBaris = null;

  // Admin mengonfirmasi lokasi tugas: relawan jadi Sedang bertugas dan menerima notifikasi
  async function konfirmasiTugas(r) {
    const ya = await Dialog.konfirmasi({
      judul: "Konfirmasi lokasi tugas?",
      isi: `${r.nama} akan tercatat Sedang bertugas di "${r.lokasi}", statusnya otomatis menjadi Dalam Perjalanan, dan ia menerima notifikasi bahwa lokasi tugasnya sudah dikonfirmasi.`,
      ya: "Ya, konfirmasi", batal: "Batal",
    });
    if (!ya) return;
    try { await api(`/api/relawan/${r.id}/konfirmasi-tugas`, { method: "POST" }); pesan("relawan-msg", `Lokasi tugas ${r.nama} dikonfirmasi dan relawan sudah diberi notifikasi.`); }
    catch (e) { pesan("relawan-msg", e.message, true); }
    muatRelawan();
  }

  // ---- Verifikasi pendaftaran milik sendiri: menunggu, ditolak (boleh diperbaiki), atau diterima ----
  const TEKS_HAPUS_RESMI = $("info-hapus-data").textContent; // teks bawaan di index.html, untuk yang sudah diterima
  function aturVerifikasiSaya(d) {
    const v = verifikasiSaya = d.verifikasi || "diterima", kotak = $("verifikasi-saya");
    kotak.hidden = v === "diterima";
    $("blok-wa").hidden = v !== "diterima"; // komunitas WhatsApp relawan hanya untuk yang sudah diterima
    $("verifikasi-msg").textContent = "";
    if (v === "diterima") { $("info-hapus-data").textContent = TEKS_HAPUS_RESMI; tutupEditDaftar(); return; }
    $("info-hapus-data").textContent = "Anda dapat menghapus seluruh data pendaftaran Anda (identitas, kontak, alamat, kontak darurat, pengalaman, foto, dan surat) kapan saja. Data dihapus permanen dan Anda dapat mendaftar lagi.";
    const menunggu = v === "menunggu";
    $("verifikasi-status").replaceChildren(el("span", { className: menunggu ? "pil-menunggu" : "pil-ditolak", textContent: menunggu ? "Menunggu verifikasi admin" : "Pendaftaran ditolak" }));
    $("verifikasi-ket").textContent = menunggu
      ? "Pendaftaran Anda sedang diperiksa admin GMLS. Anda akan menerima notifikasi (ikon lonceng) setelah ada keputusan. Selama menunggu, Anda belum tampil di daftar Relawan & Lembaga dan belum bisa mengubah status."
      : `Pendaftaran Anda belum dapat diterima. Alasan: ${d.alasanTolak || "-"}. Perbaiki data Anda, lalu kirim ulang untuk diperiksa lagi.`;
    $("sudah-masuk").textContent = menunggu ? "Pendaftaran Anda sebagai relawan atau lembaga sedang menunggu verifikasi admin." : "Pendaftaran Anda belum dapat diterima. Lihat alasannya dan perbaiki pendaftaran Anda di bawah.";
    $("btn-edit-daftar").hidden = menunggu || modeEdit;
    if (menunggu) tutupEditDaftar();
  }

  // ---- Penugasan saya (relawan): Ready atau Sedang bertugas, dan tombol selesai bertugas ----
  async function muatPenugasan() {
    const kotak = $("penugasan-saya"), kotakStatus = $("status-saya");
    if (!user || admin() || !user.relawan) { kotak.hidden = true; kotakStatus.hidden = true; $("verifikasi-saya").hidden = true; verifikasiSaya = null; return; }
    const saya = ++nomorTugas;
    try {
      const d = await api("/api/relawan/saya");
      if (saya !== nomorTugas) return;
      aturVerifikasiSaya(d);
      if (verifikasiSaya !== "diterima") { kotak.hidden = true; kotakStatus.hidden = true; return; } // belum diterima: belum ada penugasan dan status kehadiran
      const s = $("penugasan-status"), ket = $("penugasan-ket");
      s.replaceChildren(el("span", { className: d.bertugas ? "pil-tugas" : "pil-ready", textContent: d.bertugas ? "Sedang bertugas" : "Ready" }));
      if (d.bertugas) { s.append(` di ${d.lokasi}`); ket.textContent = "Lokasi tugas Anda sudah dikonfirmasi admin. Bila tugas sudah selesai, tekan tombol di bawah agar status Anda otomatis menjadi Tidak Aktif."; }
      else if (d.lokasi) { s.append(` Lokasi tugas Anda: ${d.lokasi}`); ket.textContent = "Menunggu konfirmasi admin. Selama belum dikonfirmasi, Anda tercatat Ready."; }
      else { ket.textContent = "Anda siap ditugaskan dan belum memiliki lokasi tugas. Admin akan menghubungi Anda bila ada penugasan."; }
      $("btn-selesai-tugas").hidden = !d.bertugas;
      kotak.hidden = false;
      isiStatusSaya(d.status);
    } catch { if (saya === nomorTugas) { kotak.hidden = true; kotakStatus.hidden = true; } }
  }

  // ---- Status saya (relawan): ubah sendiri, selalu lewat popup konfirmasi ----
  let statusSaya = null;
  function isiStatusSaya(status) {
    statusSaya = status;
    $("status-saat-ini").replaceChildren(el("span", { className: "pil " + WARNA_STATUS[status], textContent: `${IKON[status]} ${LABEL[status]}` }));
    const pilih = $("status-pilih"); pilih.replaceChildren();
    Object.keys(LABEL).filter((k) => k !== status).forEach((k) => pilih.append(new Option(IKON[k] + " " + LABEL[k], k)));
    pilih.className = "pil " + WARNA_STATUS[pilih.value];
    $("btn-ubah-status").disabled = false;
    $("status-saya").hidden = false;
  }
  $("status-pilih").onchange = (e) => { e.target.className = "pil " + WARNA_STATUS[e.target.value]; };
  $("btn-ubah-status").onclick = async () => {
    const baru = $("status-pilih").value;
    if (!baru || baru === statusSaya) return;
    const ya = await Dialog.konfirmasi({
      judul: "Ubah status Anda?",
      isi: `Status Anda akan diubah dari "${LABEL[statusSaya]}" menjadi "${LABEL[baru]}". Perubahan ini langsung tampil di daftar Relawan & Lembaga.`,
      ya: "Ya, ubah status", batal: "Batal",
    });
    if (!ya) return;
    $("btn-ubah-status").disabled = true;
    try { await api("/api/relawan/saya/status", { method: "PATCH", body: { status: baru } }); pesan("status-msg", `Status Anda sekarang: ${LABEL[baru]}.`); }
    catch (e) { pesan("status-msg", e.message, true); }
    muatPenugasan(); muatRelawan();
  };
  $("btn-selesai-tugas").onclick = async () => {
    const ya = await Dialog.konfirmasi({
      judul: "Tandai tugas selesai?",
      isi: "Status Anda akan otomatis menjadi Tidak Aktif dan lokasi tugas Anda dikosongkan. Lama Anda bertugas dan tanggal mulai tidak aktif akan tampil di tabel. Admin dapat menugaskan Anda lagi kapan saja.",
      ya: "Ya, tugas saya selesai", batal: "Belum",
    });
    if (!ya) return;
    try {
      await api("/api/relawan/saya/selesai-tugas", { method: "POST" });
      await Dialog.info({ judul: "Terima kasih atas tugas Anda", isi: "Tugas Anda sudah ditandai selesai. Status Anda kini Tidak Aktif, dan lama Anda bertugas tampil di tabel. Anda dapat mengubah status sendiri kapan saja bila ingin bertugas lagi.", tombol: "OK" });
    } catch (e) { pesan("relawan-msg", e.message, true); }
    muatPenugasan(); muatRelawan();
  };

  function rincian(r) {
    const baris = [["Email", r.email], ["Nama lengkap", r.namaLengkap], ["Tempat lahir", r.tempatLahir], ["Tanggal lahir", r.tanggalLahir ? `${tgl(r.tanggalLahir)} (${r.usia} tahun)` : "-"],
      ["Jenis kelamin", r.jenisKelamin], ["Nomor HP", r.hp], ["Pekerjaan", r.pekerjaan], ["Provinsi", r.provinsi], ["Kabupaten/Kota", r.kabupaten], ["Kecamatan", r.kecamatan],
      ["Desa/Kelurahan", r.desa], ["Alamat lengkap", r.alamat],
      ["Kontak darurat", r.kontakNama ? `${r.kontakNama} (${r.kontakHubungan}), ${r.kontakHp}` : "-"],
      ["Detail cluster kebencanaan", r.keahlianDetail], ["Pengalaman", r.pengalaman], ["Cluster pada pengalaman", r.pengalamanBidang], ["Ketersediaan waktu", r.ketersediaan],
      ["Terdaftar", r.createdAt ? new Date(r.createdAt).toLocaleString("id-ID") : "-"],
      ...(r.alasanTolak ? [["Alasan penolakan terakhir", r.alasanTolak]] : [])];
    const dl = el("dl", { className: "rinci" });
    if (r.dihapus) return el("p", { className: "kecil", textContent: `Data pribadi ${r.nama} telah dihapus oleh yang bersangkutan pada ${r.dihapusTs ? new Date(r.dihapusTs).toLocaleString("id-ID") : "-"}. Baris ini tersisa sebagai riwayat: nama, jenis, cluster kebencanaan, lokasi tugas, dan tanggal bertugas.` });
    baris.forEach(([k, v]) => dl.append(el("dt", { textContent: k }), el("dd", { textContent: v || "-" })));
    if (r.surat?.length) { // surat yang diunggah saat mendaftar: unduh (tercatat di Log Aktivitas)
      dl.append(el("dt", { textContent: "Surat" }), el("dd", {}, ...r.surat.map((s) =>
        el("a", { className: "tautan-surat", href: `/api/relawan/${r.id}/surat/${s.jenis}`, textContent: `${NAMA_SURAT[s.jenis] || s.jenis} (${s.tipe.toUpperCase()})`, title: s.nama }))));
    }
    if (r.adaFoto) dl.append(el("dt", { textContent: "Foto profil" }), el("dd", {}, el("img", { className: "foto-detail", src: `/api/relawan/${r.id}/foto`, alt: "Foto profil " + r.namaLengkap })));
    return dl;
  }

  // Masa bertugas (tanggal), terlihat oleh semua pengunjung. mulai = pertama kali aktif, berhenti = sejak kapan Tidak aktif.
  const TGL = { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" };
  const tglMs = (ms) => new Date(ms).toLocaleDateString("id-ID", TGL);
  const hariAntara = (a, b) => Math.max(0, Math.round((Date.parse(new Date(b).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })) - Date.parse(new Date(a).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }))) / 864e5));
  const lamaHari = (a, b) => { const h = hariAntara(a, b); return h === 0 ? "kurang dari 1 hari" : h + " hari"; };
  function masaBertugas(r) {
    const baris = [];
    if (r.status === "tidak aktif") {
      if (r.mulai && r.berhenti) baris.push(`Bertugas ${tglMs(r.mulai)} – ${tglMs(r.berhenti)}`, `Lama: ${lamaHari(r.mulai, r.berhenti)}`);
      if (r.berhenti) baris.push(`Tidak aktif sejak ${tglMs(r.berhenti)}`);
      if (!baris.length) baris.push("Belum pernah aktif");
    } else if (r.mulai) baris.push(`Aktif sejak ${tglMs(r.mulai)}`, `Sudah ${lamaHari(r.mulai, Date.now())}`);
    else baris.push("-");
    if (r.dihapus) baris.push("Data pribadi sudah dihapus");
    return el("div", { className: "masa" }, ...baris.map((t, i) => el("div", { className: i === 0 ? "masa-utama" : "kecil", textContent: t })));
  }

  function renderTabel() {
    const a = admin();
    const resmi = daftar.filter(sudahDiterima); // tabel resmi dan statistik hanya berisi yang sudah diterima admin
    renderVerifikasi();
    const t = $("tabel"); t.replaceChildren();
    window.dasborRelawan?.render(resmi); // statistik terlihat oleh semua pengunjung (hanya jumlah, tanpa data pribadi)
    const kolom = ["Nama / Lembaga", "Jenis", "Cluster Kebencanaan", "Lokasi Tugas", "Status", "Masa Bertugas", ...(a ? ["Penugasan", "Aksi"] : [])];
    t.append(el("thead", {}, el("tr", {}, ...kolom.map((k) => el("th", { scope: "col", textContent: k })))));
    const tb = el("tbody");
    if (!resmi.length) tb.append(el("tr", {}, el("td", { colSpan: kolom.length, textContent: "Belum ada relawan atau lembaga terdaftar." })));
    resmi.forEach((r) => {
      let lokasi = r.lokasi || el("span", { className: "kecil lokasi-kosong", textContent: "Belum ditentukan" }), status;
      if (a && !r.dihapus) { // hanya admin yang boleh mengubah lokasi tugas dan status (baris riwayat yang datanya dihapus tidak bisa diubah)
        const kosong = !r.lokasi;
        lokasi = el("input", { value: r.lokasi || "", maxLength: 60, placeholder: kosong ? "Belum ada. Ketik untuk menugaskan" : "Lokasi tugas", title: "Tekan Enter atau klik di luar untuk menyimpan" });
        lokasi.setAttribute("aria-label", (kosong ? "Tetapkan lokasi tugas " : "Lokasi tugas ") + r.nama);
        if (kosong) lokasi.classList.add("lokasi-belum");
        lokasi.onchange = async () => { // minta konfirmasi dulu; Batal mengembalikan isian semula
          const lama = r.lokasi || "", baru = lokasi.value.trim();
          if (baru === lama) { lokasi.value = lama; return; }
          // Tadinya kosong lalu diisi = PENETAPAN pertama (relawan belum pernah mengisi lokasi), bukan pemindahan: tanpa alasan
          if (!lama && baru) {
            const ya = await Dialog.konfirmasi({
              judul: "Tetapkan lokasi tugas?",
              isi: `${r.nama} belum memiliki lokasi tugas. Lokasi tugasnya akan ditetapkan di "${baru}" dan ia menerima notifikasi penugasan. Ia tetap tercatat Ready sampai Anda menekan Konfirmasi tugas.`,
              ya: "Ya, tetapkan", batal: "Batal",
            });
            if (!ya) { lokasi.value = lama; return; }
            ubah(r.id, { lokasi: baru }, `Lokasi tugas ${r.nama} ditetapkan di ${baru} dan relawan sudah diberi notifikasi.`);
            return;
          }
          const alasan = await Dialog.konfirmasiAlasan({
            judul: baru ? "Ubah lokasi tugas?" : "Kosongkan lokasi tugas?",
            isi: baru
              ? `Lokasi tugas ${r.nama} akan diubah dari "${lama}" menjadi "${baru}". Relawan akan menerima notifikasi berisi alasan pemindahan.`
              : `Lokasi tugas ${r.nama} ("${lama}") akan dikosongkan, dan statusnya kembali Ready. Relawan akan menerima notifikasi berisi alasan.`,
            labelAlasan: "Alasan Pemindahan:",
            ya: baru ? "Ya, ubah" : "Ya, kosongkan", batal: "Batal",
          });
          if (!alasan) { lokasi.value = lama; return; }
          ubah(r.id, { lokasi: baru, alasan });
        };
        status = el("select", { className: "pil " + WARNA_STATUS[r.status] });
        status.setAttribute("aria-label", "Status " + r.nama);
        Object.keys(LABEL).forEach((k) => status.append(new Option(IKON[k] + " " + LABEL[k], k, false, k === r.status)));
        status.onchange = () => ubah(r.id, { status: status.value });
      } else {
        status = el("span", { className: "pil " + WARNA_STATUS[r.status], textContent: `${IKON[r.status]} ${LABEL[r.status]}` });
      }
      const sel = [r.nama, r.jenis, r.keahlian || "-", lokasi, status, masaBertugas(r)].map((v) => el("td", {}, v));
      if (a) {
        // Penugasan: Ready (belum dikonfirmasi) atau Sedang bertugas (lokasi sudah dikonfirmasi admin) + tombol konfirmasi
        const tugas = el("div", { className: "sel-tugas" }, el("span", { className: r.bertugas ? "pil-tugas" : "pil-ready", textContent: r.bertugas ? "Sedang bertugas" : "Ready" }));
        if (r.dihapus) { tugas.replaceChildren(el("span", { className: "kecil", textContent: "Riwayat (data dihapus)" })); }
        else if (!r.bertugas && r.lokasi) {
          tugas.append(el("button", { type: "button", className: "btn", textContent: "Konfirmasi tugas", title: `Konfirmasi lokasi tugas ${r.nama} di ${r.lokasi}`, onclick: () => konfirmasiTugas(r) }));
        } else if (!r.bertugas) tugas.append(el("span", { className: "kecil", textContent: "Belum ada lokasi tugas" }));
        sel.push(el("td", {}, tugas));
        const buka = terbuka.has(r.id);
        const detail = el("button", { type: "button", className: "btn sekunder", textContent: buka ? "Tutup detail" : "Detail", onclick: () => { buka ? terbuka.delete(r.id) : terbuka.add(r.id); renderTabel(); } });
        detail.setAttribute("aria-expanded", String(buka));
        const hapus = el("button", { type: "button", className: "btn sekunder", textContent: "Hapus", onclick: async () => {
          const ya = await Dialog.konfirmasi({ judul: "Hapus dari daftar relawan?", isi: r.dihapus ? `Baris riwayat ${r.nama} akan dihapus sepenuhnya dari tabel, termasuk catatan bahwa ia pernah bertugas.` : `${r.nama} akan dihapus dari daftar Relawan & Lembaga. Akun login orang tersebut tetap ada.`, ya: "Ya, hapus", batal: "Batal" });
          if (!ya) return;
          try { await api("/api/relawan/" + r.id, { method: "DELETE" }); pesan("relawan-msg", "Dihapus dari daftar relawan."); }
          catch (e) { pesan("relawan-msg", e.message, true); }
          muatRelawan();
        } });
        sel.push(el("td", { className: "aksi" }, detail, hapus));
      }
      const baris = el("tr", r.id === sorotBaris ? { className: "baris-baru" } : {}, ...sel);
      tb.append(baris);
      if (a && terbuka.has(r.id)) tb.append(el("tr", { className: "detail" }, el("td", { colSpan: kolom.length }, rincian(r))));
    });
    sorotBaris = null; // sorotan hanya sekali
    t.append(tb);
  }

  // ---- Pendaftar Relawan Baru (admin): yang menunggu verifikasi dan yang ditolak (ditolak tetap disimpan sebagai catatan) ----
  const waktuWib = (ms) => ms ? new Date(Number(ms)).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }) : "-";
  async function terimaPendaftar(r) {
    const ya = await Dialog.konfirmasi({
      judul: "Terima pendaftar ini?",
      isi: `${r.nama} akan dipindahkan ke tabel Daftar Relawan & Lembaga dan menerima notifikasi bahwa pendaftarannya diterima. Lokasi tugas ditetapkan dan dikonfirmasi setelah itu di tabel tersebut.`,
      ya: "Ya, terima", batal: "Batal",
    });
    if (!ya) return;
    try {
      await api(`/api/relawan/${r.id}/terima`, { method: "POST" });
      const teks = `${r.nama} diterima dan dipindahkan ke Daftar Relawan & Lembaga.`;
      pesan("verif-msg", teks); window.toastSiaga?.(teks, "ok");
      sorotBaris = r.id;
    } catch (e) { pesan("verif-msg", e.message, true); }
    muatRelawan();
  }
  async function tolakPendaftar(r) {
    const alasan = await Dialog.konfirmasiAlasan({
      judul: "Tolak pendaftar ini?",
      isi: `Pendaftaran ${r.nama} ditandai Ditolak dan tetap tersimpan di tabel ini sebagai catatan. Pendaftar menerima notifikasi berisi alasan dan boleh memperbaiki datanya lalu mengirim ulang.`,
      labelAlasan: "Alasan penolakan:", ya: "Ya, tolak", batal: "Batal",
    });
    if (!alasan) return;
    try {
      await api(`/api/relawan/${r.id}/tolak`, { method: "POST", body: { alasan } });
      const teks = `Pendaftaran ${r.nama} ditolak dan pendaftar sudah diberi notifikasi.`;
      pesan("verif-msg", teks); window.toastSiaga?.(teks, "ok");
    } catch (e) { pesan("verif-msg", e.message, true); }
    muatRelawan();
  }
  // Pendaftar yang DITOLAK tidak bisa diterima lagi dari tabel ini (mereka memperbaiki lewat formulir sendiri): tombolnya Hapus.
  async function hapusPendaftar(r) {
    const ya = await Dialog.konfirmasi({
      judul: "Hapus pendaftaran yang ditolak?",
      isi: `Pendaftaran ${r.nama} yang sudah ditolak akan dihapus permanen beserta foto dan suratnya, dan tidak bisa dikembalikan. Akun login pendaftar tetap ada dan ia boleh mendaftar lagi.`,
      ya: "Ya, hapus", batal: "Batal",
    });
    if (!ya) return;
    try {
      await api("/api/relawan/" + r.id, { method: "DELETE" });
      const teks = `Pendaftaran ${r.nama} yang ditolak sudah dihapus.`;
      pesan("verif-msg", teks); window.toastSiaga?.(teks, "ok");
    } catch (e) { pesan("verif-msg", e.message, true); }
    muatRelawan();
  }

  // ---- Unduh CSV (admin): hanya data teks, tanpa foto dan surat ----
  // Excel di Indonesia (dan banyak negara lain) memakai titik koma sebagai pemisah kolom; yang memakai titik desimal memakai koma. Dipilih otomatis dari bahasa browser.
  const PEMISAH_CSV = (1.1).toLocaleString().includes(",") ? "titik-koma" : "koma";
  async function unduhCsv(kelompok, tombol) {
    const label = tombol.querySelector("span"), asli = label.textContent;
    tombol.disabled = true; label.textContent = "Menyiapkan...";
    const kotak = kelompok === "pendaftar" ? "verif-msg" : "relawan-msg";
    try {
      const res = await fetch(`/api/relawan/ekspor?kelompok=${kelompok}&pemisah=${PEMISAH_CSV}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Gagal mengunduh (${res.status}).`);
      const blob = await res.blob(), jumlah = res.headers.get("X-Jumlah-Baris") || "0";
      const nama = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "relawan.csv";
      const tautan = el("a", { href: URL.createObjectURL(blob), download: nama });
      document.body.append(tautan); tautan.click(); tautan.remove();
      setTimeout(() => URL.revokeObjectURL(tautan.href), 5000);
      const teks = `${nama} diunduh (${jumlah} baris, tanpa foto dan surat).`;
      pesan(kotak, teks); window.toastSiaga?.(teks, "ok");
    } catch (e) { pesan(kotak, e.message, true); }
    finally { tombol.disabled = false; label.textContent = asli; }
  }
  $("btn-csv-relawan").onclick = () => unduhCsv("diterima", $("btn-csv-relawan"));
  $("btn-csv-pendaftar").onclick = () => unduhCsv("pendaftar", $("btn-csv-pendaftar"));

  function renderVerifikasi() {
    // tombol unduh hanya untuk admin; nonaktif bila tabelnya kosong
    const nResmi = daftar.filter(sudahDiterima).length, nAntre = daftar.filter((r) => !sudahDiterima(r)).length;
    [["btn-csv-relawan", nResmi], ["btn-csv-pendaftar", nAntre]].forEach(([id, n]) => { const b = $(id); b.hidden = !admin(); b.disabled = n === 0; b.dataset.kosong = n === 0 ? "1" : ""; });
    const barisSurat = $("baris-surat-admin"); if (barisSurat) barisSurat.hidden = !admin(); // tombol "Update PDF" (surat-editor.js)
    const kartu = $("kartu-verifikasi"); kartu.hidden = !admin();
    if (!admin()) return;
    const antre = daftar.filter((r) => !sudahDiterima(r)).sort((x, y) => (x.verifikasi === "menunggu" ? 0 : 1) - (y.verifikasi === "menunggu" ? 0 : 1) || x.createdAt - y.createdAt);
    const nTunggu = antre.filter((r) => r.verifikasi === "menunggu").length;
    $("verif-info").textContent = `${nTunggu} menunggu verifikasi, ${antre.length - nTunggu} ditolak. Yang diterima pindah ke tabel Daftar Relawan & Lembaga di bawah. Yang ditolak tetap tersimpan di sini sebagai catatan sampai Anda menghapusnya.`;
    const t = $("tabel-verifikasi"); t.replaceChildren();
    const kolom = ["Nama / Lembaga", "Jenis", "Cluster Kebencanaan", "Lokasi Tugas (pilihan pendaftar)", "Terdaftar", "Status Verifikasi", "Aksi"];
    t.append(el("thead", {}, el("tr", {}, ...kolom.map((k) => el("th", { scope: "col", textContent: k })))));
    const tb = el("tbody");
    if (!antre.length) tb.append(el("tr", {}, el("td", { colSpan: kolom.length, textContent: "Tidak ada pendaftar baru." })));
    antre.forEach((r) => {
      const tunggu = r.verifikasi === "menunggu";
      const status = el("div", {}, el("span", { className: tunggu ? "pil-menunggu" : "pil-ditolak", textContent: tunggu ? "Menunggu verifikasi" : "Ditolak" }));
      if (!tunggu) {
        status.append(el("div", { className: "kecil" }, `Ditolak ${waktuWib(r.verifikasiTs)}`));
        status.append(el("div", { className: "kecil alasan-tolak", textContent: "Alasan: " + (r.alasanTolak || "-") }));
      } else if (r.diperbaruiTs) {
        status.append(el("div", { className: "kecil" }, `Diajukan ulang ${waktuWib(r.diperbaruiTs)}`));
        if (r.alasanTolak) status.append(el("div", { className: "kecil alasan-tolak", textContent: "Sebelumnya ditolak: " + r.alasanTolak }));
      }
      const buka = terbuka.has(r.id);
      const detail = el("button", { type: "button", className: "btn sekunder", textContent: buka ? "Tutup detail" : "Detail", onclick: () => { buka ? terbuka.delete(r.id) : terbuka.add(r.id); renderTabel(); } });
      detail.setAttribute("aria-expanded", String(buka));
      const aksi = el("td", { className: "aksi" }, detail);
      if (tunggu) aksi.append(
        el("button", { type: "button", className: "btn", textContent: "Terima", title: `Terima pendaftaran ${r.nama}`, onclick: () => terimaPendaftar(r) }),
        el("button", { type: "button", className: "btn sekunder", textContent: "Tolak", title: `Tolak pendaftaran ${r.nama}`, onclick: () => tolakPendaftar(r) }));
      else aksi.append(el("button", { type: "button", className: "btn sekunder bahaya", textContent: "Hapus", title: `Hapus pendaftaran ${r.nama} yang ditolak`, onclick: () => hapusPendaftar(r) })); // yang ditolak: Hapus, bukan Terima
      tb.append(el("tr", r.id === sorotBaris ? { className: "baris-baru" } : {},
        el("td", {}, r.nama), el("td", {}, r.jenis), el("td", {}, r.keahlian || "-"), el("td", {}, r.lokasi || "-"), el("td", {}, waktuWib(r.createdAt)), el("td", {}, status), aksi));
      if (buka) tb.append(el("tr", { className: "detail" }, el("td", { colSpan: kolom.length }, rincian(r))));
    });
    t.append(tb);
  }

  // ---- Formulir pendaftaran relawan: identitas terisi otomatis dari akun, tetapi boleh diubah ----
  const MIN_USIA = 17, MAX_USIA = 100; // sama dengan batas di server (api.js)
  const umurDari = (iso) => { // usia (tahun) dari "YYYY-MM-DD", atau null bila tanggal tidak valid
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ""); if (!m) return null;
    const [, y, mo, d] = m.map(Number), t = new Date();
    if (new Date(y, mo - 1, d).getMonth() !== mo - 1) return null;
    let u = t.getFullYear() - y; if (t.getMonth() + 1 < mo || (t.getMonth() + 1 === mo && t.getDate() < d)) u--;
    return u;
  };
  function perbaruiUsia() {
    const lahir = $("reg-lahir"), u = umurDari(lahir.value);
    $("reg-usia").value = u === null || u < 0 ? "" : `${u} tahun`;
    lahir.setCustomValidity(!lahir.value ? "" : u === null || u < 0 || u > MAX_USIA ? "Tanggal lahir tidak valid." : u < MIN_USIA ? `Usia minimal pendaftar adalah ${MIN_USIA} tahun.` : "");
  }
  $("reg-lahir").max = new Date().toISOString().slice(0, 10);
  $("reg-lahir").addEventListener("input", perbaruiUsia);
  async function isiDariAkun() {
    try {
      const p = await api("/api/profil");
      $("reg-email").value = p.email || "";
      $("reg-nama-lengkap").value = p.namaLengkap || "";
      $("reg-tempat-lahir").value = p.tempatLahir || "";
      $("reg-lahir").value = p.tanggalLahir || "";
      $("reg-jk").value = p.jenisKelamin || "";
      $("reg-hp").value = (p.hp || "").replace(/^\+62/, ""); // awalan +62 sudah tampil di samping kolom
      perbaruiUsia();
    } catch (e) { pesan("reg-msg", e.message, true); }
  }

  // Foto: dikecilkan jadi JPEG persegi 480px di browser (juga membuang data lokasi/EXIF) sebelum dikirim
  $("reg-foto").addEventListener("change", async (e) => {
    const f = e.target.files[0], ket = $("foto-ket"), prev = $("foto-prev");
    fotoData = null; prev.hidden = true;
    if (!f) { tampilFotoLama(); return; }
    if (!f.type.startsWith("image/") || f.size > 15 * 1024 * 1024) { ket.textContent = "File harus berupa gambar dan maksimal 15 MB."; e.target.value = ""; tampilFotoLama(true); return; }
    try {
      const bmp = await createImageBitmap(f);
      const sisi = Math.min(bmp.width, bmp.height), c = el("canvas", { width: 480, height: 480 });
      c.getContext("2d").drawImage(bmp, (bmp.width - sisi) / 2, (bmp.height - sisi) / 2, sisi, sisi, 0, 0, 480, 480);
      fotoData = c.toDataURL("image/jpeg", 0.85);
      prev.src = fotoData; prev.hidden = false; ket.textContent = "Foto siap dikirim.";
    } catch { ket.textContent = "Format foto tidak didukung. Gunakan JPG atau PNG."; e.target.value = ""; tampilFotoLama(true); }
  });
  // Saat memperbaiki pendaftaran: tampilkan foto yang sudah tersimpan (kolom file browser memang tidak bisa terisi otomatis)
  function tampilFotoLama(tanpaTeks) {
    const prev = $("foto-prev");
    if (!modeEdit || !fotoTersimpan) return;
    prev.src = fotoTersimpan; prev.hidden = false;
    if (!tanpaTeks) $("foto-ket").textContent = "Foto yang sudah tersimpan (ditampilkan di bawah). Pilih foto baru hanya jika ingin menggantinya.";
  }
  // Keterangan di bawah kolom surat: nama berkas tersimpan beserta tautan untuk melihatnya
  function ketSuratLama(jenis, ket) {
    const s = suratTersimpan[jenis];
    ket.className = "kecil";
    if (!modeEdit || !s) { ket.textContent = "Belum ada berkas. Format: PDF atau DOCX (Word)."; return; }
    ket.textContent = "";
    ket.append("Berkas tersimpan: ", el("a", { href: s.url, textContent: s.nama, download: s.nama }), ". Pilih berkas baru hanya jika ingin menggantinya.");
  }

  // ---- Pilihan Individu / Lembaga: isi formulir baru tampil setelah memilih; kolom yang tidak berlaku disembunyikan dan dinonaktifkan ----
  const SURAT_MAKS = 2 * 1024 * 1024; // sama dengan batas di server (api.js)
  function aturJenis() {
    const jenis = $("form-reg").elements.jenis.value || null; // radio group: "" bila belum memilih
    $("reg-isi").hidden = !jenis;
    document.querySelectorAll("#form-reg [data-untuk]").forEach((blok) => {
      const aktif = blok.dataset.untuk === jenis;
      blok.hidden = !aktif;
      blok.querySelectorAll("input, select, textarea").forEach((x) => { x.disabled = !aktif; });
    });
    pesan("reg-msg", "");
  }
  $("reg-jenis").addEventListener("change", aturJenis);
  aturJenis();

  // Bidang pengalaman: pilihan "Lainnya" memunculkan kotak untuk menyebutkan bidangnya
  function aturBidang() {
    const lain = $("reg-bidang").value === "Lainnya";
    $("bidang-lain-kotak").hidden = !lain;
    $("reg-bidang-lain").disabled = !lain; $("reg-bidang-lain").required = lain;
    if (!lain) $("reg-bidang-lain").value = "";
  }
  $("reg-bidang").addEventListener("change", aturBidang);
  $("form-reg").addEventListener("reset", () => setTimeout(aturBidang)); // reset mengembalikan pilihan ke awal

  // Berkas surat: hanya PDF atau DOCX, maksimal 2 MB (server memeriksa lagi isi berkasnya)
  document.querySelectorAll("#form-reg input[data-jenis]").forEach((inp) => inp.addEventListener("change", () => {
    const f = inp.files[0], ket = $(inp.id + "-ket");
    if (!f) { ketSuratLama(inp.dataset.jenis, ket); return; }
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!["pdf", "docx"].includes(ext)) { ket.textContent = "Berkas harus berformat PDF atau DOCX (Word)."; ket.className = "kecil galat"; inp.value = ""; return; }
    if (f.size > SURAT_MAKS) { ket.textContent = "Ukuran berkas maksimal 2 MB."; ket.className = "kecil galat"; inp.value = ""; return; }
    ket.className = "kecil"; ket.textContent = `${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB)`;
  }));
  const bacaBerkas = (f) => new Promise((ok, gagal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(",") + 1)); r.onerror = () => gagal(r.error); r.readAsDataURL(f); });

  // ---- Perbaiki pendaftaran yang ditolak: formulir yang sama, terisi data lama, dikirim dengan PUT /api/relawan/saya ----
  const TEKS_KIRIM = $("btn-kirim-daftar").textContent;
  function aturModeEdit(aktif) {
    modeEdit = aktif;
    $("btn-kirim-daftar").textContent = aktif ? "Kirim ulang pendaftaran" : TEKS_KIRIM;
    $("btn-batal-edit").hidden = !aktif;
    $("reg-mode-edit").hidden = !aktif;
    $("btn-edit-daftar").hidden = aktif || verifikasiSaya !== "ditolak";
    $("reg-foto").required = !aktif; // foto dan surat yang sudah tersimpan tidak wajib diunggah ulang
    $("form-reg").querySelectorAll("input[data-jenis]").forEach((i) => { i.required = !aktif; });
  }
  async function bukaEditDaftar() {
    try {
      const d = await api("/api/relawan/saya/data"), f = $("form-reg");
      f.reset(); fotoData = null; $("foto-prev").hidden = true;
      fotoTersimpan = d.fotoUrl ? d.fotoUrl + "?v=" + Date.now() : null; // ?v= agar foto yang baru diganti tidak tertahan di cache
      suratTersimpan = Object.fromEntries((d.surat || []).map((s) => [s.jenis, s]));
      f.elements.jenis.value = d.jenis; aturJenis();
      const isi = (n, v) => { if (f.elements[n] && v != null) f.elements[n].value = v; };
      ["email", "namaLengkap", "tempatLahir", "tanggalLahir", "jenisKelamin", "pekerjaan", "keahlian", "keahlianDetail", "lokasi", "pengalaman",
        "kontakNama", "kontakHubungan", "provinsi", "kabupaten", "kecamatan", "desa", "alamat"].forEach((n) => isi(n, d[n]));
      if (d.jenis === "Lembaga") isi("nama", d.nama);
      isi("hp", (d.hp || "").replace(/^\+62/, "")); isi("kontakHp", (d.kontakHp || "").replace(/^\+62/, "")); // awalan +62 sudah tampil di samping kolom
      f.elements.ketersediaan.value = d.ketersediaan || "";
      const bidang = f.elements.pengalamanBidang, daftarBidang = [...bidang.options].some((o) => o.value === d.pengalamanBidang);
      bidang.value = daftarBidang ? d.pengalamanBidang : "Lainnya"; aturBidang();
      if (!daftarBidang) isi("pengalamanBidangLain", d.pengalamanBidang);
      perbaruiUsia();
      aturModeEdit(true);
      for (const s of d.surat) { const ket = $("surat-" + s.jenis + "-ket"); if (ket) ketSuratLama(s.jenis, ket); }
      $("foto-ket").textContent = "";
      tampilFotoLama();
      pesan("reg-msg", "");
      f.hidden = false; f.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) { pesan("verifikasi-msg", e.message, true); }
  }
  function tutupEditDaftar() {
    if (!modeEdit) return;
    const f = $("form-reg");
    f.reset(); fotoData = null; $("foto-prev").hidden = true; $("foto-ket").textContent = "";
    fotoTersimpan = null; suratTersimpan = {};
    f.querySelectorAll("input[data-jenis]").forEach((i) => { $(i.id + "-ket").textContent = "Belum ada berkas. Format: PDF atau DOCX (Word)."; });
    aturJenis(); aturModeEdit(false);
    f.hidden = true; // hanya yang sudah terdaftar yang bisa berada di mode edit, jadi formulir pendaftaran baru memang tertutup
  }
  $("btn-edit-daftar").onclick = bukaEditDaftar;
  $("btn-batal-edit").onclick = tutupEditDaftar;

  $("form-reg").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target, body = data(form);
    body.foto = fotoData;
    if (!fotoData && !modeEdit) { pesan("reg-msg", "Foto profil wajib diunggah.", true); return; } // saat memperbaiki, foto lama boleh dipakai terus
    body.persetujuan = form.elements.persetujuan.checked;
    body.surat = {};
    try {
      for (const inp of form.querySelectorAll("input[data-jenis]:not(:disabled)")) if (inp.files[0]) body.surat[inp.dataset.jenis] = { nama: inp.files[0].name, data: await bacaBerkas(inp.files[0]) }; // saat memperbaiki, surat lama boleh dipakai terus
    } catch { pesan("reg-msg", "Berkas surat tidak dapat dibaca. Pilih ulang berkasnya.", true); return; }
    if (JSON.stringify(body).length > 7.5 * 1024 * 1024) { pesan("reg-msg", "Total ukuran foto dan surat terlalu besar (maksimal sekitar 6 MB jika digabung). Kecilkan berkasnya lalu coba lagi.", true); return; } // batas server 8 MB
    try {
      const edit = modeEdit;
      const d = await api(edit ? "/api/relawan/saya" : "/api/relawan", { method: edit ? "PUT" : "POST", body });
      form.reset(); fotoData = null; fotoTersimpan = null; suratTersimpan = {}; $("foto-prev").hidden = true; pesan("reg-msg", "");
      form.querySelectorAll("input[data-jenis]").forEach((i) => { $(i.id + "-ket").textContent = "Belum ada berkas. Format: PDF atau DOCX (Word)."; });
      aturJenis(); aturModeEdit(false);
      setUser(d.user);
      await Dialog.info({
        judul: edit ? "Pendaftaran dikirim ulang" : "Pendaftaran terkirim",
        isi: edit
          ? "Perbaikan pendaftaran Anda sudah dikirim dan menunggu verifikasi admin GMLS. Anda akan menerima notifikasi (ikon lonceng) setelah ada keputusan."
          : `Terima kasih, pendaftaran Anda sebagai ${body.jenis === "Lembaga" ? "lembaga" : "relawan"} sudah kami terima dan menunggu verifikasi admin GMLS.\n\nSetelah diterima, Anda tampil di daftar Relawan & Lembaga, dapat mengubah status sendiri, dan dapat bergabung ke Komunitas Whatsapp Relawan. Anda akan menerima notifikasi (ikon lonceng) setelah ada keputusan.`,
        tombol: "OK",
      });
    } catch (err) { pesan("reg-msg", err.message, true); }
  });

  // ---- "Hapus data saya": relawan menghapus profil dan fotonya sendiri (akun tetap ada) ----
  $("btn-hapus-data").onclick = async () => {
    const ya = await Dialog.konfirmasi({
      judul: "Hapus data relawan Anda?",
      isi: verifikasiSaya !== "diterima"
        ? "Seluruh data pendaftaran Anda (identitas, kontak, alamat, kontak darurat, pengalaman, foto, dan surat) akan dihapus permanen dan tidak bisa dikembalikan. Akun login Anda tetap ada dan Anda dapat mendaftar lagi kapan saja."
        : "Identitas, kontak, alamat, kontak darurat, pengalaman, foto, dan surat Anda akan dihapus permanen dan tidak bisa dikembalikan. Nama, cluster kebencanaan, dan lokasi tugas Anda tetap tampil di tabel dengan status Tidak Aktif beserta tanggalnya, supaya orang tahu Anda pernah bertugas. Akun login Anda tetap ada.",
      ya: "Ya, hapus data saya", batal: "Batal",
    });
    if (!ya) return;
    try {
      const belumDiterima = verifikasiSaya !== "diterima";
      const d = await api("/api/relawan/saya", { method: "DELETE" });
      tutupEditDaftar();
      setUser(d.user);
      await Dialog.info({ judul: "Data Anda sudah dihapus", isi: belumDiterima ? "Seluruh data pendaftaran Anda telah dihapus. Anda dapat mendaftar lagi kapan saja." : "Data sensitif dan foto Anda telah dihapus. Baris Anda di tabel tetap ada dengan status Tidak Aktif. Anda dapat mendaftar lagi kapan saja.", tombol: "OK" });
    } catch (e) { pesan("relawan-msg", e.message, true); }
  };

  // ---- Log aktivitas (admin) ----
  const AKSI = {
    login: "Masuk sebagai admin", login_gagal: "Gagal masuk ke akun admin", verifikasi: "Verifikasi item", hapus_item: "Hapus item",
    terbit_laporan: "Terbitkan Laporan GMLS", ubah_status: "Ubah status relawan", ubah_lokasi: "Ubah lokasi tugas relawan", tetapkan_lokasi: "Tetapkan lokasi tugas relawan",
    hapus_relawan: "Hapus relawan dari daftar", ekspor_relawan: "Unduh data relawan (CSV)", hapus_data_sendiri: "Relawan menghapus data sensitifnya", lihat_relawan: "Membuka data lengkap relawan", lihat_foto: "Membuka foto relawan",
    konfirmasi_tugas: "Konfirmasi lokasi tugas relawan", selesai_tugas: "Relawan menandai tugas selesai",
    ubah_status_sendiri: "Relawan mengubah status sendiri", lihat_surat: "Mengunduh surat relawan", ganti_template_surat: "Ganti template surat pernyataan relawan", reset_template_surat: "Kembalikan template surat pernyataan ke bawaan",
    terima_relawan: "Terima pendaftar relawan", tolak_relawan: "Tolak pendaftar relawan", perbarui_pendaftaran: "Relawan memperbaiki pendaftaran",
    posko_tambah: "Tambah posko", posko_ubah: "Ubah posko", posko_hapus: "Hapus posko", // fitur Posko sudah dihapus; label dipertahankan agar catatan lama di Log Aktivitas tetap terbaca
    minta_reset_sandi: "Meminta tautan reset password", reset_sandi: "Reset password lewat email",
  };
  let log = { items: [], lagi: false };
  async function muatLog(awal) {
    if (!admin()) return;
    try {
      const d = await api("/api/log" + (awal || !log.items.length ? "" : `?sebelum=${log.items[log.items.length - 1].id}`));
      log = awal ? d : { items: [...log.items, ...d.items], lagi: d.lagi };
      pesan("log-msg", "");
      renderLog();
    } catch (e) { pesan("log-msg", e.message, true); }
  }
  function renderLog() {
    const t = $("tabel-log"); t.replaceChildren();
    t.append(el("thead", {}, el("tr", {}, ...["Waktu", "Admin", "Aksi", "Rincian", "IP"].map((k) => el("th", { scope: "col", textContent: k })))));
    const tb = el("tbody");
    if (!log.items.length) tb.append(el("tr", {}, el("td", { colSpan: 5, textContent: "Belum ada aktivitas tercatat." })));
    log.items.forEach((l) => tb.append(el("tr", {},
      ...[new Date(l.ts).toLocaleString("id-ID"), l.admin, AKSI[l.aksi] || l.aksi, l.rincian || "-", l.ip || "-"].map((v) => el("td", { textContent: v })))));
    t.append(tb);
    $("log-lagi").hidden = !log.lagi;
  }
  $("log-lagi").onclick = () => muatLog(false);

  // ---- Laporan Lapangan (wajib masuk; admin = Laporan GMLS) ----
  Object.keys(WARNA).forEach((k) => $("lapor-kategori").append(new Option(k, k)));
  const STATUS_KIRIMAN = { menunggu: ["Menunggu verifikasi", "oranye"], disetujui: ["Tampil di timeline", "hijau"] };
  async function muatSaya() {
    if (!user) return;
    try {
      const { items } = await api("/api/laporan/saya");
      const ul = $("saya"); ul.replaceChildren();
      if (!items.length) { ul.append(el("li", { textContent: "Belum ada kiriman." })); return; }
      items.forEach((l) => {
        const [teks, warna] = STATUS_KIRIMAN[l.status] || [l.status, "merah"];
        ul.append(el("li", {}, el("span", {}, el("span", { className: "jdl", textContent: l.judul }), ` · ${l.kategori} · ${l.sumber} · ${new Date(l.ts).toLocaleString("id-ID")}`),
          el("span", { className: "pil " + warna, textContent: teks })));
      });
    } catch {}
  }

  $("form-lapor").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const body = data(e.target);
      if (admin()) body.penting = $("lapor-penting").checked; // hanya admin; server mengabaikannya dari akun lain
      const d = await api("/api/laporan", { method: "POST", body });
      e.target.reset();
      pesan("lapor-msg", "");
      muatSaya(); muat(); muatAntrian();
      await Dialog.info({
        judul: "Laporan berhasil dibuat",
        isi: d.status === "disetujui"
          ? (d.penting ? "Laporan GMLS Anda sudah diterbitkan dengan tanda PENTING. Pengguna yang sudah masuk akan menerima notifikasi." : "Laporan GMLS Anda sudah diterbitkan dan tampil di timeline.")
          : "Laporan Anda berhasil dikirim dan sedang menunggu verifikasi admin sebelum tampil di timeline.",
        tombol: "OK",
      });
    } catch (err) { pesan("lapor-msg", err.message, true); }
  });

  api("/api/me").then((d) => setUser(d.user)).catch(() => setUser(null));
  tampil();
})();
