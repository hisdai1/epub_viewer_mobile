// The reader on a phone or a tablet (build_mobile.py): the books are kept inside the browser.
//
// There a page may not open the device's folders, nor write into a file it was given - it gets a copy of
// the file, chosen in the system's own window (iCloud Drive, "On my iPhone", Google Drive...). So the books
// the reader adds are kept in the browser's own storage (IndexedDB, which keeps a book as a file on the
// device's disk), and they are handed to the rest of the reader as a folder: the library "הספרים שלי", whose
// folder and files are objects that answer as the browser's handles do (getFile, createWritable, entries,
// getFileHandle, removeEntry, resolve...). The reader opens, edits, saves and lists them as it does the books
// of any library - nothing of it knows the difference but the few places that ask `window.epvInApp`.
//
// A handle kept in IndexedDB (a library's folder, a book of the recent list) comes back from it as a plain
// copy of its fields - { kind, name, inapp: its path } - and reader.js's idbGet turns it back into a handle
// (revive). Each record of the shelf: its path -> { kind: 'file', blob, modified } or { kind: 'directory' } - or,
// where Safari will not keep a file as such (in a private tab), { kind: 'file', bytes, type, modified }.
//
// Also here: the page's frame on a phone - the class `inapp` on <html> (inapp.css), the books chosen in the
// system's window ("הוסף ספרים"), a long press on a book for its menu (Safari on the iPhone has no right
// click), and the worker that keeps the page for use without the network (inapp_sw.js), on the site alone.
'use strict';
window.epvInApp = (() => {
  const DB = 'epub_viewer_shelf';
  const STORE = 'files';
  const LIB_ID = 'inapp';
  const LIB_NAME = 'הספרים שלי';
  const EPUB = 'application/epub+zip';
  document.documentElement.classList.add('inapp');
  // A computer's browser that opens the computer's folders (Chrome, Edge - on Windows, the Mac, Linux): there the
  // libraries are folders too, as in the reader on the computer - beside "הספרים שלי", which stays - and the
  // start screen is theirs (the class `folders` on <html>, inapp.css; reader.js: SHELF_HOME). Not a phone or a
  // tablet: Android's Chrome may have the folder window, but its screen is a phone's, with one library.
  const folders = typeof window.showDirectoryPicker === 'function' && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (folders) document.documentElement.classList.add('folders');

  // ---------- the storage ----------
  let dbOpen = null;
  function db() {
    dbOpen ||= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        req.result.onversionchange = () => { req.result.close(); dbOpen = null; };
        resolve(req.result);
      };
      req.onerror = () => { dbOpen = null; reject(req.error); };
    });
    return dbOpen;
  }
  // One transaction: `fn` issues its requests on the store at once, and the answer is what it returns, once
  // the transaction is done (a write is kept only then).
  async function run(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      let out, failed = null;
      try { out = fn(t.objectStore(STORE)); } catch (e) { t.abort(); reject(e); return; }
      t.oncomplete = () => resolve(typeof out === 'function' ? out() : out);
      // the error is the request's (Safari leaves the transaction's empty)
      t.onerror = (e) => { failed ||= e.target?.error || null; };
      t.onabort = () => reject(t.error || failed || new DOMException('השמירה במכשיר נכשלה', 'AbortError'));
    });
  }
  const get = (path) => run('readonly', (os) => { const r = os.get(path); return () => r.result; });
  const put = (path, rec) => run('readwrite', (os) => { os.put(rec, path); });
  // A file kept: as a file - else, where Safari refuses that (a private tab), its bytes. Only a file small
  // enough to be held in the memory at once can be kept so.
  const BYTES_MAX = 512 * 1024 * 1024;
  async function keepFile(path, blob, modified) {
    try {
      await put(path, { kind: 'file', blob, modified });
    } catch (e) {
      if (blob.size > BYTES_MAX) throw e;
      await put(path, { kind: 'file', bytes: await blob.arrayBuffer(), type: blob.type, modified });
    }
  }
  const blobOf = (rec) => rec.blob || new Blob([rec.bytes || new ArrayBuffer(0)], { type: rec.type || '' });
  // the records under a folder (all of them, at every depth): [[path, record]]
  const under = (path) => run('readonly', (os) => {
    const range = path ? IDBKeyRange.bound(path + '/', path + '/￿') : null;
    const keys = os.getAllKeys(range);
    const values = os.getAll(range);
    return () => keys.result.map((k, i) => [k, values.result[i]]);
  });
  const notFound = (what) => new DOMException(what + ' לא נמצא במכשיר', 'NotFoundError');
  const join = (dir, name) => (dir ? dir + '/' + name : name);
  function checkName(name) {
    if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[/\\]/.test(name)) throw new TypeError('שם לא תקין: ' + name);
  }

  // ---------- the handles ----------
  // Only their fields are kept when IndexedDB keeps one: kind, name and the path (`inapp`).
  class Handle {
    constructor(path, kind) {
      this.kind = kind;
      this.name = path ? path.split('/').pop() : LIB_NAME;
      this.inapp = path;
    }
    async isSameEntry(other) { return !!other && other.kind === this.kind && other.inapp === this.inapp; }
    // the books are the page's own: reading and writing need no permission
    async queryPermission() { return 'granted'; }
    async requestPermission() { return 'granted'; }
  }

  class FileHandle extends Handle {
    constructor(path) { super(path, 'file'); }
    async getFile() {
      const rec = await get(this.inapp);
      if (rec?.kind !== 'file') throw notFound('הקובץ „' + this.name + '”');
      const blob = blobOf(rec);
      const type = blob.type || (/\.epub$/i.test(this.name) ? EPUB : /\.pdf$/i.test(this.name) ? 'application/pdf' : '');
      return new File([blob], this.name, { type, lastModified: rec.modified });
    }
    // Writes the whole file at close, as the browser's own does: what is written before is not kept.
    async createWritable({ keepExistingData = false } = {}) {
      const rec = await get(this.inapp);
      if (rec?.kind !== 'file') throw notFound('הקובץ „' + this.name + '”');
      const parts = keepExistingData ? [blobOf(rec)] : [];
      const path = this.inapp;
      let open = true;
      return {
        async write(data) {
          if (!open) throw new TypeError('הכתיבה כבר נסגרה');
          if (data && typeof data === 'object' && !(data instanceof Blob) && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer)) {
            if (data.type !== 'write' || data.position != null) throw new DOMException('כתיבה במקום מסוים בקובץ אינה נתמכת', 'NotSupportedError');
            data = data.data;
          }
          parts.push(data instanceof Blob ? data : new Blob([data]));
        },
        async close() {
          if (!open) return;
          open = false;
          const before = await get(path);
          if (before?.kind !== 'file') throw notFound('הקובץ');
          // Its bytes, read now: a book written anew is made of pieces of the file it replaces, and Safari keeps
          // such a file as those pieces - which are gone once it is replaced (the book kept, and empty).
          const bytes = await new Blob(parts).arrayBuffer();
          const blob = new Blob([bytes], { type: blobOf(before).type || (/\.epub$/i.test(path) ? EPUB : '') });
          await keepFile(path, blob, Math.max(Date.now(), (before.modified || 0) + 1));
        },
        async abort() { open = false; parts.length = 0; },
      };
    }
  }

  class DirHandle extends Handle {
    constructor(path) { super(path, 'directory'); }
    async *entries() {
      const base = this.inapp ? this.inapp + '/' : '';
      for (const [path, rec] of await under(this.inapp)) {
        const rest = path.slice(base.length);
        if (rest && !rest.includes('/')) yield [rest, make(path, rec.kind)];
      }
    }
    async *values() { for await (const [, h] of this.entries()) yield h; }
    async *keys() { for await (const [name] of this.entries()) yield name; }
    [Symbol.asyncIterator]() { return this.entries(); }
    async getFileHandle(name, { create = false } = {}) {
      checkName(name);
      const path = join(this.inapp, name);
      const rec = await get(path);
      if (rec?.kind === 'directory') throw new DOMException('„' + name + '” היא תיקייה', 'TypeMismatchError');
      if (!rec) {
        if (!create) throw notFound('הקובץ „' + name + '”');
        await keepFile(path, new Blob([]), Date.now());
      }
      return new FileHandle(path);
    }
    async getDirectoryHandle(name, { create = false } = {}) {
      checkName(name);
      const path = join(this.inapp, name);
      const rec = await get(path);
      if (rec?.kind === 'file') throw new DOMException('„' + name + '” הוא קובץ', 'TypeMismatchError');
      if (!rec) {
        if (!create) throw notFound('התיקייה „' + name + '”');
        await put(path, { kind: 'directory' });
      }
      return new DirHandle(path);
    }
    async removeEntry(name, { recursive = false } = {}) {
      checkName(name);
      const path = join(this.inapp, name);
      const rec = await get(path);
      if (!rec) throw notFound('„' + name + '”');
      if (rec.kind === 'directory' && !recursive && (await under(path)).length) {
        throw new DOMException('התיקייה „' + name + '” אינה ריקה', 'InvalidModificationError');
      }
      await run('readwrite', (os) => {
        os.delete(path);
        if (rec.kind === 'directory') os.delete(IDBKeyRange.bound(path + '/', path + '/￿'));
      });
    }
    // the names from this folder down to a handle under it; null when it is not under it
    async resolve(target) {
      if (typeof target?.inapp !== 'string') return null;
      if (target.inapp === this.inapp) return [];
      const base = this.inapp ? this.inapp + '/' : '';
      return target.inapp.startsWith(base) ? target.inapp.slice(base.length).split('/') : null;
    }
  }
  const make = (path, kind) => (kind === 'directory' ? new DirHandle(path) : new FileHandle(path));
  const root = new DirHandle('');

  // A value read from IndexedDB, with every kept handle of the shelf turned back into a handle (in place).
  function revive(v) {
    if (!v || typeof v !== 'object' || v instanceof Handle || v instanceof Blob) return v;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) v[i] = revive(v[i]);
      return v;
    }
    if (Object.getPrototypeOf(v) !== Object.prototype) return v;
    if (typeof v.inapp === 'string' && (v.kind === 'file' || v.kind === 'directory')) return make(v.inapp, v.kind);
    for (const k of Object.keys(v)) {
      const x = v[k];
      if (x && typeof x === 'object') v[k] = revive(x);
    }
    return v;
  }
  const isMine = (handle) => handle instanceof Handle;

  // ---------- the library ----------
  // "הספרים שלי" is in the list of libraries from the first start, and stays there: the list as kept
  // (library.js: list), with it - written so when it was not there. (Every reading of the list goes through
  // here, so two readings at the first start cannot write a list without it.)
  async function withShelf(libs, idbPut) {
    const list = Array.isArray(libs) ? libs : [];
    if (list.some((l) => l.id === LIB_ID)) return list;
    const out = [{ id: LIB_ID, name: LIB_NAME, root, added: Date.now() }, ...list];
    await idbPut('libraries', out);
    return out;
  }

  // Books chosen in the system's window, kept on the shelf. A book that is there already - the same name and
  // the same size - is not kept twice; another book of the same name gets a number. Returns
  // { added: [paths], same: [paths], failed: [{ name, error }] }.
  // Books added. A book is known by its name and its identifier: one of a name already here and of the same
  // identifier is that book again - kept in place of the copy here when it changed (a new cover, its summary
  // put in: `updated`), so the place in it and its marks stay (they go by identifier and name); else it is
  // there already (`same`). Another book of a name already here is kept under the name with a number.
  // The book here and the one given, byte for byte. Not by the time of change: the one a phone's file window
  // gives may be the time it was chosen - an unchanged book would be kept again, "updated".
  async function sameBytes(a, b) {
    if (a.size !== b.size) return false;
    const STEP = 8 * 1024 * 1024;
    for (let at = 0; at < a.size; at += STEP) {
      const [x, y] = await Promise.all([a.slice(at, at + STEP).arrayBuffer(), b.slice(at, at + STEP).arrayBuffer()]);
      const u = new Uint8Array(x);
      const v = new Uint8Array(y);
      for (let i = 0; i < u.length; i++) if (u[i] !== v[i]) return false;
    }
    return true;
  }
  async function add(files) {
    const out = { added: [], updated: [], same: [], failed: [] };
    const taken = new Map((await under('')).filter(([p]) => !p.includes('/')).map(([p, rec]) => [p.toLowerCase(), { path: p, rec }]));
    for (const file of files) {
      const name = (file.name || 'ספר.epub').replace(/[/\\]/g, '_');
      try {
        if (!/\.(epub|pdf)$/i.test(name)) throw new Error('זה לא ספר EPUB או PDF');
        const { identifier, summary } = await readBook(file, name);
        let path = name;
        let have = null;
        for (let n = 2; taken.has(path.toLowerCase()); n++) {
          const t = taken.get(path.toLowerCase());
          // a book whose identifier cannot be read: the same one, by its name and size
          const same = identifier ? t.rec.kind === 'file' && (await readBook(blobOf(t.rec), t.path)).identifier === identifier
            : t.rec.kind === 'file' && blobOf(t.rec).size === file.size;
          if (same) { have = t; path = t.path; break; }
          path = name.replace(/(\.(epub|pdf))$/i, ' (' + n + ')$1');
        }
        const modified = file.lastModified || Date.now();
        if (have && await sameBytes(blobOf(have.rec), file)) { out.same.push(path); continue; }
        await keepFile(path, file.type ? file : new Blob([file], { type: /\.pdf$/i.test(name) ? 'application/pdf' : EPUB }), modified);
        await keepSummary(path, summary);
        taken.set(path.toLowerCase(), { path, rec: { kind: 'file', blob: file, modified } });
        (have ? out.updated : out.added).push(path);
      } catch (e) {
        out.failed.push({ name, error: e });
      }
    }
    return out;
  }
  async function remove(path) {
    const parts = path.split('/');
    let dir = root;
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    await dir.removeEntry(parts.at(-1), { recursive: true });
    await keepSummary(path, null);
  }

  // ---------- the summaries: inside the books ----------
  // The site is public, so the personal summaries are not in it (build_mobile.py). They come inside the books
  // themselves: the copies claude_translate puts in iCloud Drive carry each book's summary (summaries.py
  // embed: IN_BOOK). Taken from a book when it is added, kept beside it in a database of their own (by its
  // path), and gone with it; the book card reads them as on the computer (window.epvSummaries,
  // window.epvContents). Only a summary of the book's own identifier is taken.
  const IN_BOOK = 'META-INF/epub-viewer-summary.json';
  const SUMS = 'epub_viewer_summaries';
  let sumsOpen = null;
  function sums(mode, fn) {
    sumsOpen ||= new Promise((resolve, reject) => {
      const req = indexedDB.open(SUMS, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { sumsOpen = null; reject(req.error); };
    });
    return sumsOpen.then((d) => new Promise((resolve, reject) => {
      const t = d.transaction('kv', mode);
      const req = fn(t.objectStore('kv'));
      t.oncomplete = () => resolve(req?.result);
      t.onabort = () => reject(t.error || req?.error || new DOMException('השמירה במכשיר נכשלה', 'AbortError'));
    }));
  }
  // A book's identifier (as library.js reads it) and the summary inside it - or '' and null
  async function readBook(blob, name) {
    if (/\.pdf$/i.test(name)) return { identifier: '', summary: null };   // a PDF: known by its name and size
    try {
      const source = await epvBook.fromZip(blob instanceof File ? blob : new File([blob], name));
      const { identifier } = await epvLibrary.readMeta(source);
      let summary = null;
      try {
        const s = JSON.parse((await source.loadText(IN_BOOK)) || 'null');
        if (s?.epvSummary === 1 && identifier && s.identifier === identifier && typeof s.title === 'string'
          && typeof s.summary === 'string' && typeof s.checked === 'string' && /^[0-9a-f]{16}$/.test(s.contents || '')
          && Array.isArray(s.chapters?.chapters)) {
          summary = { identifier, title: s.title, summary: s.summary, contents: s.contents, checked: s.checked, chapters: s.chapters };
        }
      } catch (e) { /* none, or not one */ }
      return { identifier: identifier || '', summary };
    } catch (e) {
      return { identifier: '', summary: null };
    }
  }
  // the summary of the book at `path` kept (or, null, taken off), and the card's summaries again
  async function keepSummary(path, summary) {
    try {
      await sums('readwrite', (os) => (summary ? os.put({ ...summary, added: Date.now() }, 'book:' + path) : os.delete('book:' + path)));
    } catch (e) { /* the book is kept all the same */ }
    await showSummaries();
  }

  // ---------- the summaries: one file of all of them ----------
  // For a device that cannot keep the books in iCloud Drive up to date by itself - a computer without iCloud,
  // whose books were downloaded from the iCloud site: one file, "קורא ספרים - תקצירים.json", that book_studio
  // writes beside the books in iCloud Drive whenever a summary goes in (summaries.py: ALL_FILE). Chosen as a
  // book is, or dropped on the window; kept in the same database (ALL), and a new one takes the place of the
  // one before. Every summary in it, of every book - those not on the device too: a book added later has its
  // summary at once, in "הספרים שלי" and in a library of a folder alike. Only what has the shape summaries.py
  // writes is kept, field by field; a file of another shape is refused, and what was kept stays.
  const ALL = 'all';
  const ALL_NAME = 'קורא ספרים - תקצירים.json';
  let haveAll = false;
  const isSummaries = (file) => /\.json$/i.test(file?.name || '') || file?.type === 'application/json';
  const isText = (x) => typeof x === 'string';
  const isHex = (x) => /^[0-9a-f]{16}$/.test(x || '');
  const isCount = (x) => x === undefined || (typeof x === 'number' && Number.isFinite(x));
  const entries = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o) : null);
  function chaptersOf(c) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.chapters)) return null;
    const out = [];
    for (const ch of c.chapters) {
      if (!ch || !isText(ch.title) || !isText(ch.href) || !isCount(ch.depth) || !isCount(ch.words)
        || (ch.summary !== undefined && !isText(ch.summary)) || (ch.find !== undefined && !isText(ch.find))) return null;
      out.push({ title: ch.title, href: ch.href, depth: ch.depth || 0, words: ch.words || 0,
        ...(isText(ch.summary) ? { summary: ch.summary } : {}), ...(isText(ch.find) ? { find: ch.find } : {}) });
    }
    return { title: isText(c.title) ? c.title : '', chapters: out };
  }
  // what the file holds, as kept - { summaries: [[identifier, [entry...]]...], contents: [[name, chapters]...] },
  // each field copied by itself, nothing else of the file; an entry of another shape is passed over - or null
  // when it is not the file, or holds no summary
  function allOf(d) {
    if (d?.epvSummaries !== 1) return null;
    const books = entries(d.summaries);
    const parts = entries(d.contents);
    if (!books || !parts) return null;
    const summaries = [];
    for (const [identifier, list] of books) {
      const kept = [];
      for (const e of Array.isArray(list) && identifier ? list : []) {
        if (!e || !isText(e.title) || !isText(e.summary) || !isHex(e.contents) || !isText(e.checked)
          || (e.book !== undefined && !isText(e.book?.file))) continue;
        kept.push({ title: e.title, summary: e.summary, contents: e.contents, checked: e.checked, ...(e.book ? { book: { file: e.book.file } } : {}) });
      }
      if (kept.length) summaries.push([identifier, kept]);
    }
    const contents = [];
    for (const [name, c] of parts) {
      const chapters = isHex(name) && chaptersOf(c);
      if (chapters) contents.push([name, chapters]);
    }
    return summaries.length ? { summaries, contents } : null;
  }
  // The file given, kept - with its size and time of change (`from`: see fromFolder). Its number of books;
  // thrown when it is not the summaries' file.
  async function takeAll(file) {
    let d = null;
    try { d = JSON.parse(await file.text()); } catch (e) { /* not JSON */ }
    const all = allOf(d);
    if (!all) throw new Error('זה לא קובץ התקצירים של הקורא');
    const from = { size: file.size, mtime: file.lastModified || 0 };
    await sums('readwrite', (os) => os.put({ kind: ALL, ...all, from, added: Date.now() }, ALL));
    await showSummaries();
    return all.summaries.length;
  }
  // Taken off the device: only the size and time of the file are kept (a record that is not summaries), so that
  // the same file in a library's folder is not taken again - a newer one is.
  async function dropAll() {
    await sums('readwrite', (os) => {
      const r = os.get(ALL);
      r.onsuccess = () => (r.result?.from ? os.put({ kind: 'dropped', from: r.result.from }, ALL) : os.delete(ALL));
      return r;
    });
    await showSummaries();
  }

  // The file of all the summaries in a library's folder (library.js: gather) - downloaded from the iCloud site
  // into the folder of the books, under its name or under the name a download gives a second copy ("... (1)").
  // Taken as one chosen is, when it is newer than the file kept (chosen, dropped, or found in a folder before):
  // a folder read again does not read it again, and of several folders the newest wins. One that is not the
  // summaries' file is said once, not at each reading.
  const isAllName = (name) => { const n = (name || '').normalize('NFC'); return n.startsWith(ALL_NAME.slice(0, -5)) && /\.json$/i.test(n); };
  const refused = new Set();
  let folderQueue = Promise.resolve();
  function fromFolder(handles, where) {
    folderQueue = folderQueue.then(async () => {
      let file = null;
      for (const h of handles) {
        try {
          const f = await h.getFile();
          if (!file || f.lastModified > file.lastModified) file = f;
        } catch (e) { /* gone meanwhile */ }
      }
      if (!file) return;
      const was = (await sums('readonly', (os) => os.get(ALL)))?.from;
      if (was && (file.lastModified < was.mtime || (file.lastModified === was.mtime && file.size === was.size))) return;
      const key = file.name + '\n' + file.size + '\n' + file.lastModified;
      if (refused.has(key)) return;
      const before = haveAll;
      try {
        const n = await takeAll(file);
        api?.toast((before ? 'התקצירים עודכנו' : 'התקצירים נוספו') + ' מהתיקייה „' + where + '”: ' + (n === 1 ? 'ספר אחד' : n + ' ספרים'));
      } catch (e) {
        refused.add(key);
        api?.toast('„' + file.name + '” שבתיקייה „' + where + '” לא נוסף: ' + (api?.reason(e) || e.message), 'error');
      }
    }).catch(() => {});
    return folderQueue;
  }

  // Every summary kept - from the books, and from the file of all of them - for the card. Of a book (its
  // identifier and title) the one taken last: a book added after the file, or a file after the book. Its
  // chapters go with it (the name of a book's chapters is the same in every version of its summary).
  async function showSummaries() {
    try {
      const all = await sums('readonly', (os) => os.getAll());
      const plain = (t) => (t || '').replace(/\s+/g, ' ').trim();
      const best = new Map();
      const put = (identifier, entry, chapters, added) => {
        const key = identifier + '\n' + plain(entry.title);
        if ((best.get(key)?.added ?? -1) <= added) best.set(key, { identifier, entry, chapters, added });
      };
      haveAll = false;
      for (const s of all || []) {
        if (s?.kind === ALL) {
          haveAll = true;
          const parts = new Map(s.contents);
          for (const [identifier, list] of s.summaries) for (const e of list) put(identifier, e, parts.get(e.contents), s.added || 0);
        } else if (s?.identifier) {
          put(s.identifier, { title: s.title, summary: s.summary, contents: s.contents, checked: s.checked }, s.chapters, s.added || 0);
        }
      }
      const summaries = new Map();
      const contents = new Map();
      for (const { identifier, entry, chapters } of best.values()) {
        if (!summaries.has(identifier)) summaries.set(identifier, []);
        summaries.get(identifier).push(entry);
        if (chapters) contents.set(entry.contents, chapters);
      }
      window.epvSummaries = Object.fromEntries(summaries);
      window.epvContents = Object.fromEntries(contents);
      dispatchEvent(new Event('epv-summaries'));   // the book open may have one now: its "עד כאן" (reader.js)
    } catch (e) { /* none */ }
  }
  // at once: the summaries.js of the site (empty) gives way to them, whichever comes first. (The file of all
  // the summaries that the phone's reader kept until 5 December, under 'summaries', is not kept any more.)
  sums('readwrite', (os) => os.delete('summaries')).catch(() => {}).finally(showSummaries);

  // How much the device lets the page keep, and asking that it be kept (a page added to the home screen is
  // granted that; in a tab of Safari what is not visited for a while may be cleared).
  async function persist() {
    try { return (await navigator.storage?.persist?.()) || false; } catch (e) { return false; }
  }
  async function room() {
    try {
      const e = await navigator.storage?.estimate?.();
      return e ? { used: e.usage || 0, quota: e.quota || 0 } : null;
    } catch (e) { return null; }
  }

  // ---------- the page on the site: kept for use without the network ----------
  // The worker is asked at every start for a new build (registering it again by the same name does not ask):
  // a new one keeps the new files, and the app shows them from the next time the page loads - the next start,
  // or the way back from a book to the shelf. With no network the asking fails, and nothing changes.
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    addEventListener('load', () => {
      navigator.serviceWorker.register('inapp_sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update())
        .catch(() => {});
    });
  }
  // Opened as an app (from the home screen), or in a tab of the browser
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ua = navigator.userAgent;
  const IOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const ANDROID = /Android/.test(ua);

  // ---------- on the page ----------
  let api = null;   // what reader.js gives: see attach
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  };

  // The system's window for files: books chosen there come onto the shelf - and the summaries' file (ALL_NAME),
  // as the summaries. Opened inside the click itself (Safari opens it only then).
  const input = el('input', { type: 'file', multiple: true, accept: '.epub,application/epub+zip,.pdf,application/pdf,.json,application/json', hidden: true });
  input.addEventListener('change', () => {
    const files = [...input.files];
    input.value = '';
    receive(files);
  });
  function choose() {
    $('fileMenu')?.hidePopover?.();
    if (api?.busy()) return;
    input.click();
  }

  // Books given to the reader - chosen in the system's window, or handed by the system to the installed app
  // (files or handles): kept on the shelf. One book is opened, as it was chosen to be read; several are shown
  // on the shelf. The summaries' file, given with them or alone, is kept as the summaries (takeAll).
  async function receive(items) {
    const all = [];
    for (const x of items) {
      try { all.push(x instanceof Blob ? x : await x.getFile()); } catch (e) { /* gone meanwhile */ }
    }
    const files = all.filter((f) => !isSummaries(f));
    const said = [];
    const failed = [];
    for (const f of all.filter(isSummaries)) {
      api.toast('מוסיף את התקצירים…');
      const before = haveAll;
      try {
        const n = await takeAll(f);
        said.push((before ? 'התקצירים עודכנו' : 'התקצירים נוספו') + ': ' + (n === 1 ? 'ספר אחד' : n + ' ספרים'));
      } catch (e) {
        failed.push({ name: f.name, error: e });
      }
    }
    if (!files.length && !said.length && !failed.length) return;
    let r = { added: [], updated: [], same: [], failed: [] };
    if (files.length) {
      api.toast(files.length === 1 ? 'מוסיף את הספר…' : 'מוסיף ' + files.length + ' ספרים…');
      r = await add(files);
    }
    r.failed.push(...failed);
    persist();
    if (r.added.length) said.push(r.added.length === 1 ? 'הספר נוסף' : 'נוספו ' + r.added.length + ' ספרים');
    if (r.updated.length) said.push(r.updated.length === 1 ? 'הספר עודכן' : 'עודכנו ' + r.updated.length + ' ספרים');
    if (r.same.length) said.push(r.same.length === 1 ? (files.length === 1 ? 'הספר כבר כאן' : 'ספר אחד כבר היה כאן') : r.same.length + ' ספרים כבר היו כאן');
    if (r.failed.length) said.push('לא נוסף: ' + r.failed.map((f) => '„' + f.name + '” (' + api.reason(f.error) + ')').join(', '));
    api.toast(said.join(' · '), r.failed.length && said.length === 1 ? 'error' : undefined);
    const one = files.length === 1 ? (r.added[0] || r.updated[0] || r.same[0]) : null;
    if (one) {
      if (!api.busy()) await api.openHandle(new FileHandle(one));
      // the shelf, read again behind the book: its square on a computer's start screen counts it (folders)
      if (r.added.length || r.updated.length) epvLibrary.scanQuietly(LIB_ID);
      return;
    }
    if ((!r.added.length && !r.updated.length) || api.hasBook()) return;
    if (epvLibrary.current?.id === LIB_ID) await epvLibrary.scan();
    else await api.showShelf();
  }

  // A long press on a book opens its menu, as a right click does on a computer: Safari on the iPhone sends
  // no right click. (Chrome on Android sends one itself: one menu, not two.) The press that opened the menu
  // is not a click on the book as well.
  function longPress(box, selector) {
    let timer = 0;
    let from = null;
    let fired = false;
    box.addEventListener('touchstart', (e) => {
      clearTimeout(timer);
      fired = false;
      const target = e.touches.length === 1 && e.target.closest(selector);
      if (!target) return;
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      timer = setTimeout(() => {
        fired = true;
        target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: from.x, clientY: from.y }));
      }, 520);
    }, { passive: true });
    box.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (from && Math.hypot(t.clientX - from.x, t.clientY - from.y) > 10) clearTimeout(timer);
    }, { passive: true });
    box.addEventListener('touchend', (e) => {
      clearTimeout(timer);
      if (fired && e.cancelable) e.preventDefault();
    });
    box.addEventListener('touchcancel', () => clearTimeout(timer));
    box.addEventListener('contextmenu', (e) => {
      if (!e.isTrusted) return;
      if (fired) { e.preventDefault(); e.stopPropagation(); return; }   // the browser's own, after ours
      clearTimeout(timer);
    }, true);
  }

  // The menu of a book stays open when the finger that opened it is lifted. Safari counts that lifting as a
  // tap outside the menu (the finger's touch belongs to the book under it), and a menu of the browser's own
  // kind (popover "auto") closes on it: here it is one that closes only when told - by a tap outside it,
  // which then does nothing else (as with the menus of the iPhone), by Escape, or by its own items.
  function bookMenu() {
    const menu = $('shelfMark');
    menu.popover = 'manual';
    let swallow = false;
    document.addEventListener('pointerdown', (e) => {
      swallow = false;
      if (!menu.matches(':popover-open') || menu.contains(e.target)) return;
      menu.hidePopover();
      swallow = true;
    }, true);
    document.addEventListener('click', (e) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.matches(':popover-open')) menu.hidePopover();
    });
  }

  // Whether to ask before a book is taken off the device: asked unless "לא לשאול שוב" was chosen in the
  // question; the item of the menu ⋯ turns the question back on (or off).
  const ASK = 'epv.inapp.askDelete';
  const asking = () => localStorage.getItem(ASK) !== '0';
  let askItem = null;
  function setAsking(on) {
    if (on) localStorage.removeItem(ASK);
    else localStorage.setItem(ASK, '0');
    askItem?.setAttribute('aria-pressed', String(on));
  }

  const TRASH = '<svg class="ico" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/></svg>';

  // The question itself: a window of the page (the browser's own has no "don't ask again").
  let askBox = null;
  function ask(title) {
    if (!asking()) return Promise.resolve(true);
    if (!askBox) {
      askBox = el('dialog', { id: 'inappDelete' });
      askBox.setAttribute('aria-labelledby', 'inappDeleteTitle');
      askBox.innerHTML = '<form method="dialog"><h2 id="inappDeleteTitle"></h2>'
        + '<p>המקום בספר, הסימונים וההערות נשמרים, ויחזרו אם תוסיף אותו שוב.</p>'
        + '<label class="clear-row"><input type="checkbox" id="inappDeleteQuiet">'
        + '<span><b>לא לשאול שוב</b><small>אפשר להחזיר את השאלה בתפריט ⋯</small></span></label>'
        + '<div class="pick-actions"><button class="btn primary inapp-del" value="delete">מחק</button>'
        + '<button class="btn ghost" value="">ביטול</button></div></form>';
      document.body.append(askBox);
    }
    $('inappDeleteTitle').textContent = 'למחוק את „' + title + '” מהמכשיר?';
    $('inappDeleteQuiet').checked = false;
    askBox.returnValue = '';
    askBox.showModal();
    return new Promise((done) => askBox.addEventListener('close', () => {
      const yes = askBox.returnValue === 'delete';
      if (yes && $('inappDeleteQuiet').checked) setAsking(false);
      done(yes);
    }, { once: true }));
  }

  // A book of the shelf taken off the device - from its menu or its card (library.js: deleteBook), asked first
  // unless the reader said not to ask. What the reader kept of it (the place, the marks, the status) stays, and
  // is there again if the book is added again. True when it is gone; a failure is thrown.
  async function deleteBook(path, title) {
    if (!(await ask(title))) return false;
    await remove(path);
    await api.dropRecent(path);
    return true;
  }
  function deleteItem() {
    // in the menu ⋯: whether to ask (a ✓ when it does)
    askItem = el('button', { type: 'button', className: 'menu-item', id: 'menuAskDelete',
      title: 'לפני שספר נמחק מהמכשיר, לשאול אם למחוק' });
    askItem.innerHTML = TRASH + '<span>לשאול לפני מחיקת ספר</span>';
    askItem.setAttribute('aria-pressed', String(asking()));
    $('menuClear')?.after(askItem);
    askItem.addEventListener('click', () => {
      setAsking(!asking());
      api.toast(asking() ? 'לפני מחיקת ספר תופיע שאלה' : 'ספרים יימחקו בלי לשאול');
    });
    // the summaries of the file (takeAll) off the device - there only while they are kept; those that came
    // inside books stay, and go with their books
    const allItem = el('button', { type: 'button', className: 'menu-item danger', id: 'menuDropAll', hidden: true,
      title: 'התקצירים שנוספו מ„' + ALL_NAME + '”. התקצירים שבתוך הספרים נשארים.' });
    allItem.innerHTML = TRASH + '<span>מחק את קובץ התקצירים מהמכשיר…</span>';
    askItem.after(allItem);
    $('fileMenu').addEventListener('beforetoggle', (e) => { if (e.newState === 'open') allItem.hidden = !haveAll; });
    allItem.addEventListener('click', async () => {
      $('fileMenu').hidePopover();
      if (!confirm('למחוק מהמכשיר את התקצירים שנוספו מקובץ התקצירים?\nאפשר להוסיף אותם שוב מהקובץ שב־iCloud Drive.')) return;
      try {
        await dropAll();
      } catch (e) {
        api.toast('לא ניתן למחוק את התקצירים: ' + api.reason(e), 'error');
        return;
      }
      api.toast('התקצירים מהקובץ נמחקו מהמכשיר');
    });
  }

  // How to add the page to the home screen, in this browser: books added in a tab of the browser are not
  // there in the app on the home screen (each keeps its own storage), and the browser may clear a tab's.
  function howToInstall() {
    if (IOS && /CriOS/.test(ua)) return 'בכרום: כפתור השיתוף שמימין לשורת הכתובת, גוללים את החלון למטה, ואז „הוספה למסך הבית” (Add to Home Screen).';
    if (IOS && /FxiOS|EdgiOS/.test(ua)) return 'בתפריט של הדפדפן: „שיתוף”, ואז „הוספה למסך הבית” (Add to Home Screen).';
    if (IOS) return 'בספארי: כפתור השיתוף (ריבוע עם חץ למעלה), ואז „הוספה למסך הבית” (Add to Home Screen).';
    if (ANDROID) return 'בכרום: התפריט ⋮, ואז „התקנת האפליקציה” או „הוספה למסך הבית”.';
    return '';
  }
  let installPrompt = null;   // Chrome's own offer to install (Android), kept for the button
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    showInstall();
  });
  addEventListener('appinstalled', () => { installPrompt = null; showInstall(); });
  let installBox = null;
  function showInstall() {
    if (!installBox) return;
    const how = howToInstall();
    installBox.hidden = standalone() || (!how && !installPrompt) || localStorage.getItem('epv.inapp.installSeen') === '1';
    installBox.querySelector('.inapp-how').textContent = installPrompt ? '' : how;
    installBox.querySelector('.inapp-install').hidden = !installPrompt;
  }
  function installNote() {
    const go = el('button', { type: 'button', className: 'btn primary inapp-install', textContent: 'התקן', hidden: true });
    const x = el('button', { type: 'button', className: 'bar-icon inapp-x', textContent: '×', title: 'הסתר' });
    x.setAttribute('aria-label', 'הסתר');
    installBox = el('div', { id: 'inappInstall', hidden: true },
      el('p', {}, el('b', { textContent: 'כדאי להוסיף את הקורא למסך הבית. ' }),
        'משם הוא נפתח כיישום, גם בלי אינטרנט, והספרים נשמרים בו. ספרים שמוסיפים בלשונית של הדפדפן לא עוברים ליישום. ',
        el('span', { className: 'inapp-how' })),
      go, x);
    go.addEventListener('click', async () => {
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice.catch(() => null);
      installPrompt = null;
      showInstall();
    });
    x.addEventListener('click', () => { localStorage.setItem('epv.inapp.installSeen', '1'); showInstall(); });
    $('shelf').prepend(installBox);
    showInstall();
  }

  // The shelf with no books: what it is for, and the button that fills it.
  function welcome() {
    const add = el('button', { type: 'button', className: 'btn primary', textContent: 'הוסף ספרים' });
    add.addEventListener('click', choose);
    const box = el('div', { id: 'inappWelcome', hidden: true },
      el('h2', { textContent: 'הספרים שלך יישמרו כאן' }),
      el('p', { textContent: 'בוחרים קובצי EPUB או PDF מהקבצים שבמכשיר — מ־iCloud Drive, מ„במכשיר”, מ־Google Drive. הם נשמרים בתוך הקורא, ונפתחים גם בלי אינטרנט.' }),
      add);
    $('shelf').append(box);
    // after each drawing of the shelf (it sets the words for an empty one each time)
    const sync = () => {
      const hide = epvLibrary.current?.id !== LIB_ID || epvLibrary.books.length > 0 || !!$('shelfSearch').value.trim();
      if (box.hidden !== hide) box.hidden = hide;
    };
    new MutationObserver(sync).observe($('shelfEmpty'), { attributes: true, childList: true, characterData: true, subtree: true });
    new MutationObserver(sync).observe($('shelf'), { attributes: true, attributeFilter: ['hidden'] });
    $('shelfSearch').addEventListener('input', sync);
  }

  // The words of the page that speak of files and folders of a computer, said as they are on a phone.
  function words() {
    $('emptyOpen').textContent = 'הוסף ספרים';
    const open = $('menuOpen');
    open.querySelector('span').textContent = 'הוסף ספרים…';
    open.querySelector('kbd')?.remove();
    // and its button, in a computer's bar (folders)
    $('btnOpen').title = 'הוסף ספרים ל„' + LIB_NAME + '”';
    $('btnOpen').setAttribute('aria-label', 'הוסף ספרים');
    // a button for adding, among the shelf's tools
    const plus = el('button', { type: 'button', className: 'bar-icon', id: 'inappAdd', title: 'הוסף ספרים מהמכשיר' });
    plus.setAttribute('aria-label', 'הוסף ספרים');
    plus.innerHTML = '<svg class="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
    plus.addEventListener('click', choose);
    $('shelfTools').prepend(plus);
    // how the books are shown, as an icon on a narrow screen (its words do not fit there)
    $('shelfViewBtn').insertAdjacentHTML('afterbegin', '<svg class="ico inapp-sort" viewBox="0 0 24 24"><path d="M4 7h10M4 12h7M4 17h4M17 5v14M14 16l3 3 3-3"/></svg>');
  }

  // The library in one row over the books, as Readest's: the search, the view, and the reader's buttons
  // (inapp.css). Covers or rows go into the view's menu, and the count of the books into the search's words -
  // the library's name and count, over it, are gone: on the device there is one library.
  function shelfRow() {
    const modes = $('shelfModes');
    $('shelfViewMenu').prepend(el('div', { className: 'inapp-modes' }, el('div', { className: 'menu-label', textContent: 'תצוגה' }), modes));
    const count = $('shelfCount');
    const search = $('shelfSearch');
    const say = () => {
      const n = count.textContent.trim();
      const words = n ? 'חיפוש ב' + (/^\d/.test(n) ? '־' : '') + n : '';
      if (words && search.placeholder !== words) {
        search.placeholder = words;
        search.setAttribute('aria-label', words);
      }
    };
    new MutationObserver(say).observe(count, { childList: true, characterData: true, subtree: true });
    new MutationObserver(say).observe(search, { attributes: true, attributeFilter: ['placeholder'] });
    say();
  }

  // A colour as the page's style gives it - the palette's oklch(), or rgb() - as #rrggbb, for theme-color.
  // (By the numbers, not through a canvas: in a private tab Safari adds noise to what a canvas gives back.)
  function plainColour(css) {
    let m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/.exec(css);
    let rgb;
    if (m) {
      const L = Number(m[1]) / (m[2] ? 100 : 1);
      const C = Number(m[3]);
      const h = (Number(m[4]) * Math.PI) / 180;
      const a = C * Math.cos(h);
      const b = C * Math.sin(h);
      const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
      const k = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
      const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
      rgb = [4.0767416621 * l - 3.3077115913 * k + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * k - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * k + 1.707614701 * s]
        .map((x) => Math.min(1, Math.max(0, x)))
        .map((x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));
    } else if ((m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(css))) {
      rgb = [m[1], m[2], m[3]].map((v) => Math.round(Number(v)));
    } else return null;
    return '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  // The bar of the clock and the battery in the colour of what is under it - the toolbar, which is the book's
  // page with a book open (index.html: body.has-book) - not a band of its own. (theme-color: the two in the
  // page's head are for its first moment, by the system's light or dark.)
  function statusBar() {
    const bar = document.querySelector('.toolbar');
    for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.remove();
    const meta = el('meta', { name: 'theme-color' });
    document.head.append(meta);
    let asked = 0;
    const paint = () => {
      asked = 0;
      const hex = plainColour(getComputedStyle(bar).backgroundColor);
      if (hex && meta.content !== hex) meta.content = hex;
    };
    const ask = () => { if (!asked) asked = requestAnimationFrame(paint); };
    // a book opened or closed, the palette, light or dark (look.js: the root's attributes and #paletteCss)
    new MutationObserver(ask).observe(document.documentElement, { attributes: true });
    new MutationObserver(ask).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(ask).observe(document.head, { childList: true, characterData: true, subtree: true });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ask);
    paint();
  }

  // The screen of a book, for a finger: pages or scrolling is chosen in "מראה" (the toolbar has no room for
  // it), and the book's name opens its details. (The bars show when a book opens and go with the first page
  // turned; a tap in the middle of the page brings them back - reader.js, inapp.css.)
  function bookScreen() {
    const flow = el('div', { className: 'inapp-flow' }, el('div', { className: 'view-label', textContent: 'פריסה' }));
    flow.append($('flowSeg'));
    $('lookPanel').querySelector(':scope > div')?.before(flow);
    $('bookTitle').addEventListener('click', () => { if (document.body.classList.contains('has-book')) $('bookInfo').click(); });
    const bar = document.querySelector('.toolbar');
    new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', bar.offsetHeight + 'px')).observe(bar);
  }

  // The page is the screen, and does not move up. Safari moves it to show a field the keyboard would cover, and in
  // an app on the home screen (iOS 26 on) it may stay moved once the keyboard is gone - its top hidden under the
  // band of the clock (inapp.css: the page as tall as what shows). Not while the keyboard is up, nor zoomed in.
  function stayPut() {
    const vv = window.visualViewport;
    if (!vv) return;
    const put = () => {
      if (!(scrollX || scrollY) || vv.scale > 1.01 || vv.height < innerHeight * 0.85) return;
      scrollTo(0, 0);
    };
    vv.addEventListener('resize', put);
    addEventListener('scroll', put, { passive: true });
  }

  // reader.js: { toast, reason, busy, hasBook, openHandle, showShelf, dropRecent }
  function attach(reader) {
    api = reader;
    document.body.append(input);
    words();
    shelfRow();
    stayPut();
    statusBar();
    bookScreen();
    welcome();
    installNote();
    deleteItem();
    bookMenu();
    longPress($('shelfItems'), '.shelf-book');
  }

  return { LIB_ID, LIB_NAME, folders, root, revive, deleteBook, isMine, withShelf, add, remove, persist, room, standalone, attach, choose, receive, isSummaries, isAllName, fromFolder };
})();
