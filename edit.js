// Editing a paragraph of a book: the paragraph shown on the page is matched to its element in the chapter's
// source, and only that element's content is replaced in the source text - every other character of the file
// stays as it was. The new text is parsed again and compared before it may be written. Several paragraphs of
// a chapter are edited one after another, each against the text the one before it left (settle).
//
// The shown chapter is a copy of the source (foliate_frame.js): the same elements in the same order, without
// scripts, with resources pointing at blob: addresses. So the n-th element of the shown body is the n-th
// element of the source body, and the elements inside the paragraph keep their source attributes.
'use strict';
window.epvEdit = (() => {
  const XHTML = 'http://www.w3.org/1999/xhtml';
  const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, dd, dt, td, th, figcaption, caption, pre, div';
  const HTML_VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const RAW_TEXT = new Set(['script', 'style']);

  class EditError extends Error {}

  // The paragraph a node is in: the nearest block, and a div only when no block is inside it.
  function paragraphOf(node) {
    let el = node?.nodeType === 1 ? node : node?.parentElement;
    while (el) {
      el = el.closest(BLOCKS);
      if (!el) return null;
      if (el.localName !== 'div' || !el.querySelector(BLOCKS)) return el;
      el = el.parentElement;
    }
    return null;
  }

  function parse(text, xml) {
    if (xml) {
      const doc = new DOMParser().parseFromString(text, 'application/xhtml+xml');
      if (!doc.querySelector('parsererror') && doc.documentElement?.namespaceURI === XHTML) return doc;
    }
    return null;
  }

  // ----- the tags of a source text, in order -----
  // Start tags are counted in document order, as the parser makes elements; comments, CDATA, processing
  // instructions, the doctype and quoted attribute values are passed over.
  function scanTags(text, html) {
    const tags = [];
    let i = 0;
    const n = text.length;
    const skipTo = (s, from) => {
      const k = text.indexOf(s, from);
      if (k < 0) throw new EditError(T('מבנה הפרק לא נקרא (תגית לא נסגרה)'));
      return k + s.length;
    };
    while (i < n) {
      const lt = text.indexOf('<', i);
      if (lt < 0) break;
      if (text.startsWith('<!--', lt)) { i = skipTo('-->', lt + 4); continue; }
      if (text.startsWith('<![CDATA[', lt)) { i = skipTo(']]>', lt + 9); continue; }
      if (text.startsWith('<?', lt)) { i = skipTo('?>', lt + 2); continue; }
      if (text.startsWith('<!', lt)) {
        // the doctype, with an internal subset in [...] if there is one
        let k = lt + 2;
        let depth = 0;
        for (; k < n; k++) {
          const c = text[k];
          if (c === '[') depth++;
          else if (c === ']') depth--;
          else if (c === '"' || c === "'") k = text.indexOf(c, k + 1);
          else if (c === '>' && depth <= 0) break;
          if (k < 0) break;
        }
        if (k < 0 || k >= n) throw new EditError(T('מבנה הפרק לא נקרא (הגדרת המסמך)'));
        i = k + 1;
        continue;
      }
      const close = text[lt + 1] === '/';
      const m = /^[A-Za-z_][\w.:-]*/.exec(text.slice(lt + (close ? 2 : 1), lt + (close ? 2 : 1) + 200));
      if (!m) { i = lt + 1; continue; } // a "<" that is not a tag (only in HTML)
      const name = m[0];
      let k = lt + (close ? 2 : 1) + name.length;
      for (; k < n; k++) {
        const c = text[k];
        if (c === '"' || c === "'") {
          k = text.indexOf(c, k + 1);
          if (k < 0) throw new EditError(T('מבנה הפרק לא נקרא (ערך לא נסגר)'));
        } else if (c === '>') break;
      }
      if (k >= n) throw new EditError(T('מבנה הפרק לא נקרא (תגית לא נסגרה)'));
      const local = name.split(':').pop().toLowerCase();
      const selfClosing = !close && (text[k - 1] === '/' || (html && HTML_VOID.has(local)));
      tags.push({ close, name, local, start: lt, end: k + 1, selfClosing });
      i = k + 1;
      if (html && !close && RAW_TEXT.has(local)) {
        const endTag = text.toLowerCase().indexOf('</' + local, i);
        if (endTag < 0) throw new EditError(T('מבנה הפרק לא נקרא'));
        i = endTag;
      }
    }
    return tags;
  }

  // Where element number `ordinal` (document order) is in the text: its start tag, and the end of its content.
  function elementRange(text, ordinal, html) {
    const tags = scanTags(text, html);
    let seen = -1;
    let at = -1;
    for (let t = 0; t < tags.length; t++) {
      if (!tags[t].close && ++seen === ordinal) { at = t; break; }
    }
    if (at < 0) throw new EditError(T('הפסקה לא נמצאה במקור של הפרק'));
    const open = tags[at];
    if (open.selfClosing) return { open, contentStart: open.end, contentEnd: open.end, closeEnd: open.end };
    let depth = 0;
    for (let t = at; t < tags.length; t++) {
      const tag = tags[t];
      if (tag.close) depth--;
      else if (!tag.selfClosing) depth++;
      if (depth === 0) return { open, contentStart: open.end, contentEnd: tag.start, closeEnd: tag.end, closeName: tag.local };
    }
    throw new EditError(T('סוף הפסקה לא נמצא במקור של הפרק'));
  }

  const withoutScripts = (el) => {
    const copy = el.cloneNode(true);
    for (const s of copy.querySelectorAll('script')) s.remove();
    return copy;
  };

  // Matches the shown paragraph to the source. Throws EditError with a reason the reader can be told.
  function prepare(shown, sourceText, mediaType) {
    const xml = /xml/.test(mediaType || '');
    const srcDoc = parse(sourceText, xml);
    if (!srcDoc) throw new EditError(T('עריכה אפשרית רק בפרקים שכתובים ב־XHTML תקין'));
    const shownAll = [...shown.ownerDocument.body.querySelectorAll('*')];
    const srcAll = [...srcDoc.body.querySelectorAll('*')].filter((e) => e.localName !== 'script');
    if (shownAll.length !== srcAll.length || shownAll.some((e, i) => e.localName !== srcAll[i].localName)) {
      throw new EditError(T('הפרק המוצג אינו תואם למקור שלו'));
    }
    const idx = shownAll.indexOf(shown);
    const srcEl = srcAll[idx];
    if (!srcEl) throw new EditError(T('הפסקה לא נמצאה במקור של הפרק'));
    if (srcEl.querySelector('script')) throw new EditError(T('בפסקה יש תסריט, ולכן אי אפשר לערוך אותה'));
    if (withoutScripts(srcEl).textContent !== shown.textContent) throw new EditError(T('הטקסט המוצג אינו תואם למקור'));
    // the elements inside the paragraph, shown -> source
    const map = new Map();
    const inside = shown.querySelectorAll('*').length;
    for (let k = idx; k <= idx + inside; k++) map.set(shownAll[k], srcAll[k]);
    const ordinal = [...srcDoc.querySelectorAll('*')].indexOf(srcEl);
    const range = elementRange(sourceText, ordinal, false);
    if (range.open.local !== srcEl.localName) throw new EditError(T('הפסקה לא נמצאה במקור של הפרק'));
    return { srcDoc, srcEl, map, ordinal, range, sourceText, mediaType, before: shown.textContent };
  }

  // The paragraph's new content in the source's terms: text as typed, elements that survived the editing
  // with their source attributes, a new line break as <br/>, anything else new unwrapped to its text.
  function rebuild(target, shown, map, doc) {
    for (const child of shown.childNodes) {
      if (child.nodeType === 3) target.append(doc.createTextNode(child.data));
      else if (child.nodeType === 8) target.append(doc.createComment(child.data));
      else if (child.nodeType === 1) {
        const src = map.get(child);
        if (src) {
          const copy = src.cloneNode(false);
          rebuild(copy, child, map, doc);
          target.append(copy);
        } else if (child.localName === 'br') target.append(doc.createElementNS(XHTML, 'br'));
        else rebuild(target, child, map, doc);
      }
    }
  }

  // The content of a serialized element: after its start tag, before its end tag.
  function innerOf(serialized) {
    let k = 0;
    for (; k < serialized.length; k++) {
      const c = serialized[k];
      if (c === '"' || c === "'") k = serialized.indexOf(c, k + 1);
      else if (c === '>') break;
    }
    if (serialized[k - 1] === '/') return '';
    return serialized.slice(k + 1, serialized.lastIndexOf('</'));
  }

  // The chapter's new source text, checked. Throws EditError when the result would not be the same chapter
  // with only this paragraph changed.
  function commit(session, shown) {
    const { srcDoc, srcEl, map, ordinal, range, sourceText } = session;
    const fresh = srcEl.cloneNode(false);
    rebuild(fresh, shown, map, srcDoc);
    // A detached element is serialized without the namespaces its ancestors declare, so the serializer
    // declares them again on the elements that use them (epub:type on a note reference): those that the
    // source already has in scope are dropped.
    const inner = innerOf(new XMLSerializer().serializeToString(fresh)).replace(/\s+xmlns(?::([\w.-]+))?="([^"]*)"/g,
      (decl, prefix, uri) => (srcEl.lookupNamespaceURI(prefix || null) === uri ? '' : decl));
    let text;
    if (range.open.selfClosing) {
      const startTag = sourceText.slice(range.open.start, range.open.end).replace(/\s*\/>$/, '>');
      text = sourceText.slice(0, range.open.start) + startTag + inner + '</' + range.open.name + '>' + sourceText.slice(range.open.end);
    } else {
      text = sourceText.slice(0, range.contentStart) + inner + sourceText.slice(range.contentEnd);
    }
    verify(session, text, shown.textContent);
    return text;
  }

  // After commit: the shown paragraph made the same as the new source - what the editing made in it that the
  // source did not get (anything new but a line break, which rebuild unwrapped to its text) unwrapped here
  // too. The shown chapter and its new source then match element for element, as prepare needs for the next
  // paragraph edited in it.
  function settle(session, shown) {
    for (const el of [...shown.querySelectorAll('*')]) {
      if (!session.map.has(el) && el.localName !== 'br') el.replaceWith(...el.childNodes);
    }
  }

  function verify(session, text, expected) {
    const { srcDoc, srcEl, ordinal } = session;
    const doc = parse(text, true);
    if (!doc) throw new EditError(T('הטקסט החדש שבר את מבנה הפרק'));
    const all = [...doc.querySelectorAll('*')];
    const el = all[ordinal];
    if (!el || el.localName !== srcEl.localName) throw new EditError(T('הבדיקה נכשלה: הפסקה זזה ממקומה'));
    if (withoutScripts(el).textContent !== expected) throw new EditError(T('הבדיקה נכשלה: הטקסט שנשמר אינו הטקסט שנכתב'));
    // everything outside the paragraph: the same elements and the same text
    const outside = (d, k) => {
      const root = d.documentElement.cloneNode(true);
      const target = [root, ...root.querySelectorAll('*')][k];
      target.replaceChildren();
      return { count: root.querySelectorAll('*').length, text: root.textContent };
    };
    const a = outside(srcDoc, ordinal);
    const b = outside(doc, ordinal);
    if (a.count !== b.count || a.text !== b.text) throw new EditError(T('הבדיקה נכשלה: השינוי נגע גם מחוץ לפסקה'));
  }

  // Where the content of every element is in the text, by its number in document order: one reading of the tags.
  function allRanges(text) {
    const out = [];
    const open = [];
    for (const tag of scanTags(text, false)) {
      if (!tag.close) {
        const r = { open: tag, contentStart: tag.end, contentEnd: tag.end };
        out.push(r);
        if (!tag.selfClosing) open.push(r);
      } else {
        const r = open.pop();
        if (!r || r.open.name !== tag.name) throw new EditError(T('מבנה הפרק לא נקרא (תגית לא נסגרה)'));
        r.contentEnd = tag.start;
      }
    }
    if (open.length) throw new EditError(T('מבנה הפרק לא נקרא (תגית לא נסגרה)'));
    return out;
  }

  // Many paragraphs of a chapter changed at once (reader.js: replacing in the whole book): as prepare, commit and
  // verify, with the chapter read once and checked once, however many they are. change(paragraph) changes the
  // text of a paragraph shown, and only its text; no paragraph may be inside another. Back: the chapter's new
  // source. When anything does not match, an EditError - what was changed in `body` is the caller's to put back.
  function changeMany(body, paras, sourceText, mediaType, change) {
    const srcDoc = /xml/.test(mediaType || '') ? parse(sourceText, true) : null;
    if (!srcDoc) throw new EditError(T('עריכה אפשרית רק בפרקים שכתובים ב־XHTML תקין'));
    const shownAll = [...body.querySelectorAll('*')];
    const srcAll = [...srcDoc.body.querySelectorAll('*')].filter((e) => e.localName !== 'script');
    if (shownAll.length !== srcAll.length || shownAll.some((e, i) => e.localName !== srcAll[i].localName)) {
      throw new EditError(T('הפרק המוצג אינו תואם למקור שלו'));
    }
    const srcOf = new Map(shownAll.map((e, i) => [e, srcAll[i]]));
    const numberOf = new Map([...srcDoc.querySelectorAll('*')].map((e, i) => [e, i]));
    const ranges = allRanges(sourceText);
    if (ranges.length !== numberOf.size) throw new EditError(T('הפרק המוצג אינו תואם למקור שלו'));
    const cuts = [];
    for (const para of paras) {
      const srcEl = srcOf.get(para);
      const range = srcEl && ranges[numberOf.get(srcEl)];
      if (!range || range.open.local !== srcEl.localName) throw new EditError(T('הפסקה לא נמצאה במקור של הפרק'));
      if (range.open.selfClosing || srcEl.querySelector('script')) throw new EditError(T('בפסקה יש תסריט, ולכן אי אפשר לערוך אותה'));
      if (srcEl.textContent !== para.textContent) throw new EditError(T('הטקסט המוצג אינו תואם למקור'));
      change(para);
      const fresh = srcEl.cloneNode(false);
      rebuild(fresh, para, srcOf, srcDoc);
      const inner = innerOf(new XMLSerializer().serializeToString(fresh)).replace(/\s+xmlns(?::([\w.-]+))?="([^"]*)"/g,
        (decl, prefix, uri) => (srcEl.lookupNamespaceURI(prefix || null) === uri ? '' : decl));
      cuts.push({ number: numberOf.get(srcEl), start: range.contentStart, end: range.contentEnd, inner, expected: para.textContent });
    }
    cuts.sort((a, b) => a.start - b.start);
    if (cuts.some((c, i) => i && c.start < cuts[i - 1].end)) throw new EditError(T('הפסקאות נמצאות זו בתוך זו'));
    let text = '';
    let at = 0;
    for (const c of cuts) {
      text += sourceText.slice(at, c.start) + c.inner;
      at = c.end;
    }
    text += sourceText.slice(at);

    // the same chapter: each paragraph holds what it should, and outside them nothing changed
    const doc = parse(text, true);
    if (!doc) throw new EditError(T('הטקסט החדש שבר את מבנה הפרק'));
    const was = [...srcDoc.querySelectorAll('*')];
    const now = [...doc.querySelectorAll('*')];
    if (was.length !== now.length || was.some((e, i) => e.nodeName !== now[i].nodeName)) throw new EditError(T('הבדיקה נכשלה: מבנה הפרק השתנה'));
    for (const c of cuts) {
      if (now[c.number].textContent !== c.expected) throw new EditError(T('הבדיקה נכשלה: הטקסט שנשמר אינו הטקסט שנכתב'));
      was[c.number].replaceChildren();
      now[c.number].replaceChildren();
    }
    if (srcDoc.documentElement.outerHTML !== doc.documentElement.outerHTML) throw new EditError(T('הבדיקה נכשלה: השינוי נגע גם מחוץ לפסקאות'));
    return text;
  }

  // Taking an element out of a chapter - a picture, with its frame when the frame holds nothing else (reader.js:
  // pictureUnit). The shown element is matched to the source as a paragraph is (prepare), and the source text
  // from its start tag to the end of its end tag is cut out: every other character stays. The result is parsed
  // and compared before it may be written - the same chapter without that element and what is in it. Back: the
  // new text, and the references to pictures the element held (src, href), as the source writes them.
  function cut(shown, sourceText, mediaType) {
    const srcDoc = parse(sourceText, /xml/.test(mediaType || ''));
    if (!srcDoc) throw new EditError(T('עריכה אפשרית רק בפרקים שכתובים ב־XHTML תקין'));
    const shownAll = [...shown.ownerDocument.body.querySelectorAll('*')];
    const srcAll = [...srcDoc.body.querySelectorAll('*')].filter((e) => e.localName !== 'script');
    if (shownAll.length !== srcAll.length || shownAll.some((e, i) => e.localName !== srcAll[i].localName)) {
      throw new EditError(T('הפרק המוצג אינו תואם למקור שלו'));
    }
    const srcEl = srcAll[shownAll.indexOf(shown)];
    if (!srcEl || withoutScripts(srcEl).textContent !== shown.textContent) throw new EditError(T('התמונה לא נמצאה במקור של הפרק'));
    const ordinal = [...srcDoc.querySelectorAll('*')].indexOf(srcEl);
    const range = elementRange(sourceText, ordinal, false);
    if (range.open.local !== srcEl.localName) throw new EditError(T('התמונה לא נמצאה במקור של הפרק'));
    const text = sourceText.slice(0, range.open.start) + sourceText.slice(range.closeEnd);
    const doc = parse(text, true);
    if (!doc) throw new EditError(T('המחיקה שברה את מבנה הפרק'));
    const root = srcDoc.documentElement.cloneNode(true);
    [root, ...root.querySelectorAll('*')][ordinal].remove();
    if (doc.querySelectorAll('*').length !== root.querySelectorAll('*').length + 1 || doc.documentElement.textContent !== root.textContent) {
      throw new EditError(T('הבדיקה נכשלה: המחיקה נגעה גם במה שמסביב לתמונה'));
    }
    const refs = [srcEl, ...srcEl.querySelectorAll('*')].filter((e) => e.localName === 'img' || e.localName === 'image')
      .map((e) => e.getAttribute('src') ?? e.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? e.getAttribute('href'))
      .filter(Boolean);
    return { text, refs };
  }

  return { BLOCKS, paragraphOf, prepare, commit, settle, changeMany, cut, scanTags, elementRange, EditError };
})();
