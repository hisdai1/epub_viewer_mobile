// Finding words in a chapter to replace them, and replacing them there (reader.js: "החלפה" in the search of a book).
//
// Words are found without regard to case, to vowel points, or to the shape of a quotation mark, and as whole words:
// "שלום" is not found in "תשלום". A Hebrew word is found also with letters before it - "במכונית", "והמכונית" -
// and keeps them when it is replaced; such a place says so (prefix), for "לב" is found that way in "שלב" too.
//
// Only the text of the paragraph changes, never its elements: words that begin in one element and end in another
// (half of them in italics) are replaced where they begin. A line break or a picture between words parts them.
'use strict';
window.epvReplace = (() => {
  const LETTER = /[\p{L}\p{N}]/u;
  const MARK = /[\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u00ad\u200b-\u200f\u2060\ufeff]/;   // vowel points, and what is not seen
  const APART = '\u0000';   // what no words are found across

  // a text as it is searched, and where each of its characters is in the text itself
  function plain(text) {
    let s = '';
    const at = [];
    for (let i = 0; i < text.length; i++) {
      let c = text[i];
      if (MARK.test(c)) continue;
      if (/\s/.test(c)) {
        if (s.endsWith(' ')) continue;
        c = ' ';
      } else if (/[’‘׳`]/.test(c)) c = "'";
      else if (/[”“„״]/.test(c)) c = '"';
      else {
        const low = c.toLowerCase();
        if (low.length === 1) c = low;
      }
      s += c;
      at.push(i);
    }
    return { s, at };
  }

  // The text nodes of a paragraph that are its own (not of a paragraph inside it), and their text joined.
  function textOf(para) {
    const nodes = [];
    let text = '';
    const walk = (el) => {
      for (const n of el.childNodes) {
        if (n.nodeType === 3) {
          nodes.push({ node: n, start: text.length });
          text += n.data;
        } else if (n.nodeType === 1) {
          if (/^(?:br|img|svg|image|math|script|style|hr|object|video|audio)$/i.test(n.localName) || epvEdit.paragraphOf(n) !== epvEdit.paragraphOf(para)) text += APART;
          else walk(n);
        }
      }
    };
    walk(para);
    return { nodes, text };
  }

  // the letters a match has before it, when it is a whole word but for them: '' - none; null - it is not
  function before(s, i, hebrew) {
    let k = i;
    while (k > 0 && LETTER.test(s[k - 1])) k--;
    const quote = k > 1 && /['"]/.test(s[k - 1]) && LETTER.test(s[k - 2]);   // ג'ורג', צה"ל: still in the word
    if (k === i) return quote && s[k - 1] === "'" ? null : '';
    if (quote || !hebrew) return null;
    const letters = s.slice(k, i);
    return epvWords.PREFIX.test(letters) ? letters : null;
  }
  function endsWord(s, end) {
    if (end >= s.length) return true;
    if (LETTER.test(s[end])) return false;
    if (!/['"]/.test(s[end]) || !LETTER.test(s[end + 1] || '')) return true;
    return s[end] === '"' && LETTER.test(s[end + 2] || '');   // one letter after a quotation mark: צה"ל
  }

  // Every place of `words` in a paragraph: [{ start, end, prefix }], in its joined text.
  function findIn(text, words) {
    const q = plain(words.trim()).s;
    if (!q) return [];
    const { s, at } = plain(text);
    const hebrew = /^[א-ת]/.test(q);
    const out = [];
    for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + 1)) {
      const prefix = before(s, i, hebrew);
      if (prefix === null || !endsWord(s, i + q.length)) continue;
      const last = at[i + q.length - 1];
      let end = last + 1;
      while (end < text.length && MARK.test(text[end])) end++;   // the points of its last letter
      out.push({ start: at[i], end, prefix, from: at[i - prefix.length] });
      i += q.length - 1;
    }
    return out;
  }

  // The paragraphs of a chapter that have any of the words: [{ para, number, text, hits: [{ start, end, prefix, word }] }].
  // number: which element of the body it is. list: [{ word }]; a place is one word's only - the longest there.
  function find(body, list) {
    const out = [];
    const numbers = new Map([...body.querySelectorAll('*')].filter((e) => e.localName !== 'script').map((e, i) => [e, i]));
    for (const para of body.querySelectorAll(epvEdit.BLOCKS)) {
      if (epvEdit.paragraphOf(para) !== para) continue;
      const { text } = textOf(para);
      const all = list.flatMap((word) => findIn(text, word).map((h) => ({ ...h, word })))
        .sort((a, b) => a.start - b.start || b.end - a.end);
      const hits = all.filter((h, i) => !all.slice(0, i).some((x) => x.end > h.start && x !== h));
      if (hits.length) out.push({ para, number: numbers.get(para), text, hits });
    }
    return out;
  }

  // the words put after letters: a word that is not Hebrew takes a hyphen ("ב־Toyota")
  const joined = (prefix, words) => (prefix && words && !/^[א-ת'"״׳]/.test(words) ? '־' : '') + words;

  // Puts `to` in place of each hit (h.to), in the text nodes of the paragraph: from the last to the first.
  function put(para, hits) {
    const { nodes } = textOf(para);
    for (const h of [...hits].sort((a, b) => b.start - a.start)) {
      const inside = nodes.filter(({ node, start }) => start < h.end && start + node.data.length > h.start);
      inside.reverse().forEach(({ node, start }) => {
        const a = Math.max(0, h.start - start);
        const b = Math.min(node.data.length, h.end - start);
        node.data = node.data.slice(0, a) + (start <= h.start ? joined(h.prefix, h.to) : '') + node.data.slice(b);
      });
    }
  }

  // a place as a range of the chapter
  function rangeOf(para, hit) {
    const { nodes } = textOf(para);
    const first = nodes.find(({ node, start }) => start + node.data.length > hit.start);
    const last = nodes.findLast(({ start }) => start < hit.end);
    const range = para.ownerDocument.createRange();
    range.setStart(first.node, hit.start - first.start);
    range.setEnd(last.node, hit.end - last.start);
    return range;
  }

  // The text of a paragraph by its places among the elements, to put it back as it was: the elements stay the same
  // ones all along, while empty text nodes come and go when the chapter is read again.
  function keep(para) {
    const out = [];
    for (const el of [para, ...para.querySelectorAll('*')]) {
      const parts = [''];
      for (const n of el.childNodes) {
        if (n.nodeType === 3) parts[parts.length - 1] += n.data;
        else if (n.nodeType === 1) parts.push('');
      }
      out.push(parts);
    }
    return out;
  }
  function putBack(para, kept) {
    const all = [para, ...para.querySelectorAll('*')];
    if (all.length !== kept.length || all.some((el, i) => el.children.length + 1 !== kept[i].length)) return false;
    all.forEach((el, i) => {
      const parts = keptNodes(el);
      kept[i].forEach((text, k) => {
        const [first, ...rest] = parts[k].texts;
        for (const n of rest) n.data = '';
        if (first) first.data = text;
        else if (text) el.insertBefore(el.ownerDocument.createTextNode(text), parts[k].next);
      });
    });
    return true;
  }
  function keptNodes(el) {
    const parts = [{ texts: [], next: null }];
    for (const n of el.childNodes) {
      if (n.nodeType === 3) parts[parts.length - 1].texts.push(n);
      else if (n.nodeType === 1) {
        parts[parts.length - 1].next = n;
        parts.push({ texts: [], next: null });
      }
    }
    return parts;
  }

  // every Hebrew word of a chapter, counted into `counts` (words.js: near)
  function countWords(body, counts) {
    for (const para of body.querySelectorAll(epvEdit.BLOCKS)) {
      if (epvEdit.paragraphOf(para) !== para) continue;
      for (const w of plain(textOf(para).text).s.match(/[א-ת]{2,}/g) || []) counts.set(w, (counts.get(w) || 0) + 1);
    }
  }

  return { find, findIn, put, rangeOf, keep, putBack, countWords, joined, plain };
})();
