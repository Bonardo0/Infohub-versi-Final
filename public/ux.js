// Revisi 25: penyempurnaan UI/UX. Dimuat PALING AKHIR; tidak mengubah logika aplikasi yang sudah ada.
// Setiap bagian dibungkus sendiri-sendiri, jadi bila satu gagal, yang lain tetap jalan.
// Untuk membatalkan semuanya: hapus <script src="ux.js"> (dan <link> ke ux.css) dari halaman.
(() => {
  const $ = (id) => document.getElementById(id);
  const aman = (fn) => { try { fn(); } catch (e) { console.warn("ux.js:", e); } };
  const kurangGerak = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SVG = (isi, w = 22) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${isi}</svg>`;

  // ---------- 1. Pesan sementara (toast) menggantikan alert() yang memblokir ----------
  aman(() => {
    const wadah = document.createElement("div");
    wadah.id = "ux-toast"; wadah.setAttribute("role", "region"); wadah.setAttribute("aria-label", "Pemberitahuan");
    document.body.append(wadah);
    function toast(pesan, jenis = "galat") {
      const t = document.createElement("div");
      t.className = "ux-toast " + jenis;
      t.setAttribute("role", jenis === "galat" ? "alert" : "status");
      const s = document.createElement("span"); s.textContent = String(pesan);
      const x = document.createElement("button"); x.type = "button"; x.setAttribute("aria-label", "Tutup pesan"); x.textContent = "\u00D7";
      t.append(s, x);
      const tutup = () => { t.classList.add("keluar"); setTimeout(() => t.remove(), kurangGerak ? 0 : 220); };
      x.onclick = tutup;
      wadah.append(t);
      while (wadah.children.length > 3) wadah.firstChild.remove();
      setTimeout(tutup, jenis === "galat" ? 8000 : 5000);
    }
    window.toastSiaga = toast;
    // Kode lama memanggil alert(pesan) untuk galat (hapus/verifikasi gagal, lokasi tidak terbaca). Ganti dengan toast.
    window.alert = (pesan) => toast(pesan, "galat");
  });

  // ---------- 2. Judul tab per halaman, fokus ke halaman baru, dan tautan lewati-ke-konten ----------
  aman(() => {
    const JUDUL = { timeline: "Timeline", peta: "Peta", relawan: "Relawan & Lembaga", laporan: "Laporan Lapangan", notifikasi: "Notifikasi", log: "Log Aktivitas", donasi: "Donasi", tentang: "Tentang", baca: "Baca" };
    const dasar = "Infohub - Informasi Megathrust Selat Sunda";
    const utama = () => [...document.querySelectorAll("main[id^='view-']")].find((m) => !m.hidden) || document.querySelector("main");
    let terakhir = "";
    function sesuaikan(awal) {
      const m = utama(); if (!m) return;
      if (!m.id.startsWith("view-")) return; // halaman masuk/daftar: tidak ada pergantian halaman
      const v = m.id.replace("view-", "");
      if (v === terakhir) return;
      terakhir = v;
      if (v !== "baca") document.title = (v === "timeline" ? "" : (JUDUL[v] || "") + " | ") + dasar;
      if (awal) return;
      m.setAttribute("tabindex", "-1");
      m.focus({ preventScroll: true });   // pembaca layar langsung berada di halaman baru
    }
    const lewati = document.createElement("a");
    lewati.className = "lewati"; lewati.href = "#"; lewati.textContent = "Lewati ke konten utama";
    lewati.addEventListener("click", (e) => { e.preventDefault(); const m = utama(); if (m) { m.setAttribute("tabindex", "-1"); m.focus(); m.scrollIntoView({ behavior: kurangGerak ? "auto" : "smooth", block: "start" }); } });
    document.body.prepend(lewati);
    window.addEventListener("hashchange", () => setTimeout(() => sesuaikan(false), 0));
    sesuaikan(true);
    // baca.js mengembalikan judul tab ke judul bawaan setiap kali akun.js memasang halaman: saat halaman dibuka langsung lewat tautan (mis. /#tentang,
    // beberapa kali selama data akun dimuat) dan saat masuk/keluar. Karena itu judul halaman yang sedang terbuka dipasang ulang setiap kali judul tab berubah.
    const elJudul = document.querySelector("title");
    if (elJudul) new MutationObserver(() => {
      const m = utama(); if (!m || !m.id.startsWith("view-")) return;
      const v = m.id.replace("view-", "");
      if (v === "baca" || v === "timeline" || !JUDUL[v]) return; // Timeline memakai judul bawaan; halaman baca mengatur judulnya sendiri
      const judul = JUDUL[v] + " | " + dasar;
      if (document.title !== judul) document.title = judul;
    }).observe(elJudul, { childList: true, characterData: true, subtree: true });
    // Judul tab untuk halaman baca mengikuti judul artikel/laporan setelah dimuat
    const isi = $("baca-isi");
    if (isi) new MutationObserver(() => { const h = isi.querySelector("h2"); if (h && !$("view-baca").hidden) document.title = h.textContent.trim().slice(0, 80) + " | Infohub"; }).observe(isi, { childList: true, subtree: true });
  });

  // ---------- 3. Kerangka pemuatan (skeleton) di timeline, dan keadaan kosong bila gagal ----------
  aman(() => {
    const feed = $("feed"); if (!feed) return;
    const rangka = () => {
      const li = document.createElement("li");
      li.className = "item rangka-item"; li.setAttribute("aria-hidden", "true");
      li.innerHTML = '<div class="rg j"></div><div class="rg"></div><div class="rg m"></div>';
      return li;
    };
    const tampilkan = () => { if (!feed.children.length) { feed.append(rangka(), rangka(), rangka()); feed.setAttribute("aria-busy", "true"); } };
    tampilkan();
    // Setelah render() mengisi feed, kerangka hilang sendiri (feed.replaceChildren). Jika gagal dan tidak ada data, tampilkan pesan.
    const dot = $("dot");
    const cek = () => {
      const adaKerangka = feed.querySelector(".rangka-item");
      if (!adaKerangka) { feed.removeAttribute("aria-busy"); return; }
      if (dot && dot.classList.contains("err")) {
        feed.replaceChildren();
        const li = document.createElement("li");
        li.className = "empty";
        li.textContent = "Informasi belum bisa dimuat. Periksa koneksi internet Anda, lalu tekan \"Muat ulang sekarang\".";
        feed.append(li); feed.removeAttribute("aria-busy");
      }
    };
    new MutationObserver(cek).observe(feed, { childList: true });
    if (dot) new MutationObserver(cek).observe(dot, { attributes: true, attributeFilter: ["class"] });
    // Pengumuman jumlah hasil untuk pembaca layar (tidak terlihat)
    const sr = document.createElement("p"); sr.className = "sr-only"; sr.setAttribute("role", "status"); sr.setAttribute("aria-live", "polite");
    feed.before(sr);
    new MutationObserver(() => {
      const n = feed.querySelectorAll(".item:not(.rangka-item)").length;
      if (!feed.querySelector(".rangka-item")) sr.textContent = n ? `Menampilkan ${n} informasi.` : "Tidak ada informasi untuk pilihan ini.";
    }).observe(feed, { childList: true });
  });

  // ---------- 4. Tombol kembali ke atas ----------
  aman(() => {
    const b = document.createElement("button");
    b.id = "ux-atas"; b.type = "button"; b.setAttribute("aria-label", "Kembali ke atas"); b.title = "Kembali ke atas";
    b.innerHTML = SVG('<path d="m5 15 7-7 7 7"/>');
    b.onclick = () => window.scrollTo({ top: 0, behavior: kurangGerak ? "auto" : "smooth" });
    document.body.append(b);
    let tunggu = false;
    const atur = () => { tunggu = false; b.classList.toggle("tampil", window.scrollY > 700); };
    window.addEventListener("scroll", () => { if (!tunggu) { tunggu = true; requestAnimationFrame(atur); } }, { passive: true });
    atur();
  });

  // ---------- 5. Spanduk saat koneksi putus ----------
  aman(() => {
    const s = document.createElement("div");
    s.id = "ux-offline"; s.hidden = true; s.setAttribute("role", "status");
    s.textContent = "Anda sedang offline. Informasi yang tampil mungkin bukan yang terbaru.";
    const bar = document.querySelector(".topbar");
    if (bar) bar.after(s); else document.body.prepend(s);
    const atur = () => { s.hidden = navigator.onLine; };
    window.addEventListener("online", () => { atur(); window.toastSiaga?.("Koneksi kembali tersambung.", "ok"); document.getElementById("refresh")?.click(); });
    window.addEventListener("offline", atur);
    atur();
  });

  // ---------- 6. Penghitung huruf untuk kolom teks panjang ----------
  aman(() => {
    const pasang = (ta) => {
      const maks = +ta.getAttribute("maxlength"); if (!maks || ta.dataset.hitung) return;
      ta.dataset.hitung = "1";
      const c = document.createElement("span");
      c.className = "hitung"; c.setAttribute("aria-hidden", "true");
      const ubah = () => { const n = ta.value.length; c.textContent = `${n} / ${maks}`; c.classList.toggle("hampir", n >= maks * 0.9); };
      ta.addEventListener("input", ubah);
      ta.addEventListener("change", ubah);
      ta.form?.addEventListener("reset", () => setTimeout(ubah, 0));
      ta.after(c); ubah();
    };
    document.querySelectorAll("#view-relawan textarea[maxlength], #view-laporan textarea[maxlength]").forEach(pasang);
  });

  // ---------- 7. Kolom isian relawan: format nomor HP dan hapus spasi berlebih ----------
  // (Hanya merapikan tampilan; pola validasi di HTML tetap berlaku.)
  aman(() => {
    document.querySelectorAll("#reg-hp, #reg-kontak-hp").forEach((i) => {
      i.addEventListener("blur", () => {
        let v = i.value.replace(/[^\d]/g, "");
        if (v.startsWith("62")) v = v.slice(2);
        if (v.startsWith("0")) v = v.slice(1);
        if (v.length >= 9) i.value = [v.slice(0, 3), v.slice(3, 7), v.slice(7)].filter(Boolean).join(" ");
      });
    });
  });

  // ---------- 8. Tabel: bisa digulir dengan keyboard, dan diberi nama untuk pembaca layar ----------
  aman(() => {
    document.querySelectorAll(".tabel-wrap").forEach((w) => {
      w.tabIndex = 0; w.setAttribute("role", "region");
      const j = w.closest("section")?.querySelector("h2");
      if (j) w.setAttribute("aria-label", j.textContent.trim() + " (tabel, bisa digulir)");
    });
  });

  // ---------- 9. Tombol aksi yang sedang diproses ditandai (pemutar) ----------
  aman(() => {
    // Tombol Verifikasi/Hapus/Simpan memakai disabled saat jalan; tandai juga untuk pembaca layar
    document.addEventListener("click", (e) => {
      const b = e.target.closest(".aksi button, #btn-ubah-status, #btn-selesai-tugas, #btn-hapus-data");
      if (!b || b.disabled) return;
      b.setAttribute("aria-busy", "true");
      setTimeout(() => b.removeAttribute("aria-busy"), 4000);
    }, true);
  });

  // ---------- 10. Halaman masuk / daftar: tampilkan/sembunyikan password ----------
  aman(() => {
    document.querySelectorAll(".halaman input[type='password']").forEach((i) => {
      const w = document.createElement("span"); w.className = "sandi";
      i.replaceWith(w); w.append(i);
      const b = document.createElement("button");
      b.type = "button"; b.className = "sandi-tbl"; b.setAttribute("aria-label", "Tampilkan password"); b.setAttribute("aria-pressed", "false");
      const MATA = SVG('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 20);
      const MATA_X = SVG('<path d="M3 3l18 18"/><path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.9"/><path d="M6.6 6.7C3.8 8.5 2 12 2 12s3.5 6 10 6c1.6 0 3-.4 4.2-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>', 20);
      b.innerHTML = MATA;
      b.onclick = () => {
        const buka = i.type === "password";
        i.type = buka ? "text" : "password";
        b.innerHTML = buka ? MATA_X : MATA;
        b.setAttribute("aria-label", buka ? "Sembunyikan password" : "Tampilkan password");
        b.setAttribute("aria-pressed", String(buka));
        i.focus();
      };
      w.append(b);
    });
    // Fokus otomatis ke kolom pertama di halaman masuk (bukan di HP, agar keyboard tidak menutup layar)
    const f = document.querySelector(".halaman form[data-aksi='login'] input");
    if (f && window.matchMedia("(min-width: 700px)").matches) f.focus({ preventScroll: true });
  });

  // ---------- 11. Formulir: saat kirim gagal validasi, gulir ke kolom pertama yang bermasalah ----------
  aman(() => {
    document.addEventListener("invalid", (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || document.querySelector(".ux-sudah-gulir")) return;
      el.classList.add("ux-sudah-gulir");
      setTimeout(() => el.classList.remove("ux-sudah-gulir"), 400);
      el.scrollIntoView({ behavior: kurangGerak ? "auto" : "smooth", block: "center" });
    }, true);
  });

  // ---------- 12. Halaman daftar: kekuatan password, cek tanggal lahir, teks tombol saat memproses ----------
  aman(() => {
    const form = $("form"); if (!form || !form.closest(".halaman")) return;
    // teks tombol berganti saat sedang diproses (akun-halaman.js memakai disabled)
    const tbl = form.querySelector("button[type=submit]"), teks = tbl && tbl.querySelector(".tbl-teks");
    if (tbl && teks) {
      const asli = teks.textContent;
      new MutationObserver(() => { teks.textContent = tbl.disabled ? "Memproses..." : asli; }).observe(tbl, { attributes: true, attributeFilter: ["disabled"] });
    }
    // kekuatan password (hanya di form daftar)
    const pw = form.dataset.aksi === "daftar" ? form.querySelector("input[name=password]") : null, kotak = $("kekuatan"), ket = $("kekuatan-ket");
    if (pw && kotak && ket) {
      const NAMA = ["", "Lemah", "Cukup", "Baik", "Kuat"];
      const nilai = (v) => {
        if (!v) return 0;
        let n = 0;
        if (v.length >= 8) n++;
        if (v.length >= 12) n++;
        if (/[a-z]/.test(v) && /[A-Z]/.test(v)) n++;
        if (/\d/.test(v) && /[^A-Za-z0-9]/.test(v)) n++;
        return Math.max(v.length >= 1 ? 1 : 0, Math.min(n, 4));
      };
      pw.addEventListener("input", () => {
        const v = pw.value, n = nilai(v);
        kotak.hidden = !v; kotak.dataset.n = String(n);
        ket.textContent = v.length < 8 ? `Kekuatan: ${NAMA[1]}. Minimal 8 karakter (kurang ${8 - v.length}).` : `Kekuatan: ${NAMA[n]}.` + (n < 3 ? " Campur huruf besar-kecil, angka, atau simbol agar lebih kuat." : "");
      });
    }
    // cek tanggal lahir saat diketik
    const d = $("tgl-d"), m = $("tgl-m"), y = $("tgl-y"), tk = $("tgl-ket");
    if (d && m && y && tk) {
      const awal = tk.textContent;
      const cek = () => {
        if (y.value.length < 4 || !d.value || !m.value) { tk.textContent = awal; tk.classList.remove("salah"); return; }
        const dd = +d.value, mm = +m.value, yy = +y.value, t = new Date(yy, mm - 1, dd);
        const sah = t.getFullYear() === yy && t.getMonth() === mm - 1 && t.getDate() === dd && t <= new Date();
        if (!sah) { tk.textContent = "Tanggal tidak valid. Periksa hari, bulan, dan tahun."; tk.classList.add("salah"); d.setCustomValidity("Tanggal tidak valid"); return; }
        d.setCustomValidity(""); tk.classList.remove("salah");
        let umur = new Date().getFullYear() - yy; const ulang = new Date(new Date().getFullYear(), mm - 1, dd); if (ulang > new Date()) umur--;
        tk.textContent = `Usia Anda ${umur} tahun.`;
      };
      [d, m, y].forEach((i) => i.addEventListener("input", cek));
    }
  });
})();
