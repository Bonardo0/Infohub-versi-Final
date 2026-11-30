// Panel "Cari langsung" - membuka pencarian Google (web, berita, Facebook, TikTok,
// Instagram, X, YouTube) yang sudah diisi otomatis. Gratis, tanpa API key.
(() => {
  // Topik dan lokasi dikunci: megathrust di Lebak Selatan
  const KATA = '(megathrust OR subduksi OR "seismic gap") "Lebak Selatan"';

  const WAKTU = { "1 jam terakhir": "h", "24 jam terakhir": "d", "7 hari terakhir": "w", "30 hari terakhir": "m" };
  const SUMBER = [
    ["Google", "", ""],
    ["Google Berita", "", "nws"],
    ["Facebook", "site:facebook.com", ""],
    ["TikTok", "site:tiktok.com", ""],
    ["Instagram", "site:instagram.com", ""],
    ["X", "(site:x.com OR site:twitter.com)", ""],
    ["YouTube", "site:youtube.com", ""],
  ];

  const css = document.createElement("style");
  css.textContent = `
    .cari{margin:0 0 1rem;border:1px solid var(--line);border-radius:8px;background:var(--card)}
    .cari summary{cursor:pointer;padding:.7rem .9rem;font-weight:700}
    .cari-body{padding:0 .9rem .9rem;display:grid;gap:.7rem}
    .cari-row,.cari-links{display:flex;flex-wrap:wrap;gap:.5rem}
    .cari select{flex:1 1 9rem;font:inherit;padding:.5rem .6rem;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--ink)}
    .cari-links a{border:1px solid var(--sea);color:var(--sea);border-radius:6px;padding:.4rem .8rem;text-decoration:none;font-weight:700}
    .cari-links a:hover{background:var(--sea);color:#fff}
    .cari small{color:var(--muted)}`;
  document.head.append(css);

  const pilih = (label, opsi) => {
    const s = document.createElement("select");
    s.setAttribute("aria-label", label);
    opsi.forEach((o, i) => s.append(new Option(o, o, i === 1 && label === "Rentang waktu", i === 1 && label === "Rentang waktu")));
    return s;
  };
  const waktu = pilih("Rentang waktu", Object.keys(WAKTU));

  const tautan = SUMBER.map(([nama, site, tbm]) => {
    const a = document.createElement("a");
    a.textContent = nama; a.target = "_blank"; a.rel = "noopener noreferrer";
    return { a, site, tbm };
  });

  function perbarui() {
    tautan.forEach(({ a, site, tbm }) => {
      const q = [KATA, site].filter(Boolean).join(" ");
      const p = new URLSearchParams({ q, hl: "id", gl: "id", tbs: `qdr:${WAKTU[waktu.value]}${tbm ? "" : ",sbd:1"}` });
      if (tbm) p.set("tbm", tbm);
      a.href = "https://www.google.com/search?" + p;
    });
  }
  [waktu].forEach((s) => s.addEventListener("change", perbarui));

  const panel = document.createElement("details");
  panel.className = "cari";
  const sum = document.createElement("summary");
  sum.textContent = "Cari langsung di Google, Facebook, TikTok, Instagram";
  const body = document.createElement("div");
  body.className = "cari-body";
  const baris = document.createElement("div"); baris.className = "cari-row"; baris.append(waktu);
  const links = document.createElement("div"); links.className = "cari-links"; links.append(...tautan.map((t) => t.a));
  const cat = document.createElement("small");
  cat.textContent = "Hasil terbuka di tab baru. Facebook dan Instagram hanya menampilkan postingan publik yang sudah diindeks Google, dan kadang meminta login.";
  body.append(baris, links, cat);
  panel.append(sum, body);

  perbarui();
  document.getElementById("chips").after(panel);
})();
