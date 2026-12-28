// Words close in meaning: from the words of a book, those that mean about what a given word means. Hebrew only.
//
// A word is cut into the pieces of the table (vendor/words.pack.js, made by build_words.py) - of all the ways to
// cut it, the likeliest, by the pieces' scores - and its numbers are the average of theirs. Two words are as close
// as the angle between their numbers. A word with letters before it ("והמכונית") is taken as the word itself, when
// the book has that word too and it means about the same, or when the letters are ו or ה (bare).
//
// It knows words, not sentences: what a whole question means is beyond it (measured: 7 of 27 questions asked in
// other words than the book's found their paragraph among the first five).
'use strict';
window.epvWords = (() => {
  const HEBREW = /^[א-ת]{2,}$/;
  // the letters a word may have before it: ו, then כש / לכש / מש / ש, then one of ה ב כ ל מ (or מה)
  const PREFIX = /^ו?(?:לכש|כש|מש|ש)?(?:מה|[הבכלמ])?$/;
  const CLOSE = 0.5;       // less close than this is not offered
  let table = null;
  let loading = null;

  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  function unpack(p) {
    const at = new Map();
    p.pieces.split(' ').forEach((piece, i) => at.set(piece, i));
    return { at, size: p.size, scores: new Float32Array(bytes(p.scores).buffer), scale: new Float32Array(bytes(p.scale).buffer),
      data: new Int8Array(bytes(p.data).buffer), longest: Math.max(...[...at.keys()].map((k) => k.length)) };
  }
  // The table, loaded once, when first needed. False when it cannot be.
  function ready() {
    if (table) return Promise.resolve(true);
    return (loading ||= new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'vendor/words.pack.js';
      s.onload = () => {
        try {
          table = unpack(window.epvWordsPack);
          delete window.epvWordsPack;
        } catch (e) { console.error(e); }
        s.remove();
        resolve(!!table);
      };
      s.onerror = () => { loading = null; s.remove(); resolve(false); };
      document.head.append(s);
    }));
  }

  // the likeliest cut of a word into pieces: their rows, or null when it has a part no piece is
  function piecesOf(word) {
    const w = '_' + word;
    const best = [{ score: 0, from: -1, row: -1 }];
    for (let end = 1; end <= w.length; end++) {
      for (let from = Math.max(0, end - table.longest); from < end; from++) {
        if (!best[from]) continue;
        const row = table.at.get(w.slice(from, end));
        if (row === undefined) continue;
        const score = best[from].score + table.scores[row];
        if (!best[end] || score > best[end].score) best[end] = { score, from, row };
      }
    }
    if (!best[w.length]) return null;
    const rows = [];
    for (let k = w.length; k > 0; k = best[k].from) rows.push(best[k].row);
    return rows;
  }
  // a word's numbers, of length 1; null for a word the table cannot make
  function numbersOf(word) {
    const rows = HEBREW.test(word) ? piecesOf(word) : null;
    if (!rows) return null;
    const n = table.size;
    const v = new Float32Array(n);
    for (const r of rows) for (let k = 0; k < n; k++) v[k] += table.data[r * n + k] * table.scale[r];
    let len = 0;
    for (let k = 0; k < n; k++) len += v[k] * v[k];
    len = Math.sqrt(len);
    if (!len) return null;
    for (let k = 0; k < n; k++) v[k] /= len;
    return v;
  }

  const alike = (a, b) => {
    let dot = 0;
    if (a && b) for (let k = 0; k < a.length; k++) dot += a[k] * b[k];
    return dot;
  };
  // The word itself, of a word with letters before it: "והמכונית" -> "מכונית". Other letters than ו and ה often begin
  // another word - "מטבע" is not "טבע", "מספר" is not "ספר" - so with them the two must also mean about the same.
  const SAME = 0.6;
  function bare(word, counts) {
    for (let k = Math.min(5, word.length - 3); k > 0; k--) {
      const letters = word.slice(0, k);
      const rest = word.slice(k);
      if (!PREFIX.test(letters)) continue;
      if (/^(?:ו|ו?(?:כש|ש)?ה)$/.test(letters) ? counts.has(rest) || table.at.has('_' + rest)
        : counts.has(rest) && alike(numbersOf(word), numbersOf(rest)) >= SAME) return rest;
    }
    return word;
  }

  // the words of a book, each once without the letters before it, with its numbers: made once for each book,
  // a part at a time - a long book has 25,000 words, and the page goes on answering meanwhile
  const made = new WeakMap();
  async function numbersIn(counts) {
    if (!made.has(counts)) {
      const all = new Map();
      let n = 0;
      for (const w of counts.keys()) {
        if (++n % 500 === 0) await new Promise((resolve) => setTimeout(resolve));
        const b = bare(w, counts);
        if (all.has(b)) continue;
        const v = numbersOf(b);
        if (v) all.set(b, v);
      }
      // "בתינוק", when "תינוק" was found only by taking the letters off another word
      for (const w of [...all.keys()]) {
        for (let k = Math.min(5, w.length - 3); k > 0; k--) {
          if (PREFIX.test(w.slice(0, k)) && all.has(w.slice(k)) && alike(all.get(w), all.get(w.slice(k))) >= SAME) { all.delete(w); break; }
        }
      }
      made.set(counts, all);
    }
    return made.get(counts);
  }

  // the same word in another form ("חברים", "חברו" of "חבר"), and not another word: by its letters
  const plain = (w) => w.replace(/[ךםןףץ]/g, (c) => 'כמנפצ'['ךםןףץ'.indexOf(c)]);
  function sameWord(a, b) {
    const stem = plain(a.length > 3 ? a.replace(/(?:ים|ות|[הת])$/, '') : a);
    return plain(b).includes(stem);
  }

  // The words of the book close to `word`: [{ word, close, form }], the closest first, up to `most` forms of the
  // word itself (form) and up to `most` other words. counts: every word of the book -> how many times. Not the
  // word itself, nor the word with letters before it.
  async function near(word, counts, most = 6) {
    const q = table && numbersOf(word);
    if (!q) return [];
    const itself = bare(word, counts);
    const found = [];
    for (const [w, v] of await numbersIn(counts)) {
      if (w === word || w === itself || (w.endsWith(word) && PREFIX.test(w.slice(0, -word.length)))) continue;
      found.push([w, alike(v, q)]);
    }
    const list = found.filter(([, c]) => c >= CLOSE).sort((a, b) => b[1] - a[1]).map(([w, close]) => ({ word: w, close, form: sameWord(word, w) }));
    return [...list.filter((x) => x.form).slice(0, most), ...list.filter((x) => !x.form).slice(0, most)];
  }

  return { ready, near, numbersOf, piecesOf, PREFIX, get loaded() { return !!table; } };
})();
