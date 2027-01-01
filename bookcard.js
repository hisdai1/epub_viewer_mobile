// The book card: what is known about a book, in one window - as the "i" of Readest, laid out to be read.
// At the top the cover, the title, who wrote and who translated it, its series, how far the reader is, and
// what to do: read on, set its reading status, look it up on the web, draw it a cover. Then its description, its
// subjects, and its details. Opened from the library (the "i" on a cover, or a right click) and from the reader
// (the "i" by the title).
//
// It is a modal <dialog>: the keyboard stays in it, Esc closes it, and every control has words, not only a
// picture. A bar stays at its top as it scrolls: the close button, and once the title has scrolled away,
// the title and the button to read.
'use strict';
window.epvCard = (() => {
  const $ = (id) => document.getElementById(id);
  let api = null;     // { store, sync }
  let now = null;     // { info, opts }

  const STATUS = [['', T('לפי ההתקדמות')], ['unread', T('לא נקרא')], ['finished', T('נקרא')], ['abandoned', T('בהמתנה')]];
  const STATUS_NOW = { unread: T('לא נקרא'), reading: T('בקריאה'), finished: T('נקרא'), abandoned: T('בהמתנה') };

  function statusOf(bookId) {
    const s = api.store;
    const mark = s.get('epv.status:' + bookId);
    if (mark && STATUS_NOW[mark]) return mark;
    const p = Number(s.get('epv.frac:' + bookId)) || 0;
    if (p >= 0.99) return 'finished';
    return Number(s.get('epv.read:' + bookId)) || p > 0 ? 'reading' : 'unread';
  }

  // ---------- words for values ----------
  function language(code) {
    if (!code) return '';
    try { return new Intl.DisplayNames([epvLang.locale], { type: 'language' }).of(code) || code; } catch (e) { return code; }
  }
  function day(value) {
    if (!value) return '';
    if (/^\d{4}$/.test(value)) return value;
    const d = new Date(typeof value === 'number' ? value : String(value));
    if (isNaN(d)) return String(value);
    return d.toLocaleDateString(epvLang.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function size(bytes) {
    if (!bytes) return '';
    if (bytes < 1024 * 1024) return T('{size} קילובייט', { size: Math.max(1, Math.round(bytes / 1024)) });
    return T('{size} מגה־בייט', { size: (bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '') });
  }
  const list = (xs) => (xs || []).filter(Boolean).join(', ');

  // A description may be plain text, or HTML (as calibre writes it). Only its paragraphs, lists and
  // emphasis are kept - no links, no images, no styles - and each paragraph takes its own direction.
  function description(text) {
    const out = document.createDocumentFragment();
    if (!text) return out;
    if (/<\/?[a-z][^>]*>/i.test(text)) {
      const doc = new DOMParser().parseFromString('<body>' + text + '</body>', 'text/html');
      const keep = { P: 'p', DIV: 'p', BR: 'br', B: 'strong', STRONG: 'strong', I: 'em', EM: 'em', UL: 'ul', OL: 'ol', LI: 'li', BLOCKQUOTE: 'blockquote', H1: 'p', H2: 'p', H3: 'p', H4: 'p' };
      const copy = (from, to) => {
        for (const n of from.childNodes) {
          if (n.nodeType === 3) { to.append(n.data); continue; }
          if (n.nodeType !== 1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE)$/.test(n.tagName)) continue;
          const tag = keep[n.tagName];
          if (!tag) { copy(n, to); continue; }
          const el = document.createElement(tag);
          if (['p', 'li', 'blockquote'].includes(tag)) el.dir = 'auto';
          copy(n, el);
          to.append(el);
        }
      };
      copy(doc.body, out);
      return out;
    }
    for (const para of text.split(/\n\s*\n|\r?\n/).map((x) => x.trim()).filter(Boolean)) {
      const p = document.createElement('p');
      p.dir = 'auto';
      p.textContent = para;
      out.append(p);
    }
    return out;
  }

  // ---------- what is written in the book: the personal summary ----------
  // Written by Claude from the whole text of the book, chapter by chapter - facts only (summary_rules.md):
  // its overview here (summaries.js), its chapters in contents/. Shown before the publisher's description.
  // Only a summary that came in through `summaries.py contents` - checked, sealed, with its chapters - is
  // shown; any other entry is passed over. By the book's identifier - and by its title too, when several
  // books share one identifier (one shop gave the same identifier to nine books).
  function honestOf(info) {
    // by the identifier itself: a book under a shared one is known in the reader by the identifier and its file's name
    const list = ((window.epvSummaries || {})[info.identifier || info.bookId] || []).filter((e) => e.contents && e.checked);
    if (!list?.length) return null;
    const plain = (t) => (t || '').replace(/\s+/g, ' ').trim();
    const byTitle = list.find((e) => plain(e.title) === plain(info.title));
    if (byTitle || list.length > 1) return byTitle || null;
    // one book under this identifier: it, even if its title was edited since - unless it was written for a
    // file of another name: that is another book the shop gave the same identifier, the only one summarized
    // yet ("ההר המוזר" showed the summary of "אמנות לנשמה", 11 December)
    // a copy the browser saved beside one of the same name ("X (1).epub", a book downloaded again) is the same file
    const fileName = (p) => (p || '').split(/[\\/]/).pop().replace(/ \(\d+\)(?=\.[^.]+$)/, '');
    const name = fileName(info.name || info.path);
    const written = fileName(list[0].book?.file);
    return !name || !written || written === name ? list[0] : null;
  }

  // ---------- what is written in the book, chapter by chapter ----------
  // Of a book whose summary names its contents (summaries.py contents), its chapters and what is written in
  // each: a script of its own in contents/, loaded when its card first opens - as the page loads its own
  // scripts, so from the app's kept copy too.
  const loading = {};
  function contentsOf(name) {
    if (!/^[0-9a-f]{16}$/.test(name || '')) return Promise.resolve(null);
    if (window.epvContents?.[name]) return Promise.resolve(window.epvContents[name]);
    return (loading[name] ||= new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'contents/' + name + '.js';
      s.onload = () => resolve(window.epvContents?.[name] || null);
      s.onerror = () => { delete loading[name]; s.remove(); resolve(null); };
      document.head.append(s);
    }));
  }
  const pagesText = (words) => {
    const p = Math.max(1, Math.round(words / 250));   // a printed page: about 250 words
    return p === 1 ? T('עמוד') : p === 2 ? T('שני עמודים') : T('כ־{p} עמודים', { p });
  };
  // The chapters, each under its title, as the book's table of contents nests them: a click opens what is
  // written in it; "לפרק" opens the book there. A part without text of its own (a part's title page) is a
  // title alone.
  async function showChapters(info, entry) {
    const data = entry.chapters || await contentsOf(entry.contents);
    if (now?.info !== info || now.summary !== entry || !data?.chapters?.length) return;
    const go = !!now.opts.onReadAt;
    const items = data.chapters.map((c) => {
      const li = document.createElement('li');
      li.className = 'card-ch';
      li.style.setProperty('--depth', String(Math.min(c.depth || 0, 3)));
      const head = document.createElement(c.summary ? 'summary' : 'div');
      head.className = 'card-ch-head';
      const t = Object.assign(document.createElement('span'), { className: 'card-ch-title', textContent: c.title, dir: 'auto' });
      head.append(t);
      if (c.summary && c.words) head.append(Object.assign(document.createElement('span'), { className: 'card-ch-len', textContent: pagesText(c.words) }));
      if (go && c.href) {
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'card-ch-go', textContent: T('לפרק') });
        b.dataset.href = c.href;
        if (c.find) b.dataset.find = c.find;   // a part of a long chapter: found in the book by its first words
        b.title = T('פתח את הספר בתחילת הפרק');
        head.append(b);
      }
      if (!c.summary) {
        li.classList.add('bare');
        li.append(head);
        return li;
      }
      const d = document.createElement('details');
      d.append(head, ...c.summary.split(/\n+/).filter(Boolean).map((x) => Object.assign(document.createElement('p'), { textContent: x, dir: 'auto' })));
      li.append(d);
      return li;
    });
    $('cardChapterList').replaceChildren(...items);
    const n = data.chapters.filter((c) => c.summary).length;
    $('cardChCount').textContent = n === 1 ? T('פרק אחד') : T('{n} פרקים', { n });
    $('cardChAll').textContent = T('פתח הכול');
    $('cardChapters').hidden = false;
  }

  // ---------- the reader's own tags ----------
  // Labels the reader gives a book, kept by its identifier (and in the library's folder, by sync.js); the
  // library groups by them.
  function tagsOf(bookId) {
    try { return JSON.parse(api.store.get('epv.tags:' + bookId) || '[]'); } catch (e) { return []; }
  }
  function setTags(bookId, tags) {
    const clean = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
    api.store.set('epv.tags:' + bookId, clean.length ? JSON.stringify(clean) : null);
    api.store.set('epv.tagsAt:' + bookId, String(Date.now()));
  }
  // The tag is kept in Hebrew in every language, so a book stays a favourite when the language changes; it is shown,
  // and may be typed, in the language of the interface.
  const FAVORITE = 'מועדפים';
  const tagName = (t) => (t === FAVORITE ? T('מועדפים') : t);
  function toggleFavorite(bookId, lib) {
    const tags = tagsOf(bookId);
    setTags(bookId, tags.includes(FAVORITE) ? tags.filter(t => t !== FAVORITE) : [...tags, FAVORITE]);
    api.sync.push(lib, bookId);
  }
  function favoriteButton(button, id) {
    const active = tagsOf(id).includes(FAVORITE);
    button.setAttribute('aria-pressed', String(active));
    button.querySelector('span').textContent = active ? T('הסרה מהמועדפים') : T('הוספה למועדפים');
  }
  function allTags() {
    const all = new Set();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith('epv.tags:')) { try { JSON.parse(localStorage.getItem(k)).forEach((t) => all.add(t)); } catch (e) { /* not a list */ } }
    }
    return [...all].sort((a, b) => a.localeCompare(b, epvLang.id));
  }
  function readingTime(seconds) {
    const m = Math.round((seconds || 0) / 60);
    if (!m) return '';
    if (m < 60) return m === 1 ? T('דקה') : T('{m} דקות', { m });
    const h = Math.floor(m / 60);
    const rest = m % 60;
    const hours = h === 1 ? T('שעה') : h === 2 ? T('שעתיים') : T('{h} שעות', { h });
    const minutes = rest === 1 ? T('דקה') : T('{m} דקות', { m: rest });
    return rest ? T('{hours} ו־{minutes}', { hours, minutes }) : hours;
  }

  // ---------- a cover and details from the web ----------
  // Open Library, and Google Books while its free share lasts, are asked by the book's title and author -
  // and for a book translated by claude_translate also by its original title, which its description gives
  // ("המקור: …"). Each answer offers its cover, and to fill in the details the book lacks (only those).
  const LANG3 = { eng: 'en', heb: 'he', fre: 'fr', ger: 'de', spa: 'es', ita: 'it', rus: 'ru', por: 'pt', dut: 'nl' };
  async function lookup(info) {
    const author = info.authors?.[0] || '';
    const queries = [{ title: info.title, author }];
    const original = /המקור:\s*([^,\n]+?)(?:,\s*\d{4}|\.\s|$)/.exec(info.description || '')?.[1]?.trim();
    if (original && /[a-z]/i.test(original)) queries.push({ title: original, author: '' });
    const out = [];
    const seen = new Set();
    const add = (c) => {
      const key = (c.title + '|' + (c.authors || []).join()).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(c);
    };
    for (const q of queries) {
      try {
        const url = 'https://openlibrary.org/search.json?limit=5&fields=key,title,author_name,first_publish_year,publisher,cover_i,subject,language'
          + '&title=' + encodeURIComponent(q.title) + (q.author ? '&author=' + encodeURIComponent(q.author) : '');
        const data = await (await fetch(url)).json();
        for (const d of data.docs || []) {
          add({
            from: 'Open Library', key: d.key, title: d.title, authors: d.author_name || [], year: d.first_publish_year ? String(d.first_publish_year) : '',
            publisher: d.publisher?.[0] || '', subjects: (d.subject || []).slice(0, 8), language: LANG3[d.language?.[0]] || '',
            cover: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg?default=false' : null,
            thumb: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-M.jpg' : null,
          });
        }
      } catch (e) { /* not answered: the next */ }
      try {
        const g = 'https://www.googleapis.com/books/v1/volumes?maxResults=5&q=' + encodeURIComponent('intitle:' + q.title + (q.author ? ' inauthor:' + q.author : ''));
        const res = await fetch(g);
        if (res.ok) {
          for (const it of (await res.json()).items || []) {
            const v = it.volumeInfo || {};
            const img = (v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail || '').replace(/^http:/, 'https:');
            add({
              from: 'Google Books', title: v.title || '', authors: v.authors || [], year: (v.publishedDate || '').slice(0, 4), published: v.publishedDate || '',
              publisher: v.publisher || '', description: v.description || '', subjects: v.categories || [], language: v.language || '',
              cover: img || null, thumb: img || null,
            });
          }
        }
      } catch (e) { /* its share is used up, or no answer */ }
    }
    return out.slice(0, 8);
  }
  async function showLookup() {
    const { info } = now;
    $('cardLookupSec').hidden = false;
    $('cardLookupStatus').textContent = T('מחפש את „{title}”…', { title: info.title });
    $('cardCandidates').replaceChildren();
    $('cardLookupSec').scrollIntoView({ block: 'nearest' });
    const found = await lookup(info);
    if (now?.info !== info) return;
    $('cardLookupStatus').textContent = found.length ? T('נמצאו {n}. כריכה, או השלמת הפרטים החסרים בלבד:', { n: found.length }) : T('לא נמצא ספר כזה במאגרים.');
    $('cardCandidates').replaceChildren(...found.map((c, i) => {
      const row = document.createElement('div');
      row.className = 'cand';
      const img = document.createElement('img');
      img.className = 'cand-cover';
      img.alt = '';
      if (c.thumb) img.src = c.thumb;
      const text = document.createElement('div');
      const t = document.createElement('div');
      t.className = 'cand-title';
      t.dir = 'auto';
      t.textContent = c.title;
      const m = document.createElement('div');
      m.className = 'cand-meta';
      m.dir = 'auto';
      m.textContent = [list(c.authors), c.year, c.publisher, c.from].filter(Boolean).join(' · ');
      const d = document.createElement('div');
      d.className = 'cand-desc';
      d.dir = 'auto';
      d.textContent = (c.description || '').replace(/<[^>]+>/g, ' ');
      const acts = document.createElement('div');
      acts.className = 'cand-acts';
      if (c.cover && now.opts.onSaveCover) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.dataset.cand = String(i);
        b.dataset.act = 'cover';
        b.textContent = T('השתמש בכריכה');
        acts.append(b);
      }
      if (now.opts.onSave) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.dataset.cand = String(i);
        b.dataset.act = 'details';
        b.textContent = T('השלם פרטים חסרים');
        acts.append(b);
      }
      text.append(t, m, d, acts);
      row.append(img, text);
      return row;
    }));
    now.found = found;
  }
  // the details the book lacks, from an answer: only empty ones are filled
  async function fillMissing(c) {
    const info = now.info;
    let description = c.description || '';
    if (!description && c.key) {
      try {
        const w = await (await fetch('https://openlibrary.org' + c.key + '.json')).json();
        description = typeof w.description === 'string' ? w.description : w.description?.value || '';
      } catch (e) { /* none */ }
    }
    const edits = {};
    if (!info.description && description) edits.description = description;
    if (!info.publisher && c.publisher) edits.publisher = c.publisher;
    if (!info.published && (c.published || c.year)) edits.published = c.published || c.year;
    if (!info.subjects?.length && c.subjects?.length) edits.subjects = c.subjects;
    if (!info.language && c.language) edits.language = c.language;
    return edits;
  }

  // ---------- a drawn cover (coverart.js) ----------
  // Every style, small, with the book's own title and author; the one chosen big, in a color of its family (at
  // first the one its title chooses). "שמור בספר" puts it into the book as a cover from the web is put: a picture
  // of its own, marked as the cover - the pages of the book, a book of page pictures too, stay as they are.
  // A series (in a library: opts.artSeries): its name and a number name the book and its cover ("עצים 02"), and
  // every book of it is drawn the same - style, color and drawing; the book is written into the series with its
  // number. A book with no cover is offered the series last drawn in its library, with the number after the last:
  // going on with a series is one click.
  const ART_BASE = 300;   // the width every cover is laid out at, then made smaller: a small one looks as the big one
  const ART_ORDER = ['classic', 'love', 'thought', 'practical', 'plain'];
  const seriesOn = () => !!(now.opts.artSeries && now.art.series);
  function artWords() {
    const { info } = now;
    const author = (info.authors || []).join(', ');
    if (seriesOn()) return { title: epvCoverArt.seriesTitle(now.art.series, now.art.number), subtitle: '', author };
    return { ...epvCoverArt.words(info.title || '', info.subtitle || ''), author };
  }
  const artSeed = () => (seriesOn() ? now.art.series : undefined);   // a series: one drawing for all its books
  // a family's color: the one chosen, else the one its title (or its series) chooses - always written out, so
  // that the books of a series, of other titles, have one color
  const colorFor = (fam) => (fam === now.art.fam && now.art.color != null ? now.art.color : epvCoverArt.parse(fam, artSeed() ?? artWords().title).color);
  const styleOf = (fam, emblem) => fam + ':' + emblem + ':' + colorFor(fam);
  const artStyle = () => styleOf(now.art.fam, now.art.emblem);
  // a cover drawn into a box of the card, at the box's width - drawn again only when it would look otherwise
  function artInto(box, style) {
    const words = artWords();
    const key = style + '|' + words.title + '|' + words.subtitle + '|' + (artSeed() ?? '');
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.dataset.style = style;
    const root = epvCoverArt.cover({ ...words, style, seed: artSeed(), width: ART_BASE });
    const hold = document.createElement('div');
    hold.className = 'art-scale';
    hold.style.transform = 'scale(' + box.clientWidth / ART_BASE + ')';
    hold.append(root);
    box.replaceChildren(hold);
    epvCoverArt.fit(root);
  }
  function showArt() {
    const F = epvCoverArt.FAMILIES;
    const { opts } = now;
    $('cardArtSec').hidden = false;
    $('cardArt').setAttribute('aria-expanded', 'true');
    $('cardArtWarn').hidden = !now.info.generated;
    $('cardArtStyles').replaceChildren(...ART_ORDER.map((fam) => {
      const row = document.createElement('div');
      row.className = 'art-family';
      const label = document.createElement('span');
      label.className = 'view-label';
      label.textContent = F[fam].label;
      const thumbs = document.createElement('div');
      thumbs.className = 'art-row';
      thumbs.append(...F[fam].emblems.map(([emblem, name]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'art-thumb';
        b.dataset.fam = fam;
        b.dataset.emblem = emblem;
        b.title = fam === 'plain' ? name : F[fam].label + ' · ' + name;
        b.setAttribute('aria-label', b.title);
        return b;
      }));
      row.append(label, thumbs);
      return row;
    }));
    // the series: the one offered (to go on with), else none
    const offer = opts.artSeries?.suggest() || null;
    now.art = { fam: ART_ORDER[0], emblem: F[ART_ORDER[0]].emblems[0][0], color: null, series: offer?.name || '', number: offer?.number || 1, numAuto: true };
    if (offer?.style) adoptStyle(offer.style);
    $('cardArtSeriesRow').hidden = !opts.artSeries;
    $('cardArtSeries').value = now.art.series;
    $('cardArtNum').value = String(now.art.number);
    $('cardArtSeriesList').replaceChildren(...(opts.artSeries?.names() || []).map((n) => Object.assign(document.createElement('option'), { value: n })));
    pickArt();
    $('cardArtSec').scrollIntoView({ block: 'nearest' });
    // the fonts of the covers, once the browser has them: the titles fitted again
    const info = now.info;
    document.fonts.ready.then(() => {
      if (now?.info === info) for (const r of $('cardArtSec').querySelectorAll('.epv-art')) epvCoverArt.fit(r);
    });
  }
  // a style written out (a series'), chosen: its family, emblem and color
  function adoptStyle(style) {
    try {
      const { fam, emblem, color } = epvCoverArt.parse(style, '');
      Object.assign(now.art, { fam, emblem: epvCoverArt.FAMILIES[fam].emblems.some(([e]) => e === emblem) ? emblem : epvCoverArt.FAMILIES[fam].emblems[0][0], color });
    } catch (e) { /* a style this reader does not know: the first */ }
  }
  // the style chosen: pressed among the small ones (its family's in the color chosen), its family's colors, and big
  function pickArt() {
    const { fam, emblem } = now.art;
    const F = epvCoverArt.FAMILIES[fam];
    const color = colorFor(fam);
    for (const b of $('cardArtStyles').querySelectorAll('.art-thumb')) {
      b.setAttribute('aria-pressed', String(b.dataset.fam === fam && b.dataset.emblem === emblem));
      artInto(b, styleOf(b.dataset.fam, b.dataset.emblem));
    }
    $('cardArtColors').replaceChildren(...F.colors.map((c, i) => {
      const s = document.createElement('button');
      s.type = 'button';
      s.className = 'art-swatch';
      s.dataset.color = String(i);
      s.style.background = c[F.swatch];
      s.setAttribute('aria-label', T('צבע {i}', { i: i + 1 }));
      s.setAttribute('aria-pressed', String(i === color));
      return s;
    }));
    artInto($('cardArtPreview'), artStyle());
    $('cardArtNum').disabled = !now.art.series;
    $('cardArtSeriesNote').hidden = !seriesOn();
    if (seriesOn()) {
      $('cardArtSeriesNote').textContent = T('על הכריכה ובשם הספר: „{title}”, ספר {number} בסדרה „{series}”.', { title: artWords().title, number: now.art.number, series: now.art.series });
    }
  }
  let artTimer = 0;
  const artSoon = () => {   // while typing: drawn once the typing stops
    clearTimeout(artTimer);
    artTimer = setTimeout(() => { if (now?.art && !$('cardArtSec').hidden) pickArt(); }, 150);
  };
  function hideArt() {
    clearTimeout(artTimer);
    $('cardArtSec').hidden = true;
    $('cardArt').setAttribute('aria-expanded', 'false');
    $('cardArtStyles').replaceChildren();
    $('cardArtColors').replaceChildren();
    $('cardArtPreview').replaceChildren();
    delete $('cardArtPreview').dataset.key;
  }

  function showSummary(info, honest) {
    now.summary = honest;
    $('cardHonest').hidden = !honest;
    $('cardHonestText').replaceChildren(...(honest
      ? honest.summary.split(/\n+/).filter(Boolean).map((t) => Object.assign(document.createElement('p'), { textContent: t, dir: 'auto' }))
      : []));
    $('cardAboutTitle').textContent = honest ? T('התקציר שבספר') : T('תקציר');
    $('cardChapters').hidden = true;
    $('cardChapterList').replaceChildren();
    if (honest) showChapters(info, honest);
  }

  // Read a short passage from the selected EPUB only. Never insert book markup, advance
  // the reader, or let a delayed result from the previous book replace the new card.
  async function showSample(card) {
    const box = $('cardSample');
    box.hidden = true;
    const paragraph = box.querySelector('p');
    paragraph.textContent = '';
    if (!card.opts.sampleBook || document.body.classList.contains('discreet')) return;
    const book = await card.opts.sampleBook();
    if (!book || book.pdf) return;
    for (const section of book.sections.slice(0, 6)) {
      if (card !== now || !$('bookCard').open) return;
      if (!section.createDocument || section.linear === 'no') continue;
      const doc = await section.createDocument();
      if (card !== now || !$('bookCard').open) return;
      for (const p of doc.querySelectorAll('body p')) {
        if (p.closest('nav, aside, [hidden], [aria-hidden="true"]') || p.querySelector('script, style')) continue;
        const text = p.textContent.replace(/\s+/g, ' ').trim();
        if (text.length < 50) continue;
        paragraph.textContent = text.length <= 210 ? text : text.slice(0, 210).replace(/\s+\S*$/, '') + '…';
        box.hidden = false;
        return;
      }
    }
  }

  // ---------- the card ----------
  function render() {
    const { info, opts } = now;
    const s = api.store;
    $('cardTitle').textContent = info.title || T('ללא שם');
    $('cardTopTitle').textContent = info.title || T('ללא שם');
    $('cardSubtitle').textContent = info.subtitle || '';
    $('cardSubtitle').hidden = !info.subtitle;
    const by = [];
    if (info.authors?.length) by.push(list(info.authors));
    if (info.translators?.length) by.push(T('תרגום: {list}', { list: list(info.translators) }));
    $('cardBy').textContent = by.join(' · ');
    $('cardBy').hidden = !by.length;
    $('cardSeries').textContent = !info.series ? '' : info.seriesIndex != null ? T('סדרה: {series} · כרך {n}', { series: info.series, n: info.seriesIndex })
      : T('סדרה: {series}', { series: info.series });
    $('cardSeries').hidden = !info.series;

    // the cover, or one drawn from the title
    const cover = $('cardCover');
    cover.replaceChildren();
    cover.classList.toggle('drawn', !info.cover);
    if (info.cover) {
      const img = document.createElement('img');
      img.src = info.cover;
      img.alt = info.title ? T('הכריכה של {title}', { title: info.title }) : T('הכריכה של הספר');
      cover.append(img);
    } else {
      let h = 0;
      for (const ch of info.title || '') h = (h * 31 + ch.charCodeAt(0)) % 360;
      cover.style.setProperty('--hue', String(h));
      const t = document.createElement('span');
      t.textContent = info.title || '';
      cover.append(t);
    }

    // how far, and when
    const frac = Number(s.get('epv.frac:' + info.bookId)) || 0;
    const read = Number(s.get('epv.read:' + info.bookId)) || 0;
    const st = statusOf(info.bookId);
    $('cardBar').style.setProperty('--f', String(frac));
    const marks = (() => { try { return JSON.parse(s.get('epv.marks:' + info.bookId) || '[]').length; } catch (e) { return 0; } })();
    $('cardProgress').textContent = [
      STATUS_NOW[st] + (frac > 0 && st !== 'finished' ? ' · ' + Math.round(frac * 100) + '%' : ''),
      read ? T('נקרא לאחרונה {day}', { day: day(read) }) : '',
      marks ? (marks === 1 ? T('סימון אחד') : T('{marks} סימונים', { marks })) : '',
    ].filter(Boolean).join(' · ');
    $('cardRead').hidden = !opts.onRead;
    $('cardTopRead').hidden = !opts.onRead;
    $('cardEditBtn').hidden = !opts.onSave;
    $('cardEditBtn').setAttribute('aria-pressed', 'false');
    $('cardLookup').hidden = !opts.onSave;
    $('cardLookupSec').hidden = true;
    $('cardArt').hidden = !opts.onSaveCover;
    window.epvRecord?.card(info, opts.recordOf);   // "הקלטה לטלפון" (record_book.js: only in the Mac app)
    $('cardDelete').hidden = !opts.onDelete;
    $('cardDelete').textContent = opts.deleteWords || T('מחק…');
    hideArt();
    $('bookCard').classList.remove('editing');
    $('cardForm').hidden = true;

    // the reader's own tags
    const tags = tagsOf(info.bookId);
    favoriteButton($('cardFavorite'), info.bookId);
    $('cardTagList').replaceChildren(...tags.map((t) => {
      const c = document.createElement('span');
      c.className = 'chip tag';
      c.append(tagName(t));
      const x = document.createElement('button');
      x.type = 'button';
      x.dataset.tag = t;
      x.textContent = '×';
      x.setAttribute('aria-label', T('הסר את התגית {t}', { t: tagName(t) }));
      c.append(x);
      return c;
    }));
    $('cardTagSuggest').replaceChildren(...allTags().filter((t) => !tags.includes(t)).map((t) => {
      const o = document.createElement('option');
      o.value = tagName(t);
      return o;
    }));
    $('cardRead').textContent = frac > 0 && st !== 'finished' ? T('המשך לקרוא') : T('קרא');
    $('cardTopRead').textContent = $('cardRead').textContent;
    const mark = s.get('epv.status:' + info.bookId) || '';
    $('cardStatus').replaceChildren(...STATUS.map(([value, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.status = value;
      b.textContent = label;
      b.setAttribute('aria-pressed', String(value === mark));
      return b;
    }));

    // the personal summary, before the description: what is written in the book, and in each chapter
    showSummary(info, now.embedded || honestOf(info));

    // the description, whole: only one of more than LONG lines - a rare thing - is cut, with "הצג עוד"
    // (a book's description is mostly a few hundred letters, a dozen lines)
    const desc = description(info.description);
    $('cardAbout').hidden = !desc.childNodes.length;
    $('cardDesc').replaceChildren(desc);
    $('cardDesc').classList.remove('short');
    $('cardMore').hidden = true;
    requestAnimationFrame(() => {
      const line = parseFloat(getComputedStyle($('cardDesc')).lineHeight) || 27;
      const long = $('cardDesc').scrollHeight > LONG * line;
      $('cardMore').hidden = !long;
      $('cardDesc').classList.toggle('short', long);
    });
    $('cardMore').textContent = T('הצג עוד');

    // subjects
    $('cardSubjects').hidden = !info.subjects?.length;
    $('cardChips').replaceChildren(...(info.subjects || []).map((x) => {
      const c = document.createElement('span');
      c.className = 'chip';
      c.textContent = x;
      return c;
    }));

    // details: only what is known
    const rows = [
      [T('יצא לאור'), day(info.published)],
      [T('הוצאה'), info.publisher],
      [T('שפה'), language(info.language)],
      [T('נוסף לספרייה'), info.added ? day(info.added) : ''],
      [T('זמן קריאה בספר'), readingTime(api.sync?.timeOf ? api.sync.timeOf(info.bookId) : Number(s.get('epv.time:' + info.bookId)))],
      [T('סוג'), info.kind === 'folder' ? T('ספר ששמור כתיקייה (EPUB)') : info.kind === 'pdf' ? T('קובץ PDF') : T('קובץ EPUB')],
      [T('עמודים'), info.kind === 'pdf' && info.pages ? String(info.pages) : ''],
      [T('גודל'), size(info.size)],
      [info.path ? T('מיקום בספרייה') : T('קובץ'), info.path || info.name],
      [T('נבנה ב'), info.generated ? T('פרוייקט התרגום-לוח הבקרה') : ''],
      [T('מזהה'), info.identifier],
    ].filter(([, v]) => v);
    $('cardDetails').replaceChildren(...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.dir = 'auto';
      dd.textContent = v;
      if (k === T('מזהה')) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'card-copy';
        b.textContent = T('העתק');
        b.addEventListener('click', () => navigator.clipboard.writeText(v).then(() => { b.textContent = T('הועתק'); }));
        dd.append(' ', b);
      }
      return [dt, dd];
    }));
    requestAnimationFrame(stuck);
  }

  // The bar at the top: once the title has scrolled away under it, it shows the title and the button to read
  function stuck() {
    const d = $('bookCard');
    const t = $('cardTitle');
    $('cardTopbar').classList.toggle('stuck', d.scrollTop > t.offsetTop + t.offsetHeight - $('cardTopbar').offsetHeight);
  }
  const LONG = 30;   // lines of a description shown whole; one longer is cut to 18 (index.html: #cardDesc.short)
  function open(info, opts = {}) {
    const card = { info, opts };
    now = card;
    const d = $('bookCard');
    // The installed app keeps summaries.js from its last update. Read only the selected
    // book, without blocking the card or adding untrusted entries to the global index.
    if (opts.readSummary) opts.readSummary().then((entry) => {
      if (!entry || now !== card || !d.open) return;
      card.embedded = entry;
      showSummary(card.info, entry);
    }).catch(() => {});   // a shelf can be shown while its folder is offline
    $('cardManage').open = $('cardDetailsSec').open = false;
    d.scrollTop = 0;   // another book: from its top
    $('cardTopbar').classList.remove('stuck');   // its small title and button not in the way of the first focus
    render();
    // the browser puts the focus on the first button - with a ring only when the card was opened by keyboard
    if (!d.open) d.showModal();
    showSample(card).catch(() => {});   // unavailable or image-only book: keep the metadata
  }

  function init(a) {
    api = a;
    $('cardSample').querySelector('h3').textContent = T('מתוך הספר');
    $('cardLake').title = $('cardLake').querySelector('span').textContent = T('מסע אל עולם הספרים');
    $('cardLake').addEventListener('click', () => epvWorld.openLake($('cardLake')));
    $('cardDetailsSec').querySelector('summary').textContent = T('מידע נוסף ותגיות');
    $('cardManage').querySelector('summary').textContent = T('ניהול הספר');
    $('cardClose').addEventListener('click', () => $('bookCard').close());
    // a click on the dim backdrop closes it, as Esc does
    $('bookCard').addEventListener('click', (e) => { if (e.target === $('bookCard')) $('bookCard').close(); });
    $('cardMore').addEventListener('click', () => {
      const short = $('cardDesc').classList.toggle('short');
      $('cardMore').textContent = short ? T('הצג עוד') : T('הצג פחות');
    });
    const read = () => {
      const run = now?.opts.onRead;
      $('bookCard').close();
      run?.();
    };
    $('cardRead').addEventListener('click', read);
    $('cardWorld').addEventListener('click', () => { if (now) epvWorld.open(now.info, $('cardWorld'), now.summary); });
    $('cardTopRead').addEventListener('click', read);
    // the book deleted (library.js: deleteBook), asked first: once it is gone, its card closes
    $('cardDelete').addEventListener('click', async () => {
      const run = now?.opts.onDelete;
      if (run && (await run())) $('bookCard').close();
    });
    $('bookCard').addEventListener('scroll', stuck, { passive: true });
    // the chapters: "לפרק" opens the book there (and does not open or close the chapter); "פתח הכול" opens
    // what is written in every chapter, and closes them again
    $('cardChapterList').addEventListener('click', (e) => {
      const b = e.target.closest('.card-ch-go');
      if (!b) return;
      e.preventDefault();
      const run = now?.opts.onReadAt;
      $('bookCard').close();
      run?.(b.dataset.href, b.dataset.find);
    });
    $('cardChAll').addEventListener('click', () => {
      const all = [...$('cardChapterList').querySelectorAll('details')];
      const open = all.some((d) => !d.open);
      all.forEach((d) => { d.open = open; });
      $('cardChAll').textContent = open ? T('סגור הכול') : T('פתח הכול');
    });
    $('cardWeb').addEventListener('click', () => {
      const { info } = now;
      const q = [info.title, ...(info.authors || []).slice(0, 1)].filter(Boolean).join(' ');
      window.open('https://www.google.com/search?q=' + encodeURIComponent(q), '_blank', 'noopener');
    });
    $('cardFavorite').addEventListener('click', () => {
      if (!now) return;
      toggleFavorite(now.info.bookId, now.opts.syncLib);
      render();
      now.opts.onChange?.();
    });
    // tags: Enter adds, × takes off
    $('cardTagInput').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key !== 'Enter' || !now) return;
      e.preventDefault();
      const t = $('cardTagInput').value.trim();
      if (!t) return;
      setTags(now.info.bookId, [...tagsOf(now.info.bookId), t === tagName(FAVORITE) ? FAVORITE : t]);
      $('cardTagInput').value = '';
      api.sync.push(now.opts.syncLib, now.info.bookId);
      render();
      now.opts.onChange?.();
      $('cardTagInput').focus();
    });
    $('cardTagList').addEventListener('click', (e) => {
      const x = e.target.closest('button[data-tag]');
      if (!x || !now) return;
      setTags(now.info.bookId, tagsOf(now.info.bookId).filter((t) => t !== x.dataset.tag));
      api.sync.push(now.opts.syncLib, now.info.bookId);
      render();
      now.opts.onChange?.();
    });

    // editing the details: a form in place of the description and the details. The button stands pressed
    // while the form is open, and a second click closes it, as "ביטול" does.
    $('cardEditBtn').addEventListener('click', () => {
      if ($('bookCard').classList.contains('editing')) { render(); return; }
      const { info } = now;
      const f = $('cardForm').elements;
      f.title.value = info.title || '';
      f.subtitle.value = info.subtitle || '';
      f.authors.value = (info.authors || []).join(', ');
      f.series.value = info.series || '';
      f.seriesIndex.value = info.seriesIndex ?? '';
      f.publisher.value = info.publisher || '';
      f.published.value = info.published || '';
      f.language.value = info.language || '';
      f.subjects.value = (info.subjects || []).join(', ');
      f.description.value = info.description || '';
      $('cardFormWarn').hidden = !info.generated;
      $('cardForm').hidden = false;
      $('bookCard').classList.add('editing');
      $('cardEditBtn').setAttribute('aria-pressed', 'true');
      f.title.focus({ preventScroll: true });
      $('cardForm').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    $('cardFormCancel').addEventListener('click', () => render());
    $('cardForm').addEventListener('keydown', (e) => e.stopPropagation());
    $('cardForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = $('cardForm').elements;
      const split = (v) => v.split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean);
      const edits = {
        title: f.title.value.trim(),
        subtitle: f.subtitle.value.trim(),
        authors: split(f.authors.value),
        series: f.series.value.trim(),
        seriesIndex: f.seriesIndex.value.trim(),
        publisher: f.publisher.value.trim(),
        published: f.published.value.trim(),
        language: f.language.value.trim(),
        subjects: split(f.subjects.value),
        description: f.description.value.trim(),
      };
      const submit = $('cardForm').querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        const info = await now.opts.onSave(edits);
        now.info = { ...now.info, ...info };
        render();
        api.toast?.(T('הפרטים נשמרו בספר'));
      } catch (err) {
        console.error(err);
        api.toast?.(T('הפרטים לא נשמרו: {err}', { err: (err && err.message) || err }), 'error');
      } finally {
        submit.disabled = false;
      }
    });

    $('cardLookup').addEventListener('click', () => showLookup());
    // a drawn cover: the button opens the styles, and a second click closes them
    $('cardArt').addEventListener('click', () => ($('cardArtSec').hidden ? showArt() : hideArt()));
    $('cardArtStyles').addEventListener('click', (e) => {
      const b = e.target.closest('.art-thumb');
      if (!b || !now?.art) return;
      const same = b.dataset.fam === now.art.fam;   // in the same family the color chosen stays
      Object.assign(now.art, { fam: b.dataset.fam, emblem: b.dataset.emblem, color: same ? now.art.color : null });   // the series stays
      pickArt();
    });
    $('cardArtColors').addEventListener('click', (e) => {
      const s = e.target.closest('.art-swatch');
      if (!s || !now?.art) return;
      now.art.color = Number(s.dataset.color);
      pickArt();
    });
    // the series: a name known in the library brings its style and the number after its last; a number typed stays
    $('cardArtSeries').addEventListener('input', () => {
      now.art.series = $('cardArtSeries').value.replace(/\s+/g, ' ').trim();
      const known = now.art.series ? now.opts.artSeries?.of(now.art.series) : null;
      if (known?.style) adoptStyle(known.style);
      if (now.art.numAuto) {
        now.art.number = known?.next || 1;
        $('cardArtNum').value = String(now.art.number);
      }
      artSoon();
    });
    $('cardArtNum').addEventListener('input', () => {
      now.art.numAuto = false;
      now.art.number = Math.max(1, parseInt($('cardArtNum').value, 10) || 1);
      artSoon();
    });
    for (const id of ['cardArtSeries', 'cardArtNum']) $(id).addEventListener('keydown', (e) => e.stopPropagation());
    $('cardArtSave').addEventListener('click', async () => {
      const b = $('cardArtSave');
      b.disabled = true;
      try {
        clearTimeout(artTimer);
        pickArt();   // what was typed last, drawn
        const words = artWords();
        const style = artStyle();
        const blob = await epvCoverArt.picture({ ...words, style, seed: artSeed() });
        const edits = seriesOn() ? { title: words.title, series: now.art.series, seriesIndex: now.art.number } : undefined;
        const info = await now.opts.onSaveCover(blob, { style, edits });
        now.info = { ...now.info, ...info };
        render();
        api.toast?.(T('הכריכה המצוירת נשמרה בספר'));
      } catch (err) {
        console.error(err);
        api.toast?.(T('הכריכה לא נשמרה: {err}', { err: (err && err.message) || err }), 'error');
      } finally {
        b.disabled = false;
      }
    });
    $('cardCandidates').addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b || !now?.found) return;
      const c = now.found[Number(b.dataset.cand)];
      b.disabled = true;
      try {
        if (b.dataset.act === 'cover') {
          const res = await fetch(c.cover);
          const blob = await res.blob();
          if (!res.ok || !/^image\//.test(blob.type) || blob.size < 200) throw new Error(T('הכריכה לא הורדה'));
          const info = await now.opts.onSaveCover(blob);
          now.info = { ...now.info, ...info };
          render();
          api.toast?.(T('הכריכה נשמרה בספר'));
        } else {
          const edits = await fillMissing(c);
          if (!Object.keys(edits).length) { api.toast?.(T('אין פרטים חסרים שאפשר להשלים מכאן')); b.disabled = false; return; }
          const info = await now.opts.onSave(edits);
          now.info = { ...now.info, ...info };
          render();
          api.toast?.(T('הושלמו: {names}', { names: Object.keys(edits).map((k) => ({ description: T('תקציר'), publisher: T('הוצאה'), published: T('שנת ההוצאה'), subjects: T('נושאים'), language: T('שפה') })[k]).join(', ') }));
        }
      } catch (err) {
        console.error(err);
        api.toast?.(T('לא נשמר: {err}', { err: (err && err.message) || err }), 'error');
        b.disabled = false;
      }
    });

    $('cardStatus').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !now) return;
      const { info, opts } = now;
      api.store.set('epv.status:' + info.bookId, b.dataset.status || null);
      api.store.set('epv.statusAt:' + info.bookId, String(Date.now()));
      api.sync.push(opts.syncLib, info.bookId);
      render();
      opts.onChange?.();
    });
  }

  return { init, open, description, tagsOf, allTags, FAVORITE, tagName, toggleFavorite, favoriteButton, readingTime, honestOf, contentsOf, get isOpen() { return $('bookCard').open; } };
})();
