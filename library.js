// A library: every book (.epub, a folder that is an unpacked .epub, and .pdf) in a folder the reader added and in
// all the folders under it, shown as Readest shows its library - a grid of covers or a list, grouped by the
// options Readest offers, sorted by its keys - or a table, a row to a book, sorted by its column heads. Each
// library keeps its own way of being shown: the view, the size of the covers, the density of the rows,
// what stands under a cover, whole covers or covers of one height, and its groups and order. There may be many: each folder added is a library of its own,
// listed in the file menu and on the start screen, and each opens in a tab of its own and closes like any
// tab. The details of every book are kept in IndexedDB, per library, so a library shows at once and a new
// scan reads only books new or changed.
//
// Readest's groups, here: "ספרים" - no groups; "תיקיות" - Readest's own groups (its folders inside the
// library) are, for books that come from a folder, the folders they are in; "מחברים", "סדרות", "נושאים"
// (dc:subject - Readest's tags are labels kept in Readest, not in the book, and calibre writes its tags as
// subjects); "מצב קריאה" - unread, reading, finished, on hold, as Readest decides them (a mark the reader set,
// else reading once a place in the book is kept). A group is a tile of four covers; inside it, a path back.
//
// "כל הספרים": the books of every library, shown as one library - the same views, groups, sorts and search,
// with choices of its own. Each book stays its library's: it is opened from that library's folder, its
// details are written into that library's kept list, and its marks into that library's file (sync.js).
// Grouped by folders, the libraries are the first level; in the table, a column says the library.
//
// PDF files are books of the library too (pdfbook.js reads their details and draws their covers), but a
// library shows the EPUB books alone unless asked ("סוג הקבצים" in the view menu: EPUB, PDF or both, kept for
// each library): a folder of books made from PDFs keeps the PDFs beside them, and every book would be there
// twice. The choice is there only in a library that has both kinds; one of PDFs alone shows them. "הספרים
// שלי" of the site (inapp.js) shows both: what is there was put there one book at a time.
'use strict';
window.epvLibrary = (() => {
  let api = null;          // what reader.js gives: see init
  let current = null;      // the library shown: { id, name, root } - or, for "כל הספרים", { id: ALL, name, virtual }
  let root = null;         // its folder's handle (none for "כל הספרים")
  let books = [];          // { path, kind, size, mtime, added, bookId, title, authors, series, seriesIndex, subjects, language, published, cover, error }
  let scanning = null;
  let at = [];             // the groups entered: [{ by, key, name }]
  const $ = (id) => document.getElementById(id);

  // ---------- "כל הספרים": whose each book is ----------
  const ALL = 'all';             // its id, and its address: ?library=all
  const ALL_NAME = T('כל הספרים');
  let owners = new WeakMap();    // there, a book -> its library
  const virtual = () => current?.id === ALL;
  const libOf = (b) => (virtual() ? owners.get(b) : current);
  const rootOf = (b) => libOf(b)?.root || null;
  // A book's key on the shelf: its place in its library's folder - and, there, the library too (two
  // libraries may have a book at the same place). A library's id has no ":".
  const keyOf = (b) => (virtual() ? owners.get(b)?.id + ':' + b.path : b.path);
  const bookAt = (key) => books.find((b) => keyOf(b) === key);
  // the library and the folders a book is in, for the groups by folder
  const placeOf = (b) => (virtual() ? [owners.get(b)?.id, ...b.path.split('/')] : b.path.split('/'));

  // ---------- settings, kept as Readest keeps them: view, group, sort, then by - for each library ----------
  const GROUPS = [
    ['none', T('ספרים')], ['folder', T('תיקיות')], ['author', T('מחברים')], ['series', T('סדרות')],
    ['subject', T('נושאים')], ['tag', T('תגיות')], ['status', T('מצב קריאה')],
  ];
  const SORTS = [
    ['title', T('כותר')], ['author', T('מחבר')], ['read', T('תאריך קריאה')], ['added', T('תאריך הוספה')],
    ['updated', T('תאריך עדכון')], ['series', T('סדרה')], ['published', T('תאריך הוצאה')], ['progress', T('התקדמות')], ['size', T('גודל הקובץ')],
  ];
  // "כל הספרים" sorts by the library too
  const sorts = () => (virtual() ? [...SORTS, ['library', T('ספרייה')]] : SORTS);
  const NAMED = ['title', 'author', 'series', 'library'];   // sorted from א; the others, from the most
  const STATUS = { unread: T('לא נקרא'), reading: T('בקריאה'), finished: T('נקרא'), abandoned: T('בהמתנה') };
  const SIZE = { min: 90, max: 240, normal: 140, tiny: 100 };   // the width of a cover, in pixels; tiny: covers only
  const DEFAULTS = { view: 'grid', size: String(SIZE.normal), density: 'roomy', under: 'full', fit: 'crop', group: 'none', sort: 'read', asc: 'false', then: 'none', thenAsc: 'true', types: 'epub' };
  // the kinds of files shown: each library its own, never the last chosen in another - a new library shows
  // its EPUB books (choose, adopt)
  const TYPES = ['epub', 'pdf', 'all'];
  const OWN_ONLY = ['types'];
  const inAppShelf = (id) => !!window.epvInApp && id === epvInApp.LIB_ID;
  const typesOf = (id) => {
    const v = api.store.get(own(id, 'types'));
    return TYPES.includes(v) ? v : inAppShelf(id) ? 'all' : 'epub';
  };
  // the books of a list that are shown, by the library's choice - all of them where there is one kind only
  function ofTypes(list, types) {
    if (types === 'all') return list;
    const pdf = list.filter((b) => b.kind === 'pdf');
    if (!pdf.length || pdf.length === list.length) return list;
    return types === 'pdf' ? pdf : list.filter((b) => b.kind !== 'pdf');
  }
  const mixed = (list) => list.some((b) => b.kind === 'pdf') && list.some((b) => b.kind !== 'pdf');
  // A library's own choice ('epv.lib.<id>.<key>'), else the last choice made in any ('epv.lib.<key>').
  const own = (id, key) => 'epv.lib.' + id + '.' + key;
  const setting = (key, fallback, allowed) => {
    for (const k of [current && own(current.id, key), 'epv.lib.' + key]) {
      const v = k ? api.store.get(k) : null;
      if (v !== null && (!allowed || allowed.includes(v))) return v;
    }
    return fallback;
  };
  function choose(key, value) {
    if (current) {
      api.store.set(own(current.id, key), value);
      if (!current.virtual) keepView(current);
    }
    if (value !== 'library' && !OWN_ONLY.includes(key)) api.store.set('epv.lib.' + key, value);   // a choice no single library has
  }
  // A library's choices are kept also on the disk, in the file in its folder (sync.js), with the time they
  // were made: a browser whose storage was cleared, or another computer, shows the library as it was left.
  function keepView(lib) {
    const at = Date.now();
    api.store.set(own(lib.id, 'at'), String(at));
    const prefs = {};
    for (const key of Object.keys(DEFAULTS)) {
      const v = api.store.get(own(lib.id, key));
      if (v !== null) prefs[key] = v;
    }
    api.sync.pushView(lib, { at, prefs });
  }
  // the choices in the folder's file, when they were made after the ones here; true when taken
  async function takeView(lib) {
    const there = await api.sync.viewOf(lib).catch(() => null);
    if (!there) {
      keepView(lib);   // none there yet: the choices made here before they were kept in the folder
      return false;
    }
    if (!(Number(there.at) > (Number(api.store.get(own(lib.id, 'at'))) || 0))) return false;
    for (const key of Object.keys(DEFAULTS)) {
      if (typeof there.prefs[key] === 'string') api.store.set(own(lib.id, key), there.prefs[key]);
    }
    api.store.set(own(lib.id, 'at'), String(there.at));
    return true;
  }
  // A library shown with no choices of its own takes the last ones made, and from then on keeps its own.
  function adopt(id) {
    for (const [key, fallback] of Object.entries(DEFAULTS)) {
      if (OWN_ONLY.includes(key)) continue;
      if (api.store.get(own(id, key)) === null) api.store.set(own(id, key), api.store.get('epv.lib.' + key) ?? fallback);
    }
  }
  const prefs = () => ({
    view: setting('view', 'grid', ['grid', 'list', 'table']),
    size: Math.min(SIZE.max, Math.max(SIZE.min, Math.round(Number(setting('size', DEFAULTS.size))) || SIZE.normal)),
    density: setting('density', 'roomy', ['roomy', 'compact']),
    under: setting('under', 'full', ['full', 'names', 'none']),
    fit: setting('fit', 'crop', ['crop', 'whole']),
    group: setting('group', 'none', GROUPS.map((g) => g[0])),
    sort: setting('sort', 'read', sorts().map((s) => s[0])),
    asc: setting('asc', 'false') === 'true',
    then: setting('then', 'none', ['none', ...sorts().map((s) => s[0])]),
    thenAsc: setting('thenAsc', 'true') === 'true',
    types: current ? typesOf(current.id) : 'epub',
  });

  // ---------- reading a book's details from its package document ----------
  // A book read with fewer details than these is read again at the next scan (2: the description,
  // subtitle, publisher and translators, for the book card; 3: when the book was last updated).
  const META_VERSION = 3;
  async function readMeta(source) {
    if (source.kind === 'pdf') return readPdfMeta(source.file);
    const container = await source.loadText('META-INF/container.xml');
    const opfPath = /full-path\s*=\s*["']([^"']+)["']/.exec(container || '')?.[1];
    if (!opfPath) throw new Error('no package document');
    const opf = new DOMParser().parseFromString(await source.loadText(opfPath), 'application/xml');
    const all = (local) => [...opf.getElementsByTagNameNS('*', local)];
    const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
    const refines = (id, property) => (id ? all('meta').find((m) => m.getAttribute('refines') === '#' + id && m.getAttribute('property') === property) : null);
    const uid = opf.documentElement.getAttribute('unique-identifier');
    const identifier = text(opf.getElementById(uid) ?? all('identifier')[0]);
    const titles = all('title').filter((t) => t.namespaceURI === 'http://purl.org/dc/elements/1.1/');
    const main = titles.find((t) => text(refines(t.id, 'title-type')) === 'main') ?? titles[0];
    const roleOf = (c) => text(refines(c.id, 'role')) || c.getAttributeNS('http://www.idpf.org/2007/opf', 'role') || c.getAttribute('opf:role') || '';
    const authors = all('creator').filter((c) => ['', 'aut'].includes(roleOf(c))).map(text).filter(Boolean);
    const translators = [...all('creator'), ...all('contributor')].filter((c) => roleOf(c) === 'trl').map(text).filter(Boolean);
    const subtitle = titles.filter((t) => t !== main && text(refines(t.id, 'title-type')) === 'subtitle').map(text).join(' · ');
    // a series: EPUB 3's collection, else calibre's
    let series = '';
    let seriesIndex = null;
    const coll = all('meta').find((m) => m.getAttribute('property') === 'belongs-to-collection'
      && ['series', ''].includes(text(refines(m.id, 'collection-type'))));
    if (coll) {
      series = text(coll);
      seriesIndex = parseFloat(text(refines(coll.id, 'group-position'))) || null;
    } else {
      const calibre = (name) => all('meta').find((m) => m.getAttribute('name') === name)?.getAttribute('content');
      series = (calibre('calibre:series') || '').trim();
      seriesIndex = parseFloat(calibre('calibre:series_index')) || null;
    }
    // the cover: EPUB 3's cover-image, else EPUB 2's <meta name="cover">
    const items = all('item');
    const coverId = all('meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
    const cover = items.find((i) => (i.getAttribute('properties') || '').split(/\s+/).includes('cover-image'))
      ?? items.find((i) => i.getAttribute('id') === coverId && /^image\//.test(i.getAttribute('media-type') || ''));
    let coverUrl = null;
    const coverStyle = cover ? all('meta').find((m) => m.getAttribute('name') === 'epv:cover-style')?.getAttribute('content') || '' : '';
    const generated = /claude_translate:content/.test(new XMLSerializer().serializeToString(opf));
    if (cover) {
      const href = decodeURIComponent(cover.getAttribute('href') || '');
      const path = new URL(href, 'http://x/' + opfPath).pathname.slice(1);
      const blob = await source.loadBlob(path);
      if (blob) coverUrl = await api.thumbnail(new Blob([blob], { type: cover.getAttribute('media-type') || '' }), 180);
    }
    return {
      v: META_VERSION,
      generated,
      bookId: idOf(identifier, source.name),
      identifier,
      title: text(main) || source.name.replace(/\.epub$/i, ''),
      subtitle,
      authors,
      translators,
      publisher: text(all('publisher')[0]),
      description: (all('description')[0]?.textContent || '').trim().slice(0, 20000),
      series,
      seriesIndex,
      subjects: all('subject').map(text).filter(Boolean),
      language: text(all('language')[0]),
      published: text(all('date')[0]),
      // when the book itself was last updated, as it says; its file's date changes also when it is only copied
      updated: Date.parse(text(all('meta').find((m) => m.getAttribute('property') === 'dcterms:modified' && !m.getAttribute('refines')))) || 0,
      cover: coverUrl,
      coverStyle,   // a cover drawn in the reader: its style (coverart.js), for the next book of its series
    };
  }

  // A PDF's details, as pdfbook.js reads them: its title (else its file's name), author, language, pages, and
  // its first page as the cover. Known by its file's name, as an EPUB without an identifier.
  async function readPdfMeta(file) {
    const d = await epvPdf.details(file);
    return {
      v: META_VERSION,
      generated: false,
      bookId: idOf('', file.name),
      identifier: '',
      title: d.title || file.name.replace(/\.pdf$/i, ''),
      subtitle: '',
      authors: d.author ? [d.author] : [],
      translators: [],
      publisher: d.publisher || '',
      description: (d.description || '').slice(0, 20000),
      series: '',
      seriesIndex: null,
      subjects: [],
      language: d.language || '',
      published: '',
      pages: d.pages,
      cover: d.cover ? await api.thumbnail(d.cover, 180) : null,
      coverStyle: '',
    };
  }

  // ---------- one identifier, several books ----------
  // A book is known by its identifier: its place, progress, marks, status and tags are kept under it. A shop
  // may give one identifier to many books (one gave the same to nine), and those would share all of that. An
  // identifier found on books of different titles is shared: each of its books is known by the identifier and
  // its file's name. The shared ones are kept (epv.sharedIds) and never taken off, so that a book's name in the
  // reader's memory does not change back and forth. The same book in two libraries - the same title - is one.
  const SEP = ' · ';
  let shared = null;
  function sharedIds() {
    if (!shared) {
      try { shared = new Set(JSON.parse(api.store.get('epv.sharedIds') || '[]')); } catch (e) { shared = new Set(); }
    }
    return shared;
  }
  addEventListener('storage', (e) => { if (e.key === 'epv.sharedIds') shared = null; });
  const idOf = (identifier, name) => (identifier ? (sharedIds().has(identifier) ? identifier + SEP + name : identifier) : name);
  const fileOf = (b) => b.path.split('/').pop();
  // a kept list's books, each under its name as it is now
  function fixIds(list) {
    for (const b of list || []) if (!b.error && b.identifier) b.bookId = idOf(b.identifier, fileOf(b));
    return list;
  }
  async function cacheOf(id) {
    const cache = await api.idbGet('libCache:' + id);
    if (Array.isArray(cache?.books)) fixIds(cache.books);
    return cache;
  }
  // Every kept list, looked over: an identifier on books of different titles is shared from now on, and what
  // the reader kept under it goes to the one of its books that was read (reader.js: rekey). At the start, and
  // after every reading of a folder. A book opens under its name once this is done (sharedReady).
  const plainTitle = (t) => (t || '').replace(/\s+/g, ' ').trim();
  let sharedQueue = Promise.resolve();
  function checkShared() {
    sharedQueue = sharedQueue.then(async () => {
      const byId = new Map();   // identifier -> [{ lib, b }]
      for (const lib of await list()) {
        const cache = await api.idbGet('libCache:' + lib.id);
        for (const b of Array.isArray(cache?.books) ? cache.books : []) {
          if (b.error || !b.identifier) continue;
          if (!byId.has(b.identifier)) byId.set(b.identifier, []);
          byId.get(b.identifier).push({ lib, b });
        }
      }
      const known = sharedIds();
      const fresh = [...byId].filter(([id, some]) => !known.has(id) && new Set(some.map((x) => plainTitle(x.b.title))).size > 1);
      if (!fresh.length) return;
      for (const [id] of fresh) known.add(id);
      api.store.set('epv.sharedIds', JSON.stringify([...known]));
      await api.rekey(fresh.map(([id, some]) => ({
        id, books: some.map(({ lib, b }) => ({ lib, title: b.title, bookId: idOf(id, fileOf(b)) })),
      })));
      fixIds(books);
      if (current) render();
      notify();
    }).catch((e) => console.error(e));
    return sharedQueue;
  }

  // ---------- the folder ----------
  // Every book under the folder, as [path, handle]; folders whose names start with a dot are passed over. On
  // the site (inapp.js), the file of all the summaries found there goes into `sums` (a list) when one is given.
  async function walk(dir, prefix, out, sums = null) {
    for await (const [name, child] of dir.entries()) {
      if (name.startsWith('.')) continue;
      const path = prefix + name;
      if (child.kind === 'file') {
        if (/\.(epub|pdf)$/i.test(name)) out.push([path, child]);
        else if (sums && epvInApp.isAllName(name)) sums.push(child);
      } else if (/\.epub$/i.test(name)) {
        out.push([path, child]);   // a book kept as a folder
      } else {
        await walk(child, path + '/', out, sums);
      }
    }
    return out;
  }

  // a book's file (or folder), in its library's folder
  async function handleOf(b) {
    return handleIn(rootOf(b), b.path);
  }
  async function handleIn(dir, path) {
    const parts = path.split('/');
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    const last = parts.at(-1);
    try { return await dir.getFileHandle(last); } catch (e) { return dir.getDirectoryHandle(last); }
  }

  async function saveCache(id) {
    await api.idbPut('libCache:' + id, { root: root?.name || '', books: books.map((b) => ({ ...b })) });
  }
  // In "כל הספרים", one book's new details kept in its own library's kept list, as that list is now (a
  // library may be read in the background meanwhile).
  async function keepBook(b, lib) {
    const cache = await cacheOf(lib.id);
    const list = Array.isArray(cache?.books) ? cache.books : [];
    const i = list.findIndex((x) => x.path === b.path);
    if (i < 0) return;   // gone from the folder meanwhile
    list[i] = { ...b };
    await api.idbPut('libCache:' + lib.id, { root: lib.root.name, books: list });
  }

  // The books under a folder: those the last scan read and that have not changed since are kept as they are,
  // the others read. hooks.listed(books, toRead, before) once the folder is listed; hooks.read(books, done,
  // toRead) as each is read. The list given to the hooks is the one returned, filling as it goes.
  // On the site, a file of all the summaries in the folder is handed over (inapp.js: fromFolder) - a computer
  // without iCloud, whose books and that file were downloaded into the folder.
  async function gather(dir, old, hooks = {}) {
    const sums = window.epvInApp && !epvInApp.isMine(dir) ? [] : null;
    const found = await walk(dir, '', [], sums);
    if (sums?.length) epvInApp.fromFolder(sums, dir.name);
    const known = new Map(old.map((b) => [b.path, b]));
    const out = [];
    const todo = [];
    for (const [path, handle] of found) {
      let size = 0;
      let mtime = 0;
      if (handle.kind === 'file') {
        let f;
        try { f = await handle.getFile(); } catch (e) {
          if (e?.name === 'NotFoundError') continue;   // deleted since the folder was listed: the others are still read
          throw e;
        }
        size = f.size;
        mtime = f.lastModified;
      }
      const was = known.get(path);
      // a broken file too is read again only once it changes
      if (was && was.size === size && was.mtime === mtime && was.v === META_VERSION) out.push(was);
      else todo.push({ path, handle, size, mtime, added: was?.added || Date.now(), was });
    }
    const total = todo.length;
    hooks.listed?.(out, total, known.size);
    let done = 0;
    const worker = async () => {
      for (let job = todo.shift(); job; job = todo.shift()) {
        const entry = { path: job.path, kind: job.handle.kind !== 'file' ? 'folder' : /\.pdf$/i.test(job.path) ? 'pdf' : 'zip', size: job.size, mtime: job.mtime, added: job.added };
        try {
          const source = entry.kind !== 'folder' ? await epvBook.fromFile(await job.handle.getFile(), job.handle) : await epvBook.fromFolder(job.handle);
          Object.assign(entry, await readMeta(source));
          // a cover changed in the file: the list of the books read last keeps the new one too
          if (job.was && !job.was.error && job.was.cover !== entry.cover) api.coverChanged?.(entry.bookId, entry.cover);
        } catch (e) {
          Object.assign(entry, { v: META_VERSION, bookId: job.path, title: job.path.split('/').pop().replace(/\.(epub|pdf)$/i, ''), authors: [], subjects: [], error: true });
        }
        out.push(entry);
        done++;
        hooks.read?.(out, done, total);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return { books: out, total };
  }

  // The scan of the library shown: the folder is listed, and only books new or changed since the last scan
  // are read.
  async function scan() {
    if (virtual()) return scanEvery();
    if (scanning) return scanning;
    const lib = current;
    scanning = (async () => {
      let toRead = 0;
      const status = (done) => showStatus(toRead ? T('סורק את הספרייה… {done} מתוך {toRead}', { done, toRead }) : '');
      const { total } = await gather(root, books, {
        listed(list, n, before) {
          books = list;
          toRead = n;
          status(0);
          if (list.length !== before || n) render();
        },
        read(list, done) {
          status(done);
          if (done % 8 === 0) render();
        },
      });
      if (current !== lib) return total;   // closed, or another library shown, meanwhile
      await saveCache(lib.id);
      checkShared();
      showStatus('');
      render();
      return total;
    })().finally(() => { scanning = null; });
    return scanning;
  }

  // Libraries added several at a time are read in the background, one after another, so that their tiles on
  // the start screen fill with covers as they are read: what is read is kept as it goes, and the start
  // screen is told (the event "epv-libraries"). A library shown meanwhile waits for its reading (show).
  let quietQueue = Promise.resolve();
  const quietRuns = new Map();
  const progress = new Map();   // id -> { done, total }
  const touched = new Set();    // the ids of the libraries read since "כל הספרים" last read what is kept
  const notify = () => dispatchEvent(new CustomEvent('epv-libraries'));
  // shy: a reading only to make sure, its square left as it is unless something is new ("הספרים שלי", below)
  function scanQuietly(id, { shy = false } = {}) {
    if (quietRuns.has(id)) return quietRuns.get(id);
    let changed = !shy;
    const run = quietQueue.then(async () => {
      const lib = (await list()).find((l) => l.id === id);
      if (!lib || current?.id === id || !(await api.granted(lib.root))) return 0;
      const cache = await cacheOf(id);
      const was = Array.isArray(cache?.books) ? cache.books : [];
      let saving = Promise.resolve();
      const keep = (list) => { const copy = list.map((b) => ({ ...b })); saving = saving.then(() => api.idbPut('libCache:' + id, { root: lib.root.name, books: copy })); return saving; };
      if (!shy) {
        progress.set(id, { done: 0, total: 0 });
        touched.add(id);
        notify();
      }
      const { books: read, total } = await gather(lib.root, was, {
        listed(list, n) {
          changed ||= n > 0 || list.length !== was.length;
          if (!changed) return;
          progress.set(id, { done: 0, total: n });
          keep(list).then(notify);
        },
        read(list, done, n) {
          progress.set(id, { done, total: n });
          if (done % 6 === 0 || done === n) keep(list).then(notify);
        },
      });
      if (changed) await keep(read);
      checkShared();
      return total;
    }).catch((e) => { console.error(e); return 0; }).finally(() => {
      quietRuns.delete(id);
      progress.delete(id);
      if (!changed) return;
      touched.add(id);
      notify();
    });
    quietRuns.set(id, run);
    quietQueue = run;
    return run;
  }

  // ---------- what a book is, for grouping and sorting ----------
  const progressOf = (b) => Number(api.store.get('epv.frac:' + b.bookId)) || 0;
  const readAt = (b) => Number(api.store.get('epv.read:' + b.bookId)) || 0;
  // taken off the list of the books read last - "ספרים אחרונים" in the file menu (reader.js: takeOffLists) -
  // until the book is read again; its place and status stay
  const offContinue = (b) => Number(api.store.get('epv.contOff:' + b.bookId)) > readAt(b);
  function takeOffRecent(b) {
    api.takeOffLists(b.bookId, libOf(b));
    render();
  }
  const markOf = (b) => api.store.get('epv.status:' + b.bookId);
  function statusOf(b) {
    const mark = markOf(b);
    if (mark && STATUS[mark]) return mark;
    const p = progressOf(b);
    if (p >= 0.99) return 'finished';
    return readAt(b) || p > 0 ? 'reading' : 'unread';
  }
  const authorText = (b) => (b.authors || []).join(', ');
  const statusText = (b) => {
    const st = statusOf(b);
    return st === 'reading' ? Math.round(progressOf(b) * 100) + '%' : st === 'unread' ? T('טרם נקרא') : STATUS[st];
  };
  // when, in a table cell: today, yesterday, days ago, or the date
  function when(t) {
    if (!t) return '';
    const d = new Date(t);
    const days = Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 864e5);
    if (days <= 0) return T('היום');
    if (days === 1) return T('אתמול');
    if (days === 2) return T('לפני יומיים');
    if (days < 7) return T('לפני {days} ימים', { days });
    return d.toLocaleDateString(epvLang.locale, { day: 'numeric', month: 'numeric', year: '2-digit' });
  }
  function sizeText(bytes) {
    if (!bytes) return '';
    if (bytes < 1024 * 1024) return T('{size} קילובייט', { size: Math.max(1, Math.round(bytes / 1024)) });
    return T('{size} מגה־בייט', { size: (bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '') });
  }
  const collator = new Intl.Collator(epvLang.id, { numeric: true, sensitivity: 'base' });
  const KEYS = {
    title: (b) => b.title || '',
    author: (b) => authorText(b),
    read: (b) => readAt(b),
    added: (b) => b.added || 0,
    updated: (b) => b.updated || b.mtime || 0,   // a book that does not say (a PDF too): by its file's date
    series: (b) => (b.series ? b.series + '\u0000' + String(b.seriesIndex ?? 0).padStart(8, '0') : '￿'),
    published: (b) => b.published || '',
    progress: (b) => progressOf(b),
    size: (b) => b.size || 0,
    library: (b) => libOf(b)?.name || '',
  };
  const compareBy = (key, asc) => (a, b) => {
    const x = KEYS[key](a);
    const y = KEYS[key](b);
    const c = typeof x === 'number' ? x - y : collator.compare(x, y);
    return asc ? c : -c;
  };
  function sortBooks(list, p, inSeries) {
    const first = inSeries ? (a, b) => (a.seriesIndex ?? 1e9) - (b.seriesIndex ?? 1e9) : compareBy(p.sort, p.asc);
    const then = p.then !== 'none' ? compareBy(p.then, p.thenAsc) : compareBy('title', true);
    return list.slice().sort((a, b) => first(a, b) || then(a, b));
  }

  // The groups of a list of books, by one option: [{ key, name, books }] and the books in no group.
  function groupOf(list, by, depth) {
    const groups = new Map();
    const loose = [];
    const add = (key, name, b) => {
      if (!groups.has(key)) groups.set(key, { key, name, books: [] });
      groups.get(key).books.push(b);
    };
    for (const b of list) {
      if (by === 'folder') {
        // in "כל הספרים", the first level is the libraries: by their ids, under their names
        const parts = placeOf(b);
        if (parts.length - 1 > depth) add(parts[depth], virtual() && depth === 0 ? owners.get(b).name : parts[depth], b);
        else loose.push(b);
      } else if (by === 'author') {
        if (b.authors?.length) b.authors.forEach((a) => add(a, a, b)); else loose.push(b);
      } else if (by === 'series') {
        if (b.series) add(b.series, b.series, b); else loose.push(b);
      } else if (by === 'subject') {
        if (b.subjects?.length) b.subjects.forEach((s) => add(s, s, b)); else loose.push(b);
      } else if (by === 'tag') {
        const tags = epvCard.tagsOf(b.bookId);
        if (tags.length) tags.forEach((t) => add(t, epvCard.tagName(t), b)); else loose.push(b);
      } else if (by === 'status') {
        const s = statusOf(b);
        add(s, STATUS[s], b);
      } else loose.push(b);
    }
    return { groups: [...groups.values()], loose };
  }

  // ---------- drawing ----------
  const norm = (s) => (s || '').replace(/[֑-ׇ]/g, '').toLocaleLowerCase('he');
  // Scope is navigation (back/forward), independent of the library's saved grouping and sort.
  let scope = 'all';
  const scopeName = () => scope.startsWith('tag:') ? scope.slice(4)
    : $('shelfNav').querySelector('[data-scope="' + scope + '"] span').textContent;
  function hasBookmark(id) {
    const raw = api.store.get('epv.marks:' + id);
    if (!raw) return false;
    try { return JSON.parse(raw).some(m => m.kind === 'bookmark'); } catch { return false; }
  }
  function scopeBooks(shown) {
    const counts = { all: shown.length, reading: 0, finished: 0, bookmarks: 0, favorites: 0 };
    const tags = new Map();
    let latest = null;
    const filtered = shown.filter(b => {
      const status = statusOf(b);
      const labels = epvCard.tagsOf(b.bookId);
      if (status === 'reading' && readAt(b) && !offContinue(b) && !b.error
          && (!latest || readAt(b) > readAt(latest))) latest = b;
      if (status === 'reading' || status === 'finished') counts[status]++;
      const saved = hasBookmark(b.bookId);
      if (saved) counts.bookmarks++;
      for (const t of labels) {
        if (t === epvCard.FAVORITE) counts.favorites++;
        else tags.set(t, (tags.get(t) || 0) + 1);
      }
      if (scope === 'favorites') return labels.includes(epvCard.FAVORITE);
      if (scope === 'bookmarks') return saved;
      if (scope.startsWith('tag:')) return labels.includes(scope.slice(4));
      return scope === 'all' || status === scope;
    });
    const tagBox = $('collectionTags');
    const entries = [...tags].sort(([a], [b]) => collator.compare(a, b));
    if (tagBox.dataset.list !== JSON.stringify(entries)) {
      tagBox.dataset.list = JSON.stringify(entries);
      tagBox.replaceChildren(...entries.map(([tag, n]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.scope = 'tag:' + tag;
        const label = document.createElement('span');
        label.textContent = tag;
        label.dir = 'auto';
        const count = document.createElement('small');
        count.textContent = n;
        button.append($('collectionsButton').querySelector('svg').cloneNode(true), label, count);
        return button;
      }));
    }
    for (const button of $('shelfNav').querySelectorAll('[data-scope]')) {
      const key = button.dataset.scope;
      button.setAttribute('aria-pressed', String(scope === key));
      const count = button.querySelector('small');
      if (!key.startsWith('tag:')) count.textContent = counts[key];
      // The heading already counts the active shelf. Keep the full total when viewing a subset.
      count.hidden = scope === key && !at.length && !$('shelfSearch').value.trim();
    }
    $('collectionsButton').setAttribute('aria-pressed', String(scope.startsWith('tag:') || scope === 'finished'));
    api.resume($('shelfResume'), latest && !at.length && scope === 'all' && !$('shelfSearch').value.trim()
      ? { title: latest.title, author: authorText(latest), bookId: latest.bookId, key: keyOf(latest) } : null);
    return filtered;
  }

  function initShelfNav() {
    const narrow = matchMedia('(max-width: 970px)');
    const menu = $('collectionsMenu');
    const toggle = $('shelfNavToggle');
    const key = 'epv.shelfNavHidden';
    let collapsed = api.store.get(key) === '1';
    function showNav() {
      // The same filters become the bottom bar on small screens.
      const hidden = collapsed && !narrow.matches;
      $('shelfNav').hidden = hidden;
      toggle.setAttribute('aria-expanded', String(!hidden));
      toggle.title = toggle.ariaLabel = hidden ? T('הצגת סרגל הצד') : T('הסתרת סרגל הצד');
    }
    toggle.addEventListener('click', () => {
      collapsed = !collapsed;
      api.store.set(key, collapsed ? '1' : null);
      showNav();
    });
    addEventListener('storage', e => {
      if (e.key !== key && e.key !== null) return;
      collapsed = api.store.get(key) === '1';
      showNav();
    });
    const adapt = () => {
      showNav();
      if (narrow.matches) menu.popover = 'auto';
      else menu.removeAttribute('popover');
    };
    adapt();
    narrow.addEventListener('change', adapt);
    $('shelfNav').addEventListener('click', e => {
      const button = e.target.closest('[data-scope]');
      if (!button) return;
      if (menu.matches(':popover-open')) menu.hidePopover();
      remember();
      deepClose();
      scope = button.dataset.scope;
      at = [];
      $('shelfSearch').value = '';
      render();
      $('empty').scrollTop = 0;
    });
    $('shelfResume').querySelector('button').addEventListener('click', () => openKey($('shelfResume').dataset.key));
    $('favoriteBook').addEventListener('click', () => {
      const b = bookAt($('shelfMark').dataset.key);
      $('shelfMark').hidePopover();
      if (!b) return;
      epvCard.toggleFavorite(b.bookId, libOf(b));
      render();
    });
    $('phoneDensity').addEventListener('click', e => {
      const count = e.target.closest('button')?.dataset.columnsPhone;
      if (!count) return;
      api.store.set('epv.phoneColumns', count);
      renderView();
    });
  }
  function visible(shown = ofTypes(books, prefs().types)) {
    const q = norm($('shelfSearch').value.trim());
    if (!q) return shown;
    return shown.filter((b) => norm([b.title, authorText(b), b.series, ...(b.subjects || []), ...epvCard.tagsOf(b.bookId).map(epvCard.tagName), b.path,
      virtual() ? libOf(b)?.name : ''].join(' ')).includes(q));
  }
  // the library a book is in, with the sign of a library - as the search of "כל הספריות" shows it
  function libLine(b, cls) {
    const where = document.createElement('div');
    where.className = cls + ' hit-lib';
    where.title = T('בספרייה „{name}”', { name: libOf(b)?.name || '' });
    where.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v16M9 4v16M14 5l4 15M20 20H3"/></svg>';
    const name = document.createElement('span');
    name.textContent = libOf(b)?.name || '';
    where.append(name);
    return where;
  }

  function coverEl(b, small) {
    const c = document.createElement('div');
    c.className = 'shelf-cover' + (small ? ' small' : '');
    if (b.cover) {
      const img = document.createElement('img');
      img.src = b.cover;
      img.alt = '';
      img.loading = 'lazy';
      c.append(img);
    } else {
      // a cover drawn from the title, as Readest draws one for a book without a cover
      let h = 0;
      for (const ch of b.title || '') h = (h * 31 + ch.charCodeAt(0)) % 360;
      c.classList.add('drawn');
      c.style.setProperty('--hue', String(h));
      const t = document.createElement('span');
      t.textContent = b.title;
      const a = document.createElement('small');
      a.textContent = authorText(b);
      c.append(t, a);
    }
    return c;
  }

  function bookTile(b, view, inSeries) {
    const el = document.createElement('div');
    el.className = 'shelf-book';
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.dataset.key = keyOf(b);
    el.title = b.title + (authorText(b) ? ' — ' + authorText(b) : '') + '\n' + (virtual() ? libOf(b)?.name + ' › ' : '') + b.path;
    // its name for a screen reader - a cover shown alone says nothing
    el.setAttribute('aria-label', [b.title, authorText(b), statusText(b)].filter(Boolean).join(', '));
    const title = document.createElement('div');
    title.className = 'shelf-title';
    title.textContent = b.title + (inSeries && b.seriesIndex != null ? ' #' + b.seriesIndex : '');
    const author = document.createElement('div');
    author.className = 'shelf-author';
    author.textContent = authorText(b);
    const st = statusOf(b);
    const p = progressOf(b);
    const meta = document.createElement('div');
    meta.className = 'shelf-meta';
    if (st === 'reading') {
      const bar = document.createElement('span');
      bar.className = 'shelf-bar';
      bar.style.setProperty('--f', String(p));
      meta.append(bar, Math.round(p * 100) + '%');
    } else {
      const badge = document.createElement('span');
      badge.className = 'shelf-badge ' + st;
      badge.textContent = st === 'unread' ? T('טרם נקרא') : STATUS[st];
      meta.append(badge);
    }
    if (b.error) meta.append(T(' · לא נקרא כראוי'));
    // the "i" of the book: its card
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'shelf-info';
    more.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.2"/></svg>';
    more.title = T('פרטי הספר');
    more.setAttribute('aria-label', T('פרטי הספר: {title}', { title: b.title }));
    if (view === 'table') {
      el.setAttribute('role', 'row');
      el.removeAttribute('aria-label');   // its cells say it
      const series = b.series ? b.series + (b.seriesIndex != null ? ' #' + b.seriesIndex : '') : '';
      el.append(cell('cover', coverEl(b, true)), cell('title', title), cell('author', author), cell('series', series),
        ...(virtual() ? [cell('library', libOf(b)?.name || '')] : []), cell('progress', meta),
        cell('read', when(readAt(b))), cell('added', when(b.added)), cell('size', sizeText(b.size)), cell('more', more));
    } else if (view === 'list') {
      const text = document.createElement('div');
      text.className = 'shelf-text';
      const extra = document.createElement('div');
      extra.className = 'shelf-extra';
      extra.textContent = [virtual() ? libOf(b)?.name : '', b.series ? b.series + (b.seriesIndex != null ? ' #' + b.seriesIndex : '') : '', (b.subjects || []).slice(0, 3).join(', '),
        epvCard.tagsOf(b.bookId).map((t) => '#' + epvCard.tagName(t)).join(' ')].filter(Boolean).join(' · ');
      text.append(title, author, extra, meta);
      el.append(coverEl(b, true), text, more);
    } else {
      const cover = coverEl(b);
      // shown when only the covers are: how far in, on the cover's lower edge
      if (st === 'reading') {
        const bar = document.createElement('span');
        bar.className = 'cover-bar';
        bar.style.setProperty('--f', String(p));
        cover.append(bar);
      }
      // in "כל הספרים", under the author: the library it is in
      el.append(cover, title, author, ...(virtual() ? [libLine(b, 'shelf-lib')] : []), meta, more);
    }
    return el;
  }
  function cell(column, ...content) {
    const c = document.createElement('span');
    c.className = 'td td-' + column;
    c.setAttribute('role', 'cell');
    c.append(...content);
    return c;
  }

  // The table's head: a column's name sorts by it, and again the other way.
  // "כל הספרים" has a column of the library, after the series.
  const COLUMNS = [['cover', ''], ['title', T('שם')], ['author', T('מחבר')], ['series', T('סדרה')], ['progress', T('התקדמות')],
    ['read', T('נקרא לאחרונה')], ['added', T('נוסף')], ['size', T('גודל')], ['more', '']];
  const columns = () => (virtual() ? [...COLUMNS.slice(0, 4), ['library', T('ספרייה')], ...COLUMNS.slice(4)] : COLUMNS);
  function tableHead(p) {
    const row = document.createElement('div');
    row.className = 'shelf-thead';
    row.setAttribute('role', 'row');
    for (const [key, label] of columns()) {
      const th = document.createElement('span');
      th.className = 'th td-' + key;
      th.setAttribute('role', 'columnheader');
      if (label) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.sortBy = key;
        b.title = T('מיון לפי {label}', { label });
        b.textContent = label;
        if (p.sort === key) {
          th.setAttribute('aria-sort', p.asc ? 'ascending' : 'descending');
          const arrow = document.createElement('span');
          arrow.className = 'th-arrow';
          arrow.setAttribute('aria-hidden', 'true');
          arrow.textContent = p.asc ? '↑' : '↓';
          b.append(arrow);
        }
        th.append(b);
      }
      row.append(th);
    }
    return row;
  }
  // Another sort, from the table's head or from the menu: names from א, numbers and dates from the most.
  function sortBy(key) {
    const { then } = prefs();
    choose('sort', key);
    choose('asc', String(NAMED.includes(key)));
    if (then === key) choose('then', 'none');
  }
  function sortByColumn(key) {
    const p = prefs();
    if (p.sort === key) choose('asc', String(!p.asc));
    else sortBy(key);
    render();
    $('shelfItems').querySelector(`[data-sort-by="${key}"]`)?.focus();
  }

  function groupTile(g, view) {
    const el = document.createElement('div');
    el.className = 'shelf-group';
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.dataset.key = g.key;
    el.dataset.name = g.name;
    el.title = g.name;
    const grid = document.createElement('div');
    grid.className = 'shelf-collage';
    for (const b of g.books.slice(0, view === 'list' ? 6 : 4)) grid.append(coverEl(b, true));
    const name = document.createElement('div');
    name.className = 'shelf-title';
    name.textContent = g.name;
    const count = document.createElement('div');
    count.className = 'shelf-author';
    count.textContent = g.books.length === 1 ? T('ספר אחד') : T('{n} ספרים', { n: g.books.length });
    if (view === 'table') {
      el.setAttribute('role', 'row');
      el.append(cell('cover', coverEl(g.books[0], true)), cell('title', name), cell('count', count));
    } else if (view === 'list') {
      const text = document.createElement('div');
      text.className = 'shelf-text';
      text.append(name, count);
      el.append(grid, text);
    } else el.append(grid, name, count);
    return el;
  }

  // The look of the shelf, from the choices: drawn again with no new tiles when the size changes.
  function applyLook(p) {
    const items = $('shelfItems');
    const tiny = p.view === 'grid' && p.size <= SIZE.tiny;
    items.className = ['shelf', p.view, virtual() && 'all-books', p.view === 'list' && p.density === 'compact' && 'compact',
      p.view === 'grid' && 'under-' + (tiny ? 'none' : p.under), p.view !== 'table' && p.fit === 'whole' && 'whole'].filter(Boolean).join(' ');
    items.style.setProperty('--tile', p.size + 'px');
    if (p.view === 'table') {
      items.setAttribute('role', 'table');
      items.setAttribute('aria-label', virtual() ? ALL_NAME : T('ספרי הספרייה'));
    } else {
      items.removeAttribute('role');
      items.removeAttribute('aria-label');
    }
  }
  // The size, as the slider moves or the fingers pinch: shown at once, kept when it rests.
  let sizeNow = null;
  let sizeTimer = 0;
  function setSize(n) {
    sizeNow = Math.min(SIZE.max, Math.max(SIZE.min, n));
    applyLook({ ...prefs(), size: Math.round(sizeNow) });
    $('shelfSize').value = String(Math.round(sizeNow));
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => { choose('size', String(Math.round(sizeNow))); sizeNow = null; }, 250);
  }

  function render() {
    if ($('shelf').hidden || !current) return;
    const p = prefs();
    const source = ofTypes(books, p.types);
    let list = visible(scopeBooks(source));
    // inside the groups entered
    at.forEach((g, depth) => {
      list = groupOf(list, g.by, g.by === 'folder' ? depth : 0).groups.find((x) => x.key === g.key)?.books || [];
    });
    // inside an author, series... no more groups; and a search finds books, not the groups they are in - the
    // book itself, a click away, with its library under it in "כל הספרים"
    const by = (at.length && at[0].by !== 'folder') || $('shelfSearch').value.trim() ? 'none' : p.group;
    const inSeries = at.length && at.at(-1).by === 'series';
    const { groups, loose } = groupOf(list, by, at.length);
    // groups in the order of their books: by name for the keys that are names, else by their first book
    const named = NAMED.includes(p.sort);
    groups.forEach((g) => { g.books = sortBooks(g.books, p, by === 'series'); });
    if (by === 'status') groups.sort((a, b) => Object.keys(STATUS).indexOf(a.key) - Object.keys(STATUS).indexOf(b.key));
    else if (named) groups.sort((a, b) => (p.asc ? 1 : -1) * collator.compare(a.name, b.name));
    else groups.sort((a, b) => compareBy(p.sort, p.asc)(a.books[0], b.books[0]));
    const items = $('shelfItems');
    applyLook(p);
    items.replaceChildren(...(p.view === 'table' ? [tableHead(p)] : []), ...groups.map((g) => groupTile(g, p.view)), ...sortBooks(loose, p, inSeries).map((b) => bookTile(b, p.view, inSeries)));
    $('shelfHeading').textContent = $('shelfSearch').value.trim() ? T('תוצאות') : scopeName();
    $('shelfCount').textContent = list.length;
    $('shelfCount').title = booksText(list.length);
    $('shelfEmpty').hidden = !!(groups.length || loose.length) || !!scanning || (virtual() && !!progress.size);
    $('shelfEmpty').textContent = $('shelfSearch').value.trim() ? (virtual() ? T('לא נמצא ספר כזה באף ספרייה.') : T('לא נמצא ספר כזה בספרייה.'))
      : scope === 'favorites' ? T('כדי להוסיף למועדפים, פתחו את פרטי הספר ובחרו ״הוספה למועדפים״.')
      : scope !== 'all' ? T('אין ספרים במסנן הזה.') : virtual() ? T('אין ספרים בספריות.') : T('אין ספרים בתיקייה הזו.');
    renderPath();
    shownSearch = $('shelfSearch').value;
    renderView();
    deepOffer();
    // the books marked: of this library, and still in it
    if (bookPicksOf !== current.id) bookPicks.clear();
    for (const k of [...bookPicks]) if (!bookAt(k)) bookPicks.delete(k);
    showBookPicks();
  }
  // "חיפוש „…” בתוך הטקסט של הספרים", under the search box while words are typed in it - not for the words whose
  // search inside the books is shown already
  function deepOffer() {
    const q = $('shelfSearch').value.trim();
    $('shelfDeep').hidden = q.length < 2 || (!$('deepBox').hidden && lastDeep?.query === q);
    $('shelfDeepText').textContent = virtual() ? T('חיפוש „{q}” בתוך הטקסט של הספרים בכל הספריות', { q })
      : T('חיפוש „{q}” בתוך הטקסט של הספרים בספרייה', { q });
  }
  // The path in the head: ספריות › the library › the groups entered › the search inside the books. Each place
  // on it goes back to it; the last is where you are.
  function renderPath() {
    const deepOn = !$('deepBox').hidden;
    const folder = $('shelfFolder');
    folder.textContent = current.name;
    folder.disabled = !at.length && !deepOn;
    folder.title = folder.disabled ? '' : T('חזרה לראש „{name}”', { name: current.name });
    if (folder.disabled) folder.setAttribute('aria-current', 'location'); else folder.removeAttribute('aria-current');
    const crumb = (text, depth, last) => {
      const sep = document.createElement('span');
      sep.className = 'shelf-sep';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '›';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'shelf-crumb';
      if (depth != null) b.dataset.depth = String(depth);
      b.textContent = text;
      b.title = text;
      b.disabled = last;
      if (last) b.setAttribute('aria-current', 'location');
      return [sep, b];
    };
    $('shelfCrumbs').replaceChildren(...at.flatMap((g, i) => crumb(g.name, i + 1, i === at.length - 1 && !deepOn)),
      ...(deepOn ? crumb(T('בתוך הספרים: „{query}”', { query: lastDeep?.query || '' }), null, true) : []));
  }

  function showStatus(text) {
    $('shelfStatus').hidden = !text;
    $('shelfStatus').replaceChildren(text);
  }

  // the view menu, as Readest's: view, group by, sort by, then by, order
  function renderView() {
    const p = prefs();
    const fill = (box, options, current, key) => {
      box.replaceChildren(...options.map(([value, label]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-item';
        b.dataset.key = key;
        b.dataset.value = value;
        b.setAttribute('aria-pressed', String(value === current));
        b.textContent = label;
        return b;
      }));
    };
    for (const b of $('shelfModes').querySelectorAll('[data-value]')) b.setAttribute('aria-pressed', String(b.dataset.value === p.view));
    const phoneCols = api.store.get('epv.phoneColumns') === '3' ? '3' : '2';
    $('shelfItems').dataset.columnsPhone = phoneCols;
    for (const b of $('phoneDensity').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.columnsPhone === phoneCols));
    $('shelfGridLook').hidden = p.view !== 'grid';
    $('shelfSizeRow').hidden = p.view !== 'grid';   // the size of the covers: in tiles only
    $('shelfListLook').hidden = p.view !== 'list';
    $('shelfFitLook').hidden = p.view === 'table';
    if (sizeNow === null) $('shelfSize').value = String(p.size);
    fill($('shelfUnder'), [['full', T('שם, מחבר ומצב הקריאה')], ['names', T('שם ומחבר')], ['none', T('רק הכריכה')]], p.under, 'under');
    fill($('shelfDensity'), [['roomy', T('מרווחת')], ['compact', T('צפופה')]], p.density, 'density');
    fill($('shelfFit'), [['crop', T('גובה אחיד')], ['whole', T('כריכה שלמה')]], p.fit, 'fit');
    // in "כל הספרים", the groups by folder start with the libraries
    const groupNames = virtual() ? GROUPS.map(([k, v]) => [k, k === 'folder' ? T('ספריות ותיקיות') : v]) : GROUPS;
    fill($('shelfGroups'), groupNames, p.group, 'group');
    fill($('shelfSorts'), sorts(), p.sort, 'sort');
    fill($('shelfThens'), [['none', T('בלי')], ...sorts().filter((s) => s[0] !== p.sort)], p.then, 'then');
    fill($('shelfOrder'), [['true', T('עולה')], ['false', T('יורד')]], String(p.asc), 'asc');
    // the kinds of files: in a library that has both
    const both = mixed(books);
    $('shelfTypesLook').hidden = !both;
    fill($('shelfTypes'), [['epub', 'EPUB'], ['pdf', 'PDF'], ['all', T('שניהם')]], p.types, 'types');
    const sortName = sorts().find((s) => s[0] === p.sort)[1];
    $('shelfViewBtn').querySelector('span').textContent = groupNames.find((g) => g[0] === p.group)[1] + ' · ' + sortName
      + (both && p.types !== 'epub' ? ' · ' + (p.types === 'pdf' ? 'PDF' : T('EPUB ו־PDF')) : '');
    $('shelfSortNow').textContent = '· ' + sortName + (p.asc ? ' ↑' : ' ↓');
    $('shelfThenNow').textContent = p.then === 'none' ? '' : '· ' + sorts().find((s) => s[0] === p.then)[1];
    // what is said of one library, and is not so of all of them - nor of "הספרים שלי" of the site (inapp.js):
    // kept in the browser, it has no folder to refresh from, and it is never taken off the list
    const mine = !!window.epvInApp && current?.id === epvInApp.LIB_ID;
    $('shelfForget').hidden = virtual() || mine;
    $('shelfForget').previousElementSibling.hidden = virtual() || mine;
    $('shelfRefresh').hidden = mine;
    // and its "+" (inapp.js), which adds books to it: on its shelf alone - on a computer there are others
    const plus = document.getElementById('inappAdd');
    if (plus) plus.hidden = !mine;
    $('shelfSearch').placeholder = virtual() ? T('חיפוש בכל הספרים') : T('חיפוש בספרייה');
    $('shelfSearch').setAttribute('aria-label', $('shelfSearch').placeholder);
    $('shelfDeep').title = virtual() ? T('חיפוש המילים בתוך הטקסט של כל הספרים, בכל הספריות') : T('חיפוש המילים בתוך הטקסט של כל הספרים בספרייה');
    $('shelfRefresh').title = virtual() ? T('רענון כל הספריות: ספרים חדשים, שהשתנו או שנמחקו בתיקיות') : T('רענון: ספרים חדשים או שהשתנו בתיקייה');
  }

  // ---------- the libraries ----------
  // [{ id, name, root, added }] in IndexedDB ('libraries'), and the books of each in 'libCache:<id>'.
  const sameEntry = async (a, b) => { try { return !!a && !!b && (await a.isSameEntry(b)); } catch (e) { return false; } };
  async function list() {
    let libs = await api.idbGet('libraries');
    if (window.epvInApp) return epvInApp.withShelf(libs, api.idbPut);   // a phone: "הספרים שלי" (inapp.js)
    if (Array.isArray(libs)) return libs;
    libs = [];
    const old = await api.idbGet('libRoot');   // the one library of the first version
    if (old) {
      libs.push({ id: 'lib1', name: old.name, root: old, added: Date.now() });
      const cache = await api.idbGet('libCache');
      if (cache) await api.idbPut('libCache:lib1', cache);
      await api.idbPut('libRoot', null);
      await api.idbPut('libCache', null);
    }
    await api.idbPut('libraries', libs);
    return libs;
  }
  // how many books a library had at its last scan, for the lists
  async function count(id) {
    const cache = await cacheOf(id);
    return Array.isArray(cache?.books) ? ofTypes(cache.books, typesOf(id)).length : null;
  }
  // ---------- a library whose folder is gone ----------
  // Chrome keeps a folder by its place on the disk: renamed or moved there (by the Finder, by a program), the
  // folder kept is found no more - every reading of it fails with NotFoundError - though its books are still
  // listed here. Such a library says so on its square and in its status line, and a book of it opened asks
  // for the folder: "מצא את התיקייה…" connects the same library - its books, places, marks and settings - to
  // the folder where it is now. (Without permission to read the folder, whether it is there is not known.)
  const lostSeen = new Map();   // library id -> [when, gone?]: the squares are drawn again and again while libraries are read
  async function gone(dir) {
    if (!dir?.entries) return false;
    try { await dir.entries().next(); return false; } catch (e) { return e?.name === 'NotFoundError'; }
  }
  async function lostOf(lib, fresh) {
    if (!lib?.root || lib.id === ALL) return false;
    const seen = lostSeen.get(lib.id);
    if (!fresh && seen && Date.now() - seen[0] < 4000) return seen[1];
    const out = await gone(lib.root);
    lostSeen.set(lib.id, [Date.now(), out]);
    return out;
  }
  // The question, when a book of such a library is opened: again() - the opening, once the folder is found.
  function askLost(lib, again) {
    const dlg = $('lostDialog');
    $('lostTitle').textContent = T('התיקייה של הספרייה „{name}” לא נמצאה', { name: lib.name });
    $('lostText').textContent = T('היא לא נמצאת יותר במקום שבו הייתה, בשם „{name}”: אולי השם שלה שונה, או שהיא הועברה. בחר אותה במקום שבו היא עכשיו, והספרייה תמשיך כמו שהייתה — עם ההתקדמות, הסימונים וההגדרות.', { name: lib.root.name });
    $('lostFind').onclick = async () => {
      dlg.close();
      if ((await relink(lib)) && again) await again();
    };
    dlg.showModal();
    $('lostFind').focus();
  }
  // The folder of a library, chosen again where it is now - the library stays the same one. The folder must
  // hold at least one of its books, and be no other library. True when connected.
  async function relink(lib) {
    if (!lib) return false;
    let dir;
    try {
      dir = await api.pick('showDirectoryPicker', { id: 'epv-library', mode: 'readwrite' });
    } catch (e) {
      if (e.name !== 'AbortError') api.toast(api.reason(e), 'error');
      return false;
    }
    const libs = await list();
    const me = libs.find((l) => l.id === lib.id);
    if (!me) return false;
    const other = await within(dir, libs.filter((l) => l !== me));
    if (other) {
      api.toast((await sameEntry(other.root, dir)) ? T('„{name}” היא כבר הספרייה „{library}”', { name: dir.name, library: other.name })
        : T('„{name}” כבר בתוך הספרייה „{library}”', { name: dir.name, library: other.name }), 'error');
      return false;
    }
    const cache = await cacheOf(lib.id);
    const kept = Array.isArray(cache?.books) ? cache.books : [];
    let found = !kept.length;
    for (const b of kept.slice(0, 40)) {
      if (found) break;
      try { await handleIn(dir, b.path); found = true; } catch (e) { /* not this one */ }
    }
    if (!found) {
      api.toast(T('בתיקייה „{name}” אין אף ספר מהספרייה „{name2}” — זו לא התיקייה שלה', { name: dir.name, name2: lib.name }), 'error');
      return false;
    }
    const was = me.root?.name;
    me.root = dir;
    if (me.name === was) me.name = dir.name;   // named after its folder, it follows the folder's new name
    await api.idbPut('libraries', libs);
    if (cache) await api.idbPut('libCache:' + lib.id, { ...cache, root: dir.name });
    lostSeen.delete(lib.id);
    await api.sync.pull(me).catch(() => {});   // its memory, kept in the folder, came with it
    if (current?.id === lib.id) {
      current = me;
      root = dir;
      showStatus('');
      render();
      scan().catch((e) => console.error(e));
    } else {
      if (virtual()) { parts = await readParts(null); joinParts(); render(); }
      scanQuietly(lib.id);
    }
    notify();
    api.toast(T('הספרייה „{name}” מחוברת עכשיו לתיקייה „{name2}”', { name: me.name, name2: dir.name }));
    return true;
  }
  // in its status line: what happened, and the way to the folder
  function showLost(lib) {
    if (current?.id !== lib.id) return;
    const say = document.createElement('span');
    say.textContent = T('התיקייה „{name}” לא נמצאה — אולי השם שלה שונה, או שהיא הועברה. ', { name: lib.root.name });
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = T('מצא את התיקייה…');
    b.addEventListener('click', () => relink(current?.id === lib.id ? current : lib));
    $('shelfStatus').hidden = false;
    $('shelfStatus').replaceChildren(say, b);
  }

  // ---------- several libraries marked, and taken off the list together ----------
  // ⌘-click (Ctrl on Windows) marks a library's square, or unmarks it; shift-click marks every square from the
  // one marked last to it; "סמן" in a square's menu marks it too. While any is marked a click marks or
  // unmarks, as in the Photos' "בחר"; a bar beside the libraries says how many, takes them off the list
  // (so does Delete), or ends the marking (so does Escape). "כל הספרים" and "הוסף ספרייה" are not marked.
  const picked = new Set();
  let pickedLast = null;
  function pickClick(e, tile) {
    const id = tile?.dataset.id;
    if (!id || id === ALL || tile.classList.contains('lib-add')) return false;
    if (!(e.metaKey || e.ctrlKey || e.shiftKey || picked.size)) return false;
    const ids = [...tile.parentElement.querySelectorAll('.lib-tile')].map((t) => t.dataset.id).filter((x) => x && x !== ALL);
    const a = ids.indexOf(pickedLast);
    if (e.shiftKey && a >= 0) {
      const b = ids.indexOf(id);
      for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) picked.add(x);
    } else if (picked.has(id)) {
      picked.delete(id);
    } else {
      picked.add(id);
    }
    pickedLast = id;
    showPicked();
    return true;
  }
  function pick(id) {
    picked.add(id);
    pickedLast = id;
    showPicked();
  }
  function unpick() {
    if (!picked.size) return;
    picked.clear();
    pickedLast = null;
    showPicked();
  }
  function markPicked(t) {
    const id = t.dataset.id;
    if (!id || id === ALL) return;
    t.classList.toggle('picked', picked.has(id));
    if (picked.size) t.setAttribute('aria-pressed', String(picked.has(id)));
    else t.removeAttribute('aria-pressed');
  }
  function showPicked() {
    for (const t of document.querySelectorAll('#libsList .lib-tile, #allLibsGrid .lib-tile')) markPicked(t);
    for (const where of ['libsPicked', 'allLibsPicked']) {
      const bar = $(where);
      if (!bar) continue;
      bar.hidden = !picked.size;
      if (!picked.size) { bar.replaceChildren(); continue; }
      const say = document.createElement('span');
      say.textContent = picked.size === 1 ? T('ספרייה אחת מסומנת — לחיצה על ריבוע מסמנת או מבטלת')
        : T('{n} ספריות מסומנות — לחיצה על ריבוע מסמנת או מבטלת', { n: picked.size });
      const off = document.createElement('button');
      off.type = 'button';
      off.className = 'btn';
      off.textContent = T('הסר מהרשימה…');
      off.addEventListener('click', forgetPicked);
      const done = document.createElement('button');
      done.type = 'button';
      done.className = 'btn ghost';
      done.textContent = T('סיום');
      done.addEventListener('click', unpick);
      bar.replaceChildren(say, off, done);
    }
  }
  async function forgetPicked() {
    const libs = (await list()).filter((l) => picked.has(l.id));
    if (!libs.length) { unpick(); return; }
    const names = libs.map((l) => T('„{name}”', { name: l.name })).join(', ');
    if (!confirm(libs.length === 1 ? T('להסיר את הספרייה {names} מהרשימה? הספרים עצמם לא נמחקים.', { names })
      : T('להסיר {n} ספריות מהרשימה: {names}? הספרים עצמם לא נמחקים.', { n: libs.length, names }))) return;
    for (const l of libs) {
      await remove(l.id);
      if (from === l.id) from = null;
    }
    picked.clear();
    pickedLast = null;
    showPicked();
    notify();   // their squares off the start screen, "כל הספריות" and the file menu
    api.toast(libs.length === 1 ? T('הספרייה {names} הוסרה מהרשימה', { names }) : T('{n} ספריות הוסרו מהרשימה', { n: libs.length }));
  }

  // The library a folder is already in: the same folder, or one above it. A folder in a library would show
  // its books twice; a folder above one is a library of its own, larger.
  async function within(dir, libs) {
    for (const l of libs) {
      if (await sameEntry(l.root, dir)) return l;
      try { if (await l.root.resolve(dir)) return l; } catch (e) {}
    }
    return null;
  }
  function newLib(dir) {
    return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: dir.name, root: dir, added: Date.now() };
  }
  // Whether a folder holds a book, anywhere under it: the walk stops at the first.
  async function hasBook(dir) {
    for await (const [name, child] of dir.entries()) {
      if (name.startsWith('.')) continue;
      if (/\.epub$/i.test(name) || (child.kind === 'file' && /\.pdf$/i.test(name))) return true;
      if (child.kind === 'directory' && (await hasBook(child))) return true;
    }
    return false;
  }
  // A folder chosen as a library - or, if it is one already or inside one, that library: its id, or null. A
  // folder of folders of books (two or more of them with books) asks which of them are to be libraries, or
  // all of it one library (chooseIn): then what addMany returns.
  async function add() {
    let dir;
    try {
      // writing too: the reader's memory of its books is kept in the folder (sync.js)
      dir = await api.pick('showDirectoryPicker', { id: 'epv-library', mode: 'readwrite' });
    } catch (e) {
      if (e.name !== 'AbortError') api.toast(api.reason(e), 'error');
      return null;
    }
    const libs = await list();
    const owner = await within(dir, libs);
    if (owner) {
      if (!(await sameEntry(owner.root, dir))) api.toast(T('„{name}” כבר בתוך הספרייה „{name2}”', { name: dir.name, name2: owner.name }));
      return owner.id;
    }
    let subs = 0;
    try {
      for await (const [name, child] of dir.entries()) {
        if (child.kind !== 'directory' || name.startsWith('.') || /\.epub$/i.test(name)) continue;
        if ((await hasBook(child)) && ++subs > 1) break;
      }
    } catch (e) { /* read as one library, as before */ }
    if (subs > 1) return chooseIn(dir);
    const lib = newLib(dir);
    libs.push(lib);
    await api.idbPut('libraries', libs);
    return lib.id;
  }
  // Several folders as libraries at once (dropped together, or chosen in a folder): each one a library,
  // except one that is a library already or inside one - or inside another of those given. The new ones are
  // read in the background. { added: [ids], skipped: [{ name, owner, same }] } - same: it is that library.
  async function addMany(dirs) {
    const libs = await list();
    const added = [];
    const skipped = [];
    next: for (const [i, dir] of dirs.entries()) {
      let owner = await within(dir, libs);
      for (const [j, d] of dirs.entries()) {
        if (owner || j === i) continue;
        if (await sameEntry(d, dir)) {
          if (j < i) continue next;   // the same folder twice: the first is kept
          continue;
        }
        try { if (await d.resolve(dir)) owner = d; } catch (e) {}
      }
      if (owner) { skipped.push({ name: dir.name, owner: owner.name, same: await sameEntry(owner.root || owner, dir) }); continue; }
      const lib = newLib(dir);
      libs.push(lib);
      added.push(lib.id);
    }
    if (added.length) await api.idbPut('libraries', libs);
    for (const id of added) scanQuietly(id);
    return { added, skipped };
  }

  // Libraries from the folders in one folder: it is listed, and its folders that hold books are offered, each
  // with how many - those that are a library already, or inside one, are shown as such - or the whole folder,
  // one library. Chosen and added, they are read in the background. What addMany returns; null when nothing
  // was added.
  async function chooseIn(dir) {
    const dlg = $('libPick');
    const rows = $('libPickList');
    const note = $('libPickNote');
    const go = $('libPickAdd');
    $('libPickTitle').textContent = T('ספריות מתוך „{name}”', { name: dir.name });
    rows.replaceChildren();
    note.textContent = T('סופר את הספרים בתיקייה…');
    go.disabled = true;
    go.textContent = T('הוסף');
    $('libPickWhole').hidden = true;
    $('libPickWhole').textContent = T('הוסף את כל „{name}” כספרייה אחת', { name: dir.name });
    dlg.returnValue = '';
    dlg.showModal();
    const closed = new Promise((resolve) => dlg.addEventListener('close', resolve, { once: true }));
    const found = await walk(dir, '', []).catch(() => []);
    // the books by the folder they are in, at the first level; those right in the folder by themselves
    const by = new Map();
    let loose = 0;
    for (const [path] of found) {
      const cut = path.indexOf('/');
      if (cut < 0) loose++;
      else by.set(path.slice(0, cut), (by.get(path.slice(0, cut)) || 0) + 1);
    }
    const libs = await list();
    const subs = [];
    for (const name of [...by.keys()].sort(collator.compare)) {
      const sub = await dir.getDirectoryHandle(name);
      const owner = await within(sub, libs);
      const row = document.createElement('label');
      row.className = 'pick-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !owner;
      box.disabled = !!owner;
      const text = document.createElement('span');
      text.className = 'pick-name';
      text.textContent = name;
      const n = document.createElement('small');
      n.textContent = booksText(by.get(name)) + (owner ? ' · ' + (await sameEntry(owner.root, sub) ? T('כבר ספרייה') : T('כבר בתוך הספרייה „{name}”', { name: owner.name })) : '');
      row.append(box, text, n);
      rows.append(row);
      subs.push({ box, sub });
    }
    const update = () => {
      const k = subs.filter((x) => x.box.checked).length;
      go.disabled = !k;
      go.textContent = k === 1 ? T('הוסף ספרייה אחת') : T('הוסף {k} ספריות', { k });
    };
    rows.onchange = update;
    update();
    if (!go.disabled) go.focus();   // Enter adds them
    $('libPickWhole').hidden = !found.length;
    if (!subs.length) {
      note.textContent = found.length ? T('אין בתיקייה הזו תיקיות שיש בהן ספרים; אפשר להוסיף אותה כספרייה אחת.')
        : T('אין בתיקייה הזו תיקיות שיש בהן ספרים.');
    } else {
      note.textContent = !loose ? '' : loose === 1 ? T('ספר אחד יושב ישירות ב„{name}” — הוא לא ייכנס לאף אחת מהספריות שמסמנים כאן.', { name: dir.name })
        : T('{loose} ספרים יושבים ישירות ב„{name}” — הם לא ייכנסו לאף אחת מהספריות שמסמנים כאן.', { loose, name: dir.name });
    }
    await closed;
    if (dlg.returnValue === 'whole') return addMany([dir]);
    if (dlg.returnValue !== 'add') return null;
    return addMany(subs.filter((x) => x.box.checked).map((x) => x.sub));
  }
  const booksText = (n) => (n === 1 ? T('ספר אחד') : T('{n} ספרים', { n }));

  // ---------- a square for each library, of its covers: on the start screen, and on "כל הספריות" ----------
  // As many covers as the square holds (its size is the reader's: six and nine at first, on the start screen
  // and on "כל הספריות") - the books being read first, the last read first, then the last added - and on the
  // last, how many more there are; its name, how many books and how many being read; while
  // it is read, how far.
  // "הספרים שלי" of the site on a computer (inapp.js), read again behind its square once a page: a book added is
  // counted only once it is read, in the background after it opened (inapp.js: receive) - and a page closed
  // before that, or reloaded, kept the count of before. Its books are in the browser: what is read again is only
  // a book not counted yet.
  let mineChecked = false;
  async function libData() {
    const libs = await list();
    if (!mineChecked && window.epvInApp?.folders && libs.some((l) => l.id === epvInApp.LIB_ID)) {
      mineChecked = true;
      scanQuietly(epvInApp.LIB_ID, { shy: true });
    }
    return Promise.all(libs.map(async (lib) => {
      const cache = await cacheOf(lib.id);
      return { lib, cached: !!cache, books: Array.isArray(cache?.books) ? cache.books : [], lost: await lostOf(lib) };
    }));
  }
  function libTile({ lib, cached, books: every, lost }, n) {
    const all = ofTypes(every, typesOf(lib.id));
    const reading = all.filter((b) => statusOf(b) === 'reading');
    const order = [...all].sort((a, b) => (statusOf(b) === 'reading') - (statusOf(a) === 'reading') || readAt(b) - readAt(a)
      || (b.added || 0) - (a.added || 0) || collator.compare(a.path, b.path));
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'lib-tile';
    el.dataset.id = lib.id;
    const grid = document.createElement('span');
    grid.className = 'lib-collage';
    const shown = order.slice(0, n);
    shown.forEach((b, i) => {
      const c = coverEl(b, true);
      if (i === n - 1 && all.length > n) {
        const more = document.createElement('span');
        more.className = 'lib-more';
        more.textContent = '+' + (all.length - n + 1);
        c.append(more);
      }
      grid.append(c);
    });
    for (let i = shown.length; i < n; i++) {
      const slot = document.createElement('span');
      slot.className = 'lib-slot';
      grid.append(slot);
    }
    const name = document.createElement('span');
    name.className = 'lib-name';
    name.textContent = lib.name;
    const meta = document.createElement('span');
    meta.className = 'lib-meta';
    const p = progress.get(lib.id);
    const parts = [];
    if (all.length || !p) parts.push(cached ? booksText(all.length) : T('עוד לא נקראה'));
    if (reading.length) parts.push(T('{n} בקריאה', { n: reading.length }));
    if (p) parts.push(p.total ? T('סורק… {done} מתוך {total}', { done: p.done, total: p.total }) : T('סורק…'));
    if (lost) parts.unshift(T('התיקייה לא נמצאה'));
    meta.textContent = parts.join(' · ');
    el.setAttribute('aria-label', lib.name + ', ' + meta.textContent);
    el.title = lost ? T('{name} — התיקייה „{name2}” לא נמצאה: אולי השם שלה שונה, או שהיא הועברה. קליק ימני ← "מצא את התיקייה…"', { name: lib.name, name2: lib.root.name }) : lib.name;
    el.classList.toggle('lost', !!lost);
    el.append(grid, name, meta);
    markPicked(el);
    return el;
  }
  async function tiles() {
    const n = squares('start');
    return (await libData()).map((d) => libTile(d, n));
  }
  // The size of the squares - on the start screen, and on "כל הספריות", each its own - by a slider beside them.
  // A bigger square holds more covers, a smaller one leaves room for more libraries in a row; a cover stays
  // about as big as it was. [the least width of a square, covers across, covers down]
  const SQUARES = [[120, 2, 2], [176, 3, 2], [220, 3, 3], [290, 4, 3], [380, 5, 4]];
  const SQ = { start: { key: 'epv.libsSquare', normal: 1, box: 'libsList', slider: 'libsSize' },
    all: { key: 'epv.allLibsSquare', normal: 2, box: 'allLibsGrid', slider: 'allLibsSize' } };
  function squareOf(where) {
    const kept = api.store.get(SQ[where].key);
    const n = kept === null ? NaN : Number(kept);
    return Number.isInteger(n) && n >= 0 && n < SQUARES.length ? n : SQ[where].normal;
  }
  // Sets the size where the squares are drawn, and says how many covers a square holds.
  function squares(where) {
    const level = squareOf(where);
    const [width, across, down] = SQUARES[level];
    const box = $(SQ[where].box);
    box.style.setProperty('--sq', width + 'px');
    box.style.setProperty('--cols', String(across));
    box.style.setProperty('--rows', String(down));
    const slider = $(SQ[where].slider);
    slider.value = String(level);
    slider.title = T('גודל הריבועים: {across} כריכות בכל ספרייה', { across: across * down });
    slider.setAttribute('aria-valuetext', T('{across} כריכות בכל ספרייה', { across: across * down }));
    return across * down;
  }
  async function resize(where) {
    const level = Number($(SQ[where].slider).value);
    api.store.set(SQ[where].key, level === SQ[where].normal ? null : String(level));
    if (where === 'all') return renderAll();
    $('libsList').replaceChildren(...await tiles());
  }

  // ---------- "כל הספריות": all the libraries, and the way into one and out of it again ----------
  // A zoom, as in Apple's Photos: out of a library, it shrinks into its square among the others; into one,
  // its square grows into it. Out: "ספריות ›" in the library's head, ⌘↑, or pinching in past the smallest
  // covers. In: a click on a square, Enter, ⌘↓, or spreading the fingers on it. Escape goes back into the
  // library come from. All in this tab. A search there finds books in every library, by what the last scan
  // of each read.
  let from = null;      // the library zoomed out of: its square is marked
  let allData = [];     // what "כל הספריות" shows: [{ lib, cached, books }]
  let zoomQuiet = 0;    // a pinch going on after a zoom moves nothing for a moment
  let named = [];
  const zoomFrom = (el) => { if (el) { el.style.viewTransitionName = 'epv-zoom'; named.push(el); } };
  const unname = () => { for (const el of named) el.style.viewTransitionName = ''; named = []; };
  // The change of view, animated from the element named before it to the one named after it (when the
  // browser can, and the reader has not asked for less motion).
  async function zoom(update, before, after) {
    zoomQuiet = Date.now() + 700;
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await update();
      return;
    }
    unname();
    before?.();
    const t = document.startViewTransition(async () => {
      unname();
      await update();
      after?.();
    });
    // A transition cut short by the next one (a quick second click) is skipped: its "ready" fails, and that is
    // not an error - the view has changed all the same.
    t.ready.catch(() => {});
    t.finished.catch(() => {}).finally(unname);
    await t.updateCallbackDone.catch((e) => console.error(e));
  }
  const tileFor = (id) => (id ? $('allLibsGrid').querySelector('.lib-tile[data-id="' + CSS.escape(id) + '"]') : null);

  // Shows "כל הספריות" here: zooming out of the library shown, if one is.
  async function showAll() {
    remember();
    const was = current;
    if (was) from = was.id;
    await zoom(async () => {
      if (current) {
        deepClose();
        current = null;
        $('shelf').hidden = true;
      }
      $('allLibs').hidden = false;
      document.getElementById('empty').classList.add('with-shelf');
      $('allLibsSearch').value = '';
      await renderAll();
      document.getElementById('empty').scrollTop = 0;
    }, was && (() => zoomFrom($('empty'))), was && (() => zoomFrom(tileFor(was.id)?.querySelector('.lib-collage'))));
    api.allShown();   // its address and name
    (tileFor(from) || $('allLibsGrid').querySelector('button'))?.focus();
  }
  // Into a library from "כל הספריות": its square grows into it.
  async function enter(id) {
    if (!id) return;
    const tile = tileFor(id);
    await zoom(async () => {
      $('allLibs').hidden = true;
      await api.showLibrary(id);
    }, tile && (() => zoomFrom(tile.querySelector('.lib-collage'))), () => zoomFrom($('empty')));
  }

  async function renderAll() {
    allData = await libData();
    const covers = squares('all');
    const focused = document.activeElement?.closest?.('#allLibsGrid .lib-tile')?.dataset.id;
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'lib-tile lib-add';
    add.innerHTML = '<span class="lib-collage"><svg class="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span>';
    const addName = document.createElement('span');
    addName.className = 'lib-name';
    addName.textContent = T('הוסף ספרייה');
    const addMeta = document.createElement('span');
    addMeta.className = 'lib-meta';
    addMeta.textContent = T('או גרור לכאן כמה תיקיות');
    add.append(addName, addMeta);
    // first, when there are two libraries or more: "כל הספרים", the books of all of them as one library
    const every = allData.length > 1 ? [{ lib: { id: ALL, name: ALL_NAME }, cached: true, books: allData.flatMap((d) => d.books) }] : [];
    $('allLibsGrid').replaceChildren(...[...every, ...allData].map((d) => {
      const t = libTile(d, covers);
      if (d.lib.id === ALL) {
        t.classList.add('lib-every');
        t.querySelector('.lib-meta').textContent += T(' · {n} ספריות', { n: allData.length });
        t.setAttribute('aria-label', ALL_NAME + ', ' + t.querySelector('.lib-meta').textContent);
      }
      if (d.lib.id === from) t.setAttribute('aria-current', 'true');
      return t;
    }), add);
    $('allLibsCount').textContent = allData.length === 1 ? T('ספרייה אחת') : T('{n} ספריות', { n: allData.length });
    if (focused) tileFor(focused)?.focus();
    findAll();
    showAllow();
  }

  // The search of "כל הספריות": the books of every library whose name, author, series, subjects, tags or
  // place in the folder have the words - as the search of one library finds them.
  function findAll() {
    shownAllSearch = $('allLibsSearch').value;
    const q = norm($('allLibsSearch').value.trim());
    $('allLibsGrid').hidden = !!q;
    $('allLibsHits').hidden = !q;
    $('allLibsStatus').hidden = !q;
    if (!q) { $('allLibsHits').replaceChildren(); return; }
    const hits = [];
    for (const { lib, books: every } of allData) {
      for (const b of ofTypes(every, typesOf(lib.id))) {
        if (norm([b.title, authorText(b), b.series, ...(b.subjects || []), ...epvCard.tagsOf(b.bookId).map(epvCard.tagName), b.path].join(' ')).includes(q)) hits.push({ lib, b });
      }
    }
    const libsHit = new Set(hits.map((h) => h.lib.id)).size;
    $('allLibsStatus').textContent = !hits.length ? T('לא נמצא ספר כזה באף ספרייה.')
      : hits.length === 1 ? T('נמצא ספר אחד, בספרייה „{name}”', { name: hits[0].lib.name })
      : libsHit === 1 ? T('נמצאו {n} ספרים, כולם בספרייה „{name}”', { n: hits.length, name: hits[0].lib.name })
      : T('נמצאו {n} ספרים ב־{libraries} ספריות', { n: hits.length, libraries: libsHit });
    $('allLibsHits').replaceChildren(...hits.slice(0, 300).map(({ lib, b }) => {
      const el = document.createElement('div');
      el.className = 'shelf-book';
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.dataset.lib = lib.id;
      el.dataset.path = b.path;
      el.title = b.title + (authorText(b) ? ' — ' + authorText(b) : '') + '\n' + lib.name + ' · ' + b.path;
      const title = document.createElement('div');
      title.className = 'shelf-title';
      title.textContent = b.title;
      const author = document.createElement('div');
      author.className = 'shelf-author';
      author.textContent = authorText(b);
      // the library it is in: with the sign of a library, not to be read as one more line of authors
      const where = document.createElement('div');
      where.className = 'shelf-meta hit-lib';
      where.title = T('בספרייה „{name}”', { name: lib.name });
      where.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v16M9 4v16M14 5l4 15M20 20H3"/></svg>';
      const libName = document.createElement('span');
      libName.textContent = lib.name;
      where.append(libName);
      el.append(coverEl(b), title, author, where);
      return el;
    }));
  }
  // Every library read again from its folder - the books new or changed read, those gone dropped - as the
  // refresh of one library does, one after another in the background; what was read on another computer
  // first. A library whose folder may not be read since the browser started is asked for: the click allows
  // one question, so one without an answer waits for another click.
  // The same refresh, from "כל הספרים" too (button: the one pressed).
  async function refreshAll(button = $('allLibsRefresh')) {
    const libs = await list();
    const closed = [];
    for (const l of libs) {
      if (!(await api.granted(l.root)) && !(await api.allowRead(l.root))) closed.push(l);
    }
    const lost = [];
    for (const l of libs) if (!closed.includes(l) && (await lostOf(l, true))) lost.push(l);
    const open = libs.filter((l) => !closed.includes(l) && !lost.includes(l));
    button.disabled = true;
    try {
      for (const l of open) await api.sync.pull(l).catch(() => {});
      if (virtual()) render();   // what was read on another computer
      const read = (await Promise.all(open.map((l) => scanQuietly(l.id)))).reduce((a, n) => a + (n || 0), 0);
      const parts = [read ? (read === 1 ? T('נקרא ספר אחד חדש או שהשתנה') : T('נקראו {read} ספרים חדשים או שהשתנו', { read })) : open.length ? T('כל הספריות מעודכנות') : ''];
      if (closed.length) parts.push(T('לא ניתן אישור לקרוא את {names} — לחיצה נוספת על הרענון תשאל שוב', { names: closed.map((l) => T('„{name}”', { name: l.name })).join(', ') }));
      const names = lost.map((l) => T('„{name}”', { name: l.name })).join(', ');
      if (lost.length) parts.push(lost.length === 1 ? T('התיקייה של {names} לא נמצאה — קליק ימני על הריבוע ← "מצא את התיקייה…"', { names })
        : T('התיקיות של {names} לא נמצאו — קליק ימני על הריבוע ← "מצא את התיקייה…"', { names }));
      api.toast(parts.filter(Boolean).join(' · '), (closed.length || lost.length) && !open.length ? 'error' : undefined);
    } finally {
      button.disabled = false;
    }
    if (virtual()) await reloadAll();
    showAllow();
    if (lost.length) notify();   // said on their squares
  }

  // A book found there, opened: with permission to its library's folder, as from the library itself.
  async function openFound(libId, path) {
    const d = allData.find((x) => x.lib.id === libId);
    const b = d?.books.find((x) => x.path === path);
    const lib = (await list()).find((l) => l.id === libId);
    if (!b || !lib) return;
    if (!(await api.allowRead(lib.root, 'readwrite'))) { api.toast(T('לא ניתנה הרשאה לתיקיית הספרייה'), 'error'); return; }
    let handle;
    try {
      handle = await handleIn(lib.root, path);
    } catch (e) {
      if (await lostOf(lib, true)) { askLost(lib, () => openFound(libId, path)); return; }
      api.toast(T('הספר כבר לא בתיקייה. פתח את הספרייה כדי לרענן אותה.'), 'error');
      return;
    }
    await api.openBook(handle, { title: b.title, author: authorText(b), bookId: b.bookId, cover: b.cover });
  }

  // The keys of "כל הספריות": the arrows go from square to square, as they stand in their rows.
  function moveAmong(e) {
    const tiles = [...$('allLibsGrid').querySelectorAll('.lib-tile')];
    const i = tiles.indexOf(document.activeElement);
    if (i < 0) return false;
    const cols = getComputedStyle($('allLibsGrid')).gridTemplateColumns.split(' ').length;
    const rtl = getComputedStyle($('allLibsGrid')).direction === 'rtl';
    const step = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (!step) return false;
    tiles[Math.min(tiles.length - 1, Math.max(0, i + step))].focus();
    return true;
  }

  // ---------- where you have been: back, forward, and up ----------
  // This tab's places, as a browser keeps its pages: the start screen, "כל הספריות", a library - with the
  // groups entered, its grouping, the search, the search inside the books, where it was scrolled to and the
  // book in focus. What changes what is seen is a step: another screen, a group, the grouping, a search (all
  // its letters one step). What changes only how it is seen - the view, the sort, the size of the covers -
  // is not. Kept in the page, not in the browser's history: in the tab strip that history is one for all
  // the tabs, and back there might change a tab not in front.
  const past = [];
  let future = [];
  let recording = false;   // from the first place shown (reader.js: navReady), not while it is shown
  let restoring = false;
  let typing = null;       // the search box being typed in: its letters are one step
  let shownSearch = '';    // what the shelf was last drawn for (the box has the letter just typed)
  let shownAllSearch = '';
  function place() {
    const scroll = $('empty').scrollTop;
    if (current && !$('shelf').hidden) {
      return { screen: 'lib', scope, id: current.id, name: current.name, at: at.map((g) => ({ ...g })), group: prefs().group, search: shownSearch,
        deep: !$('deepBox').hidden && lastDeep ? lastDeep.query : '', scroll, key: document.activeElement?.closest?.('#shelfItems .shelf-book')?.dataset.key || null };
    }
    if (!$('allLibs').hidden) return { screen: 'all', search: shownAllSearch, scroll, key: document.activeElement?.closest?.('#allLibsGrid .lib-tile')?.dataset.id || null };
    return { screen: 'start', scroll };
  }
  const sameSpot = (a, b) => !!a && !!b && JSON.stringify({ ...a, scroll: 0, key: null }) === JSON.stringify({ ...b, scroll: 0, key: null });
  // The place shown now, kept as the one to go back to - before a step away from it.
  function remember() {
    typing = null;
    if (!recording || restoring || document.body.classList.contains('has-book')) return;
    const here = place();
    if (sameSpot(here, past.at(-1))) past[past.length - 1] = here;
    else past.push(here);
    if (past.length > 100) past.shift();
    future = [];
    api.navChanged?.();
  }
  // a letter typed in a search box: a step, unless the letters before it were typed in it too
  function rememberTyping(box) {
    if (typing === box) return;
    remember();
    typing = box;
  }
  const canBack = () => past.length > 0;
  const canForward = () => future.length > 0;
  // the name of the place back (-1) or forward (1), for the arrows: "חזרה ל..."
  function placeName(dir) {
    const p = dir < 0 ? past.at(-1) : future.at(-1);
    if (!p) return '';
    if (p.screen === 'start') return T('מסך הפתיחה');
    if (p.screen === 'all') return p.search ? T('„כל הספריות”, חיפוש „{search}”', { search: p.search }) : T('„כל הספריות”');
    const name = [p.name, ...p.at.map((g) => g.name)].join(' › ');
    return p.deep ? T('„{name}”, חיפוש בתוך הספרים', { name }) : p.search ? T('„{name}”, חיפוש „{search}”', { name, search: p.search }) : T('„{name}”', { name });
  }
  async function back() {
    if (!past.length || restoring) return;
    const to = past.pop();
    future.push(place());
    await go(to);
  }
  async function forward() {
    if (!future.length || restoring) return;
    const to = future.pop();
    past.push(place());
    await go(to);
  }
  // A place gone back (or forward) to, as it was. A library no longer in the list is passed over.
  async function go(p) {
    restoring = true;
    try {
      if (p.screen === 'start') {
        if (current || !$('allLibs').hidden) await api.closeLibrary();
      } else if (p.screen === 'all') {
        if ($('allLibs').hidden) await showAll();
        $('allLibsSearch').value = p.search || '';
        findAll();
      } else {
        if (current?.id !== p.id || $('shelf').hidden) {
          if (!$('allLibs').hidden && tileFor(p.id)) await enter(p.id);
          else await api.showLibrary(p.id);
        }
        if (current?.id !== p.id) {   // gone from the list: the next place back
          if (past.length) { restoring = false; await back(); }
          return;
        }
        if (prefs().group !== p.group) choose('group', p.group);
        scope = p.scope;
        at = p.at.map((g) => ({ ...g }));
        $('shelfSearch').value = p.search || '';
        if (p.deep) showDeep(p.deep);
        else deepClose();
        render();
      }
      $('empty').scrollTop = p.scroll || 0;
      const focus = p.screen === 'lib' && p.key ? $('shelfItems').querySelector(':scope > .shelf-book[data-key="' + CSS.escape(p.key) + '"]')
        : p.screen === 'all' && p.key ? tileFor(p.key) : null;
      focus?.focus({ preventScroll: true });
    } finally {
      restoring = false;
      typing = null;
      api.navChanged?.();
    }
  }
  // where up leads from here, for the menu: '' where there is no up
  function upName() {
    if (current && !$('shelf').hidden) {
      if (!$('deepBox').hidden) return T('„{names}”', { names: [current.name, ...at.map((g) => g.name)].join(' › ') });
      if (at.length) return T('„{names}”', { names: [current.name, ...at.slice(0, -1).map((g) => g.name)].join(' › ') });
      return T('„כל הספריות”');
    }
    return $('allLibs').hidden ? '' : T('מסך הפתיחה');
  }
  // One level up: out of the search inside the books, out of a group, out of a library to "כל הספריות", and
  // from there to the start screen.
  async function up() {
    if (current && !$('shelf').hidden) {
      if (!$('deepBox').hidden) { remember(); deepClose(); render(); return true; }
      if (at.length) { remember(); at = at.slice(0, -1); render(); return true; }
      await showAll();
      return true;
    }
    if (!$('allLibs').hidden) { await api.closeLibrary(); return true; }
    return false;
  }
  // A book of the library shown, found for the reader (up from it, in its tab): the groups it is in entered,
  // the search cleared, its tile in view, in focus and marked a moment.
  function markBook(path) {
    if (!current || virtual()) return false;
    const b = books.find((x) => x.path === path);
    if (!b) return false;
    const p = prefs();
    const was = place();
    const route = [];
    let list = books;
    for (;;) {
      const by = route.length && route[0].by !== 'folder' ? 'none' : p.group;
      const { groups, loose } = groupOf(list, by, route.length);
      if (by === 'none' || loose.includes(b)) break;
      const g = groups.find((x) => x.books.includes(b));
      if (!g) break;
      route.push({ by: route.length ? route[0].by : p.group, key: g.key, name: g.name });
      list = g.books;
    }
    if (JSON.stringify(route) !== JSON.stringify(at) || shownSearch || !$('deepBox').hidden) {
      if (recording && !restoring) { typing = null; past.push(was); future = []; api.navChanged?.(); }
      deepClose();
      at = route;
      $('shelfSearch').value = '';
      render();
    }
    const tile = $('shelfItems').querySelector(':scope > .shelf-book[data-key="' + CSS.escape(path) + '"]');
    if (!tile) return false;
    tile.scrollIntoView({ block: 'center' });
    tile.focus({ preventScroll: true });
    tile.classList.add('found');
    return true;
  }
  function navReady() { recording = true; api.navChanged?.(); }

  // Right-click on a library's square - on the start screen, on "כל הספריות": open it here, in a tab of its own,
  // or take it off the list (its books stay in its folder). "כל הספרים" is not on the list.
  function squareMenu(e) {
    const tile = e.target.closest?.('.lib-tile:not(.lib-add)');
    if (!tile || e.altKey) return;
    e.preventDefault();
    const id = tile.dataset.id;
    const name = tile.querySelector('.lib-name').textContent;
    const onAll = !!tile.closest('#allLibsGrid');
    if (picked.size && picked.has(id)) {
      api.openMenu([
        { label: picked.size === 1 ? T('הסר את „{name}” מהרשימה…', { name }) : T('הסר את {n} הספריות המסומנות מהרשימה…', { n: picked.size }), run: forgetPicked },
        { label: T('בטל את הסימון'), run: unpick },
      ], ...api.menuPlace(e));
      return;
    }
    const items = [
      { label: T('פתח'), run: () => (onAll ? enter(id) : api.openLibrary(id)) },
      { label: T('פתח בלשונית חדשה'), run: () => api.openLibraryTab(id) },
    ];
    if (tile.classList.contains('lost')) items.push(null, { label: T('מצא את התיקייה…'), run: async () => relink((await list()).find((l) => l.id === id)) });
    if (id !== ALL) items.push(null, { label: epvLang.id === 'he' ? 'סמן' : 'Select', run: () => pick(id) }, { label: T('הסר את „{name}” מהרשימה…', { name }), run: () => forget(id, name) });
    api.openMenu(items, ...api.menuPlace(e));
  }
  async function forget(id, name) {
    if (!confirm(T('להסיר את הספרייה „{name}” מהרשימה? הספרים עצמם לא נמחקים.', { name }))) return;
    await remove(id);
    if (from === id) from = null;
    notify();   // its square off the start screen, "כל הספריות" and the file menu
  }

  async function remove(id) {
    for (const key of Object.keys(DEFAULTS)) api.store.set(own(id, key), null);
    await api.idbPut('libraries', (await list()).filter((l) => l.id !== id));
    await api.idbPut('libCache:' + id, null);
  }

  // Shows a library in this page. Without permission to read its folder (the browser was restarted) the
  // kept details show at once; reading the folder again waits for a click.
  async function show(id) {
    remember();
    deepClose();   // the search inside the books of what was shown before
    if (id === ALL) return showEvery();
    const lib = (await list()).find((l) => l.id === id);
    if (!lib) return null;
    current = lib;
    root = lib.root;
    scope = 'all';
    at = [];
    adopt(id);
    const cache = await cacheOf(id);
    books = Array.isArray(cache?.books) ? cache.books : [];
    showStatus('');
    $('shelfSearch').value = '';
    $('allLibs').hidden = true;
    $('shelf').hidden = false;
    document.getElementById('empty').classList.add('with-shelf');
    render();
    unpick();
    if (await api.granted(root)) {
      if (await lostOf(lib, true)) { showLost(lib); return lib; }
      await api.sync.pull(lib).catch(() => {});   // what was read on another computer
      await takeView(lib);   // and how the library was left there (or here, before the browser forgot it)
      await api.takeReading?.(lib);   // and the reading settings (reader.js)
      render();
      // being read in the background (added with others): what it has read so far is shown, and the rest
      // when it is done
      if (quietRuns.has(id)) {
        showStatus(T('סורק את הספרייה…'));
        await quietRuns.get(id);
        if (current !== lib) return lib;
        const read = await cacheOf(id);
        if (Array.isArray(read?.books)) books = read.books;
        render();
      }
      scan();
    } else {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = T('לרענן את הספרייה מהתיקייה „{name}”', { name: root.name });
      b.addEventListener('click', async () => {
        if (await api.allowRead(root, 'readwrite')) {
          await api.sync.pull(current).catch(() => {});
          if (await takeView(current)) render();
          await api.takeReading?.(current);
          await scan();
        }
      });
      $('shelfStatus').hidden = false;
      $('shelfStatus').replaceChildren(b);
    }
    return lib;
  }

  // ---------- "כל הספרים" ----------
  // The kept books of every library, shown at once; then what was read on another computer, and every library
  // whose folder may be read now, read again in the background, one after another - the shelf following as
  // they are read. A library that may not be read (the browser was restarted) waits for a click: the button
  // in the status line, or the refresh - one question to a click.
  let parts = new Map();   // library id -> { lib, books, sig }, as last read from what is kept
  // what of a library's books the shelf shows changes with: which books, and each one read again or edited
  const sigOf = (some) => some.map((b) => [b.path, b.mtime, b.size, b.v, b.title].join('|')).join('\n');
  function joinParts() {
    const map = new WeakMap();
    const list = [];
    for (const { lib, books: some } of parts.values()) {
      for (const b of some) { map.set(b, lib); list.push(b); }
    }
    owners = map;
    books = list;
  }
  // What is kept of the libraries named (all of them, when none are), read again; the shelf, drawn again.
  async function readParts(ids) {
    const libs = await list();
    const next = new Map();
    for (const lib of libs) {
      if (ids && parts.has(lib.id) && !ids.has(lib.id)) { next.set(lib.id, { ...parts.get(lib.id), lib }); continue; }
      const cache = await cacheOf(lib.id);
      const some = Array.isArray(cache?.books) ? cache.books : [];
      next.set(lib.id, { lib, books: some, sig: sigOf(some) });
    }
    return next;
  }
  // nothing new to show: the same libraries, and in each the same books as they were
  const sameParts = (a, b) => a.size === b.size && [...a].every(([id, p]) => b.get(id)?.sig === p.sig && b.get(id)?.lib.name === p.lib.name);
  async function showEvery() {
    const libs = await list();
    if (!libs.length) return null;
    const lib = { id: ALL, name: ALL_NAME, virtual: true };
    touched.clear();
    const read = await readParts(null);
    current = lib;
    root = null;
    scope = 'all';
    at = [];
    adopt(ALL);
    parts = read;
    joinParts();
    showStatus('');
    $('shelfSearch').value = '';
    $('allLibs').hidden = true;
    $('shelf').hidden = false;
    document.getElementById('empty').classList.add('with-shelf');
    render();
    const open = [];
    for (const l of libs) if (await api.granted(l.root)) open.push(l);
    for (const l of open) await api.sync.pull(l).catch(() => {});
    if (current !== lib) return lib;
    render();
    for (const l of open) scanQuietly(l.id);
    everyStatus();
    return lib;
  }
  // As the libraries are read in the background: those read since the last time (touched), read again from
  // what is kept - one reading at a time, and one more after it if more came meanwhile.
  let reloading = null;
  let reloadMore = null;   // true: all of them; 'some': those touched
  function reloadEvery(all) {
    if (!virtual()) return Promise.resolve();
    if (reloading) { reloadMore = all || reloadMore || 'some'; return reloading; }
    const ids = all ? null : new Set(touched);
    touched.clear();
    const lib = current;
    reloading = readParts(ids).then((next) => {
      if (current !== lib) return;
      // a library read again with nothing changed (the most common) is not drawn again: thousands of books take long
      if (!sameParts(next, parts)) {
        parts = next;
        joinParts();
        render();
      }
      everyStatus();
    }).catch((e) => console.error(e)).finally(() => {
      reloading = null;
      if (reloadMore) { const again = reloadMore === true; reloadMore = null; reloadEvery(again); }
    });
    return reloading;
  }
  const reloadAll = () => reloadEvery(true);
  // The status line of "כל הספרים": the library being read, how far; else the next library that may not be
  // read, as a button that asks for it.
  async function everyStatus() {
    const lib = current;
    if (!virtual()) return;
    const libs = await list();
    const [id, p] = [...progress.entries()][0] || [];
    if (id) {
      if (current === lib) {
        const name = libs.find((l) => l.id === id)?.name || '';
        showStatus(p.total ? T('סורק את „{name}”… {done} מתוך {total}', { name, done: p.done, total: p.total }) : T('סורק את „{name}”…', { name }));
      }
      return;
    }
    const closed = await closedLibs();
    if (current !== lib) return;
    if (!closed.length) { showStatus(''); return; }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = allowText(closed, libs.length);
    b.addEventListener('click', allowAll);
    $('shelfStatus').hidden = false;
    $('shelfStatus').replaceChildren(b);
  }

  // ---------- permission to read the folders of all the libraries, in one click ----------
  // After the browser restarts, a library's folder may not be read until the reader allows it - a question of
  // the browser's, which only a click may bring. One button asks for every library that waits: Chrome (since
  // 122) asks once for all the folders it knew, and a folder its answer did not open is asked for on, one
  // after another, while the click still counts; one left without an answer waits for another click. Each
  // library allowed is read again from its folder. The button stands only while a library waits: beside the
  // libraries on the start screen, on "כל הספריות", and in the status line of "כל הספרים".
  async function closedLibs() {
    const out = [];
    for (const l of await list()) if (!(await api.granted(l.root))) out.push(l);
    return out;
  }
  function allowText(closed, total) {
    if (closed.length === 1) return T('אישור גישה לספרייה „{name}”', { name: closed[0].name });
    return closed.length === total ? T('אישור גישה לכל הספריות') : T('אישור גישה ל־{n} ספריות', { n: closed.length });
  }
  async function showAllow() {
    const libs = await list();
    const closed = await closedLibs();
    const names = closed.map((l) => T('„{name}”', { name: l.name })).join(', ');
    for (const id of ['libsAllow', 'allLibsAllow']) {
      const b = $(id);
      b.hidden = !closed.length;
      b.textContent = closed.length ? allowText(closed, libs.length) : '';
      b.title = !closed.length ? '' : closed.length === 1 ? T('הדפדפן ישאל, ואז הספרייה תיקרא שוב מהתיקיות: {names}', { names })
        : T('הדפדפן ישאל, ואז הספריות ייקראו שוב מהתיקיות: {names}', { names });
    }
  }
  let allowing = null;
  function allowAll() {
    return (allowing ||= (async () => {
      const asked = await closedLibs();
      const opened = [];
      for (const l of asked) if (await api.allowRead(l.root, 'readwrite')) opened.push(l);
      for (const l of opened) await api.sync.pull(l).catch(() => {});   // what was read on another computer
      if (virtual()) render();
      for (const l of opened) scanQuietly(l.id);
      const left = asked.filter((l) => !opened.includes(l));
      if (left.length) {
        api.toast(T('עוד בלי אישור: {names} — לחיצה נוספת תשאל שוב', { names: left.map((l) => T('„{name}”', { name: l.name })).join(', ') }), opened.length ? undefined : 'error');
      } else if (opened.length) {
        api.toast(opened.length === 1 ? T('ניתן אישור — הספרייה נקראת שוב מהתיקייה שלה') : T('ניתן אישור לכל {n} הספריות — הן נקראות שוב מהתיקיות שלהן', { n: opened.length }));
      }
      await showAllow();
      everyStatus();
      notify();   // the squares of the libraries, on the start screen and on "כל הספריות"
    })().catch((e) => console.error(e)).finally(() => { allowing = null; }));
  }
  // The scan of "כל הספרים": every library that may be read, read again. How many books were read.
  async function scanEvery() {
    const open = [];
    for (const l of await list()) if (await api.granted(l.root)) open.push(l);
    const n = (await Promise.all(open.map((l) => scanQuietly(l.id)))).reduce((a, x) => a + (x || 0), 0);
    await reloadAll();
    return n;
  }

  // opts.book: a book opened in this tab - its places are left behind, and with them the way back to them
  function hide(opts = {}) {
    if (opts.book) { past.length = 0; future = []; api.navChanged?.(); } else remember();
    deepClose();
    current = null;
    from = null;
    bookPicks.clear();   // the books marked: of the shelf left
    $('shelf').hidden = true;
    $('allLibs').hidden = true;
    document.getElementById('empty').classList.remove('with-shelf');
  }

  // A book on the shelf, opened - from its library's folder. key: keyOf the book.
  // A book of the shelf, opened - where it was left, or at a place in it (at: a chapter's link, or a CFI;
  // find: words to find in it - the first words of a part of a long chapter).
  async function openKey(key, at, find) {
    const b = bookAt(key);
    const lib = b && libOf(b);
    if (!lib?.root) return;
    if (!(await api.allowRead(lib.root, 'readwrite'))) { api.toast(T('לא ניתנה הרשאה לתיקיית הספרייה'), 'error'); return; }
    let handle;
    try {
      handle = await handleOf(b);
    } catch (e) {
      if (await lostOf(lib, true)) { askLost(lib, () => openKey(key, at, find)); return; }
      api.toast(T('הספר כבר לא בתיקייה. הספרייה מתרעננת.'), 'error');
      if (virtual()) scanQuietly(lib.id);
      else scan();
      return;
    }
    const info = { title: b.title, author: authorText(b), bookId: b.bookId, cover: b.cover };
    if (find) await api.openAt(handle, info, null, find);
    else if (at) await api.openAt(handle, info, at);
    else await api.openBook(handle, info);
  }

  // ---------- searching inside all the books ----------
  // The words of the search box, in the text of every book of the library - as the search in a book, without
  // regard to case or to vowel points. Book after book, the results shown as they come, a few from each
  // book; the search can be stopped. A result opens its book there.
  const PER_BOOK = 6;
  let deep = null;       // the search running, while it runs
  let lastDeep = null;   // the last one: { query, libId, done } - shown again as it was, when gone back to
  async function deepSearch() {
    const query = $('shelfSearch').value.trim();
    if (!current) return;
    if (query.length < 2) { api.toast(T('כדאי לכתוב לפחות שתי אותיות')); return; }
    remember();
    // the folders of the libraries searched: one asked for, if need be (a click allows one question); in "כל
    // הספרים", the books of a library that may not be read are passed over, and that is said
    // (each book with its library and key as they are now: "כל הספרים" may read the libraries again meanwhile)
    const all = ofTypes(books, prefs().types).filter((b) => !b.error).map((b) => ({ b, lib: libOf(b), key: keyOf(b) })).filter((x) => x.lib);
    const libs = [...new Map(all.map((x) => [x.lib.id, x.lib])).values()];
    const allowed = new Set();
    for (const l of libs) if (await api.allowRead(l.root)) allowed.add(l.id);
    if (!allowed.size) return;
    const shut = libs.filter((l) => !allowed.has(l.id));
    const run = { query, stop: false };
    deep = run;
    lastDeep = { query, libId: current.id, done: false };
    $('deepBox').hidden = false;
    deepOffer();
    $('deepResults').replaceChildren();
    $('deepStop').hidden = false;
    renderPath();
    const matcher = foliate.searchMatcher(foliate.textWalker, { defaultLocale: 'he', matchCase: false, matchDiacritics: false, matchWholeWords: false });
    const list = all.filter((x) => allowed.has(x.lib.id));
    let done = 0;
    let found = 0;
    const status = () => {
      $('deepStatus').textContent = (run.stop || done === list.length ? '' : T('מחפש „{query}”… {done} מתוך {n} ספרים · ', { query, done, n: list.length }))
        + (found === 1 ? T('נמצא בספר אחד') : found ? T('נמצא ב־{found} ספרים', { found }) : done === list.length ? T('לא נמצא באף ספר') : T('עוד לא נמצא'))
        + (!shut.length ? '' : shut.length === 1 ? T(' · בלי „{name}” — עוד אין אישור לקרוא אותה', { name: shut[0].name })
          : T(' · בלי {names} — עוד אין אישור לקרוא אותן', { names: shut.map((l) => T('„{name}”', { name: l.name })).join(', ') }));
    };
    status();
    for (const { b, lib, key } of list) {
      if (deep !== run || run.stop) break;
      const hits = [];
      let book = null;
      try {
        const handle = await handleIn(lib.root, b.path);
        const source = handle.kind === 'file' ? await epvBook.fromFile(await handle.getFile(), handle) : await epvBook.fromFolder(handle);
        book = await epvBook.bookOf(source);
        for (const [index, section] of book.sections.entries()) {
          if (!section.createDocument || hits.length >= PER_BOOK || deep !== run || run.stop) break;
          const doc = await section.createDocument();
          for (const { range, excerpt } of matcher(doc, query)) {
            const base = section.cfi ?? foliate.CFI.fake.fromIndex(index);
            hits.push({ cfi: foliate.CFI.joinIndir(base, foliate.CFI.fromRange(range)), excerpt });
            if (hits.length >= PER_BOOK) break;
          }
        }
      } catch (e) { /* a book that cannot be read is passed over */ }
      if (book?.pdf) book.destroy();   // a PDF holds the engine's memory until it is closed
      done++;
      if (hits.length && deep === run) {
        found++;
        $('deepResults').append(deepBook(b, hits, key, virtual() ? lib : null));
      }
      status();
    }
    if (deep === run) {
      $('deepStop').hidden = true;
      if (!run.stop) lastDeep.done = true;
      status();
    }
  }
  // The search inside the books, gone back to: its results as they were, if it ran to its end; else run again.
  function showDeep(query) {
    if (lastDeep?.done && lastDeep.query === query && lastDeep.libId === current?.id) {
      $('deepBox').hidden = false;
      renderPath();
      return;
    }
    $('shelfSearch').value = query;
    deepSearch();
  }
  // lib: the library it is in, said beside its name (in "כל הספרים")
  function deepBook(b, hits, key, lib) {
    const box = document.createElement('section');
    box.className = 'deep-book';
    const head = document.createElement('div');
    head.className = 'deep-title';
    const name = document.createElement('span');
    name.textContent = b.title;
    const n = document.createElement('small');
    n.textContent = hits.length >= PER_BOOK ? T('{n} תוצאות ראשונות', { n: PER_BOOK }) : hits.length === 1 ? T('תוצאה אחת') : T('{n} תוצאות', { n: hits.length });
    head.append(coverEl(b, true), name, n);
    if (lib) {
      const where = document.createElement('small');
      where.className = 'hit-lib';
      where.textContent = '· ' + lib.name;
      head.append(where);
    }
    box.append(head);
    for (const h of hits) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'deep-hit';
      btn.dataset.key = key;
      btn.dataset.cfi = h.cfi;
      btn.dir = 'auto';
      const mark = document.createElement('mark');
      mark.textContent = h.excerpt.match;
      btn.append(h.excerpt.pre, mark, h.excerpt.post);
      box.append(btn);
    }
    return box;
  }
  function deepClose() {
    if (deep) deep.stop = true;
    deep = null;
    $('deepBox').hidden = true;
    if (current && !$('shelf').hidden) { renderPath(); deepOffer(); }
  }

  // ---------- a book's card (bookcard.js) ----------
  // what the card is given of a book: its file's name, and - in "כל הספרים" - its place with its library
  const cardOf = (b, lib) => ({ ...b, name: b.path.split('/').pop(), path: virtual() ? lib.name + ' › ' + b.path : b.path });
  function openCard(key) {
    const b = bookAt(key);
    if (!b) return;
    const lib = libOf(b);
    // Share one read of the selected file between the embedded summary and the sample.
    let opened;
    const source = () => opened ??= handleIn(lib.root, b.path).then(async handle =>
      handle.kind === 'file' ? epvBook.fromFile(await handle.getFile(), handle) : epvBook.fromFolder(handle));
    // Scope the animation to this visit. Don't change the catalog, the
    // subject order in the EPUB, or the next book opened outside this shelf.
    const card = cardOf(b, lib);
    if (at[0]?.by === 'subject') card.worldSubject = at[0].key;
    epvCard.open(card, {
      sampleBook: b.error || b.kind === 'pdf' ? null : async () => epvBook.bookOf(await source()),
      readSummary: inAppShelf(lib.id) || b.kind !== 'zip' ? null : async () => epvBook.embeddedSummary(await source(), b.identifier),
      onRead: () => openKey(key), onReadAt: (href, find) => openKey(key, href, find), syncLib: lib, onChange: render,
      onDelete: () => deleteBook(key), deleteWords: deleteWords(b),
      recordOf: inAppShelf(lib.id) ? null : async () => ({ handle: await handleIn(lib.root, b.path), name: fileOf(b), title: b.title, bookId: b.bookId }),
      // a PDF is read only: no details or cover written into it
      onSave: b.kind === 'pdf' ? null : (edits) => saveInto(key, (source) => writeMeta(source, edits)),
      onSaveCover: b.kind === 'pdf' ? null : async (blob, extra) => {
        const card = await saveInto(key, (source) => writeCover(source, blob, extra));
        if (extra?.edits?.series) api.store.set('epv.artSeries:' + lib.id, extra.edits.series);   // the series to go on with
        return card;
      },
      artSeries: artSeries(lib, b),
    });
  }

  // A drawn cover's series, among the books of a library (bookcard.js): the style its books were drawn in, the
  // number after the last; and the series the card offers a book first - the series it is in once one of its
  // books was drawn as a book of it, else, for a book with no cover, the series last drawn in this library, to
  // go on with. A book drawn as a book of a series is named by it ("עצים 02"): a series a publisher gave, whose
  // books have names of their own, is never taken for one - not even when one of its books got a drawn cover.
  function artSeries(lib, b) {
    const mine = books.filter((x) => libOf(x) === lib && x !== b);
    const drawnIn = (x, name) => x.series === name && x.coverStyle && x.title === epvCoverArt.seriesTitle(name, x.seriesIndex);
    const of = (name) => {
      const inIt = mine.filter((x) => x.series === name).sort((x, y) => (y.seriesIndex || 0) - (x.seriesIndex || 0));
      return { style: inIt.find((x) => drawnIn(x, name))?.coverStyle || '', next: Math.floor(inIt[0]?.seriesIndex || 0) + 1 };
    };
    return {
      of,
      // the series drawn in this library, to choose from
      names: () => [...new Set(mine.filter((x) => drawnIn(x, x.series)).map((x) => x.series))].sort((x, y) => x.localeCompare(y, epvLang.id)),
      suggest() {
        const own = b.series && (drawnIn(b, b.series) ? b.coverStyle : of(b.series).style);
        if (own) return { name: b.series, number: b.seriesIndex || of(b.series).next, style: own };
        const last = api.store.get('epv.artSeries:' + lib.id);
        if (!b.cover && last && of(last).style) return { name: last, number: of(last).next, style: of(last).style };
        return null;
      },
    };
  }

  // A book's details written into its file (metadata.js), and read again from it. Returns the new details.
  async function writeMeta(source, edits) {
    const container = await source.loadText('META-INF/container.xml');
    const opfPath = /full-path\s*=\s*["']([^"']+)["']/.exec(container || '')?.[1];
    if (!opfPath) throw new Error(T('לא נמצא קובץ ההגדרות של הספר'));
    const text = epvMeta.applyEdits(await source.loadText(opfPath), edits);
    const how = await epvBook.writeText(source, opfPath, text);
    if (how !== 'file') throw new Error(T('אין גישה לכתוב לקובץ: הספר עם הפרטים החדשים ירד לתיקיית ההורדות'));
    return readMeta(source);
  }
  // A cover written into the book - from the web, or drawn: the image next to its package document, and the
  // package document marking it as the cover. extra: a drawn cover's style, and the details that come with it
  // (a book of a series: its name with its number, the series and the number) - all in one writing.
  async function writeCover(source, blob, extra = {}) {
    const container = await source.loadText('META-INF/container.xml');
    const opfPath = /full-path\s*=\s*["']([^"']+)["']/.exec(container || '')?.[1];
    if (!opfPath) throw new Error(T('לא נמצא קובץ ההגדרות של הספר'));
    const type = /png/.test(blob.type) ? 'image/png' : 'image/jpeg';
    const href = 'epv-cover.' + (type === 'image/png' ? 'png' : 'jpg');
    const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    let opf = await source.loadText(opfPath);
    if (extra.edits) opf = epvMeta.applyEdits(opf, extra.edits);
    opf = epvMeta.addCover(opf, href, type, extra.style || '');
    const how = await epvBook.writeFiles(source, [{ name: dir + href, data: new Uint8Array(await blob.arrayBuffer()) }, { name: opfPath, data: opf }]);
    if (how !== 'file') throw new Error(T('אין גישה לכתוב לקובץ: הספר עם הכריכה ירד לתיקיית ההורדות'));
    return readMeta(source);
  }
  // New details or a new cover, written into a book of the shelf (write: what writes them, given the book's
  // source), and kept. What the card shows next.
  async function saveInto(key, write) {
    const b = bookAt(key);
    const lib = b && libOf(b);
    if (!lib?.root) throw new Error(T('הספר כבר לא בספרייה'));
    if (!(await api.allowRead(lib.root, 'readwrite'))) throw new Error(T('לא ניתנה הרשאה לכתוב בתיקיית הספרייה'));
    const handle = await handleIn(lib.root, b.path);
    const source = handle.kind === 'file' ? await epvBook.fromZip(await handle.getFile(), handle) : await epvBook.fromFolder(handle);
    const meta = await write(source);
    const file = handle.kind === 'file' ? await handle.getFile() : null;
    Object.assign(b, meta, { size: file?.size ?? b.size, mtime: file?.lastModified ?? b.mtime, error: false });
    if (virtual()) {
      await keepBook(b, lib);
      touched.add(lib.id);   // the shelf, as kept - it may have been read again meanwhile
      reloadEvery();
    } else if (current) await saveCache(current.id);
    render();
    return cardOf(b, lib);
  }

  // ---------- books deleted ----------
  // One from its menu (a right click, a long press) or its card, or several marked together (below). Books of
  // "הספרים שלי" of the site (inapp.js) go off the device - asked first, unless the reader said not to ask. A
  // book of a folder: its file (or its folder, a book kept as one) goes off the disk for good - the browser has
  // no way to the recycle bin - so it is asked always. Several are asked about once, their names listed. What
  // the reader kept of a book (its place, marks, status) stays, and is there if the book comes back.
  const inAppLib = (lib) => !!window.epvInApp && lib?.id === epvInApp.LIB_ID;
  const deleteWords = (b) => (inAppLib(libOf(b)) ? T('מחק מהמכשיר…') : T('מחק את הספר…'));
  const titleOf = (b) => b.title || b.path.split('/').pop().replace(/\.(epub|pdf)$/i, '');
  const deleteBook = (key) => deleteBooks([key]);
  // True when every book asked for is gone. One deleting at a time: another asked for meanwhile (a second tap
  // on "מחק…", when nothing is asked first) is not.
  let deleting = false;
  async function deleteBooks(keys) {
    if (deleting) return false;
    const all = keys.map(bookAt).filter((b) => b && libOf(b)).map((b) => ({ b, lib: libOf(b) }));
    if (!all.length) return false;
    const one = all.length === 1;
    const disk = all.filter((x) => !inAppLib(x.lib));
    if (disk.length) {
      const libs = [...new Set(disk.map((x) => x.lib))];
      const names = all.slice(0, 12).map((x) => '• ' + titleOf(x.b)).join('\n') + (all.length > 12 ? T('\nועוד {n}', { n: all.length - 12 }) : '');
      const where = libs.length === 1 ? T('מהתיקייה של הספרייה „{name}”', { name: libs[0].name }) : T('מהתיקיות של {n} ספריות', { n: libs.length });
      if (!confirm(one ? T('למחוק את „{title}”?\n\nהספר יימחק לצמיתות {where} — הדפדפן לא יכול להעביר אותו לסל המחזור. המקום בספר, הסימונים וההערות נשמרים.', { title: titleOf(all[0].b), where })
        : disk.length === all.length ? T('למחוק {n} ספרים?\n\n{names}\n\nהם יימחקו לצמיתות {where} — הדפדפן לא יכול להעביר אותם לסל המחזור. המקום בכל ספר, הסימונים וההערות נשמרים.', { n: all.length, names, where })
        : T('למחוק {n} ספרים?\n\n{names}\n\nהספרים שבתיקיות יימחקו לצמיתות {where} — הדפדפן לא יכול להעביר אותם לסל המחזור. המקום בכל ספר, הסימונים וההערות נשמרים.', { n: all.length, names, where }))) return false;
    } else if (!(await epvInApp.askDelete(all.map((x) => titleOf(x.b))))) return false;
    if (deleting) return false;
    deleting = true;
    try {
      return await deleteNow(all, disk, one);
    } finally {
      deleting = false;
    }
  }
  async function deleteNow(all, disk, one) {
    // a folder written into only with leave, asked once for each library
    const refused = new Set();
    for (const lib of new Set(disk.map((x) => x.lib))) if (!(await api.allowRead(lib.root, 'readwrite'))) refused.add(lib);
    const done = [];
    let failed = 0;
    let why = refused.size ? T('לא ניתנה הרשאה לכתוב בתיקיית הספרייה') : '';
    for (const x of all) {
      if (refused.has(x.lib)) { failed++; continue; }
      try {
        if (inAppLib(x.lib)) {
          await epvInApp.takeOff(x.b.path);
        } else {
          const parts = x.b.path.split('/');
          let dir = x.lib.root;
          for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
          const handle = await handleIn(x.lib.root, x.b.path);
          await api.dropRecent(handle);   // off the list of the books read last
          await dir.removeEntry(parts.at(-1), { recursive: true });
        }
        done.push(x);
      } catch (e) {
        if (e?.name === 'NotFoundError') { done.push(x); continue; }   // gone already, as asked
        failed++;
        why ||= api.reason(e);
      }
    }
    // off the shelf, and off what is kept of each library
    const gone = new Set(done.map((x) => x.b));
    books = books.filter((b) => !gone.has(b));
    for (const lib of new Set(done.map((x) => x.lib))) {
      const paths = new Set(done.filter((x) => x.lib === lib).map((x) => x.b.path));
      const cache = await cacheOf(lib.id);
      if (Array.isArray(cache?.books)) await api.idbPut('libCache:' + lib.id, { root: cache.root ?? lib.root.name, books: cache.books.filter((b) => !paths.has(b.path)) });
    }
    render();
    if (!done.length) {
      api.toast(one ? T('לא ניתן למחוק את הספר: {why}', { why }) : T('לא ניתן למחוק את הספרים: {why}', { why }), 'error');
      return false;
    }
    const mine = done.every((x) => inAppLib(x.lib));
    if (one) api.toast(mine ? T('„{title}” נמחק מהמכשיר', { title: titleOf(done[0].b) }) : T('„{title}” נמחק מהתיקייה של „{name}”', { title: titleOf(done[0].b), name: done[0].lib.name }));
    else if (failed) api.toast(T('{n} ספרים נמחקו, {failed} לא: {why}', { n: done.length, failed, why }), 'error');
    else api.toast(mine ? T('{n} ספרים נמחקו מהמכשיר', { n: done.length }) : T('{n} ספרים נמחקו', { n: done.length }));
    return !failed;
  }

  // ---------- several books marked, and deleted together ----------
  // As the libraries' squares (pickClick): ⌘-click (Ctrl on Windows) marks a book, or unmarks it; shift-click
  // marks every book shown from the one marked last to it; "סמן כמה ספרים" in a book's menu - a long press on a
  // phone - marks it too. While any is marked a click (a tap) on a book marks or unmarks it, its "i" included,
  // and its menu is the marked books' own; a bar over the shelf, in sight as the shelf scrolls, says how many,
  // marks every book shown, deletes the marked (so does Delete) - asked once for all - or ends the marking (so
  // does Escape). The marks are of the library shown: another shown, or the shelf left, they are gone.
  const bookPicks = new Set();   // the keys of the books marked
  let bookPicksOf = null;        // the library they are of
  let bookPickLast = null;
  const shownKeys = () => [...$('shelfItems').querySelectorAll(':scope > .shelf-book')].map((t) => t.dataset.key);
  function bookPickClick(e, tile) {
    if (!(e.metaKey || e.ctrlKey || e.shiftKey || bookPicks.size)) return false;
    const key = tile.dataset.key;
    const keys = shownKeys();
    const a = keys.indexOf(bookPickLast);
    if (e.shiftKey && a >= 0) {
      const b = keys.indexOf(key);
      for (const k of keys.slice(Math.min(a, b), Math.max(a, b) + 1)) bookPicks.add(k);
    } else if (bookPicks.has(key)) {
      bookPicks.delete(key);
    } else {
      bookPicks.add(key);
    }
    bookPickLast = key;
    bookPicksOf = current?.id;
    showBookPicks();
    return true;
  }
  function pickBook(key) {
    bookPicks.add(key);
    bookPickLast = key;
    bookPicksOf = current?.id;
    showBookPicks();
  }
  function unpickBooks() {
    if (!bookPicks.size) return;
    bookPicks.clear();
    bookPickLast = null;
    showBookPicks();
  }
  // the marks as drawn: on each book shown, and in the bar
  function showBookPicks() {
    const n = bookPicks.size;
    $('shelfItems').classList.toggle('picking', n > 0);
    for (const t of $('shelfItems').querySelectorAll(':scope > .shelf-book')) {
      const on = bookPicks.has(t.dataset.key);
      t.classList.toggle('picked', on);
      const state = t.getAttribute('role') === 'row' ? 'aria-selected' : 'aria-pressed';
      if (n) t.setAttribute(state, String(on)); else t.removeAttribute(state);
    }
    $('shelfPicked').hidden = !n;
    if (!n) return;
    $('shelfPickedSay').textContent = n === 1 ? T('ספר אחד מסומן') : T('{n} ספרים מסומנים', { n });
    $('shelfPickedHint').textContent = matchMedia('(pointer: coarse)').matches ? T('נגיעה בספר מסמנת אותו או מבטלת') : T('לחיצה על ספר מסמנת אותו או מבטלת');
    $('shelfPickAll').hidden = shownKeys().every((k) => bookPicks.has(k));
  }
  async function deletePicked() {
    const keys = [...bookPicks];
    if (!keys.length) return;
    if (!(await deleteBooks(keys))) {
      // those deleted are no longer marked; those left, still are
      for (const k of keys) if (!bookAt(k)) bookPicks.delete(k);
      showBookPicks();
      return;
    }
    unpickBooks();
  }

  // ---------- the reader's marks: finished, on hold, unread ----------
  function markMenu(key, x, y) {
    const b = bookAt(key);
    if (!b) return;
    const menu = $('shelfMark');
    menu.dataset.key = key;
    // a book marked, while books are: the menu of the marked books - deleting them, or ending the marking
    const many = bookPicks.has(key);
    for (const item of menu.children) if (item.id !== 'shelfMarkTitle') item.hidden = many !== item.hasAttribute('data-of-picked');
    if (many) {
      const n = bookPicks.size;
      const mine = [...bookPicks].map(bookAt).every((x) => x && inAppLib(libOf(x)));
      $('shelfMarkTitle').textContent = n === 1 ? T('ספר אחד מסומן') : T('{n} ספרים מסומנים', { n });
      menu.querySelector('[data-picked-delete] span').textContent = n === 1 ? deleteWords(b)
        : mine ? T('מחק את {n} הספרים המסומנים מהמכשיר…', { n }) : T('מחק את {n} הספרים המסומנים…', { n });
    } else {
      $('shelfMarkTitle').textContent = b.title || T('ללא שם');
      epvCard.favoriteButton($('favoriteBook'), b.bookId);
      for (const item of menu.querySelectorAll('[data-mark]')) item.setAttribute('aria-pressed', String((markOf(b) || '') === item.dataset.mark));
      menu.querySelector('[data-contoff]').hidden = !((readAt(b) || progressOf(b)) && !offContinue(b));   // a book begun, still on the lists
      menu.querySelector('[data-delete] span').textContent = deleteWords(b);
    }
    menu.showPopover();
    menu.style.left = Math.min(x, innerWidth - menu.offsetWidth - 8) + 'px';
    menu.style.top = Math.min(y, innerHeight - menu.offsetHeight - 8) + 'px';
  }

  function init(reader) {
    // What is shown - a library, or "כל הספריות" - has its head in the toolbar: the body says which (index.html: .bar-head)
    const bar = () => {
      document.body.classList.toggle('on-shelf', !$('shelf').hidden);
      document.body.classList.toggle('on-all', !$('allLibs').hidden);
    };
    for (const id of ['shelf', 'allLibs']) new MutationObserver(bar).observe($(id), { attributes: true, attributeFilter: ['hidden'] });
    bar();
    api = reader;
    initShelfNav();
    checkShared();
    $('shelfItems').addEventListener('click', (e) => {
      const head = e.target.closest('[data-sort-by]');
      if (head) { sortByColumn(head.dataset.sortBy); return; }
      const g = e.target.closest('.shelf-group');
      if (g) {
        remember();
        const by = at.length ? at[0].by : prefs().group;
        at.push({ by, key: g.dataset.key, name: g.dataset.name });
        render();
        return;
      }
      const b = e.target.closest('.shelf-book');
      if (b && bookPickClick(e, b)) return;   // marked or unmarked, the "i" too while marking
      const info = e.target.closest('.shelf-info');
      if (info) { openCard(info.closest('.shelf-book').dataset.key); return; }
      if (b) openKey(b.dataset.key);
    });
    $('shelfItems').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('button')) return;   // a button - the "i", a column's head - presses itself
      e.preventDefault();
      e.target.click();
    });
    $('shelfItems').addEventListener('contextmenu', (e) => {
      const b = e.target.closest('.shelf-book');
      if (!b) return;
      e.preventDefault();
      markMenu(b.dataset.key, e.clientX, e.clientY);
    });
    $('shelfMark').addEventListener('click', (e) => {
      if (e.target.closest('[data-card]')) {
        $('shelfMark').hidePopover();
        openCard($('shelfMark').dataset.key);
        return;
      }
      if (e.target.closest('[data-contoff]')) {
        $('shelfMark').hidePopover();
        const b = bookAt($('shelfMark').dataset.key);
        if (b) takeOffRecent(b);
        return;
      }
      if (e.target.closest('[data-delete]')) {
        $('shelfMark').hidePopover();
        deleteBook($('shelfMark').dataset.key);
        return;
      }
      if (e.target.closest('[data-pick]')) {
        $('shelfMark').hidePopover();
        pickBook($('shelfMark').dataset.key);
        return;
      }
      if (e.target.closest('[data-picked-delete]')) {
        $('shelfMark').hidePopover();
        deletePicked();
        return;
      }
      if (e.target.closest('[data-unpick]')) {
        $('shelfMark').hidePopover();
        unpickBooks();
        return;
      }
      const item = e.target.closest('[data-mark]');
      if (!item) return;
      const b = bookAt($('shelfMark').dataset.key);
      if (b) {
        api.store.set('epv.status:' + b.bookId, item.dataset.mark || null);
        api.store.set('epv.statusAt:' + b.bookId, String(Date.now()));
        api.sync.push(libOf(b), b.bookId);
      }
      $('shelfMark').hidePopover();
      render();
    });
    // the path: the library itself (depth 0), a group entered
    $('shelfPath').addEventListener('click', (e) => {
      const b = e.target.closest('.shelf-crumb[data-depth]');
      if (!b || b.disabled) return;
      remember();
      deepClose();
      at = at.slice(0, Number(b.dataset.depth));
      render();
    });
    $('shelfSearch').addEventListener('input', () => { rememberTyping('shelf'); at = []; render(); });
    $('shelfSearch').addEventListener('blur', () => { if (typing === 'shelf') typing = null; });
    $('shelfSearch').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' && ($('shelfSearch').value || !$('deepBox').hidden)) { remember(); $('shelfSearch').value = ''; deepClose(); render(); }
      // ⌘Enter: inside the books; ↓ to the offer of it, under the box
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) deepSearch();
      if (e.key === 'ArrowDown' && !$('shelfDeep').hidden) { e.preventDefault(); $('shelfDeep').focus(); }
    });
    const onChoice = (e) => {
      const b = e.target.closest('[data-key]');
      if (!b) return;
      if (b.dataset.key === 'group' && b.dataset.value !== prefs().group) remember();   // the grouping is a step; the view, the sort... are not
      if (b.dataset.key !== 'sort') choose(b.dataset.key, b.dataset.value);
      else if (b.dataset.value !== prefs().sort) sortBy(b.dataset.value);
      if (b.dataset.key === 'group') at = [];
      render();
    };
    $('shelfViewMenu').addEventListener('click', onChoice);
    $('shelfModes').addEventListener('click', onChoice);
    $('shelfSize').addEventListener('input', () => setSize(Number($('shelfSize').value)));
    // pinching on the trackpad (a wheel with Ctrl, to the browser) makes the covers bigger or smaller, as in
    // Apple's Photos - and not the page
    // Pinching in: smaller covers - and past the smallest (in rows and in the table, at once), out to "כל
    // הספריות"; spreading the fingers there, on a square: into it.
    let pinched = 0;
    let pinchedAt = 0;
    const pinch = (e) => {
      if (Date.now() - pinchedAt > 400) pinched = 0;
      pinchedAt = Date.now();
      pinched += e.deltaY;
      return pinched;
    };
    $('shelfItems').addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (Date.now() < zoomQuiet) return;
      const p = prefs();
      // On narrow shelves a pinch steps between the same densities as the view menu.
      if (p.view === 'grid' && matchMedia('(max-width: 700px)').matches) {
        const cols = $('shelfItems').dataset.columnsPhone;
        const delta = pinch(e);
        if (delta > 60 && cols === '2' || delta < -60 && cols === '3') {
          pinched = 0;
          api.store.set('epv.phoneColumns', cols === '2' ? '3' : '2');
          renderView();
          zoomQuiet = Date.now() + 300;
        } else if (delta > 140 && cols === '3') { pinched = 0; showAll(); }
        return;
      }
      const size = sizeNow ?? p.size;
      if (p.view === 'grid' && !(size <= SIZE.min && e.deltaY > 0)) {
        pinched = 0;
        setSize(size * Math.exp(-e.deltaY / 150));
        return;
      }
      if (e.deltaY > 0 && pinch(e) > 140) { pinched = 0; showAll(); }
    }, { passive: false });
    $('allLibs').addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (Date.now() < zoomQuiet || e.deltaY >= 0) return;
      const tile = e.target.closest?.('#allLibsGrid .lib-tile:not(.lib-add)');
      if (tile && pinch(e) < -140) { pinched = 0; enter(tile.dataset.id); }
    }, { passive: false });
    $('shelfUp').addEventListener('click', showAll);
    $('allLibsClose').addEventListener('click', () => api.closeLibrary());
    $('allLibsRefresh').addEventListener('click', refreshAll);
    $('allLibsSize').addEventListener('input', () => resize('all'));
    $('libsSize').addEventListener('input', () => resize('start'));
    $('allLibsAllow').addEventListener('click', allowAll);
    $('libsAllow').addEventListener('click', allowAll);
    $('allLibsGrid').addEventListener('contextmenu', squareMenu);
    $('libsList').addEventListener('contextmenu', squareMenu);
    $('allLibsGrid').addEventListener('click', (e) => {
      const t = e.target.closest('.lib-tile');
      if (!t || pickClick(e, t)) return;
      if (t.classList.contains('lib-add')) api.addLibrary();
      else enter(t.dataset.id);
    });
    $('allLibsSearch').addEventListener('input', () => { rememberTyping('all'); findAll(); });
    $('allLibsSearch').addEventListener('blur', () => { if (typing === 'all') typing = null; });
    $('allLibsSearch').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' && $('allLibsSearch').value) { remember(); $('allLibsSearch').value = ''; findAll(); }
    });
    $('allLibsHits').addEventListener('click', (e) => {
      const b = e.target.closest('.shelf-book');
      if (b) openFound(b.dataset.lib, b.dataset.path);
    });
    $('allLibsHits').addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.shelf-book')) { e.preventDefault(); e.target.click(); }
    });
    addEventListener('keydown', (e) => {
      if (document.body.classList.contains('has-book') || e.altKey) return;
      const inField = e.target.closest?.('input, textarea, select, [contenteditable]');
      const cmd = e.metaKey || e.ctrlKey;
      if ($('allLibs').hidden || inField) return;
      const t = document.activeElement?.closest?.('#allLibsGrid .lib-tile:not(.lib-add)');
      if (cmd && e.key === 'ArrowDown' && t) { e.preventDefault(); enter(t.dataset.id); return; }
      if (e.key === 'Escape' && document.querySelector(':popover-open, dialog[open]')) return;   // it closes the menu, and the screen stays
      if (e.key === 'Escape' && from) { e.preventDefault(); enter(from); return; }
      if (!cmd && moveAmong(e)) e.preventDefault();
    });
    // the libraries marked: Escape ends the marking, Delete takes them off the list (before the keys of the screen)
    addEventListener('keydown', (e) => {
      if (!picked.size || document.body.classList.contains('has-book') || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      if (document.querySelector(':popover-open, dialog[open]')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); unpick(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); forgetPicked(); }
    }, true);
    // the books marked: the bar's buttons; Escape ends the marking, Delete deletes them (before the keys of the screen)
    $('shelfPickAll').addEventListener('click', () => {
      for (const k of shownKeys()) bookPicks.add(k);
      bookPicksOf = current?.id;
      showBookPicks();
    });
    $('shelfPickedDelete').addEventListener('click', deletePicked);
    $('shelfPickDone').addEventListener('click', unpickBooks);
    addEventListener('keydown', (e) => {
      if (!bookPicks.size || $('shelf').hidden || document.body.classList.contains('has-book')) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector(':popover-open, dialog[open]')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); unpickBooks(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); deletePicked(); }
    }, true);
    // what the background reading of a library adds, in its square
    let drawing = null;
    let again = false;
    addEventListener('epv-libraries', () => {
      if (virtual() && !$('shelf').hidden) { reloadEvery(); return; }
      if ($('allLibs').hidden) return;
      if (drawing) { again = true; return; }
      drawing = renderAll().catch(() => {}).finally(() => {
        drawing = null;
        if (again) { again = false; dispatchEvent(new CustomEvent('epv-libraries')); }
      });
    });
    $('shelfViewMenu').addEventListener('beforetoggle', (e) => {
      if (e.newState !== 'open') return;
      renderView();
      const r = $('shelfViewBtn').getBoundingClientRect();
      const menu = $('shelfViewMenu');
      menu.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - 420)) + 'px';
      menu.style.maxHeight = 'calc(100dvh - ' + (parseFloat(menu.style.top) + 12) + 'px)';
      menu.style.left = Math.max(8, Math.min(r.left, innerWidth - 284)) + 'px';
    });
    $('shelfClose').addEventListener('click', () => api.closeLibrary());
    $('shelfDeep').addEventListener('click', deepSearch);
    // a press on the offer keeps the box focused - it would hide the offer before the click (Safari focuses no button)
    $('shelfDeep').addEventListener('mousedown', (e) => e.preventDefault());
    $('shelfDeep').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      $('shelfSearch').focus();
    });
    $('deepStop').addEventListener('click', () => { if (deep) deep.stop = true; $('deepStop').hidden = true; });
    $('deepBack').addEventListener('click', () => { remember(); deepClose(); });
    $('deepResults').addEventListener('click', async (e) => {
      const hit = e.target.closest('.deep-hit');
      if (!hit) return;
      const b = bookAt(hit.dataset.key);
      const lib = b && libOf(b);
      if (!lib?.root || !(await api.allowRead(lib.root))) return;
      let handle;
      try {
        handle = await handleIn(lib.root, b.path);
      } catch (err) {
        if (await lostOf(lib, true)) askLost(lib, () => { if (hit.isConnected) hit.click(); });
        else api.toast(T('הספר כבר לא בתיקייה'), 'error');
        return;
      }
      await api.openAt(handle, { title: b.title, author: authorText(b), bookId: b.bookId, cover: b.cover }, hit.dataset.cfi);
    });
    $('shelfForget').addEventListener('click', async () => {
      $('shelfViewMenu').hidePopover();
      if (!current || !confirm(T('להסיר את הספרייה „{name}” מהרשימה? הספרים עצמם לא נמחקים.', { name: current.name }))) return;
      await remove(current.id);
      api.closeLibrary();
    });
    $('shelfRefresh').addEventListener('click', async () => {
      if (virtual()) { await refreshAll($('shelfRefresh')); return; }
      if (!root) return;
      if (await api.allowRead(root, 'readwrite')) {
        if (await lostOf(current, true)) { showLost(current); askLost(current); return; }
        await api.sync.pull(current).catch(() => {});
        const n = await scan();
        api.toast(!n ? T('הספרייה מעודכנת') : n === 1 ? T('נקרא ספר אחד חדש או שהשתנה') : T('נקראו {n} ספרים חדשים או שהשתנו', { n }));
      }
    });
    // a mark set, or a book read, in another tab
    addEventListener('storage', (e) => { if (/^epv\.(status|frac|read|lib|contOff|tags|marks|resumeHidden)\b/.test(e.key || '')) render(); });
    addEventListener('focus', () => render());
  }

  return { ALL, init, render, list, count, add, addMany, pickClick, gone, tiles, showAllow, showAll, enter, remove, show, hide, scan, scanQuietly, readMeta, writeMeta, writeCover,
    idOf, cacheOf, checkShared, sharedReady: () => sharedQueue,
    back, forward, up, upName, canBack, canForward, placeName, markBook, navReady, get books() { return books; }, get current() { return current; }, get allShown() { return !$('allLibs').hidden; } };
})();
