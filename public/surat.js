// Surat Pernyataan Ketersediaan untuk pendaftar Individu: tombol "Buat surat otomatis (PDF)" mengisi template surat GMLS dengan data formulir,
// sehingga pendaftar tinggal menandatangani. Template dan letak datanya bisa diganti admin (tombol "Update PDF", /api/surat-template);
// bila belum diganti dipakai surat/template-pernyataan-relawan.pdf. PDF dibuat di browser (pdf-lib, vendor/pdf-lib.min.js); data tidak dikirim ke mana pun.
(() => {
  const $ = (id) => document.getElementById(id);
  const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  const TEMPLATE_BAWAAN = "surat/template-pernyataan-relawan.pdf"; // dipakai bila admin belum mengganti template
  const TEMPLATE_ADMIN = "/api/surat-template/berkas"; // template PDF yang diunggah admin (tombol "Update PDF")



  let mulaiMuat = null;
  const muatPdfLib = () => mulaiMuat ||= new Promise((ok, gagal) => {
    if (window.PDFLib) return ok();
    const s = document.createElement("script");
    s.src = "vendor/pdf-lib.min.js"; s.onload = () => ok(); s.onerror = () => { mulaiMuat = null; gagal(new Error("Pustaka pembuat PDF gagal dimuat. Periksa koneksi lalu coba lagi.")); };
    document.head.append(s);
  });

  const rapi = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const tglLengkap = (iso) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${BULAN[m - 1]} ${y}`; };
  function formatHp(v) {
    let d = String(v ?? "").replace(/\D/g, "");
    if (d.startsWith("62")) d = d.slice(2); else if (d.startsWith("0")) d = d.slice(1);
    return d ? `+62 ${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7)}`.trim() : "";
  }

  // Font standar PDF hanya mendukung huruf Latin (WinAnsi). Huruf lain diganti huruf dasarnya, atau tanda tanya.
  function amanUntuk(font, teks) {
    return [...teks].map((ch) => {
      try { font.encodeText(ch); return ch; } catch { /* lanjut */ }
      const dasar = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      try { font.encodeText(dasar); return dasar; } catch { return "?"; }
    }).join("");
  }


  // Data pendaftar -> isi tiap jenis penanda pada template (kunci sama dengan FIELDS di surat-template.js)
  function nilaiPenanda(d, now = new Date()) {
    return {
      nama: d.nama, ttl: `${d.tempatLahir}, ${tglLengkap(d.tanggalLahir)}`, alamat: d.alamat, hp: formatHp(d.hp), email: d.email, pekerjaan: d.pekerjaan,
      kota: d.kabupaten, tanggal: `${now.getDate()} ${BULAN[now.getMonth()]} ${now.getFullYear()}`,
      hari: String(now.getDate()).padStart(2, "0"), bulan: String(now.getMonth() + 1).padStart(2, "0"), tahun: String(now.getFullYear()),
    };
  }

  // cfg = { penempatan: [{k, p, x, y, l, u, a, w}], pdfKustom } dari /api/surat-template (letak data yang ditandai admin pada template).
  // pdfBytes (opsional) = template yang belum disimpan (pratinjau admin); bila kosong, template diambil dari server.
  async function buatPdf(d, cfg, pdfBytes = null) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    if (!pdfBytes) {
      const resp = await fetch(cfg.pdfKustom ? TEMPLATE_ADMIN : TEMPLATE_BAWAAN, { cache: "no-store" });
      if (!resp.ok) throw new Error("Template surat tidak ditemukan di server.");
      pdfBytes = await resp.arrayBuffer();
    }
    let pdf;
    try { pdf = await PDFDocument.load(pdfBytes); } catch { throw new Error("Template surat tidak dapat dibaca. Hubungi admin GMLS."); }
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    const halaman = pdf.getPages(), hitam = rgb(0, 0, 0), putih = rgb(1, 1, 1);
    const nilai = nilaiPenanda(d);
    const lebar = (t, u) => font.widthOfTextAtSize(t, u);

    for (const t of cfg.penempatan) {
      const hal = halaman[t.p - 1], teks = amanUntuk(font, rapi(nilai[t.k]));
      if (!hal || !teks) continue;
      if (t.w) hal.drawRectangle({ x: t.x - 0.6, y: t.y - 2.6, width: t.l + 1.2, height: 4.6, color: putih }); // tutup titik-titik/garis di bawah isian
      const geser = (w) => (t.a === "c" ? (t.l - w) / 2 : t.a === "r" ? t.l - w : 0);
      let u = t.u; while (u > 7 && lebar(teks, u) > t.l) u -= 0.5;
      if (lebar(teks, u) <= t.l) { hal.drawText(teks, { x: t.x + geser(lebar(teks, u)), y: t.y, size: u, font, color: hitam }); continue; }
      // masih terlalu panjang: dua baris kecil (ukuran 7) dalam tinggi satu baris isian; baris kedua dipotong dengan "..." bila perlu
      let a = "", b = "", baris2 = false;
      for (const k of teks.split(" ")) { const coba = (a ? a + " " : "") + k; if (!baris2 && lebar(coba, 7) <= t.l) a = coba; else { baris2 = true; b = (b ? b + " " : "") + k; } }
      if (lebar(b, 7) > t.l) { while (b.length > 1 && lebar(b + "...", 7) > t.l) b = b.slice(0, -1); b = b.trimEnd() + "..."; }
      hal.drawText(a, { x: t.x + geser(lebar(a, 7)), y: t.y + 3.4, size: 7, font, color: hitam });
      if (b) hal.drawText(b, { x: t.x + geser(lebar(b, 7)), y: t.y - 3.6, size: 7, font, color: hitam });
    }

    pdf.setTitle("Surat Pernyataan Kesediaan dan Komitmen Menjadi Relawan GMLS");
    pdf.setSubject("Diisi otomatis dari formulir pendaftaran Infohub; tinggal ditandatangani");
    return pdf.save();
  }

  // Template dan letak datanya diambil dari server: admin dapat menggantinya lewat tombol "Update PDF".
  async function ambilKonfig() {
    const r = await fetch("/api/surat-template", { cache: "no-store" });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.penempatan?.length) throw new Error("Pengaturan template surat tidak dapat dimuat dari server. Coba lagi sebentar lagi.");
    return j;
  }
  // dipakai juga oleh pratinjau di editor admin (surat-editor.js)
  window.SuratGmls = { buat: async (d, cfg, pdfBytes) => { await muatPdfLib(); return buatPdf(d, cfg, pdfBytes); }, nilai: nilaiPenanda, siap: muatPdfLib };

  // Data diambil dari formulir pendaftaran. Semua yang dipakai surat wajib sudah terisi.
  const WAJIB = [["namaLengkap", "Nama lengkap"], ["tempatLahir", "Tempat lahir"], ["tanggalLahir", "Tanggal lahir"], ["hp", "Nomor HP"], ["pekerjaan", "Pekerjaan"], ["email", "Email"],
    ["alamat", "Alamat lengkap"], ["kabupaten", "Kabupaten / Kota"], ["kecamatan", "Kecamatan"], ["provinsi", "Provinsi"]];

  async function klik() {
    const f = $("form-reg").elements, pesan = $("surat-msg"), tombol = $("btn-buat-surat");
    const nilai = Object.fromEntries(WAJIB.map(([k]) => [k, rapi(f[k]?.value)]));
    const kurang = WAJIB.filter(([k]) => !nilai[k]);
    if (kurang.length) {
      pesan.className = "kecil galat";
      pesan.textContent = "Lengkapi dulu bagian Identitas Dasar dan Informasi Domisili: " + kurang.map(([, n]) => n).join(", ") + ".";
      f[kurang[0][0]].focus(); return;
    }
    const lahir = nilai.tanggalLahir;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(lahir)) { pesan.className = "kecil galat"; pesan.textContent = "Tanggal lahir tidak valid."; f.tanggalLahir.focus(); return; }
    const alamat = [nilai.alamat, rapi(f.desa?.value), nilai.kecamatan, nilai.kabupaten, nilai.provinsi].filter(Boolean).join(", ");
    tombol.disabled = true; pesan.className = "kecil"; pesan.textContent = "Membuat surat...";
    try {
      await muatPdfLib();
      const cfg = await ambilKonfig();
      const bytes = await buatPdf({ nama: nilai.namaLengkap, tempatLahir: nilai.tempatLahir, tanggalLahir: lahir, alamat, hp: nilai.hp, email: nilai.email, pekerjaan: rapi(f.pekerjaan?.value), kabupaten: nilai.kabupaten }, cfg);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url; a.download = "Surat-Pernyataan-Relawan-" + (nilai.namaLengkap.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "GMLS") + ".pdf";
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      pesan.className = "kecil ok";
      pesan.textContent = "Surat sudah diunduh. Periksa isinya, cetak, tanda tangani, lalu unggah hasil pindaiannya (PDF) di kolom di atas.";
    } catch (e) { pesan.className = "kecil galat"; pesan.textContent = e.message || "Surat gagal dibuat."; }
    tombol.disabled = false;
  }
  $("btn-buat-surat")?.addEventListener("click", klik);
})();
