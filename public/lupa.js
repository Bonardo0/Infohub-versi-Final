// Skrip untuk lupa-password.html (minta tautan lewat email) dan reset-password.html (buat password baru).
(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("form"), galat = $("galat"), tombol = form.querySelector("button[type=submit]");

  const kirim = async (url, body) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Kesalahan server (${r.status})`);
    return d;
  };

  if (form.dataset.aksi === "lupa") {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      galat.textContent = ""; tombol.disabled = true;
      try {
        const d = await kirim("/api/lupa-password", { email: form.email.value });
        form.hidden = true;
        $("sukses-teks").textContent = d.pesan;
        if (d.catatan) { $("sukses-catatan").textContent = d.catatan; $("sukses-catatan").hidden = false; }
        $("sukses").hidden = false;
      } catch (err) { galat.textContent = err.message; tombol.disabled = false; }
    });
    return;
  }

  // Halaman reset: token ada di alamat (?token=...) dari tautan email
  const token = new URLSearchParams(location.search).get("token") || "";
  if (!/^[a-f0-9]{64}$/.test(token)) { form.hidden = true; $("tautan-rusak").hidden = false; return; }
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    galat.textContent = "";
    if (form.password.value !== form.ulang.value) { galat.textContent = "Kedua password tidak sama."; return; }
    tombol.disabled = true;
    try {
      const d = await kirim("/api/reset-password", { token, password: form.password.value });
      await Dialog.info({ judul: "Password berhasil diubah", isi: "Silakan login dengan password baru Anda. Semua perangkat yang sebelumnya login sudah dikeluarkan.", tombol: "Ke halaman login" });
      location.href = d.peran === "admin" ? "/masuk-admin" : "/masuk";
    } catch (err) {
      galat.textContent = err.message;
      tombol.disabled = false;
    }
  });
})();
