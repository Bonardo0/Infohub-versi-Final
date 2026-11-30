// Popup biru untuk konfirmasi dan pemberitahuan. Dipakai di semua halaman.
//   await Dialog.konfirmasi({ judul, isi, ya: "Ya, keluar", batal: "Batal" })  -> true / false
//   await Dialog.info({ judul, isi, tombol: "OK", tautan: { teks, href } })   -> selesai saat ditutup (tautan = tombol kedua yang membuka alamat di tab baru)
//   await Dialog.konfirmasiAlasan({ judul, isi, ya, batal, labelAlasan })      -> teks alasan (sudah dirapikan) bila dikonfirmasi, atau null bila dibatalkan.
//                                                                                Tombol konfirmasi baru aktif setelah alasan diisi.
(() => {
  const SVG = (isi) => `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${isi}</svg>`;
  const IKON = {
    tanya: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5h.01"/>'),
    sukses: SVG('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>'),
  };
  let dlg = null, antre = Promise.resolve();

  function siapkan() {
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.className = "dlg-siaga";
    dlg.setAttribute("aria-labelledby", "dlg-judul");
    dlg.setAttribute("aria-describedby", "dlg-isi");
    dlg.innerHTML = '<button type="button" class="dlg-x" aria-label="Tutup">\u00D7</button><div class="dlg-ikon"></div>' +
      '<h2 id="dlg-judul"></h2><p id="dlg-isi"></p><div class="dlg-alasan" hidden><label for="dlg-alasan-isi"></label><textarea id="dlg-alasan-isi" rows="3" maxlength="300"></textarea></div>' +
      '<div class="dlg-aksi"><button type="button" class="dlg-batal"></button><button type="button" class="dlg-ya"></button><a class="dlg-tautan" target="_blank" rel="noopener noreferrer" hidden></a></div>';
    document.body.append(dlg);
    return dlg;
  }

  function tampil({ judul, isi, ya, batal, ikon, tautan, labelAlasan }) {
    return new Promise((selesai) => {
      const d = siapkan();
      const q = (s) => d.querySelector(s);
      let hasil = false;
      q("#dlg-judul").textContent = judul;
      q("#dlg-isi").textContent = isi;
      q(".dlg-ikon").innerHTML = IKON[ikon];
      q(".dlg-ya").textContent = ya;
      q(".dlg-batal").textContent = batal || "";
      q(".dlg-batal").hidden = !batal;
      // tombol kedua berupa tautan (mis. Join Whatsapp Community), hanya bila diminta
      const tl = q(".dlg-tautan");
      tl.hidden = !tautan;
      if (tautan) { tl.textContent = tautan.teks; tl.href = tautan.href; tl.onclick = () => tutup(true); } else { tl.removeAttribute("href"); tl.onclick = null; }
      // kolom alasan wajib, hanya bila diminta
      const kotak = q(".dlg-alasan"), isian = q("#dlg-alasan-isi"), tYa = q(".dlg-ya");
      kotak.hidden = !labelAlasan;
      isian.value = "";
      const cukup = () => !labelAlasan || isian.value.trim().length >= 3;
      if (labelAlasan) {
        q(".dlg-alasan label").textContent = labelAlasan;
        const aturYa = () => { tYa.disabled = !cukup(); };
        isian.oninput = aturYa; aturYa();
      } else { isian.oninput = null; tYa.disabled = false; }
      const tutup = (nilai) => { hasil = nilai; d.close(); };
      q(".dlg-ya").onclick = () => { if (!cukup()) { isian.focus(); return; } tutup(labelAlasan ? isian.value.replace(/\s+/g, " ").trim() : true); };
      q(".dlg-batal").onclick = () => tutup(false);
      q(".dlg-x").onclick = () => tutup(false);
      d.onclick = (e) => { // klik di luar kotak = batal (klik pada tombol di dalam tidak dihitung)
        if (e.target !== d || !d.open) return;
        const r = d.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) tutup(false);
      };
      d.onclose = () => { d.onclose = null; selesai(hasil); }; // tombol Esc juga berakhir di sini (hasil = false)
      d.showModal();
      (labelAlasan ? isian : q(".dlg-ya")).focus();
    });
  }

  // Beberapa popup berurutan tidak saling menimpa
  const jalan = (opsi) => { const p = antre.then(() => tampil(opsi)); antre = p.catch(() => {}); return p; };

  window.Dialog = {
    konfirmasi: ({ judul, isi, ya = "Ya", batal = "Batal" }) => jalan({ judul, isi, ya, batal, ikon: "tanya" }),
    info: ({ judul, isi, tombol = "OK", tautan }) => jalan({ judul, isi, ya: tombol, ikon: "sukses", tautan }).then(() => undefined),
    konfirmasiAlasan: ({ judul, isi, ya = "Ya", batal = "Batal", labelAlasan = "Alasan" }) =>
      jalan({ judul, isi, ya, batal, ikon: "tanya", labelAlasan }).then((h) => (typeof h === "string" ? h : null)),
  };
})();
