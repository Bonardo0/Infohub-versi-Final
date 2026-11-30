// Skrip bersama untuk masuk.html, masuk-admin.html, dan daftar.html
(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("form"), galat = $("galat");
  const HALAMAN = ["timeline", "peta", "relawan", "laporan", "notifikasi"]; // tujuan yang boleh (daftar putih)

  // ?lanjut=laporan -> setelah masuk kembali ke halaman itu
  const lanjut = new URLSearchParams(location.search).get("lanjut");
  const aman = HALAMAN.includes(lanjut) ? lanjut : null;
  const tujuan = () => (aman ? "/#" + aman : "/");
  // teruskan ?lanjut ke tautan antar-halaman akun
  if (aman) document.querySelectorAll("a[href='/daftar'], a[href='/masuk'], a[href='/masuk-admin']").forEach((a) => { a.href += "?lanjut=" + aman; });

  const api = async (url, body) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Kesalahan server (${r.status})`);
    return d;
  };

  // Sudah masuk? Langsung ke tujuan.
  fetch("/api/me").then((r) => r.json()).then((d) => { if (d.user) location.replace(tujuan()); }).catch(() => {});

  // Tanggal lahir DD / MM / YYYY: pindah kolom otomatis
  const d = $("tgl-d"), m = $("tgl-m"), y = $("tgl-y");
  if (d) {
    [[d, m, 2], [m, y, 2]].forEach(([dari, ke, n]) => dari.addEventListener("input", () => {
      dari.value = dari.value.replace(/\D/g, "");
      if (dari.value.length >= n) ke.focus();
    }));
    y.addEventListener("input", () => { y.value = y.value.replace(/\D/g, ""); });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    galat.textContent = "";
    const body = Object.fromEntries(new FormData(form));
    const tombol = form.querySelector("button[type=submit]");
    let url = "/api/login";
    if (form.dataset.aksi === "login") body.peran = form.dataset.peran;
    else {
      url = "/api/akun";
      body.tanggalLahir = `${y.value.padStart(4, "0")}-${m.value.padStart(2, "0")}-${d.value.padStart(2, "0")}`;
    }
    tombol.disabled = true;
    try {
      await api(url, body);
      if (form.dataset.aksi === "daftar") {
        await Dialog.info({ judul: "Akun berhasil dibuat", isi: "Selamat datang! Akun Anda sudah aktif dan Anda sudah masuk. Lanjutkan ke beranda website.", tombol: "Ke beranda" });
      }
      location.href = tujuan();
    }
    catch (err) { galat.textContent = err.message; tombol.disabled = false; }
  });
})();
