// Drawn covers: a neutral cover made from a book's title and author, in a style - family:emblem[:color]. The
// family by the kind of book (classic, love, thought, practical), the emblem by its subject, the color by number
// (else chosen by the title). Still neutral: patterns, ornaments and plain figures in lines - no person, no body,
// no scene. "plain" is the first neutral cover: a calm color, a thin double frame, the title and the author.
//
// One source for both who draw them: the book card (bookcard.js) shows them and saves the one chosen into the
// book, and covers.py has Chrome draw them without a window. A cover is a block of the page (an SVG behind, the
// words over it), every size in units of a hundredth of its width (--u), so a small one looks as the big one.
// The fonts are claude_translate's (Frank Ruhl Libre, David Libre, Heebo, Assistant), so that Hebrew, Latin and
// their mix are set right.
'use strict';
window.epvCoverArt = (() => {
  const RATIO = 1714 / 1200;   // height by width, as covers.py draws a new cover

  // ---------- numbers by the title: the same title, the same cover ----------
  function hash(text) {   // FNV-1a
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
  }
  function rng(seed) {   // mulberry32: uniform(a, b) and randrange(n), as Python's random
    let s = hash(seed);
    const next = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return { uniform: (a, b) => a + (b - a) * next(), randrange: (n) => Math.floor(next() * n) };
  }
  const f = (x, d = 2) => x.toFixed(d);

  function mix(a, b, t) {   // color a moved toward color b by t (0..1)
    const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
    return '#' + pa.map((x, i) => Math.round(x + (pb[i] - x) * t).toString(16).padStart(2, '0')).join('');
  }
  function gear(cx, cy, r1, r2, n) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = 2 * Math.PI * i / n, w = 2 * Math.PI / n;
      for (const [r, a] of [[r1, t], [r2, t + .12 * w], [r2, t + .42 * w], [r1, t + .54 * w]]) pts.push(f(cx + r * Math.cos(a)) + ',' + f(cy + r * Math.sin(a)));
    }
    return pts.join(' ');
  }

  // ---------- emblems: each drawn in a box of 100 by 100. c: line (the drawing), back (what is behind it);
  // rnd: by the title; id: of this cover, for what the drawing names (a mask) ----------
  const EMBLEMS = {
    ribbons(c, rnd) {
      let out = '';
      for (let i = 0; i < 9; i++) {
        const a = rnd.uniform(-2.5, 2.5);
        const [sw, op] = i === 4 ? [1.2, .95] : [.35 + (i % 3 === 0 ? .5 : 0), .3 + .07 * (8 - Math.abs(4 - i) * 2)];
        out += `<path d="M-6 ${f(44 + i * 1.6 + a)} C28 ${f(14 + i * 4.5)} 60 ${f(84 - i * 3.5 + a)} 106 ${f(30 + i * 4.2)}" `
          + `fill="none" stroke="${c.line}" stroke-width="${f(sw)}" opacity="${f(op)}" stroke-linecap="round"/>`;
      }
      return out;
    },
    rings(c) {
      const L = c.line;
      return `<circle cx="50" cy="50" r="45" fill="none" stroke="${L}" stroke-width=".3" opacity=".45"/>`
        + `<circle cx="50" cy="50" r="41" fill="none" stroke="${L}" stroke-width=".5" opacity=".6"/>`
        + `<circle cx="39" cy="50" r="22" fill="none" stroke="${L}" stroke-width="1.8"/>`
        + `<circle cx="61" cy="50" r="22" fill="none" stroke="${L}" stroke-width="1.8"/>`;
    },
    flame(c) {
      const L = c.line;
      return `<path d="M50 8 C60 26 76 38 72 62 C69 80 58 90 50 90 C42 90 31 80 28 62 C25 44 40 34 50 8 Z" fill="none" stroke="${L}" stroke-width="1.4"/>`
        + `<path d="M50 34 C56 46 63 54 61 68 C59 78 54 82 50 82 C46 82 41 78 39 68 C37 56 45 48 50 34 Z" fill="${L}" fill-opacity=".14" stroke="${L}" stroke-width="1"/>`
        + `<path d="M50 58 C53 64 56 68 55 74 C54 78 52 80 50 80 C48 80 46 78 45 74 C44 69 47 64 50 58 Z" fill="${L}"/>`
        + `<line x1="22" y1="95" x2="78" y2="95" stroke="${L}" stroke-width=".4" opacity=".6"/>`;
    },
    rosette(c) {
      const L = c.line, B = c.back;
      let out = `<circle cx="50" cy="50" r="45" fill="none" stroke="${L}" stroke-width=".5" opacity=".6"/>`;
      for (let i = 0; i < 16; i++) out += `<circle cx="${f(50 + 40.5 * Math.cos(i * Math.PI / 8))}" cy="${f(50 + 40.5 * Math.sin(i * Math.PI / 8))}" r=".95" fill="${L}"/>`;
      for (let i = 0; i < 8; i++) out += `<ellipse cx="50" cy="31" rx="7" ry="17" transform="rotate(${i * 45} 50 50)" fill="${B}" stroke="${L}" stroke-width="1.1"/>`;
      return out + `<circle cx="50" cy="50" r="7.5" fill="${L}"/>`;
    },
    lotus(c) {
      const L = c.line, B = c.back;
      const petal = 'M50 80 C38 62 40 38 50 20 C60 38 62 62 50 80 Z';
      let out = '';
      for (const [a, s, o] of [[-66, .7, .6], [66, .7, .6], [-34, .86, .85], [34, .86, .85], [0, 1, 1]]) {
        out += `<path d="${petal}" transform="rotate(${a} 50 80) translate(50 80) scale(${s}) translate(-50 -80)" fill="${B}" stroke="${L}" `
          + `stroke-width="${f(1.1 / s)}" opacity="${o}"/>`;
      }
      out += `<path d="M50 74 C46 64 46 50 50 40 C54 50 54 64 50 74 Z" fill="${L}" opacity=".35"/>`;
      for (const [y, w, sw, o] of [[86, 30, .7, .8], [90, 22, .5, .6], [94, 14, .35, .45]]) {
        out += `<line x1="${50 - w}" y1="${y}" x2="${50 + w}" y2="${y}" stroke="${L}" stroke-width="${sw}" opacity="${o}"/>`;
      }
      return out;
    },
    drop(c) {
      const L = c.line, B = c.back, r = 6.5, q = Math.sqrt(3);
      let out = '';
      for (let row = -1; row < 18; row++) {
        for (let col = -1; col < 10; col++) {
          const x = col * r * q + (((row % 2) + 2) % 2) * r * q / 2, y = row * r * 1.5;
          const d = Math.hypot(x - 50, y - 50);
          if (d >= 50) continue;
          const pts = [0, 1, 2, 3, 4, 5].map((k) => f(x + r * Math.cos(Math.PI / 6 + k * Math.PI / 3)) + ',' + f(y + r * Math.sin(Math.PI / 6 + k * Math.PI / 3))).join(' ');
          out += `<polygon points="${pts}" fill="none" stroke="${L}" stroke-width=".45" opacity="${f(.5 * (1 - d / 50))}"/>`;
        }
      }
      return out + `<path d="M50 14 C58 30 71 44 71 61 C71 74 61 84 50 84 C39 84 29 74 29 61 C29 44 42 30 50 14 Z" fill="${B}" stroke="${L}" stroke-width="1.5"/>`
        + `<path d="M50 30 C55 42 63 51 63 62 C63 70 57 76 50 76 C43 76 37 70 37 62 C37 51 45 42 50 30 Z" fill="${L}" opacity=".22"/>`
        + `<path d="M39 63 C39 70 43 74 48 75" fill="none" stroke="${L}" stroke-width="1" stroke-linecap="round"/>`;
    },
    gear(c) {
      const L = c.line, B = c.back;
      return `<polygon points="${gear(42, 58, 25, 31, 14)}" fill="${B}" stroke="${L}" stroke-width="1.3" stroke-linejoin="round"/>`
        + `<circle cx="42" cy="58" r="17" fill="none" stroke="${L}" stroke-width=".5" opacity=".6"/>`
        + `<circle cx="42" cy="58" r="7" fill="none" stroke="${L}" stroke-width="1.3"/>`
        + `<polygon points="${gear(79, 25, 11, 15, 9)}" fill="${B}" stroke="${L}" stroke-width="1.1" stroke-linejoin="round"/>`
        + `<circle cx="79" cy="25" r="3.5" fill="${L}"/>`;
    },
    sun(c) {
      const L = c.line;
      let out = `<circle cx="50" cy="50" r="46" fill="none" stroke="${L}" stroke-width=".4" opacity=".5"/>`
        + `<circle cx="50" cy="50" r="15" fill="${L}"/><circle cx="50" cy="50" r="19" fill="none" stroke="${L}" stroke-width=".6"/>`;
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, r2 = i % 2 ? 30 : 40;
        out += `<line x1="${f(50 + 23 * Math.cos(a))}" y1="${f(50 + 23 * Math.sin(a))}" x2="${f(50 + r2 * Math.cos(a))}" `
          + `y2="${f(50 + r2 * Math.sin(a))}" stroke="${L}" stroke-width="${i % 2 ? .8 : 1.3}" stroke-linecap="round"/>`;
      }
      return out;
    },
    moon(c, rnd, id) {
      const L = c.line;
      const stars = [[80, 70, 1.6], [88, 50, 1], [70, 88, 1.1], [90, 84, .8], [18, 20, 1.3], [32, 10, .8], [10, 42, .9], [60, 12, .7]];
      return `<mask id="crescent${id}"><rect width="100" height="100" fill="#fff"/><circle cx="62" cy="40" r="25" fill="#000"/></mask>`
        + `<circle cx="47" cy="53" r="29" fill="${L}" mask="url(#crescent${id})"/>`
        + `<circle cx="47" cy="53" r="35" fill="none" stroke="${L}" stroke-width=".35" opacity=".45"/>`
        + stars.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${L}"/>`).join('');
    },
    quote(c) {
      const L = c.line;
      return `<line x1="14" y1="86" x2="86" y2="86" stroke="${L}" stroke-width=".5" opacity=".6"/>`
        + `<text x="50" y="128" text-anchor="middle" font-family="Frank Ruhl Libre" font-weight="700" font-size="150" fill="${L}">&#x201D;</text>`;
    },
    eye(c) {
      const L = c.line, B = c.back;
      let out = `<path d="M8 54 Q50 16 92 54 Q50 92 8 54 Z" fill="${B}" stroke="${L}" stroke-width="1.6" stroke-linejoin="round"/>`
        + `<circle cx="50" cy="54" r="16" fill="none" stroke="${L}" stroke-width="1.4"/>`
        + `<circle cx="50" cy="54" r="7" fill="${L}"/><circle cx="53" cy="51" r="2.2" fill="${B}"/>`;
      for (let k = -3; k < 4; k++) {
        const a = -Math.PI / 2 + k * Math.PI / 9;
        out += `<line x1="${f(50 + 38 * Math.cos(a))}" y1="${f(56 + 38 * Math.sin(a))}" x2="${f(50 + 47 * Math.cos(a))}" `
          + `y2="${f(56 + 47 * Math.sin(a))}" stroke="${L}" stroke-width="1.1" stroke-linecap="round"/>`;
      }
      return out;
    },
    scales(c) {
      const L = c.line, B = c.back;
      const side = (x) => `<line x1="${x}" y1="28" x2="${x - 11}" y2="60" stroke="${L}" stroke-width=".6"/>`
        + `<line x1="${x}" y1="28" x2="${x + 11}" y2="60" stroke="${L}" stroke-width=".6"/>`
        + `<path d="M${x - 13} 60 Q${x} 73 ${x + 13} 60 Z" fill="${B}" stroke="${L}" stroke-width="1.3" stroke-linejoin="round"/>`;
      return `<line x1="50" y1="18" x2="50" y2="86" stroke="${L}" stroke-width="1.6"/>`
        + `<path d="M34 90 Q50 82 66 90 Z" fill="${L}"/>`
        + `<line x1="16" y1="28" x2="84" y2="28" stroke="${L}" stroke-width="1.6" stroke-linecap="round"/>`
        + `<circle cx="50" cy="16" r="3" fill="${L}"/>` + side(18) + side(82);
    },
    ripples(c) {
      const L = c.line;
      const rings = [[5, 1.7, 1], [11, 1.4, .85], [18, 1.15, .72], [26, .95, .58], [35, .75, .45], [45, .55, .32]];
      return `<circle cx="50" cy="50" r="2.2" fill="${L}"/>`
        + rings.map(([r, w, o]) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${L}" stroke-width="${w}" opacity="${o}"/>`).join('');
    },
    chart(c) {
      const L = c.line, B = c.back;
      let out = '';
      for (let x = 10; x < 91; x += 16) out += `<line x1="${x}" y1="10" x2="${x}" y2="90" stroke="${L}" stroke-width=".3" opacity=".35"/>`;
      for (let y = 14; y < 91; y += 12) out += `<line x1="6" y1="${y}" x2="94" y2="${y}" stroke="${L}" stroke-width=".3" opacity=".35"/>`;
      const pts = [[10, 82], [26, 64], [40, 72], [56, 46], [70, 54], [86, 22]];
      out += `<polyline points="${pts.map(([x, y]) => x + ',' + y).join(' ')}" fill="none" stroke="${L}" stroke-width="2.2" stroke-linejoin="round"/>`;
      out += pts.slice(0, -1).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${B}" stroke="${L}" stroke-width="1.3"/>`).join('');
      const [[x1, y1], [x2, y2]] = pts.slice(-2);
      const a = Math.atan2(y2 - y1, x2 - x1);
      const tip = [x2 + 5 * Math.cos(a), y2 + 5 * Math.sin(a)];
      const wing = (s) => [x2 - 3 * Math.cos(a) + s * 5 * Math.sin(a), y2 - 3 * Math.sin(a) - s * 5 * Math.cos(a)];
      return out + `<polygon points="${[tip, wing(1), wing(-1)].map(([x, y]) => f(x) + ',' + f(y)).join(' ')}" fill="${L}"/>`;
    },
    steps(c) {
      const L = c.line;
      let out = `<line x1="6" y1="88" x2="94" y2="88" stroke="${L}" stroke-width="1"/>`;
      [14, 26, 38, 52, 68].forEach((hgt, i) => {
        out += `<rect x="${11 + i * 16.5}" y="${88 - hgt}" width="12" height="${hgt}" fill="${L}" fill-opacity="${f(.12 + .14 * i)}" stroke="${L}" stroke-width="1"/>`;
      });
      return out + `<circle cx="${11 + 4 * 16.5 + 6}" cy="10" r="3.2" fill="${L}"/>`;
    },
    network(c) {
      const L = c.line, B = c.back;
      const layers = [[14, [24, 50, 76]], [50, [14, 38, 62, 86]], [86, [36, 64]]];
      let out = '';
      for (let i = 0; i + 1 < layers.length; i++) {
        const [xa, ya] = layers[i], [xb, yb] = layers[i + 1];
        for (const p of ya) for (const q of yb) out += `<line x1="${xa}" y1="${p}" x2="${xb}" y2="${q}" stroke="${L}" stroke-width=".55" opacity=".6"/>`;
      }
      for (const [x, ys] of layers) for (const y of ys) out += `<circle cx="${x}" cy="${y}" r="4.6" fill="${B}" stroke="${L}" stroke-width="1.4"/>`;
      return out;
    },
    strokes(c, rnd) {
      const L = c.line;
      let out = '';
      for (const y of [22, 39, 56, 73, 90]) {
        out += `<line x1="8" y1="${y}" x2="92" y2="${y}" stroke="${L}" stroke-width=".3" opacity=".4"/>`;
        let x = 88;
        const d = [];
        while (x > 16) {
          const k = rnd.randrange(5), w = rnd.uniform(5, 9);
          if (k === 0) d.push(`M${f(x, 1)} ${y} q${f(-w / 2, 1)} -10 ${f(-w, 1)} 0`);
          else if (k === 1) d.push(`M${f(x, 1)} ${y - 9} l${f(-w * .6, 1)} 9`);
          else if (k === 2) d.push(`M${f(x, 1)} ${y - 2} c-3 -10 -8 -7 ${f(-w, 1)} -1`);
          else if (k === 3) d.push(`M${f(x, 1)} ${y - 3} a3 3 0 1 0 -.1 0`);
          else d.push(`M${f(x, 1)} ${y - 1} l${f(-w, 1)} 0`);
          x -= w + rnd.uniform(2, 4.5);
        }
        out += `<path d="${d.join(' ')}" fill="none" stroke="${L}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      return out;
    },
    pen(c) {   // a pen's nib at the end of one running line of writing, written from right to left
      const L = c.line, B = c.back;
      const nib = 'M0 0 L-9 -21 C-11.5 -27 -10.5 -34 -8 -40 L8 -40 C10.5 -34 11.5 -27 9 -21 Z';
      return `<line x1="6" y1="78" x2="94" y2="78" stroke="${L}" stroke-width=".35" opacity=".45"/>`
        + `<line x1="6" y1="90" x2="94" y2="90" stroke="${L}" stroke-width=".35" opacity=".3"/>`
        + `<g transform="translate(-10 0)"><path d="M94 74 C88 74 86 61 80 61 C74 61 76 75 70 75 C64 75 64 58 58 58 C52 58 54 73 48 73 C43 73 40 69 36 67" `
        + `fill="none" stroke="${L}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<g transform="translate(36 67) rotate(36)">`
        + `<rect x="-10" y="-64" width="20" height="24" rx="2" fill="${B}" stroke="${L}" stroke-width="1.3"/>`
        + `<line x1="-10" y1="-46" x2="10" y2="-46" stroke="${L}" stroke-width=".6" opacity=".7"/>`
        + `<path d="${nib}" fill="${B}" stroke="${L}" stroke-width="1.4" stroke-linejoin="round"/>`
        + `<path d="M-6 -36 C-4 -30 -3 -26 -3.5 -21" fill="none" stroke="${L}" stroke-width=".5" opacity=".6"/>`
        + `<line x1="0" y1="-1.5" x2="0" y2="-21" stroke="${L}" stroke-width="1"/>`
        + `<circle cx="0" cy="-24.5" r="2.4" fill="${L}"/></g></g>`;
    },
    letters(c) {
      const L = c.line;
      const he = epvLang.id === 'he';   // the letters of the reader's language, in its direction
      return [...(he ? 'אבגדהוזחטיכל' : 'ABCDEFGHIJKL')].map((ch, i) => {
        const x = 8 + (he ? 3 - i % 4 : i % 4) * 22, y = 17 + Math.floor(i / 4) * 22;
        return `<rect x="${x}" y="${y}" width="18" height="18" rx="1.5" fill="${L}" fill-opacity="${[0, 5, 10].includes(i) ? .22 : 0}" stroke="${L}" stroke-width=".7"/>`
          + `<text x="${x + 9}" y="${f(y + 13.6, 1)}" text-anchor="middle" font-family="Frank Ruhl Libre" font-weight="700" font-size="12.5" fill="${L}">${ch}</text>`;
      }).join('');
    },
    shapes(c) {
      const L = c.line;
      const s = `stroke="${L}" stroke-width="1.2" stroke-linecap="round" fill="none"`;
      const h = `stroke="${L}" stroke-width=".7" stroke-dasharray="2 2" fill="none" opacity=".7"`;
      return `<rect x="10" y="46" width="30" height="30" ${s}/>`
        + `<polyline points="10,46 23,33 53,33 53,63 40,76" ${s}/><line x1="40" y1="46" x2="53" y2="33" ${s}/>`
        + `<polyline points="23,33 23,63 53,63" ${h}/><line x1="10" y1="76" x2="23" y2="63" ${h}/>`
        + `<path d="M58 40 L69 8 L80 40" ${s}/><ellipse cx="69" cy="40" rx="11" ry="3.4" ${s}/>`
        + `<circle cx="73" cy="68" r="17" ${s}/><ellipse cx="73" cy="68" rx="17" ry="5" ${h}/>`
        + `<line x1="4" y1="92" x2="96" y2="92" stroke="${L}" stroke-width=".4" opacity=".5"/>`;
    },
  };

  // A row of an ornament (a classic cover's), w wide and about h high, from y down (or, with up, ending at y).
  const BANDS = ['meander', 'tiles', 'coins', 'arcade', 'chain'];
  function band(kind, x0, y, w, h, col, up = false) {
    let k = 0, s = 0;
    if (kind === 'meander') {
      k = Math.max(1, Math.round(w / (h * 10 / 8)));
      s = w / (10 * k);
      h = 8 * s;
    }
    if (up) y -= h;
    let out = `<line x1="${x0}" y1="${f(y - 1.5)}" x2="${x0 + w}" y2="${f(y - 1.5)}" stroke="${col}" stroke-width=".22"/>`
      + `<line x1="${x0}" y1="${f(y + h + 1.5)}" x2="${x0 + w}" y2="${f(y + h + 1.5)}" stroke="${col}" stroke-width=".22"/>`;
    if (kind === 'meander') {
      let d = 'M0 8 ';
      const parts = [];
      for (let X = 0; X < 10 * k; X += 10) parts.push(`V0 H${X + 8} V6 H${X + 4} V4 H${X + 6} V2 H${X + 2} V8 H${X + 10}`);
      d += parts.join(' ') + ' V0';
      out += `<path d="${d}" transform="translate(${x0} ${f(y)}) scale(${f(s, 4)})" fill="none" stroke="${col}" stroke-width=".9" stroke-linejoin="miter"/>`;
    } else if (kind === 'tiles') {
      k = Math.max(1, Math.round(w / h));
      const u = w / k;
      for (let j = 0; j < k; j++) {
        const cx = x0 + u * (j + .5), cy = y + h / 2, a = .64 * Math.min(u, h);
        const sq = `${f(cx - a / 2)},${f(cy - a / 2)} ${f(cx + a / 2)},${f(cy - a / 2)} ${f(cx + a / 2)},${f(cy + a / 2)} ${f(cx - a / 2)},${f(cy + a / 2)}`;
        const r = a / Math.SQRT2;
        const dm = `${f(cx)},${f(cy - r)} ${f(cx + r)},${f(cy)} ${f(cx)},${f(cy + r)} ${f(cx - r)},${f(cy)}`;
        for (const p of [sq, dm]) out += `<polygon points="${p}" fill="${col}" fill-opacity=".16" stroke="${col}" stroke-width=".28"/>`;
        out += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(.09 * h)}" fill="${col}"/>`;
      }
      for (let j = 0; j <= k; j++) {
        const cx = x0 + u * j, cy = y + h / 2, d = .1 * h;
        out += `<polygon points="${f(cx)},${f(cy - d)} ${f(cx + d)},${f(cy)} ${f(cx)},${f(cy + d)} ${f(cx - d)},${f(cy)}" fill="${col}"/>`;
      }
    } else if (kind === 'coins') {
      const r = h / 2;
      k = Math.max(1, Math.round((w - 2 * r) / r));
      const step = (w - 2 * r) / k;
      for (let j = 0; j <= k; j++) {
        const cx = x0 + r + j * step, cy = y + r;
        out += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="none" stroke="${col}" stroke-width=".32"/>`
          + `<rect x="${f(cx - .27 * r)}" y="${f(cy - .27 * r)}" width="${f(.54 * r)}" height="${f(.54 * r)}" fill="none" stroke="${col}" stroke-width=".3"/>`;
      }
    } else if (kind === 'arcade') {
      k = Math.max(1, Math.round(w / (h * .7)));
      const u = w / k, yb = y + h;
      for (let j = 0; j < k; j++) {
        const x = x0 + j * u;
        for (const [g, op, sw] of [[.12, 1, .36], [.24, .55, .24]]) {
          const rr = (u - 2 * g * u) / 2;
          const ys = y + .12 * h + (g > .2 ? u * .12 + rr : rr);
          out += `<path d="M${f(x + g * u)} ${f(yb)} V${f(ys)} A${f(rr)} ${f(rr)} 0 0 1 ${f(x + u - g * u)} ${f(ys)} V${f(yb)}" `
            + `fill="none" stroke="${col}" stroke-width="${sw}" opacity="${op}"/>`;
        }
      }
      out += `<line x1="${x0}" y1="${f(yb)}" x2="${x0 + w}" y2="${f(yb)}" stroke="${col}" stroke-width=".36"/>`;
    } else {   // chain: diamonds, and dots between them
      k = Math.max(1, Math.round(w / (h * 1.3)));
      const u = w / k, cy = y + h / 2, d = Math.min(.36 * h, .4 * u);
      for (let j = 0; j < k; j++) {
        const cx = x0 + u * (j + .5), e = d * .4;
        out += `<polygon points="${f(cx - d)},${f(cy)} ${f(cx)},${f(cy - d)} ${f(cx + d)},${f(cy)} ${f(cx)},${f(cy + d)}" fill="${col}" fill-opacity=".14" stroke="${col}" stroke-width=".3"/>`
          + `<polygon points="${f(cx - e)},${f(cy)} ${f(cx)},${f(cy - e)} ${f(cx + e)},${f(cy)} ${f(cx)},${f(cy + e)}" fill="${col}"/>`;
        if (j < k - 1) {
          out += `<line x1="${f(cx + d)}" y1="${f(cy)}" x2="${f(cx + u - d)}" y2="${f(cy)}" stroke="${col}" stroke-width=".25"/>`
            + `<circle cx="${f(cx + u / 2)}" cy="${f(cy)}" r="${f(.07 * h + .25)}" fill="${col}"/>`;
        }
      }
    }
    return out;
  }

  const place = (markup, x, y, size) => `<g transform="translate(${f(x)} ${f(y)}) scale(${f(size / 100, 4)})">${markup}</g>`;

  // ---------- the families: what is drawn behind, and how the words are set over it ----------
  // Each returns { svg, BG, INK, SIZE (the title's largest size, in units), FILL (the share of the box the title
  // and the subtitle may take), BOX, TITLE, SUB, RULE, AUTHOR (CSS), MARKS (on the rule: diamonds or a dot) }.
  // The fonts are set property by property, never as `font:` - fit sets the title's size alone, and a shorthand
  // that holds var() loses all its other parts (the family too) once one part of it is set.
  function plain(H, p) {
    return {
      svg: '', frame: p.line, BG: p.bg, INK: p.ink, SIZE: 13, FILL: .6, MARKS: 'diamonds',
      BOX: 'inset: calc(11 * var(--u)); align-items: center; justify-content: center; text-align: center;',
      TITLE: "font-weight: 700; font-size: calc(13 * var(--u)); line-height: 1.18; font-family: 'Frank Ruhl Libre', 'David Libre', serif;",
      SUB: "font-weight: 400; font-size: calc(6.4 * var(--u)); line-height: 1.25; font-family: 'Frank Ruhl Libre', 'David Libre', serif;",
      RULE: `width: calc(14 * var(--u)); height: calc(.5 * var(--u)); margin: calc(7 * var(--u)) 0 calc(6 * var(--u)); background: ${p.line}; position: relative;`,
      AUTHOR: "font-weight: 400; font-size: calc(6.2 * var(--u)); line-height: 1.3; font-family: 'Assistant', 'Heebo', sans-serif; letter-spacing: .02em; opacity: .92;",
    };
  }
  // Literature: a dark ground, a double frame, a row of ornament at the top and at the bottom.
  function classic(H, p, emblem, rnd, id) {
    const kind = BANDS.includes(emblem) ? emblem : 'chain';
    return {
      svg: `<defs><radialGradient id="glow${id}" cx="50%" cy="48%" r="65%"><stop offset="0" stop-color="${mix(p.bg, p.ink, .09)}"/>`
        + `<stop offset="1" stop-color="${p.bg}"/></radialGradient></defs><rect width="100" height="${f(H)}" fill="url(#glow${id})"/>`
        + `<rect x="4" y="4" width="92" height="${f(H - 8)}" fill="none" stroke="${p.line}" stroke-width=".5"/>`
        + `<rect x="5.4" y="5.4" width="89.2" height="${f(H - 10.8)}" fill="none" stroke="${p.line}" stroke-width=".15"/>`
        + band(kind, 10, 11.5, 80, 7, p.line) + band(kind, 10, H - 11.5, 80, 7, p.line, true),
      BG: p.bg, INK: p.ink, SIZE: 13, FILL: .62, MARKS: 'diamonds',
      BOX: 'top: calc(26 * var(--u)); bottom: calc(26 * var(--u)); left: calc(11 * var(--u)); right: calc(11 * var(--u)); align-items: center; justify-content: center; text-align: center;',
      TITLE: "font-weight: 700; font-size: calc(13 * var(--u)); line-height: 1.2; font-family: 'David Libre', 'Frank Ruhl Libre', serif;",
      SUB: "font-weight: 500; font-size: calc(6.4 * var(--u)); line-height: 1.25; font-family: 'David Libre', 'Frank Ruhl Libre', serif;",
      RULE: `width: calc(14 * var(--u)); height: calc(.5 * var(--u)); margin: calc(7 * var(--u)) 0 calc(6 * var(--u)); background: ${p.line}; position: relative;`,
      AUTHOR: "font-weight: 400; font-size: calc(6.2 * var(--u)); line-height: 1.3; font-family: 'Assistant', 'Heebo', sans-serif; letter-spacing: .02em; opacity: .92;",
    };
  }
  // Love and desire: a deep warm ground fading down, a figure of lines above, the title below.
  function love(H, p, emblem, rnd, id) {
    const mark = (EMBLEMS[emblem] || EMBLEMS.ribbons)({ line: p.line, back: mix(p.top, p.bottom, .25) }, rnd, id);
    return {
      svg: `<defs><linearGradient id="fade${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.top}"/>`
        + `<stop offset="1" stop-color="${p.bottom}"/></linearGradient>`
        + `<radialGradient id="glow${id}"><stop offset="0" stop-color="${p.line}" stop-opacity=".16"/><stop offset="1" stop-color="${p.line}" stop-opacity="0"/></radialGradient></defs>`
        + `<rect width="100" height="${f(H)}" fill="url(#fade${id})"/><circle cx="50" cy="${f(H * .3)}" r="40" fill="url(#glow${id})"/>`
        + `<rect x="4.5" y="4.5" width="91" height="${f(H - 9)}" fill="none" stroke="${p.line}" stroke-width=".25" opacity=".55"/>`
        + (emblem === 'ribbons' || emblem === '' ? place(mark, -6, H * .05, 112) : place(mark, 23, H * .1, 54)),
      BG: p.bottom, INK: p.ink, SIZE: 13.5, FILL: .66, MARKS: 'dot',
      BOX: `top: calc(${f(H * .56)} * var(--u)); bottom: calc(10 * var(--u)); left: calc(10 * var(--u)); right: calc(10 * var(--u)); align-items: center; justify-content: center; text-align: center;`,
      TITLE: "font-weight: 400; font-size: calc(13.5 * var(--u)); line-height: 1.15; font-family: 'Frank Ruhl Libre', serif; letter-spacing: .01em;",
      SUB: "font-weight: 400; font-size: calc(6 * var(--u)); line-height: 1.25; font-family: 'Frank Ruhl Libre', serif; opacity: .9;",
      RULE: `width: calc(10 * var(--u)); height: calc(.25 * var(--u)); margin: calc(5.5 * var(--u)) 0 calc(4.5 * var(--u)); background: ${p.line}; position: relative;`,
      AUTHOR: `font-weight: 400; font-size: calc(5.6 * var(--u)); line-height: 1.3; font-family: 'Assistant', 'Heebo', sans-serif; letter-spacing: .06em; color: ${p.line};`,
    };
  }
  // Thought, the spirit, the mind: a light paper ground, a figure on a soft disc, the title under it.
  function thought(H, p, emblem, rnd, id) {
    const mark = (EMBLEMS[emblem] || EMBLEMS.ripples)({ line: p.accent, back: p.soft }, rnd, id);
    return {
      svg: `<rect width="100" height="${f(H)}" fill="${p.bg}"/><rect width="100" height="2.4" fill="${p.accent}"/>`
        + `<rect y="${f(H - 1.2)}" width="100" height="1.2" fill="${p.accent}"/>`
        + `<circle cx="50" cy="${f(H * .31)}" r="29" fill="${p.soft}"/>` + place(mark, 25, H * .31 - 25, 50),
      BG: p.bg, INK: p.ink, SIZE: 12, FILL: .64, MARKS: '',
      BOX: `top: calc(${f(H * .6)} * var(--u)); bottom: calc(10 * var(--u)); left: calc(10 * var(--u)); right: calc(10 * var(--u)); align-items: center; justify-content: center; text-align: center;`,
      TITLE: "font-weight: 700; font-size: calc(12 * var(--u)); line-height: 1.18; font-family: 'Frank Ruhl Libre', serif;",
      SUB: "font-weight: 400; font-size: calc(5.8 * var(--u)); line-height: 1.25; font-family: 'Frank Ruhl Libre', serif;",
      RULE: `width: calc(8 * var(--u)); height: calc(.5 * var(--u)); margin: calc(5 * var(--u)) 0 calc(4 * var(--u)); background: ${p.accent};`,
      AUTHOR: `font-weight: 600; font-size: calc(5.4 * var(--u)); line-height: 1.3; font-family: 'Assistant', 'Heebo', sans-serif; letter-spacing: .03em; color: ${p.accent};`,
    };
  }
  // Know-how, science, money: a block of color with a plain figure, the title under it set like a manual.
  function practical(H, p, emblem, rnd, id) {
    const mark = (EMBLEMS[emblem] || EMBLEMS.chart)({ line: p.line, back: p.block }, rnd, id);
    return {
      svg: `<rect width="100" height="${f(H)}" fill="${p.bg}"/><rect width="100" height="${f(H * .47)}" fill="${p.block}"/>`
        + place(mark, 27, H * .235 - 23, 46),
      BG: p.bg, INK: p.ink, SIZE: 12, FILL: .62, MARKS: '',
      BOX: `top: calc(${f(H * .47 + 8)} * var(--u)); bottom: calc(9 * var(--u)); left: calc(9 * var(--u)); right: calc(9 * var(--u)); align-items: flex-start; justify-content: flex-start; text-align: start;`,
      TITLE: "font-weight: 800; font-size: calc(12 * var(--u)); line-height: 1.08; font-family: 'Heebo', 'Assistant', sans-serif;",
      SUB: "font-weight: 500; font-size: calc(5.6 * var(--u)); line-height: 1.25; font-family: 'Heebo', 'Assistant', sans-serif;",
      RULE: `width: calc(12 * var(--u)); height: calc(1.1 * var(--u)); margin: calc(5 * var(--u)) 0 calc(3.5 * var(--u)); background: ${p.block};`,
      AUTHOR: `font-weight: 500; font-size: calc(5.2 * var(--u)); line-height: 1.3; font-family: 'Heebo', 'Assistant', sans-serif; color: ${p.block};`,
    };
  }

  // A family: its name in the card, how it draws, its emblems (the first is the one without a name), its colors
  // (the first `regular` of them chosen by the title, the rest only by number), and the color that stands for each.
  const FAMILIES = {
    classic: {
      label: T('ספרות'), build: classic, regular: 6, swatch: 'bg',
      emblems: [['chain', T('מעוינים')], ['meander', T('יווני')], ['tiles', T('אריחים')], ['coins', T('מטבעות')], ['arcade', T('קשתות')]],
      colors: [{ bg: '#1f3b33', line: '#c9ad6e', ink: '#f1e9d6' }, { bg: '#22304d', line: '#c7ae78', ink: '#efe8d8' },
        { bg: '#4d1f24', line: '#d1b277', ink: '#f4ead8' }, { bg: '#3a2a1e', line: '#d6bd85', ink: '#f3e9d4' },
        { bg: '#2a2b2f', line: '#bca777', ink: '#ece6d8' }, { bg: '#2d2440', line: '#c9b07c', ink: '#efe7da' }],
    },
    love: {
      label: T('אהבה'), build: love, regular: 6, swatch: 'top',
      emblems: [['ribbons', T('סרטים')], ['rings', T('טבעות')], ['flame', T('להבה')], ['rosette', T('שושנה')], ['lotus', T('לוטוס')], ['drop', T('טיפה')]],
      colors: [{ top: '#5a1a2c', bottom: '#250b15', line: '#e2b59c', ink: '#f7e8de' }, { top: '#4a2048', bottom: '#1f0f24', line: '#dcb3c9', ink: '#f4e6ee' },
        { top: '#24335f', bottom: '#0e1530', line: '#c4cdea', ink: '#ecf0fa' }, { top: '#6b2a3a', bottom: '#341420', line: '#efc3a8', ink: '#f8eadf' },
        { top: '#1d4048', bottom: '#0d2126', line: '#bfd8cf', ink: '#e9f3ef' }, { top: '#5c3418', bottom: '#2a170b', line: '#ebc58e', ink: '#f7ecdc' },
        { top: '#8e1d27', bottom: '#3a0910', line: '#f2b89e', ink: '#fcebe2' }, { top: '#1f4597', bottom: '#0b1a42', line: '#adc8f2', ink: '#e9f1fd' }],
    },
    thought: {
      label: T('עיון ורוח'), build: thought, regular: 5, swatch: 'accent',
      emblems: [['ripples', T('אדוות')], ['gear', T('גלגל שיניים')], ['sun', T('שמש')], ['moon', T('ירח')], ['quote', T('מירכאות')], ['eye', T('עין')], ['scales', T('מאזניים')]],
      colors: [{ bg: '#efe7d6', accent: '#1f5c5a', ink: '#262320', soft: '#dfd5bf' }, { bg: '#f1e8dc', accent: '#9a3d2a', ink: '#2b2420', soft: '#e2d3c0' },
        { bg: '#ece9e1', accent: '#2d3f73', ink: '#24262b', soft: '#d9d6cb' }, { bg: '#efe9da', accent: '#6b5a1e', ink: '#2a261d', soft: '#ddd4bc' },
        { bg: '#ece6e1', accent: '#5b2e4f', ink: '#28232a', soft: '#dbd1d4' }],
    },
    practical: {
      label: T('מעשי ומדע'), build: practical, regular: 6, swatch: 'block',
      emblems: [['chart', T('גרף')], ['steps', T('מדרגות')], ['network', T('רשת')], ['pen', T('עט')], ['strokes', T('כתב')], ['letters', T('אותיות')], ['shapes', T('צורות')]],
      colors: [{ block: '#1f4e79', line: '#d6e6f5', bg: '#f3f1ec', ink: '#1b1d22' }, { block: '#0f5b4a', line: '#cdebe1', bg: '#f2f1ec', ink: '#1a1f1d' },
        { block: '#b04429', line: '#fbe1d4', bg: '#f4f0ea', ink: '#221b18' }, { block: '#2b2d42', line: '#d6d9ec', bg: '#f2f1ee', ink: '#1d1e26' },
        { block: '#6f4590', line: '#ecdcf7', bg: '#f3f0f2', ink: '#211a25' }, { block: '#a87412', line: '#fff0cc', bg: '#f5f1e8', ink: '#221d12' }],
    },
    // calm colors, chosen by the title
    plain: {
      label: T('פשוטה'), build: plain, regular: 8, swatch: 'bg', emblems: [['', T('פשוטה')]],
      colors: [['#1f4b56', '#c8b27c', '#f3ecdc'], ['#2b3d5b', '#c3b07f', '#f1ebdd'], ['#2e4a3b', '#c9b47e', '#f2ecdc'],
        ['#58262f', '#d0b37a', '#f5ecdc'], ['#43304f', '#c8b07e', '#f2ebdf'], ['#2c2c30', '#bfa874', '#efe9dc'],
        ['#64472c', '#e2c98f', '#f7efdf'], ['#e8e0cf', '#8a6d3b', '#2b2a28']].map(([bg, line, ink]) => ({ bg, line, ink })),
    },
  };

  // style: "family[:emblem[:color]]" - its parts, the color by the title when not given
  function parse(style, title) {
    const [fam = 'plain', emblem = '', tone = ''] = String(style || 'plain').split(':');
    const F = FAMILIES[fam];
    if (!F) throw new Error(T('אין סגנון כריכה כזה: {fam}', { fam }));
    return { fam, emblem, color: tone !== '' ? Number(tone) % F.colors.length : hash(title || '') % F.regular };
  }

  // ---------- the cover ----------
  let seq = 0;   // each cover's own names for what its drawing names (gradients, a mask), many on one page
  // A cover of the given width (and height; else as a new cover's), not yet fitted (fit). seed: what the drawing's
  // free strokes (ribbons, strokes) follow - the title by default; a series gives its name, so that every book
  // of it has the same drawing.
  function cover({ title = '', author = '', subtitle = '', style = 'plain', width = 300, height, seed } = {}) {
    const w = width, h = height ?? Math.round(width * RATIO);
    const H = 100 * h / w;
    const { fam, emblem, color } = parse(style, seed ?? title);
    const F = FAMILIES[fam];
    const id = 'art' + (++seq);
    const p = F.colors[color];
    const c = F.build(H, p, emblem, rng(seed ?? title + subtitle), id);
    const root = document.createElement('div');
    root.className = 'epv-art';
    root.dataset.size = String(c.SIZE);
    root.dataset.fill = String(c.FILL);
    root.style.cssText = `position: relative; overflow: hidden; width: ${w}px; height: ${h}px; --u: ${w / 100}px; margin: 0; padding: 0; `
      + `background: ${c.BG}; color: ${c.INK}; font: 400 16px/1.2 serif; text-align: start; letter-spacing: normal; word-spacing: normal; text-transform: none; text-shadow: none;`;
    root.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 100 ${f(H)}" style="position: absolute; left: 0; top: 0; display: block;">${c.svg}</svg>`;
    const div = (cls, css) => {
      const d = document.createElement('div');
      d.className = cls;
      d.style.cssText = css;
      return d;
    };
    if (c.frame) {   // plain: a thin double frame
      const outer = div('art-frame', `position: absolute; inset: calc(5 * var(--u)); border: calc(.45 * var(--u)) solid ${c.frame};`);
      outer.append(div('', `position: absolute; inset: calc(1.3 * var(--u)); border: calc(.15 * var(--u)) solid ${c.frame};`));
      root.append(outer);
    }
    const box = div('art-box', 'position: absolute; display: flex; flex-direction: column; ' + c.BOX);
    box.dir = /[֐-׿]/.test(title) ? 'rtl' : 'ltr';
    const words = (cls, css, text) => {
      const d = div(cls, css);
      d.dir = 'auto';
      d.textContent = text;
      return d;
    };
    const rule = div('art-rule', 'flex: none; ' + c.RULE);
    const mark = (css) => rule.append(div('', 'position: absolute; background: inherit; ' + css));
    if (c.MARKS === 'diamonds') {
      const d = 'top: calc(-.9 * var(--u)); width: calc(2.3 * var(--u)); height: calc(2.3 * var(--u)); transform: rotate(45deg); ';
      mark(d + 'right: calc(-4 * var(--u));');
      mark(d + 'left: calc(-4 * var(--u));');
    } else if (c.MARKS === 'dot') {
      mark('left: 50%; top: 50%; width: calc(1.6 * var(--u)); height: calc(1.6 * var(--u)); border-radius: 50%; transform: translate(-50%, -50%);');
    }
    box.append(
      words('art-title', 'margin: 0; ' + c.TITLE + ' text-wrap: balance;', title),
      words('art-sub', 'margin: calc(2.5 * var(--u)) 0 0; ' + c.SUB + ' text-wrap: balance;' + (subtitle ? '' : ' display: none;'), subtitle),
      rule,
      words('art-author', 'margin: 0; ' + c.AUTHOR, author));
    root.append(box);
    return root;
  }

  // The title as large as it fits: smaller, until it and the subtitle take no more than their share of the box,
  // and its longest word is inside it. Sizes as laid out - a cover made smaller on the screen fits as the big one.
  function fit(root) {
    const t = root.querySelector('.art-title'), sub = root.querySelector('.art-sub'), box = root.querySelector('.art-box');
    const share = Number(root.dataset.fill);
    let size = Number(root.dataset.size);
    t.style.fontSize = `calc(${size} * var(--u))`;
    const over = () => t.offsetHeight + sub.offsetHeight > box.clientHeight * share || t.scrollWidth > box.clientWidth + 2;
    while (size > 4 && over()) t.style.fontSize = `calc(${size -= .25} * var(--u))`;
  }

  // The cover as a picture (JPEG, as covers.py adds one): drawn on the page out of sight, fitted, and painted
  // on a canvas. The SVG it is painted from has no files of its own: the fonts are the system's, and the
  // page's Assistant (vendor/assistant.pack.js) goes into it as data.
  async function picture(opts, width = 1200, height = 1714, type = 'image/jpeg') {
    const root = cover({ ...opts, width, height });
    const hold = document.createElement('div');
    hold.style.cssText = 'position: fixed; left: -30000px; top: 0; pointer-events: none;';
    hold.append(root);
    document.body.append(hold);
    try {
      await document.fonts.ready;
      fit(root);
      const fonts = window.MDV_FONT_CSS ? '<style xmlns="http://www.w3.org/1999/xhtml">' + window.MDV_FONT_CSS + '</style>' : '';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">`
        + fonts + new XMLSerializer().serializeToString(root) + '</foreignObject></svg>';
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      return await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error(T('הכריכה לא צוירה')))), type, 0.9));
    } finally {
      hold.remove();
    }
  }

  // A book's title as a cover sets it: "כחול - 50 סיפורים…" - the name large, what follows the dash under it
  // (when the book has no subtitle of its own)
  function words(title, subtitle) {
    title = (title || '').replace(/\s+/g, ' ').trim();
    subtitle = (subtitle || '').replace(/\s+/g, ' ').trim();
    if (subtitle.length > 40) subtitle = '';
    const m = /^(.+?)\s+[-–—:]\s+(.+)$/.exec(title);
    if (!subtitle && m && m[2].length <= 60) return { title: m[1], subtitle: m[2] };
    return { title, subtitle };
  }

  // The name of a book of a series drawn in the reader: the series' name and its number, of two digits at least
  // ("עצים 01" ... "עצים 12") - on its cover, and its title
  function seriesTitle(name, number) {
    const n = Number(number) || 1;
    return name + ' ' + (Number.isInteger(n) ? String(n).padStart(2, '0') : String(n));
  }

  return { FAMILIES, parse, cover, fit, picture, words, seriesTitle };
})();
