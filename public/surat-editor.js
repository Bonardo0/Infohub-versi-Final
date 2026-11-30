// Admin: tombol "Update PDF" di halaman Relawan & Lembaga. Admin mengunggah PDF template surat pernyataan yang baru, lalu menandai pada
// pratinjau halaman letak tiap data relawan (nama, alamat, dst.). Pratinjau halaman memakai pdf.js (vendor/pdfjs); PDF terisi tetap dibuat
// oleh surat.js (pdf-lib). Hasil disimpan lewat /api/surat-template dan langsung dipakai pendaftar berikutnya.
(() => {
  const $ = (id) => document.getElementById(id);
  const tombol = $("btn-update-pdf"), dlg = $("dlg-surat");
  if (!tombol || !dlg) return;
  const WIB = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" });
  const CONTOH = { nama: "Nama Contoh Relawan", tempatLahir: "Lebak", tanggalLahir: "2000-01-31", alamat: "Kp. Contoh RT 001/RW 002, Panggarangan, Lebak, Banten", hp: "081234567890", email: "contoh@email.com", pekerjaan: "Mahasiswa", kabupaten: "Lebak" };
  const MAKS_PDF = 2 * 1024 * 1024;
  let cfg = null, bytes = null, bytesBaru = false, tanda = [], halaman = [], dipilih = null, siap = null, awal = "", sibuk = false, pdfjs = null, namaBerkas = "", tokenMuat = 0;

  async function api(metode, badan) {
    const r = await fetch("/api/surat-template", { method: metode, headers: badan ? { "Content-Type": "application/json" } : undefined, body: badan ? JSON.stringify(badan) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Kesalahan server (${r.status})`);
    return d;
  }
  const pesan = (t, galat = false) => { const e = $("ds-msg"); e.textContent = t; e.className = "kecil " + (t ? (galat ? "galat" : "ok") : ""); };
  const status = () => JSON.stringify([tanda, bytesBaru]);
  const contohNilai = () => window.SuratGmls.nilai(CONTOH);

  async function muatPdfjs() {
    if (pdfjs) return pdfjs;
    pdfjs = await import("/vendor/pdfjs/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.mjs";
    return pdfjs;
  }

  // ---- Pratinjau halaman + penanda ----
  async function gambarHalaman() {
    const token = ++tokenMuat, wrap = $("ds-halaman-wrap");
    wrap.replaceChildren(); halaman = [];
    const lib = await muatPdfjs();
    const doc = await lib.getDocument({ data: bytes.slice(), standardFontDataUrl: "/vendor/pdfjs/standard_fonts/", isEvalSupported: false }).promise;
    if (doc.numPages > 20) throw new Error("Template maksimal 20 halaman.");
    const lebarMaks = Math.min(wrap.clientWidth - 24 || 700, 720);
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i);
      if (token !== tokenMuat) return;
      if (pg.rotate % 360 !== 0) throw new Error(`Halaman ${i} berputar (rotasi). Putar dulu PDF-nya agar tegak lalu unggah ulang.`);
      const v1 = pg.getViewport({ scale: 1 }), skala = Math.min(lebarMaks / v1.width, 1.6), v = pg.getViewport({ scale: skala });
      const dpr = window.devicePixelRatio || 1, cv = document.createElement("canvas");
      cv.width = Math.floor(v.width * dpr); cv.height = Math.floor(v.height * dpr); cv.style.width = v.width + "px"; cv.style.height = v.height + "px";
      const div = document.createElement("div"); div.className = "ds-hal"; div.style.width = v.width + "px"; div.style.height = v.height + "px"; div.dataset.p = i;
      div.append(cv); wrap.append(div);
      halaman.push({ el: div, p: i, w: v1.width, h: v1.height, skala });
      div.addEventListener("pointerdown", (e) => { if (e.target === div || e.target === cv) taruh(e, halaman[i - 1]); });
      await pg.render({ canvasContext: cv.getContext("2d"), viewport: pg.getViewport({ scale: skala * dpr }) }).promise;
    }
    gambarTanda();
  }

  function gambarTanda() {
    document.querySelectorAll(".ds-tanda").forEach((e) => e.remove());
    const nilai = contohNilai();
    tanda.forEach((t, idx) => {
      const h = halaman[t.p - 1]; if (!h) return;
      const el = document.createElement("div"); el.className = "ds-tanda" + (idx === dipilih ? " pilih" : ""); el.tabIndex = 0;
      const u = t.u * h.skala;
      Object.assign(el.style, { left: t.x * h.skala + "px", width: t.l * h.skala + "px", top: (h.h - t.y) * h.skala - u * 0.85 + "px", height: u * 1.15 + "px", fontSize: u + "px", textAlign: { l: "left", c: "center", r: "right" }[t.a] });
      el.textContent = nilai[t.k] || ""; el.title = `${cfg.fields[t.k]} (halaman ${t.p})`;
      const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = cfg.fields[t.k].replace(/ \(.*\)$/, ""); el.append(tag);
      el.addEventListener("pointerdown", (e) => mulaiGeser(e, idx, el));
      el.addEventListener("keydown", (e) => geserTombol(e, idx));
      h.el.append(el);
    });
    gambarChips(); gambarPanel();
  }

  function mulaiGeser(e, idx, el) {
    e.preventDefault(); e.stopPropagation(); siap = null; dipilih = idx;
    const t = tanda[idx], h = halaman[t.p - 1], x0 = e.clientX, y0 = e.clientY, tx = t.x, ty = t.y; let gerak = false;
    el.setPointerCapture(e.pointerId);
    const bergerak = (ev) => { gerak = true; t.x = Math.max(0, Math.min(h.w - 5, Math.round((tx + (ev.clientX - x0) / h.skala) * 10) / 10)); t.y = Math.max(0, Math.min(h.h, Math.round((ty - (ev.clientY - y0) / h.skala) * 10) / 10)); posisi(el, t, h); };
    const selesai = () => { el.removeEventListener("pointermove", bergerak); el.removeEventListener("pointerup", selesai); el.removeEventListener("pointercancel", selesai); gambarTanda(); el.isConnected; };
    el.addEventListener("pointermove", bergerak); el.addEventListener("pointerup", selesai); el.addEventListener("pointercancel", selesai);
    document.querySelectorAll(".ds-tanda.pilih").forEach((n) => n.classList.remove("pilih")); el.classList.add("pilih"); gambarPanel(); gambarChips();
  }
  const posisi = (el, t, h) => { el.style.left = t.x * h.skala + "px"; el.style.top = (h.h - t.y) * h.skala - t.u * h.skala * 0.85 + "px"; };
  function geserTombol(e, idx) {
    const t = tanda[idx], d = e.shiftKey ? 5 : 0.5, h = halaman[t.p - 1];
    const peta = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] };
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); hapus(idx); return; }
    if (!peta[e.key]) return; e.preventDefault();
    t.x = Math.max(0, Math.min(h.w - 5, Math.round((t.x + peta[e.key][0]) * 10) / 10)); t.y = Math.max(0, Math.min(h.h, Math.round((t.y + peta[e.key][1]) * 10) / 10)); dipilih = idx; gambarTanda();
    document.querySelectorAll(".ds-tanda.pilih")[0]?.focus();
  }
  function taruh(e, h) {
    if (!siap) { dipilih = null; gambarTanda(); return; }
    const r = h.el.getBoundingClientRect(), x = (e.clientX - r.left) / h.skala, y = h.h - (e.clientY - r.top) / h.skala;
    const kiri = ["nama", "ttl", "alamat", "hp", "email", "pekerjaan"].includes(siap);
    const l = Math.min(kiri ? 220 : 100, Math.max(30, h.w - x - 10));
    tanda.push({ k: siap, p: h.p, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, l, u: 10.5, a: kiri ? "l" : "c", w: false });
    dipilih = tanda.length - 1; siap = null; atur(); gambarTanda();
  }
  function hapus(idx) { tanda.splice(idx, 1); dipilih = null; gambarTanda(); }

  function atur() { document.querySelectorAll(".ds-hal").forEach((e) => e.classList.toggle("siap", !!siap)); $("ds-petunjuk").textContent = siap ? `Klik pada halaman di tempat "${cfg.fields[siap]}" akan dicetak (titik klik = garis dasar tulisan).` : (tanda.length ? "Klik penanda untuk mengatur ukuran/rata, geser untuk memindah, tombol panah untuk menggeser halus." : "Pilih jenis data di atas, lalu klik pada halaman template."); }
  function gambarChips() {
    const box = $("ds-chips"); box.replaceChildren();
    for (const [k, label] of Object.entries(cfg.fields)) {
      const n = tanda.filter((t) => t.k === k).length, b = document.createElement("button");
      b.type = "button"; b.className = "ds-chip"; b.setAttribute("aria-pressed", siap === k ? "true" : "false");
      b.innerHTML = ""; b.append(label); if (n) { const s = document.createElement("span"); s.className = "n"; s.textContent = ` ✓${n}`; b.append(s); }
      b.addEventListener("click", () => { siap = siap === k ? null : k; gambarChips(); atur(); });
      box.append(b);
    }
    atur();
  }
  function gambarPanel() {
    const t = tanda[dipilih], p = $("ds-panel"); p.hidden = !t; if (!t) return;
    $("ds-panel-judul").textContent = `${cfg.fields[t.k]} · halaman ${t.p}`;
    $("ds-u").value = t.u; $("ds-l").value = t.l; $("ds-a").value = t.a; $("ds-w").checked = t.w;
  }
  const ubah = (kunci, nilai, min, max) => { const t = tanda[dipilih]; if (!t) return; const n = Number(nilai); if (kunci === "u" || kunci === "l") { if (!Number.isFinite(n) || n < min || n > max) return; t[kunci] = n; } else t[kunci] = nilai; const i = dipilih; gambarTanda(); dipilih = i; };
  $("ds-u").addEventListener("change", (e) => ubah("u", e.target.value, 5, 30));
  $("ds-l").addEventListener("change", (e) => ubah("l", e.target.value, 10, 600));
  $("ds-a").addEventListener("change", (e) => ubah("a", e.target.value));
  $("ds-w").addEventListener("change", (e) => ubah("w", e.target.checked));
  $("ds-hapus").addEventListener("click", () => dipilih != null && hapus(dipilih));

  // ---- Memuat, mengunggah, menyimpan ----
  async function ambilBytes(c) {
    const r = await fetch(c.pdfKustom ? "/api/surat-template/berkas" : "surat/template-pernyataan-relawan.pdf", { cache: "no-store" });
    if (!r.ok) throw new Error("Template saat ini tidak dapat dimuat.");
    return new Uint8Array(await r.arrayBuffer());
  }
  function info() {
    $("ds-info").textContent = cfg.bawaan ? "Saat ini memakai template bawaan GMLS (belum pernah diganti)."
      : `Template ${cfg.pdfKustom ? "diganti" : "diatur"} ${WIB.format(cfg.diubahAt)} WIB${cfg.diubahOleh ? " oleh " + cfg.diubahOleh : ""}.`;
    $("ds-bawaan").disabled = cfg.bawaan; $("ds-nama-file").textContent = namaBerkas || (cfg.pdfKustom ? "Template unggahan admin sedang dipakai" : "Template bawaan sedang dipakai");
  }
  async function muat() {
    cfg = await (await fetch("/api/surat-template", { cache: "no-store" })).json();
    bytes = await ambilBytes(cfg); bytesBaru = false; namaBerkas = ""; tanda = cfg.penempatan.map((t) => ({ ...t })); dipilih = null; siap = null;
    info(); pesan("");
  }
  async function buka() {
    tombol.disabled = true;
    try { await muat(); dlg.showModal(); await gambarHalaman(); awal = status(); $("ds-simpan").focus(); }
    catch (e) { if (dlg.open) pesan(e.message, true); else { const k = $("relawan-msg"); if (k) { k.textContent = e.message; k.className = "galat"; } } }
    finally { tombol.disabled = false; }
  }

  $("ds-file").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    if (f.size > MAKS_PDF) return pesan("Ukuran PDF maksimal 2 MB.", true);
    const b = new Uint8Array(await f.arrayBuffer());
    if (String.fromCharCode(...b.subarray(0, 5)) !== "%PDF-") return pesan("Berkas bukan PDF yang valid.", true);
    if (tanda.length && !(await Dialog.konfirmasi({ judul: "Ganti template?", isi: "Penanda letak data yang sudah dibuat akan dihapus karena tata letak template baru berbeda.", ya: "Ya, ganti", batal: "Batal" }))) return;
    const lama = [bytes, bytesBaru, namaBerkas, tanda];
    bytes = b; bytesBaru = true; namaBerkas = f.name; tanda = []; dipilih = null; siap = null;
    try {
      await window.SuratGmls.siap();
      try { await window.PDFLib.PDFDocument.load(b); } catch { throw new Error("PDF ini tidak dapat dipakai sebagai template (mungkin terkunci/terenkripsi). Simpan ulang tanpa kata sandi lalu coba lagi."); }
      await gambarHalaman(); info(); pesan(`Template "${f.name}" dimuat. Sekarang tandai letak data relawan.`); }
    catch (er) { [bytes, bytesBaru, namaBerkas, tanda] = lama; try { await gambarHalaman(); } catch { /* biarkan */ } info(); pesan(er.message || "PDF tidak dapat dibaca.", true); }
  });

  function kePdfBase64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

  async function simpan() {
    if (sibuk) return;
    if (!tanda.some((t) => t.k === "nama")) { pesan("Tandai minimal letak Nama lengkap.", true); return; }
    sibuk = true; $("ds-simpan").disabled = true; pesan("Menyimpan...");
    try {
      const badan = { halaman: halaman.length, penempatan: tanda }; if (bytesBaru) badan.pdf = kePdfBase64(bytes);
      cfg = await api("PUT", badan); bytesBaru = false; namaBerkas = ""; tanda = cfg.penempatan.map((t) => ({ ...t })); dipilih = null; gambarTanda(); info(); awal = status();
      pesan("Tersimpan. Relawan yang membuat surat berikutnya memakai template ini.");
    } catch (e) { pesan(e.message, true); }
    sibuk = false; $("ds-simpan").disabled = false;
  }

  async function pratinjau() {
    const b = $("ds-pratinjau"); b.disabled = true; pesan("Membuat pratinjau...");
    try {
      if (!tanda.length) throw new Error("Belum ada penanda letak data.");
      const hasil = await window.SuratGmls.buat(CONTOH, { penempatan: tanda }, bytes.slice());
      const url = URL.createObjectURL(new Blob([hasil], { type: "application/pdf" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: "Pratinjau-Surat-Pernyataan-Relawan.pdf" });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      pesan("Pratinjau diunduh (berisi data contoh, belum tersimpan).");
    } catch (e) { pesan(e.message || "Pratinjau gagal dibuat.", true); }
    b.disabled = false;
  }

  async function bawaan() {
    if (!(await Dialog.konfirmasi({ judul: "Kembalikan ke template bawaan?", isi: "Template unggahan dan letak datanya akan diganti dengan template bawaan GMLS.", ya: "Ya, kembalikan", batal: "Batal" }))) return;
    try { await api("DELETE"); await muat(); await gambarHalaman(); awal = status(); pesan("Template dikembalikan ke bawaan."); } catch (e) { pesan(e.message, true); }
  }
  async function tutup() {
    if (status() !== awal && !(await Dialog.konfirmasi({ judul: "Tutup tanpa menyimpan?", isi: "Perubahan yang belum disimpan akan hilang.", ya: "Ya, tutup", batal: "Lanjut mengedit" }))) return;
    dlg.close();
  }

  tombol.addEventListener("click", buka);
  $("ds-simpan").addEventListener("click", simpan);
  $("ds-bawaan").addEventListener("click", bawaan);
  $("ds-pratinjau").addEventListener("click", pratinjau);
  $("ds-batal").addEventListener("click", tutup);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); tutup(); });
})();
