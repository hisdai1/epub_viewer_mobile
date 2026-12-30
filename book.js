// A book on the disk, as foliate-js reads it (loadText, loadBlob, getSize), and the one way it is written:
// a single file of the book replaced, everything else left byte for byte as it was.
//
// A book is a .epub file - a zip archive - or a folder that is an unpacked .epub (Apple Books keeps some
// books that way), or a PDF file (read only: pdfbook.js). A file opened through Chrome's file picker, or
// dropped on the page, comes with a handle that can write it back; without one (Safari, Firefox) a changed
// book is downloaded as a copy.
'use strict';
window.epvBook = (() => {
  const { configure, ZipReader, BlobReader, TextWriter, BlobWriter } = foliate;
  configure({ useWebWorkers: false });

  // ---------- reading ----------

  // Desktop and imported copies on the phone use the same checked summary, scoped to this EPUB.
  const IN_BOOK = 'META-INF/epub-viewer-summary.json';
  const isText = (x) => typeof x === 'string';
  const isCount = (x) => x === undefined || (typeof x === 'number' && Number.isFinite(x));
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
  async function embeddedSummary(source, identifier) {
    if (!identifier || source?.kind !== 'zip') return null;
    try {
      const s = JSON.parse(await source.loadText(IN_BOOK));
      if (s?.epvSummary !== 1 || s.identifier !== identifier || !isText(s.title) || !isText(s.summary)
        || !isText(s.checked) || !s.checked || !isText(s.contents) || !/^[0-9a-f]{16}$/.test(s.contents)) return null;
      const chapters = chaptersOf(s.chapters);
      if (chapters?.chapters.length) return { identifier, title: s.title, summary: s.summary, contents: s.contents, checked: s.checked, chapters };
    } catch (e) { /* unavailable or malformed: the reader can still use its own summary */ }
    return null;
  }

  // ---------- a recording inside the book ----------
  // Chapters read aloud in one of the Mac app's voices (record.js), for a device without them. It is all beside the
  // book, in META-INF, as the summary is: the chapters and the package stay byte for byte, so marks and places, which
  // count the elements and the text nodes of a chapter, are the same with a recording and without one.
  //   RECORDING: { epvRecording: 1, voices: [{ name, gender, chapters: { <the chapter's file>: { sound, times } } }] }
  //   times:     { epvTimes: 1, paragraphs, end, read: [{ n, mark, words: [[at, length, start], ...] }] }
  // paragraphs: how many the chapter has, and n: which of them, both by paragraphsOf (reader.js), shown or not. mark: its
  // text, as markOf has it. at and length: a word's place in that text. start and end: seconds in the sound.
  const RECORDING = 'META-INF/epub-viewer-recording.json';
  const markOf = (text) => text.length + '-' + crc32(new TextEncoder().encode(text)).toString(16);
  const parsed = async (source, name) => { try { return JSON.parse(await source.loadText(name)); } catch (e) { return null; } };
  // [{ name, gender, chapters: Map(file -> { sound, times }) }], only of files the book does have
  async function recordingsOf(source) {
    if (!source?.has?.(RECORDING)) return [];
    const list = await parsed(source, RECORDING);
    if (list?.epvRecording !== 1 || !Array.isArray(list.voices)) return [];
    return list.voices.filter((v) => v && isText(v.name) && v.name && v.chapters && typeof v.chapters === 'object').map((v) => ({
      name: v.name,
      gender: /^(?:fe)?male$/.test(v.gender) ? v.gender : '',
      chapters: new Map(Object.entries(v.chapters).filter(([, c]) => isText(c?.sound) && isText(c.times) && source.has(c.sound) && source.has(c.times))),
    }));
  }
  // The times of a chapter, or null when they are not whole and in order.
  async function timesOf(source, name) {
    const t = await parsed(source, name);
    const count = (x) => Number.isInteger(x) && x >= 0;
    if (t?.epvTimes !== 1 || !count(t.paragraphs) || !Number.isFinite(t.end) || !Array.isArray(t.read) || !t.read.length) return null;
    let n = -1;
    let time = 0;
    for (const p of t.read) {
      if (!count(p?.n) || p.n <= n || p.n >= t.paragraphs || !isText(p.mark) || !Array.isArray(p.words) || !p.words.length) return null;
      n = p.n;
      for (const w of p.words) {
        if (!Array.isArray(w) || !count(w[0]) || !count(w[1]) || !w[1] || !Number.isFinite(w[2]) || w[2] < time) return null;
        time = w[2];
      }
    }
    return t.end > time ? t : null;
  }

  async function zipMap(file) {
    const entries = await new ZipReader(new BlobReader(file)).getEntries();
    return { entries, map: new Map(entries.map((e) => [e.filename, e])) };
  }

  // source: { kind: 'zip' | 'folder' | 'pdf', name, handle?, file?, ... } plus the three readers foliate-js calls.
  async function fromZip(file, handle = null) {
    const source = { kind: 'zip', name: file.name, handle, file, lastModified: file.lastModified };
    let zip = await zipMap(file);
    source.reload = async (newFile) => {
      zip = await zipMap(newFile);
      source.file = newFile;
      source.lastModified = newFile.lastModified;
    };
    // A file of the book, read from the file as it was when opened. Changed on the disk since (built again, or
    // its pages edited in another tab), the browser no longer lets it be read - every part not read yet would
    // be missing (pages of pictures coming blank): the reader is told (source.onChanged), and opens it again.
    // (Safari, of a book kept on the phone and written since: NotFoundError - the file it was is gone.)
    const read = (name, writer) => {
      const entry = zip.map.get(name);
      if (!entry) return null;
      return entry.getData(writer).catch((e) => {
        if (e?.name === 'NotReadableError' || e?.name === 'NotFoundError') source.onChanged?.(e);
        throw e;
      });
    };
    source.loadText = (name) => read(name, new TextWriter());
    source.loadBlob = (name, type) => read(name, new BlobWriter(type));
    source.getSize = (name) => zip.map.get(name)?.uncompressedSize ?? 0;
    source.has = (name) => zip.map.has(name);
    source.indexOf = (name) => zip.entries.indexOf(zip.map.get(name));
    source.count = () => zip.entries.length;
    return source;
  }

  // A folder: every file of it is listed first, because foliate-js asks for sizes without waiting.
  async function fromFolder(dir) {
    const files = new Map();
    async function walk(handle, prefix) {
      for await (const [name, child] of handle.entries()) {
        if (child.kind === 'file') files.set(prefix + name, { handle: child, file: await child.getFile() });
        else await walk(child, prefix + name + '/');
      }
    }
    await walk(dir, '');
    if (!files.has('META-INF/container.xml')) throw new Error(T('התיקייה אינה ספר: אין בה META-INF/container.xml'));
    const source = { kind: 'folder', name: dir.name, handle: dir, files };
    source.loadText = (name) => (files.has(name) ? files.get(name).file.text() : null);
    source.loadBlob = (name) => files.get(name)?.file ?? null;
    source.getSize = (name) => files.get(name)?.file.size ?? 0;
    source.has = (name) => files.has(name);
    return source;
  }

  // A folder dropped where there are no handles (the old entries interface): read only.
  async function fromEntry(entry) {
    const files = new Map();
    async function walk(dirEntry, prefix) {
      const reader = dirEntry.createReader();
      for (;;) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const child of batch) {
          if (child.isFile) files.set(prefix + child.name, { file: await new Promise((resolve, reject) => child.file(resolve, reject)) });
          else await walk(child, prefix + child.name + '/');
        }
      }
    }
    await walk(entry, '');
    if (!files.has('META-INF/container.xml')) throw new Error(T('התיקייה אינה ספר: אין בה META-INF/container.xml'));
    const source = { kind: 'folder', name: entry.name, handle: null, files };
    source.loadText = (name) => (files.has(name) ? files.get(name).file.text() : null);
    source.loadBlob = (name) => files.get(name)?.file ?? null;
    source.getSize = (name) => files.get(name)?.file.size ?? 0;
    source.has = (name) => files.has(name);
    return source;
  }

  // A PDF file (pdfbook.js shows it): nothing of an EPUB's inside - what asks for a file of the book finds none,
  // and it is never written.
  const isPdf = (file) => /\.pdf$/i.test(file?.name || '') || file?.type === 'application/pdf';
  function fromPdf(file, handle = null) {
    const source = { kind: 'pdf', name: file.name, handle, file, lastModified: file.lastModified };
    source.reload = async (newFile) => {
      source.file = newFile;
      source.lastModified = newFile.lastModified;
    };
    source.loadText = async () => null;
    source.loadBlob = async () => null;
    source.getSize = () => 0;
    source.has = () => false;
    return source;
  }
  // a book's file, whichever it is: a PDF, else an EPUB
  const fromFile = (file, handle = null) => (isPdf(file) ? fromPdf(file, handle) : fromZip(file, handle));
  // foliate-js's book of a source: a PDF's from pdfbook.js, an EPUB's from foliate-js (`loader`: what it reads
  // the book through - the source itself, unless the reader puts its edits between)
  const bookOf = (source, loader = source) => (source.kind === 'pdf' ? epvPdf.open(source) : new foliate.EPUB(loader).init());

  // ---------- writing one file of a zip ----------

  const SIG_LOCAL = 0x04034b50;
  const SIG_CENTRAL = 0x02014b50;
  const SIG_END = 0x06054b50;
  const SIG_DESCRIPTOR = 0x08074b50;

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function dosTime(d) {
    return [
      (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    ];
  }

  // The archive with the entries numbered in `changes` (index in the order of its central directory -> the
  // new bytes) replaced, those numbered in `removed` left out, and the files of `added` ([{ name, data }])
  // put at its end - compressed, or with `stored` as they are: sound is compressed already. Every other entry - its local header, its compressed bytes, its descriptor - is copied as
  // it is, so the first entry stays the uncompressed "mimetype" an EPUB must start with.
  // The archive is not read whole: only its list of files at its end, and the header of each entry. The new
  // one is made of slices of the old file - a book of pictures of two gigabytes is more than the browser lets
  // be read into the memory at once, and would not be written at all.
  function replaceInZip(file, index, data) {
    return rewriteZip(file, new Map([[index, data]]), []);
  }
  async function rewriteZip(file, changes, added = [], removed = new Set()) {
    const bytesAt = async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());
    // the archive's last record, within its last 64 KB
    const tailFrom = Math.max(0, file.size - 22 - 0xffff);
    const tail = await bytesAt(tailFrom, file.size);
    const tdv = new DataView(tail.buffer);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tdv.getUint32(i, true) === SIG_END) { end = i; break; }
    }
    if (end < 0) throw new Error(T('הקובץ אינו ארכיון תקין'));
    const count = tdv.getUint16(end + 10, true);
    const cdLength = tdv.getUint32(end + 12, true);
    const cdOffset = tdv.getUint32(end + 16, true);
    if (count === 0xffff || cdOffset === 0xffffffff || cdLength === 0xffffffff) throw new Error(T('ארכיון גדול מדי לעריכה (ZIP64)'));

    // the list of its files
    const cd = await bytesAt(cdOffset, cdOffset + cdLength);
    const dv = new DataView(cd.buffer);
    const records = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (p + 46 > cd.length || dv.getUint32(p, true) !== SIG_CENTRAL) throw new Error(T('הארכיון פגום: רשימת הקבצים שבסופו שבורה'));
      const n = dv.getUint16(p + 28, true);
      const extra = dv.getUint16(p + 30, true);
      const len = 46 + n + extra + dv.getUint16(p + 32, true);
      let usize = dv.getUint32(p + 24, true);
      let csize = dv.getUint32(p + 20, true);
      let offset = dv.getUint32(p + 42, true);
      // where in the record the 64-bit sizes and place of the entry are, when they are there (-1: not)
      let usizeAt = -1;
      let csizeAt = -1;
      let offsetAt = -1;
      // An archive past 2 GB (Python's zipfile, for one) keeps the place of a later entry - and some keep a
      // size too - in its ZIP64 extra field, 64 bits: the fields set to 0xffffffff, in their order there.
      if (usize === 0xffffffff || csize === 0xffffffff || offset === 0xffffffff) {
        for (let e = p + 46 + n; e + 4 <= p + 46 + n + extra; e += 4 + dv.getUint16(e + 2, true)) {
          if (dv.getUint16(e, true) !== 1) continue;
          let q = e + 4;
          if (usize === 0xffffffff) { usize = Number(dv.getBigUint64(q, true)); usizeAt = q - p; q += 8; }
          if (csize === 0xffffffff) { csize = Number(dv.getBigUint64(q, true)); csizeAt = q - p; q += 8; }
          if (offset === 0xffffffff) { offset = Number(dv.getBigUint64(q, true)); offsetAt = q - p; }
          break;
        }
        if (usize >= 0xffffffff || csize >= 0xffffffff || offset >= 0xffffffff) throw new Error(T('ארכיון גדול מדי לעריכה (מעל 4 גיגה)'));
      }
      records.push({ at: p, len, flags: dv.getUint16(p + 8, true), csize, offset, usizeAt, csizeAt, offsetAt, name: cd.slice(p + 46, p + 46 + n) });
      p += len;
    }
    for (const index of [...changes.keys(), ...removed]) if (index < 0 || index >= records.length) throw new Error(T('הקובץ לא נמצא בארכיון'));
    if (removed.has(0)) throw new Error(T('הקובץ הראשון של הספר לא נמחק'));
    // a new entry, or a changed one: compressed, with its sizes known (no descriptor)
    // (data: bytes, or a blob: a large one that is stored is not held in the memory with all the others)
    const entry = async (nameBytes, given, flags, stored) => {
      const data = given instanceof Blob ? new Uint8Array(await given.arrayBuffer()) : given;
      const packed = stored ? data : await deflate(data);
      const crc = crc32(data);
      const [time, date] = dosTime(new Date());
      const head = new Uint8Array(30 + nameBytes.length);
      const hdv = new DataView(head.buffer);
      hdv.setUint32(0, SIG_LOCAL, true);
      hdv.setUint16(4, 20, true);
      hdv.setUint16(6, flags, true);
      hdv.setUint16(8, stored ? 0 : 8, true);
      hdv.setUint16(10, time, true);
      hdv.setUint16(12, date, true);
      hdv.setUint32(14, crc, true);
      hdv.setUint32(18, packed.length, true);
      hdv.setUint32(22, data.length, true);
      hdv.setUint16(26, nameBytes.length, true);
      head.set(nameBytes, 30);
      return { head, body: stored ? given : packed, size: packed.length, length: data.length, crc, time, date };
    };

    const parts = [];
    const central = [];
    let pos = 0;
    for (const [i, r] of records.entries()) {
      if (removed.has(i)) continue;
      const lp = r.offset;
      const head = new DataView((await bytesAt(lp, lp + 30)).buffer);
      if (head.byteLength < 30 || head.getUint32(0, true) !== SIG_LOCAL) throw new Error(T('הארכיון פגום: כותרת של קובץ חסרה'));
      const dataStart = lp + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      let dataEnd = dataStart + r.csize;
      if (r.flags & 8) {
        const sig = new DataView((await bytesAt(dataEnd, dataEnd + 4)).buffer);
        dataEnd += sig.byteLength === 4 && sig.getUint32(0, true) === SIG_DESCRIPTOR ? 16 : 12;
      }
      const rec = cd.slice(r.at, r.at + r.len);
      const rdv = new DataView(rec.buffer);
      const placeAt = (at) => {
        if (r.offsetAt >= 0) rdv.setBigUint64(r.offsetAt, BigInt(at), true);
        else rdv.setUint32(42, at, true);
      };
      if (!changes.has(i)) {
        parts.push(file.slice(lp, dataEnd));
        placeAt(pos);
        pos += dataEnd - lp;
      } else {
        const flags = r.flags & 0x0800; // the name's "UTF-8" mark stays; no descriptor: the sizes are known
        const { head, body, size, length, crc, time, date } = await entry(r.name, changes.get(i), flags);
        parts.push(head, body);
        rdv.setUint16(6, 20, true);
        rdv.setUint16(8, flags, true);
        rdv.setUint16(10, 8, true);
        rdv.setUint16(12, time, true);
        rdv.setUint16(14, date, true);
        rdv.setUint32(16, crc, true);
        // the sizes where the record keeps them: in its 64-bit fields, or in its own
        if (r.csizeAt >= 0) rdv.setBigUint64(r.csizeAt, BigInt(size), true);
        else rdv.setUint32(20, size, true);
        if (r.usizeAt >= 0) rdv.setBigUint64(r.usizeAt, BigInt(length), true);
        else rdv.setUint32(24, length, true);
        placeAt(pos);
        pos += head.length + size;
      }
      central.push(rec);
    }
    for (const { name, data, stored } of added) {
      const nameBytes = new TextEncoder().encode(name);
      const { head, body, size, length, crc, time, date } = await entry(nameBytes, data, 0x0800, stored);
      parts.push(head, body);
      const rec = new Uint8Array(46 + nameBytes.length);
      const rdv = new DataView(rec.buffer);
      rdv.setUint32(0, SIG_CENTRAL, true);
      rdv.setUint16(4, 20, true);
      rdv.setUint16(6, 20, true);
      rdv.setUint16(8, 0x0800, true);
      rdv.setUint16(10, stored ? 0 : 8, true);
      rdv.setUint16(12, time, true);
      rdv.setUint16(14, date, true);
      rdv.setUint32(16, crc, true);
      rdv.setUint32(20, size, true);
      rdv.setUint32(24, length, true);
      rdv.setUint16(28, nameBytes.length, true);
      rdv.setUint32(42, pos, true);
      rec.set(nameBytes, 46);
      central.push(rec);
      pos += head.length + size;
    }
    const cdSize = central.reduce((s, r) => s + r.length, 0);
    if (pos + cdSize >= 0xffffffff) throw new Error(T('ארכיון גדול מדי לעריכה (מעל 4 גיגה)'));
    const endRec = tail.slice(end, end + 22 + tdv.getUint16(end + 20, true));
    const edv = new DataView(endRec.buffer);
    const total = records.length - removed.size + added.length;
    edv.setUint16(8, total, true);
    edv.setUint16(10, total, true);
    edv.setUint32(12, cdSize, true);
    edv.setUint32(16, pos, true);
    return new Blob([...parts, ...central, endRec], { type: 'application/epub+zip' });
  }

  // ---------- writing back ----------

  async function canWrite(handle) {
    if (!handle?.requestPermission) return false;
    const opts = { mode: 'readwrite' };
    if ((await handle.queryPermission?.(opts)) === 'granted') return true;
    return (await handle.requestPermission(opts)) === 'granted';
  }

  // Replaces file `name` of the book with `text`. Returns how it was kept: 'file' (written in place),
  // 'download' (a copy was downloaded: no way to write this book), or throws with a reason.
  function writeText(source, name, text) {
    return writeFiles(source, [{ name, data: text }]);
  }

  const inBytes = (files) => files.map((f) => ({ ...f, data: typeof f.data === 'string' ? new TextEncoder().encode(f.data) : f.data }));
  // The archive with these files in it and those of `removed` out, read back before anyone writes it: the same entries
  // and the new ones, each with its new bytes, and none of those taken out.
  async function changed(source, bytes, removed = []) {
    const changes = new Map();
    const added = [];
    for (const f of bytes) {
      const index = source.indexOf(f.name);
      if (index >= 0) changes.set(index, f.data); else added.push(f);
    }
    const gone = new Set(removed.map((name) => source.indexOf(name)));
    if (gone.has(-1)) throw new Error(T('קובץ שהיה אמור לצאת מהספר לא נמצא בו'));
    const blob = await rewriteZip(source.file, changes, added, gone);
    const check = await zipMap(blob);
    if (check.entries.length !== source.count() + added.length - gone.size) throw new Error(T('הבדיקה של הארכיון החדש נכשלה: מספר הקבצים השתנה'));
    if (removed.some((name) => check.map.has(name))) throw new Error(T('הבדיקה של הארכיון החדש נכשלה: קובץ שהוצא נשאר בו'));
    for (const { name, data: given } of bytes) {
      const data = given instanceof Blob ? new Uint8Array(await given.arrayBuffer()) : given;
      const back = new Uint8Array(await (await check.map.get(name)?.getData(new BlobWriter()))?.arrayBuffer() ?? new ArrayBuffer(0));
      if (back.length !== data.length || back.some((x, k) => x !== data[k])) throw new Error(T('הבדיקה של הארכיון החדש נכשלה: {name} לא נקרא בחזרה', { name }));
    }
    return blob;
  }
  // The book with these files in it, as a new file. The one it was opened from is not written.
  async function copyWith(source, files) {
    if (source.kind !== 'zip') throw new Error(T('רק ספר שהוא קובץ אחד אפשר להעתיק עם הקלטה'));
    return changed(source, inBytes(files));
  }

  // Writes files into the book - new ones (a cover) or ones it has - each { name, data: text or bytes } - and
  // takes the files named in `removed` out of it (pages taken out of a book of pictures).
  async function writeFiles(source, files, removed = []) {
    const bytes = inBytes(files);
    if (source.kind === 'folder') {
      if (!source.handle) throw new Error(T('אין לדפדפן גישה לכתוב לתיקייה הזו. פתח אותה מתוך ספרייה.'));
      if (!(await canWrite(source.handle))) throw new Error(T('לא ניתנה הרשאה לכתוב לתיקייה.'));
      for (const { name, data } of bytes) {
        const parts = name.split('/');
        let dir = source.handle;
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
        const fh = await dir.getFileHandle(parts.at(-1), { create: true });
        const w = await fh.createWritable();
        await w.write(data);
        await w.close();
        source.files.set(name, { handle: fh, file: await fh.getFile() });
      }
      for (const name of removed) {
        const parts = name.split('/');
        let dir = source.handle;
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
        await dir.removeEntry(parts.at(-1));
        source.files.delete(name);
      }
      return 'file';
    }
    // the permission first, while the key press or click that saves still counts as the reader's own act
    if (source.handle) {
      if (!(await canWrite(source.handle))) throw new Error(T('לא ניתנה הרשאה לכתוב לקובץ.'));
      const now = await source.handle.getFile();
      if (now.lastModified !== source.lastModified || now.size !== source.file.size) {
        throw new Error(T('הספר השתנה בדיסק מאז שנפתח. פתח אותו מחדש ונסה שוב.'));
      }
    }
    const blob = await changed(source, bytes, removed);
    if (source.handle) {
      const w = await source.handle.createWritable();
      await w.write(blob);
      await w.close();
      await source.reload(await source.handle.getFile());
      return 'file';
    }
    const copy = new File([blob], source.name, { type: 'application/epub+zip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(copy);
    a.download = source.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    await source.reload(copy);
    return 'download';
  }

  return { SUMMARY: IN_BOOK, embeddedSummary, chaptersOf, RECORDING, markOf, recordingsOf, timesOf, fromZip, fromPdf, fromFile, isPdf, bookOf, fromFolder, fromEntry, writeText, writeFiles, copyWith, replaceInZip, rewriteZip, crc32, canWrite };
})();
