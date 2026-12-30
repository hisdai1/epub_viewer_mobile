// Editing the pages of a book of fixed pages (comics, scans, books of pictures), where text cannot be marked
// and edited: pages taken out, and put in another order - from the file menu ("עריכת עמודים…").
//
// The window shows the book's pages as small pictures, in order. A click chooses a page; ⌘ (or ctrl) adds
// one, Shift a run of them. "מחק" (or Delete) takes the chosen pages out; "מוקדם יותר" and "מאוחר יותר" move
// them a place; a drag puts them anywhere; "בטל" (⌘Z) undoes the last step. Nothing is written until "שמור
// בספר".
//
// Saving writes only what changed, as the rest of the reader does: in the package file - the spine in its
// new order, the files taken out off the manifest, the cover moved to the picture of the new first page when
// its own picture went; in the contents (nav, and the old NCX) - an entry of a page taken out points at the
// page that took its place (the next one kept), the page list follows the new order (numbered again when it
// was numbered 1, 2, 3...). The pages taken out leave the book, with the pictures no page left shows. Every
// other character of every file, and every other file of the book, stays as it was.
'use strict';
window.epvPages = (() => {
  let api = null;
  const $ = (id) => document.getElementById(id);

  // ---------- paths in the book ----------
  const enc = (path) => path.split('/').map(encodeURIComponent).join('/');
  const dec = (path) => path.split('/').map((s) => { try { return decodeURIComponent(s); } catch (e) { return s; } }).join('/');
  const external = (href) => /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//');
  // the file a reference in the file `base` points at, without its fragment
  function resolve(base, href) {
    const url = new URL(href, 'http://book/' + enc(base));
    return dec(url.pathname.slice(1));
  }
  // a reference from the file `from` to the file `to`
  function relative(from, to) {
    const a = from.split('/').slice(0, -1);
    const b = to.split('/');
    let k = 0;
    while (k < a.length && k < b.length - 1 && a[k] === b[k]) k++;
    return encodeURI([...a.slice(k).map(() => '..'), ...b.slice(k)].join('/'));
  }
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const attrOf = (tag, name) => tag.match(new RegExp('\\s' + escRe(name) + '\\s*=\\s*(["\'])(.*?)\\1', 's'))?.[2] ?? null;

  // ---------- the book's package: its files, its spine, its contents ----------
  async function readPackage(source) {
    const container = await source.loadText('META-INF/container.xml');
    const opfPath = dec(container?.match(/full-path\s*=\s*(["'])(.*?)\1/)?.[2] || '');
    const opf = opfPath ? await source.loadText(opfPath) : null;
    if (!opf) throw new Error(T('קובץ ההגדרות של הספר לא נמצא'));
    const doc = new DOMParser().parseFromString(opf, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error(T('קובץ ההגדרות של הספר לא נקרא'));
    const items = new Map();
    for (const el of doc.getElementsByTagNameNS('*', 'item')) {
      const id = el.getAttribute('id');
      const href = el.getAttribute('href');
      if (!id || !href) continue;
      items.set(id, { id, path: resolve(opfPath, href), type: el.getAttribute('media-type') || '',
        properties: (el.getAttribute('properties') || '').split(/\s+/).filter(Boolean) });
    }
    const spineEl = doc.getElementsByTagNameNS('*', 'spine')[0];
    const spine = [...doc.getElementsByTagNameNS('*', 'itemref')].map((el) => el.getAttribute('idref'));
    const all = [...items.values()];
    const nav = all.find((i) => i.properties.includes('nav')) || null;
    const ncx = items.get(spineEl?.getAttribute('toc')) || all.find((i) => i.type === 'application/x-dtbncx+xml') || null;
    const coverMeta = [...doc.getElementsByTagNameNS('*', 'meta')].find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content') || null;
    const cover = all.find((i) => i.properties.includes('cover-image')) || items.get(coverMeta) || null;
    const pages = spine.map((idref, i) => ({ i, idref, path: items.get(idref)?.path || null }));
    if (pages.some((p) => !p.path)) throw new Error(T('בספר יש עמוד שאינו ברשימת הקבצים שלו'));
    return { source, opfPath, opf, items, pages, nav, ncx, cover, coverMeta, shown: new Map() };
  }
  // the pictures a page shows (their paths in the book), read once
  function picturesOf(pkg, page) {
    if (!pkg.shown.has(page.i)) {
      pkg.shown.set(page.i, Promise.resolve(pkg.source.loadText(page.path)).then((text) => {
        const out = [];
        for (const m of (text || '').matchAll(/<(?:img|image)\b[^>]*>/gi)) {
          const ref = attrOf(m[0], 'src') ?? attrOf(m[0], 'xlink:href') ?? attrOf(m[0], 'href');
          if (ref && !external(ref)) out.push(resolve(page.path, ref));
        }
        return out;
      }).catch(() => []));
    }
    return pkg.shown.get(page.i);
  }

  // ---------- writing the new order ----------
  // A list's entries (the spine's itemrefs, a page list's items), put in a new order: the text before the
  // first and after the last stays, and they are joined as the first two were.
  function reorderBlock(inner, re, pick) {
    const found = [...inner.matchAll(re)];
    if (!found.length) return inner;
    const lead = inner.slice(0, found[0].index);
    const last = found.at(-1);
    const tail = inner.slice(last.index + last[0].length);
    const sep = found.length > 1 ? inner.slice(found[0].index + found[0][0].length, found[1].index) : '\n';
    const chosen = pick(found.map((m) => m[0]));
    return chosen.length ? lead + chosen.join(sep) + tail : lead.replace(/\s+$/, '') + tail;
  }
  // every reference of a file to a page taken out points at the page that took its place
  function retarget(text, file, heirs) {
    return text.replace(/(\s(?:href|src)\s*=\s*)(["'])(.*?)\2/gs, (all, head, q, ref) => {
      if (!ref || external(ref) || ref.startsWith('#')) return all;
      const heir = heirs.get(resolve(file, ref));
      return heir ? head + q + relative(file, heir) + q : all;
    });
  }
  // a list of pages (nav's page-list, or the NCX's pageList) in the new order: the entries of the pages kept,
  // each page's entries as they were; numbered again when they were numbered 1, 2, 3... in the book's order
  function pageList(inner, entryRe, file, pkg, order, kept, relabel) {
    return reorderBlock(inner, entryRe, (entries) => {
      const pathOf = (e) => { const ref = attrOf(e, 'href') ?? attrOf(e, 'src'); return ref ? resolve(file, ref) : null; };
      const byPage = new Map();
      for (const e of entries) {
        const at = pkg.pages.find((p) => p.path === pathOf(e));
        if (!at) continue;
        if (!byPage.has(at.i)) byPage.set(at.i, []);
        byPage.get(at.i).push(e);
      }
      const out = order.filter((i) => kept.has(i)).flatMap((i) => byPage.get(i) || []);
      const numbered = entries.every((e, k) => relabel.get(e) === String(k + 1));
      return numbered ? out.map((e, k) => relabelEntry(e, String(k + 1))) : out;
    });
  }
  function relabelEntry(entry, label) {
    return entry
      .replace(/(<a\b[^>]*>)\s*[^<]*?\s*(<\/a>)/i, `$1${label}$2`)
      .replace(/(<text>)\s*[^<]*?\s*(<\/text>)/i, `$1${label}$2`)
      .replace(/(\svalue\s*=\s*)(["'])\d+\2/i, `$1$2${label}$2`);
  }
  const labelOf = (entry) => (entry.match(/<a\b[^>]*>\s*([^<]*?)\s*<\/a>/i) || entry.match(/<text>\s*([^<]*?)\s*<\/text>/i))?.[1] ?? null;

  // The files to write and to take out, for the pages in `order` (their numbers in the book, in their new
  // order); and where each page went (-1: taken out), and the page that took the place of each one taken out.
  async function rewrite(pkg, order) {
    const kept = new Set(order);
    const out = pkg.pages.filter((p) => !kept.has(p.i));
    // a page taken out hands its place to the next page kept after it, else to the last one before it
    const heirOf = (p) => pkg.pages.slice(p.i + 1).find((x) => kept.has(x.i)) || pkg.pages.slice(0, p.i).reverse().find((x) => kept.has(x.i));
    const heirs = new Map(out.map((p) => [p.path, heirOf(p).path]));
    const place = new Map(pkg.pages.map((p) => [p.i, -1]));
    order.forEach((i, k) => place.set(i, k));
    const near = new Map(pkg.pages.map((p) => [p.i, kept.has(p.i) ? place.get(p.i) : place.get(heirOf(p).i)]));

    // the pictures of the pages taken out that no page kept shows
    const keptPaths = new Set(order.map((i) => pkg.pages[i].path));
    const shownKept = new Set((await Promise.all(order.map((i) => picturesOf(pkg, pkg.pages[i])))).flat());
    const gone = new Set();
    for (const p of out) {
      if (keptPaths.has(p.path) || p.path === pkg.nav?.path) continue;   // a file kept in another place, or the contents
      gone.add(p.path);
      for (const pic of await picturesOf(pkg, p)) if (!shownKept.has(pic)) gone.add(pic);
    }
    // the cover's picture leaving: the cover is the picture of the new first page, if it has one
    let cover = null;
    if (pkg.cover && gone.has(pkg.cover.path)) {
      const first = (await picturesOf(pkg, pkg.pages[order[0]]))[0];
      cover = [...pkg.items.values()].find((it) => it.path === first) || null;
      if (!cover) gone.delete(pkg.cover.path);
    }
    const goneIds = new Set([...pkg.items.values()].filter((it) => gone.has(it.path)).map((it) => it.id));

    // the package: the spine in the new order, the files taken out off the manifest, the cover, the guide
    let opf = pkg.opf.replace(/(<spine\b[^>]*>)([\s\S]*?)(<\/spine>)/, (all, open, inner, close) =>
      open + reorderBlock(inner, /<itemref\b[^>]*?(?:\/>|>\s*<\/itemref>)/g, (tags) => order.map((i) => tags[i])) + close);
    opf = opf.replace(/(<manifest\b[^>]*>)([\s\S]*?)(<\/manifest>)/, (all, open, inner, close) =>
      open + inner.replace(/\n?[ \t]*<item\b[^>]*?(?:\/>|>\s*<\/item>)/g, (tag) => (goneIds.has(attrOf(tag, 'id')) ? '' : tag)) + close);
    if (cover) {
      opf = opf.replace(new RegExp('<item\\b[^>]*\\sid\\s*=\\s*(["\'])' + escRe(cover.id) + '\\1[^>]*?(?=\\/?>)'), (tag) => {
        const props = attrOf(tag, 'properties');
        return props === null ? tag + ' properties="cover-image"'
          : tag.replace(/(\sproperties\s*=\s*)(["'])(.*?)\2/, (a, h, q, v) => h + q + (v.trim() ? v.trim() + ' ' : '') + 'cover-image' + q);
      });
      if (pkg.coverMeta) {
        opf = opf.replace(/<meta\b[^>]*\sname\s*=\s*(["'])cover\1[^>]*>/, (tag) => tag.replace(/(\scontent\s*=\s*)(["'])(.*?)\2/, `$1$2${cover.id}$2`));
      }
    }
    opf = opf.replace(/(<guide\b[^>]*>)([\s\S]*?)(<\/guide>)/, (all, open, inner, close) => open + retarget(inner, pkg.opfPath, heirs) + close);
    const files = [{ name: pkg.opfPath, data: opf }];

    // the contents: nav's page list in the new order, and every entry of a page taken out at its heir
    if (pkg.nav && !gone.has(pkg.nav.path)) {
      const text = await pkg.source.loadText(pkg.nav.path);
      if (text) {
        const file = pkg.nav.path;
        const labels = new Map();
        let next = text.replace(/(<nav\b[^>]*\bpage-list\b[^>]*>[\s\S]*?<ol\b[^>]*>)([\s\S]*?)(<\/ol>[\s\S]*?<\/nav>)/, (all, open, inner, close) => {
          for (const m of inner.matchAll(/<li\b[^>]*>[\s\S]*?<\/li>/g)) labels.set(m[0], labelOf(m[0]));
          return open + pageList(inner, /<li\b[^>]*>[\s\S]*?<\/li>/g, file, pkg, order, kept, labels) + close;
        });
        next = retarget(next, file, heirs);
        if (next !== text) files.push({ name: file, data: next });
      }
    }
    if (pkg.ncx && !gone.has(pkg.ncx.path)) {
      const text = await pkg.source.loadText(pkg.ncx.path);
      if (text) {
        const file = pkg.ncx.path;
        const labels = new Map();
        let count = null;
        let next = text.replace(/(<pageList\b[^>]*>)([\s\S]*?)(<\/pageList>)/, (all, open, inner, close) => {
          for (const m of inner.matchAll(/<pageTarget\b[^>]*>[\s\S]*?<\/pageTarget>/g)) labels.set(m[0], labelOf(m[0]));
          const list = pageList(inner, /<pageTarget\b[^>]*>[\s\S]*?<\/pageTarget>/g, file, pkg, order, kept, labels);
          count = [...list.matchAll(/<pageTarget\b/g)].length;
          return open + list + close;
        });
        next = retarget(next, file, heirs);
        // the order of play, again from 1, as the entries stand now
        let n = 0;
        next = next.replace(/(\splayOrder\s*=\s*)(["'])\d+\2/g, (all, head, q) => `${head}${q}${++n}${q}`);
        if (count !== null) {
          next = next.replace(/(<meta\b[^>]*\sname\s*=\s*(["'])dtb:(?:totalPageCount|maxPageNumber)\2[^>]*\scontent\s*=\s*)(["'])\d+\3/g,
            (all, head, q1, q) => `${head}${q}${count}${q}`);
        }
        if (next !== text) files.push({ name: file, data: next });
      }
    }
    return { files, removed: [...gone], place, near };
  }

  // ---------- pictures taken out of the text ----------
  // Pictures deleted in the editing of the text (reader.js): each { base: the chapter, ref: as its source
  // wrote it }. The picture file leaves the book - off the manifest, and out of the archive - only when no other
  // file of the book still names it, and never the cover. A file counts as named when its name appears
  // anywhere in the text of another file of the book (a chapter, a style sheet, the contents), as is or
  // encoded: a picture kept for nothing costs nothing, a picture taken out while still shown breaks the book.
  // `texts`: path -> the text of a file as it is about to be written (the chapters changed). When a file of the
  // book cannot be read, every picture stays. Back: null, or the package to write and the files to take out.
  async function unusedPictures(source, cuts, texts) {
    const paths = new Set();
    for (const { base, ref } of cuts) {
      if (!ref || external(ref) || ref.startsWith('#')) continue;
      try { paths.add(resolve(base, ref)); } catch (e) { /* a reference that is not a path */ }
    }
    if (!paths.size) return null;
    const pkg = await readPackage(source);
    const all = [...pkg.items.values()];
    const isCover = (it) => it === pkg.cover || it.id === pkg.coverMeta || it.properties.includes('cover-image');
    const doomed = all.filter((it) => paths.has(it.path) && /^image\//.test(it.type) && !isCover(it) && source.has(it.path));
    if (!doomed.length) return null;
    const readers = all.filter((it) => !doomed.includes(it) && /html|xml|css|svg|ncx|text/.test(it.type) && (texts.has(it.path) || source.has(it.path)));
    const bodies = await Promise.all(readers.map((it) => (texts.has(it.path) ? texts.get(it.path)
      : Promise.resolve().then(() => source.loadText(it.path)).catch(() => null))));
    if (bodies.some((t) => typeof t !== 'string')) return null;
    const named = (it) => {
      const name = it.path.split('/').pop();
      const forms = new Set([name, encodeURIComponent(name), encodeURI(name)]);
      return bodies.some((t) => [...forms].some((f) => t.includes(f)));
    };
    const gone = doomed.filter((it) => !named(it));
    if (!gone.length) return null;
    const goneIds = new Set(gone.map((it) => it.id));
    const opf = pkg.opf.replace(/(<manifest\b[^>]*>)([\s\S]*?)(<\/manifest>)/, (all, open, inner, close) =>
      open + inner.replace(/\n?[ \t]*<item\b[^>]*?(?:\/>|>\s*<\/item>)/g, (tag) => (goneIds.has(attrOf(tag, 'id')) ? '' : tag)) + close);
    const itemsOf = (text) => [...new DOMParser().parseFromString(text, 'application/xml').getElementsByTagNameNS('*', 'item')];
    const left = new DOMParser().parseFromString(opf, 'application/xml');
    const ids = itemsOf(opf).map((el) => el.getAttribute('id'));
    if (left.querySelector('parsererror') || ids.length !== itemsOf(pkg.opf).length - gone.length || ids.some((id) => goneIds.has(id))) {
      throw new Error(T('הבדיקה של קובץ ההגדרות נכשלה'));
    }
    return { files: [{ name: pkg.opfPath, data: opf }], removed: gone.map((it) => it.path) };
  }

  // ---------- the window ----------
  const ed = { pkg: null, order: [], sel: new Set(), anchor: null, focus: null, undo: [], tiles: new Map(), urls: [], saving: false, seen: null };
  const changed = () => !!ed.pkg && (ed.order.length !== ed.pkg.pages.length || ed.order.some((i, k) => i !== k));

  async function open() {
    const source = api.source();
    if (!source || ed.saving) return;
    let pkg;
    try {
      pkg = await readPackage(source);
    } catch (e) {
      api.toast(T('אי אפשר לערוך את העמודים של הספר הזה: {reason}', { reason: api.reason(e) }), 'error');
      return;
    }
    Object.assign(ed, { pkg, order: pkg.pages.map((p) => p.i), sel: new Set(), anchor: null, focus: null, undo: [] });
    ed.tiles = new Map();
    ed.seen?.disconnect();
    ed.seen = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { ed.seen.unobserve(e.target); showThumb(e.target); }
    }, { root: $('pagesGrid'), rootMargin: '600px 0px' });
    $('pagesTitle').textContent = T('עריכת עמודים — {title}', { title: api.title() || source.name });
    for (const p of pkg.pages) ed.tiles.set(p.i, makeTile(p));
    const at = api.current();
    if (Number.isInteger(at) && ed.tiles.has(at)) ed.focus = at;
    render();
    $('pagesDialog').showModal();
    const tile = ed.tiles.get(ed.focus ?? 0);
    tile?.scrollIntoView({ block: 'center' });
    tile?.focus({ preventScroll: true });
  }
  function makeTile(p) {
    const tile = document.createElement('div');
    tile.className = 'page-tile';
    tile.dataset.i = p.i;
    tile.setAttribute('role', 'option');
    tile.tabIndex = -1;
    tile.draggable = true;
    const thumb = document.createElement('div');
    thumb.className = 'page-thumb';
    const num = document.createElement('div');
    num.className = 'page-num';
    tile.append(thumb, num);
    ed.seen.observe(tile);
    return tile;
  }
  async function showThumb(tile) {
    const pkg = ed.pkg;
    const pics = await picturesOf(pkg, pkg.pages[Number(tile.dataset.i)]);
    if (ed.pkg !== pkg || !pics.length) return;
    try {
      const blob = await pkg.source.loadBlob(pics[0]);
      if (!blob || ed.pkg !== pkg) return;
      const url = URL.createObjectURL(blob);
      ed.urls.push(url);
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.src = url;
      tile.querySelector('.page-thumb').replaceChildren(img);
    } catch (e) { /* the page shows its number alone */ }
  }
  function render() {
    const grid = $('pagesGrid');
    grid.replaceChildren(...ed.order.map((i) => ed.tiles.get(i)));
    ed.order.forEach((i, k) => {
      const tile = ed.tiles.get(i);
      const num = tile.querySelector('.page-num');
      num.textContent = String(k + 1);
      if (i !== k) {
        const was = document.createElement('small');
        was.textContent = T('במקור {i}', { i: i + 1 });
        num.append(' ', was);
      }
      tile.setAttribute('aria-selected', String(ed.sel.has(i)));
      tile.tabIndex = i === (ed.focus ?? ed.order[0]) ? 0 : -1;
      tile.title = i !== k ? T('עמוד {n} (במקור {was})', { n: k + 1, was: i + 1 }) : T('עמוד {n}', { n: k + 1 });
    });
    const n = ed.pkg.pages.length;
    const parts = [T('{n} עמודים', { n: ed.order.length })];
    if (ed.order.length < n) parts.push(n - ed.order.length === 1 ? T('עמוד אחד נמחק') : T('{n} נמחקו', { n: n - ed.order.length }));
    if (changed() && ed.order.some((i, k) => k && i < ed.order[k - 1])) parts.push(T('הסדר השתנה'));
    if (ed.sel.size) parts.push(ed.sel.size === 1 ? T('עמוד אחד נבחר') : T('{n} נבחרו', { n: ed.sel.size }));
    $('pagesCount').textContent = parts.join(' · ');
    $('pagesDelete').disabled = !ed.sel.size || ed.saving;
    $('pagesEarlier').disabled = !ed.sel.size || ed.saving;
    $('pagesLater').disabled = !ed.sel.size || ed.saving;
    $('pagesUndo').disabled = !ed.undo.length || ed.saving;
    $('pagesSave').disabled = !changed() || ed.saving;
  }
  // a step that changes the order, kept for "בטל"
  function step(order) {
    if (order.length === ed.order.length && order.every((i, k) => i === ed.order[k])) return;
    ed.undo.push(ed.order);
    ed.order = order;
    render();
  }
  function remove() {
    if (!ed.sel.size) return;
    const order = ed.order.filter((i) => !ed.sel.has(i));
    if (!order.length) { api.toast(T('אי אפשר למחוק את כל העמודים של הספר'), 'error'); return; }
    // the keyboard goes on to the page after the last one taken out
    const last = Math.max(...ed.order.map((i, k) => (ed.sel.has(i) ? k : -1)));
    ed.focus = ed.order.slice(last + 1).find((i) => !ed.sel.has(i)) ?? order.at(-1);
    ed.sel = new Set();
    step(order);
    ed.tiles.get(ed.focus)?.focus();
  }
  // the chosen pages a place earlier (-1) or later (1), together
  function shift(dir) {
    const o = [...ed.order];
    if (dir < 0) {
      for (let k = 1; k < o.length; k++) if (ed.sel.has(o[k]) && !ed.sel.has(o[k - 1])) [o[k - 1], o[k]] = [o[k], o[k - 1]];
    } else {
      for (let k = o.length - 2; k >= 0; k--) if (ed.sel.has(o[k]) && !ed.sel.has(o[k + 1])) [o[k], o[k + 1]] = [o[k + 1], o[k]];
    }
    step(o);
    ed.tiles.get(ed.focus)?.scrollIntoView({ block: 'nearest' });
  }
  // the chosen pages before or after a page
  function moveTo(target, before) {
    if (ed.sel.has(target)) return;
    const rest = ed.order.filter((i) => !ed.sel.has(i));
    const moving = ed.order.filter((i) => ed.sel.has(i));
    const at = rest.indexOf(target) + (before ? 0 : 1);
    step([...rest.slice(0, at), ...moving, ...rest.slice(at)]);
  }
  function undo() {
    if (!ed.undo.length) return;
    ed.order = ed.undo.pop();
    ed.sel = new Set([...ed.sel].filter((i) => ed.order.includes(i)));
    render();
  }
  function choose(i, how) {
    if (how === 'range' && ed.anchor !== null && ed.order.includes(ed.anchor)) {
      const [a, b] = [ed.order.indexOf(ed.anchor), ed.order.indexOf(i)].sort((x, y) => x - y);
      ed.sel = new Set(ed.order.slice(a, b + 1));
    } else if (how === 'toggle') {
      if (ed.sel.has(i)) ed.sel.delete(i); else ed.sel.add(i);
      ed.anchor = i;
    } else {
      ed.sel = new Set([i]);
      ed.anchor = i;
    }
    ed.focus = i;
    render();
  }
  async function close(ask = true) {
    if (ed.saving) return false;
    if (ask && changed() && !confirm(T('השינויים בעמודים לא נשמרו. לסגור בלי לשמור?'))) return false;
    if ($('pagesDialog').open) $('pagesDialog').close();
    ed.seen?.disconnect();
    for (const url of ed.urls) URL.revokeObjectURL(url);
    ed.urls = [];
    ed.pkg = null;
    ed.tiles = new Map();
    $('pagesGrid').replaceChildren();
    return true;
  }
  async function save() {
    if (ed.saving || !changed()) return;
    const pkg = ed.pkg;
    // the permission first, while the click still counts as the reader's own act
    if (pkg.source.handle && !(await epvBook.canWrite(pkg.source.handle))) {
      api.toast(T('לא ניתנה הרשאה לכתוב לספר'), 'error');
      return;
    }
    ed.saving = true;
    $('pagesSave').textContent = T('שומר…');
    render();
    try {
      const out = await rewrite(pkg, ed.order);
      const how = await epvBook.writeFiles(pkg.source, out.files, out.removed);
      const taken = pkg.pages.length - ed.order.length;
      ed.saving = false;
      await close(false);
      await api.saved({ place: out.place, near: out.near, how, taken });
    } catch (e) {
      console.error(e);
      api.toast(T('העמודים לא נשמרו: {reason}', { reason: api.reason(e) }), 'error');
    } finally {
      ed.saving = false;
      $('pagesSave').textContent = T('שמור בספר');
      if (ed.pkg) render();
    }
  }

  function init(a) {
    api = a;
    const grid = $('pagesGrid');
    const tileOf = (el) => el?.closest?.('.page-tile');
    grid.addEventListener('click', (e) => {
      const tile = tileOf(e.target);
      if (!tile) { if (ed.sel.size) { ed.sel = new Set(); render(); } return; }
      choose(Number(tile.dataset.i), e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'one');
      tile.focus();
    });
    grid.addEventListener('keydown', (e) => {
      const tile = tileOf(e.target);
      if (!tile) return;
      const i = Number(tile.dataset.i);
      const k = ed.order.indexOf(i);
      const rtl = getComputedStyle(grid).direction === 'rtl';
      const go = (to) => {
        const j = ed.order[Math.max(0, Math.min(ed.order.length - 1, to))];
        ed.focus = j;
        if (e.shiftKey) choose(j, 'range'); else render();
        ed.tiles.get(j).focus();
        ed.tiles.get(j).scrollIntoView({ block: 'nearest' });
      };
      // a row of the grid: the tiles that stand at the height of this one
      const perRow = () => Math.max(1, ed.order.filter((x) => ed.tiles.get(x).offsetTop === tile.offsetTop).length);
      if (e.key === 'ArrowLeft') go(k + (rtl ? 1 : -1));
      else if (e.key === 'ArrowRight') go(k + (rtl ? -1 : 1));
      else if (e.key === 'ArrowDown') go(k + perRow());
      else if (e.key === 'ArrowUp') go(k - perRow());
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(ed.order.length - 1);
      else if (e.key === ' ') choose(i, 'toggle');
      else if (e.key === 'Enter') choose(i, 'one');
      else if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else return;
      e.preventDefault();
    });
    // dragging: the chosen pages (or the one dragged, when it is not chosen) go before or after the page dropped on
    let dragging = false;
    let mark = null;
    const unmark = () => { mark?.classList.remove('drop-before', 'drop-after'); mark = null; };
    grid.addEventListener('dragstart', (e) => {
      const tile = tileOf(e.target);
      if (!tile) return;
      const i = Number(tile.dataset.i);
      if (!ed.sel.has(i)) choose(i, 'one');
      dragging = true;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(i));
    });
    const sideOf = (tile, e) => {
      const r = tile.getBoundingClientRect();
      const left = e.clientX < r.left + r.width / 2;
      return getComputedStyle(grid).direction === 'rtl' ? !left : left;   // before: the side the grid starts at
    };
    grid.addEventListener('dragover', (e) => {
      if (!dragging) return;
      const tile = tileOf(e.target);
      if (!tile || ed.sel.has(Number(tile.dataset.i))) { unmark(); return; }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const before = sideOf(tile, e);
      if (mark !== tile) unmark();
      mark = tile;
      tile.classList.toggle('drop-before', before);
      tile.classList.toggle('drop-after', !before);
    });
    grid.addEventListener('drop', (e) => {
      const tile = tileOf(e.target);
      unmark();
      if (!dragging || !tile) return;
      e.preventDefault();
      dragging = false;
      moveTo(Number(tile.dataset.i), sideOf(tile, e));
    });
    grid.addEventListener('dragend', () => { dragging = false; unmark(); });

    $('pagesDelete').addEventListener('click', remove);
    $('pagesEarlier').addEventListener('click', () => shift(-1));
    $('pagesLater').addEventListener('click', () => shift(1));
    $('pagesUndo').addEventListener('click', undo);
    $('pagesSave').addEventListener('click', save);
    $('pagesClose').addEventListener('click', () => close());
    $('pagesDialog').addEventListener('cancel', (e) => {
      e.preventDefault();   // Esc: closed here, asking first when there are changes
      close();
    });
    $('pagesDialog').addEventListener('keydown', (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (e.code === 'KeyZ' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (e.code === 'KeyA') { e.preventDefault(); ed.sel = new Set(ed.order); render(); }
      else if (e.code === 'KeyS') { e.preventDefault(); save(); }
    });
  }

  return { init, open, close, rewrite, readPackage, unusedPictures, isOpen: () => $('pagesDialog').open, dirty: () => $('pagesDialog').open && changed() };
})();
