// Menu samping, dibuka dan ditutup dengan tombol tiga garis di bilah atas.
//  - HP dan tablet (lebar 1023px ke bawah): menu berupa laci di atas halaman. Ditutup dengan latar gelap, tombol Esc, atau saat memilih halaman.
//  - Laptop dan layar lebar (1024px ke atas): menu tampil di sisi kiri dan bisa disembunyikan/ditampilkan dengan tombol yang sama.
//    Pilihan pengguna diingat di browser (localStorage), dan isi halaman melebar saat menu disembunyikan.
(() => {
  const tombol = document.getElementById("btn-menu"), menu = document.getElementById("sidebar"), latar = document.getElementById("menu-latar");
  if (!tombol || !menu || !latar) return;
  const kecil = window.matchMedia("(max-width: 1023px)"); // harus sama dengan titik ubah di responsif.css
  const KUNCI = "menuTersembunyi";
  const terbuka = () => menu.classList.contains("buka");                         // laci HP/tablet
  const tersembunyi = () => document.body.classList.contains("menu-tersembunyi"); // menu laptop
  const baca = () => { try { return localStorage.getItem(KUNCI) === "1"; } catch { return false; } };
  const simpan = (v) => { try { localStorage.setItem(KUNCI, v ? "1" : "0"); } catch {} };

  // Keadaan tombol untuk pembaca layar: aria-expanded = menu sedang terlihat
  function aria(tampil) {
    tombol.setAttribute("aria-expanded", String(tampil));
    tombol.setAttribute("aria-label", kecil.matches ? (tampil ? "Tutup menu" : "Buka menu") : (tampil ? "Sembunyikan menu" : "Tampilkan menu"));
  }

  // ---- HP dan tablet: laci ----
  function buka() {
    menu.classList.add("buka");
    latar.hidden = false;
    document.body.classList.add("menu-buka");
    aria(true);
    (menu.querySelector('a[aria-current="page"]') || menu.querySelector("a")).focus();
  }
  function tutup(kembaliKeTombol) {
    if (!terbuka()) return;
    menu.classList.remove("buka");
    latar.hidden = true;
    document.body.classList.remove("menu-buka");
    aria(false);
    if (kembaliKeTombol) tombol.focus();
  }

  // ---- Laptop: sembunyikan / tampilkan ----
  function aturLaptop(sembunyi) {
    document.body.classList.toggle("menu-tersembunyi", sembunyi);
    aria(!sembunyi);
    // peta (Leaflet) perlu tahu lebar tempatnya berubah: kirim sinyal resize setelah animasi
    window.dispatchEvent(new Event("resize"));
    setTimeout(() => window.dispatchEvent(new Event("resize")), 300);
  }

  tombol.addEventListener("click", () => {
    if (kecil.matches) { terbuka() ? tutup(true) : buka(); return; }
    const sembunyi = !tersembunyi();
    simpan(sembunyi);
    aturLaptop(sembunyi);
  });
  latar.addEventListener("click", () => tutup(true));
  // Memilih halaman menutup laci di HP. Item "Tentang" (belum aktif) tidak menutup.
  menu.addEventListener("click", (e) => { const a = e.target.closest("a"); if (a && !a.classList.contains("belum")) { tutup(false); window.scrollTo(0, 0); } });
  window.addEventListener("hashchange", () => tutup(false));
  // Layar diputar atau dilebarkan: sesuaikan keadaan tombol dengan mode yang baru
  kecil.addEventListener("change", () => {
    if (kecil.matches) { tutup(false); aria(false); }
    else aturLaptop(baca());
  });

  document.addEventListener("keydown", (e) => {
    if (!terbuka()) return;
    if (e.key === "Escape") { e.preventDefault(); tutup(true); return; }
    if (e.key !== "Tab") return; // fokus tetap berputar di dalam laci selama laci terbuka
    const fokus = [...menu.querySelectorAll("a[href]")].filter((a) => a.offsetParent !== null);
    if (!fokus.length) return;
    const awal = fokus[0], akhir = fokus[fokus.length - 1];
    if (e.shiftKey && document.activeElement === awal) { e.preventDefault(); akhir.focus(); }
    else if (!e.shiftKey && document.activeElement === akhir) { e.preventDefault(); awal.focus(); }
  });

  // Keadaan awal: laptop mengikuti pilihan terakhir pengguna; HP selalu tertutup
  if (kecil.matches) aria(false);
  else { document.body.classList.toggle("menu-tersembunyi", baca()); aria(!baca()); }
})();
