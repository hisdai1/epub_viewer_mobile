// A PDF file as a book of fixed pages - as foliate-js shows a comic or a scanned book (foliate_fixed_layout.js):
// each page of the file is a section, drawn by PDF.js (vendor/pdfjs.js, built by build_pdfjs.py). Made after
// foliate-js's own pdf.js, with the reader's changes:
//   - the engine is loaded the first time a PDF is opened, not with the page: 2 MB a book of EPUB never needs;
//   - its worker is a thread of its own where the page has an address (the installed app, the phone's site),
//     and runs on the page itself where it has none (opened from the disk, which may not start a worker);
//   - the file is read in parts, as they are asked for: a scanned book of 400 MB and 1300 pages opens at once;
//   - a page is drawn again only when its size changes, the drawing before it stopped - foliate-js drew it at
//     every layout, and added its text a second time over the first;
//   - the page is drawn with the screen's pixels, but never more than a device can hold, and shown as a
//     picture (a canvas shows nothing in the frame, which runs no scripts);
//   - a page let go (foliate_fixed_layout.js: unload) frees what PDF.js holds for it;
//   - the links of a page are plain links over it (the reader's frame runs no scripts): to a place in the
//     file, or to an address on the web (http, https, mailto only);
//   - the text of a page, for the search (createDocument): a paragraph for each line;
//   - the way the pages turn, from the language - else from Hebrew or Arabic letters in the name or the text;
//   - the title: the file's own, unless it is a name a program gave ("Microsoft Word - ...", "untitled"), else
//     the file's name.
// PDF.js runs no script of a PDF (isEvalSupported off, no scripting) and no WebAssembly (useWasm off: the
// page's security policy forbids it; the decoders the engine needs are bundled as JavaScript).
'use strict';
window.epvPdf = (() => {
  const isPdf = (file) => /\.pdf$/i.test(file?.name || '') || file?.type === 'application/pdf';
  // a canvas larger than this is drawn with fewer pixels than the screen's (the limit of PDF.js's viewer on
  // iOS, whose Safari refuses larger ones)
  const MAX_PIXELS = 4096 * 4096;

  // ---------- the engine ----------
  let engine = null;
  const script = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(T('מנוע ה־PDF לא נטען')));
    document.head.append(s);
  });
  // A worker that answers: its first message says it is ready. One that does not (its file not served, a
  // policy that forbids it) is let go, and the engine runs on the page.
  function startWorker() {
    let worker;
    try { worker = new Worker('vendor/pdfjs.worker.js'); } catch (e) { return Promise.resolve(null); }
    return new Promise((resolve) => {
      const done = (ok) => {
        clearTimeout(timer);
        if (!ok) worker.terminate();
        resolve(ok ? worker : null);
      };
      const timer = setTimeout(() => done(false), 15000);
      worker.addEventListener('message', (e) => { if (e.data?.action === 'ready') done(true); }, { once: true });
      worker.addEventListener('error', () => done(false), { once: true });
    });
  }
  function load() {
    engine ||= (async () => {
      await script('vendor/pdfjs.js');
      const lib = window.pdfjsLib;
      const worker = /^https?:$/.test(location.protocol) && typeof Worker === 'function' ? await startWorker() : null;
      if (worker) lib.GlobalWorkerOptions.workerPort = worker;
      else await script('vendor/pdfjs.worker.js');   // window.pdfjsWorker: PDF.js runs it here
      return lib;
    })();
    engine.catch(() => { engine = null; });
    return engine;
  }

  // ---------- the file ----------
  // `source`: { file, onChanged? } - the file read in parts; a part that cannot be read (the file changed on
  // the disk since it was opened) is told, as book.js tells it of an EPUB. `ask`: a password asked for, if
  // the file has one - else such a file is not opened.
  async function openDocument(source, ask = true) {
    const lib = await load();
    // A file handed down by the tab strip produces ArrayBuffers from its window, which PDF.js rejects
    // in this one. Clone the File into this window once, keeping the bytes on disk and reading only ranges.
    const file = source.file instanceof Blob ? source.file : structuredClone(source.file);
    const transport = new lib.PDFDataRangeTransport(file.size, []);
    transport.requestDataRange = (begin, end) => {
      file.slice(begin, end).arrayBuffer().then((chunk) => transport.onDataRange(begin, chunk), (e) => {
        if (e?.name === 'NotReadableError' || e?.name === 'NotFoundError') source.onChanged?.(e);
      });
    };
    const task = lib.getDocument({
      range: transport, rangeChunkSize: 512 * 1024, disableAutoFetch: true, disableStream: true,
      isEvalSupported: false, useWasm: false, enableXfa: false, ownerDocument: document,
    });
    let refused = false;
    task.onPassword = (answer, why) => {
      const word = ask ? prompt(why === lib.PasswordResponses.INCORRECT_PASSWORD
        ? T('הסיסמה לא נכונה. הסיסמה של „{name}”:', { name: file.name }) : T('הקובץ „{name}” מוגן בסיסמה. הסיסמה:', { name: file.name })) : null;
      if (word == null) { refused = true; task.destroy(); } else answer(word);
    };
    try {
      return await task.promise;
    } catch (e) {
      if (refused || e?.name === 'PasswordException') throw new Error(T('הקובץ מוגן בסיסמה'));
      if (e?.name === 'InvalidPDFException') throw new Error(T('הקובץ אינו PDF תקין'));
      throw e;
    }
  }

  // ---------- what is written of it ----------
  const plain = (x) => (Array.isArray(x) ? x.join(', ') : typeof x === 'string' ? x : '').replace(/\s+/g, ' ').trim();
  // a title a program wrote for itself, not the book's
  const JUNK = /^(untitled|unknown|title|document|book|pdf|microsoft (word|powerpoint)\b|\s*$)|\.(docx?|rtf|odt|pdf|indd|qxd|qxp|p65|pm\d|tex|txt|html?|ps)\b/i;
  const nameOf = (file) => (file.name || '').replace(/\.pdf$/i, '');
  const RTL_LANG = /^(he|iw|yi|ar|fa|ur)\b/i;
  const rtlLetters = (s) => (s.match(/[֐-׿؀-ۿ]/g) || []).length;
  const latinLetters = (s) => (s.match(/[A-Za-z]/g) || []).length;
  async function detailsOf(pdf, file) {
    const meta = await pdf.getMetadata().catch(() => null);
    const info = meta?.info || {};
    const xmp = meta?.metadata;
    const get = (key) => { try { return xmp?.get(key) ?? null; } catch (e) { return null; } };
    const own = plain(get('dc:title') ?? info.Title);
    const title = own && !JUNK.test(own) ? own : nameOf(file);
    let language = plain(get('dc:language') ?? info.Language);
    // the language, else Hebrew or Arabic letters in the name, else in the text of its first pages
    let rtl = RTL_LANG.test(language) || (!language && rtlLetters(title + ' ' + file.name) > 0);
    if (!language && !rtl) {
      let text = '';
      for (let i = 1; i <= Math.min(pdf.numPages, 8) && text.length < 400; i++) {
        try { text += (await (await pdf.getPage(i)).getTextContent()).items.map((x) => x.str || '').join(' '); } catch (e) { /* the next */ }
      }
      rtl = rtlLetters(text) > latinLetters(text);
    }
    if (rtl && !language) language = 'he';
    const author = plain(get('dc:creator') ?? info.Author);
    return {
      title,
      author: JUNK.test(author) ? '' : author,
      description: plain(get('dc:description') ?? info.Subject),
      publisher: plain(get('dc:publisher')),
      language,
      dir: rtl ? 'rtl' : 'ltr',
    };
  }
  // the first page, `width` pixels wide - the cover
  async function coverOf(pdf, width) {
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
    page.cleanup();
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  }
  // For a library: the details and the cover of a PDF, without keeping it open. Never asks for a password.
  async function details(file) {
    const pdf = await openDocument({ file }, false);
    try {
      return { ...(await detailsOf(pdf, file)), pages: pdf.numPages, cover: await coverOf(pdf, 360).catch(() => null) };
    } finally {
      pdf.loadingTask.destroy();
    }
  }

  // ---------- a page ----------
  const pageHtml = (w, h) => `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=${w}, height=${h}">
<style>
html, body { margin: 0; padding: 0; overflow: hidden; background: #fff; }
#page { position: relative; }
#paint img { display: block; user-select: none; -webkit-user-select: none; }
${window.epvPdfCss || ''}
.textLayer span, .textLayer br { color: transparent; position: absolute; white-space: pre; transform-origin: 0 0; }
#links a { position: absolute; display: block; z-index: 2; }
</style></head><body><div id="page"><div id="paint"></div><div class="textLayer"></div><div id="links"></div></div></body></html>`;

  const drawn = new WeakMap();   // a page's document -> { scale, stop }
  const cancelled = (e) => e?.name === 'RenderingCancelledException' || e?.name === 'AbortException';
  // The page drawn into its document at `scale`: the picture, the text over it, and its links. A drawing at
  // another scale still going is stopped; the new picture takes the old one's place when it is ready.
  async function draw(lib, pdf, page, doc, scale, pictures) {
    const was = drawn.get(doc);
    if (was && Math.abs(was.scale - scale) < 1e-3) return;
    was?.stop();
    const run = { scale, stopped: false, tasks: [], stop() { this.stopped = true; for (const t of this.tasks) t.cancel?.(); } };
    drawn.set(doc, run);
    const viewport = page.getViewport({ scale });
    const box = doc.getElementById('page');
    if (!box) return;
    doc.documentElement.style.setProperty('--scale-factor', String(scale));
    box.style.width = viewport.width + 'px';
    box.style.height = viewport.height + 'px';
    try {
      // drawn in the reader's document, where PDF.js loads the fonts, then put into the page's
      const px = Math.max(0.25, Math.min(devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height))));
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * px);
      canvas.height = Math.floor(viewport.height * px);
      canvas.style.width = viewport.width + 'px';
      canvas.style.height = viewport.height + 'px';
      const task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, transform: px === 1 ? null : [px, 0, 0, px, 0, 0] });
      run.tasks.push(task);
      await task.promise;
      if (run.stopped) return;
      // Shown as a picture: the page's frame runs no scripts, and in a document without scripts a canvas shows
      // what is written inside it, not what was drawn on it (the HTML standard says so).
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      canvas.width = canvas.height = 0;   // its memory, at once
      if (run.stopped || !blob) return;
      const img = doc.createElement('img');
      const url = URL.createObjectURL(blob);
      pictures.add(url);
      img.src = url;
      img.alt = '';
      img.draggable = false;
      img.style.width = viewport.width + 'px';
      img.style.height = viewport.height + 'px';
      await img.decode().catch(() => {});
      if (run.stopped) { URL.revokeObjectURL(url); pictures.delete(url); return; }
      const old = doc.querySelector('#paint img');
      doc.getElementById('paint').replaceChildren(img);
      if (old) { URL.revokeObjectURL(old.src); pictures.delete(old.src); }

      const text = doc.querySelector('.textLayer');
      text.replaceChildren();
      const layer = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport });
      run.tasks.push(layer);
      await layer.render();
      if (run.stopped) return;
      const end = doc.createElement('div');
      end.className = 'endOfContent';
      text.append(end);

      const links = doc.getElementById('links');
      links.replaceChildren();
      for (const a of await page.getAnnotations({ intent: 'display' })) {
        if (a.subtype !== 'Link' || !Array.isArray(a.rect)) continue;
        const href = typeof a.url === 'string' && /^(https?|mailto):/i.test(a.url) ? a.url : a.dest ? JSON.stringify(a.dest) : null;
        if (!href) continue;
        const [x1, y1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1]);
        const [x2, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3]);
        const link = doc.createElement('a');
        link.setAttribute('href', href);
        Object.assign(link.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' });
        links.append(link);
      }
      if (run.stopped) links.replaceChildren();
    } catch (e) {
      if (!cancelled(e)) console.warn('a page of the PDF was not drawn', e);
      if (drawn.get(doc) === run) drawn.delete(doc);
    }
  }

  // the text of a page, a paragraph for each line - what the search reads
  async function textDocument(page) {
    const content = await page.getTextContent();
    const doc = document.implementation.createHTMLDocument('');
    let line = doc.createElement('p');
    for (const item of content.items) {
      if (item.str) line.append(item.str);
      if (item.hasEOL) {
        doc.body.append(line);
        line = doc.createElement('p');
      }
    }
    doc.body.append(line);
    return doc;
  }

  // ---------- the book ----------
  async function open(source) {
    const lib = await load();
    const pdf = await openDocument(source);
    const file = source.file;
    const d = await detailsOf(pdf, file);
    // a place in the file: [a page's reference or number, ...] or the name of one
    async function indexOf(href) {
      let dest = JSON.parse(href);
      if (typeof dest === 'string') dest = await pdf.getDestination(dest);
      const ref = Array.isArray(dest) ? dest[0] : null;
      if (Number.isInteger(ref)) return ref;
      if (ref && typeof ref === 'object') return pdf.getPageIndex(ref);
      throw new Error('no such place in the file');
    }
    const tocItem = (item) => ({
      label: item.title || '',
      href: item.dest ? JSON.stringify(item.dest) : '',
      subitems: item.items?.length ? item.items.map(tocItem) : null,
    });
    const outline = await pdf.getOutline().catch(() => null);
    const urls = new Map();   // a section's page, while it is loaded
    const book = {
      pdf: true,
      rendition: { layout: 'pre-paginated' },
      dir: d.dir,
      metadata: { title: d.title, author: d.author, description: d.description, publisher: d.publisher, language: d.language, identifier: '' },
      toc: (outline || []).map(tocItem),
      sections: Array.from({ length: pdf.numPages }, (_, i) => ({
        id: i,
        linear: 'yes',
        size: 1000,
        load: async () => {
          if (urls.has(i)) return urls.get(i);
          const page = await pdf.getPage(i + 1);
          const { width, height } = page.getViewport({ scale: 1 });
          const src = URL.createObjectURL(new Blob([pageHtml(width, height)], { type: 'text/html' }));
          const pictures = new Set();   // the pictures of the page drawn, let go with it
          const out = { src, pictures, onZoom: ({ doc, scale }) => { draw(lib, pdf, page, doc, scale, pictures); } };
          urls.set(i, out);
          return out;
        },
        unload: () => {
          const out = urls.get(i);
          if (!out) return;
          urls.delete(i);
          URL.revokeObjectURL(out.src);
          for (const url of out.pictures) URL.revokeObjectURL(url);
          pdf.getPage(i + 1).then((page) => page.cleanup()).catch(() => {});
        },
        createDocument: async () => textDocument(await pdf.getPage(i + 1)),
      })),
      isExternal: (uri) => /^(https?|mailto):/i.test(uri),
      resolveHref: async (href) => ({ index: await indexOf(href) }),
      splitTOCHref: async (href) => {
        try { return [await indexOf(href), null]; } catch (e) { return [null, null]; }
      },
      getTOCFragment: (doc) => doc.documentElement,
      getCover: () => coverOf(pdf, 480),
      destroy: () => {
        for (const out of urls.values()) for (const url of [out.src, ...out.pictures]) URL.revokeObjectURL(url);
        urls.clear();
        pdf.loadingTask.destroy();
      },
    };
    return book;
  }

  return { isPdf, load, open, details };
})();
