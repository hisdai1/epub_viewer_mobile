// A fix made in a book that claude_translate builds, written also into that book's list of fixes there -
// code/<slug>/data/fixes.json - so that the next build of the book keeps it.
//
// claude_translate builds every book again from its own Hebrew text (code/<slug>/data/he_blocks.json, a list
// of blocks), and a build overwrites the .epub, so a fix made only in the .epub is lost. Fixes made after the
// translation are kept in fixes.json, as { i, before, after, why }: in block i, the text `before` becomes
// `after`, and `finish` applies every one of them again on each build, with its guards (apply_fixes.py).
// Nothing else of claude_translate is touched: not its code, not he_blocks.json.
//
// Which book: the .epub's identifier is urn:uuid: + uuid5(NAMESPACE_URL, 'claude_translate/' + slug)
// (make_epub.py), so the slug whose uuid is the book's is the book's folder - wherever the .epub was copied.
// Which block, and which words: the paragraph's text before and after the edit gives the words that changed;
// a few words around them, as few as make them found in exactly one block, are `before`, and the same with
// the new words is `after`. Both are written in the block's own terms: its &amp; and &lt;, and its <i>, <b>,
// <sup> where they stand around the changed words. A change inside such a tag is not written: what the
// formatting should become is the reader's to say, not a guess.
'use strict';
(() => {
  const root = typeof window !== 'undefined' ? window : globalThis;
  const NAMESPACE_URL = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
  const MIN_SIMILARITY = 0.35;   // apply_fixes.py refuses a fix less like the text it replaces
  const MAX_CONTEXT = 8;         // words on each side, at most

  class NotRecorded extends Error {}

  // ---------- which book ----------
  async function uuid5(name) {
    const ns = Uint8Array.from(NAMESPACE_URL.replace(/-/g, '').match(/../g).map((h) => parseInt(h, 16)));
    const data = new Uint8Array([...ns, ...new TextEncoder().encode(name)]);
    const hash = new Uint8Array(await root.crypto.subtle.digest('SHA-1', data)).slice(0, 16);
    hash[6] = (hash[6] & 0x0f) | 0x50;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    const hex = [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  const slugUuid = (slug) => uuid5('claude_translate/' + slug);

  // ---------- the block text, as text ----------
  // A block's src is HTML with a few tags and escaped characters. Its text, with every character's place in
  // src, so words found in the text are found in src.
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  function textOf(src) {
    let text = '';
    const at = [];   // at[k]: where text[k] starts in src
    const end = [];  // end[k]: where it ends
    for (let i = 0; i < src.length;) {
      const c = src[i];
      if (c === '<') {
        const close = src.indexOf('>', i);
        i = close < 0 ? src.length : close + 1;
        continue;
      }
      let ch = c;
      let next = i + 1;
      if (c === '&') {
        const m = /^&(#x[0-9a-f]+|#\d+|\w+);/i.exec(src.slice(i, i + 12));
        if (m) {
          const name = m[1];
          ch = name[0] === '#' ? String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10))
            : ENTITIES[name.toLowerCase()] ?? m[0];
          next = i + m[0].length;
        }
      }
      // whitespace runs as one space, as the page shows them
      if (/\s/.test(ch)) {
        if (!text.length || text.endsWith(' ')) { i = next; continue; }
        ch = ' ';
      }
      text += ch;
      at.push(i);
      end.push(next);
      i = next;
    }
    return { text, at, end };
  }
  const flat = (s) => s.replace(/\s+/g, ' ').trim();
  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // ---------- how alike: difflib.SequenceMatcher(None, a, b).ratio(), as apply_fixes.py measures ----------
  // The same matching blocks as Python's for strings under 200 characters, where it treats nothing as junk;
  // a fix here is a sentence or two.
  function ratio(a, b) {
    const t = a.length + b.length;
    if (!t) return 1;
    const longest = (alo, ahi, blo, bhi) => {
      let best = [alo, blo, 0];
      let len = new Map();
      for (let i = alo; i < ahi; i++) {
        const next = new Map();
        for (let j = blo; j < bhi; j++) {
          if (a[i] !== b[j]) continue;
          const k = (len.get(j - 1) || 0) + 1;
          next.set(j, k);
          if (k > best[2]) best = [i - k + 1, j - k + 1, k];
        }
        len = next;
      }
      return best;
    };
    let matches = 0;
    const queue = [[0, a.length, 0, b.length]];
    while (queue.length) {
      const [alo, ahi, blo, bhi] = queue.pop();
      const [i, j, k] = longest(alo, ahi, blo, bhi);
      if (!k) continue;
      matches += k;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
    return (2 * matches) / t;
  }

  // ---------- the fix ----------
  // blocks: he_blocks.json; before, after: the paragraph's text as shown, before and after the edit.
  // Returns { i, before, after } or throws NotRecorded with the reason.
  function computeFix(blocks, before, after) {
    const old = flat(before);
    const now = flat(after);
    if (old === now) throw new NotRecorded(T('לא השתנה דבר'));
    // the words that changed: what the two texts do not share at their start and end, widened to whole words
    let p = 0;
    while (p < old.length && p < now.length && old[p] === now[p]) p++;
    let q = 0;
    while (q < old.length - p && q < now.length - p && old[old.length - 1 - q] === now[now.length - 1 - q]) q++;
    let s = p;
    while (s > 0 && old[s - 1] !== ' ') s--;
    let e = old.length - q;
    while (e < old.length && old[e] !== ' ') e++;
    const tail = old.length - e;   // the same in the new text
    const texts = blocks.map((b) => (typeof b.src === 'string' ? textOf(b.src) : null));
    const words = (str, from, dir) => {   // where n words before (dir -1) or after (dir 1) `from` begin or end
      const stops = [];
      if (dir < 0) {
        for (let k = from - 1; k > 0; k--) if (str[k - 1] === ' ' && str[k] !== ' ') stops.push(k);
        stops.push(0);
      } else {
        for (let k = from + 1; k < str.length; k++) if (str[k] === ' ' && str[k - 1] !== ' ') stops.push(k);
        stops.push(str.length);
      }
      return [...new Set(stops)];
    };
    const lefts = [s, ...words(old, s, -1)];
    const rights = [e, ...words(old, e, 1)];
    // the windows tried: a word more on each side every time, and last the whole paragraph
    const windows = [];
    for (let n = 0; n <= MAX_CONTEXT; n++) windows.push([lefts[Math.min(n, lefts.length - 1)], rights[Math.min(n, rights.length - 1)]]);
    windows.push([0, old.length]);
    let lastReason = T('המילים שתוקנו לא נמצאו בטקסט של פרוייקט התרגום-לוח הבקרה');
    for (const [ws, we] of windows) {
      const snippet = old.slice(ws, we);
      if (snippet.trim().length < 6 && (ws > 0 || we < old.length)) continue;   // too short to be found once
      const found = [];
      texts.forEach((t, bi) => {
        if (!t) return;
        for (let k = t.text.indexOf(snippet); k >= 0; k = t.text.indexOf(snippet, k + 1)) found.push([bi, k]);
      });
      if (!found.length) {
        if (ws === 0 && we === old.length) break;
        continue;   // a word around the change may be shown otherwise than kept: try a wider window, then give up
      }
      if (found.length > 1) { lastReason = T('המשפט מופיע בספר יותר מפעם אחת'); continue; }
      const [bi, k] = found[0];
      const { at, end } = texts[bi];
      const src = blocks[bi].src;
      const src0 = at[k];
      const src1 = end[k + snippet.length - 1];
      const ch0 = at[k + (s - ws)];                       // the changed words, in src
      const ch1 = e > s ? end[k + (e - ws) - 1] : ch0;
      if (/[<>]/.test(src.slice(ch0, ch1))) throw new NotRecorded(T('המילים שתוקנו כוללות עיצוב (נטוי, מודגש או הפניה להערה)'));
      const fix = {
        i: blocks[bi].i ?? bi,
        before: src.slice(src0, src1),
        after: src.slice(src0, ch0) + escape(now.slice(s, now.length - tail)) + src.slice(ch1, src1),
      };
      if (fix.before === fix.after) throw new NotRecorded(T('לא השתנה דבר'));
      if (ratio(fix.before, fix.after) < MIN_SIMILARITY) { lastReason = T('התיקון שונה מדי מהטקסט שהוא מחליף'); continue; }
      return fix;
    }
    throw new NotRecorded(lastReason);
  }

  // ---------- the folder of claude_translate ----------
  async function dirAt(dir, path) {
    for (const part of path) dir = await dir.getDirectoryHandle(part);
    return dir;
  }
  async function readJson(dir, name) {
    const fh = await dir.getFileHandle(name);
    return JSON.parse(await (await fh.getFile()).text());
  }
  async function isRoot(dir) {
    try {
      await dir.getDirectoryHandle('code');
      await dir.getFileHandle('CLAUDE.md');
      return true;
    } catch (e) {
      return false;
    }
  }
  // The book's slug, from its identifier: the folder under code/ with a book.json whose uuid it is.
  async function findSlug(dir, identifier) {
    const want = String(identifier || '').replace(/^urn:uuid:/i, '').toLowerCase();
    if (!want) return null;
    const code = await dir.getDirectoryHandle('code');
    for await (const [name, child] of code.entries()) {
      if (child.kind !== 'directory' || name === 'shared') continue;
      if ((await slugUuid(name)) !== want) continue;
      try {
        await child.getFileHandle('book.json');
        return name;
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  // Writes the fix into code/<slug>/data/fixes.json. The file is written as claude_translate writes it
  // (indent 1, its own end of line), so every entry already there stays as it was, character by character.
  async function recordFix(dir, slug, before, after, why) {
    const data = await dirAt(dir, ['code', slug, 'data']);
    const blocks = await readJson(data, 'he_blocks.json');
    const fix = computeFix(blocks, before, after);
    let list = [];
    let ending = '\n';
    try {
      const text = await (await (await data.getFileHandle('fixes.json')).getFile()).text();
      list = JSON.parse(text);
      if (!Array.isArray(list)) throw new NotRecorded(T('קובץ התיקונים של הספר אינו רשימה'));
      ending = text.endsWith('\n') ? '\n' : '';
    } catch (e) {
      if (e instanceof NotRecorded) throw e;
      if (e.name !== 'NotFoundError') throw new NotRecorded(T('קובץ התיקונים של הספר לא נקרא: {message}', { message: e.message }));
    }
    if (!list.some((f) => f.i === fix.i && f.before === fix.before && f.after === fix.after)) {
      list.push({ i: fix.i, before: fix.before, after: fix.after, why });
      const fh = await data.getFileHandle('fixes.json', { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(list, null, 1) + ending);
      await w.close();
    }
    return fix;
  }

  // ---------- which block a paragraph is ----------
  // The block whose text is the paragraph's; else the block that alone holds a stretch of it - a paragraph
  // fixed since the book was built differs from its block in the fixed words. -1 when none or several.
  // The texts of the blocks, once, for locating many paragraphs of a book.
  const blockTexts = (blocks) => blocks.map((b) => (typeof b.src === 'string' ? flat(textOf(b.src).text) : null));
  // from: where the previous paragraph was - of several blocks of the same text, the first from there on
  function locateBlock(blocks, paragraph, texts = blockTexts(blocks), from = -1) {
    const want = flat(paragraph);
    const exact = texts.map((t, k) => (t === want ? k : -1)).filter((k) => k >= 0);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1 && from >= 0) return exact.find((k) => k > from) ?? exact[0];
    for (const len of [80, 40, 24]) {
      if (len > want.length) continue;
      for (let start = 0; start + len <= want.length; start += Math.max(4, len >> 1)) {
        const piece = want.slice(start, start + len);
        const hits = [];
        texts.forEach((t, k) => { if (t && t.includes(piece)) hits.push(k); });
        if (hits.length === 1) return hits[0];
      }
    }
    return -1;
  }

  // A data file of the book: he_blocks.json (the Hebrew), src_blocks.json (the source, block for block).
  async function readData(dir, slug, name) {
    return readJson(await dirAt(dir, ['code', slug, 'data']), name);
  }

  // A note on a passage, for the book's round of notes in claude_translate (reader_notes.py): the same
  // entry its console writes - the block, the words marked and where they start in it, what is wrong, and
  // the wording wanted if there is one - written as it writes the file (indent 1).
  async function addNote(dir, slug, { i, quote, pos, note, want }) {
    const data = await dirAt(dir, ['code', slug, 'data']);
    let list = [];
    let ending = '';
    try {
      const text = await (await (await data.getFileHandle('reader_notes.json')).getFile()).text();
      list = JSON.parse(text);
      if (!Array.isArray(list)) throw new NotRecorded(T('קובץ ההערות של הספר אינו רשימה'));
      ending = text.endsWith('\n') ? '\n' : '';
    } catch (e) {
      if (e instanceof NotRecorded) throw e;
      if (e.name !== 'NotFoundError') throw new NotRecorded(T('קובץ ההערות של הספר לא נקרא: {message}', { message: e.message }));
    }
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const at = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
    const entry = {
      id: 1 + list.reduce((m, n) => Math.max(m, Number(n.id) || 0), 0),
      i, j: i, quote: quote.slice(0, 1200), pos, note, want,
      status: 'open', reply: '', after: [], at,
    };
    list.push(entry);
    const fh = await data.getFileHandle('reader_notes.json', { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(list, null, 1) + ending);
    await w.close();
    return entry;
  }

  // The book's notes, as claude_translate keeps them (reader_notes.json): each with its status - open, sent,
  // fixed, ask (a question back to the reader), rejected - and its reply. [] when there are none.
  async function readNotes(dir, slug) {
    try {
      const list = await readData(dir, slug, 'reader_notes.json');
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }
  // The reader answers a question the round of notes asked: as in claude_translate's console, the note's
  // words change, and that sends it back to be ruled on (status open, and when it was edited).
  async function answerNote(dir, slug, id, answer) {
    const data = await dirAt(dir, ['code', slug, 'data']);
    const fh = await data.getFileHandle('reader_notes.json');
    const text = await (await fh.getFile()).text();
    const list = JSON.parse(text);
    const note = list.find((n) => n.id === id);
    if (!note) throw new NotRecorded(T('ההערה כבר לא ברשימה של פרוייקט התרגום-לוח הבקרה'));
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    note.note = (note.note ? note.note + '\n\n' : '') + 'תשובה: ' + answer;
    note.status = 'open';
    note.edited = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
    const w = await fh.createWritable();
    await w.write(JSON.stringify(list, null, 1) + (text.endsWith('\n') ? '\n' : ''));
    await w.close();
    return note;
  }

  // The book's own settings (code/<slug>/book.json): its title, by which claude_translate delivers it to
  // print/<title>/<title>.epub.
  async function bookJson(dir, slug) {
    try { return await readJson(await dirAt(dir, ['code', slug]), 'book.json'); } catch (e) { return {}; }
  }
  // Every book with a question waiting for the reader: [{ slug, title, note }].
  async function questions(dir) {
    const out = [];
    const code = await dir.getDirectoryHandle('code');
    for await (const [slug, child] of code.entries()) {
      if (child.kind !== 'directory' || slug === 'shared') continue;
      const asks = (await readNotes(dir, slug)).filter((n) => n.status === 'ask');
      if (!asks.length) continue;
      const title = (await bookJson(dir, slug)).title || slug;
      for (const note of asks) out.push({ slug, title, note });
    }
    return out;
  }
  // The book as delivered, the edition its notes were made in: print/<title>/<title>.epub - a handle, or null.
  // Of a book with an illustrated edition that folder holds the illustrated one, and the one built from
  // book.json - the one whose text the notes correct - is in print/ללא איורים/<title>/.
  async function deliveredBook(dir, title) {
    for (const path of [['print', 'ללא איורים', title], ['print', title]]) {
      try { return await (await dirAt(dir, path)).getFileHandle(title + '.epub'); } catch (e) { /* not there */ }
    }
    return null;
  }

  root.epvCT = { bookJson, questions, deliveredBook, uuid5, slugUuid, textOf, ratio, computeFix, locateBlock, blockTexts, readData, addNote, readNotes, answerNote, isRoot, findSlug, recordFix, NotRecorded, flat };
})();
