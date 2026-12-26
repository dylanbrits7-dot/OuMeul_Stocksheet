/* Ou Meul Stock: monthly background for the staff roster page.

   One view, the old mill below the mountain, drawn for each month of a Cape year. The month comes from the date on
   the device, so it changes by itself on the 1st. It shows whenever the staff roster (#view-shared-roster) is on screen, and nowhere else.

     OM_ROSTER_THEME.show()    draw this month's background (show(0) to show(11) draws a given month)
     OM_ROSTER_THEME.hide()    back to the normal look

   To change a month, edit its entry in THEMES:
     sky, night     sky colours, top and bottom, for a light and a dark phone
     page, dark     colour of the page below the picture, for a light and a dark phone. Text sits on it: keep it pale / deep.
     far, hill, land   mountain, middle hill and front field
     mark           colour of the small pattern on the page
     draw           what is special about the month */
(function () {
  "use strict";
  const W = 1200, H = 240;

  /* ---------- drawing helpers (plain SVG text) ---------- */
  const circle = (x, y, r, fill, more) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${more || ""}/>`;
  const oval = (x, y, rx, ry, fill, more) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${more || ""}/>`;
  const path = (d, fill, more) => `<path d="${d}" fill="${fill}"${more || ""}/>`;
  const line = (d, stroke, w, more) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${more || ""}/>`;
  const at = (x, y, s, inner, turn) => `<g transform="translate(${x} ${y}) scale(${s})${turn ? ` rotate(${turn})` : ""}">${inner}</g>`;
  // Same "random" places every time, so the picture never jumps when the roster redraws.
  function scatter(n, seed, fn) {
    let s = seed, out = "";
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) out += fn(rnd, i);
    return out;
  }
  const petals = (n, r, len, wid, fill) => Array.from({ length: n }, (_, i) => oval(0, -r, wid, len, fill, ` transform="rotate(${i * 360 / n})"`)).join("");

  const sun = (fill, glow) => circle(738, 74, 46, glow, ' opacity=".35"') + circle(738, 74, 28, fill);
  const cloud = (x, y, s, fill) => at(x, y, s, path("M-46 14a16 16 0 0 1 4-31 24 24 0 0 1 45-8 18 18 0 0 1 31 13 13 13 0 0 1 4 26z", fill));
  const tree = (x, y, s, leaf, shade, trunk) => at(x, y, s, path("M-3 0l2-26h3l2 26z", trunk || "#6b4a35") + circle(0, -40, 20, leaf) + circle(-14, -31, 13, leaf) + circle(15, -31, 13, shade) + circle(7, -44, 12, shade, ' opacity=".6"'));
  // Table Mountain with Devil's Peak on the left and Lion's Head on the right
  const MOUNTAIN = "M150 190C230 170 270 120 322 84l18 14 34 26 36-46 22-10 240 2 20 14 34 44 40 14 34-46 14-4 22 34 60 34 120 30v40H150z";
  const mountain = (fill, shade) => path(MOUNTAIN, fill) + path("M410 78l22-10 240 2 20 14 14 20-40-14-34 16-46-16-44 18-52-18-42 14z", shade, ' opacity=".45"') + path("M322 84l18 14 14 11-10 40-40 41-46-2z", shade, ' opacity=".35"');
  const SNOW = "M410 78l22-10 240 2 20 14 16 21-22-9-14 16-22-18-20 20-26-22-24 22-28-20-26 20-24-20-26 20-20-18-22 14-12-12zM322 84l18 14 16 12-12 14-14-12-16 16-14-16-14 6zM800 92l14-4 22 34-14-2-10-12-14 8-10-6z";
  function mill(o) {
    o = o || {};
    const sail = a => `<g transform="rotate(${a})">` + path("M-2 0h4v-52h-4z", "#5b4033") + path("M2-14h13v-36H2z", o.sail || "#f7efdf") + line("M2-26h13M2-38h13M8.500-14v-36", "#a98c70", 1.2) + "</g>";
    return at(478, 176, 1, path("M-26 0l7-58h38l7 58z", "#fbf6ea") + path("M4-58h15l7 58H8z", "#ddd2bf") + path("M-23-56q23-32 46 0z", o.cap || "#8b6844") +
      path("M-6 0v-16a6 6 0 0 1 12 0V0z", "#5b4033") + path("M-5-34h10v-10H-5z", o.window || "#5f7f8c") +
      `<g transform="translate(0 -60)">${[22, 112, 202, 292].map(sail).join("")}${circle(0, 0, 4.500, "#3f2c23")}</g>`);
  }

  /* ---------- the twelve months ---------- */
  const vine = (x, y, s) => at(x, y, s, line("M0 0v-24", "#6b4a35", 4) + oval(-10, -26, 13, 9, "#5f8a3a") + oval(10, -28, 14, 10, "#78a348") +
    [[-9, -16], [-3, -16], [-6, -11], [9, -17], [15, -17], [12, -12], [12, -7]].map(([a, b]) => circle(a, b, 3.600, "#6b2f63")).join(""));
  const pumpkin = (x, y, s) => at(x, y, s, oval(-11, -11, 10, 12, "#d9701f") + oval(11, -11, 10, 12, "#c25d17") + oval(0, -11, 10, 13, "#ee8a2f") + line("M0-23q1-7 6-8", "#557036", 4));
  const leaf = (x, y, s, fill, turn) => at(x, y, s, path("M0-9C8-6 8 4 0 10-8 4-8-6 0-9z", fill) + line("M0-7V13", "#7b3f1c", 1.2), turn);
  const umbrella = (x, y, s, a, b) => at(x, y, s, line("M0-34V-2q0 5 5 5t5-5", "#4a4a52", 2.500) + path("M-28-32a28 25 0 0 1 56 0q-9-6-18.700 0-9.300-6-18.600 0-9.300-6-18.700 0z", a) + path("M-9.300-32q0-20 9.300-25 9.300 5 9.300 25-9.300-6-18.600 0z", b));
  const aloe = (x, y, s) => at(x, y, s, [-62, -36, -12, 14, 38, 64].map((a, i) => `<g transform="rotate(${a})">${path("M-5 0q1-18 5-32 4 14 5 32z", i % 2 ? "#5f8c78" : "#4a7564")}</g>`).join("") +
    line("M0-20V-44", "#7a4a35", 2.500) + path("M-6-42Q-5-62 0-72q5 10 6 30z", "#e2502b") + path("M0-42V-72q5 10 6 30z", "#b93a20") + line("M-8-22L-14-40", "#7a4a35", 2) + path("M-20-38q-1-14 1-22 7 7 10 20z", "#ee6d3a"));
  const daisy = (x, y, s, fill) => at(x, y, s, petals(9, 6.500, 5, 2.700, fill) + circle(0, 0, 3.800, "#6b3a16"));
  const protea = (x, y, s) => at(x, y, s, line("M0 0V-22", "#6b7d45", 4) + path("M0-4q-20-2-22-18 16 0 22 14zM0-4q20-2 22-18-16 0-22 14z", "#7c9a5a") +
    [-54, -34, 34, 54, -16, 16, 0].map((a, i) => `<g transform="translate(0 -20) rotate(${a})">${path("M-6 0Q-8-20 0-32 8-20 6 0z", i % 2 ? "#e88aa0" : "#d9627f")}</g>`).join("") + path("M-10-20Q-8-40 0-44q8 4 10 24-10 8-20 0z", "#fbe3df"));
  const wheat = (x, y, s, turn) => at(x, y, s, line("M0 0V-34", "#b98a2e", 2) + [-34, -28, -22].map(h => oval(-3.500, h, 2.600, 5, "#e6b84a", ` transform="rotate(-24 -3.500 ${h})"`) + oval(3.500, h, 2.600, 5, "#cf9c32", ` transform="rotate(24 3.500 ${h})"`)).join("") + oval(0, -40, 2.600, 6, "#e6b84a"), turn);
  const boat = (x, y, s) => at(x, y, s, path("M-14 0h28l-6 7H-8z", "#a9462f") + path("M-1-3v-30l-13 30z", "#ffffff") + path("M2-3v-24l11 24z", "#f3d27a"));
  const parasol = (x, y, s, a, b) => at(x, y, s, line("M0 0V-44", "#7a5a3c", 3) + path("M-30-38Q-24-64 0-66 24-64 30-38z", a) + path("M-11-38Q-9-60 0-66 9-60 11-38z", b));

  const THEMES = [
    { name: "Summer by the sea", sky: ["#58b4e0", "#d3eef6"], night: ["#0c2a40", "#2a5a72"], page: "#eef6f5", dark: "#0f1c21", far: ["#8ba9b8", "#6d8c9e"], hill: "#8bb46b", land: "#f0d9a4", mark: "#3f9cc0",
      draw: () => path("M0 176q300-10 600 0t600 0v64H0z", "#3a9fc4") + line("M560 190h60M690 186h50M330 192h40M820 192h50M150 190h50M1000 188h60", "#bfe6f0", 2.500) + boat(640, 180, .9) + boat(836, 178, .65) + boat(250, 180, .8) +
        path("M0 214q200-16 420-10t420-2 360 2v36H0z", "#f0d9a4") + parasol(566, 226, .8, "#e2574c", "#fff4e4") + parasol(742, 230, .95, "#f2b632", "#fff4e4") + parasol(160, 228, .9, "#2f8f86", "#fff4e4") + parasol(1010, 228, .9, "#e2574c", "#fff4e4") },
    { name: "Grape harvest", sky: ["#f2b56b", "#fdebc8"], night: ["#2c1d3a", "#6b3f4e"], page: "#f7f3ea", dark: "#1b161d", far: ["#b58d94", "#94707e"], hill: "#a3ab5c", land: "#87994a", mark: "#7a3d70",
      draw: () => scatter(15, 11, (r, i) => vine(40 + i * 80, 202, .72)) + scatter(12, 11, (r, i) => vine(70 + i * 98, 226, 1.05)) },
    { name: "Pumpkin patch", sky: ["#8cc0d6", "#f6ead0"], night: ["#17283a", "#5a5148"], page: "#f8f3e9", dark: "#1c1812", far: ["#a29fa6", "#83808c"], hill: "#b9ab58", land: "#94873f", mark: "#cf6a1f",
      draw: () => tree(620, 180, .8, "#c9a53c", "#a98429") + tree(850, 184, 1, "#b7a045", "#96802f") + tree(250, 184, 1, "#c9a53c", "#a98429") + tree(1060, 184, .9, "#b7a045", "#96802f") +
        scatter(17, 23, (r, i) => pumpkin(30 + i * 72 + r() * 26, 208 + r() * 20, .6 + r() * .5)) },
    { name: "Falling leaves", sky: ["#e9a878", "#fbe6cd"], night: ["#2d1a24", "#6e3f33"], page: "#f9f1ea", dark: "#1e1512", far: ["#a98a92", "#8a6c78"], hill: "#c08a45", land: "#a4622d", mark: "#c2541f",
      draw: () => [[90, 1.2], [230, 1], [350, .8], [610, .95], [700, 1.25], [820, 1], [960, 1.2], [1110, 1]].map(([x, s], i) => tree(x, 212, s, ["#e0782c", "#c9431f", "#e9a531"][i % 3], ["#bd5a1c", "#a33318", "#c98620"][i % 3])).join("") +
        scatter(34, 7, r => leaf(r() * W, 40 + r() * 180, .5 + r() * .4, ["#d9571f", "#e9a531", "#b83a1b"][Math.floor(r() * 3)], Math.round(r() * 360))) },
    { name: "First rains", sky: ["#7f97a8", "#d5dfe3"], night: ["#141d27", "#3b4d5a"], page: "#eff3f4", dark: "#131a1f", far: ["#8295a1", "#687c8a"], hill: "#7d9c78", land: "#5e8465", mark: "#4a7f9c", noSun: true,
      draw: () => cloud(420, 48, 1.3, "#f3f6f7") + cloud(610, 38, 1.7, "#b9c6ce") + cloud(790, 56, 1.4, "#e4eaed") + cloud(170, 50, 1.5, "#c4cfd6") + cloud(1010, 46, 1.6, "#d9e1e5") +
        scatter(80, 31, r => { const x = r() * W, y = 66 + r() * 140; return line(`M${x.toFixed(0)} ${y.toFixed(0)}l-3 11`, "#eef5f9", 1.8, ' opacity=".8"'); }) +
        oval(660, 224, 70, 6, "#a9c4d1") + oval(220, 222, 60, 6, "#a9c4d1") + oval(1000, 224, 70, 6, "#a9c4d1") + umbrella(610, 218, .95, "#d8493d", "#f0776a") + umbrella(716, 222, 1.1, "#e8b02f", "#f7d06f") + umbrella(130, 220, 1, "#2f8f86", "#5fb9ae") + umbrella(1070, 220, 1, "#d8493d", "#f0776a") },
    { name: "Aloes in flower", sky: ["#e58f6d", "#fbdcb8"], night: ["#241a35", "#7a4048"], page: "#f8f1ed", dark: "#1c1518", far: ["#8f7f9c", "#726484"], hill: "#8f8f5d", land: "#736f42", mark: "#cf4a26",
      draw: () => scatter(13, 5, (r, i) => aloe(30 + i * 96 + r() * 24, 214 + r() * 14, .62 + r() * .4)) },
    { name: "Snow on the mountains", sky: ["#8fb3cf", "#e9f1f6"], night: ["#101c30", "#42597a"], page: "#f0f4f8", dark: "#121924", far: ["#7f96ab", "#647c93"], hill: "#c9d8df", land: "#eaf1f4", mark: "#5b89b0", noSun: true, mill: { cap: "#f4f8fa", window: "#f2bf5a" },
      over: () => path(SNOW, "#ffffff"),
      draw: () => [[60, 1], [130, 1.3], [290, 1.1], [360, .8], [640, .9], [700, 1.3], [780, 1], [930, 1.2], [1020, .9], [1130, 1.3]].map(([x, s]) => at(x, 214, s, path("M-3 0h6v-10h-6z", "#5b4033") + path("M0-62L20-30H11L26-8H-26L-11-30H-20z", "#3f6b62") + path("M0-62l10 16-6-3-4 6-5-5-5 2zM-20-30l9 0 6 5 6-5 6 5 4-5 9 0-9-9H-11z", "#ffffff"))).join("") +
        scatter(70, 19, r => circle((r() * W).toFixed(0), (12 + r() * 200).toFixed(0), (1.4 + r() * 2).toFixed(1), "#ffffff")) },
    { name: "Daisy season", sky: ["#6fbbe0", "#e4f3f4"], night: ["#10273a", "#3f6474"], page: "#f7f5ea", dark: "#17190f", far: ["#93a9b6", "#758e9e"], hill: "#e39a3c", land: "#6f9a48", mark: "#e07d1a",
      draw: () => scatter(60, 41, r => circle((r() * W).toFixed(0), (178 + r() * 20).toFixed(0), 2.200, ["#fff6e2", "#f6b03c", "#ef7f22"][Math.floor(r() * 3)])) +
        scatter(75, 13, (r, i) => daisy(i * 16 + r() * 12, 200 + r() * 32, .7 + r() * .55, ["#f08a24", "#f8b13a", "#fffaf0"][Math.floor(r() * 3)])) },
    { name: "Proteas", sky: ["#8ccbe0", "#fbe9e6"], night: ["#1c2440", "#6a4a66"], page: "#f9f2f2", dark: "#1d161a", far: ["#9aa3ba", "#7c86a2"], hill: "#93b06a", land: "#6f9156", mark: "#c74f70",
      draw: () => scatter(13, 17, (r, i) => protea(36 + i * 95 + r() * 20, 230, .75 + r() * .4)) },
    { name: "Jacarandas", sky: ["#9cc7ea", "#f0e8f6"], night: ["#1b1c3d", "#5b4a7c"], page: "#f5f2f9", dark: "#18151f", far: ["#a2a4c2", "#8386aa"], hill: "#9dba78", land: "#7f9f60", mark: "#7d5cb8",
      draw: () => [[70, 1.4], [210, 1.1], [340, 1.2], [620, 1.05], [715, 1.5], [840, 1.15], [980, 1.4], [1130, 1.2]].map(([x, s]) => tree(x, 214, s, "#9b7bd0", "#7d5cb8")).join("") +
        scatter(70, 29, r => oval((r() * W).toFixed(0), (206 + r() * 26).toFixed(0), 3.400, 1.900, r() > .5 ? "#b9a0e2" : "#8c6bc6")) },
    { name: "Golden wheat", sky: ["#7dbde0", "#fdf0cf"], night: ["#17263a", "#6b5a3e"], page: "#f9f5e8", dark: "#1b180f", far: ["#a7a9b0", "#888c98"], hill: "#dcb552", land: "#d3a23a", mark: "#b98a1e",
      draw: () => scatter(64, 37, (r, i) => wheat(i * 19 + r() * 10, 212 + r() * 6, .75 + r() * .2, Math.round(r() * 14 - 4))) + scatter(52, 3, (r, i) => wheat(i * 24 + r() * 10, 240, 1 + r() * .25, Math.round(r() * 16 - 5))) },
    { name: "Festive lights", sky: ["#27416b", "#e9a07c"], night: ["#0d1730", "#6b3f55"], page: "#f7f2ee", dark: "#141820", far: ["#5d6590", "#474f7a"], hill: "#4f7560", land: "#38594b", mark: "#bb3a33", noSun: true, mill: { window: "#ffd36b" },
      draw: () => scatter(46, 43, r => circle((r() * W).toFixed(0), (6 + r() * 70).toFixed(0), (.8 + r() * 1.1).toFixed(1), "#fff4d8")) + circle(738, 62, 20, "#fff1cf") + circle(746, 56, 17, "#3a4f78") +
        [[90, 1.3], [260, 1.1], [620, 1.05], [712, 1.45], [830, 1.1], [1000, 1.4], [1130, 1.1]].map(([x, s], n) => at(x, 218, s, path("M-3 0h6v-10h-6z", "#5b4033") + path("M0-66L18-36H11L25-8H-25L-11-36H-18z", "#2c6e55") + path("M0-66L18-36H11L25-8H4z", "#215743") + circle(0, -67, 4, "#ffd36b") +
          [[-6, -42], [7, -38], [-12, -20], [1, -26], [13, -16], [-2, -12]].map(([a, b], i) => circle(a, b, 2.600, ["#ff6b5e", "#ffd36b", "#8fe0d0"][(i + n) % 3])).join(""))).join("") +
        [0, 200, 400, 600, 800, 1000].map((x, n) => line(`M${x} 14q100 44 200 0`, "#2b2f45", 1.600) + [.12, .31, .5, .69, .88].map((t, i) => circle(x + 200 * t, 14 + 88 * t * (1 - t) + 5, 5, ["#ffd36b", "#ff8a6b", "#ffe9b0", "#8fe0d0"][(i + n) % 4])).join("")).join("") }
  ];

  function scene(t) {
    return `<svg class="rt-land" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice">` +
      (t.noSun ? "" : sun("#fff3c4", "#fff8dd") + cloud(560, 44, .8, "#ffffff") + cloud(250, 60, 1, "#ffffff") + cloud(980, 50, 1.1, "#ffffff")) +
      mountain(t.far[0], t.far[1]) + (t.over ? t.over() : "") +
      path("M0 172q160-34 330-14t300-6 280 4 290-12v96H0z", t.hill) + mill(t.mill) +
      path("M0 202q180-22 400-14t420 4 380-10v58H0z", t.land) + t.draw() + "</svg>" +
      `<svg class="rt-edge" viewBox="0 0 1200 20" preserveAspectRatio="none"><path d="M0 12q150-14 300-4t300 0 300 0 300-2v14H0z" fill="var(--bg)"/></svg>`;
  }
  // Small, faint marks on the page around the panels: one sail cross and a few dots, in the month's colour.
  function pattern(t) {
    const c = t.mark;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><g opacity=".14"><g transform="translate(18 18) rotate(22)">${path("M-1.500-11h3v22h-3zM-11-1.500h22v3h-22z", c)}</g>${circle(54, 54, 4, c)}${circle(54, 18, 2, c)}${circle(18, 54, 2, c)}</g></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }

  let shown = -1;
  function show(month) {
    const box = document.getElementById("rTheme"); if (!box) return;
    const m = month == null ? new Date().getMonth() : month;
    if (m === shown) return;
    const t = THEMES[m], root = document.documentElement, set = (k, v) => root.style.setProperty(k, v);
    set("--rt-page", t.page); set("--rt-dark", t.dark);
    set("--rt-sky", `linear-gradient(${t.sky[0]},${t.sky[1]} 80%)`);
    set("--rt-night", `linear-gradient(${t.night[0]},${t.night[1]} 80%)`);
    set("--rt-pattern", pattern(t));
    box.innerHTML = scene(t); box.hidden = false;
    root.classList.add("rthemed");
    shown = m;
  }
  function hide() {
    if (shown < 0) return;
    const box = document.getElementById("rTheme");
    document.documentElement.classList.remove("rthemed");
    if (box) { box.hidden = true; box.innerHTML = ""; }
    shown = -1;
  }

  // Follow the staff roster page: people who also have the seating map switch between the two.
  const view = document.getElementById("view-shared-roster");
  const sync = () => { if (view.hidden) hide(); else show(); };
  new MutationObserver(sync).observe(view, { attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("visibilitychange", sync); // a phone left open past the 1st
  sync();

  window.OM_ROSTER_THEME = { show, hide, THEMES };
})();
