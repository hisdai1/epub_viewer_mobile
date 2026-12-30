// The language of the interface: Hebrew, right to left, or English, left to right - one place for index.html and
// app.html. Loaded first of all in <head>: the page's language and direction are set before anything is drawn.
//
// The texts are written in Hebrew where they are used, in the pages and in the scripts, and the Hebrew text is
// the key of its English in english.js:
//   - in a script, T('הסימון נמחק'), or with values T('נמחקו {n} סימונים', { n }) - a whole sentence each time,
//     never pieces joined together, as the order of the words is another in English;
//   - in the page, as it is: english.js, the first script at the end of <body>, goes over the texts of the page and
//     over title, aria-label, placeholder and alt. A part under lang="he" stays in Hebrew (the recording for the
//     phone, which is in the Mac app alone; the name of the language itself in its button).
// check_lang.py finds a text with no English, and Hebrew left on the English screen.
//
// Which language: the one chosen in "מראה" (epv.lang). At the first start it is chosen by the device - Hebrew when
// it is one of the device's languages, otherwise English - and kept. A reader that was in use before there was a
// choice was in Hebrew, and stays so.
'use strict';
window.epvLang = (() => {
  const KEY = 'epv.lang';
  const LANGS = ['he', 'en'];
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];

  function chosen() {
    try {
      const kept = localStorage.getItem(KEY);
      if (LANGS.includes(kept)) return kept;
      let first = languages.some((l) => /^(he|iw)\b/i.test(l)) ? 'he' : 'en';
      for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i).startsWith('epv.')) first = 'he';
      localStorage.setItem(KEY, first);
      return first;
    } catch (e) {   // no storage: by the device, each time
      return languages.some((l) => /^(he|iw)\b/i.test(l)) ? 'he' : 'en';
    }
  }

  const id = chosen();
  const root = document.documentElement;
  root.lang = id;
  root.dir = id === 'he' ? 'rtl' : 'ltr';
  // Dates as the device writes them in English - 30 December or December 30; day before month where it has none.
  const locale = id === 'he' ? 'he-IL' : languages.find((l) => /^en\b/i.test(l)) || 'en-GB';

  let words = {};
  // A Hebrew name inside an English sentence is a part of its own, or the number after it moves to its other side.
  const RTL = /[\u0590-\u08ff]/;
  const isolated = (v) => (id !== 'he' && RTL.test(v) ? '\u2068' + v + '\u2069' : v);
  function T(he, values) {
    const text = id === 'he' ? he : words[he] ?? he;
    return values ? text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? isolated(String(values[k])) : m)) : text;
  }
  // a text that leaves the page - a file's name, a file - without the marks around a Hebrew name
  const bare = (text) => text.replace(/[\u2068\u2069]/g, '');

  // ---------- the page itself, in English ----------
  // The body is not shown until its texts are in English (english.js), at the latest when the page is read whole.
  const wait = document.createElement('style');
  wait.textContent = 'body { visibility: hidden }';
  if (id !== 'he') {
    document.head.append(wait);
    addEventListener('DOMContentLoaded', () => wait.remove());
  }
  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];
  const key = (text) => text.trim().replace(/\s+/g, ' ');
  function learn(english) {
    if (id === 'he') return;
    words = english;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      (n) => (n.nodeType === 1 && (n.lang === 'he' || n.localName === 'script' || n.localName === 'style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === 3) {
        const text = words[key(n.data)];
        if (text !== undefined) n.data = n.data.match(/^\s*/)[0] + text + n.data.match(/\s*$/)[0];
        continue;
      }
      for (const a of ATTRS) {
        const text = n.hasAttribute(a) ? words[key(n.getAttribute(a))] : undefined;
        if (text !== undefined) n.setAttribute(a, text);
      }
    }
    wait.remove();
  }

  return {
    id, locale, T, bare, learn,
    weekdays: id === 'he' ? ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
    // kept for the next load of the page: whoever calls it loads the page again
    choose(next) {
      if (!LANGS.includes(next)) return;
      try { localStorage.setItem(KEY, next); } catch (e) { /* no storage: by the device */ }
    },
  };
})();
window.T = window.epvLang.T;
