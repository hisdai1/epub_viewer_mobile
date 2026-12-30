// A book's details written into its package document (the .opf): title, subtitle, authors, series and its
// number, description, subjects, language, publisher, date. Only the elements of what changed are touched;
// the rest of the document stays as it is. Both ways books declare a series and a role are kept in step:
// EPUB 3's (meta refines) and calibre's (meta name="calibre:series"), and the date the book was modified is
// set, as EPUB 3 asks of every change.
'use strict';
window.epvMeta = (() => {
  const OPF = 'http://www.idpf.org/2007/opf';
  const DC = 'http://purl.org/dc/elements/1.1/';

  function applyEdits(opfText, edits) {
    const doc = new DOMParser().parseFromString(opfText, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error(T('קובץ ההגדרות של הספר לא נקרא'));
    const pkg = doc.documentElement;
    const md = doc.getElementsByTagNameNS(OPF, 'metadata')[0] || doc.getElementsByTagNameNS('*', 'metadata')[0];
    if (!md) throw new Error(T('אין בספר פרטים לעדכן'));
    const epub3 = /^3/.test(pkg.getAttribute('version') || '');
    const dc = (local) => [...md.getElementsByTagNameNS(DC, local)];
    const metas = () => [...md.getElementsByTagNameNS('*', 'meta')];
    const refines = (el, property) => (el.id ? metas().filter((m) => m.getAttribute('refines') === '#' + el.id && (!property || m.getAttribute('property') === property)) : []);
    const drop = (el) => { for (const m of refines(el)) m.remove(); el.remove(); };
    let n = 0;
    const freshId = (base) => { let id; do id = base + (++n); while (doc.getElementById(id)); return id; };
    const make = (local, text) => {
      const el = doc.createElementNS(DC, 'dc:' + local);
      el.textContent = text;
      return el;
    };
    const meta = (attrs, text) => {
      const el = doc.createElementNS(OPF, 'meta');
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      if (text != null) el.textContent = text;
      return el;
    };
    // a new element goes after the last of its kind, else at the end of the metadata
    const place = (el, after) => {
      if (after?.parentNode) after.after(el); else md.append(el);
      return el;
    };
    const one = (local, value) => {
      if (value === undefined) return;
      const els = dc(local);
      if (!value) { els.forEach(drop); return; }
      if (els.length) els[0].textContent = value; else place(make(local, value), dc('title').at(-1));
    };

    // the title, and the subtitle
    const titles = dc('title');
    const type = (t) => refines(t, 'title-type')[0]?.textContent.trim();
    const main = titles.find((t) => type(t) === 'main') ?? titles[0];
    if (edits.title !== undefined && edits.title) {
      if (main) main.textContent = edits.title; else md.prepend(make('title', edits.title));
    }
    if (edits.subtitle !== undefined) {
      const subs = titles.filter((t) => t !== main && type(t) === 'subtitle');
      if (!edits.subtitle) subs.forEach(drop);
      else if (subs.length) subs[0].textContent = edits.subtitle;
      else if (epub3) {
        const t = make('title', edits.subtitle);
        t.id = freshId('subtitle');
        place(t, dc('title').at(-1));
        t.after(meta({ refines: '#' + t.id, property: 'title-type' }, 'subtitle'));
      }
    }

    // the authors: the creators with no role or the role of an author; translators and others stay
    if (edits.authors !== undefined) {
      const roleOf = (c) => refines(c, 'role')[0]?.textContent.trim() || c.getAttributeNS(OPF, 'role') || c.getAttribute('opf:role') || '';
      const old = dc('creator').filter((c) => ['', 'aut'].includes(roleOf(c)));
      // the new authors stand where the old ones stood
      let prev = old[0]?.previousElementSibling || dc('title').at(-1);
      old.forEach(drop);
      for (const name of edits.authors.filter(Boolean)) {
        const c = make('creator', name);
        if (prev?.parentNode) prev.after(c); else md.append(c);
        prev = c;
      }
    }

    // the series and its number
    if (edits.series !== undefined) {
      const coll = metas().filter((m) => m.getAttribute('property') === 'belongs-to-collection'
        && ['series', ''].includes(refines(m, 'collection-type')[0]?.textContent.trim() || ''));
      const calibre = (name) => metas().find((m) => m.getAttribute('name') === name);
      const index = edits.seriesIndex != null && edits.seriesIndex !== '' ? String(edits.seriesIndex) : '';
      if (!edits.series) {
        coll.forEach(drop);
        calibre('calibre:series')?.remove();
        calibre('calibre:series_index')?.remove();
      } else {
        if (coll.length || epub3) {
          let c = coll[0];
          if (!c) {
            c = place(meta({ property: 'belongs-to-collection', id: freshId('series') }), metas().at(-1));
            c.after(meta({ refines: '#' + c.id, property: 'collection-type' }, 'series'));
          }
          c.textContent = edits.series;
          const pos = refines(c, 'group-position')[0];
          if (index) {
            if (pos) pos.textContent = index;
            else c.after(meta({ refines: '#' + c.id, property: 'group-position' }, index));
          } else pos?.remove();
        }
        if (calibre('calibre:series') || !epub3) {
          const s = calibre('calibre:series') || place(meta({ name: 'calibre:series' }), metas().at(-1));
          s.setAttribute('content', edits.series);
          const i = calibre('calibre:series_index');
          if (index) (i || place(meta({ name: 'calibre:series_index' }), s)).setAttribute('content', index);
          else i?.remove();
        }
      }
    }

    // the subjects: as many elements as subjects
    if (edits.subjects !== undefined) {
      const old = dc('subject');
      const after = old[0]?.previousElementSibling;
      old.forEach(drop);
      let prev = after || dc('creator').at(-1) || dc('title').at(-1);
      for (const x of edits.subjects.filter(Boolean)) prev = place(make('subject', x), prev);
    }

    one('description', edits.description);
    one('publisher', edits.publisher);
    one('language', edits.language);
    if (edits.published !== undefined) {
      const date = dc('date').find((d) => !/modification/.test(d.getAttributeNS(OPF, 'event') || d.getAttribute('opf:event') || ''));
      if (!edits.published) date?.remove();
      else if (date) date.textContent = edits.published;
      else place(make('date', edits.published), dc('publisher').at(-1) || dc('title').at(-1));
    }

    // when it was modified
    if (epub3) {
      const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
      const mod = metas().find((m) => m.getAttribute('property') === 'dcterms:modified');
      if (mod) mod.textContent = stamp; else place(meta({ property: 'dcterms:modified' }, stamp), metas().at(-1));
    }

    const head = /^\s*<\?xml[^>]*\?>\s*/.exec(opfText)?.[0] || '';
    return head + new XMLSerializer().serializeToString(doc.documentElement) + (/\n$/.test(opfText) ? '\n' : '');
  }

  // A cover image put into the book (href: next to the package document): its manifest item, marked as the
  // cover the EPUB 3 way (properties="cover-image", taken from any other item) and the EPUB 2 way (<meta
  // name="cover">), and the date of the change. style: a drawn cover's (coverart.js), kept as calibre keeps its
  // own (<meta name="epv:cover-style">), so that the next book of its series is drawn the same; none for a cover
  // that is not drawn.
  function addCover(opfText, href, mediaType, style = '') {
    const doc = new DOMParser().parseFromString(opfText, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error(T('קובץ ההגדרות של הספר לא נקרא'));
    const pkg = doc.documentElement;
    const manifest = doc.getElementsByTagNameNS(OPF, 'manifest')[0];
    const md = doc.getElementsByTagNameNS(OPF, 'metadata')[0];
    if (!manifest || !md) throw new Error(T('אין בספר רשימת קבצים'));
    const epub3 = /^3/.test(pkg.getAttribute('version') || '');
    const ID = 'epv-cover';
    for (const item of [...manifest.getElementsByTagNameNS(OPF, 'item')]) {
      if (item.getAttribute('id') === ID || item.getAttribute('href') === href) { item.remove(); continue; }
      const props = (item.getAttribute('properties') || '').split(/\s+/).filter((p) => p && p !== 'cover-image');
      if (props.length) item.setAttribute('properties', props.join(' ')); else item.removeAttribute('properties');
    }
    const item = doc.createElementNS(OPF, 'item');
    item.setAttribute('id', ID);
    item.setAttribute('href', href);
    item.setAttribute('media-type', mediaType);
    if (epub3) item.setAttribute('properties', 'cover-image');
    manifest.append(item);
    const metas = () => [...md.getElementsByTagNameNS('*', 'meta')];
    const cover = metas().find((m) => m.getAttribute('name') === 'cover');
    if (cover) cover.setAttribute('content', ID);
    else {
      const m = doc.createElementNS(OPF, 'meta');
      m.setAttribute('name', 'cover');
      m.setAttribute('content', ID);
      md.append(m);
    }
    const drawn = metas().find((m) => m.getAttribute('name') === 'epv:cover-style');
    if (!style) drawn?.remove();
    else if (drawn) drawn.setAttribute('content', style);
    else {
      const m = doc.createElementNS(OPF, 'meta');
      m.setAttribute('name', 'epv:cover-style');
      m.setAttribute('content', style);
      md.append(m);
    }
    if (epub3) {
      const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
      const mod = metas().find((m) => m.getAttribute('property') === 'dcterms:modified');
      if (mod) mod.textContent = stamp;
    }
    const head = /^\s*<\?xml[^>]*\?>\s*/.exec(opfText)?.[0] || '';
    return head + new XMLSerializer().serializeToString(pkg) + (/\n$/.test(opfText) ? '\n' : '');
  }

  return { applyEdits, addCover };
})();
