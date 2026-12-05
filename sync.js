// The reader's memory of a book - where the reader is, when they last read, the reading status, the marks -
// kept also in a file in the folder of the library the book is in: .epub-viewer.json. A library folder in
// iCloud Drive (or Dropbox, or any folder that syncs) carries it to the reader on another computer.
//
// The file: { version: 1, books: { <bookId>: { pos, frac, read, status, statusAt, marks: [...], gone: {cfi: time}, tags, tagsAt,
// contOff } }, view: { at, prefs: { view, size, group, sort, ... } } } - contOff: when it was taken off "ספרים אחרונים"
// (it is back once read after that); view: the library's own choices of how it is shown (library.js), the
// latest made on either computer - kept on the disk with the library, so a browser whose storage was cleared
// shows it as it was; reading: { at, prefs } - the look and the reading settings (reader.js), the same in
// every library's file, the latest chosen.
// Each computer keeps its own copy in localStorage (the epv.* keys reader.js and library.js use) and the
// file is merged with it, both ways, by time: the newer place wins, a status set later wins, marks are joined
// - a mark made on either side stays, a mark deleted on either side goes (`gone`, by the time it was deleted).
// Nothing is written without permission to write in the folder; nothing is asked for at a time the reader
// did not click.
'use strict';
window.epvSync = (() => {
  const NAME = '.epub-viewer.json';
  let api = null;   // { store, idbGet, libraries }

  const num = (v) => Number(v) || 0;
  const json = (v, fallback) => { try { return JSON.parse(v); } catch (e) { return fallback; } };

  // ---------- this computer's memory of a book ----------
  function local(bookId) {
    const s = api.store;
    return {
      pos: s.get('epv.pos:' + bookId),
      frac: num(s.get('epv.frac:' + bookId)),
      read: num(s.get('epv.read:' + bookId)),
      status: s.get('epv.status:' + bookId),
      statusAt: num(s.get('epv.statusAt:' + bookId)),
      marks: json(s.get('epv.marks:' + bookId), []) || [],
      gone: json(s.get('epv.marksGone:' + bookId), {}) || {},
      tags: json(s.get('epv.tags:' + bookId), []) || [],
      tagsAt: num(s.get('epv.tagsAt:' + bookId)),
      contOff: num(s.get('epv.contOff:' + bookId)),
    };
  }
  function setLocal(bookId, e) {
    const s = api.store;
    s.set('epv.pos:' + bookId, e.pos || null);
    s.set('epv.frac:' + bookId, e.frac ? String(e.frac) : null);
    s.set('epv.read:' + bookId, e.read ? String(e.read) : null);
    s.set('epv.status:' + bookId, e.status || null);
    s.set('epv.statusAt:' + bookId, e.statusAt ? String(e.statusAt) : null);
    s.set('epv.marks:' + bookId, e.marks?.length ? JSON.stringify(e.marks) : null);
    s.set('epv.marksGone:' + bookId, e.gone && Object.keys(e.gone).length ? JSON.stringify(e.gone) : null);
    s.set('epv.tags:' + bookId, e.tags?.length ? JSON.stringify(e.tags) : null);
    s.set('epv.tagsAt:' + bookId, e.tagsAt ? String(e.tagsAt) : null);
    s.set('epv.contOff:' + bookId, e.contOff ? String(e.contOff) : null);
  }

  // Two memories of one book made one.
  function merge(a, b) {
    if (!a) return b;
    if (!b) return a;
    const later = num(b.read) > num(a.read) ? b : a;
    const status = num(b.statusAt) > num(a.statusAt) ? b : a;
    const tags = num(b.tagsAt) > num(a.tagsAt) ? b : a;   // the tags set last, as a whole
    const gone = { ...(a.gone || {}) };
    for (const [cfi, t] of Object.entries(b.gone || {})) gone[cfi] = Math.max(num(gone[cfi]), num(t));
    const marks = new Map();
    for (const m of [...(a.marks || []), ...(b.marks || [])]) {
      const have = marks.get(m.cfi);
      if (!have || num(m.at) > num(have.at)) marks.set(m.cfi, m);
    }
    return {
      pos: later.pos || a.pos || b.pos || null,
      frac: num(later.frac),
      read: Math.max(num(a.read), num(b.read)),
      status: status.status || null,
      statusAt: num(status.statusAt),
      marks: [...marks.values()].filter((m) => !(num(gone[m.cfi]) >= num(m.at))),
      gone,
      tags: tags.tags || [],
      tagsAt: num(tags.tagsAt),
      contOff: Math.max(num(a.contOff), num(b.contOff)),
    };
  }

  // ---------- the file ----------
  async function readFile(root) {
    try {
      const text = await (await (await root.getFileHandle(NAME)).getFile()).text();
      const data = JSON.parse(text);
      return data && typeof data.books === 'object' ? data : { version: 1, books: {} };
    } catch (e) {
      return { version: 1, books: {} };
    }
  }
  async function writeFile(root, data) {
    const fh = await root.getFileHandle(NAME, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(data, null, 1) + '\n');
    await w.close();
  }
  const can = async (handle, mode) => {
    try { return (await handle.queryPermission({ mode })) === 'granted'; } catch (e) { return false; }
  };

  // The library a book is in: the one whose folder holds the book's file (or folder). Null when none, or
  // when the folder may not be read now.
  async function libraryOf(handle) {
    if (!handle) return null;
    for (const lib of await api.libraries()) {
      if (!(await can(lib.root, 'read'))) continue;
      try {
        if (await lib.root.resolve(handle)) return lib;
      } catch (e) { /* another kind of handle */ }
    }
    return null;
  }

  // From the file into this computer: one book, as it opens - or every book of a library, for its shelf.
  async function pull(lib, bookId) {
    const data = await readFile(lib.root);
    const ids = bookId ? [bookId] : Object.keys(data.books);
    for (const id of ids) {
      const there = data.books[id];
      if (!there) continue;
      setLocal(id, merge(local(id), there));
    }
  }

  // From this computer into the file: the book's memory, merged with what is there. Only with permission to
  // write, already given; a later push carries it, once given.
  const pending = new Map();   // bookId -> library
  const pendingViews = new Map();   // library id -> { lib, view }
  let pendingReading = null;        // { at, prefs }: for every library
  let timer = 0;
  function push(lib, bookId) {
    if (!lib || !bookId) return;
    pending.set(bookId, lib);
    clearTimeout(timer);
    timer = setTimeout(flush, 1500);
  }
  async function flush() {
    const byLib = new Map();
    const of = (lib) => {
      if (!byLib.has(lib.id)) byLib.set(lib.id, { lib, ids: [], view: null });
      return byLib.get(lib.id);
    };
    for (const [bookId, lib] of pending) of(lib).ids.push(bookId);
    for (const { lib, view } of pendingViews.values()) of(lib).view = view;
    if (pendingReading) for (const lib of await api.libraries()) of(lib).reading = pendingReading;
    pending.clear();
    pendingViews.clear();
    pendingReading = null;
    for (const { lib, ids, view, reading } of byLib.values()) {
      if (!(await can(lib.root, 'readwrite'))) continue;
      const data = await readFile(lib.root);
      for (const id of ids) {
        const merged = merge(data.books[id], local(id));
        data.books[id] = merged;
        setLocal(id, merged);   // what the other computer added comes here too
      }
      if (view && !(num(data.view?.at) > num(view.at))) data.view = view;   // a later choice there stays
      if (reading && !(num(data.reading?.at) > num(reading.at))) data.reading = reading;
      try {
        await writeFile(lib.root, data);
      } catch (e) {
        console.error(e);
      }
    }
  }

  // The library's choices of how it is shown: what the file has ({ at, prefs }, or null), and this computer's
  // latest, into the file - with permission to write, already given, as a book's memory.
  async function viewOf(lib) {
    const view = (await readFile(lib.root)).view;
    return view && typeof view.prefs === 'object' ? view : null;
  }
  function pushView(lib, view) {
    if (!lib?.root || !view) return;
    pendingViews.set(lib.id, { lib, view });
    clearTimeout(timer);
    timer = setTimeout(flush, 1500);
  }

  // The reading settings: what a library's file has ({ at, prefs }, or null), and this computer's latest, into
  // every library's file.
  async function readingOf(lib) {
    const reading = (await readFile(lib.root)).reading;
    return reading && typeof reading.prefs === 'object' ? reading : null;
  }
  function pushReading(reading) {
    if (!reading) return;
    pendingReading = reading;
    clearTimeout(timer);
    timer = setTimeout(flush, 1500);
  }

  return { init(a) { api = a; }, libraryOf, pull, push, flush, merge, viewOf, pushView, readingOf, pushReading, NAME };
})();
