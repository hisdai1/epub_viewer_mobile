// The reader: opening a book, the contents, page turning, the look, the place in each book, and editing its
// text - from "עריכת ספר" in the file menu, or a small "ערוך" next to text selected.
'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  // The look and the reading settings: kept in the browser, and also in the file in every library's folder
  // (READING, below - sync.js), so a browser that forgot them, or another computer, reads as it was left.
  const READING = ['mdv.theme', 'mdv.palette', 'epv.size', 'epv.font', 'epv.columns', 'epv.flow', 'epv.lh', 'epv.align',
    'epv.margin', 'epv.width', 'epv.hyph', 'epv.footPin', 'epv.fit', 'epv.paper'];
  let onReading = null;   // a reading setting chosen (set below)
  const store = {
    get(key, fallback = null) {
      try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch (e) { return fallback; }
    },
    set(key, value) {
      try { if (value === null || value === '') localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (e) { /* private mode */ }
      if (onReading && READING.includes(key)) onReading();
    },
  };
  const LTR = epvLang.id !== 'he';   // the interface runs from the left (lang.js) - a book has a direction of its own
  $('welcomeTitle').textContent = T('מה נקרא היום?');
  $('moreTitle').textContent = T('עוד פעולות');
  $('thisBookLabel').textContent = T('בספר הזה');
  $('readingLabel').textContent = T('קריאה');
  $('manageLabel').textContent = T('ניהול');
  $('moreType').textContent = T('יישור ופיצול מילים');
  $('paperAuto').textContent = T('לפי הממשק');

  // the reading settings, from what is kept
  // Flowing text starts in one centred column. Fixed pages keep their spread by default.
  const columnCount = fixed => Number(store.get('epv.columns')) === 1 ? 1
    : store.get('epv.columns') === '2' || fixed ? 2 : 1;
  const settings = (fixed = false) => ({
    flow: store.get('epv.flow') === 'scrolled' ? 'scrolled' : 'paginated',
    size: Math.min(200, Math.max(70, Number(store.get('epv.size')) || 100)),
    font: ['assistant', 'frank', 'david'].includes(store.get('epv.font')) ? store.get('epv.font') : 'book',
    columns: columnCount(fixed),
    // typography: '' is the book's own
    lineHeight: ['1.6', '1.85', '2.1'].includes(store.get('epv.lh')) ? store.get('epv.lh') : '',
    align: ['justify', 'start'].includes(store.get('epv.align')) ? store.get('epv.align') : '',
    margin: ['3%', '6%', '11%'].includes(store.get('epv.margin')) ? store.get('epv.margin') : '6%',
    width: ['560px', '720px', '900px'].includes(store.get('epv.width')) ? store.get('epv.width') : '720px',
    hyphens: store.get('epv.hyph') === '1',
    // a book of fixed pages (comics, scans): each page whole in the window (''), as wide as it, or its own size
    fit: ['width', 'original'].includes(store.get('epv.fit')) ? store.get('epv.fit') : '',
    // reading in private: no heading in the text, no name of the book on the screen (discreet, below). Kept on
    // this device only - not in the folders' file (READING): the phone on a bus, not the computer at home
    discreet: store.get('epv.discreet') === '1',
  });
  // the size of a page of fixed pages, as the renderer takes it (foliate_fixed_layout.js: zoom)
  const zoomOf = (fit) => (fit === 'width' ? 'fit-width' : fit === 'original' ? '1' : 'fit-page');

  const state = {
    source: null,     // the book on the disk (book.js)
    book: null,       // foliate-js's book
    view: null,       // <foliate-view>
    bookId: null,     // the book's name in the reader's memory: its identifier, else its file name
    title: '',
    recentId: null,   // its entry in the list of recent books
    pending: null,    // the entry this tab is waiting to open, until the reader allows reading it again
    generated: false, // a book claude_translate builds: an edit here is lost when it is built again
    docs: new WeakMap(), // chapter document -> its index in the book
    recordings: [],   // the voices the Mac app recorded into this copy of it (book.js: recordingsOf)
    editing: null,
    ...settings(),
  };
  window.epvState = state; // for the checks

  // ---------- the font, as in md_viewer ----------
  if (window.MDV_FONT_CSS) {
    const faces = document.createElement('style');
    faces.id = 'fontFaces';
    faces.textContent = window.MDV_FONT_CSS;
    document.head.append(faces);
  }
  // The two Hebrew fonts with serifs (vendor/hebrew-serif.pack.js: EPV_SERIF_FONTS) are loaded only when one is
  // chosen, or "מראה" opens - where their buttons are written in them. Loaded, the book's pages are styled again.
  let serifLoading = null;
  function loadSerifFonts() {
    if (window.EPV_SERIF_FONTS) return Promise.resolve();
    serifLoading ||= new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = 'vendor/hebrew-serif.pack.js';
      sc.onload = () => {
        const faces = document.createElement('style');
        faces.id = 'serifFaces';
        faces.textContent = Object.values(window.EPV_SERIF_FONTS || {}).map((f) => f.css).join('\n');
        document.head.append(faces);
        resolve();
        applyBookStyles();
      };
      sc.onerror = () => { serifLoading = null; resolve(); };
      document.head.append(sc);
    });
    return serifLoading;
  }

  // ---------- messages ----------
  let toastTimer = 0;
  function toast(text, kind = '') {
    const el = $('toast');
    el.textContent = text;
    el.className = kind;
    el.hidden = false;
    clearTimeout(toastTimer);
    if (kind === 'wait') return;   // until what it waits for is done: toastOff
    toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'error' ? 6000 : 3200);
  }
  function toastOff() {
    if ($('toast').className === 'wait') $('toast').hidden = true;
  }
  const reason = (e) => (e && e.message) || String(e);

  // ---------- the look ----------
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    return t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches);
  };

  // The styles foliate-js puts in every chapter: the page's colours (custom properties do not reach into the
  // frame, so their values are written out), the text size, the font, and how an edited paragraph looks.
  function bookCss() {
    const cs = getComputedStyle(document.documentElement);
    const selected = document.documentElement.dataset.paper;
    const dark = selected ? selected === 'night' : isDark();
    // When paper and interface differ, use selection, link and speech colours for the paper.
    const accents = dark === isDark() ? {} : dark
      ? { '--primary': '#9ee1cb', '--primary-soft': '#26463f', '--primary-light': '#386457' }
      : { '--primary': '#105c54', '--primary-soft': '#e4efe9', '--primary-light': '#badfd5' };
    const v = (n) => accents[n] || cs.getPropertyValue(n).trim();
    const out = [
      // footnotes open in a small window over the page (showNote), so the notes themselves are not shown in the text
      '@namespace epub "http://www.idpf.org/2007/ops";',
      'aside[epub|type~="footnote"], aside[epub|type~="endnote"], aside[epub|type~="rearnote"], aside[role~="doc-footnote"], aside[role~="doc-endnote"] { display: none !important; }',
      // the page and its text in the palette's colours (as Readest's themes): a colour the book gives its own
      // text stays in the light theme, a background it gives its body does not hide the page
      `html { background: ${v('--paper')} !important; color: ${v('--ink')}; color-scheme: ${dark ? 'dark' : 'light'}; font-size: ${state.size}% !important; }`,
      'body { background-color: transparent !important; }',
      `::selection { background: ${v('--primary-light')}; }`,
      // read aloud: the paragraph being read, and the word in it
      `[data-epv-speaking] { background-color: ${v('--primary-soft')} !important; border-radius: 3px; box-shadow: 0 0 0 4px ${v('--primary-soft')}; }`,
      `::highlight(epv-word) { background-color: ${v('--primary-light')}; }`,
      // reading side by side: the source of each paragraph under it (an attribute and its ::after - no new
      // element in the chapter, so its places, marks and fixes stay as they are)
      `[data-epv-src]::after { content: attr(data-epv-src); display: block; margin: .35em 0 .4em; padding-inline-start: .7em; border-inline-start: 2px solid ${v('--primary-light')}; direction: ltr; unicode-bidi: plaintext; text-align: left; font: italic .84em/1.5 Georgia, "Times New Roman", serif; color: ${v('--ink-muted')}; text-indent: 0; }`,
      // no chapter opens on a blank page (noBlankStart)
      '[data-epv-lead] { break-before: auto !important; page-break-before: auto !important; }',
      '[data-epv-lead="empty"] { break-after: auto !important; page-break-after: auto !important; }',
      `[contenteditable] { outline: 2px solid ${v('--primary')} !important; outline-offset: 4px; border-radius: 2px; background-color: ${v('--primary-soft')} !important; caret-color: ${v('--primary')}; }`,
      // editing the book: a paragraph changed and not saved yet (the attribute is on the page shown only)
      `[data-epv-fix]:not([contenteditable]) { background-color: color-mix(in oklch, ${v('--warning')} 16%, transparent) !important; box-shadow: 0 0 0 4px color-mix(in oklch, ${v('--warning')} 16%, transparent); border-radius: 2px; }`,
      // and a picture marked, to be deleted
      `[data-epv-picked] { outline: 3px solid ${v('--danger')} !important; outline-offset: 3px; border-radius: 2px; }`,
    ];
    // reading in private: the headings take no room and show nothing - but they keep a box where they stand, so a
    // jump to one (the contents, a link) still finds its place, and a chapter that starts a page still does
    if (state.discreet) out.push(`html body :is(${HEADS}) { visibility: hidden !important; height: 0 !important; min-height: 0 !important; margin-block: 0 !important; padding-block: 0 !important; border-block-width: 0 !important; overflow: hidden !important; }`);
    // and the pictures of a book of text are not there at all - no box in their place; a figure goes whole,
    // with its caption. Hidden from the first moment, so none shows for an instant; a small sign in a line
    // (an image smaller than 48 pixels each way, as a picture is told from a sign: picturesFromBook) comes back
    // once it has loaded (markSigns). Not in a book of fixed pages: its pages are pictures.
    if (state.discreet && !state.view?.isFixedLayout) {
      out.push('html body :is(img:not([data-epv-sign]), svg, video, picture, object, embed), html body figure:has(img:not([data-epv-sign]), svg, video) { display: none !important; }');
    }
    // Low-specificity defaults for unstyled prose. Explicit publisher styles and manual choices win.
    if (!state.view?.isFixedLayout) {
      out.push(':where(body) { line-height: 1.7; } :where(h1, h2) { line-height: 1.25; text-align: center; }');
      out.push(':where(body) { font-size: 1.2em; }');
      // Keep short EPUB sidebars in one column. For a box taller than the page,
      // repeat its border and padding on each fragment. countPages uses this CSS too.
      out.push(':where(.sidebar, [epub|type~="sidebar"], [role="doc-tip"], [role="doc-notice"]) { break-inside: avoid; -webkit-box-decoration-break: clone; box-decoration-break: clone; }',
        ':where(.boxhead) { break-after: avoid; }');
      if (state.font === 'book' && window.EPV_SERIF_FONTS) {
        out.push(window.EPV_SERIF_FONTS.frank.css, ":where(html) { font-family: 'Frank Ruhl Libre', serif; }");
      }
    }
    const text = 'p, li, blockquote, dd';
    if (state.lineHeight) out.push(`${text} { line-height: ${state.lineHeight} !important; }`);
    if (state.align) out.push(`${text} { text-align: ${state.align} !important; }`);
    if (state.hyphens) out.push('html { -webkit-hyphens: auto !important; hyphens: auto !important; }');
    if (dark) {
      out.push(`body, body *:not(svg):not(svg *) { color: ${v('--ink')} !important; background-color: transparent !important; border-color: ${v('--paper-line')} !important; }`,
        `a:any-link, a:any-link * { color: ${v('--primary')} !important; }`);
    }
    if (state.font === 'assistant' && window.MDV_FONT_CSS) {
      out.push(window.MDV_FONT_CSS,
        `html, body, body *:not(code):not(pre):not(pre *):not(kbd):not(samp):not(svg):not(svg *) { font-family: 'Assistant', sans-serif !important; }`);
    }
    const serif = window.EPV_SERIF_FONTS?.[state.font];
    if (serif) {
      out.push(serif.css,
        `html, body, body *:not(code):not(pre):not(pre *):not(kbd):not(samp):not(svg):not(svg *) { font-family: '${serif.family}', serif !important; }`);
    } else if (state.font === 'frank' || state.font === 'david') loadSerifFonts();   // styled again once loaded
    // a block of code (pre): a frame of its own, the dark theme's included (this rule comes after the dark one and
    // is as specific, so it wins; a paragraph read aloud or edited still shows as one), left to right in a Hebrew
    // book, its lines and indentation as they are, a long line wrapped inside the column, the frame drawn again on
    // every page it runs to. Its font, size and spacing are the book's when the book gives them (:where adds nothing).
    out.push(`html body pre { direction: ltr !important; unicode-bidi: isolate !important; text-align: left !important; text-indent: 0 !important; white-space: pre-wrap !important; overflow-wrap: anywhere; -webkit-hyphens: manual !important; hyphens: manual !important; background-color: color-mix(in oklch, ${v('--ink')} 6%, ${v('--paper')}) !important; border: 1px solid ${v('--paper-line')} !important; border-radius: 6px; padding: .6em .85em; -webkit-box-decoration-break: clone; box-decoration-break: clone; }`,
      `:where(pre) { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; font-size: .88em; line-height: 1.5; margin: .8em 0; tab-size: 4; }`);
    return out.join('\n');
  }
  // the pages of the whole book, counted in a paginator of their own (countPages)
  const COUNT_ATTRS = ['max-column-count', 'gap', 'max-inline-size'];
  const pageCount = { book: null, el: null, key: '', counts: null, run: 0, timer: 0, parallel: null };
  let stylesVersion = 0;   // applyBookStyles: the look changed
  function applyBookStyles() {
    state.view?.renderer?.setStyles?.(bookCss());
    stylesVersion++;   // the pages of the whole book counted again (countPages)
    if (state.book) pagesLater();
  }

  // the page's own colour on the root, or none: the page is the interface's
  function showPaper(chosen) {
    const root = document.documentElement;
    const override = ['day', 'sepia', 'night'].includes(chosen) ? chosen : '';
    if (override) root.dataset.paper = override;
    else delete root.dataset.paper;
    root.classList.toggle('system-night', isDark() && !root.dataset.theme);
    return override;
  }

  function renderLook() {
    $('resumeOption').checked = store.get('epv.resumeHidden') !== '1';
    $('toolsOption').checked = store.get('epv.expanded') === '1';
    $('night').setAttribute('aria-pressed', String(isDark()));
    $('night').title = $('night').ariaLabel = isDark() ? T('מצב יום') : T('מצב לילה');
    const paper = window.mdvLook.palette();
    const chosen = store.get('epv.paper');
    const override = showPaper(chosen);
    $('paperAuto').setAttribute('aria-pressed', String(!override));
    const preset = override || (paper === 'white' ? (isDark() ? 'night' : 'day') : !isDark() && paper === 'sepia' ? 'sepia' : '');
    for (const b of $('quickPaper').children) b.setAttribute('aria-pressed', String(b.dataset.paper === preset));
    const theme = store.get('mdv.theme', '');
    for (const b of $('themeChoice').children) b.setAttribute('aria-pressed', String(b.dataset.theme === theme));
    const palette = window.mdvLook.palette();
    for (const b of $('swatches').children) b.setAttribute('aria-pressed', String(b.dataset.paletteSwatch === palette));
    $('sizeOut').textContent = state.size + '%';
    $('sizeDown').disabled = state.size <= 70;
    $('sizeUp').disabled = state.size >= 200;
    for (const b of $('fontChoice').children) b.setAttribute('aria-pressed', String(b.dataset.font === state.font));
    for (const [box, key, value] of [['lhChoice', 'lh', state.lineHeight], ['alignChoice', 'align', state.align],
      ['marginChoice', 'margin', state.margin], ['widthChoice', 'width', state.width], ['hyphChoice', 'hyph', state.hyphens ? '1' : ''],
      ['discreetChoice', 'discreet', state.discreet ? '1' : '']]) {
      for (const b of $(box).children) b.setAttribute('aria-pressed', String(b.dataset[key] === value));
    }
    showPageSize();
    // in scrolling there are no pages, so no number of them is marked - and a choice of one turns the book
    // to pages (columnsChoice, below)
    const scrolled = state.flow === 'scrolled';
    for (const b of $('columnsChoice').children) {
      b.setAttribute('aria-pressed', String(!scrolled && Number(b.dataset.columns) === state.columns));
    }
    for (const b of $('flowSeg').children) b.setAttribute('aria-pressed', String(b.dataset.flow === state.flow));
    for (const b of $('languageChoice').children) b.setAttribute('aria-pressed', String(b.dataset.language === epvLang.id));
  }

  function showPageSize() {
    const zoom = state.view?.renderer?.getAttribute('zoom') || zoomOf(state.fit);
    for (const b of $('fitChoice').children) b.setAttribute('aria-pressed', String(zoomOf(b.dataset.fit) === zoom));
    $('pageScale').textContent = Number(zoom) > 0 ? Math.round(Number(zoom) * 100) + '%' : '';
  }

  for (const p of window.mdvLook.PALETTES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.paletteSwatch = p.id;
    b.innerHTML = '<i></i>';
    b.append(T(p.name));
    b.addEventListener('click', () => {
      store.set('epv.paper', null);
      store.set('mdv.palette', p.id);
      lookChosen();
    });
    $('swatches').append(b);
  }
  function lookChanged() {
    clearTimeout(lookTimer);
    if (looking) { looking = ''; toShell('look'); }   // what was looked at is chosen, or over
    window.mdvLook.apply();
    renderLook();
    applyBookStyles();
  }

  // A colour that was pressed is kept, and the panel closes: it was already seen before the press. Only a finger has
  // nothing to see before it, so for a finger the panel stays, to try one colour after another.
  let byTouch = false;
  $('lookPanel').addEventListener('pointerdown', (e) => { byTouch = e.pointerType === 'touch'; });
  $('lookPanel').addEventListener('keydown', () => { byTouch = false; });
  function lookChosen() {
    lookChanged();
    if (!byTouch && $('lookPanel').matches(':popover-open')) $('lookPanel').hidePopover();
  }

  // A colour looked at before it is chosen: a mouse resting on it, or the keyboard's focus, shows it on the screen,
  // in the open book and on the tab strip. Nothing is kept and no mark moves; off it, or with the panel closed, the
  // kept look is back. The short wait is for a mouse only passing by, and for the gap between two of them. A finger
  // has no such moment: its touch chooses.
  let looking = '';    // what is looked at now
  let lookTimer = 0;
  function preview(look) {
    clearTimeout(lookTimer);
    const key = look ? JSON.stringify(look) : '';
    if (key === looking) return;
    looking = key;
    window.mdvLook.apply(undefined, look || {});
    showPaper(look && 'paper' in look ? look.paper : store.get('epv.paper'));
    state.view?.renderer?.setStyles?.(bookCss());   // colours alone: the pages are not counted again
    toShell('look', look || {});
  }
  function previewSoon(target) {
    const b = target?.closest('#swatches button, #themeChoice button, #quickPaper button, #paperAuto');
    const look = !b || b.getAttribute('aria-pressed') === 'true' ? null
      : b.dataset.paletteSwatch ? { palette: b.dataset.paletteSwatch, paper: '' }   // as a press on each would do
        : b.parentElement.id === 'themeChoice' ? { theme: b.dataset.theme } : { paper: b.dataset.paper || '' };
    clearTimeout(lookTimer);
    lookTimer = setTimeout(() => preview(look), 150);
  }
  let byKeys = false;
  $('lookPanel').addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch') previewSoon(e.target); });
  $('lookPanel').addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') previewSoon(null); });
  $('lookPanel').addEventListener('focusin', (e) => {
    byKeys = e.target.matches(':focus-visible');
    if (byKeys) previewSoon(e.target);
  });
  $('lookPanel').addEventListener('focusout', () => { if (byKeys) previewSoon(null); });
  $('themeChoice').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    store.set('mdv.theme', b.dataset.theme);
    lookChosen();
  });
  // Another language is another page: it is loaded again, with the strip and all its tabs - each comes back at its place.
  $('languageChoice').addEventListener('click', (e) => {
    const next = e.target.closest('button')?.dataset.language;
    if (!next || next === epvLang.id || busy()) return;
    epvLang.choose(next);
    if (inShell) toShell('reload'); else location.reload();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', lookChanged);
  // chosen in another tab: the interface's colours, and the page's own
  addEventListener('storage', (e) => { if (e.key?.startsWith('mdv.') || e.key === 'epv.paper') lookChanged(); });
  function setSize(size, remember = true) {
    state.size = Math.min(200, Math.max(70, size));
    if (remember) store.set('epv.size', state.size === 100 ? null : String(state.size));
    renderLook();
    applyBookStyles();
  }
  if (LTR) { $('sizeOut').before($('sizeDown')); $('sizeOut').after($('sizeUp')); }   // the smaller is on the left in both
  $('sizeDown').addEventListener('click', () => setSize(state.size - 10));
  $('sizeUp').addEventListener('click', () => setSize(state.size + 10));
  $('fontChoice').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.font = b.dataset.font;
    store.set('epv.font', state.font === 'book' ? null : state.font);
    renderLook();
    applyBookStyles();
  });
  // typography: line height, alignment and hyphens are styles of the chapters; margins and the width of a
  // column are the paginator's
  const typo = (box, key, apply) => $(box).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const value = b.dataset[key];
    apply(value);
    renderLook();
    pagesLater();   // the margins, the width of a column: the pages of the book counted again
  });
  typo('lhChoice', 'lh', (v) => { state.lineHeight = v; store.set('epv.lh', v || null); applyBookStyles(); });
  typo('alignChoice', 'align', (v) => { state.align = v; store.set('epv.align', v || null); applyBookStyles(); });
  typo('hyphChoice', 'hyph', (v) => { state.hyphens = v === '1'; store.set('epv.hyph', v || null); applyBookStyles(); });
  typo('marginChoice', 'margin', (v) => { state.margin = v; store.set('epv.margin', v === '6%' ? null : v); state.view?.renderer?.setAttribute('gap', v); });
  typo('widthChoice', 'width', (v) => { state.width = v; store.set('epv.width', v === '720px' ? null : v); state.view?.renderer?.setAttribute('max-inline-size', v); });
  typo('fitChoice', 'fit', (v) => { state.fit = v; store.set('epv.fit', v || null); state.view?.renderer?.setAttribute('zoom', zoomOf(v)); });
  typo('discreetChoice', 'discreet', (v) => setDiscreet(v === '1'));
  // from "מראה" and from the key P (onKey) - the key by its place, so the Hebrew keyboard's פ is the same key
  function setDiscreet(on) {
    state.discreet = on;
    store.set('epv.discreet', on ? '1' : null);
    discreetChanged();
  }
  $('btnDiscreet').addEventListener('click', () => { setDiscreet(!state.discreet); renderLook(); pagesLater(); });

  // ---------- reading in private ----------
  // So that the people around do not see what is read: the headings of the text and its pictures are hidden
  // (bookCss), and the screen names no book - "Book Reader" in the bar, the window's name and the tab's, no
  // author, no library and folders, no chapter at the foot, no cover beside the contents. The contents, with
  // the chapters' names, do not open by themselves (they open on a click, as always). Every tab of the strip follows at once (the storage event).
  // The headings: h1-h6, and those a book does not mark as headings (markHeads).
  const HEADS = 'h1, h2, h3, h4, h5, h6, [role~="heading"], [role~="doc-subtitle"], [data-epv-head]';
  const NEUTRAL_TITLE = 'Book Reader';
  const shownTitle = () => (state.discreet ? NEUTRAL_TITLE : state.title);
  function discreetChanged() {
    if (state.discreet && (tts.track || tts.pending)) ttsStop();
    else if (tts.on) tellMedia();   // the lock screen names no book either
    document.body.classList.toggle('discreet', state.discreet);
    $('btnDiscreet').setAttribute('aria-pressed', String(state.discreet));
    if (!state.book) { homeResume(); epvLibrary.render(); }
    if (state.discreet) for (const c of state.view?.renderer?.getContents?.() || []) markHeads(c.doc);
    applyBookStyles();
    if (!state.book) return;
    document.title = $('bookTitle').textContent = shownTitle();
    if (state.discreet) setSide(false);
    tellShell();
  }
  document.body.classList.toggle('discreet', state.discreet);
  $('btnDiscreet').setAttribute('aria-pressed', String(state.discreet));
  addEventListener('storage', (e) => {
    if (e.key !== 'epv.discreet') return;
    state.discreet = e.newValue === '1';
    renderLook();
    discreetChanged();
  });
  // A chapter's name that the book does not mark as a heading - a paragraph in letters much bigger than the
  // text's, as the chapters' names of a book made in InDesign ("p.kot-perek") - is marked as one (data-epv-head),
  // on the page shown only: an edit is saved from the source. A short block (150 letters at most) with no block
  // inside, whose letters - or the letters of all its text, in an element inside it - are a quarter bigger or
  // more than the size most of the chapter's letters are in.
  const BLOCKS = 'p, div, li, ul, ol, table, blockquote, pre, h1, h2, h3, h4, h5, h6, img, svg, figure';
  function markHeads(doc) {
    const body = doc?.body;
    if (!body || state.view?.isFixedLayout) return;
    const win = doc.defaultView;
    const sizeOf = (el) => parseFloat(win.getComputedStyle(el).fontSize) || 0;
    const leaves = [...body.querySelectorAll('p, div')].filter((el) => !el.closest(HEADS) && !el.querySelector(BLOCKS));
    const weight = new Map();
    for (const el of leaves) {
      const n = el.textContent.trim().length;
      if (n) weight.set(sizeOf(el), (weight.get(sizeOf(el)) || 0) + n);
    }
    let base = 0;
    let most = 0;
    for (const [size, n] of weight) if (n > most) { most = n; base = size; }
    if (!base) return;
    for (const el of leaves) {
      const text = el.textContent.trim();
      if (!text || text.length > 150) continue;
      let size = sizeOf(el);
      for (const inner of el.querySelectorAll('*')) if (inner.textContent.trim() === text) size = Math.max(size, sizeOf(inner));
      if (size >= base * 1.25) el.setAttribute('data-epv-head', '');
    }
  }

  // The small signs in a line among a chapter's images - smaller than 48 pixels each way on the page, as a
  // picture is told from a sign (picturesFromBook) - marked (data-epv-sign, on the page shown only: an edit is
  // saved from the source), so that reading in private keeps them. Measured as they stand on the page, also
  // where reading in private hides them: shown for the measure and hidden again at once, never painted. An
  // image not loaded yet is measured once it is.
  function markSigns(doc) {
    for (const img of doc?.body?.querySelectorAll('img') || []) {
      const mark = () => {
        if (!img.isConnected) return;
        const had = img.getAttribute('style');
        img.style.setProperty('display', 'inline', 'important');
        img.style.setProperty('visibility', 'hidden', 'important');
        const r = img.getBoundingClientRect();
        if (had === null) img.removeAttribute('style');
        else img.setAttribute('style', had);
        if (r.width && r.height && r.width < 48 && r.height < 48) img.setAttribute('data-epv-sign', '');
      };
      if (img.complete) mark();
      else img.addEventListener('load', mark, { once: true });
    }
  }

  // pages or scrolling - a book of fixed pages too (foliate_fixed_layout.js: its pages one under the other)
  function setFlow(flow) {
    state.flow = flow;
    store.set('epv.flow', flow === 'paginated' ? null : flow);
    state.view?.renderer?.setAttribute('flow', flow);
    pagesLater();
  }
  // one page or two - also from scrolling, in the same click: to pages, with that many
  $('columnsChoice').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const toPages = state.flow === 'scrolled';
    if (toPages) editPause();
    state.columns = Number(b.dataset.columns);
    store.set('epv.columns', String(state.columns));
    state.view?.renderer?.setAttribute('max-column-count', String(state.columns));
    renderPageSource();
    pagesLater();
    if (toPages) setFlow('paginated');
    renderLook();
  });
  $('flowSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || editPause()) return;
    setFlow(b.dataset.flow);
    renderLook();
  });

  // Same settings and pagination paths as the individual controls. Never reset an existing library on load.
  $('quickPaper').addEventListener('click', e => {
    const choice = e.target.closest('[data-paper]')?.dataset.paper;
    if (!choice) return;
    store.set('epv.paper', choice);
    lookChosen();
  });
  $('paperAuto').addEventListener('click', () => { store.set('epv.paper', null); lookChosen(); });
  $('night').addEventListener('click', () => {
    store.set('mdv.theme', isDark() ? 'light' : 'dark');
    lookChanged();
  });
  $('comfort').addEventListener('click', () => {
    $('fontChoice').querySelector('[data-font="frank"]').click();
    $('lhChoice').querySelector('[data-lh="1.85"]').click();
    $('widthChoice').querySelector('[data-width="720px"]').click();
    $('columnsChoice').querySelector('[data-columns="1"]').click();
    setSize(110);
  });
  $('railOpen').addEventListener('click', () => $('btnOpen').click());
  $('railLook').addEventListener('click', () => $('btnLook').click());
  $('sideClose').addEventListener('click', () => $('btnSide').click());
  $('footContents').addEventListener('click', () => $('btnSide').click());
  $('footSearch').addEventListener('click', () => $('btnSearch').click());
  for (const side of ['Left', 'Right']) {
    $('foot' + side).addEventListener('click', () => $('nav' + side).click());
  }
  for (const [item, target] of [['menuBookInfo', 'bookInfo'], ['menuContents', 'btnSide'], ['menuLook', 'btnLook']]) {
    $(item).addEventListener('click', () => {
      closeMenus();
      $(target).click();
    });
  }
  for (const item of document.querySelectorAll('#fileMenu [data-action]')) {
    item.addEventListener('click', () => {
      closeMenus();
      $(item.dataset.action).click();
    });
  }
  function resume(box, book) {
    box.hidden = !book || state.discreet || store.get('epv.resumeHidden') === '1';
    if (box.hidden) return;
    epvWorld.bind(box, book);
    box.dataset.key = book.key || book.id;
    box.querySelector('h2').textContent = book.title;
    box.querySelector('.resume-author').textContent = book.author || '';
    const fraction = readFraction(book.bookId);
    box.querySelector('progress').value = fraction;
    box.querySelector('bdi').textContent = Math.round(fraction * 100) + '%';
  }
  let resumeRequest = 0;
  async function homeResume() {
    const request = ++resumeRequest;
    if (SHELF_HOME || state.book || epvLibrary.current || epvLibrary.allShown) return;
    const list = await onLists();
    const recent = list.find(e => {
      const status = store.get('epv.status:' + e.bookId);
      return e.bookId && (status ? status === 'reading' : readFraction(e.bookId) < .99);
    });
    // Older recent entries lack subjects. Use the matching shelf record without
    // opening the book or asking for access to a folder on the start screen.
    let book = recent;
    if (recent && !recent.subjects) {
      for (const lib of await epvLibrary.list()) {
        const cache = await epvLibrary.cacheOf(lib.id);
        const match = cache?.books?.find(b => b.bookId === recent.bookId && !b.error);
        if (match) { book = { ...match, ...recent }; break; }
      }
    }
    if (request === resumeRequest && !state.book && !epvLibrary.current && !epvLibrary.allShown)
      resume($('homeResume'), book);
  }
  $('homeResume').querySelector('button').addEventListener('click', () => chooseRecent($('homeResume').dataset.key));
  // Hide only the labels. The slider, reading pace and chapter data still update on every turn.
  const narrowFoot = matchMedia('(max-width: 700px)');
  const footOptions = $('footOptions').querySelectorAll('input[aria-controls]');
  for (const option of footOptions) {
    const id = option.getAttribute('aria-controls');
    const key = 'epv.' + id + 'Hidden';
    const render = () => {
      // On a phone the chapter starts off. An explicit choice survives rotation.
      const compact = id === 'chapter' && window.epvInApp && narrowFoot.matches;
      $(id).hidden = store.get(key, compact ? '1' : '0') === '1';
      option.checked = !$(id).hidden;
    };
    render();
    option.addEventListener('change', () => {
      $(id).hidden = !option.checked;
      store.set(key, option.checked ? (id === 'chapter' ? '0' : null) : '1');
    });
    if (id === 'chapter') narrowFoot.addEventListener('change', render);
    addEventListener('storage', e => { if (e.key === key || e.key === null) render(); });
  }
  $('resumeOption').addEventListener('change', () => {
    store.set('epv.resumeHidden', $('resumeOption').checked ? null : '1');
    homeResume();
    epvLibrary.render();
  });
  $('toolsOption').addEventListener('change', () => {
    store.set('epv.expanded', $('toolsOption').checked ? '1' : null);
    fitBar();
  });
  addEventListener('focus', homeResume);
  addEventListener('storage', e => {
    if (/^epv\.(read|frac|status|discreet|contOff|resumeHidden)\b/.test(e.key || '')) homeResume();
    if (e.key === 'epv.expanded') fitBar();
  });

  // Keep the expanded controls in view below the sticky heading, including in the phone sheet.
  const lookPanel = $('lookPanel');
  for (const group of lookPanel.querySelectorAll('details')) {
    group.addEventListener('toggle', () => {
      if (!group.open) return;
      const headerBottom = lookPanel.querySelector('header').getBoundingClientRect().bottom;
      const box = group.getBoundingClientRect();
      if (box.top < headerBottom || box.bottom > lookPanel.getBoundingClientRect().bottom) {
        lookPanel.scrollTop += box.top - headerBottom;
      }
    });
  }

  // Popovers open under the button that opened them, on its end side - and inside the window: a button in
  // the middle of a phone's toolbar would have its menu cut by the screen's edge. (Not open yet, the popover
  // has no box: its width is the one its style gives.)
  for (const [btn, pop] of [['btnFile', 'fileMenu'], ['btnLook', 'lookPanel'], ['btnLibs', 'libsPop'], ['btnHistory', 'historyMenu']]) {
    function position() {
      const r = $(btn).getBoundingClientRect();
      const w = Math.min(parseFloat(getComputedStyle($(pop)).width) || 0, innerWidth - 16);
      $(pop).style.top = r.bottom + 6 + 'px';
      if (pop === 'fileMenu' || pop === 'historyMenu') {
        $(pop).style.maxHeight = 'calc(100dvh - ' + (r.bottom + 14) + 'px)';
      }
      $(pop).style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    }
    addEventListener('resize', () => {
      if ($(pop).matches(':popover-open')) position();
    });
    $(pop).addEventListener('beforetoggle', (e) => {
      const open = e.newState === 'open';
      $(btn).setAttribute('aria-expanded', String(open));
      // without a book the colours are what the panel is for (index.html: book-only), so they are open at once
      if (pop === 'lookPanel' && !document.body.classList.contains('has-book')) $('lookColors').open = open;
      if (pop === 'lookPanel' && !open) preview(null);
      if (!open) return;
      if (pop === 'lookPanel') { renderLook(); loadSerifFonts(); }
      if (pop === 'historyMenu') renderMenuRecent();
      if (pop === 'libsPop') renderLibs();
      position();
    });
  }
  // what an item of these menus does closes them first
  function closeMenus() {
    for (const id of ['fileMenu', 'historyMenu', 'libsPop']) $(id).hidePopover?.();
  }

  // The reader's own actions are buttons where the file menu stood - and in a bar with no room for them, "⋯" in
  // their place: the file menu, with the same items. A book open (or the start screen): they would run over
  // "עמודים / גלילה" - measured with every button at its own width, as squeezed they would seem to fit. A library
  // (or "כל הספריות"): they would push its tools into a second row - folded, when that keeps them in one; when
  // even that does not, two rows with all the buttons, as its bar always did on a narrow window. A phone has a
  // bar of its own (inapp.css).
  const toolbar = document.querySelector('.toolbar');
  const barEnd = toolbar.querySelector('.bar-end');
  const shownIn = (box) => [...box.children].filter((k) => k.getClientRects().length).map((k) => k.getBoundingClientRect());
  function oneRow() {
    const mids = [toolbar.querySelector('.bar-start').getBoundingClientRect(), ...shownIn(barEnd)].map((b) => b.top + b.height / 2);
    return Math.max(...mids) - Math.min(...mids) <= 6;
  }
  function fitBar() {
    const html = document.documentElement.classList;
    if (html.contains('inapp') && !html.contains('folders')) return;   // a phone's bar is its own (the site on a computer - as a computer)
    const was = toolbar.classList.contains('fold');
    toolbar.classList.remove('fold');
    let fold = false;
    const simple = store.get('epv.expanded') !== '1' && document.body.matches('.on-shelf, .on-all, .has-book');
    toolbar.classList.toggle('simple', simple);
    if (simple || (document.body.classList.contains('has-book') && matchMedia('(max-width: 700px)').matches)) {
      fold = true;
    } else if (document.body.matches('.on-shelf, .on-all')) {
      if (!oneRow()) {
        toolbar.classList.add('fold');
        fold = oneRow();
      }
    } else {
      toolbar.classList.add('measure');
      const boxes = shownIn(barEnd);
      if (boxes.length) fold = Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left)) > barEnd.clientWidth + 1;
      toolbar.classList.remove('measure');
    }
    toolbar.classList.toggle('fold', fold);
    if (was && !fold) $('fileMenu').hidePopover?.();   // its button is gone
  }
  // a button that comes or goes (a book, a library, the source of a translated book) changes a size it watches
  const barWatch = new ResizeObserver(fitBar);
  // Changing between a book, home and a shelf can leave the bar at the same size.
  new MutationObserver(fitBar).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  barWatch.observe(toolbar);
  for (const k of barEnd.children) barWatch.observe(k);

  // ---------- the tab strip (app.html) ----------
  // The strip's keys (app.js: stripKeyOf, the same list): ⌃Tab, ⌃⇧Tab, ⌘⌥←/→, ⌘1-9, ⌘T, ⌘⇧T, ⌘W.
  function keyOfStrip(e) {
    const mod = e.metaKey || e.ctrlKey;
    if (e.ctrlKey && e.code === 'Tab') return e.shiftKey ? 'prev' : 'next';
    if (mod && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return e.key === 'ArrowLeft' ? 'left' : 'right';
    if (e.altKey) return null;
    if (mod && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) return 'tab' + e.code.slice(5);
    if (mod && e.code === 'KeyT') return e.shiftKey ? 'reopen' : 'new';
    if (mod && !e.shiftKey && e.code === 'KeyW') return 'close';
    return null;
  }
  // In the tab strip - the installed app's window, or app.html opened from disk - each tab is this page in a
  // frame, and they talk in messages (as md_viewer's tabs do).
  const FRAMED = window.parent !== window;
  // On a phone or a tablet (inapp.js) the page is one window with no tabs: what opens a tab here goes there
  // in this very page.
  const ONE_WINDOW = !!window.epvInApp;
  // ...and its shelf is the start screen: it has no other library - but on a computer whose browser opens folders,
  // where the libraries are folders too (inapp.js: folders), and the start screen is theirs
  const SHELF_HOME = ONE_WINDOW && !epvInApp.folders;
  function openTab(query) {
    if (ONE_WINDOW) location.assign(location.pathname + query);
    else window.open(location.pathname + query, '_blank');
  }
  const SHELL_TARGET = location.protocol === 'file:' ? '*' : location.origin;   // a page from disk has no address to name
  let inShell = false;   // the strip has answered this page
  function toShell(what, data) {
    if (!FRAMED) return;
    try { window.parent.postMessage(Object.assign({ epvTabs: what }, data), SHELL_TARGET); } catch (e) { /* closing */ }
  }
  // The strip labels the tab with the book's title (or the library's name), marks a paragraph being edited,
  // and keeps the tab's address - ?recent=<the book's id in the list of recent books> or ?library=<id> - for
  // the next start.
  // a library's name on its tab: "ספרייה · <name>" - and "כל הספרים" as it is
  function libTitle(lib) {
    return lib.virtual ? lib.name : T('ספרייה · {name}', { name: lib.name });
  }
  function tellShell() {
    renderSearchBtn();   // what it searches follows the place shown
    const lib = epvLibrary.current;
    toShell('update', {
      name: state.book ? shownTitle() : lib ? libTitle(lib) : epvLibrary.allShown ? T('כל הספריות') : state.pending?.title || '',
      dirty: editDirty(),
      book: !!state.book,   // the strip takes the colours of the book's page
      address: /^\?(recent|library|libraries)=[^&#]+$/.test(location.search) ? location.search : '',
    });
  }

  // Opened from disk, the strip and each of its tabs are, to Chrome, places of their own, and a tab may not
  // show a file picker. The strip shows it then - the click in the tab counts for the strip too - and the
  // chosen file or folder comes through IndexedDB, which pages opened from disk share; a handle in a
  // message arrives as nothing. In the installed app the tab is the strip's own and shows it itself.
  const STRIP_PICKS = FRAMED && (() => { try { return !window.parent.document; } catch (e) { return true; } })();
  const picking = new Map();   // key in IndexedDB -> resolve, until the strip says it is done
  async function pick(kind, options) {
    if (!inShell || !STRIP_PICKS) return window[kind](options);
    const key = 'pick.' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    if (!(await idbPut(key, { options }))) throw new DOMException(T('לא ניתן להעביר את הבקשה לפס הלשוניות'), 'UnknownError');
    try {
      const answer = await new Promise((resolve) => {
        picking.set(key, resolve);
        toShell('pick', { kind, key });
      });
      if (answer.error) throw new DOMException(answer.error.message, answer.error.name);
      const kept = await idbGet(key);
      if (!kept || !kept.result) throw new DOMException(T('הבחירה לא הגיעה מפס הלשוניות'), 'UnknownError');
      return kept.result;
    } finally {
      picking.delete(key);
      idbPut(key, null);
    }
  }

  // ---------- IndexedDB: the handles of recent books ----------
  function idb() {
    return new Promise((resolve) => {
      if (!window.indexedDB) { resolve(null); return; }
      let req;
      try { req = indexedDB.open('epub_viewer', 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = () => req.result.createObjectStore('handles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }
  async function idbPut(key, value) {
    const db = await idb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('handles', 'readwrite');
        const os = tx.objectStore('handles');
        if (value) os.put(value, key); else os.delete(key);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = tx.onabort = () => { db.close(); resolve(false); };
      } catch (e) {
        db.close();
        resolve(false);
      }
    });
  }
  async function idbGet(key) {
    const db = await idb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const req = db.transaction('handles', 'readonly').objectStore('handles').get(key);
        // a handle of the books kept in the browser comes back as its fields: the handle again (inapp.js)
        req.onsuccess = () => { db.close(); resolve((ONE_WINDOW ? epvInApp.revive(req.result) : req.result) || null); };
        req.onerror = () => { db.close(); resolve(null); };
      } catch (e) {
        db.close();
        resolve(null);
      }
    });
  }

  // ---------- recent books ----------
  // The last RECENT_MAX books opened in any tab, newest first: { id, name, title, author, kind, handle,
  // bookId, subjects, cover, time }. Only a book that came with a handle (a picker, a drop in Chrome, Finder) can be
  // opened again, so only such a book is listed. How far into it the reader got is kept by bookId.
  const RECENT_MAX = 30;
  async function recentList() {
    const list = await idbGet('recent');
    return Array.isArray(list) ? list : [];
  }
  // Reading the list and writing it back is one step, under a lock every tab shares: two books opened
  // together in two tabs would otherwise each write a list without the other.
  function underRecentLock(fn) {
    if (!navigator.locks) return fn();
    let started = false;
    return navigator.locks.request('epv.recent', () => { started = true; return fn(); })
      .catch((e) => { if (started) throw e; return fn(); });
  }
  async function sameEntry(a, b) {
    try { return !!a && !!b && (await a.isSameEntry(b)); } catch (e) { return false; }
  }
  let recentQueue = Promise.resolve(null);
  function rememberRecent(info) {
    recentQueue = recentQueue.then(() => underRecentLock(async () => {
      const list = await recentList();
      let same = null;
      for (const e of list) {
        if (await sameEntry(info.handle, e.handle)) { same = e; break; }
      }
      // An entry keeps its id, so a tab whose address names it still finds it.
      const id = same ? same.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const entry = Object.assign({}, info, { id, time: Date.now(), cover: info.cover || same?.cover || null });
      const kept = list.filter((e) => e !== same).slice(0, RECENT_MAX - 1);
      return (await idbPut('recent', [entry].concat(kept))) ? id : null;
    })).catch(() => null);
    return recentQueue;
  }
  // A book taken off the list of the books read last - "ספרים אחרונים" in the file menu - by the × beside it,
  // or from its library (a right click). Where it is, how far and its status stay, and
  // so does its entry: a tab whose address names it still opens it. Opened again (read after the mark), it is
  // back on all of them. The mark (epv.contOff) goes with the book to the other computer (sync.js), where it
  // takes it off the lists too. lib: its library, when known (from a library's shelf).
  async function takeOffLists(bookId, lib) {
    if (!bookId) return;
    store.set('epv.contOff:' + bookId, String(Date.now()));
    const entry = (await recentList()).find((e) => e.bookId === bookId);
    lib = lib || await epvSync.libraryOf(entry?.handle).catch(() => null);
    epvSync.push(lib, bookId);
  }
  // a small picture of the cover, kept in the list
  async function thumbnail(blob, w = 120) {
    try {
      const bmp = await createImageBitmap(blob);
      const h = Math.round((bmp.height * w) / bmp.width);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = Math.min(h, Math.round(w * 1.7));
      c.getContext('2d').drawImage(bmp, 0, 0, w, h);
      return c.toDataURL('image/jpeg', 0.82);
    } catch (e) {
      return null;
    }
  }
  const readFraction = (bookId) => Number(store.get('epv.frac:' + bookId)) || 0;

  // The books read last are in the file menu alone (renderMenuRecent), not on the start screen: the start screen
  // is for the libraries, and a library sorts by the date of reading.
  // A book's cover changed in its file: the list keeps the new one (the book waiting for a click shows it), not
  // the one kept when it was last opened. covers: bookId -> the cover its library has now. Told by a library that reads a changed book again
  // (coverChanged), and checked whenever the libraries are drawn (freshCovers) - for a book its library had
  // read again before this page knew to tell.
  async function newCovers(covers) {
    const changed = await underRecentLock(async () => {
      const list = await recentList();
      const mine = list.filter((e) => covers.has(e.bookId) && e.cover !== covers.get(e.bookId));
      for (const e of mine) e.cover = covers.get(e.bookId);
      return mine.length ? idbPut('recent', list) : false;
    }).catch(() => false);
    return changed;
  }
  const coverChanged = (bookId, cover) => (bookId ? newCovers(new Map([[bookId, cover]])) : undefined);
  // The cover of a book just put on the list (open), drawn after it: into its entry as the list is now, the
  // entry left in its place.
  function recentCover(id, cover) {
    return underRecentLock(async () => {
      const list = await recentList();
      const e = list.find((x) => x.id === id);
      if (!e || e.cover === cover) return false;
      e.cover = cover;
      return idbPut('recent', list);
    }).catch(() => false);
  }
  async function freshCovers(libs) {
    const wanted = new Set((await recentList()).map((e) => e.bookId).filter(Boolean));
    if (!wanted.size) return;
    const covers = new Map();
    for (const lib of libs) {
      for (const b of (await epvLibrary.cacheOf(lib.id))?.books || []) {
        if (wanted.has(b.bookId) && b.cover && !b.error) covers.set(b.bookId, b.cover);
      }
    }
    if (covers.size) await newCovers(covers);
  }
  // Taken off the lists of the books read last - until the book is read again (library.js keeps the same mark,
  // and sync.js carries it).
  const offContinue = (bookId) => Number(store.get('epv.contOff:' + bookId)) > (Number(store.get('epv.read:' + bookId)) || 0);
  const OFF_LISTS = T('הסר מ„ספרים אחרונים” — המקום בספר נשמר, והספר יחזור כשתפתח אותו');
  // "היסטוריה" - and the file menu, which a phone has (and a narrow window, as "⋯"): the books opened last, other
  // than this one - and other than those taken off the lists. Each with a × that takes it off the lists (beside
  // the link, not in it).
  async function renderMenuRecent() {
    const list = (await recentList()).filter((e) => e.id !== state.recentId && !offContinue(e.bookId)).slice(0, 8);
    $('menuRecentLabel').hidden = !list.length;
    $('historyEmpty').hidden = !!list.length;
    $('menuRecent').replaceChildren(...recentRows(list));
    $('historyRecent').replaceChildren(...recentRows(list));
  }
  function recentRows(list) {
    return list.map((e) => {
      const row = document.createElement('div');
      row.className = 'recent-row';
      const a = document.createElement('a');
      a.className = 'menu-item recent-link';
      a.href = '?recent=' + encodeURIComponent(e.id);
      if (!ONE_WINDOW) a.target = '_blank';
      a.rel = 'noopener';
      a.dataset.id = e.id;
      a.title = e.title + (e.author ? ' — ' + e.author : '');
      const cover = document.createElement('div');
      cover.className = 'recent-cover';
      cover.setAttribute('aria-hidden', 'true');
      if (e.cover && !state.discreet) {
        const img = new Image();
        img.alt = '';
        img.onerror = () => img.remove();
        img.src = e.cover;
        cover.append(img);
      }
      const name = document.createElement('span');
      name.dir = 'auto';
      name.textContent = e.title;
      const progress = document.createElement('progress');
      progress.value = readFraction(e.bookId);
      progress.setAttribute('aria-hidden', 'true');
      const pct = document.createElement('bdi');
      pct.dir = 'ltr';
      pct.textContent = Math.round(progress.value * 100) + '%';
      a.append(cover, name, progress, pct);
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'menu-x';
      x.dataset.id = e.id;
      x.title = OFF_LISTS;
      x.setAttribute('aria-label', T('הסר מהרשימות: {title}', { title: e.title }));
      x.textContent = '×';
      row.append(a, x);
      return row;
    });
  }
  // An entry of the list taken off it - by its × in "היסטוריה" or the file menu: by its book's mark, which
  // other tabs and the other computer follow; an entry with no identifier, off the list itself.
  async function takeOffEntry(id) {
    const entry = (await recentList()).find((x) => x.id === id);
    if (entry?.bookId) await takeOffLists(entry.bookId);
    else {
      await underRecentLock(async () => idbPut('recent', (await recentList()).filter((x) => x.id !== id)));
    }
  }

  // A recent book chosen: in this tab when it has no book - in the strip, the strip decides, and switches to
  // the tab that has it already; with a book here, in a tab of its own (a browser tab, outside the strip).
  function chooseRecent(id, e) {
    const query = '?recent=' + encodeURIComponent(id);
    if (state.book) {
      if (inShell) {
        e?.preventDefault();
        toShell('open', { query });
      }
      return; // the link opens a browser tab by itself
    }
    e?.preventDefault();
    if (inShell) toShell('open', { query, here: true });
    else openRecentHere(id);
  }
  for (const [list, after] of [['menuRecent', 'menuOpen'], ['historyRecent', 'historyClear']]) {
    $(list).addEventListener('click', async (e) => {
      const x = e.target.closest('.menu-x');
      if (x) {   // the menu stays open, and the keyboard goes on to the row that comes up in its place
        const at = [...$(list).children].indexOf(x.parentElement);
        await takeOffEntry(x.dataset.id);
        homeResume();
        epvLibrary.render();
        await renderMenuRecent();
        const rows = $(list).children;
        (rows[Math.min(at, rows.length - 1)]?.querySelector('.menu-x') || $(after)).focus();
        return;
      }
      const a = e.target.closest('.recent-link');
      if (!a) return;
      closeMenus();
      chooseRecent(a.dataset.id, e);
    });
  }

  async function granted(handle) {
    try { return (await handle.queryPermission({ mode: 'read' })) === 'granted'; } catch (e) { return false; }
  }
  async function allowRead(handle, mode = 'read') {
    try {
      if ((await handle.queryPermission({ mode })) === 'granted') return true;
      return (await handle.requestPermission({ mode })) === 'granted';
    } catch (e) {
      return false;
    }
  }
  const sourceOf = async (handle) => (handle.kind === 'directory'
    ? epvBook.fromFolder(handle) : epvBook.fromFile(await handle.getFile(), handle));

  // Leaving the page - on the phone the shelf is a page of its own, and back from a book loads it. Safari stops
  // every read still on its way as soon as the page starts to go (NotReadableError): not a changed file to
  // open again, and not an error to show. The page is leaving from the moment it is asked to go and nothing
  // holds it (no edit unsaved); one that stays after all - a link that only downloads - is not, a moment later.
  let leaving = false;
  addEventListener('beforeunload', () => {
    if (editDirty()) return;
    leaving = true;
    setTimeout(() => { leaving = false; }, 3000);
  });
  addEventListener('pagehide', () => {
    leaving = true;
    if (tts.track || tts.pending) ttsStop();
    forgetPageCount();
  });
  addEventListener('pageshow', (e) => {
    leaving = false;
    if (e.persisted && state.book) pagesLater();
  });

  // The book's file changed on the disk while it is open (book.js: onChanged) - built again, or its pages
  // edited in another tab: what is not read yet cannot be read from it any more, and the pages to come would
  // be blank. It opens again from the file, at the same place - without the permission to read it now, at the
  // next click on the page.
  let reopening = false;
  async function fileChanged(source) {
    if (leaving || reopening || state.source !== source || !source.handle || state.editing) return;
    reopening = true;
    try {
      if (await granted(source.handle)) {
        toast(T('קובץ הספר השתנה בדיסק — הספר נפתח מחדש, באותו מקום'));
        await openWith(() => sourceOf(source.handle));
        return;
      }
      toast(T('קובץ הספר השתנה בדיסק. לחיצה בעמוד תפתח אותו מחדש, באותו מקום'), 'error');
      document.addEventListener('pointerdown', async () => {
        if (state.source !== source || !(await allowRead(source.handle))) return;
        await openWith(() => sourceOf(source.handle));
      }, { once: true, capture: true });
    } finally {
      reopening = false;
    }
  }

  async function openRecentHere(id) {
    const entry = (await recentList()).find((x) => x.id === id);
    if (!entry) {
      toast(T('הספר כבר לא ברשימת הספרים האחרונים'), 'error');
      return;
    }
    if (!(await allowRead(entry.handle))) { offerReopen(entry); return; }
    await openWith(() => sourceOf(entry.handle));
  }

  // Reading a remembered book again needs a click, unless the permission was given for every visit or
  // another tab holds it now.
  function offerReopen(entry) {
    state.pending = entry;
    $('reopenText').textContent = entry.title || entry.name || '';
    $('reopenAuthor').textContent = entry.author || '';
    $('reopenCover').hidden = !entry.cover;
    if (entry.cover) $('reopenCover').src = entry.cover;
    $('reopen').hidden = false;
    document.body.classList.add('waiting-book');
    tellShell();
  }
  function hideReopen() {
    $('reopen').hidden = true;
    document.body.classList.remove('waiting-book');
  }
  $('reopenGo').addEventListener('click', async () => {
    const entry = state.pending;
    if (!entry) return;
    if (!(await allowRead(entry.handle))) { toast(T('לא ניתנה הרשאה לקרוא את הספר'), 'error'); return; }
    await openWith(() => sourceOf(entry.handle));
  });

  // ---------- the reader's own copy of a book in a tab ----------
  // After Chrome starts again, a book's file may not be read until a click allows it again (unless reading it
  // was allowed for every visit), so a tab coming back with its book would show a question instead of the
  // book. The reader keeps its own copy of each book shown in a tab - as Readest keeps its books in its own
  // folder - and a tab that comes back opens its book from the copy at once, where the reader was. The file
  // itself is read again as soon as reading it is allowed (checkCopy); it is written only with a click that
  // allows it, and a write is refused when the file changed since the copy was made (book.js).
  function underCopyLock(fn) {
    if (!navigator.locks) return fn();
    let started = false;
    return navigator.locks.request('epv.copies', () => { started = true; return fn(); })
      .catch((e) => { if (started) throw e; return fn(); });
  }
  // the books of the tabs the strip keeps for its next start
  function tabBookIds() {
    try {
      const kept = JSON.parse(localStorage.getItem('epv.tabs') || 'null');
      return (Array.isArray(kept?.tabs) ? kept.tabs : []).map((a) => new URLSearchParams(a).get('recent')).filter(Boolean);
    } catch (e) {
      return [];
    }
  }
  let copyQueue = Promise.resolve();
  // A book this large is not copied: all its bytes would sit in the memory, and then in the browser's storage
  // (books of pictures reach two gigabytes). Its tab asks for one click after Chrome starts again instead.
  const COPY_MAX = 300 * 1024 * 1024;
  function keepCopy(id, file) {
    if (!id || !(file instanceof Blob)) return copyQueue;
    if (file.size > COPY_MAX) {   // and a copy kept when it was smaller goes
      copyQueue = copyQueue.then(() => underCopyLock(() => idbPut('copy:' + id, null))).catch(() => {});
      return copyQueue;
    }
    copyQueue = copyQueue.then(() => underCopyLock(async () => {
      const have = (await idbGet('copy:' + id))?.file;
      if (!(have instanceof Blob && have.lastModified === file.lastModified && have.size === file.size)) {
        // its bytes, not the file on the disk the File object stands for: that may change or go
        const bytes = await file.arrayBuffer();
        const type = epvBook.isPdf(file) ? 'application/pdf' : 'application/epub+zip';
        await idbPut('copy:' + id, { file: new File([bytes], file.name, { type, lastModified: file.lastModified }) });
      }
      // only the books of the tabs - and this one, whose tab the strip may not keep yet
      const keep = new Set([id, ...tabBookIds()]);
      const ids = (await idbGet('copyIds')) || [];
      for (const x of ids) if (!keep.has(x)) await idbPut('copy:' + x, null);
      await idbPut('copyIds', [...new Set([...ids.filter((x) => keep.has(x)), id])]);
    })).catch(() => {});
    return copyQueue;
  }
  async function copyOf(id) {
    const file = (await idbGet('copy:' + id))?.file;
    return file instanceof Blob ? file : null;
  }
  // A book shown from the copy: once its file may be read, the file is checked - changed on the disk since the
  // copy (a new build of it), the book is opened again from the file, at the same place.
  async function checkCopy() {
    const source = state.source;
    if (!source?.fromCopy || !source.handle || state.editing || !(await granted(source.handle))) return;
    source.fromCopy = false;
    let now;
    try { now = await source.handle.getFile(); } catch (e) { return; }
    if (now.lastModified === source.lastModified && now.size === source.file.size) return;
    await openWith(() => sourceOf(source.handle));
  }
  addEventListener('focus', () => { checkCopy().catch(() => {}); });
  document.addEventListener('pointerdown', () => { checkCopy().catch(() => {}); }, true);

  // ---------- opening ----------
  function formatName(x) {
    if (!x) return '';
    if (typeof x === 'string') return x;
    if (Array.isArray(x)) return x.map(formatName).filter(Boolean).join(', ');
    if (x.name) return formatName(x.name);
    const keys = Object.keys(x);
    return keys.length ? x[keys[0]] : '';
  }

  async function pickFile() {
    if (busy()) return;
    closeMenus();
    if (ONE_WINDOW) { epvInApp.choose(); return; }   // books from the device, onto its shelf
    if (!window.showOpenFilePicker && !STRIP_PICKS) { $('fileInput').click(); return; }
    let handle;
    try {
      [handle] = await pick('showOpenFilePicker', { id: 'epv-book', types: [{ description: T('ספר EPUB או PDF'), accept: { 'application/epub+zip': ['.epub'], 'application/pdf': ['.pdf'] } }] });
    } catch (e) {
      if (e.name !== 'AbortError') toast(reason(e), 'error');
      return;
    }
    await openWith(() => sourceOf(handle));
  }
  $('fileInput').addEventListener('change', async () => {
    const file = $('fileInput').files[0];
    $('fileInput').value = '';
    if (file) await openWith(() => epvBook.fromFile(file));
  });
  $('menuOpen').addEventListener('click', pickFile);
  $('btnOpen').addEventListener('click', pickFile);
  $('emptyOpen').addEventListener('click', pickFile);

  // A file or a folder dropped on the page. The handles are asked for while the drop is happening: the
  // dropped items are gone once the event is over.
  addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    $('stage').classList.add('drop');
  });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('stage').classList.remove('drop'); });
  // Folders that are not books, dropped, are libraries - several together, each its own; else the first
  // item dropped opens as a book. On the site, the summaries' file dropped is kept as the summaries (inapp.js).
  addEventListener('drop', (e) => {
    $('stage').classList.remove('drop');
    const items = [...(e.dataTransfer?.items || [])].filter((i) => i.kind === 'file');
    if (!items.length) return;
    e.preventDefault();
    const sums = ONE_WINDOW ? items.map((i) => i.getAsFile()).filter((f) => f && epvInApp.isSummaries(f)) : [];
    if (sums.length) { epvInApp.receive(sums); return; }
    const handles = items.map((i) => i.getAsFileSystemHandle?.());
    const entry = items[0].webkitGetAsEntry?.();
    const file = items[0].getAsFile();
    (async () => {
      const all = (await Promise.all(handles.map((h) => Promise.resolve(h).catch(() => null)))).filter(Boolean);
      const dirs = [];
      for (const h of all) if (h.kind === 'directory' && !(await isBookFolder(h))) dirs.push(h);
      if (dirs.length) {
        await librariesAdded(await epvLibrary.addMany(dirs), items.length === 1);
        return;
      }
      if (busy()) return;
      openWith(async () => {
        const h = all[0];
        if (h) return sourceOf(h);
        if (entry?.isDirectory) return epvBook.fromEntry(entry);
        return epvBook.fromFile(file);
      });
    })();
  });
  // a folder that is a book: named as one, or holding what a book holds
  async function isBookFolder(dir) {
    if (/\.epub$/i.test(dir.name)) return true;
    try {
      await (await dir.getDirectoryHandle('META-INF')).getFileHandle('container.xml');
      return true;
    } catch (e) { return false; }
  }

  async function openWith(makeSource) {
    $('loading').hidden = false;
    try {
      await open(await makeSource());
    } catch (e) {
      if (leaving) return;
      console.error(e);
      toast(T('לא ניתן לפתוח את הספר: {reason}', { reason: reason(e) }), 'error');
    } finally {
      $('loading').hidden = true;
    }
  }

  async function open(source) {
    // foliate-js reads the book through this: a chapter edited and not saved yet is read as edited, so it
    // shows so when it comes into view again, and the search finds what was typed (beginEdit). A PDF is
    // pdfbook.js's: a book of fixed pages, read only.
    const book = await epvBook.bookOf(source, {
      loadText: (name) => (state.editing?.source === source && state.editing.pending.has(name) ? state.editing.pending.get(name) : source.loadText(name)),
      loadBlob: (name, type) => source.loadBlob(name, type),
      getSize: (name) => source.getSize(name),
    });
    if (tts.on) ttsStop();
    if (!book.sections?.length) throw new Error(book.pdf ? T('אין בקובץ עמודים') : T('אין בספר פרקים'));
    endEdit();

    closePageSource();
    state.pageSources = null;
    if (state.view) {
      state.view.close?.();
      state.view.remove();
    }
    // the book shown before: the blob addresses of its pages and pictures let go - a heavy book of pictures,
    // opened again, would keep them all twice
    forgetPageCount();   // its pages, counted in a paginator of their own, before its addresses go
    if (state.book && state.book !== book) state.book.destroy?.();
    hideBubble();
    source.onChanged = () => fileChanged(source);
    state.source = source;
    state.book = book;
    state.pending = null;
    state.docs = new WeakMap();
    state.generated = await isGenerated(source);
    const embedded = await bookSourceOf(book, source);
    if (state.book !== book) return;
    state.ctBook = state.generated && embedded?.he ? embedded : null;
    state.pageSources = embedded?.pages || null;
    const recordings = await epvBook.recordingsOf(source);
    if (state.book !== book) return;
    state.recordings = recordings;
    // its identifier, else its file's name - and both, when its identifier is one several books share
    await epvLibrary.sharedReady();
    state.bookId = epvLibrary.idOf(book.metadata?.identifier, source.name);
    const lastRead = Number(store.get('epv.read:' + state.bookId)) || 0;   // anywhere: the library takes it from the others
    store.set('epv.read:' + state.bookId, String(Date.now()));   // "תאריך קריאה" in the library
    store.set('epv.title:' + state.bookId, formatName(book.metadata?.title) || source.name);
    ctLookup().then(() => {
      if (state.book === book) renderParallel();   // "מקור" only with the source at hand
    }).then(ctRefresh).then(() => {
      for (const c of state.view?.renderer?.getContents?.() || []) annotateParallel(c.doc);
    }).catch(() => {});
    hideReopen();

    const view = document.createElement('foliate-view');
    state.view = view;
    $('viewHost').prepend(view);
    bookOpened = false;
    view.addEventListener('load', onLoad);
    view.addEventListener('relocate', onRelocate);
    view.addEventListener('link', onLink);
    watchMarks(view);
    await view.open(book);
    state.size = settings().size;   // a temporary pinch belongs to the previous book
    state.columns = columnCount(view.isFixedLayout);
    renderLook();
    // "מה היה עד כאן?" at the foot of the page: until a page is turned, or the book is moved in
    view.renderer.addEventListener('relocate', (e) => {
      // Reflow (for example, turning a phone) can separate a paused word from the old page anchor.
      if (view === state.view) {
        // (a move to another chapter is told twice, as it is laid out and as it is reached: only the second counts)
        if (/^(page|scroll|snap|navigation)$/.test(e.detail?.reason || '')) {
          if (lastPlace !== placeSeen && !tts.on && bookOpened) leaveHeard();
          placeSeen = lastPlace;
        }
        renderListen();
        if (e.detail?.reason !== 'anchor') ttsMoved();
        else if (tts.word) ttsFollow(tts.word);
      }
      if (!/^(page|scroll|snap|navigation)$/.test(e.detail?.reason || '')) return;
      hideSoFarNote();
      sofarAway = 0;
    });
    // Before the move settles, so that the next word does not pull the page back under the finger or the wheel.
    view.renderer.addEventListener('scroll', () => { if (view === state.view) ttsMoved(false); });
    // A book that does not say which way its pages turn (many Hebrew books do not) turns them the way its
    // language is written: in Hebrew the left arrow is the next page.
    if (!book.dir) {
      const lang = [].concat(book.metadata?.language || [])[0] || '';
      book.dir = view.language?.direction || (/^(he|iw|yi|ar|fa|ur)\b/i.test(lang) ? 'rtl' : 'ltr');
    }
    view.renderer.setAttribute('flow', state.flow);
    view.renderer.setAttribute('max-column-count', String(state.columns));
    view.renderer.setAttribute('gap', state.margin);
    view.renderer.setAttribute('max-inline-size', state.width);
    view.renderer.setAttribute('zoom', zoomOf(state.fit));
    showPageSize();
    // a book of fixed pages: the look panel shows what applies to it - its pages' size, not the text's settings
    document.body.classList.toggle('fixed-book', !!view.isFixedLayout);
    // a PDF: read only - no editing of its text or its pages (index.html)
    document.body.classList.toggle('pdf-book', !!book.pdf);
    applyBookStyles();

    const title = formatName(book.metadata?.title) || source.name.replace(/\.(epub|pdf)$/i, '');
    const author = formatName(book.metadata?.author);
    state.title = title;
    document.title = $('bookTitle').textContent = shownTitle();
    $('bookAuthor').textContent = author;
    $('sideTitle').textContent = title;
    $('sideAuthor').textContent = author;
    $('cover').hidden = true;
    const coverBlob = Promise.resolve(book.getCover?.()).catch(() => null);
    coverBlob.then((blob) => {
      if (!blob || state.book !== book) return;
      $('cover').src = URL.createObjectURL(blob);
      $('cover').hidden = false;
    });
    renderToc(book.toc || []);
    renderMarks();
    jumpHidden = false;
    voiced.clear();
    barForget();
    $('jumpBar').hidden = true;
    for (const id of ['markPop', 'sourcePop', 'askPop', 'notePop']) if ($(id).matches(':popover-open')) $(id).hidePopover();
    clearSearch();
    $('searchInput').value = '';
    $('bookInfo').hidden = false;
    renderParallel();
    const rtl = book.dir === 'rtl';
    $('progress').dir = rtl ? 'rtl' : 'ltr';
    $('navLeft').title = rtl ? T('העמוד הבא') : T('העמוד הקודם');
    $('navRight').title = rtl ? T('העמוד הקודם') : T('העמוד הבא');
    for (const side of ['Left', 'Right']) {
      const nav = $('nav' + side), button = $('foot' + side);
      nav.ariaLabel = button.title = button.ariaLabel = nav.title;
    }
    $('empty').hidden = true;
    $('btnSide').disabled = false;
    document.body.classList.add('has-book');
    renderBookBtns();
    if (store.get('epv.side') === 'open' && innerWidth > 820 && !state.discreet) setSide(true);

    // The tab's address names its book, so a reload - or the next start of the strip - opens it again.
    state.recentId = null;
    epvLibrary.hide({ book: true });
    setAddress(null);
    if (source.handle) {
      // On the list at once, with the cover it had there - a page closed right after the book opened keeps it
      // too - and its cover as it is now once drawn small, which a big cover makes wait.
      const remembered = rememberRecent({
        name: source.name, title, author, kind: source.kind, handle: source.handle, bookId: state.bookId, cover: null,
        subjects: [].concat(book.metadata?.subject || []).map(formatName).filter(Boolean),
      });
      coverBlob.then((blob) => (blob ? thumbnail(blob) : null)).then(async (cover) => {
        const id = await remembered;
        if (cover && id) await recentCover(id, cover);
      }).catch(() => {});
      remembered.then((id) => {
        if (state.source !== source || !id) return;
        state.recentId = id;
        setAddress('?recent=' + encodeURIComponent(id));
        // the reader's own copy, for the tab's next start - and again after each write into the book
        // (on a phone the book is kept in the browser already: no copy of it)
        if ((source.kind === 'zip' || source.kind === 'pdf') && !ONE_WINDOW) {
          keepCopy(id, source.file);
          const reload = source.reload;
          source.reload = async (file) => {
            await reload(file);
            source.fromCopy = false;
            keepCopy(id, source.file);
          };
        }
      });
    }

    // the book's memory kept in its library's folder (sync.js): newer there, newer here
    state.bookLib = null;
    renderBookLib();
    state.syncLib = await epvSync.libraryOf(source.handle).catch(() => null);
    if (state.syncLib) {
      await epvSync.pull(state.syncLib, state.bookId).catch(() => {});
      await takeReading(state.syncLib);   // and the reading settings, if chosen there later
      renderMarks();
      // where it is in its library: the way up to it
      const parts = await state.syncLib.root.resolve(source.handle).catch(() => null);
      if (state.source === source && parts?.length) state.bookLib = { lib: state.syncLib, path: parts.join('/') };
      renderBookLib();
    }
    view.history.addEventListener('index-change', renderJump);
    const pos = store.get('epv.pos:' + state.bookId);
    try {
      // A book not read yet opens at its first page - the cover - as a printed one does: not where the book
      // marks the start of its text, which most books put past the cover and the title page, and some on
      // their last part (344 of 528 books checked mark a place after the first page).
      if (pos && view.resolveNavigation(pos)) await view.init({ lastLocation: pos });
      else await view.goTo(0);
    } catch (e) {
      // a saved place that does not fit the text - the book was changed since, or the place names a chapter but
      // no spot in it: the start of its chapter (or of the book), not an error and a book left unopened
      console.warn('the saved place is not in the text', pos, e);
      let index = -1;
      try { index = view.resolveNavigation(pos)?.index ?? -1; } catch (e2) { /* not a place at all */ }
      await view.goTo(index >= 0 && index < view.book.sections.length ? index : 0);
    }
    bookOpened = true;
    placeSeen = lastPlace;
    renderListen();
    renderJump();
    takeJump();
    loadSoFar(book, lastRead ? Date.now() - lastRead : 0);
    // Reveal page controls on entry. Ignore the first layout moves until the reader takes over.
    if (ONE_WINDOW || toolbar.classList.contains('simple')) { footKeep = Date.now() + 1500; footUp(true, true); }
  }

  function setAddress(query) {
    try {
      history.replaceState(null, '', query || location.pathname);
    } catch (e) { /* an address the browser will not change */ }
    // on a phone the app opens again at the book read last - not at the shelf it was left on
    if (ONE_WINDOW) store.set('epv.inapp.last', /^\?recent=[^&#]+$/.test(query || '') ? query : null);
    tellShell();
  }

  // claude_translate writes its fingerprint into the books it builds
  async function isGenerated(source) {
    try {
      const container = await source.loadText('META-INF/container.xml');
      const opfPath = /full-path\s*=\s*["']([^"']+)["']/.exec(container || '')?.[1];
      const opf = opfPath ? await source.loadText(opfPath) : '';
      return /claude_translate:content/.test(opf || '');
    } catch (e) {
      return false;
    }
  }

  // ---------- the contents ----------
  function renderToc(items) {
    const toc = $('toc');
    toc.replaceChildren();
    if (!items.length) {
      const p = document.createElement('div');
      p.className = 'toc-empty';
      p.textContent = T('אין בספר תוכן עניינים.');
      toc.append(p);
      return;
    }
    const list = (entries) => {
      const ol = document.createElement('ol');
      for (const item of entries) {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'toc-item';
        b.textContent = (item.label || '').trim() || '—';
        b.dataset.href = item.href || '';
        li.append(b);
        if (item.subitems?.length) li.append(list(item.subitems));
        ol.append(li);
      }
      return ol;
    };
    toc.append(list(items));
  }
  $('toc').addEventListener('click', (e) => {
    const b = e.target.closest('.toc-item');
    if (!b || !b.dataset.href || editPause()) return;
    state.view?.goTo(b.dataset.href);
    if (innerWidth <= 820) setSide(false);
  });
  function markToc(href) {
    let current = null;
    for (const b of $('toc').querySelectorAll('.toc-item')) {
      const on = !!href && b.dataset.href === href;
      b.setAttribute('aria-current', String(on));
      if (on) current = b;
    }
    if (current && !$('side').hidden) current.scrollIntoView({ block: 'nearest' });
  }
  function setSide(open) {
    $('side').hidden = !open;
    $('footContents').setAttribute('aria-pressed', String(open));
    $('btnSide').setAttribute('aria-pressed', String(open));
  }
  $('btnSide').addEventListener('click', () => {
    const open = $('side').hidden;
    setSide(open);
    store.set('epv.side', open ? 'open' : 'closed');
    if (open) markToc(state.lastToc);
    if (open && $('side').dataset.pane === 'sofar') renderSoFar(true);
  });

  // ---------- searching the book ----------
  // The box over the contents searches the whole book, chapter by chapter, without regard to case or to
  // vowel points (a word with niqqud is found by the same word without it, and the other way around). The
  // results take the contents' place, by chapter; the places found are outlined on the page. Esc, or an
  // empty box, brings the contents back.
  let searchRun = 0;
  let searchTimer = 0;
  function clearSearch() {
    searchRun++;
    state.view?.clearSearch?.();
    $('searchResults').replaceChildren();
    $('searchResults').hidden = true;
    $('searchStatus').hidden = true;
    $('searchNear').hidden = true;
    $('replaceOpen').hidden = true;
    closeReplace();
  }
  async function runSearch(query) {
    clearSearch();
    const run = searchRun;
    if (!state.view || query.trim().length < 2) return;
    const status = $('searchStatus');
    const list = $('searchResults');
    status.hidden = false;
    status.textContent = T('מחפש…');
    list.hidden = false;
    let count = 0;
    try {
      // the places found: a light fill in the palette's accent, as the selection
      const color = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#2a8aa3';
      const options = { query: query.trim(), matchCase: false, matchDiacritics: false, matchWholeWords: false,
        draw: foliate.Overlayer.highlight, drawOptions: { color } };
      for await (const r of state.view.search(options)) {
        if (run !== searchRun) return;   // a newer search, or a new book
        if (r === 'done') break;
        if (typeof r.progress === 'number') {
          status.textContent = count ? T('מחפש… {percent}% · {count} עד עכשיו', { percent: Math.round(r.progress * 100), count })
            : T('מחפש… {percent}%', { percent: Math.round(r.progress * 100) });
          continue;
        }
        if (!r.subitems) continue;
        const head = document.createElement('div');
        head.className = 'search-group';
        head.textContent = (r.label || '').trim() || '—';
        if (state.book?.pdf) {   // a PDF's: the page, after the part of its contents, if it has one
          let page = -1;
          try { page = state.view.resolveCFI(r.subitems[0].cfi).index; } catch (e) { /* none */ }
          if (page >= 0) head.textContent = [(r.label || '').trim(), T('עמוד {n}', { n: page + 1 })].filter(Boolean).join(' · ');
        }
        list.append(head);
        for (const { cfi, excerpt } of r.subitems) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'search-hit';
          b.dataset.cfi = cfi;
          const mark = document.createElement('mark');
          mark.textContent = excerpt.match;
          b.append(excerpt.pre, mark, excerpt.post);
          list.append(b);
          count++;
        }
      }
    } catch (e) {
      if (run === searchRun) status.textContent = T('החיפוש נכשל: {reason}', { reason: reason(e) });
      return;
    }
    if (run !== searchRun) return;
    status.textContent = count ? T('נמצאו {count}', { count }) : T('לא נמצא');
    $('replaceOpen').hidden = !count || !canReplace();
    offerNear(query.trim(), run);
  }
  $('searchInput').addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = $('searchInput').value;
    if (!q.trim()) { clearSearch(); return; }
    searchTimer = setTimeout(() => runSearch(q), 450);
  });
  $('searchInput').addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { clearTimeout(searchTimer); runSearch($('searchInput').value); }
    else if (e.key === 'Escape') { $('searchInput').value = ''; clearSearch(); $('searchInput').blur(); }
  });
  $('searchResults').addEventListener('click', (e) => {
    const b = e.target.closest('.search-hit');
    if (!b || editPause()) return;
    for (const x of $('searchResults').querySelectorAll('.search-hit[aria-current]')) x.removeAttribute('aria-current');
    b.setAttribute('aria-current', 'true');
    state.view?.goTo(b.dataset.cfi);
    if (innerWidth <= 820) setSide(false);
  });
  // The search button and ⌘F: in a book, the book; out of one, books - in the library shown, in "כל
  // הספריות" all of them, and on the start screen the books of all the libraries ("כל הספרים", or the one
  // library there is), shown in this tab with the search ready. With no library at all there is nothing to
  // search, and the button says so.
  let libCount = 0;
  const searchWhat = () => (state.book ? T('חיפוש בספר') : epvLibrary.current ? T('חיפוש בספרייה')
    : epvLibrary.allShown || libCount > 1 ? T('חיפוש ספר בכל הספריות') : T('חיפוש ספר בספרייה'));
  function renderSearchBtn() {
    const b = $('btnSearch');
    b.disabled = !state.book && !epvLibrary.current && !libCount;
    b.title = b.disabled ? T('חיפוש ספר — אחרי שמוסיפים ספרייה') : searchWhat() + ' (⌘F)';
    b.setAttribute('aria-label', searchWhat());
  }
  const focusField = (id) => { $(id).focus(); $(id).select(); };
  async function focusSearch() {
    if (state.book) {
      setSide(true);
      setPane('toc');   // the box is over the contents
      focusField('searchInput');
      return;
    }
    if (epvLibrary.current) { focusField('shelfSearch'); return; }
    if (epvLibrary.allShown) { focusField('allLibsSearch'); return; }
    if (busy()) return;
    const libs = await epvLibrary.list();
    if (!libs.length) return;
    await showLibraryHere(libs.length > 1 ? epvLibrary.ALL : libs[0].id);
    if (epvLibrary.current) focusField('shelfSearch');
  }
  $('btnSearch').addEventListener('click', focusSearch);

  // ---------- where the reader is ----------
  // Keep the debounce while paging, but do not lose the last turn if the app is hidden or reloaded.
  let saveTimer = 0;
  let pendingPlace = null;
  function flushPlace() {
    if (!pendingPlace) return;
    clearTimeout(saveTimer);
    const { id, cfi, fraction, lib, at } = pendingPlace;
    pendingPlace = null;
    if (cfi) store.set('epv.pos:' + id, cfi);
    store.set('epv.frac:' + id, String(Math.round((fraction || 0) * 1000) / 1000));
    store.set('epv.read:' + id, String(at));
    epvSync.push(lib, id);
  }
  addEventListener('pagehide', flushPlace);
  let footKeep = 0;   // until then the bar stays up (a book just opened, on a phone) - or until the reader touches the page
  document.addEventListener('pointerdown', () => { footKeep = 0; }, true);
  let lastPlace = '';   // the place of the page shown, as last told
  function onRelocate(e) {
    renderPageSource();
    const { fraction, tocItem, cfi, time } = e.detail;
    if (state.editing?.picked) placePicDelete();   // the button with its picture, or gone with it
    // A finger's tap ends with the page put back where it was (foliate-js: snap) - the same place, not the next
    // page: what the tap just brought up (the bars, a mark's note, the bar over chosen words) stays.
    const samePlace = !!cfi && cfi === lastPlace;
    lastPlace = cfi || '';
    if (!samePlace) {
      hideBubble();
      hideNote();
      if (!footHeld() && Date.now() > footKeep) footUp(false);   // the bar under the book goes with the next page
    }
    showTimeLeft(time);
    $('chapter').textContent = (tocItem?.label || '').trim();
    if (tts.on) { nameChapter(); tellMedia(); }
    if (!$('progress').matches(':active') && !barHeld && !barTimer) {
      $('progress').value = String(fraction || 0);
      showProgress();
      $('progressTip').hidden = true;
    }
    showPageOf();
    if (countKey() !== pageCount.key || pageCount.book !== state.book) pagesLater();
    state.lastToc = tocItem?.href;
    markToc(tocItem?.href);
    if ($('side').dataset.pane === 'sofar' && !$('side').hidden) renderSoFar();
    countReading();
    clearTimeout(saveTimer);
    pendingPlace = { id: state.bookId, lib: state.syncLib, cfi, fraction, at: Date.now() };
    saveTimer = setTimeout(flushPlace, 250);
    renderBookmark();
  }
  // ---------- how long is left ----------
  // foliate-js counts what is left in bytes of the chapters (as minutes of 1600 bytes). The reader's own
  // pace, measured from page to page - a jump is not reading - turns that into minutes for this reader.
  const BYTES_PER_UNIT = 1600;
  let lastStep = null;
  function readingSpeed() {
    const kept = Number(store.get('epv.speed'));
    if (kept > 0) return kept;
    const lang = [].concat(state.book?.metadata?.language || [])[0] || '';
    return /^(he|iw|yi|ar)\b/i.test(lang) ? 2800 : 1600;   // bytes a minute: Hebrew takes two bytes a letter
  }
  function showTimeLeft(time) {
    if (!time || state.book?.pdf) { $('timeLeft').textContent = ''; return; }   // a PDF's pages have no measure of their text
    const left = time.total * BYTES_PER_UNIT;
    const now = Date.now();
    if (lastStep && lastStep.book === state.book) {
      const read = lastStep.left - left;
      const minutes = (now - lastStep.at) / 60000;
      if (read > 0 && read < 30000 && minutes > 0.03 && minutes < 10) {
        const sample = Math.min(20000, Math.max(300, read / minutes));
        store.set('epv.speed', String(Math.round(readingSpeed() * 0.85 + sample * 0.15)));
        // and in words, for the statistics: the bytes read turned into words by the chapter's own measure
        const ratio = wordsPerByte();
        if (ratio > 0) {
          const wpm = Math.min(1500, sample * ratio);
          const kept = Number(store.get('epv.wpm')) || 0;
          store.set('epv.wpm', String(Math.round(kept ? kept * 0.85 + wpm * 0.15 : wpm)));
        }
      }
    }
    lastStep = { book: state.book, left, at: now };
    const speed = readingSpeed();
    const chapter = (time.section * BYTES_PER_UNIT) / speed;
    const book = left / speed;
    $('timeLeft').textContent = T('בפרק: {chapter} · בספר: {book}', { chapter: duration(chapter), book: duration(book) });
    $('timeLeft').title = T('הזמן שנשאר לקרוא, לפי הקצב שלך');
  }
  // The words of the chapter on the screen, against the bytes of its file (markup and all, as the bytes of the
  // pace are counted): how many words a byte is, in this book. Counted once for each chapter shown.
  const wordRatios = new WeakMap();
  function wordsPerByte() {
    const c = state.view?.renderer?.getContents?.()[0];
    const size = state.view?.book?.sections?.[c?.index]?.size;
    if (!c?.doc?.body || !(size > 0)) return 0;
    if (!wordRatios.has(c.doc)) {
      const words = (c.doc.body.textContent || '').split(/\s+/).filter(Boolean).length;
      wordRatios.set(c.doc, words >= 50 ? words / size : 0);   // a page of pictures, or a title: no measure
    }
    return wordRatios.get(c.doc);
  }
  function duration(minutes) {
    const m = Math.round(minutes);
    if (m < 1) return T('פחות מדקה');
    if (m < 60) return m === 1 ? T('דקה') : T('{m} דקות', { m });
    const h = Math.floor(m / 60);
    const rest = m % 60;
    const hours = h === 1 ? T('שעה') : h === 2 ? T('שעתיים') : T('{h} שעות', { h });
    const minutesText = rest === 1 ? T('דקה') : T('{m} דקות', { m: rest });
    return rest ? T('{hours} ו־{minutes}', { hours, minutes: minutesText }) : hours;
  }

  // ---------- page N of M ----------
  // Beside the percentage: "עמוד 12 מתוך 340" - the screens of the whole book as it is laid out now, as Apple
  // Books counts them; a screen of two pages side by side (the computer's) is a "דף". foliate-js lays out only
  // the chapter shown, so the other chapters are laid out one by one in a paginator of their own: see-through
  // and behind the page (a frame outside the window or hidden is not laid out in time in every browser), as big
  // as the book's, with its attributes and its look, each chapter made ready as the one shown (onLoad). Counted
  // again when any of those change; the chapter shown counts as it is on the screen. A book of fixed pages (a
  // comic, a PDF) has pages of its own: "עמוד 12 מתוך 300". Scrolling has no pages: nothing.
  function countKey() {
    const r = state.view?.renderer;
    if (!r || !state.book || state.view.isFixedLayout || state.flow === 'scrolled') return '';
    const { width, height } = r.getBoundingClientRect();
    if (width < 50 || height < 50) return '';   // not on the screen (the library over it, a tab not shown)
    return [Math.round(width), Math.round(height), ...COUNT_ATTRS.map((a) => r.getAttribute(a)), stylesVersion, state.parallel ? 1 : 0].join('|');
  }
  function forgetPageCount() {
    clearTimeout(pageCount.timer);
    pageCount.run++;
    const el = pageCount.el;
    if (el) {
      try { el.destroy(); } catch { /* never showed a chapter */ }
      el.remove();
    }
    Object.assign(pageCount, { book: null, el: null, key: '', counts: null });
  }
  function pagesLater() {
    showPageOf();
    clearTimeout(pageCount.timer);
    pageCount.timer = setTimeout(countPages, 700);
  }
  const frames = (n) => new Promise((resolve) => {
    const next = () => (--n > 0 ? requestAnimationFrame(next) : resolve());
    requestAnimationFrame(next);
  });
  // what the chapter shown gets from foliate-js's view and from the reader before it is laid out (onLoad)
  function readyCounted(doc) {
    const lang = state.view?.language;
    doc.documentElement.lang ||= lang?.canonical ?? '';
    if (!lang?.isCJK) doc.documentElement.dir ||= lang?.direction ?? '';
    noBlankStart(doc);
    if (state.discreet) markHeads(doc);
    markSigns(doc);
    pageCount.parallel = annotateParallel(doc).catch(() => {});
  }
  // the chapter laid out whole: its fonts, its pictures and the sources beside its paragraphs in
  function settled(doc) {
    const pictures = [...doc.images].filter((img) => !img.complete).map((img) => new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
    }));
    return Promise.race([Promise.all([doc.fonts?.ready, pageCount.parallel, ...pictures]), new Promise((r) => setTimeout(r, 3000))])
      .then(() => frames(2));
  }
  async function countPages() {
    // Safari stops reads as soon as navigation starts. A cancelled navigation can still resume the count.
    if (leaving) { pageCount.timer = setTimeout(countPages, 700); return; }
    const key = countKey();
    const book = state.book;
    if (pageCount.book && pageCount.book !== book) forgetPageCount();
    if (!key || (key === pageCount.key && pageCount.book === book)) return;
    const run = ++pageCount.run;
    Object.assign(pageCount, { key, counts: null, book });
    showPageOf();
    const r = state.view.renderer;
    const { width, height } = r.getBoundingClientRect();
    let p = pageCount.el;
    if (!p) {
      p = pageCount.el = document.createElement('foliate-paginator');
      p.setAttribute('aria-hidden', 'true');
      p.inert = true;
      p.addEventListener('load', (e) => readyCounted(e.detail.doc));
      p.open(book);
    }
    // its place before it is on the page: in the page's flow for a moment, it would push the book aside
    p.style.cssText = `position: fixed; left: 0; top: 0; width: ${width}px; height: ${height}px; opacity: 0; pointer-events: none; z-index: -1; contain: strict;`;
    if (!p.isConnected) document.body.append(p);
    for (const a of COUNT_ATTRS) {
      if (r.hasAttribute(a)) p.setAttribute(a, r.getAttribute(a));
      else p.removeAttribute(a);
    }
    p.setStyles(bookCss());
    const live = () => run === pageCount.run && state.book === book && countKey() === key;
    const counts = [];
    for (let i = 0; i < book.sections.length; i++) {
      if (book.sections[i].linear === 'no') { counts.push(0); continue; }
      pageCount.parallel = null;
      try {
        await p.goTo({ index: i });
      } catch (error) {
        if (!live()) return;   // the page or book closed during the read
        if (!leaving) throw error;
        forgetPageCount();
        pagesLater();
        return;
      }
      if (!live()) return;
      const shown = p.getContents()[0];
      if (shown?.index !== i || !shown.doc?.body) { counts.push(0); continue; }   // a chapter that did not open
      await settled(shown.doc);
      if (!live()) return;
      counts.push(Math.max(1, p.pages - 2));   // the paginator's pages: the chapter's, and an empty one each side
    }
    pageCount.counts = counts;
    showPageOf();
  }
  function showPageOf() {
    $('pageOf').textContent = pageText(state.view?.lastLocation?.section?.current, () => state.view.renderer.page);
  }
  // pages in the chapter, as they are now: the one shown by its own count, which may be newer
  function pagesIn(index) {
    const { view } = state;
    if (view.isFixedLayout || !pageCount.counts || pageCount.book !== state.book || countKey() !== pageCount.key
      || state.book.sections[index]?.linear === 'no') return 0;   // counted for the pages as they are now (and not scrolling)
    return index === view.lastLocation?.section?.current ? Math.max(1, view.renderer.pages - 2) : pageCount.counts[index] || 0;
  }
  // "עמוד 12 מתוך 340", for a page of a chapter: pageIn(pages) is which of its pages
  function pageText(index, pageIn) {
    const { view } = state;
    const r = view?.renderer;
    if (!r || typeof index !== 'number') return '';
    if (view.isFixedLayout) {
      const total = view.lastLocation?.section?.total;
      return total ? T('עמוד {page} מתוך {total}', { page: index + 1, total }) : '';
    }
    const here = pagesIn(index);
    if (!here) return '';
    const current = view.lastLocation?.section?.current;
    let before = 0;
    let total = 0;
    pageCount.counts.forEach((n, i) => {
      if (i === current) n = pagesIn(i) || n;
      if (i < index) before += n;
      total += n;
    });
    const page = before + Math.min(here, Math.max(1, pageIn(here)));
    return (r.heads?.length || 1) > 1 ? T('דף {page} מתוך {total}', { page, total }) : T('עמוד {page} מתוך {total}', { page, total });
  }
  addEventListener('resize', pagesLater);

  // ---------- footnotes, in a small window ----------
  // A link to a note opens the note over the page, next to the link, instead of leaving the page for it - as
  // Readest and Apple Books do. A note is a link marked as one (epub:type noteref, role doc-noteref), or a
  // link written as a raised number, as books without the marks write them.
  const EPUB_NS = 'http://www.idpf.org/2007/ops';
  function isNoteRef(a) {
    const types = (a.getAttributeNS(EPUB_NS, 'type') || '').split(/\s+/);
    const roles = (a.getAttribute('role') || '').split(/\s+/);
    if (types.includes('noteref') || roles.includes('doc-noteref')) return true;
    if (types.includes('backlink') || roles.includes('doc-backlink')) return false;
    const win = a.ownerDocument.defaultView;
    const raised = (el) => !!el && (el.localName === 'sup' || /^(super|top|text-top)$/.test(win.getComputedStyle(el).verticalAlign));
    return raised(a) || (a.children.length === 1 && raised(a.children[0])) || raised(a.parentElement);
  }
  function onLink(e) {
    const { a, href } = e.detail;
    // editing the book: a click on a link in a paragraph puts the caret there, it does not go anywhere
    if (state.editing && (a?.closest?.('[contenteditable]') || a?.querySelector?.('img, svg, picture'))) { e.preventDefault(); return; }
    if (!isNoteRef(a)) return;
    e.preventDefault();
    showNote(a, href).catch(() => { hideNote(); state.view?.goTo(href); });
  }
  const INLINE = 'a, span, sup, sub, em, strong, i, b, small, big';
  async function showNote(a, href) {
    const book = state.book;
    const target = await book.resolveHref(href);
    if (!target || typeof target.anchor !== 'function') throw new Error('no note');
    const shown = state.view.renderer.getContents().find((c) => c.index === target.index);
    const doc = shown?.doc || await book.sections[target.index].createDocument();
    let el = target.anchor(doc);
    if (!el || !el.nodeType) throw new Error('no note');
    // a target inside the note's text: the note is the block around it
    while (el.matches?.(INLINE) && el.parentElement && el.parentElement !== doc.body) el = el.parentElement;
    const copy = document.importNode(el, true);
    for (const x of copy.querySelectorAll('script, style, link')) x.remove();
    for (const x of [copy, ...copy.querySelectorAll('*')]) {
      for (const { name } of [...x.attributes]) if (/^on|^id$|^style$/i.test(name)) x.removeAttribute(name);
    }
    // the link back to the text is a number that goes nowhere here
    for (const back of copy.querySelectorAll('a')) {
      const types = (back.getAttributeNS(EPUB_NS, 'type') || '') + ' ' + (back.getAttribute('role') || '') + ' ' + (back.className || '');
      if (/backlink|fnback/.test(types) || (a.id && (back.getAttribute('href') || '').endsWith('#' + a.id))) back.replaceWith(...back.childNodes);
    }
    const box = $('noteBody');
    box.replaceChildren(...copy.childNodes.length && copy.localName === 'aside' ? copy.childNodes : [copy]);
    box.dir = doc.documentElement.dir || doc.body?.dir || (book.dir === 'rtl' ? 'rtl' : 'auto');
    const pop = $('notePop');
    pop.dataset.href = href;
    pop.dataset.index = String(target.index);
    pop.showPopover();
    // under the link, or over it when there is no room below
    const r = a.getBoundingClientRect();
    const f = a.ownerDocument.defaultView.frameElement.getBoundingClientRect();
    const x = f.left + r.left + r.width / 2;
    const w = pop.offsetWidth;
    pop.style.left = Math.min(innerWidth - w - 10, Math.max(10, x - w / 2)) + 'px';
    const below = f.top + r.bottom + 8;
    pop.style.top = (below + pop.offsetHeight < innerHeight - 10 ? below : Math.max(10, f.top + r.top - pop.offsetHeight - 8)) + 'px';
  }
  function hideNote() {
    if ($('notePop').matches(':popover-open')) $('notePop').hidePopover();
  }
  $('noteBody').addEventListener('click', (e) => {
    const link = e.target.closest('a[href]');
    if (!link) return;
    e.preventDefault();
    hideNote();
    const href = link.getAttribute('href');
    if (/^https?:/i.test(href)) window.open(href, '_blank', 'noopener');
    else state.view?.goTo(state.book.sections[Number($('notePop').dataset.index)]?.resolveHref?.(href) ?? href);
  });
  $('noteGo').addEventListener('click', () => {
    const href = $('notePop').dataset.href;
    hideNote();
    if (href) state.view?.goTo(href);
  });

  function showProgress() {
    const bar = $('progress');
    const percent = bar.valueAsNumber * 100;
    bar.style.setProperty('--read', percent + '%');
    $('percent').textContent = Math.round(percent) + '%';
    bar.setAttribute('aria-valuetext', $('percent').textContent);
  }
  // ---------- where the bar leads, while it is moved ----------
  // Over the thumb: the chapter there, and its page (or the percentage, when pages are not counted).
  let barToc = null;       // the contents of the book open: each entry, and the file it is in
  let barNames = new Map();   // by file: the chapters in it, each from which part of it
  let barByKey = false;
  let barHeld = false;
  let barTimer = 0;
  function barForget() {
    clearTimeout(barTimer);
    barTimer = 0;
    barHeld = false;
    barToc = null;
    barNames = new Map();
    $('progressTip').hidden = true;
  }
  async function tocPlaces(book) {
    const places = [];
    const walk = async (items) => {
      for (const it of items || []) {
        try {
          const to = it.href ? await book.resolveHref(it.href) : null;
          if (to?.index >= 0) places.push({ label: (it.label || '').trim(), index: to.index, anchor: to.anchor, inside: it.href.includes?.('#') });
        } catch (e) { /* leads nowhere */ }
        await walk(it.subitems);
      }
    };
    await walk(book.toc);
    return places;
  }
  // A file of several chapters is read, once, for where each of them begins in it.
  async function namesIn(index) {
    const { book, view } = state;
    const places = await (barToc ??= tocPlaces(book));
    const before = places.findLast((p) => p.index < index);
    const mine = places.filter((p) => p.index === index);
    const doc = !view.isFixedLayout && mine.some((p) => p.inside) && await book.sections[index].createDocument?.();
    const length = doc && doc.body.textContent.trim().length;
    const from = (p) => {
      if (!p.inside || !length) return 0;
      const at = p.anchor?.(doc);
      if (!at) return 0;
      const r = doc.createRange();
      r.setStart(doc.body, 0);
      if (at.startContainer) r.setEnd(at.startContainer, at.startOffset);
      else r.setEndBefore(at);
      return r.toString().trim().length / length;
    };
    return [{ from: 0, label: before?.label || '' }, ...mine.map((p) => ({ from: from(p), label: p.label }))];
  }
  function showBarTip() {
    const { view } = state;
    const bar = $('progress');
    const to = view?.resolveNavigation({ fraction: bar.valueAsNumber });
    if (!to) return;
    const within = Number(to.anchor) || 0;
    const pages = pagesIn(to.index);
    const page = Math.round(within * (pages - 1)) + 1;   // as the paginator will
    const names = barNames.get(to.index);
    if (!names) {
      const map = barNames;
      map.set(to.index, []);
      namesIn(to.index).catch(() => []).then((found) => {
        map.set(to.index, found);
        if (map === barNames && !$('progressTip').hidden) showBarTip();
      });
    }
    // the last one that begins by the end of that page, as the name at the foot is chosen
    const name = state.discreet ? '' : names?.findLast((n) => (pages ? n.from < page / pages : n.from <= within))?.label || '';
    $('progressTipName').textContent = name;
    $('progressTipPage').textContent = pageText(to.index, () => page) || $('percent').textContent;
    const tipBox = $('progressTip');
    tipBox.hidden = false;
    const edge = tipBox.offsetParent.getBoundingClientRect();   // the bar, or, when it is pinned, the stage
    const r = bar.getBoundingClientRect();
    const part = bar.dir === 'rtl' ? 1 - bar.valueAsNumber : bar.valueAsNumber;
    const half = tipBox.offsetWidth / 2 + 6;
    const x = r.left - edge.left + 8 + part * (r.width - 16);
    tipBox.style.left = Math.max(half, Math.min(edge.width - half, x)) + 'px';
  }
  $('progress').addEventListener('input', () => { showProgress(); showBarTip(); });
  $('progress').addEventListener('keydown', () => { barByKey = true; });
  $('progress').addEventListener('pointerdown', () => { barByKey = false; barHeld = true; });
  for (const event of ['pointerup', 'pointercancel', 'blur']) {
    $('progress').addEventListener(event, () => {
      barHeld = false;
      if (!barTimer && event !== 'pointercancel') $('progressTip').hidden = true;   // (a touch that goes on as a drag is cancelled first)
    });
  }
  $('progress').addEventListener('change', () => {
    clearTimeout(barTimer);
    barTimer = barByKey ? setTimeout(barGo, 400) : 0;   // keys move it step by step: the book moves once, as they rest
    if (!barTimer) barGo();
  });
  function barGo() {
    barTimer = 0;
    barHeld = false;
    $('progressTip').hidden = true;
    if (editPause() || !state.view) return;
    const fraction = $('progress').valueAsNumber;
    if (tts.on && ttsLinked()) ttsToFraction(fraction);
    else state.view.goToFraction(fraction);
  }
  $('navLeft').addEventListener('click', () => { if (!editPause()) state.view?.goLeft(); });
  $('navRight').addEventListener('click', () => { if (!editPause()) state.view?.goRight(); });

  // ---------- read aloud ----------
  // An EPUB's synchronized narration, or the browser's own voices. Both use the same controls,
  // highlight and paginator. Only the device voice can omit hidden headings in private mode.
  // away: the reader turned to another page. The voice goes on, and the page stays until "חזרה להקראה".
  const tts = { on: false, paused: false, doc: null, section: null, blocks: [], i: 0, offset: 0, word: null, speech: null,
    utter: null, waitNext: false, audio: null, track: null, pending: null, device: false, away: false, narrator: '', failed: false,
    unnamed: false, told: false, pausedAt: 0, ahead: null, opening: null, chapter: '', pace: 0, askedAt: 0, saidAt: 0,
    whole: false, moving: null };
  // The footer can float over the book, but never over the playback controls.
  new ResizeObserver(() => document.body.style.setProperty('--tts-height', $('ttsBar').offsetHeight + 'px'))
    .observe($('ttsBar'), { box: 'border-box' });
  // Two makers of a voice, used the same way: the browser, and in the Mac app also the voices of blue.js.
  const blue = window.epvBlue;
  const synth = () => (ownVoice() ? blue : window.speechSynthesis);
  // en-US, and on some Android devices en_US: en
  const langOf = (tag) => tag.toLowerCase().split(/[-_]/)[0].replace(/^iw$/, 'he');
  const ttsLang = () => langOf([].concat(state.book?.metadata?.language || [])[0] || epvLang.id);
  // Apple's English voices that sing, ring or whisper, by both their names (Safari gives the older one, in an address):
  // not for a book. And those that sound like a machine: in the list, but never the one chosen for the reader.
  const JOKES = /^(?:albert|bad ?news|bahh|bells|boing|bubbles|cellos|deranged|wobble|good ?news|hysterical|jester|(?:pipe )?organ|princess|superstar|trinoids|whisper|zarvox)$/i;
  const MACHINES = /^(?:fred|junior|kathy|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
  const voiceIs = (names, v) => names.test(v.voiceURI.split('.').pop());
  function ttsVoices() {
    const all = window.speechSynthesis?.getVoices() || [];
    const mine = all.filter((v) => langOf(v.lang) === ttsLang());
    const list = mine.length ? mine : all;
    const kept = list.filter((v) => !voiceIs(JOKES, v) || v.voiceURI === store.get('epv.voice'));   // one already chosen stays
    return kept.length ? kept : list;
  }
  // Safari has no voices when it is first asked, and brings them a moment later: asked for now, before one listens.
  window.speechSynthesis?.getVoices();
  const ownVoices = () => (blue?.here && ttsLang() === 'he' ? blue.voices : []);
  // The voice chosen - or, in a chapter with no recording, the one whose recording was heard in the chapter before it.
  function ownVoice() {
    if (tts.failed) return undefined;   // it did not load: the device's voice, until one is chosen again
    const all = ownVoices();
    return (!tts.device && all.find((v) => v.name === tts.narrator)) || all.find((v) => v.voiceURI === store.get('epv.voice'));
  }
  function ttsVoice() {
    const voices = ttsVoices();
    const chosen = ownVoice() || voices.find((v) => v.voiceURI === store.get('epv.voice'));
    if (chosen) return chosen;
    const defaults = voices.filter((v) => v.default);
    if (defaults.length === 1) return defaults[0];   // the device's own choice. Safari says it of every voice
    const natural = (v) => !voiceIs(MACHINES, v);
    return defaults.find(natural) || voices.find(natural) || voices[0] || null;
  }
  // Silence, whichever of them is speaking: the voice may have been changed in between.
  function hush() {
    const device = window.speechSynthesis;
    device?.cancel();
    if (device?.paused) device.resume();
    blue?.cancel();
  }
  // The paragraphs of a chapter, shown or not, with words or not: a recording's times count them (book.js), so the list
  // may not depend on the device, the look or the mode.
  const paragraphsOf = (doc) => [...doc.body.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, dd, dt, td, th, figcaption, pre, div')]
    .filter((el) => epvEdit.paragraphOf(el) === el);
  // those that are shown and have words
  function speakable(doc, discreet = state.discreet) {
    return paragraphsOf(doc).filter((el) => el.getClientRects().length && el.textContent.trim()
      && !(discreet && el.closest(HEADS)));   // a heading hidden in private is not read aloud either
  }
  // its text, without note numbers, and where each piece of it is, for lighting the word being read
  function speechOf(el) {
    const parts = [];
    let text = '';
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement.closest('sup, a') && n.parentElement.closest('a') && isNoteRef(n.parentElement.closest('a'))
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      parts.push({ node: n, start: text.length });
      text += n.data;
    }
    return { text, parts };
  }
  // What a chapter says, for recording it: its file, how many paragraphs it has, and the text of each one that is read
  // aloud. (record.js: only in the Mac app)
  if (window.epvRecord) {
    epvRecord.textOf = (doc, file = state.book.sections[state.docs.get(doc)].id) => {
      const all = paragraphsOf(doc);
      return { file, count: all.length, paragraphs: speakable(doc, false).map((el) => ({ n: all.indexOf(el), text: speechOf(el).text })) };
    };
    // the same of a chapter that is not shown: laid out apart from the page, in the look of the book, for what the book hides
    epvRecord.read = async (book, index) => {
      const section = book.sections[index];
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', foliate.frameSandbox);
      frame.inert = true;
      frame.style.cssText = 'position: fixed; left: 0; top: 0; width: 600px; height: 800px; border: 0; visibility: hidden; z-index: -1;';
      try {
        const src = await section.load();
        if (!src) return { file: section.id, count: 0, paragraphs: [] };
        document.body.append(frame);
        const doc = await foliate.fillFrame(frame, src);   // as on the page: without the book's scripts
        const look = doc.createElement('style');
        look.textContent = bookCss();
        (doc.head || doc.documentElement).append(look);
        return epvRecord.textOf(doc, section.id);
      } finally {
        frame.remove();
        section.unload?.();
      }
    };
  }
  function ttsMark(el) {
    tts.word = null;
    tts.doc?.querySelectorAll('[data-epv-speaking]').forEach((x) => x.removeAttribute('data-epv-speaking'));
    try { tts.doc?.defaultView.CSS.highlights.delete('epv-word'); } catch (e) { /* no highlights */ }
    if (el) el.setAttribute('data-epv-speaking', '');
  }
  const openDoc = (doc) => !!state.view?.renderer.getContents().some((c) => c.doc === doc);
  // A chapter lives in one long frame. Compare the place read with the visible spread (or scrolling viewport):
  // its first line, or with any, one line of it.
  function ttsShown(range, any) {
    if (!openDoc(tts.doc)) return false;   // another chapter is open
    const { renderer } = state.view;
    const frame = tts.doc.defaultView?.frameElement;
    const rects = [...range.getClientRects()].filter((r) => r.width && r.height);
    if (!frame || !renderer.size || !rects.length) return true;   // nothing to compare: the page stays
    const origin = frame.getBoundingClientRect();
    const bounds = renderer.getBoundingClientRect();
    let inside;
    if (renderer.scrollProp === 'scrollLeft') {
      // On wide screens the outer margins can be wider than a column. They clip the next page.
      const left = bounds.left + (bounds.width - renderer.size) / 2;
      inside = (r) => {
        const x = origin.left + r.left + r.width / 2;
        return x >= left && x < left + renderer.size;
      };
    } else {
      const bottom = Math.min(bounds.bottom, $('viewHost').getBoundingClientRect().bottom,
        foot.classList.contains('up') ? foot.getBoundingClientRect().top : Infinity);
      inside = (r) => origin.top + r.top >= bounds.top - 1 && origin.top + r.bottom <= bottom + 1;
    }
    return any ? rects.some(inside) : inside(rects[0]);
  }
  // Let the paginator find the right page in either direction. No move per word. Once the reader has turned
  // away, nothing moves until the place read is in view again.
  function ttsFollow(range) {
    if (!state.view || state.view.isFixedLayout) return;
    const shown = ttsShown(range);
    if (tts.away) {
      if (shown) { tts.away = false; renderAway(); }
    } else if (!shown) state.view.renderer.scrollToAnchor(range);
  }
  // The word read or, from a voice that reports no words, the paragraph.
  function ttsPlace() {
    if (tts.word || !tts.blocks[tts.i]) return tts.word;
    const r = tts.doc.createRange();
    r.selectNodeContents(tts.blocks[tts.i]);
    return r;
  }
  // The book moved, by the reader or by the voice: is the place read still in view?
  function ttsMoved(settled = true) {
    if (!tts.on || tts.waitNext || tts.pending || state.view.isFixedLayout) return;
    const again = !openDoc(tts.doc) && state.view.renderer.getContents().find((c) => state.docs.get(c.doc) === tts.section);
    if (again) ttsRebind(again.doc);
    const place = ttsPlace();
    if (!place) return;
    tts.away = !ttsShown(place, !tts.word);
    if (settled) renderAway();
  }
  // The chapter read is open again, as a new document: its paragraphs and words anew, at the same place.
  function ttsRebind(doc) {
    tts.doc = doc;
    tts.blocks = speakable(doc);
    if (!tts.blocks[tts.i]) return;
    tts.speech = speechOf(tts.blocks[tts.i]);
    ttsMark(tts.blocks[tts.i]);
    const { track } = tts;
    for (const cue of track?.cues || []) if (cue.id) cue.el = doc.getElementById(cue.id);
    if (track?.current && !tts.device) {
      const cue = track.current;
      track.current = null;
      showCue(track, cue);
    } else if (tts.offset) ttsWord(tts.speech, tts.offset);
  }
  function ttsReturn() {
    if (!tts.on || !tts.away || tts.waitNext || tts.pending) return;
    const { renderer } = state.view;
    if (openDoc(tts.doc)) renderer.scrollToAnchor(ttsPlace());
    else renderer.goTo({ index: tts.section, anchor: (doc) => { if (doc !== tts.doc) ttsRebind(doc); return ttsPlace() || 0; } });
  }
  function renderAway() {
    const back = $('ttsBack');
    if (!tts.away && document.activeElement === back) $('ttsPause').focus({ preventScroll: true });
    back.hidden = !tts.away;
  }
  // a word of a paragraph, by its place in the paragraph's text; with no length, to the next space
  function wordRange(speech, index, length) {
    if (!tts.doc || index < 0 || index >= speech.text.length) return null;
    const at = (k) => {
      for (let p = speech.parts.length - 1; p >= 0; p--) {
        if (speech.parts[p].start <= k) return [speech.parts[p].node, Math.min(k - speech.parts[p].start, speech.parts[p].node.length)];
      }
      return null;
    };
    const from = at(index);
    let len = length;
    if (!len) len = (/^\S+/.exec(speech.text.slice(index)) || [''])[0].length;
    const to = at(index + len);
    if (!from || !to || !len) return null;
    const r = from[0].ownerDocument.createRange();
    r.setStart(...from);
    r.setEnd(...to);
    return r;
  }
  function ttsWord(speech, index, length) {
    const r = wordRange(speech, index, length);
    if (!r) return;
    tts.offset = index;
    ttsHighlight(r);
  }
  function ttsHighlight(r) {
    const win = tts.doc.defaultView;   // none while another chapter is open
    tts.word = r;
    keepHeard();
    if (win?.CSS?.highlights && win.Highlight) win.CSS.highlights.set('epv-word', new win.Highlight(r));
    ttsFollow(r);
  }
  // ---------- going on with the listening ----------
  // Where the listening stopped is kept with the book, apart from the page: with the phone locked the voice goes on and
  // the page may not. A few seconds before it are heard again, so that the listener finds the thread.
  const BACK = 5;          // seconds
  const SHORT_PAUSE = 3;   // seconds: after a shorter one the voice goes on from where it is
  const PACE = 13;         // letters a second, for a voice that has no clock
  const heardKey = () => 'epv.heard:' + state.bookId;
  let heardAt = 0, placeSeen = '', bookOpened = false;
  function keepHeard(now) {
    if (!tts.on || tts.waitNext || tts.pending || !state.view || (!now && Date.now() - heardAt < 3000)) return;
    const place = ttsPlace();
    if (!place) return;
    heardAt = Date.now();
    try { store.set(heardKey(), JSON.stringify({ cfi: state.view.getCFI(tts.section, place) })); } catch (e) { /* not placed */ }
  }
  const heard = () => { try { return JSON.parse(store.get(heardKey())); } catch (e) { return null; } };
  // Pages were turned by eye since: the listening begins from the page, unless the place it stopped at is on it.
  function leaveHeard() {
    const kept = heard();
    if (kept?.cfi && !kept.left) store.set(heardKey(), JSON.stringify({ ...kept, left: true }));
  }
  function heardSpot() {
    const kept = state.view && !state.book?.pdf && heard();
    if (!kept?.cfi) return null;
    try {
      const spot = { cfi: kept.cfi, ...state.view.resolveCFI(kept.cfi) };
      if (!state.book.sections[spot.index]) return null;
      if (!kept.left) return spot;
      const open = state.view.renderer.getContents().find((c) => state.docs.get(c.doc) === spot.index);
      const at = open && spot.anchor(open.doc);
      return at && state.view.lastLocation?.range?.comparePoint(at.startContainer, at.startOffset) === 0 ? spot : null;
    } catch (e) { return null; }   // the book was changed since
  }
  // The word to go on from: the last start of a sentence among the seconds before, or simply the word of BACK seconds before.
  const opensSentence = (text, at) => !at || /[.!?:;…][^\p{L}\p{N}]*$/u.test(text.slice(0, at));
  function earlier(cues, cue) {
    const opens = (c) => opensSentence(speechOf(tts.blocks[c.i]).text, c.offset);
    return cues.filter((c) => c.start >= cue.start - BACK * 2 && c.start <= cue.start - BACK / 2).findLast(opens)
      || cues.find((c) => c.start >= cue.start - BACK) || cue;
  }
  // the same for a voice with no clock: the words up to this one, by the pace of a voice
  function earlierWord(i, offset) {
    const cues = [];
    let start = 0;
    for (let k = Math.max(0, i - 3); k <= i; k++) {
      const { text } = speechOf(tts.blocks[k]);
      for (const m of text.matchAll(/\S+/g)) {
        if (k === i && m.index > offset) break;
        cues.push({ i: k, offset: m.index, start: start + m.index / PACE });
      }
      start += text.length / PACE + 0.6;
    }
    return cues.length ? earlier(cues, cues.at(-1)) : { i, offset };
  }
  const longPause = () => Date.now() - tts.pausedAt > SHORT_PAUSE * 1000;
  // in a recording: moves its clock back, playing or not
  function trackBack(track) {
    const { audio, cues, current } = track;
    if (!current) return;
    if (audio.currentTime - current.start > BACK * 2) { audio.currentTime -= BACK; return; }   // a long piece with no words
    const cue = earlier(cues, current);
    track.current = null;
    showCue(track, cue);
    audio.currentTime = cue.start;
  }
  // The button: on from where the listening stopped, or from the page.
  let going = false;
  async function ttsGo() {
    const spot = heardSpot();
    if (!spot) { ttsStart(); return; }
    if (going) return;
    const { view } = state;
    const open = () => view.renderer.getContents().find((c) => state.docs.get(c.doc) === spot.index);
    if (!open()) {
      going = true;   // another chapter: it opens after the tap
      unlock();
      try { await view.goTo(spot.cfi); } catch (e) { /* below */ } finally { going = false; }
      if (state.view !== view || tts.on) { stayAwake(); return; }
    }
    const at = open() && spot.anchor(open().doc);
    ttsStart(null, at);
  }
  function renderListen() {
    if (tts.on) return;
    const on = !!heardSpot();
    $('listenText').textContent = on ? T('המשך ההקראה') : T('הקראה');
    $('btnTts').title = on ? T('המשך ההקראה מהמקום שבו נעצרה') : T('הקראה');
  }
  // ---------- a phone that is locked ----------
  // Safari lets in only the sound that a tap began, and later chapters begin by themselves: in the tap, every maker of
  // sound that this book may need. (load() in a tap counts for a player, and an empty text for the device's voice.)
  function unlock() {
    const recorded = !state.discreet && (state.recordings.length || state.book.sections.some((sec) => sec.mediaOverlay));
    if (recorded) trackPlayer();
    if ((recorded || going) && !ownVoice()) window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
    silent ||= silentPlayer();
    if (!silent.src) silent.src = silence();
    playSilence();
  }
  // A locked phone puts a page to sleep when no player of its own is playing, and the device's voice is not one: a
  // silent sound plays under it, and between two chapters. It is also what the lock screen's controls belong to.
  let silent = null, silentAt = 0, alone = false;
  function silence() {
    const rate = 8000, length = rate * 30;
    const wav = new Uint8Array(44 + length).fill(128);   // 8 bits a sample: 128 is silence
    const head = new DataView(wav.buffer);
    const put = (at, text) => [...text].forEach((c, k) => { wav[at + k] = c.charCodeAt(0); });
    put(0, 'RIFF'); head.setUint32(4, 36 + length, true); put(8, 'WAVEfmt '); head.setUint32(16, 16, true);
    head.setUint16(20, 1, true); head.setUint16(22, 1, true); head.setUint32(24, rate, true); head.setUint32(28, rate, true);
    head.setUint16(32, 1, true); head.setUint16(34, 8, true); put(36, 'data'); head.setUint32(40, length, true);
    return URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  }
  function silentPlayer() {
    const player = document.createElement('audio');
    player.loop = true;
    // stopped or resumed from outside the reader: a call, a headset taken off
    player.addEventListener('pause', () => {
      // (some versions of iOS stop a page's players when its voice begins to speak: that is not a pause)
      if (player.paused && !tts.paused && needsSilence() && Date.now() - tts.askedAt > 1000) ttsPause();
    });
    player.addEventListener('playing', () => { if (tts.on && tts.paused && !player.paused) ttsPause(); });
    return player;
  }
  function needsSilence() {
    if (!tts.on || tts.paused || (blue && synth() === blue)) return false;   // blue.js has a player of its own
    const { track } = tts;
    return !track || tts.device || !track.started || !track.cues || (track.closing && !alone);
  }
  function playSilence() {
    silentAt = Date.now();
    silent.play().catch(() => { /* not let in: the voice is heard all the same */ });
  }
  function stayAwake() {
    if (!silent) return;
    if (!needsSilence()) silent.pause();
    else if (silent.paused) playSilence();
    if (tts.on || !silent.src) return;
    URL.revokeObjectURL(silent.src);
    silent.removeAttribute('src');   // and the lock screen lets go of it
    silent.load();
  }
  // ---------- the time heard, and skipping in it ----------
  const GAP = 0.6;   // seconds between two paragraphs
  const rateNow = () => Number(store.get('epv.rate')) || 1;
  const skipNow = () => Number(store.get('epv.skip')) || 15;
  // A voice has no clock: its place in the chapter in seconds, by the letters - at the pace it was heard to have (ttsSpeak).
  function voiceClock() {
    if (tts.clock?.blocks !== tts.blocks) {
      let all = 0;
      const letters = tts.blocks.map((el) => { const before = all; all += speechOf(el).text.length; return before; });
      tts.clock = { blocks: tts.blocks, letters, all };
    }
    const { letters, all } = tts.clock;
    const pace = tts.pace || PACE * rateNow();
    return { pace, start: (k) => letters[k] / pace + k * GAP, duration: all / pace + letters.length * GAP };
  }
  function heardTime() {
    if (tts.track && !tts.device) {
      const { audio } = tts.track;
      return { position: audio.currentTime, duration: audio.duration, rate: audio.playbackRate };
    }
    if (tts.waitNext || !tts.speech || !tts.blocks[tts.i]) return null;
    const { pace, start, duration } = voiceClock();
    const since = tts.saidAt ? ((tts.paused ? tts.pausedAt : Date.now()) - tts.saidAt) / 1000 : 0;   // since the last word it told of
    const left = (tts.speech.text.length - tts.offset) / pace;
    return { position: start(tts.i) + tts.offset / pace + Math.min(left, Math.max(0, since)), duration, rate: 1 };
  }
  // Forward past the chapter's end is the next chapter; back stops at its beginning. A pause stays a pause.
  function ttsSkip(seconds) {
    const now = tts.on && !tts.waitNext && !tts.pending && heardTime();
    if (now) ttsSeek(now.position + seconds, seconds < 0);
  }
  function ttsSeek(to, back) {
    if (!tts.on || tts.waitNext || tts.pending || !Number.isFinite(to)) return;
    tts.pausedAt = Infinity;   // a place that was chosen: nothing before it is heard again
    if (tts.track && !tts.device) {
      const { track } = tts;
      if (to >= track.cues.at(-1).end) { ttsChapterEnd(); return; }
      const cue = track.cues.findLast((c) => c.start <= to) || track.cues[0];
      track.current = null;
      // a word from its beginning; a long piece whose words have no times, from the middle of it
      seekTrack(track, cue, to - cue.start > 2 && !(back && to >= cue.end) ? to : cue.start);
    } else {
      const { pace, start } = voiceClock();
      let i = Math.max(0, tts.blocks.findLastIndex((el, k) => start(k) <= to));
      const { text } = speechOf(tts.blocks[i]);
      const letter = (to - start(i)) * pace;
      let offset = 0;
      if (letter >= text.length) i++;   // between two paragraphs, or after the last one
      else for (const m of text.matchAll(/\S+/g)) if (m.index <= letter) offset = m.index;
      tts.utter = null;
      hush();
      ttsSpeak(i, offset);
    }
    ttsReturn();   // asked for another place: to it
  }
  // The lock screen, a headset and a car's buttons: what is heard, where in it, and moving in it - in every voice.
  const media = navigator.mediaSession;
  let mediaTold = 'null';
  function tellMedia() {
    if (!media) return;
    const now = tts.on && heardTime();
    try {
      media.playbackState = !tts.on ? 'none' : tts.paused ? 'paused' : 'playing';
      if (now && now.duration > 0 && Number.isFinite(now.duration)) {
        media.setPositionState({ duration: now.duration, position: Math.min(Math.max(0, now.position), now.duration), playbackRate: now.rate || 1 });
      } else media.setPositionState();
    } catch (e) { /* not known here */ }
    if (!window.MediaMetadata) return;
    const about = !tts.on ? null : state.discreet ? { title: NEUTRAL_TITLE }
      : { title: tts.chapter || shownTitle(), artist: shownTitle(), artwork: $('cover').hidden ? [] : [{ src: $('cover').src }] };
    const told = JSON.stringify(about);
    if (told === mediaTold) return;
    mediaTold = told;
    media.metadata = about && new MediaMetadata(about);
  }
  // the chapter's name, as under the page - when the page is the one being read
  function nameChapter() {
    if (state.view?.lastLocation?.section?.current === tts.section) tts.chapter = $('chapter').textContent;
  }
  if (media) {
    for (const [action, act] of [['play', () => tts.paused && ttsPause()], ['pause', () => !tts.paused && ttsPause()],
      ['seekbackward', (d) => ttsSkip(-(d.seekOffset || skipNow()))], ['seekforward', (d) => ttsSkip(d.seekOffset || skipNow())],
      ['seekto', (d) => ttsSeek(d.seekTime)],
      // a headset's and a steering wheel's arrows: the same skip, always as long (a paragraph may be of any length)
      ['previoustrack', () => ttsSkip(-skipNow())], ['nexttrack', () => ttsSkip(skipNow())]]) {
      try { media.setActionHandler(action, (d) => { if (tts.on) act(d); }); } catch (e) { /* not known here */ }
    }
  }
  // EPUB 3 Media Overlays. A continuous track for this chapter, with a text ID per clip.
  // Read only manifest files from the open publication. Never give a book-supplied URL to Audio.
  function clipTime(value) {
    if (!value || !/^(?:\d+:){0,2}\d+(?:\.\d+)?(?:ms|s)?$/.test(value)) return NaN;
    return value.replace(/m?s$/, '').split(':').reduce((n, part) => n * 60 + Number(part), 0)
      / (value.endsWith('ms') ? 1000 : 1);
  }
  // Whose recordings of a chapter the book has. The first is the chapter's own media overlay, the one any reader of
  // EPUB 3 plays. A chapter may have only one, so every other voice is a file of times in the same form, listed as
  // plain XML. The book's details say whose each is (media:narrator), a man's or a woman's (voice:gender) and which
  // chapter it reads (voice:of).
  // And a recording made by the Mac app, which is beside the book and not part of it (book.js: recordingsOf).
  function narrators(section) {
    const all = [...overlays(section), ...state.recordings.filter((v) => v.chapters.has(section?.id))
      .map((v) => ({ name: v.name, gender: v.gender, ...v.chapters.get(section.id) }))];
    return all.filter((v, i) => !i || (v.name && all.findIndex((o) => o.name === v.name) === i));
  }
  function overlays(section) {
    const own = section?.mediaOverlay;
    if (!own) return [];
    const { resources } = state.book;
    const metas = [...resources.opf.getElementsByTagNameNS('*', 'meta')];
    const about = (id, property) => metas.find((m) => m.getAttribute('refines') === '#' + id
      && m.getAttribute('property') === property)?.textContent.trim() || '';
    const chapter = resources.getItemByHref(section.id)?.id;
    const others = metas.filter((m) => m.getAttribute('property') === 'voice:of' && m.textContent.trim() === chapter)
      .map((m) => resources.getItemByID((m.getAttribute('refines') || '').slice(1)));
    return [own, ...others].filter((item, i, all) => item && all.indexOf(item) === i)
      .map((item) => ({ href: item.href, name: about(item.id, 'media:narrator'), gender: about(item.id, 'voice:gender') }));
  }
  // the voice chosen, in every book that has it; else the book's first
  function narrator(section) {
    const all = narrators(section);
    return all.find((v) => v.name && v.name === store.get('epv.narrator')) || all[0];
  }
  // A cue is a stretch of the sound: { i: the paragraph, start, end, offset: its place in the paragraph's text }, and what
  // to mark - el, an element of its own, or length, a word by its place; with neither, the paragraph alone.
  async function readTrack(section, doc, blocks) {
    const { ahead } = tts;
    tts.ahead = null;
    const tape = (state.book.sections[ahead?.index] === section && await ahead.tape) || await readTape(section);
    const cues = tape?.match(doc, blocks);
    const blob = cues?.length && await tape.sound();
    return blob?.size ? { cues, blob, name: tape.name } : null;
  }
  // What a recording says by itself, before the chapter's page is open: { name, start: where the words begin in the
  // sound, sound(): the file, match(doc, blocks): its cues for the page - or null, when they are not that page's words }.
  async function readTape(section) {
    const voice = narrator(section);
    const tape = await (voice.times ? recordedTape(voice) : overlayTape(section, voice));
    if (!tape) return null;
    const { sound } = tape;
    let blob;
    return { ...tape, name: voice.name, sound: () => (blob ??= sound()) };
  }
  // The chapter may have been edited since. A paragraph whose text is not the one recorded is marked as a whole, and one
  // that is not shown here is passed over in the sound too (followTrack). With another number of paragraphs, nothing
  // says which is which: no recording.
  async function recordedTape({ sound, times }) {
    const { source } = state;
    const said = await epvBook.timesOf(source, times);
    if (!said) return null;
    const match = (doc, blocks) => {
      const all = paragraphsOf(doc);
      if (said.paragraphs !== all.length) return null;
      const indices = new Map(blocks.map((el, i) => [el, i]));
      const starts = said.read.flatMap((p) => p.words.map((w) => w[2]));
      const cues = [];
      let k = 0;
      for (const { n, mark, words } of said.read) {
        const i = indices.get(all[n]);
        const { text } = speechOf(all[n]);
        const same = epvBook.markOf(text) === mark && words.every(([at, length]) => at + length <= text.length);
        const mine = same ? words : [[0, 0, words[0][2]]];
        const after = starts[k + words.length] ?? said.end;
        if (i != null) {
          mine.forEach(([offset, length, start], w) => {
            const end = mine[w + 1]?.[2] ?? after;
            if (end > start) cues.push({ i, start, end, offset, length });
          });
        }
        k += words.length;
      }
      return cues;
    };
    return { start: said.read[0].words[0][2], match, sound: () => source.loadBlob(sound, 'audio/mp4') };
  }
  async function overlayTape(section, { href: file }) {
    const { source, book } = state;
    if (!source.has(file)) return null;
    const base = new URL(file, 'https://epub.invalid/');
    const local = (el) => {
      const src = el?.getAttribute('src');
      if (!src || /^(?:[a-z][a-z\d+.-]*:|[\/\\])/i.test(src)) return null;
      const url = new URL(src, base);
      return url.origin === 'https://epub.invalid' ? decodeURI(url.pathname.slice(1)) + decodeURIComponent(url.hash) : null;
    };
    const xml = new DOMParser().parseFromString(await source.loadText(file), 'application/xml');
    const clips = [];
    let path;
    for (const par of xml.getElementsByTagNameNS('*', 'par')) {
      const text = local(par.getElementsByTagNameNS('*', 'text')[0]);
      const clip = par.getElementsByTagNameNS('*', 'audio')[0];
      const src = local(clip);
      if (!text?.startsWith(section.id + '#') || !src || (path && path !== src)) return null;
      path = src;
      const start = clipTime(clip.getAttribute('clipBegin') || '0');
      const end = clipTime(clip.getAttribute('clipEnd'));
      const prev = clips.at(-1);
      if (!(end > start) || !Number.isFinite(end) || (prev && (Math.abs(prev.end - start) > 0.002 || start <= prev.start))) return null;
      clips.push({ id: text.slice(section.id.length + 1), start, end });
    }
    const item = clips.length && book.resources.getItemByHref(path);
    if (!item?.mediaType?.startsWith('audio/') || !source.has(path)) return null;
    const match = (doc, blocks) => {
      const indices = new Map(blocks.map((el, i) => [el, i]));
      const cues = [];
      let offsets;
      for (const { id, start, end } of clips) {
        const el = doc.getElementById(id);
        const block = epvEdit.paragraphOf(el);
        const i = indices.get(block);
        const prev = cues.at(-1);
        if (i == null || prev?.i > i) return null;
        if (prev?.i !== i) offsets = new Map(speechOf(block).parts.map(p => [p.node, p.start]));
        const first = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
        if (!offsets.has(first)) return null;
        cues.push({ id: el.id, el, i, start, end, offset: offsets.get(first) });
      }
      return cues;
    };
    return { start: clips[0].start, match, sound: () => source.loadBlob(path, item.mediaType) };
  }
  // ---------- from one chapter to the next, with no silence between ----------
  // The next chapter's recording is read while the end of this one is heard, and its sound begins as this one ends; the
  // page opens under it, and the words are found then (readChapter). A locked phone lets a page that fell silent sleep.
  const AHEAD = 90;     // seconds before the end
  const CLOSING = 10;
  const nextChapter = () => state.book.sections.findIndex((sec, k) => k > tts.section && sec.linear !== 'no');
  function readAhead() {
    const index = nextChapter();
    if (index < 0 || tts.ahead?.index === index || tts.sleep === 'chapter' || state.discreet) return;
    const ahead = tts.ahead = { index, tape: null, ready: null };
    const section = state.book.sections[index];
    if (!narrators(section).length) return;
    ahead.tape = readTape(section).then(async (tape) => {
      const blob = await tape?.sound();
      if (blob?.size) ahead.ready = { ...tape, blob };
      return tape;
    }).catch(() => null);
    ahead.tape.then(() => { if (tts.ahead === ahead && tts.waitNext) soundAhead(); });   // the chapter ended before it was read
  }
  function soundAhead() {
    const { ahead } = tts;
    if (!ahead?.ready || tts.track || tts.device) return;
    tts.ahead = null;
    const track = { ...ahead.ready, index: ahead.index };
    attachTrack(track);
    track.audio.currentTime = track.start;
    if (!tts.paused) playTrack(track);
  }
  // more: the next sound is put in the player at once, and the player is not emptied in between
  function releaseTrack(more) {
    const track = tts.track;
    tts.track = null;
    if (!track) return;
    clearTimeout(track.timer);
    URL.revokeObjectURL(track.url);
    if (more) return;
    track.audio.pause();
    track.audio.removeAttribute('src');
    track.audio.load();
  }
  // One player for all the chapters. Safari on a phone lets a page start sound by itself only in a player that a
  // tap has used, and load() inside the tap (ttsStart) counts: a new player per chapter would ask for a tap each time.
  function trackPlayer() {
    if (tts.audio) return tts.audio;
    const audio = tts.audio = new Audio();
    audio.load();
    audio.addEventListener('playing', () => {
      if (!tts.track || audio.paused) return;
      if (tts.device) { audio.pause(); return; }   // the device's voice is the one reading
      tts.track.started = true;
      stayAwake();
      if (!tts.paused) return;
      tts.paused = false;   // resumed from outside the reader: a headset, a media key, the lock screen
      if (longPause()) trackBack(tts.track);
      renderTts();
    });
    for (const event of ['playing', 'timeupdate', 'seeked', 'ratechange']) {
      audio.addEventListener(event, () => { if (tts.track) followTrack(tts.track); });
    }
    for (const event of ['playing', 'seeked', 'ratechange', 'durationchange']) audio.addEventListener(event, tellMedia);
    audio.onpause = () => {
      // An interruption outside the reader can also pause playback.
      if (!tts.track?.started || tts.device || tts.paused || !audio.paused || audio.ended) return;
      // The silence began under the chapter's end, and this player gave way to it: here only one may play at a time.
      if (tts.track.closing && !alone && Date.now() - silentAt < 1000) {
        alone = true;
        stayAwake();
        playTrack(tts.track);
        return;
      }
      tts.paused = true;
      tts.pausedAt = Date.now();
      keepHeard(true);
      renderTts();
    };
    audio.onended = () => {
      if (!tts.track?.cues || tts.device || audio.ended === false) return;   // its page is not open yet, or it is the sound before it that ended
      ttsChapterEnd();
    };
    audio.onerror = () => {
      if (!tts.track) return;
      releaseTrack();
      if (tts.waitNext) return;   // the chapter is read again when its page is open
      if (!tts.device && !synth()) {
        ttsStop();
        toast(T('אי אפשר לנגן את השמע שבספר. בדקו את קובץ הספר.'), 'error');
        return;
      }
      renderTts();
      if (!tts.device) ttsSpeak(tts.i, tts.offset);
      toast(T('השמע שבפרק לא זמין. ההקראה תשתמש בקול המכשיר.'));
    };
    return audio;
  }
  function attachTrack(track) {
    tts.track = track;
    track.audio = trackPlayer();
    track.audio.src = track.url = URL.createObjectURL(track.blob);
    track.audio.playbackRate = rateNow();   // after src: a new source resets it
    tellMedia();
  }
  function showCue(track, cue) {
    if (track.current === cue) return;
    if (tts.i !== cue.i || !track.current) {
      ttsMark(tts.blocks[cue.i]);
      tts.speech = speechOf(tts.blocks[cue.i]);
    }
    track.current = cue;
    tts.i = cue.i;
    tts.offset = cue.offset;
    if (!cue.el) {
      if (cue.length) ttsWord(tts.speech, cue.offset, cue.length);
      else ttsFollow(ttsPlace());
      return;
    }
    const range = tts.doc.createRange();
    range.selectNodeContents(cue.el);
    ttsHighlight(range);
  }
  function cueAt(cues, time) {
    let lo = 0, hi = cues.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= time) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  // The audio clock is authoritative, even after a seek, speed change or a suspended tab.
  // A timer at the next boundary avoids polling every frame or restarting audio per word.
  function followTrack(track) {
    if (tts.track !== track || !track.cues || tts.device || tts.paused) return;
    clearTimeout(track.timer);
    const { audio, cues } = track;
    if (audio.paused || audio.seeking || !audio.readyState) return;
    const time = audio.currentTime;
    const left = (cues.at(-1).end - time) / audio.playbackRate;
    if (left <= 0) { ttsChapterEnd(); return; }
    if (left < AHEAD) readAhead();
    if (track.closing !== left < CLOSING) {
      track.closing = left < CLOSING;
      stayAwake();
    }
    const lo = cueAt(cues, time);
    const cue = cues[lo];
    // what is not shown in this chapter is not heard either
    if (time >= cue.end && cues[lo + 1].start - cue.end > 0.05) { audio.currentTime = cues[lo + 1].start; return; }
    showCue(track, cue);
    track.timer = setTimeout(() => followTrack(track), Math.max(20, (cue.end - time) * 1000 / audio.playbackRate));
  }
  function playTrack(track) {
    track.audio.play().catch((e) => {
      if (tts.track !== track || tts.paused || tts.device || e.name === 'AbortError') return;
      tts.paused = true;
      tts.pausedAt = Infinity;   // nothing was heard yet
      renderTts();
      toast(T('השמע לא התחיל. לחצו על ״המשך״ כדי לנסות שוב.'), 'error');
    });
  }
  function seekTrack(track, cue, time = cue.start) {
    showCue(track, cue);
    track.audio.currentTime = time;
    if (!tts.paused && track.audio.paused) playTrack(track);
  }
  function ttsChapterEnd() {
    keepHeard(true);
    ttsMark(null);
    if (tts.sleep === 'chapter') { ttsStop(); toast(T('שעון השינה עצר את ההקראה בסוף הפרק')); return; }
    const next = nextChapter();
    if (next < 0) { store.set(heardKey(), null); ttsStop(); toast(T('ההקראה הגיעה לסוף הספר')); return; }
    const more = !!tts.track && !tts.device && !!tts.ahead?.ready && tts.ahead.index === next;
    releaseTrack(more);
    stayAwake();
    if (more) soundAhead();
    const here = state.view.renderer.getContents().find((c) => state.docs.get(c.doc) === next);
    if (here) { beginChapter(here.doc); return; }   // the reader went ahead to it: no load to wait for
    tts.away = false;
    renderAway();
    tts.waitNext = true;
    tellMedia();
    openChapter(next);
  }
  // It begins when it is there (onLoad). The paginator takes no jump while a page turns, and says nothing of it - the
  // chapter's last page, turned by hand as the voice comes to its end: so it is asked again.
  async function openChapter(index) {
    const { view } = state;
    const opening = tts.opening = {};
    for (let tries = 0; tries < 20; tries++) {
      await view.goTo(index);
      await new Promise((done) => { setTimeout(done, 300); });
      if (!tts.waitNext || tts.opening !== opening || state.view !== view) return;
    }
    ttsStop();
    toast(T('הפרק הבא לא נפתח, וההקראה נעצרה.'), 'error');
  }
  function ttsSpeak(i, offset = 0) {
    const s = synth();
    if (!tts.on || !s) return;
    if (i >= tts.blocks.length) { ttsChapterEnd(); return; }
    tts.i = Math.max(0, i);
    tts.offset = offset;
    tts.saidAt = 0;
    const el = tts.blocks[tts.i];
    const speech = tts.speech = speechOf(el);
    ttsMark(el);
    keepHeard(true);
    if (offset) ttsWord(speech, offset);
    else if (tts.away) ttsFollow(ttsPlace());
    else state.view?.renderer?.scrollToAnchor?.(ttsPlace());
    tellMedia();
    if (tts.paused) return;
    const voice = ttsVoice();
    const own = s === blue;
    tts.unnamed = !voice;
    const u = new (own ? blue.Utterance : SpeechSynthesisUtterance)(speech.text.slice(offset));
    try { if (voice) u.voice = voice; } catch (e) { /* not one of the browser's voices */ }
    u.lang = voice?.lang || [].concat(state.book?.metadata?.language || [])[0] || epvLang.locale;
    u.rate = rateNow();
    let began = 0;
    tts.whole = true;
    u.addEventListener('start', () => {
      if (tts.utter !== u || tts.paused) return;
      began = tts.saidAt = Date.now();
      tellMedia();
    });
    u.addEventListener('boundary', (e) => {
      if (tts.utter !== u || tts.paused || e.name === 'sentence') return;
      ttsWord(tts.speech, offset + e.charIndex, e.charLength);
      tts.saidAt = Date.now();
    });
    u.addEventListener('end', () => {
      if (tts.utter !== u) return;
      tts.utter = null;
      // its pace, from a paragraph that was heard whole: for skipping some seconds (voiceClock)
      const pace = began && tts.whole && u.text.length > 40 ? u.text.length / ((Date.now() - began) / 1000) : 0;
      if (pace > 4 && pace < 60) tts.pace = tts.pace ? (tts.pace * 2 + pace) / 3 : pace;
      if (!tts.paused) ttsSpeak(tts.i + 1);
    });
    // Some engines cancel the utterance on pause. Resume from the last word they reported.
    u.addEventListener('error', () => {
      if (tts.utter !== u) return;
      if (tts.paused || own) tts.utter = null;
      if (!own) return;
      tts.failed = true;
      toast(T('הקול של {name} לא נטען. ההקראה ממשיכה בקול המכשיר. אפשר לבחור בו שוב ברשימת הקולות.', { name: voice.name }), 'error');
      renderTts();
      if (!tts.paused) ttsSpeak(tts.i, tts.offset);
    });
    tts.utter = u;
    tts.askedAt = Date.now();
    stayAwake();
    s.speak(u);
    if (!own) return;
    tellLoading();
    // The next paragraphs are made while this one is heard: a few when they are short.
    const ahead = [];
    for (let k = tts.i + 1, length = 0; k < tts.blocks.length && ahead.length < 5 && length < 400; k++) {
      ahead.push(speechOf(tts.blocks[k]).text);
      length += ahead.at(-1).length;
    }
    blue.prepare(ahead, voice);
  }
  // The first words wait some seconds for the voice itself, and then it stays loaded while one listens.
  function tellLoading() {
    if (tts.on && tts.utter instanceof blue.Utterance && blue.state === 'loading') toast(T('טוען את הקול של {name}…', { name: tts.utter.voice.name }), 'wait');
    else toastOff();
  }
  // the sleep timer: after some minutes, or at the end of the chapter, the reading stops
  let sleepTimer = 0;
  function setSleep(value) {
    clearTimeout(sleepTimer);
    tts.sleep = value || '';
    if (/^\d+$/.test(tts.sleep)) sleepTimer = setTimeout(() => { ttsStop(); toast(T('שעון השינה עצר את ההקראה')); }, Number(tts.sleep) * 60000);
  }
  // from a paragraph, from a place heard before, or from the page
  function ttsStart(fromEl, from) {
    if (state.editing || !state.view || state.book?.pdf) return;   // a PDF is not read aloud (index.html)
    const content = state.view.renderer.getContents()[0];
    if (!content) return;
    tts.on = true;
    tts.paused = false;
    tts.device = false;
    tts.away = false;
    tts.narrator = '';
    tts.failed = false;
    tts.told = false;
    tts.pace = 0;
    tts.chapter = '';
    unlock();
    $('ttsBar').hidden = false;
    $('btnTts').setAttribute('aria-pressed', 'true');
    renderLink();
    if ([$('btnTts'), $('listen')].includes(document.activeElement)) $('ttsPause').focus({ preventScroll: true });
    beginChapter(from?.startContainer.ownerDocument || content.doc, fromEl, fromEl ? null : state.view.lastLocation?.range, from);
  }
  function beginChapter(doc, fromEl, shown, heardFrom) {
    tts.doc = doc;
    tts.section = state.docs.get(doc);
    tts.blocks = speakable(doc);
    nameChapter();
    const i = heardFrom ? tts.blocks.findIndex((b) => b.contains(heardFrom.startContainer)) : -1;
    if (i >= 0) {
      const { startContainer, startOffset } = heardFrom;
      const part = speechOf(tts.blocks[i]).parts.find((p) => p.node === startContainer);
      const offset = part ? part.start + startOffset : 0;
      const word = earlierWord(i, offset);
      return readChapter(word.i, word.offset, (cues) => {
        const cue = cues.findLast((c) => c.i < i || (c.i === i && c.offset <= offset));
        return cue && earlier(cues, cue);
      });
    }
    const from = Math.max(0, fromEl ? tts.blocks.indexOf(fromEl) : shown ? tts.blocks.findIndex(b => shown.intersectsNode(b)) : 0);
    // the first word shown: a paragraph may have begun on the page before
    const speech = shown && tts.blocks[from] && speechOf(tts.blocks[from]);
    const seen = (c) => (c.el ? shown.intersectsNode(c.el) : c.i > from
      || (c.i === from && (!c.length || wordRange(speech, c.offset, c.length)?.compareBoundaryPoints(Range.START_TO_END, shown) > 0)));
    return readChapter(from, 0, (cues) => shown && cues.find(seen));
  }
  // Another voice of the book, from the word being read: the same words, each at its own time.
  function changeNarrator() {
    const { i, offset } = tts;
    tts.utter = null;
    hush();
    releaseTrack();
    return readChapter(i, offset, (cues) => cues.findLast(c => c.i === i && c.offset <= offset));
  }
  // from: the paragraph, and offset: the word in it; place finds the word in a recording
  async function readChapter(from, offset, place) {
    const section = state.book.sections[tts.section];
    // its sound began before its page was open (soundAhead): now the words
    const early = tts.track && !tts.track.cues ? tts.track : null;
    if (early) {
      let cues = null;
      try { if (early.index === tts.section && !tts.device) cues = early.match(tts.doc, tts.blocks); } catch (e) { /* its times are not this page's */ }
      if (cues?.length) {
        const { audio } = early;
        early.cues = cues;
        tts.told = false;
        tts.narrator = early.name;
        renderTts();
        if (audio.ended) { ttsChapterEnd(); return; }
        if (audio.currentTime < cues[0].start - 0.05) audio.currentTime = cues[0].start;   // its first paragraph is not shown here
        showCue(early, cues[cueAt(cues, audio.currentTime)]);
        followTrack(early);
        return;
      }
      releaseTrack();
    }
    if (narrators(section).length && !state.discreet && !state.view.isFixedLayout) {
      // the voice chosen has a recording here: the recording
      const same = tts.device && ownVoice()?.name;
      if (same && narrators(section).some((v) => v.name === same)) {
        store.set('epv.narrator', same);
        tts.device = false;
      }
      const pending = tts.pending = readTrack(section, tts.doc, tts.blocks).catch(() => null);
      renderTts();
      const track = await pending;
      if (tts.pending !== pending) return;
      tts.pending = null;
      const cue = track && (place(track.cues) || track.cues.find(c => c.i >= from));
      if (cue) {
        attachTrack(track);
        tts.told = false;
        if (!tts.device) {
          tts.narrator = track.name;
          renderTts();
          seekTrack(track, cue);
          return;
        }
      } else if (synth()) toast(ownVoice() ? T('השמע שבפרק לא זמין. ההקראה תשתמש בקול של {name}.', { name: ownVoice().name })
        : T('השמע שבפרק לא זמין. ההקראה תשתמש בקול המכשיר.'));
    }
    if (!synth()) { ttsStop(); toast(T('אין שמע זמין לפרק הזה והדפדפן לא תומך בהקראה'), 'error'); return; }
    renderTts();
    if (!ttsVoice()) toast(T('לא נמצא קול להקראה במכשיר'));
    // a book recorded in part: said once, where the recording is missing, and not again in the chapters after it
    else if (state.recordings.length && !state.discreet && !tts.told && !ownVoice() && !narrators(section).length) {
      tts.told = true;
      toast(T('לפרק הזה אין הקלטה. ההקראה תשתמש בקול המכשיר.'));
    }
    ttsSpeak(from, offset);
  }
  function ttsStop() {
    if (tts.word) keepHeard(true);
    clearTimeout(sleepTimer);
    tts.sleep = '';
    $('ttsSleep').value = '';
    tts.on = false;
    tts.paused = false;
    tts.waitNext = false;
    tts.moving = null;
    tts.pending = null;
    tts.ahead = null;
    releaseTrack();
    tts.utter = null;
    hush();
    blue?.stop();
    stayAwake();
    tellMedia();
    toastOff();
    ttsMark(null);
    tts.doc = null;
    tts.speech = null;
    tts.blocks = [];
    tts.away = false;
    renderAway();
    if ($('ttsBar').contains(document.activeElement)) {
      ($('btnTts').offsetWidth ? $('btnTts') : $('btnFile')).focus({ preventScroll: true });
    }
    $('ttsBar').hidden = true;
    $('btnTts').setAttribute('aria-pressed', 'false');
    if (document.activeElement === $('ttsLink')) $('progress').focus({ preventScroll: true });
    renderLink();
    renderListen();
  }
  // ---------- the bar under the book moves the voice too ----------
  // Linked (the button beside the bar, while listening; on from the start, and kept): where the bar is let go the book
  // opens, and the voice goes on from the first paragraph that begins there. A pause stays a pause: the paragraph is
  // marked, and "המשך" begins with it. Turning pages moves the page alone, and so does the bar when it is not linked.
  const ttsLinked = () => store.get('epv.ttsLink') !== '0';
  const voiced = new Set();   // the places in the way back (history) where the voice was: it goes back to them too
  function renderLink() {
    const button = $('ttsLink');
    const on = ttsLinked();
    button.hidden = !tts.on;
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? T('הפס מזיז גם את ההקראה. לחיצה תנתק אותם') : T('הפס מזיז רק את העמוד. לחיצה תקשר אותו להקראה');
  }
  $('ttsLink').addEventListener('click', () => {
    store.set('epv.ttsLink', ttsLinked() ? '0' : null);
    renderLink();
    toast(ttsLinked() ? T('הפס מזיז גם את ההקראה') : T('הפס מזיז רק את העמוד. ההקראה נשארת במקומה'));
  });
  // the words being read, as a place in the book
  function voicePlace() {
    const place = tts.on && !tts.pending && !tts.moving && ttsPlace();
    try { return place ? state.view.getCFI(tts.section, place) : ''; } catch (e) { return ''; }
  }
  function ttsToFraction(fraction) {
    const { view } = state;
    const to = view.resolveNavigation({ fraction });
    const again = !!tts.moving;   // not there yet, and already another place: one jump, and one way back from it
    const from = voicePlace();
    if (from) {
      view.history.replaceState(from);
      voiced.add(from);
    }
    jumpHidden = false;
    return ttsMove(to.index, () => {
      if (!again) return view.goToFraction(fraction);
      view.history.replaceState({ fraction });
      return view.renderer.goTo(to);
    }, (doc) => beginAtPage(doc));
  }
  // Back (or forward) to a place where the voice was: from a little before the word it was at.
  function ttsToPlace(cfi, landed) {
    const { view } = state;
    const to = view.resolveCFI(cfi);
    return ttsMove(to.index, (more) => (more ? view.renderer.goTo(to) : landed), (doc) => {
      let at = null;
      try { at = to.anchor(doc); } catch (e) { /* the book was changed since */ }
      return at ? beginChapter(doc, null, null, at) : beginAtPage(doc);
    });
  }
  // The voice stops, the book moves (go), and when the chapter is there the voice begins in it. The paginator takes no
  // jump while a page turns, and says nothing of it: it is asked again.
  async function ttsMove(index, go, begin) {
    const { view } = state;
    const before = tts.moving?.going;
    const moving = tts.moving = {};
    const live = () => tts.on && tts.moving === moving && state.view === view;
    const there = () => view.renderer.getContents().find((c) => state.docs.get(c.doc) === index)?.doc;
    tts.opening = null;
    tts.pending = null;
    tts.ahead = null;
    tts.utter = null;
    hush();
    releaseTrack();
    ttsMark(null);
    tts.waitNext = true;
    tts.away = false;
    renderAway();
    stayAwake();
    tellMedia();
    await before;   // a chapter that is still opening for the move before would come up over this one
    if (!live()) return;
    for (let tries = 0; ; tries++) {
      if (tries % 6 === 0) await (moving.going = Promise.resolve(go(tries > 0)).catch(() => {}));
      if (!live()) return;
      if (there()) break;
      if (tries === 120) {
        ttsStop();
        toast(T('המקום שבחרת לא נפתח, וההקראה נעצרה.'), 'error');
        return;
      }
      await new Promise((done) => { setTimeout(done, 50); });
      if (!live()) return;
    }
    tts.waitNext = false;
    tts.pausedAt = Infinity;   // a place that was chosen: nothing before it is heard again
    await begin(there());
    if (tts.moving === moving) tts.moving = null;
  }
  function beginAtPage(doc, at) {   // at: a word that was tapped there
    tts.doc = doc;
    tts.section = state.docs.get(doc);
    tts.blocks = speakable(doc);
    nameChapter();
    const { i, offset } = at || firstOnPage();
    tts.i = i;
    if (i >= tts.blocks.length) return ttsChapterEnd();   // pictures alone, to the chapter's end
    return readChapter(i, offset, (cues) => cues.findLast((c) => c.i === i && c.offset <= offset));
  }
  // The first paragraph that begins on the page shown. In the middle of a long one: its first sentence there, or word.
  function firstOnPage() {
    const shown = state.view.lastLocation?.range;
    if (!shown || state.view.isFixedLayout) return { i: 0, offset: 0 };
    const words = (el) => {
      const speech = speechOf(el);
      return { speech, all: [...speech.text.matchAll(/\S+/g)] };
    };
    const seen = (speech, m) => !!m && ttsShown(wordRange(speech, m.index, m[0].length));
    const first = tts.blocks.findIndex((el) => shown.intersectsNode(el) || shown.comparePoint(el, 0) > 0);
    if (first < 0) return { i: tts.blocks.length, offset: 0 };
    for (let i = first; i < tts.blocks.length && shown.intersectsNode(tts.blocks[i]); i++) {
      const { speech, all } = words(tts.blocks[i]);
      if (seen(speech, all[0])) return { i, offset: 0 };
    }
    if (!shown.intersectsNode(tts.blocks[first])) return { i: first, offset: 0 };
    const { speech, all } = words(tts.blocks[first]);
    const here = all.filter((m) => seen(speech, m));
    return { i: first, offset: (here.find((m) => opensSentence(speech.text, m.index)) || here[0])?.index || 0 };
  }
  function ttsJump(step) {
    if (!tts.on || tts.waitNext || tts.pending) return;
    const i = Math.min(tts.blocks.length - 1, Math.max(0, tts.i + step));
    if (step) tts.pausedAt = Infinity;   // a paragraph that was chosen: nothing before it is heard again
    ttsPut(i, step ? 0 : tts.offset);
    if (step) ttsReturn();   // asked for another paragraph: to it
  }
  // the voice, at a word of the chapter it is in
  function ttsPut(i, offset) {
    tts.utter = null;
    hush();
    if (tts.track && !tts.device) {
      const { cues } = tts.track;
      tts.track.current = null;
      seekTrack(tts.track, cues.findLast((c) => c.i === i && c.offset <= offset) || cues.find((c) => c.i >= i) || cues.at(-1));
    } else ttsSpeak(i, offset);
  }
  // ---------- a word tapped while listening: the voice goes to it ----------
  // Playing, it reads on from that word; paused, the word is marked and "המשך" begins with it. The bars come with the
  // tap, as a tap on the page brings them. One tap is theirs alone: they are out of sight and the voice reads on this
  // very page - asking for them is then likelier than another word, and the next tap moves the voice.
  let tapTimer = 0;
  function ttsTap(doc, e) {
    clearTimeout(tapTimer);
    if (!tts.on || !placed(e)) return false;
    if (tts.waitNext && !tts.moving) return true;   // the page is on its way to the next chapter
    const bars = footPinned() || foot.classList.contains('up');
    if (!bars && !tts.paused && !tts.away && !tts.moving && doc === tts.doc) {
      footUp(true, true);
      return true;
    }
    const word = wordAt(doc, e.clientX, e.clientY);
    if (!word) return false;
    const go = () => {
      if (!tts.on || !doc.defaultView || state.editing || !doc.getSelection()?.isCollapsed) return;
      if (!bars) { footKeep = Date.now() + 1500; footUp(true, true); }
      ttsToWord(doc, word);
    };
    // a mouse's click may be the first of two, that choose a word (or, on a fixed page, open it larger)
    if (e.isTrusted || state.view.isFixedLayout) tapTimer = setTimeout(go, 350);
    else go();
    return true;
  }
  // The word at a point of a chapter: { i: its paragraph, offset: its place there, range }. None in an empty part of the
  // page, and none on a mark, whose tap opens it.
  function wordAt(doc, x, y) {
    const caret = doc.caretRangeFromPoint?.(x, y);
    const node = caret?.startContainer;
    if (node?.nodeType !== 3 || marksAt(doc, node, caret.startOffset).length) return null;
    const blocks = doc === tts.doc ? tts.blocks : speakable(doc);
    const i = blocks.findIndex((b) => b.contains(node));
    const speech = i >= 0 && speechOf(blocks[i]);
    const part = speech && speech.parts.find((p) => p.node === node);
    if (!part) return null;
    const words = [...speech.text.matchAll(/\S+/g)];
    const k = words.findLastIndex((m) => m.index <= part.start + caret.startOffset);
    let best = null;
    for (const m of [words[k], words[k + 1]]) {   // between two words, the nearer
      const range = m && wordRange(speech, m.index, m[0].length);
      for (const r of range?.getClientRects() || []) {
        const dx = Math.max(r.left - x, x - r.right, 0);
        const dy = Math.max(r.top - y, y - r.bottom, 0);
        if (dx <= r.height && dy <= r.height * 0.8 && (!best || dx + dy < best.far)) best = { i, offset: m.index, range, far: dx + dy };
      }
    }
    return best;
  }
  async function ttsToWord(doc, { i, offset, range }) {
    const { view } = state;
    const index = state.docs.get(doc);
    const to = view.getCFI(index, range);
    const from = tts.away ? voicePlace() : '';
    if (from) {   // it leaves a place that is not in view: there is a way back to it
      view.history.replaceState(from);
      voiced.add(from);
      jumpHidden = false;
      view.history.pushState(to);
    }
    tts.pausedAt = Infinity;   // a word that was chosen: nothing before it is heard again
    tts.away = true;           // the page stays as it is: the word is in view (ttsFollow)
    if (doc === tts.doc && !tts.waitNext && !tts.pending && !tts.moving) ttsPut(i, offset);
    else {
      const open = () => view.renderer.getContents().some((c) => c.doc === doc);
      await ttsMove(index, () => (open() ? null : view.goTo(to)), (at) => {
        tts.away = true;
        return beginAtPage(at, { i, offset });
      });
      if (!tts.on || state.view !== view || tts.moving || tts.pending || tts.waitNext) return;   // stopped, or already elsewhere
    }
    if (tts.away) {   // cut by the edge of the page, or a recording that knows only its paragraph
      tts.away = false;
      const place = ttsPlace();
      if (place) ttsFollow(place);
    }
    renderAway();
    keepHeard(true);
  }
  function ttsPause() {
    if (!tts.on) return;
    if (!tts.paused) {
      tts.pausedAt = Date.now();
      keepHeard(true);
    }
    tts.whole = false;
    if (tts.pending || tts.waitNext) {
      tts.paused = !tts.paused;
      if (tts.track && !tts.device) {   // the next chapter is heard, and its page is not open yet
        if (tts.paused) tts.track.audio.pause();
        else playTrack(tts.track);
      }
    } else if (tts.track && !tts.device) {
      tts.paused = !tts.paused;
      if (tts.paused) tts.track.audio.pause();
      else {
        if (longPause()) trackBack(tts.track);
        playTrack(tts.track);
      }
    } else if (tts.paused && longPause() && tts.blocks[tts.i]) {
      tts.paused = false;
      tts.utter = null;
      hush();
      const word = earlierWord(tts.i, tts.offset);
      ttsSpeak(word.i, word.offset);
    } else if (tts.paused) {
      tts.paused = false;
      if (tts.saidAt) tts.saidAt += Date.now() - tts.pausedAt;
      synth().resume();
      if (!tts.utter && !tts.waitNext) ttsSpeak(tts.i, tts.offset);
    } else {
      tts.paused = true;
      synth().pause();
    }
    renderTts();
  }
  function renderTts() {
    stayAwake();
    tellMedia();
    $('ttsPause').textContent = tts.paused ? T('המשך') : T('השהה');
    $('ttsPause').toggleAttribute('data-paused', tts.paused);
    $('ttsRate').value = store.get('epv.rate') || '1';
    renderSkip();
    for (const id of ['ttsPrev', 'ttsBackward', 'ttsForward', 'ttsNext', 'ttsVoice']) $(id).disabled = !!tts.pending;
    if (tts.pending) {
      $('ttsVoice').replaceChildren(new Option(T('טוען שמע…')));
      return;
    }
    const voices = ttsVoices();
    const now = ttsVoice();
    const choice = (v) => new Option(v.name, v.voiceURI, false, v.voiceURI === now?.voiceURI && (tts.device || !tts.track));
    const mine = voices.map(choice);
    const book = tts.track ? narrators(state.book.sections[tts.section]) : [];
    const made = ownVoices().filter((v) => !book.some((b) => b.name === v.name));   // recorded in this chapter: once, the recording
    if (!made.length && book.length < 2) {
      if (book.length) mine.unshift(new Option(T('שמע מהספר'), 'epv:book', false, !tts.device));
      $('ttsVoice').replaceChildren(...mine);
      return;
    }
    // several voices, the book's or made here: by name, the men's and the women's apart, and the device's own after them
    const group = (label, options) => {
      const g = document.createElement('optgroup');
      g.label = label;
      g.append(...options);
      return options.length ? [g] : [];
    };
    const named = (gender) => [...book.filter((v) => (/^(?:fe)?male$/.test(v.gender) ? v.gender : '') === gender)
      .map((v) => new Option(v.name || T('שמע מהספר'), 'epv:book:' + v.name, false, !tts.device && v.name === tts.track.name)),
    ...made.filter((v) => v.gender === gender).map(choice)];
    $('ttsVoice').replaceChildren(...group(T('קולות הספר'), named('')), ...group(T('קולות של גברים'), named('male')),
      ...group(T('קולות של נשים'), named('female')), ...group(T('קולות המכשיר'), mine));
  }
  // how many seconds, on the two buttons and in the list
  function renderSkip() {
    const n = skipNow();
    if (!$('ttsSkip').length) {
      const group = document.createElement('optgroup');
      group.label = T('שניות אחורה וקדימה');
      group.append(...[5, 10, 15, 30, 60].map((s) => new Option(T('דילוג {n}', { n: s }), s)));
      $('ttsSkip').append(group);
    }
    $('ttsSkip').value = String(n);
    for (const [id, text] of [['ttsBackward', T('{n} שניות אחורה', { n })], ['ttsForward', T('{n} שניות קדימה', { n })]]) {
      $(id).querySelector('text').textContent = n;
      $(id).title = text;
      $(id).setAttribute('aria-label', text);
    }
  }
  $('btnTts').addEventListener('click', () => (tts.on ? ttsStop() : ttsGo()));
  $('listen').addEventListener('click', ttsGo);
  function ttsFrom(doc, para) {
    if (tts.on) ttsStop();
    if (state.view.renderer.getContents()[0]?.doc !== doc) return;
    ttsStart(para);
  }
  $('ttsStop').addEventListener('click', () => {
    ttsStop();
    // on a phone, the button that goes on with it is there at once - and stays, though the page is laid out anew
    if (ONE_WINDOW) { footKeep = Date.now() + 1500; footUp(true, true); }
  });
  $('ttsPause').addEventListener('click', ttsPause);
  $('ttsBack').addEventListener('click', ttsReturn);
  $('ttsPrev').addEventListener('click', () => ttsJump(-1));
  $('ttsNext').addEventListener('click', () => ttsJump(1));
  $('ttsBackward').addEventListener('click', () => ttsSkip(-skipNow()));
  $('ttsForward').addEventListener('click', () => ttsSkip(skipNow()));
  $('ttsSkip').addEventListener('change', () => { store.set('epv.skip', $('ttsSkip').value); renderSkip(); });
  // Changing speed or voice keeps the last known word and the pause state.
  $('ttsRate').addEventListener('change', () => {
    store.set('epv.rate', $('ttsRate').value);
    tts.pace = 0;
    if (tts.track) tts.track.audio.playbackRate = Number($('ttsRate').value);
    if (tts.track && !tts.device) return;
    if (synth() === blue && tts.utter) blue.rate = Number($('ttsRate').value);   // at once, with no new sound to make
    else ttsJump(0);
  });
  $('ttsVoice').addEventListener('change', () => {
    const { value } = $('ttsVoice');
    toastOff();
    tts.failed = false;
    tts.ahead = null;
    tts.pace = 0;
    tts.device = !value.startsWith('epv:book');
    const name = value.slice('epv:book:'.length);
    if (!tts.device && name) store.set('epv.narrator', name);
    if (tts.device) store.set('epv.voice', value);
    if (tts.waitNext) {   // between two chapters: the next one begins in it, when its page is open
      releaseTrack();
      stayAwake();
      return;
    }
    if (!tts.device && name && tts.track?.name !== name) { changeNarrator(); return; }
    if (tts.device) tts.track?.audio.pause();
    ttsJump(0);
  });
  $('ttsSleep').addEventListener('change', () => {
    setSleep($('ttsSleep').value);
    if (tts.sleep) toast(tts.sleep === 'chapter' ? T('ההקראה תיעצר בסוף הפרק') : T('ההקראה תיעצר בעוד {time}', { time: $('ttsSleep').selectedOptions[0].textContent }));
  });
  window.speechSynthesis?.addEventListener?.('voiceschanged', () => {
    if (!tts.on) return;
    // begun before there were voices, in whichever the device chose: from the same word, in the one shown in the list
    if (tts.utter && tts.unnamed && ttsVoice()) ttsJump(0);
    renderTts();
  });
  if (blue) {
    blue.ready.then(() => { if (tts.on) renderTts(); });
    blue.onstate = tellLoading;
    blue.onpaused = (stopped) => {
      if (!tts.on || !tts.utter || tts.paused === stopped) return;
      tts.paused = stopped;
      if (stopped) tts.pausedAt = Date.now();
      renderTts();
    };
  }

  // every chapter that comes into view: keys from inside it, and the selection that offers editing
  function onLoad(e) {
    const { doc, index } = e.detail;
    state.docs.set(doc, index);
    noBlankStart(doc);
    if (state.discreet) markHeads(doc);
    markSigns(doc);
    doc.addEventListener('contextmenu', onBookMenu);
    annotateParallel(doc).catch(() => {});
    // a click in the book closes the small windows over it (they close by themselves only on clicks outside
    // the book's frame)
    doc.addEventListener('pointerdown', dismissPopovers);
    if (tts.on && tts.waitNext && !tts.moving) {   // (a move by the bar begins by itself: ttsMove)
      let begun = false;
      const begin = () => {
        if (begun || !tts.on || !tts.waitNext || !doc.defaultView) return;
        begun = true;
        tts.waitNext = false;
        beginChapter(doc);
      };
      requestAnimationFrame(begin);
      setTimeout(begin, 200);   // no frames come while the reader is behind another window or the screen is locked
    } else if (tts.on && tts.pending && doc !== tts.doc) ttsStop();
    doc.addEventListener('keydown', onEditKey, true);
    doc.addEventListener('pointerdown', onEditPointer, true);
    doc.addEventListener('input', editChanged);
    if (state.editing) editLoaded(doc, index);
    doc.addEventListener('keydown', onKey);
    doc.addEventListener('mouseup', onMouseNav);
    tapsFromBook(doc);
    picturePinch(doc);   // before bookPinch: two fingers on a picture are the picture's
    bookPinch(doc);
    picturesFromBook(doc);
    if (state.pageSources) pageSourceFromBook(doc, index);
    footFromBook(doc);
    let pending = 0;
    doc.addEventListener('selectionchange', () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => onSelection(doc));
    });
  }

  function pageSourceFromBook(doc, index) {
    // A move within a spread can reveal a hidden frame without a new location event.
    const frame = doc.defaultView?.frameElement;
    if (frame) new ResizeObserver(() => renderPageSource()).observe(frame);
    doc.addEventListener('click', (e) => {
      if ($('pageSource').hidden || footClickOff || e.target.closest?.(TAP_OWN)
        || (placed(e) && turnSideAt(bookClickX(doc, e)))) return;
      const id = e.target.closest?.('[data-i]')?.dataset.i;
      if (!id || !/^\d+$/.test(id)) return;
      if (state.flow === 'scrolled') renderPageSource(index);
      const row = $('sourceRows').querySelector(`[data-page="${index}"][data-block="${id}"]`);
      if (!row) return;
      e.stopImmediatePropagation();
      $('sourceRows').querySelector('[aria-current]')?.removeAttribute('aria-current');
      row.setAttribute('aria-current', 'true');
      row.scrollIntoView({ block: 'start' });
    });
  }

  // A chapter's first page is never empty. Books made for print ask for a new page before each chapter's
  // heading (the books of claude_translate do), which means nothing when only empty elements stand before it,
  // such as the mark of a printed page's number; but the browser breaks there all the same, and every chapter
  // opened on a blank page. The break is undone for the first thing that shows and for its parents, and for
  // the empty elements before it. The attribute is on the page shown only: an edit is saved from the source.
  const SHOWS = new Set(['img', 'image', 'svg', 'video', 'audio', 'canvas', 'iframe', 'object', 'embed', 'hr', 'table', 'math']);
  function noBlankStart(doc) {
    const body = doc.body;
    if (!body) return;
    const walk = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => ((n.nodeType === 3 ? n.data.trim() : SHOWS.has(n.localName)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
    });
    const first = walk.nextNode();
    if (!first) return;
    const lead = first.nodeType === 3 ? first.parentElement : first;
    for (let el = lead; el && el !== body; el = el.parentElement) el.setAttribute('data-epv-lead', '');
    for (const el of body.querySelectorAll('*')) {
      if (!(el.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      if (!el.contains(lead)) el.setAttribute('data-epv-lead', 'empty');
    }
  }

  // A click outside an open panel or menu closes it - also a click in the book, which is a frame of its own
  // (the browser closes a panel only on clicks in the page that has it), and on the tab strip (app.js).
  function dismissPopovers() {
    for (const p of document.querySelectorAll('[popover]')) if (p.matches(':popover-open')) p.hidePopover();
  }
  // A menu closes also when the window is left - for another window, another app, the desktop - as the Mac's
  // own menus do: the browser closes it only on a click inside its own page, and a click anywhere else on the
  // screen left it open. Only the menus: a panel may hold words half written (a note), and stays. A click into
  // the book's frame moves the focus but keeps it in this page (hasFocus), and is handled above.
  addEventListener('blur', (e) => {
    if (e.target !== window) return;
    setTimeout(() => {
      if (document.hasFocus()) return;
      for (const m of document.querySelectorAll('.menu:popover-open')) m.hidePopover();
    });
  });

  // ---------- keys ----------
  function onKey(e) {
    if (e.target.closest?.('#pageSource')) {
      if (e.key === 'Escape') $('closePageSource').click();
      return;
    }
    // the tab strip's keys, as in Chrome (app.js): pressed here, done by the strip
    const stripKey = inShell && keyOfStrip(e);
    if (stripKey) {
      e.preventDefault();
      toShell('key', { what: stripKey });
      return;
    }
    if ($('picView').open || $('pagesDialog').open || $('marksDialog').open) return;   // a window over the book has its own keys
    // editing the book: Esc and ⌘S are the editing's (onEditKey, and the page's own below), and so is every key
    // in the paragraph being edited; the rest turn pages as always
    if (state.editing && (e.key === 'Escape' || e.target?.isContentEditable)) return;
    const t = e.target;
    if (t?.closest?.('input, textarea, select, [contenteditable]') && t.ownerDocument === document) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      if (e.code === 'KeyO' && !e.shiftKey) { e.preventDefault(); pickFile(); }
      else if (e.code === 'KeyF' && !e.shiftKey) { e.preventDefault(); focusSearch(); }
      else if (e.code === 'BracketLeft') { e.preventDefault(); navBack(); }
      else if (e.code === 'BracketRight') { e.preventDefault(); navForward(); }
      else if (e.key === 'ArrowUp' && !e.shiftKey) { e.preventDefault(); navUp(); }
      return;
    }
    const view = state.view;
    if (!view || e.altKey) return;
    if ((e.key === ' ' || e.key === 'Enter') && t?.closest?.('button')) return; // a focused button is pressed, not the page
    const scrolled = state.flow === 'scrolled';
    switch (e.key) {
      case 'ArrowLeft': view.goLeft(); break;
      case 'ArrowRight': view.goRight(); break;
      case 'ArrowDown': scrolled ? view.next(80) : view.next(); break;
      case 'ArrowUp': scrolled ? view.prev(80) : view.prev(); break;
      case 'PageDown': view.next(); break;
      case 'PageUp': view.prev(); break;
      case ' ':
        if (tts.on && !e.shiftKey) {
          if (e.defaultPrevented || e.isComposing || t.isContentEditable || t.closest?.('input, textarea, select, a[href], [role="button"]')
            || document.querySelector('[popover]:popover-open, dialog[open]')) return;
          if (!e.repeat) ttsPause();
        } else if (e.shiftKey) view.prev();
        else view.next();
        break;
      case 'Home': view.goTo(0); break;
      case 'Escape': if (!document.body.classList.contains('clean')) return; setClean(false); break;
      default:
        if (e.shiftKey) return;
        if (e.code === 'KeyF') { setClean(!document.body.classList.contains('clean')); break; }
        if (e.code === 'KeyB') { toggleBookmark(); break; }
        if (e.code === 'KeyP') { setDiscreet(!state.discreet); renderLook(); pagesLater(); break; }
        return;
    }
    e.preventDefault();
  }
  addEventListener('keydown', onKey);

  // ---------- the bar at text selected ----------
  // Selecting text shows a small bar next to it: mark, note, edit - and in a book of claude_translate, the
  // source and a note on the translation. "ערוך" opens the book for editing (beginEdit) at this paragraph,
  // with the selection kept, so typing replaces the selected words.
  let bubbleDoc = null;
  function hideBubble() {
    $('bubble').hidden = true;
    bubbleDoc = null;
  }
  function onSelection(doc) {
    if (state.editing || !state.view || state.view.isFixedLayout) return hideBubble();
    const sel = doc.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) return hideBubble();
    const range = sel.getRangeAt(0);
    if (!epvEdit.paragraphOf(range.startContainer)) return hideBubble();
    const rect = range.getClientRects()[0] || range.getBoundingClientRect();
    const frame = doc.defaultView.frameElement?.getBoundingClientRect();
    if (!frame || !rect) return hideBubble();
    const b = $('bubble');
    $('bubbleSource').hidden = !sourceAtHand();
    $('bubbleAsk').hidden = !askAtHand();
    // words already marked: the bar offers to delete the mark, not to mark them again
    bubbleMarks = marksAt(doc, null, 0, range);
    $('bubbleMarkLabel').textContent = bubbleMarks.length ? T('מחק סימון') : T('סמן');
    $('bubbleMark').title = bubbleMarks.length ? (bubbleMarks.length === 1 ? T('מחיקת הסימון של המילים האלה') : T('מחיקת {n} הסימונים שהמילים האלה בהם', { n: bubbleMarks.length })) : T('סימון בצבע');
    b.hidden = false;
    const x = Math.min(innerWidth - b.offsetWidth / 2 - 8, Math.max(b.offsetWidth / 2 + 8, frame.left + rect.left + Math.min(rect.width, 160) / 2));
    const y = Math.max(b.offsetHeight + 56, frame.top + rect.top - 8);
    b.style.left = x + 'px';
    b.style.top = y + 'px';
    bubbleDoc = doc;
  }
  $('bubble').addEventListener('mousedown', (e) => e.preventDefault());
  $('bubbleEdit').addEventListener('click', () => { if (bubbleDoc) startEdit(bubbleDoc); });
  // the selection the bar was shown for: its document, range and paragraph
  function selected() {
    const doc = bubbleDoc;
    const sel = doc?.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0).cloneRange();
    return { doc, range, para: epvEdit.paragraphOf(range.startContainer), index: state.docs.get(doc) };
  }
  // a small window next to a range of a chapter: under it, or over it when there is no room below
  function placeNear(pop, range, doc) {
    const r = range.getBoundingClientRect();
    const f = doc.defaultView.frameElement.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = Math.min(innerWidth - w - 10, Math.max(10, f.left + r.left + r.width / 2 - w / 2)) + 'px';
    const below = f.top + r.bottom + 10;
    pop.style.top = (below + pop.offsetHeight < innerHeight - 10 ? below : Math.max(10, f.top + r.top - pop.offsetHeight - 10)) + 'px';
  }

  // ---------- reading time ----------
  // Measured from one move in the book to the next (a page, a scroll, a jump): the time between two moves
  // counts when it is under five minutes - a longer pause is not reading. Kept by day and by book, on this
  // computer: epv.stats { days: { 'YYYY-MM-DD': { t, b: { bookId: seconds } } }, titles: { bookId: title } },
  // and the book's whole time in epv.time:<bookId>. Written also into every library's file (sync.js), at most
  // every few minutes and when the page is left, and shown with the other computers' (epvSync.allStats).
  const PAUSE = 5 * 60 * 1000;
  const STATS_EVERY = 3 * 60 * 1000;
  let lastMove = { at: 0, bookId: null };
  let statsPushed = 0;      // when this computer's time last went to the files
  let statsDirty = false;   // counted since
  const dayKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function readStats() {
    try { const s = JSON.parse(store.get('epv.stats') || 'null'); if (s?.days) return s; } catch (e) { /* none */ }
    return { days: {}, titles: {} };
  }
  function countReading() {
    const now = Date.now();
    const id = state.bookId;
    const gap = now - lastMove.at;
    const counted = lastMove.bookId === id && gap > 0 && gap <= PAUSE && document.visibilityState === 'visible';
    lastMove = { at: now, bookId: id };
    if (!counted || !id) return;
    const seconds = gap / 1000;
    const stats = readStats();
    const key = dayKey(new Date());
    const d = (stats.days[key] ||= { t: 0, b: {} });
    d.t += seconds;
    d.b[id] = (d.b[id] || 0) + seconds;
    stats.titles[id] = state.title;
    // a year and a little is enough
    const keys = Object.keys(stats.days).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete stats.days[k];
    store.set('epv.stats', JSON.stringify(stats));
    store.set('epv.time:' + id, String(Math.round((Number(store.get('epv.time:' + id)) || 0) + seconds)));
    statsDirty = true;
    if (now - statsPushed >= STATS_EVERY) pushStats();
    // the daily goal reached - on all the computers together: said once a day
    const goal = Number(store.get('epv.goal')) || 0;
    if (goal && (epvSync.allStats().days[key]?.t || 0) >= goal * 60 && store.get('epv.goalSaid') !== key) {
      store.set('epv.goalSaid', key);
      toast(T('הגעת ליעד היומי: {time} של קריאה היום', { time: epvCard.readingTime(goal * 60) }));
    }
  }
  function pushStats() {
    statsPushed = Date.now();
    statsDirty = false;
    epvSync.pushStats();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') return;
    flushPlace();
    lastMove.at = 0;
    if (statsDirty) pushStats();
  });

  // The window: a row of figures (today, the last 7 and 30 days, days in a row, all), the minutes of each of
  // the last 14 days as columns - one series, so no legend; each column says its day and minutes on hover
  // and on keyboard focus, and the same numbers are in a table - and the books of the last 7 days.
  const minutesText = (sec) => epvCard.readingTime(sec) || T('אין');
  // the bar at the top of a window that scrolls (the statistics, all the marks), as in the book's card: the close
  // button always; once the window's title has scrolled away, the title too. Gives back its check, for an open.
  function topBar(dialog, bar, title) {
    const stuck = () => bar.classList.toggle('stuck', dialog.scrollTop > title.offsetTop + title.offsetHeight - bar.offsetHeight);
    dialog.addEventListener('scroll', stuck, { passive: true });
    return stuck;
  }
  const statsBar = topBar($('statsDialog'), $('statsTopbar'), $('statsTitle'));
  // All the computers' together: this one's at once, the others' as known here - then read again from the
  // libraries' files, and shown again when they had more.
  function showStats() {
    closeMenus();
    renderStats();
    epvSync.pullStats().then((changed) => { if (changed && $('statsDialog').open) renderStats(); }).catch(() => {});
  }
  function renderStats() {
    const stats = epvSync.allStats();
    const today = new Date();
    const back = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return d; };
    const sum = (n) => { let t = 0; for (let i = 0; i < n; i++) t += stats.days[dayKey(back(i))]?.t || 0; return t; };
    // days in a row: with any reading (a minute and more) - or, with a goal, with the goal reached
    const goal = Number(store.get('epv.goal')) || 0;
    const enough = goal * 60 || 60;
    let streak = 0;
    for (let i = (stats.days[dayKey(today)]?.t || 0) >= enough ? 0 : 1; (stats.days[dayKey(back(i))]?.t || 0) >= enough; i++) streak++;
    $('statsGoal').value = goal ? String(goal) : '';
    $('goalMeter').hidden = !goal;
    const todaySec = stats.days[dayKey(today)]?.t || 0;
    $('goalFill').style.width = goal ? Math.min(100, (todaySec / (goal * 60)) * 100) + '%' : '0';
    $('goalText').textContent = goal ? (todaySec >= goal * 60 ? T('הגעת ליעד היום') : T('היום {time} מתוך {goal}', { time: minutesText(todaySec), goal: epvCard.readingTime(goal * 60) })) : '';
    const all = Object.values(stats.days).reduce((a, d) => a + d.t, 0);
    const kpi = (label, value) => {
      const el = document.createElement('div');
      el.className = 'kpi';
      const l = document.createElement('div');
      l.className = 'kpi-label';
      l.textContent = label;
      const v = document.createElement('div');
      v.className = 'kpi-value';
      v.textContent = value;
      el.append(l, v);
      return el;
    };
    $('statsKpis').replaceChildren(
      kpi(T('היום'), minutesText(sum(1))),
      kpi(T('7 הימים האחרונים'), minutesText(sum(7))),
      kpi(T('30 הימים האחרונים'), minutesText(sum(30))),
      kpi(goal ? T('ימים ברצף ביעד') : T('ימים ברצף'), streak === 1 ? T('יום אחד') : T('{streak} ימים', { streak })),
      kpi(T('בסך הכל'), minutesText(all)),
    );

    // the columns: the last 14 days, the oldest first (from the start side)
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = back(i);
      days.push({ d, key: dayKey(d), min: Math.round((stats.days[dayKey(d)]?.t || 0) / 60) });
    }
    const max = Math.max(...days.map((x) => x.min));
    const step = max <= 10 ? 5 : max <= 30 ? 10 : max <= 60 ? 15 : max <= 120 ? 30 : 60;
    const top = Math.max(step, Math.ceil(Math.max(max, goal) / step) * step);
    const label = (d) => d.toLocaleDateString(epvLang.locale, { day: 'numeric', month: 'numeric' });
    const long = (d) => d.toLocaleDateString(epvLang.locale, { weekday: 'long', day: 'numeric', month: 'long' });
    const axis = document.createElement('div');
    axis.className = 'chart-axis';
    axis.setAttribute('aria-hidden', 'true');
    const plot = document.createElement('div');
    plot.className = 'chart-plot';
    for (let v = 0; v <= top; v += step) {
      const t = document.createElement('span');
      t.style.bottom = (v / top) * 100 + '%';
      t.textContent = v + (v ? (LTR ? ' min' : '′') : '');
      axis.append(t);
      if (v) {
        const g = document.createElement('div');
        g.className = 'chart-grid';
        g.style.bottom = (v / top) * 100 + '%';
        plot.append(g);
      }
    }
    if (goal) {
      const line = document.createElement('div');
      line.className = 'chart-goal';
      line.style.bottom = (goal / top) * 100 + '%';
      const t = document.createElement('span');
      t.textContent = T('יעד');
      line.append(t);
      plot.append(line);
    }
    for (const x of days) {
      const col = document.createElement('div');
      col.className = 'chart-col' + (x.key === dayKey(today) ? ' today' : '');
      col.tabIndex = 0;
      const said = long(x.d) + ': ' + (x.min ? (x.min === 1 ? T('דקה') : T('{m} דקות', { m: x.min })) : T('לא קראת'));
      col.setAttribute('aria-label', said);
      col.dataset.tip = said;
      const bar = document.createElement('div');
      bar.className = 'chart-bar';
      bar.style.height = (x.min / top) * 100 + '%';
      const dl = document.createElement('span');
      dl.className = 'chart-day';
      dl.textContent = label(x.d);
      col.append(bar, dl);
      plot.append(col);
    }
    $('statsChart').setAttribute('aria-label', T('דקות קריאה בכל אחד מ־14 הימים האחרונים'));
    $('statsChart').replaceChildren(axis, plot);
    $('statsTable').tBodies[0].replaceChildren(...days.slice().reverse().map((x) => {
      const tr = document.createElement('tr');
      const a = document.createElement('td');
      a.textContent = long(x.d);
      const b = document.createElement('td');
      b.textContent = String(x.min);
      tr.append(a, b);
      return tr;
    }));

    // the books of the last 7 days
    const per = {};
    for (let i = 0; i < 7; i++) for (const [id, t] of Object.entries(stats.days[dayKey(back(i))]?.b || {})) per[id] = (per[id] || 0) + t;
    const rows = Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const most = rows[0]?.[1] || 1;
    $('statsBooks').replaceChildren(...(rows.length ? rows.map(([id, t]) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = stats.titles[id] || id;
      const meter = document.createElement('span');
      meter.className = 'meter';
      const fill = document.createElement('i');
      fill.style.width = (t / most) * 100 + '%';
      meter.append(fill);
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = minutesText(t);
      li.append(name, meter, time);
      return li;
    }) : [Object.assign(document.createElement('li'), { className: 'stats-empty', textContent: T('עוד לא נמדד זמן קריאה בשבוע הזה.') })]));
    renderCalendar(stats, today);
    const wpm = Number(store.get('epv.wpm')) || 0;
    $('statsPace').replaceChildren(Object.assign(document.createElement('b'), { textContent: T('הקצב שלך: ') }),
      wpm ? T('כ־{n} מילים בדקה', { n: Math.round(wpm / 5) * 5 }) : T('עוד לא נמדד'));
    if (!$('statsDialog').open) $('statsDialog').showModal();
    statsBar();
  }
  // A month of reading: a square to each day, darker as more was read - from the first minutes to an hour and
  // more - and today framed. The month shown is this one when the window opens; the arrows go back as far as
  // the days are kept (a year and a little), and forward to this month. Each square says its day, its minutes
  // and its books, on hover and on keyboard focus.
  let calMonth = null;   // the first day of the month shown
  let calStats = null;
  const LEVELS = [15, 30, 60];   // minutes: under each - 1, 2, 3; an hour and more - 4
  function renderCalendar(stats, today) {
    calStats = stats;
    const now = today || new Date();
    if (!calMonth || !$('statsDialog').open) calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const y = calMonth.getFullYear();
    const m = calMonth.getMonth();
    $('calTitle').textContent = calMonth.toLocaleDateString(epvLang.locale, { month: 'long', year: 'numeric' });
    $('calNext').disabled = y === now.getFullYear() && m === now.getMonth();
    const oldest = Object.keys(stats.days).sort()[0];
    $('calPrev').disabled = !oldest || oldest >= dayKey(calMonth);
    $('statsCal').setAttribute('aria-label', T('דקות קריאה בכל יום של {month}', { month: $('calTitle').textContent }));
    const cells = [];
    for (const w of epvLang.weekdays) cells.push(Object.assign(document.createElement('div'), { className: 'cal-wd', textContent: w }));
    for (let i = 0; i < calMonth.getDay(); i++) cells.push(document.createElement('div'));
    const days = new Date(y, m + 1, 0).getDate();
    for (let n = 1; n <= days; n++) {
      const d = new Date(y, m, n);
      const key = dayKey(d);
      const day = stats.days[key];
      const min = Math.round((day?.t || 0) / 60);
      const c = document.createElement('div');
      c.className = 'cal-day' + (key === dayKey(now) ? ' today' : '') + (d > now ? ' later' : '');
      c.textContent = String(n);
      c.dataset.l = !min ? '0' : String(1 + LEVELS.filter((x) => min >= x).length);
      c.dataset.key = key;
      if (d <= now) {
        c.tabIndex = 0;
        const said = d.toLocaleDateString(epvLang.locale, { weekday: 'long', day: 'numeric', month: 'long' }) + ': '
          + (min ? (min === 1 ? T('דקה') : T('{m} דקות', { m: min })) : T('לא קראת'));
        c.setAttribute('aria-label', said);
      }
      cells.push(c);
    }
    $('statsCal').replaceChildren(...cells);
  }
  function calStep(by) {
    calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + by, 1);
    renderCalendar(calStats);
  }
  $('calPrev').addEventListener('click', () => calStep(-1));
  $('calNext').addEventListener('click', () => calStep(1));
  // a day's square: its day, its minutes, and the books read in it
  function calTip(e) {
    const c = e.target.closest?.('.cal-day[tabindex]');
    const tip = $('statsTip');
    if (!c) { tip.hidden = true; return; }
    const books = Object.entries(calStats?.days[c.dataset.key]?.b || {}).filter(([, t]) => t >= 60).sort((a, b) => b[1] - a[1])
      .map(([id, t]) => (calStats.titles[id] || id) + ' — ' + minutesText(t));
    tip.textContent = [c.getAttribute('aria-label'), ...books.slice(0, 4)].join(' · ');
    tip.hidden = false;
    const r = c.getBoundingClientRect();
    tip.style.left = r.left + r.width / 2 + 'px';
    tip.style.top = r.top - 6 + 'px';
  }
  $('statsCal').addEventListener('pointerover', calTip);
  $('statsCal').addEventListener('focusin', calTip);
  $('statsCal').addEventListener('pointerleave', () => { $('statsTip').hidden = true; });
  $('statsCal').addEventListener('focusout', () => { $('statsTip').hidden = true; });

  // the minutes of a column, next to it, on hover and on keyboard focus
  function statsTip(e) {
    const col = e.target.closest?.('.chart-col');
    const tip = $('statsTip');
    if (!col) { tip.hidden = true; return; }
    const r = col.querySelector('.chart-bar').getBoundingClientRect();
    tip.textContent = col.dataset.tip;
    tip.hidden = false;
    tip.style.left = r.left + r.width / 2 + 'px';
    tip.style.top = Math.min(r.top, col.getBoundingClientRect().bottom - 8) - 6 + 'px';
  }
  $('statsChart').addEventListener('pointerover', statsTip);
  $('statsChart').addEventListener('focusin', statsTip);
  $('statsChart').addEventListener('pointerleave', () => { $('statsTip').hidden = true; });
  $('statsChart').addEventListener('focusout', () => { $('statsTip').hidden = true; });
  $('menuStats').addEventListener('click', showStats);
  $('btnStats').addEventListener('click', showStats);
  $('statsGoal').addEventListener('change', () => {
    store.set('epv.goal', $('statsGoal').value || null);
    renderStats();
  });
  $('statsClose').addEventListener('click', () => $('statsDialog').close());
  $('statsDialog').addEventListener('click', (e) => { if (e.target === $('statsDialog')) $('statsDialog').close(); });

  // ---------- "נקה היסטוריה" (the file menu) ----------
  // Two things, each with how much there is, both marked: the books read last - all off the lists, as the × on
  // each takes one: their place, status and marks stay, a book read again is back, and the other tabs and the
  // other computer follow - and the reading time of each day and each book, on every computer (through the
  // libraries' files, sync.js). The daily goal stays (a choice, not history), and so does the pace that says
  // how long is left.
  const storeKeys = (prefix) => { try { return Object.keys(localStorage).filter((k) => k.startsWith(prefix)); } catch (e) { return []; } };
  const onLists = async () => (window.showOpenFilePicker || STRIP_PICKS || ONE_WINDOW ? (await recentList()).filter((e) => !offContinue(e.bookId)) : []);
  async function showClear() {
    closeMenus();
    const books = (await onLists()).length;
    const seconds = Object.values(epvSync.allStats().days).reduce((a, d) => a + d.t, 0);
    const timed = seconds > 0 || storeKeys('epv.time:').some((k) => Number(store.get(k)) > 0);
    const elsewhere = !!store.get('epv.statsOthers');
    const offer = (box, note, has, text) => {
      $(box).disabled = !has;
      $(box).checked = has;
      $(note).textContent = text;
    };
    offer('clearRecent', 'clearRecentNote', books > 0, books
      ? (books === 1 ? T('ספר אחד ברשימת "ספרים אחרונים". ספר שתפתח שוב יחזור לרשימה.') : T('{books} ספרים ברשימת "ספרים אחרונים". ספר שתפתח שוב יחזור לרשימה.', { books }))
      : T('הרשימה ריקה'));
    const time = seconds >= 60 ? epvCard.readingTime(seconds) : '';
    offer('clearStats', 'clearStatsNote', timed, !timed ? T('עוד לא נמדד זמן קריאה')
      : elsewhere ? (time ? T('זמן הקריאה של כל יום ושל כל ספר — {time} בסך הכל, בכל המחשבים', { time }) : T('זמן הקריאה של כל יום ושל כל ספר, בכל המחשבים'))
      : time ? T('זמן הקריאה של כל יום ושל כל ספר — {time} בסך הכל, במחשב הזה', { time }) : T('זמן הקריאה של כל יום ושל כל ספר, במחשב הזה'));
    clearChosen();
    $('clearDialog').returnValue = '';
    $('clearDialog').showModal();
  }
  const clearChosen = () => { $('clearGo').disabled = !$('clearRecent').checked && !$('clearStats').checked; };
  $('clearRecent').addEventListener('change', clearChosen);
  $('clearStats').addEventListener('change', clearChosen);
  async function clearRecent() {
    const now = String(Date.now());
    const list = await onLists();
    for (const e of list) if (e.bookId) store.set('epv.contOff:' + e.bookId, now);
    if (list.some((e) => !e.bookId)) {   // an entry of a book with no identifier: off the list itself
      await underRecentLock(async () => idbPut('recent', (await recentList()).filter((e) => e.bookId || !list.some((x) => x.id === e.id))));
    }
    for (const e of list) {
      if (e.bookId) epvSync.push(await epvSync.libraryOf(e.handle).catch(() => null), e.bookId);
    }
  }
  function clearStats() {
    epvSync.clearStats();
    statsDirty = false;
  }
  $('menuClear').addEventListener('click', showClear);
  $('historyClear').addEventListener('click', showClear);
  $('clearDialog').addEventListener('close', async () => {
    if ($('clearDialog').returnValue !== 'clear') return;
    const done = [];
    if ($('clearRecent').checked) { await clearRecent(); done.push('recent'); }
    if ($('clearStats').checked) { clearStats(); done.push('stats'); }
    homeResume();
    epvLibrary.render();
    if (done.length) {
      toast(done.length > 1 ? T('ההיסטוריה נוקתה: הספרים האחרונים וסטטיסטיקת הקריאה')
        : done[0] === 'recent' ? T('ההיסטוריה נוקתה: הספרים האחרונים') : T('ההיסטוריה נוקתה: סטטיסטיקת הקריאה'));
    }
  });
  $('clearDialog').addEventListener('click', (e) => { if (e.target === $('clearDialog')) $('clearDialog').close(); });

  // ---------- opening a book at a place ----------
  // A search result in the library, a question of claude_translate, the mark of the day: the book opens
  // there. The place waits in localStorage (epv.jump: { bookId, cfi, at }) for the book - in this tab, in a
  // tab of its own, or in the tab that has it open already, which hears of it by the storage event.
  // a place is a CFI, or words to find (the first place they are in the book)
  // `wait`: how long it waits for its book (a place read from a code: until the book is added); `frac`: how far
  // in, when the place does not fit this copy of the book
  function setJump(bookId, cfi, query, wait, frac) {
    store.set('epv.jump', JSON.stringify({ bookId, cfi, query, at: Date.now(), ...(wait ? { wait } : {}), ...(frac != null ? { frac } : {}) }));
  }
  async function takeJump() {
    let j = null;
    try { j = JSON.parse(store.get('epv.jump') || 'null'); } catch (e) { /* none */ }
    if (!j || !state.book || j.bookId !== state.bookId || Date.now() - j.at > (Number(j.wait) || 120000)) return;
    store.set('epv.jump', null);
    let cfi = j.cfi || (j.query ? await firstHit(j.query) : null);
    if (cfi && j.frac != null) {
      let index = -1;
      try { index = state.view.resolveNavigation(cfi)?.index ?? -1; } catch (e) { /* not a place in this copy */ }
      if (!(index >= 0 && index < state.book.sections.length)) cfi = null;
    }
    if (cfi) state.view.goTo(cfi);
    else if (j.frac >= 0 && j.frac <= 1) state.view.goToFraction(j.frac);
    else if (j.query) toast(T('המילים לא נמצאו בספר'), 'error');
  }
  async function firstHit(query) {
    for await (const r of state.view.search({ query, matchCase: false, matchDiacritics: false, matchWholeWords: false })) {
      if (r === 'done') break;
      if (r.subitems?.length) { const cfi = r.subitems[0].cfi; state.view.clearSearch(); return cfi; }
    }
    return null;
  }
  addEventListener('storage', (e) => { if (e.key === 'epv.jump' && e.newValue) takeJump(); });
  // Opens a book by its handle, at a place: here, or - in the strip, or with a book here - in its tab. From
  // the start screen (no book, no library), in this very tab. The permission to read the book is asked for
  // first, while the click that asked for the book still counts: the tab that opens it then has it, and does
  // not stop at "לפתוח את „…”?" - one click, not two.
  async function openAt(handle, info, cfi, query, frac) {
    if (!(await allowRead(handle))) { toast(T('לא ניתנה הרשאה לקרוא את הספר'), 'error'); return; }
    if (cfi || query || frac != null) setJump(info.bookId, cfi, query, 0, frac);
    if (state.book && (await sameEntry(handle, state.source?.handle))) { takeJump(); return; }
    if (inShell || state.book) {
      const here = !state.book && !epvLibrary.current && !epvLibrary.allShown;
      const id = await rememberRecent({
        name: handle.name, title: info.title, author: info.author || '', kind: handle.kind === 'directory' ? 'folder' : epvBook.isPdf(handle) ? 'pdf' : 'zip',
        handle, bookId: info.bookId, cover: info.cover,
      });
      if (id && inShell) { toShell('open', { query: '?recent=' + encodeURIComponent(id), ...(here ? { here: true } : {}) }); return; }
      if (id) { openTab('?recent=' + encodeURIComponent(id)); return; }
    }
    await openWith(() => sourceOf(handle));
  }
  // A book known by its identifier: from the recent books, else from a library.
  async function handleOf(bookId) {
    const entry = (await recentList()).find((e) => e.bookId === bookId);
    if (entry) return { handle: entry.handle, info: { bookId, title: entry.title, author: entry.author, cover: entry.cover } };
    for (const lib of await epvLibrary.list()) {
      const cache = await epvLibrary.cacheOf(lib.id);
      const b = cache?.books?.find((x) => x.bookId === bookId);
      if (!b) continue;
      if (!(await allowRead(lib.root))) continue;
      try {
        let dir = lib.root;
        const parts = b.path.split('/');
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
        const handle = b.kind === 'folder' ? await dir.getDirectoryHandle(parts.at(-1)) : await dir.getFileHandle(parts.at(-1));
        return { handle, info: { bookId, title: b.title, author: (b.authors || []).join(', '), cover: b.cover } };
      } catch (e) { /* moved away */ }
    }
    return null;
  }

  // ---------- all the marks, of every book ----------
  // "כל הסימונים" in the file menu: a window with every mark and note made, in all the books - by book, the
  // book with the newest mark first, and in each book in its order - with a search over the words marked,
  // the notes, the chapters and the books' names. A click opens the book right there. At the top, the mark
  // of the day: another every day, the same all that day. (Not on the start screen: the libraries and the
  // books are what it is for.)
  function allMarks() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith('epv.marks:')) continue;
      const bookId = k.slice('epv.marks:'.length);
      for (const m of marks(bookId)) if (m.kind !== 'bookmark' && m.text) out.push({ ...m, bookId });
    }
    return out.sort((a, b) => (a.bookId + a.cfi).localeCompare(b.bookId + b.cfi));
  }
  let daily = null;
  function renderDaily(list = allMarks()) {
    $('daily').hidden = !list.length;
    if (!list.length) { daily = null; return; }
    const key = dayKey(new Date());
    let h = 0;
    for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    daily = list[h % list.length];
    $('dailyQuote').textContent = daily.text;
    $('dailyNote').textContent = !daily.note ? '' : daily.kind === 'ask' ? T('לתרגום: {note}', { note: daily.note }) : daily.note;
    $('dailyNote').hidden = !daily.note;
    $('dailyBook').textContent = (store.get('epv.title:' + daily.bookId) || '') + (daily.chapter ? ' · ' + daily.chapter : '');
  }
  const plain = (x) => (x || '').replace(/[֑-ׇ]/g, '').toLocaleLowerCase('he');
  function renderAllMarks() {
    const all = allMarks();
    if (!all.length) $('marksSearch').value = '';
    const q = plain($('marksSearch').value.trim());
    renderDaily(all);
    const byBook = new Map();
    for (const m of all) {
      const title = store.get('epv.title:' + m.bookId) || '';
      if (q && !plain([m.text, m.note, m.chapter, title].join(' ')).includes(q)) continue;
      if (!byBook.has(m.bookId)) byBook.set(m.bookId, { title, marks: [], newest: 0 });
      const b = byBook.get(m.bookId);
      b.marks.push(m);
      b.newest = Math.max(b.newest, m.at || 0);
    }
    const books = [...byBook.values()].sort((a, b) => b.newest - a.newest || a.title.localeCompare(b.title, epvLang.id));
    const inBooks = new Set(all.map((m) => m.bookId)).size;
    $('marksNote').textContent = all.length === 1 ? T('סימון אחד בספר אחד. לחיצה על סימון פותחת את הספר בדיוק שם.')
      : all.length && inBooks === 1 ? T('{n} סימונים בספר אחד. לחיצה על סימון פותחת את הספר בדיוק שם.', { n: all.length })
      : all.length ? T('{n} סימונים ב־{books} ספרים. לחיצה על סימון פותחת את הספר בדיוק שם.', { n: all.length, books: inBooks })
      : T('אין עדיין סימונים. בתוך ספר מסמנים טקסט ולוחצים "סמן" או "הערה".');
    $('daily').hidden = !all.length || !!q;
    $('marksSearch').parentElement.hidden = !all.length;
    const CFI = foliate.CFI;
    const order = (a, b) => { try { return CFI.compare(a.cfi, b.cfi); } catch (e) { return 0; } };
    $('marksAll').replaceChildren(...(q && !books.length ? [Object.assign(document.createElement('p'), { className: 'marks-empty', textContent: T('לא נמצא סימון עם המילים האלה.') })] : []),
      ...books.map((b) => {
        const sec = document.createElement('section');
        sec.className = 'marks-book';
        const h = document.createElement('h3');
        h.dir = 'auto';
        const name = document.createElement('span');
        name.textContent = b.title || T('ספר בלי שם');
        const n = document.createElement('small');
        n.textContent = b.marks.length === 1 ? T('סימון אחד') : T('{n} סימונים', { n: b.marks.length });
        h.append(name, n);
        sec.append(h, ...b.marks.sort(order).map((m) => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'mark-item';
          item.dataset.book = m.bookId;
          item.dataset.cfi = m.cfi;
          item.title = T('פתח את הספר במקום הזה');
          item.style.setProperty('--mark', MARK_COLORS[m.kind] || MARK_COLORS.mark);
          const quote = document.createElement('q');
          quote.dir = 'auto';
          quote.textContent = m.text;
          item.append(quote);
          if (m.note) {
            const note = document.createElement('small');
            note.dir = 'auto';
            note.textContent = (m.kind === 'ask' ? T('לתרגום: ') : '') + m.note;
            item.append(note);
          }
          if (m.chapter) {
            const ch = document.createElement('small');
            ch.dir = 'auto';
            ch.textContent = m.chapter;
            item.append(ch);
          }
          const row = document.createElement('div');
          row.className = 'marks-row';
          const del = $('dailyDelete').cloneNode(true);
          del.removeAttribute('id');
          del.setAttribute('aria-label', T('מחיקת הסימון „{text}”', { text: m.text.slice(0, 60) }));
          del.addEventListener('click', () => deleteListedMark(m, del));
          row.append(item, del);
          return row;
        }));
        return sec;
      }));
  }
  const marksBar = topBar($('marksDialog'), $('marksTopbar'), $('marksTitle'));
  function showAllMarks() {
    closeMenus();
    $('marksSearch').value = '';
    renderAllMarks();
    $('marksDialog').showModal();
    $('marksDialog').scrollTop = 0;
    marksBar();
  }
  // a mark's book, opened at it: the permission to read the book is asked for in the click itself, so the
  // book opens at once - not in a tab that asks again
  async function goToMark(bookId, cfi) {
    const found = await handleOf(bookId);
    if (!found) { toast(T('הספר של הסימון לא נמצא — לא ברשימת הספרים האחרונים ולא בספרייה'), 'error'); return; }
    if ($('marksDialog').open) $('marksDialog').close();
    await openAt(found.handle, found.info, cfi);
  }
  $('menuMarks').addEventListener('click', showAllMarks);
  $('btnMarks').addEventListener('click', showAllMarks);
  $('marksClose').addEventListener('click', () => $('marksDialog').close());
  $('marksDialog').addEventListener('click', (e) => {
    if (e.target === $('marksDialog')) { $('marksDialog').close(); return; }
    const item = e.target.closest('#marksAll .mark-item');
    if (item) goToMark(item.dataset.book, item.dataset.cfi);
  });
  $('marksSearch').addEventListener('input', renderAllMarks);
  $('marksSearch').addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && $('marksSearch').value) { e.preventDefault(); $('marksSearch').value = ''; renderAllMarks(); }
  });
  $('dailyGo').addEventListener('click', () => { if (daily) goToMark(daily.bookId, daily.cfi); });
  $('dailyDelete').addEventListener('click', () => { if (daily) deleteListedMark(daily, $('dailyDelete')); });
  function deleteListedMark(m, button) {
    const what = m.note ? T('את הסימון ואת ההערה המצורפת') : T('את הסימון');
    const quote = m.text.length > 100 ? m.text.slice(0, 100) + '…' : m.text;
    if (!confirm(T('למחוק {what} מהקורא?\n„{quote}”', { what, quote }))) return;
    const index = [...$('marksAll').querySelectorAll('.delete-mark')].indexOf(button);
    removeMark(m.cfi, m.bookId);
    renderAllMarks();
    const buttons = $('marksAll').querySelectorAll('.delete-mark');
    const next = index < 0 ? $('dailyDelete') : buttons[index] || buttons[index - 1];
    const fallback = $('marksSearch').parentElement.hidden ? $('marksClose') : $('marksSearch');
    (next?.getClientRects().length ? next : fallback).focus();
  }

  // ---------- questions of claude_translate waiting for the reader ----------
  // On the start screen: every question the round of notes asked, from all the books of claude_translate -
  // the book, the words marked, the reader's note, the question - with a place to answer it there, and
  // "פתח בספר": the book as claude_translate delivered it, at the mark (or where the words marked are).
  async function renderQuestions() {
    const root = await idbGet('ctRoot');
    const list = $('questionsList');
    if (!root) { $('questions').hidden = true; return; }
    $('questions').hidden = false;
    if (!(await granted(root))) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = T('לבדוק אם יש שאלות מפרוייקט התרגום-לוח הבקרה');
      b.addEventListener('click', async () => { if (await allowRead(root)) renderQuestions(); });
      list.replaceChildren(b);
      $('questionsTitle').textContent = T('שאלות מפרוייקט התרגום-לוח הבקרה');
      return;
    }
    // renamed or moved on the disk: Chrome finds the folder kept no more (library.js: gone) - said, and connected again
    if (await epvLibrary.gone(root)) {
      $('questionsTitle').textContent = T('התיקייה של פרוייקט התרגום-לוח הבקרה לא נמצאה');
      const say = document.createElement('p');
      say.className = 'q-lost';
      say.textContent = T('אולי השם שלה שונה, או שהיא הועברה. חבר אותה במקום שבו היא עכשיו, כדי לראות את השאלות שלו ולשמור בו את התיקונים בספרים שלו.');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = T('חבר שוב את פרוייקט התרגום-לוח הבקרה…');
      b.addEventListener('click', async () => {
        if (!(await pickCt())) return;
        toast(T('פרוייקט התרגום-לוח הבקרה מחובר שוב'));
        renderQuestions();
      });
      list.replaceChildren(say, b);
      return;
    }
    let qs = [];
    try { qs = await epvCT.questions(root); } catch (e) { /* the folder moved */ }
    $('questions').hidden = !qs.length;
    $('questionsTitle').textContent = T('שאלות שממתינות לך מפרוייקט התרגום-לוח הבקרה ({n})', { n: qs.length });
    list.replaceChildren(...qs.map(({ slug, title, note }) => {
      const card = document.createElement('article');
      card.className = 'q-card';
      card.dataset.slug = slug;
      card.dataset.id = String(note.id);
      card.dataset.title = title;
      card.dataset.quote = note.quote || '';
      const book = document.createElement('div');
      book.className = 'q-book';
      book.textContent = title;
      const quote = document.createElement('blockquote');
      quote.dir = 'auto';
      quote.textContent = note.quote || '';
      const mine = document.createElement('p');
      mine.className = 'q-mine';
      mine.dir = 'auto';
      mine.textContent = !note.note && note.want ? T('ההערה שלך: נוסח מוצע: {want}', { want: note.want }) : T('ההערה שלך: {note}', { note: note.note || '' });
      const ask = document.createElement('p');
      ask.className = 'q-ask';
      ask.dir = 'auto';
      ask.textContent = note.reply || '';
      const answer = document.createElement('textarea');
      answer.rows = 2;
      answer.placeholder = T('התשובה שלך');
      answer.setAttribute('aria-label', T('התשובה שלך על {title}', { title }));
      answer.addEventListener('keydown', (e) => e.stopPropagation());
      const acts = document.createElement('div');
      acts.className = 'q-actions';
      const send = document.createElement('button');
      send.type = 'button';
      send.className = 'btn primary';
      send.dataset.act = 'send';
      send.textContent = T('שלח תשובה');
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'btn';
      open.dataset.act = 'open';
      open.textContent = T('פתח בספר');
      acts.append(send, open);
      card.append(book, quote, mine, ask, answer, acts);
      return card;
    }));
  }
  $('questionsList').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    const card = b?.closest('.q-card');
    if (!card) return;
    const root = await idbGet('ctRoot');
    if (!root) return;
    const slug = card.dataset.slug;
    const id = Number(card.dataset.id);
    const bookId = 'urn:uuid:' + (await epvCT.slugUuid(slug));
    if (b.dataset.act === 'send') {
      const answer = card.querySelector('textarea').value.trim();
      if (!answer) { toast(T('כדאי לכתוב תשובה')); return; }
      if (!(await allowRead(root, 'readwrite'))) { toast(T('לא ניתנה הרשאה לתיקייה של פרוייקט התרגום-לוח הבקרה'), 'error'); return; }
      try {
        const n = await epvCT.answerNote(root, slug, id, answer);
        // the mark of the note in the book, if it was made here
        const key = 'epv.marks:' + bookId;
        const marksOf = JSON.parse(store.get(key) || '[]');
        const m = marksOf.find((x) => x.ct?.id === id);
        if (m) { m.note = n.note; m.ct = { ...m.ct, status: n.status }; store.set(key, JSON.stringify(marksOf)); }
        toast(T('התשובה נשלחה לפרוייקט התרגום-לוח הבקרה, וההערה חזרה לסבב ההערות'));
        renderQuestions();
      } catch (err) {
        toast(T('התשובה לא נשלחה: {reason}', { reason: reason(err) }), 'error');
      }
      return;
    }
    // "פתח בספר": the delivered book, at the mark - or where the words marked are
    const handle = await epvCT.deliveredBook(root, card.dataset.title);
    if (!handle) { toast(T('הספר לא נמצא בתיקיית print של פרוייקט התרגום-לוח הבקרה'), 'error'); return; }
    const mark = JSON.parse(store.get('epv.marks:' + bookId) || '[]').find((x) => x.ct?.id === id);
    await openAt(handle, { bookId, title: card.dataset.title }, mark?.cfi, mark ? null : card.dataset.quote);
  });

  // ---------- back, after a jump ----------
  // A jump - the contents, a search result, a mark, a note, a link, the progress bar - is kept by foliate-js;
  // "חזרה" goes back to where the reader was before it, and "קדימה" to it again (⌘[ and ⌘]). Turning pages
  // after a jump does not count: back is to the place before the jump.
  let jumpHidden = false;
  function renderJump() {
    const h = state.view?.history;
    const back = !!h?.canGoBack;
    const fwd = !!h?.canGoForward;
    $('jumpBack').hidden = !back;
    $('jumpForward').hidden = !fwd;
    $('jumpBar').hidden = jumpHidden || !(back || fwd);
    renderNav();
  }
  function jump(dir) {
    const h = state.view?.history;
    if (!h || editPause()) return;
    jumpHidden = false;
    if (!(dir < 0 ? h.canGoBack : h.canGoForward)) return;
    if (!tts.on) {
      if (dir < 0) h.back(); else h.forward();
      return;
    }
    // While listening: to a place the voice was at, with the voice - and the place it leaves is kept the same way.
    const { renderer } = state.view;
    let to = null;
    h.addEventListener('popstate', (e) => { to = e.detail.state; }, { once: true });
    const from = tts.away ? '' : voicePlace();
    if (from) h.replaceState(from);
    const landed = new Promise((done) => {
      const moved = (e) => {
        if (e && e.detail?.reason !== 'navigation') return;
        renderer.removeEventListener('relocate', moved);
        done();
      };
      renderer.addEventListener('relocate', moved);
      setTimeout(moved, 1500);   // a page was turning, and the jump was not taken
    });
    if (dir < 0) h.back(); else h.forward();
    if (!voiced.has(to)) return;
    if (from) voiced.add(from);
    ttsToPlace(to, landed);
  }
  // ---------- tooltips of our own ----------
  // The browser's (the title) shows only after the mouse rests a second, not again after a click until the
  // mouse leaves and comes back, and on a Mac only in the window in front. Ours shows after half a second on
  // anything with a title, and on what the keyboard brings into focus; meanwhile the title is held
  // back (data-tip), so that the browser's does not show too. A title changed meanwhile is shown as it is now.
  const tip = $('tip');
  let tipFor = null;
  let tipTimer = 0;
  let tipWatch = null;
  const tipText = (el) => el.getAttribute('title') || el.dataset.tip || '';
  function tipShow(el) {
    const text = tipText(el);
    if (!text || !el.isConnected) return;
    if (el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
    tip.textContent = text;
    if (!tip.matches(':popover-open')) tip.showPopover();
    const r = el.getBoundingClientRect();
    const below = r.bottom + 6 + tip.offsetHeight <= innerHeight - 4;
    tip.style.top = (below ? r.bottom + 6 : Math.max(4, r.top - 6 - tip.offsetHeight)) + 'px';
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 4, Math.max(4, r.left + r.width / 2 - tip.offsetWidth / 2)) + 'px';
    tipWatch?.disconnect();
    tipWatch = new MutationObserver(() => { if (el.hasAttribute('title')) tipShow(el); });
    tipWatch.observe(el, { attributes: true, attributeFilter: ['title'] });
  }
  function tipHide() {
    clearTimeout(tipTimer);
    tipWatch?.disconnect();
    tipWatch = null;
    const el = tipFor;
    tipFor = null;
    if (el && el.dataset.tip !== undefined) {
      if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.tip);
      delete el.dataset.tip;
    }
    if (tip.matches(':popover-open')) tip.hidePopover();
  }
  function tipSoon(el, ms) {
    if (el === tipFor) return;
    tipHide();
    if (!el || !tipText(el)) return;
    tipFor = el;
    tipTimer = setTimeout(() => tipShow(el), ms);
  }
  document.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch') tipSoon(e.target.closest?.('[title], [data-tip]'), 500); });
  document.addEventListener('pointerout', (e) => {
    if (tipFor && !tipFor.contains(e.relatedTarget)) tipHide();
  });
  // a click hides it, and it stays hidden until the mouse leaves - as the browser's
  // Safari can give a dialog's first button :focus-visible even when a tap opened it.
  let touchFocus = false;
  document.addEventListener('pointerdown', (e) => {
    touchFocus = e.pointerType === 'touch';
    const el = tipFor;
    tipHide();
    tipFor = el;
  }, true);
  document.addEventListener('focusin', (e) => {
    if (!touchFocus && e.target.matches?.(':focus-visible')) tipSoon(e.target.closest?.('[title], [data-tip]'), 600);
  });
  document.addEventListener('focusout', () => tipHide());
  addEventListener('scroll', () => tipHide(), true);
  addEventListener('keydown', (e) => { touchFocus = false; if (e.key === 'Escape') tipHide(); }, true);
  addEventListener('blur', () => tipHide());

  // ---------- back, forward and up, from every place ----------
  // Out of a book: the places of this tab (library.js) - back and forward as in a browser, up a level as in
  // Finder. In a book: back and forward go through its jumps; back past the first of them, and up, go to the
  // library the book is in, with the book marked there - in the tab that shows it (in the strip), else in
  // this tab when it has no book, else in a new one. ⌘[ ⌘] ⌘↑, the arrows in the toolbar, the mouse's side
  // buttons, and two fingers across the trackpad. On the phone the arrow of a book is the way out of it, to
  // the shelf, at the place read: back to before a jump is the bar at the bottom ("חזרה", #jumpBar).
  const jumpsBack = () => !ONE_WINDOW && !!state.view?.history?.canGoBack;
  function navBack() {
    if (!state.book) { epvLibrary.back(); return; }
    if (jumpsBack()) jump(-1);
    else upFromBook();
  }
  function navForward() {
    if (!state.book) { epvLibrary.forward(); return; }
    jump(1);
  }
  function navUp() {
    if (state.book) upFromBook();
    else epvLibrary.up();
  }
  function upFromBook() {
    const at = state.bookLib || (ONE_WINDOW ? { lib: { id: epvInApp.LIB_ID } } : null);   // the phone has one shelf
    if (!at) { toast(state.syncLib === null ? T('הספר הזה לא נמצא באף ספרייה') : T('עוד לא ידוע באיזו ספרייה הספר')); return; }
    openLibrary(at.lib.id, at.path);
  }
  function renderNav() {
    const h = state.view?.history;
    const lib = state.bookLib?.lib.name;
    if (state.book) {
      $('navBack').disabled = !(jumpsBack() || state.bookLib || ONE_WINDOW);
      $('navBack').title = jumpsBack() ? T('חזרה למקום שלפני הקפיצה (⌘[)') : lib ? T('לספרייה „{lib}” (⌘[ או ⌘↑)', { lib }) : T('חזרה (⌘[)');
      $('navForward').disabled = !h?.canGoForward;
      $('navForward').title = T('קדימה, למקום שאחרי הקפיצה (⌘])');
      return;
    }
    $('navBack').disabled = !epvLibrary.canBack();
    $('navForward').disabled = !epvLibrary.canForward();
    $('navBack').title = epvLibrary.canBack() ? T('חזרה ל{place} (⌘[)', { place: epvLibrary.placeName(-1) }) : T('חזרה (⌘[)');
    $('navForward').title = epvLibrary.canForward() ? T('קדימה ל{place} (⌘])', { place: epvLibrary.placeName(1) }) : T('קדימה (⌘])');
  }
  // the library a book is in, before its name: the way up to it
  function renderBookLib() {
    const at = state.book && state.bookLib;
    $('bookLib').hidden = !at;
    if (at) {
      $('bookLib').textContent = [at.lib.name, ...at.path.split('/').slice(0, -1)].join(' › ') + ' ›';
      $('bookLib').title = T('לספרייה „{name}”, אל הספר הזה בה (⌘↑)', { name: at.lib.name });
    }
    renderNav();
  }
  $('bookLib').addEventListener('click', upFromBook);
  $('navBack').addEventListener('click', navBack);
  $('navForward').addEventListener('click', navForward);
  // the mouse's side buttons: the browser would leave the page for the one before it
  function onMouseNav(e) {
    if (e.button === 3) { e.preventDefault(); navBack(); }
    else if (e.button === 4) { e.preventDefault(); navForward(); }
  }
  addEventListener('mouseup', onMouseNav);
  // Two fingers across the trackpad, out of a book (in a book they turn its pages): to the right - back, to the
  // left - forward, as in a browser. Not over a row that scrolls sideways; one move is one step.
  let swiped = 0;
  let swipeAt = 0;
  let swipeDone = false;
  addEventListener('wheel', (e) => {
    if (e.ctrlKey || state.book || document.querySelector('dialog[open]')) return;   // not behind a window over the page
    const now = performance.now();
    if (now - swipeAt > 300) { swiped = 0; swipeDone = false; }   // a new move of the fingers
    swipeAt = now;
    if (swipeDone || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 2) return;
    for (let el = e.target instanceof Element ? e.target : null; el && el !== document.body; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return;
    }
    swiped += e.deltaX;
    if (Math.abs(swiped) < 140) return;
    swipeDone = true;
    if (swiped < 0) navBack(); else navForward();
  }, { passive: true });

  $('jumpBack').addEventListener('click', () => jump(-1));
  $('jumpForward').addEventListener('click', () => jump(1));
  $('jumpHide').addEventListener('click', () => { jumpHidden = true; renderJump(); });

  // ---------- clean reading: the text alone ----------
  // F (or the button) hides the toolbar, the side, the footer and - in the strip - the tabs; F or Esc
  // brings them back.
  function setClean(on) {
    document.body.classList.toggle('clean', on);
    $('btnClean').setAttribute('aria-pressed', String(on));
    toShell('clean', { on });
    if (on) toast(T('קריאה נקייה — F או Esc חוזרים'));
  }
  $('btnClean').addEventListener('click', () => setClean(!document.body.classList.contains('clean')));
  $('cleanExit').addEventListener('click', () => setClean(false));

  // ---------- the bar under the book: out of sight while reading ----------
  // As in Readest: it comes up when the pointer nears the bottom of the page, with a click in the middle of the
  // page, or when the keyboard reaches it; it goes when the pointer leaves it, with the next page, or with
  // another click in the middle. Pinned (its own button, kept), it always shows, in its row under the book.
  const foot = $('foot');
  // A chapter, a page count or the time can add a line on a narrow screen.
  new ResizeObserver(() => $('stage').style.setProperty('--foot-height', foot.offsetHeight + 'px')).observe(foot, { box: 'border-box' });
  let footByClick = false;   // came up with a click: stays until a click or a page sends it away
  let footTimer = 0;
  const footPinned = () => document.body.classList.contains('foot-pinned');
  const footHeld = () => foot.matches(':hover, :has(:focus-visible)');   // under the pointer, or the keyboard in it
  function footUp(on, byClick = false) {
    clearTimeout(footTimer);
    foot.classList.toggle('up', !!on);
    footByClick = !!on && byClick;
  }
  function renderFootPin() {
    const on = store.get('epv.footPin') === '1';
    document.body.classList.toggle('foot-pinned', on);
    $('footPin').setAttribute('aria-pressed', String(on));
    $('footPin').title = $('footPin').ariaLabel = on ? T('להסתיר את הפס בזמן הקריאה') : T('להציג את הפס תמיד');
  }
  $('footPin').addEventListener('click', () => {
    store.set('epv.footPin', footPinned() ? null : '1');
    renderFootPin();
    footUp(!footPinned());   // unpinned under the pointer: it stays up until the pointer leaves
  });
  renderFootPin();
  // the pointer's height in this page (from a chapter's frame: the frame's top added)
  function footNear(y) {
    if (!state.book || footPinned()) return;
    const r = (tts.on ? foot : $('stage')).getBoundingClientRect();
    if (y > r.bottom - 56 && y <= r.bottom) footUp(true, footByClick);
    else if (foot.classList.contains('up') && !footByClick && !footHeld() && !footTimer) {
      footTimer = setTimeout(() => {
        footTimer = 0;
        if (!footHeld() && !footByClick) footUp(false);
      }, 700);
    }
  }
  document.addEventListener('mousemove', (e) => footNear(e.clientY));
  foot.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) footUp(true, true); });
  // A click on the page - not on a link, not the end of a selection, not one that closed a small window over the
  // page: beside the text it moves through the book (turnSideAt); in the middle third it brings the bar up, or
  // sends it away; anywhere else on the text it does nothing, so that a touch by mistake changes nothing.
  // While listening, a word tapped is where the voice goes on from (ttsTap).
  let footClickOff = false;   // the press closed a small window: its click does nothing more
  let wordsOff = false;       // the press let go of chosen words: while listening, its click does nothing more
  function footFromBook(doc) {
    const frameTop = () => doc.defaultView?.frameElement?.getBoundingClientRect() || null;
    doc.addEventListener('mousemove', (e) => {
      const r = frameTop();
      if (r) footNear(r.top + e.clientY);
    });
    doc.addEventListener('pointerdown', () => {
      footKeep = 0;
      footClickOff = !!document.querySelector('[popover]:popover-open');
      wordsOff = doc.getSelection()?.isCollapsed === false;
    }, true);
    doc.addEventListener('dblclick', () => clearTimeout(tapTimer));
    doc.addEventListener('click', (e) => {
      if (e.button !== 0 || footClickOff || state.editing) return;
      if (e.target?.closest?.('a[href], [contenteditable]') || !doc.getSelection()?.isCollapsed) return;
      const x = bookClickX(doc, e);
      if (placed(e) && turnAt(x)) {
        e.preventDefault();   // tell tapsFrom that this tap already turned the page
        return;
      }
      if (tts.on && wordsOff) return;
      if (!e.defaultPrevented && ttsTap(doc, e)) {
        e.preventDefault();
        return;
      }
      const s = $('viewHost').getBoundingClientRect();
      if (!footPinned() && x >= s.left + s.width / 3 && x <= s.right - s.width / 3) footUp(!foot.classList.contains('up'), true);
    });
  }

  // ---------- turning the page by a click beside the text ----------
  // On a phone or tablet only the outer 5% on either side turns a page or scrolls one screen.
  // On a computer a click turns a page in the margins of the visible columns, at least 44px on each side.
  const TOUCH_TURN_FRACTION = 0.05;
  const TURN_BAND = 44;
  function bookClickX(doc, e) {
    const frame = doc.defaultView?.frameElement;
    if (!frame) return e.clientX;
    const r = frame.getBoundingClientRect();
    // Fixed pages can be scaled to fit. A click inside the frame uses the original page's coordinates.
    const scale = state.view?.isFixedLayout && frame.offsetWidth ? r.width / frame.offsetWidth : 1;
    return r.left + e.clientX * scale;
  }
  function textSpan() {
    const s = $('stage').getBoundingClientRect();
    let lo = Infinity;
    let hi = -Infinity;
    for (const { doc } of state.view?.renderer?.getContents?.() || []) {
      const fr = doc?.defaultView?.frameElement?.getBoundingClientRect();
      if (!fr || !doc.body) continue;
      for (const r of doc.body.getClientRects()) {
        const left = fr.left + r.left;
        const right = fr.left + r.right;
        if (r.width < 2 || r.height < 2 || left < s.left - 1 || right > s.right + 1) continue;
        lo = Math.min(lo, left);
        hi = Math.max(hi, right);
      }
    }
    return lo < hi ? { lo, hi } : null;
  }
  // the side of the page a click at x (in this page) turns to - 'left', 'right' - or null
  function turnSideAt(x) {
    if (!state.view) return null;
    const s = $('viewHost').getBoundingClientRect();
    if (SHELF_HOME && matchMedia('(pointer: coarse)').matches) {
      const band = s.width * TOUCH_TURN_FRACTION;
      if (x >= s.left && x < s.left + band) return 'left';
      if (x <= s.right && x > s.right - band) return 'right';
      return null;
    }
    if (state.flow !== 'paginated') return null;
    const t = state.view.isFixedLayout ? null : textSpan();
    if (x < s.left + Math.max(TURN_BAND, t ? t.lo - s.left : 0)) return 'left';
    if (x > s.right - Math.max(TURN_BAND, t ? s.right - t.hi : 0)) return 'right';
    return null;
  }
  // a click that has a place on the screen - not one made by a script or a key (element.click(): 0, 0)
  const placed = (e) => !!(e.clientX || e.clientY || e.screenX || e.screenY);
  function turnAt(x) {
    const side = turnSideAt(x);
    if (side === 'left') state.view.goLeft();
    else if (side === 'right') state.view.goRight();
    return !!side;
  }
  // the room beside the text that is outside the chapter's frame (the renderer's own margins): its clicks come to
  // the book's element here, not into the chapter
  let stageClickOff = false;
  $('stage').addEventListener('pointerdown', () => { stageClickOff = !!document.querySelector('[popover]:popover-open'); }, true);
  $('stage').addEventListener('click', (e) => {
    if (!state.view || e.target !== state.view || e.button !== 0 || stageClickOff || state.editing || !placed(e)) return;
    turnAt(e.clientX);
  });

  // ---------- a finger's tap on the page: a click ----------
  // Safari on an iPhone sends a click only to what it takes to be clickable - a link, a button - never to the
  // words of a page, so the clicks the page listens for (its middle brings the bars, a side turns the page, a
  // picture opens larger, a mark shows its note) did not come there at all. A short tap that did not move is
  // made a click here, at its end, on every touch screen alike; the browser's own click after it, where one
  // comes, is dropped. Links, buttons and fields keep the browser's own.
  const TAP_MOVE = 10;    // px: a finger that moved more swipes or selects
  const TAP_TIME = 500;   // ms: held longer, it chooses words
  const TAP_OWN = 'a[href], button, input, select, textarea, label, summary, audio, video, [contenteditable]';
  function tapsFromBook(doc) {
    tapsFrom(doc, doc.defaultView);
  }
  // A tap made a click on what it touched - or, given act, handed to it (act says whether it took it).
  function tapsFrom(doc, win, act = null) {
    if (!win) return;
    let down = null;   // the finger on the page: where and when
    let made = null;   // the click made from the last tap: where and when
    let lastTap = null;
    doc.addEventListener('touchstart', (e) => {
      const t = e.touches.length === 1 ? e.touches[0] : null;
      if (!t) lastTap = null;
      down = t && { x: t.clientX, y: t.clientY, at: e.timeStamp, off: !!document.querySelector('[popover]:popover-open, dialog[open]') };
    }, { passive: true });
    doc.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (down && (e.touches.length > 1 || !t || Math.hypot(t.clientX - down.x, t.clientY - down.y) > TAP_MOVE)) down = null;
    }, { passive: true });
    doc.addEventListener('touchcancel', () => { down = lastTap = null; }, { passive: true });
    doc.addEventListener('touchend', (e) => {
      const d = down;
      down = null;
      const t = e.changedTouches[0];
      if (!d || !t || e.touches.length || e.defaultPrevented || e.timeStamp - d.at > TAP_TIME) return;
      if (Math.hypot(t.clientX - d.x, t.clientY - d.y) > TAP_MOVE) return;
      const target = e.target;
      let handled;
      if (act) {
        if (d.off || !act(target, t)) return;
        handled = true;
      } else {
        if (!target?.dispatchEvent || target.closest?.(TAP_OWN)) return;
        const previous = lastTap;
        lastTap = null;
        if (!d.off && state.view?.isFixedLayout && !turnSideAt(bookClickX(doc, t))) {
          lastTap = { x: t.screenX, y: t.screenY, at: e.timeStamp };
        }
        const twice = previous && lastTap && e.timeStamp - previous.at < 350
          && Math.hypot(t.screenX - previous.x, t.screenY - previous.y) < 24;
        if (twice) lastTap = null;
        handled = !target.dispatchEvent(new MouseEvent(twice ? 'dblclick' : 'click', {
          bubbles: true, cancelable: true, composed: true, detail: twice ? 2 : 1, button: 0,
          clientX: t.clientX, clientY: t.clientY, screenX: t.screenX, screenY: t.screenY,
        }));
      }
      made = { x: t.clientX, y: t.clientY, at: Date.now() };
      // After a turn the browser's click can land at different coordinates or in another frame,
      // beyond the reach of the click filter below. Cancel it at the source for a handled tap.
      if (handled && e.cancelable) e.preventDefault();
    }, { passive: false });
    // the browser's own click of that tap (Chrome, Android - and Safari, on what it takes to be clickable)
    win.addEventListener('click', (e) => {
      const m = made;
      if (!e.isTrusted || !m) return;
      made = null;
      if (Date.now() - m.at > 800 || Math.hypot(e.clientX - m.x, e.clientY - m.y) > 30) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
  // The renderer's own margins, outside the chapter's frame: a tap there comes to this page - on the book's
  // element, or (Chrome on a touch screen, where the chapter's frame runs on under the margin, clipped) on the
  // page itself - and turns the page as a click there does (turnAt).
  tapsFrom(document, window, (target, t) => {
    if (!state.view || state.editing || ![state.view, document.documentElement, document.body].includes(target)) return false;
    const s = $('stage').getBoundingClientRect();
    if (t.clientX < s.left || t.clientX > s.right || t.clientY < s.top || t.clientY > s.bottom) return false;
    return turnAt(t.clientX);
  });

  // Chromium delivers a trackpad pinch as Ctrl + wheel, Safari as a cumulative gesture scale.
  // Chapter events do not bubble through the iframe. Leave browser zoom alone outside the book.
  function pinches(target, enabled, zoom, touch) {
    const options = { passive: false, capture: true };
    let gesture = 0;
    let distance = 0;
    target.addEventListener('wheel', (e) => {
      if (!e.ctrlKey || !enabled()) return;
      e.preventDefault();
      e.stopPropagation();
      if (!gesture) zoom(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    }, options);
    target.addEventListener('gesturestart', (e) => {
      if (!enabled()) return;
      e.preventDefault();
      gesture = e.scale || 1;
    }, options);
    target.addEventListener('gesturechange', (e) => {
      if (!gesture) return;
      e.preventDefault();
      if (!distance && enabled() && e.scale > 0) zoom(e.scale / gesture, e.clientX, e.clientY);
      gesture = e.scale || 1;
    }, options);
    target.addEventListener('gestureend', () => { gesture = 0; });
    if (!touch) return;
    // The frame itself changes size under the fingers. Measure distance in screen coordinates.
    function fingers(e) {
      const [a, b] = e.touches;
      if (e.touches.length !== 2 || !enabled()) { distance = 0; return; }
      e.preventDefault();
      const next = Math.hypot(b.screenX - a.screenX, b.screenY - a.screenY);
      if (distance && next) zoom(next / distance, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      distance = next;
    }
    target.addEventListener('touchstart', fingers, options);
    target.addEventListener('touchmove', fingers, options);
    for (const name of ['touchend', 'touchcancel']) target.addEventListener(name, () => { distance = 0; });
  }

  function bookPinch(doc) {
    const active = () => state.view && !state.editing && !$('picView').open;
    pinches(doc || $('viewHost'), active, (factor, x, y) => {
      if (!state.view.isFixedLayout) {
        const size = Math.min(200, Math.max(70, Math.round(state.size * factor)));
        if (size !== state.size) setSize(size, false);
        return;
      }
      const renderer = state.view.renderer;
      // Over a margin use the closest visible page, including in a spread or a scrolling column.
      const frames = doc ? [doc.defaultView?.frameElement] :
        renderer.getContents().map(c => c.doc?.defaultView?.frameElement);
      let frame, box, best = Infinity;
      for (const f of frames) {
        const r = f?.getBoundingClientRect();
        if (!r?.width) continue;
        const d = Math.hypot(Math.max(0, r.left - x, x - r.right), Math.max(0, r.top - y, y - r.bottom));
        if (d < best) { frame = f; box = r; best = d; }
      }
      if (!frame) return;
      // EPUB frames are transformed. PDF pages are redrawn at the new resolution instead.
      const pdfScale = state.book?.pdf && Number(frame.contentDocument.documentElement.style.getPropertyValue('--scale-factor'));
      const scale = pdfScale || box.width / frame.offsetWidth;
      const u = doc ? x / frame.offsetWidth : (x - box.left) / box.width;
      const v = doc ? y / frame.offsetHeight : (y - box.top) / box.height;
      const next = Math.min(8, Math.max(0.025, scale * factor));
      renderer.setAttribute('zoom', String(next));
      const after = frame.getBoundingClientRect();
      renderer.scrollLeft += after.left - box.left + u * (after.width - box.width);
      renderer.scrollTop += after.top - box.top + v * (after.height - box.height);
      showPageSize();
    }, !!doc && state.view?.isFixedLayout);
  }
  bookPinch();

  // ---------- a picture of the book, larger: over the page ----------
  // A click on a picture in a book of text (not a link, not a small sign in a line), two fingers opened on it
  // (picturePinch), or a double click on a page of a book of fixed pages, opens the picture over the book -
  // only the picture grows, the page stays
  // as it was, in one column or two, in pages or scrolling. The whole of it in the window at first; "גודל
  // מקורי" (or 1) is its own size, "התאם לחלון" (or 0) the whole of it again; the wheel, a pinch, + and −
  // zoom (where the pointer is); a drag moves it; a double click goes between its own size and the window;
  // Esc, × or a click beside it closes it.
  const pic = { w: 0, h: 0, scale: 1, x: 0, y: 0, fitted: true, drag: null };
  const PIC_ROOM = { side: 24, top: 24, bottom: 76 };   // around the picture in the window: the bar is below
  function pictureSrc(el) {
    const raw = el.localName === 'img' ? el.currentSrc || el.getAttribute('src')
      : el.href?.baseVal || el.getAttribute('xlink:href') || el.getAttribute('href');
    if (!raw) return null;
    try { return new URL(raw, el.ownerDocument.baseURI).href; } catch (e) { return raw; }
  }
  const smallSign = (r) => r.width < 48 && r.height < 48;   // a small sign in a line, not a picture
  // Given place, the window comes up only with the picture loaded, and place puts it where it belongs.
  function openPicture(el, place = null) {
    const src = pictureSrc(el);
    if (!src) return false;
    hideBubble();
    $('picView').ariaLabel = T('תמונה מהספר');
    const img = $('picImg');
    img.alt = el.getAttribute('alt') || '';
    img.style.visibility = 'hidden';
    const show = () => {
      if (!$('picView').open) $('picView').showModal();
      $('picStage').focus();
    };
    img.onload = () => {
      pic.w = img.naturalWidth || 1;
      pic.h = img.naturalHeight || 1;
      if (place) show();
      (place || pictureFit)();
      img.style.visibility = '';
    };
    img.src = src;
    if (!place) show();
    return true;
  }
  // The illustration in a fixed EPUB may be just the background. Keep the already sanitised
  // document, its styles, embedded fonts and text together in an inert, scriptless frame.
  function openPage(doc) {
    const source = doc.defaultView.frameElement;
    hideBubble();
    const frame = document.createElement('iframe');
    frame.id = 'picPage';
    frame.title = T('עמוד מהספר');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('scrolling', 'no');
    frame.inert = true;
    frame.width = pic.w = source.offsetWidth;
    frame.height = pic.h = source.offsetHeight;
    $('picImg').hidden = true;
    $('picStage').append(frame);
    const page = frame.contentDocument;
    page.open();
    page.write('<!doctype html><html><head></head><body></body></html>');
    page.close();
    page.replaceChild(page.importNode(doc.documentElement, true), page.documentElement);
    $('picView').ariaLabel = frame.title;
    $('picView').showModal();
    pictureFit();
    $('picStage').focus();
  }
  const picBox = () => $('picStage').getBoundingClientRect();
  // the whole picture in the window, around the bar
  function fitScale() {
    const b = picBox();
    return Math.min((b.width - PIC_ROOM.side * 2) / pic.w, (b.height - PIC_ROOM.top - PIC_ROOM.bottom) / pic.h);
  }
  const clampScale = (scale) => Math.min(Math.max(scale, Math.min(fitScale(), 1) / 4), Math.max(fitScale(), 1) * 8);
  // the picture at a size and a place: smaller than the window in a direction - in its middle; larger - no
  // empty edge
  function pictureAt(scale, x, y, fitted = false) {
    const b = picBox();
    const w = pic.w * scale;
    const h = pic.h * scale;
    const roomH = b.height - PIC_ROOM.top - PIC_ROOM.bottom;
    picturePut(scale,
      w <= b.width ? (b.width - w) / 2 : Math.min(0, Math.max(b.width - w, x)),
      h <= roomH ? PIC_ROOM.top + (roomH - h) / 2 : Math.min(0, Math.max(b.height - PIC_ROOM.bottom - h, y)), fitted);
  }
  // exactly there, as the fingers hold it
  function picturePut(scale, x, y, fitted = false) {
    pic.x = x;
    pic.y = y;
    pic.scale = scale;
    pic.fitted = fitted;
    const content = $('picPage') || $('picImg');
    content.style.transform = `translate(${pic.x}px, ${pic.y}px) scale(${scale})`;
    $('picZoom').textContent = Math.round(scale * 100) + '%';
    $('picFit').setAttribute('aria-pressed', String(fitted));
    $('picOwn').setAttribute('aria-pressed', String(Math.abs(scale - 1) < 0.005));
  }
  const pictureFit = () => pictureAt(fitScale(), 0, 0, true);
  // zoomed by a factor, the point (cx, cy) of the window staying where it is
  function pictureZoom(factor, cx, cy) {
    const b = picBox();
    cx ??= b.width / 2;
    cy ??= b.height / 2;
    const next = clampScale(pic.scale * factor);
    const k = next / pic.scale;
    pictureAt(next, cx - (cx - pic.x) * k, cy - (cy - pic.y) * k);
  }
  const pictureOwn = (cx, cy) => pictureZoom(1 / pic.scale, cx, cy);
  $('picFit').addEventListener('click', pictureFit);
  $('picOwn').addEventListener('click', () => pictureOwn());
  $('picIn').addEventListener('click', () => pictureZoom(1.25));
  $('picOut').addEventListener('click', () => pictureZoom(1 / 1.25));
  $('picClose').addEventListener('click', () => $('picView').close());
  $('picView').addEventListener('close', () => {
    if ($('picView').open) return;
    $('picPage')?.remove();
    $('picImg').hidden = false;
    $('picImg').removeAttribute('src');
    pic.drag = null;
    $('picStage').classList.remove('dragging');
  });
  pinches($('picStage'), () => $('picView').open, (factor, x, y) => {
    pic.drag = null;
    const b = picBox();
    pictureZoom(factor, x - b.left, y - b.top);
  }, true);
  $('picStage').addEventListener('wheel', (e) => {
    if (e.ctrlKey) return;
    e.preventDefault();
    const b = picBox();
    pictureZoom(Math.exp(-e.deltaY * 0.0025), e.clientX - b.left, e.clientY - b.top);
  }, { passive: false });
  $('picStage').addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (pic.drag) { pic.drag = null; return; }
    const box = ($('picPage') || $('picImg')).getBoundingClientRect();
    const outside = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    pic.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: pic.x, y: pic.y, moved: false, outside };
    try { $('picStage').setPointerCapture(e.pointerId); } catch (err) { /* a pointer the page made */ }
  });
  $('picStage').addEventListener('pointermove', (e) => {
    const d = pic.drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    $('picStage').classList.add('dragging');
    pictureAt(pic.scale, d.x + dx, d.y + dy);
  });
  $('picStage').addEventListener('pointerup', (e) => {
    const d = pic.drag;
    pic.drag = null;
    $('picStage').classList.remove('dragging');
    // a click beside the picture closes it
    if (d?.outside && !d.moved && e.target === $('picStage')) $('picView').close();
  });
  $('picStage').addEventListener('pointercancel', () => { pic.drag = null; $('picStage').classList.remove('dragging'); });
  $('picStage').addEventListener('dblclick', (e) => {
    const b = picBox();
    if (Math.abs(pic.scale - 1) < 0.005) pictureFit();
    else pictureOwn(e.clientX - b.left, e.clientY - b.top);
  });
  $('picView').addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') pictureZoom(1.25);
    else if (e.key === '-' || e.key === '−') pictureZoom(1 / 1.25);
    else if (e.key === '0') pictureFit();
    else if (e.key === '1') pictureOwn();
    else return;
    e.preventDefault();
  });
  addEventListener('resize', () => {
    if (!$('picView').open || !pic.w) return;
    if (pic.fitted) pictureFit();
    else pictureAt(pic.scale, pic.x, pic.y);
  });
  // Two fingers on a picture of a book of text: the picture itself grows, out of its place on the page and
  // under the fingers, and the text around it keeps its size. Lifted, it stays over the book, at least the
  // whole of it in the window; brought back to its size on the page, it returns there. The touches go on
  // coming to the chapter they began in, also with the window over it. A page already zoomed by the browser
  // keeps its own pinch (the way back out of it), and on a fixed page the art and its text grow together.
  const PIC_PINCH = 1.04;   // the fingers opened this much: a pinch, not two fingers at rest
  function picturePinch(doc) {
    const options = { passive: false, capture: true };
    let held = null;   // the picture under the fingers, until all of them are lifted
    const fingers = (e) => {
      const [a, b] = e.touches;
      return { spread: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY) || 1, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
    };
    function under(at) {
      if (!state.view || state.view.isFixedLayout || state.editing || $('picView').open || visualViewport.scale > 1.01) return null;
      const el = doc.elementFromPoint(at.x, at.y)?.closest('img, image');
      if (!el || smallSign(el.getBoundingClientRect()) || (el.localName === 'img' && !el.naturalWidth)) return null;
      return el;
    }
    function open(h) {
      h.open = true;
      h.from = h.now;   // it starts at its very size on the page
      const r = h.el.getBoundingClientRect();
      const f = doc.defaultView.frameElement.getBoundingClientRect();
      const place = () => {
        const b = picBox();
        const size = Math.min(r.width / pic.w, r.height / pic.h);
        const left = f.left - b.left;
        const top = f.top - b.top;
        const scale = Math.min(Math.max(size * h.now.spread / h.from.spread, size / 2), Math.max(fitScale(), size, 1) * 8);
        const k = scale / size;
        picturePut(scale,
          left + h.now.x - (h.from.x - r.left - (r.width - pic.w * size) / 2) * k,
          top + h.now.y - (h.from.y - r.top - (r.height - pic.h * size) / 2) * k);
        if (h.up) settle(h);
      };
      openPicture(h.el, () => { h.place = place; place(); });
    }
    function settle(h) {
      if (h.now.spread <= h.from.spread) { $('picView').close(); return; }
      const img = $('picImg');
      const was = img.style.transform;
      if (pic.scale <= fitScale()) pictureFit();
      else pictureAt(pic.scale, pic.x, pic.y);
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        img.animate([{ transform: was }, { transform: img.style.transform }], { duration: 180, easing: 'ease-out' });
      }
    }
    doc.addEventListener('touchstart', (e) => {
      if (held?.open && e.touches.length > 1) return;   // one more finger
      held = null;
      if (e.touches.length !== 2) return;
      const at = fingers(e);
      const el = under(at);
      if (!el) return;
      held = { el, from: at, now: at, open: false, up: false, place: null };
      if (e.cancelable) e.preventDefault();
    }, options);
    doc.addEventListener('touchmove', (e) => {
      const h = held;
      if (!h) return;
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();   // a finger left on the page does not turn it behind the picture
      if (h.up || e.touches.length < 2) return;
      h.now = fingers(e);
      if (h.open) h.place?.();
      else if (h.now.spread < h.from.spread) h.from = h.now;
      else if (h.now.spread > h.from.spread * PIC_PINCH) open(h);
    }, options);
    const lift = (e) => {
      const h = held;
      if (!h) return;
      if (e.touches.length < 2 && !h.up) {
        h.up = true;
        if (h.place) settle(h);
      }
      if (!e.touches.length) held = null;
    };
    doc.addEventListener('touchend', lift, options);
    doc.addEventListener('touchcancel', lift, options);
    // Safari tells of the same fingers as a gesture too: not also the size of the letters (bookPinch)
    for (const name of ['gesturestart', 'gesturechange']) {
      doc.addEventListener(name, (e) => {
        if (!held) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      }, options);
    }
  }
  function picturesFromBook(doc) {
    // a book of text: a click on a picture of it
    doc.addEventListener('click', (e) => {
      if (state.view?.isFixedLayout || e.button !== 0 || state.editing) return;
      const el = e.target?.closest?.('img, image');
      if (!el || el.closest('a[href]') || !doc.getSelection()?.isCollapsed) return;
      if (smallSign(el.getBoundingClientRect())) return;
      // at the edge of the screen the click turns the page, also on a picture (footFromBook)
      if (placed(e) && turnSideAt(bookClickX(doc, e))) return;
      if (!openPicture(el)) return;
      e.preventDefault();
      e.stopImmediatePropagation();   // not also the bar under the book
    }, true);
    // A whole fixed EPUB page, or the rendered picture of a PDF or a single scan.
    doc.addEventListener('dblclick', (e) => {
      if (!state.view?.isFixedLayout || $('picView').open || e.target?.closest?.(TAP_OWN)) return;
      if (e.target?.closest?.('.textLayer span')) return;   // a word of a PDF's text: selected, as anywhere
      if (placed(e) && turnSideAt(bookClickX(doc, e))) return;   // two turns, not a picture
      const all = [...doc.querySelectorAll('img, image')];
      if (!state.book.pdf && (all.length !== 1 || doc.body.innerText.trim() || doc.querySelector('svg'))) {
        e.preventDefault();
        openPage(doc);
        return;
      }
      const area = (x) => { const r = x.getBoundingClientRect(); return r.width * r.height; };
      const el = e.target?.closest?.('img, image') || all.sort((a, b) => area(b) - area(a))[0];
      if (el && openPicture(el)) e.preventDefault();
    });
  }

  // ---------- bookmarks: a page kept ----------
  // The bookmark button (or B) keeps the page: where it starts, its chapter, its first words. On a page that
  // has one, the button is lit, and pressing it takes it off. Bookmarks are listed with the marks.
  function pageBookmarks() {
    const loc = state.view?.lastLocation;
    if (!loc?.cfi) return [];
    const CFI = foliate.CFI;
    const start = CFI.collapse(loc.cfi);
    const end = CFI.collapse(loc.cfi, true);
    return marks().filter((m) => m.kind === 'bookmark' && CFI.compare(m.cfi, start) >= 0 && CFI.compare(m.cfi, end) <= 0);
  }
  function renderBookmark() {
    $('btnBookmark').setAttribute('aria-pressed', String(!!state.book && pageBookmarks().length > 0));
  }
  function toggleBookmark() {
    const loc = state.view?.lastLocation;
    if (!state.book || !loc?.cfi || editPause()) return;
    const here = pageBookmarks();
    if (here.length) {
      for (const m of here) removeMark(m.cfi);
      toast(T('הסימנייה הוסרה'));
      return;
    }
    const index = state.view.renderer.getContents()[0]?.index ?? 0;
    const list = marks();
    list.push({
      cfi: foliate.CFI.collapse(loc.cfi), index, kind: 'bookmark', note: '', at: Date.now(),
      text: (loc.range?.toString() || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      chapter: (loc.tocItem?.label || '').trim(),
    });
    saveMarks(list);
    toast(T('העמוד נשמר בסימניות'));
  }
  $('btnBookmark').addEventListener('click', toggleBookmark);

  // ---------- the marks of a book, as Markdown ----------
  // The marks, notes and bookmarks, by chapter, in the order of the book: a file to keep, or to open in
  // md_viewer.
  // the chapter a section is in, for a mark that does not know it: the first entry of the contents that
  // opens the section, else the last one before it
  function chapterOf(index) {
    let before = '';
    let exact = '';
    const walk = (items) => {
      for (const it of items || []) {
        const at = state.book.resolveHref?.(it.href)?.index;
        if (at != null && at < index) before = (it.label || '').trim();
        if (at === index && !exact) exact = (it.label || '').trim();
        walk(it.subitems);
      }
    };
    walk(state.book?.toc);
    return exact || before;
  }
  function marksMarkdown() {
    const list = marks().sort((a, b) => foliate.CFI.compare(a.cfi, b.cfi));
    const day = new Date().toLocaleDateString(epvLang.locale, { day: 'numeric', month: 'long', year: 'numeric' });
    const out = ['# ' + state.title, ''];
    const author = $('bookAuthor').textContent;
    if (author) out.push(author, '');
    out.push(T('סימונים והערות מתוך הספר, {day}.', { day }), '');
    let chapter = null;
    const quote = (t) => t.split('\n').map((l) => '> ' + l).join('\n');
    for (const m of list) {
      const ch = m.chapter || chapterOf(m.index) || '';
      if (ch !== chapter) {
        chapter = ch;
        if (ch) out.push('## ' + ch, '');
      }
      if (m.kind === 'bookmark') {
        out.push(T('- **סימנייה:** {text}', { text: m.text ? m.text + '…' : '' }), '');
        continue;
      }
      out.push(quote(m.text), '');
      if (m.note) out.push((m.kind === 'ask' ? T('**הערה לתרגום:** ') : T('**הערה:** ')) + m.note, '');
    }
    return out.join('\n');
  }
  async function exportMarks() {
    if (!state.book) return;
    if (!marks().length) { toast(T('אין עדיין סימונים בספר')); return; }
    const text = epvLang.bare(marksMarkdown());
    const name = epvLang.bare(T('{title} — סימונים.md', { title: (state.title || T('ספר')).replace(/[\\/:*?"<>|]/g, ' ') }));
    if (window.showSaveFilePicker || STRIP_PICKS) {
      try {
        const fh = await pick('showSaveFilePicker', { id: 'epv-export', suggestedName: name, types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }] });
        const w = await fh.createWritable();
        await w.write(text);
        await w.close();
        toast(T('הסימונים נשמרו בקובץ {name}', { name: fh.name }));
      } catch (e) {
        if (e.name !== 'AbortError') toast(reason(e), 'error');
      }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    toast(T('הסימונים ירדו לתיקיית ההורדות'));
  }
  $('marksExport').addEventListener('click', exportMarks);

  // ---------- the menu of a right click in the book ----------
  // What can be done with the words selected - or, with none, with the paragraph under the pointer: copy,
  // mark, note, edit, search the book, read aloud from here; in a book of claude_translate, its source and a
  // note on the translation. With ⌥ (Alt) held, and off the text, the browser's own menu.
  function onBookMenu(e) {
    if (e.altKey || state.editing || state.view?.isFixedLayout) return;
    const doc = e.target.ownerDocument;
    const sel = doc.getSelection();
    // the words selected count when the click is on them; a click elsewhere is about the paragraph there
    const onSel = sel && !sel.isCollapsed && sel.rangeCount && sel.getRangeAt(0).intersectsNode(e.target);
    if (sel && !sel.isCollapsed && !onSel) sel.removeAllRanges();
    const text = onSel ? sel.toString().replace(/\s+/g, ' ').trim() : '';
    const para = text ? epvEdit.paragraphOf(sel.getRangeAt(0).startContainer) : epvEdit.paragraphOf(e.target);
    // code (a pre) is copied as it is, with its lines and their indentation: a block of it whole, or words
    // selected in one; only the blank lines around it are left out
    const asCode = (s) => s.replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '');
    const codeSel = text && [...doc.querySelectorAll('pre')].some((p) => sel.getRangeAt(0).intersectsNode(p)) ? asCode(sel.toString()) : '';
    const code = !text && para?.localName === 'pre';
    // the way back - before the jump, after it, and up to the book's library - also off the paragraphs
    const h = state.view?.history;
    const ways = [];
    if (h?.canGoBack) ways.push({ label: T('חזרה למקום שלפני הקפיצה'), run: () => jump(-1), hint: '⌘[' });
    if (h?.canGoForward) ways.push({ label: T('קדימה, למקום שאחרי הקפיצה'), run: () => jump(1), hint: '⌘]' });
    if (state.bookLib) ways.push({ label: T('לספרייה „{name}”', { name: state.bookLib.lib.name }), run: upFromBook, hint: '⌘↑' });
    if (!text && !para && !ways.length) return;
    e.preventDefault();
    hideBubble();
    const f = doc.defaultView.frameElement.getBoundingClientRect();
    if (!text && !para) { openMenu(ways, f.left + e.clientX, f.top + e.clientY); return; }
    const whole = () => {
      if (text) return;
      const r = textRangeOf(para);
      sel.removeAllRanges();
      sel.addRange(r);
    };
    const onSelection = (fn) => () => { whole(); bubbleDoc = doc; fn(); };
    const items = [];
    const add = (label, run, hint = '') => items.push({ label, run, hint });
    // on a mark (or words that touch one): delete it, or open it - its note, its words
    const caret = !onSel && doc.caretRangeFromPoint?.(e.clientX, e.clientY);
    const onMarks = onSel ? marksAt(doc, null, 0, sel.getRangeAt(0)) : caret ? marksAt(doc, caret.startContainer, caret.startOffset) : [];
    if (onMarks.length) {
      add(onMarks.length === 1 ? T('מחק את הסימון') : T('מחק את {n} הסימונים', { n: onMarks.length }), () => { sel.removeAllRanges(); deleteMarks(onMarks); });
      if (onMarks.length === 1) add(onMarks[0].mark.kind === 'ask' ? T('פתח את ההערה לתרגום') : onMarks[0].mark.note ? T('ההערה על הסימון') : T('הוסף הערה לסימון'),
        () => { sel.removeAllRanges(); openMark(onMarks[0].mark.cfi, onMarks[0].range, doc); });
      items.push(null);
    }
    if (text) add(T('העתק'), () => navigator.clipboard.writeText(codeSel || text).then(() => toast(T('הועתק'))), '⌘C');
    else if (code) add(T('העתק את הקוד'), () => navigator.clipboard.writeText(asCode(para.innerText)).then(() => toast(T('הקוד הועתק'))));
    else add(T('העתק את הפסקה'), () => navigator.clipboard.writeText(para.textContent.replace(/\s+/g, ' ').trim()).then(() => toast(T('הפסקה הועתקה'))));
    add(text ? T('סמן') : T('סמן את הפסקה'), onSelection(() => $('bubbleMark').click()));
    add(text ? T('הערה') : T('הערה על הפסקה'), onSelection(() => $('bubbleNote').click()));
    if (para) add(text ? T('ערוך') : T('ערוך את הפסקה'), onSelection(() => startEdit(doc)));
    items.push(null);
    if (text && text.length <= 60) {
      add(T('חפש בספר: „{text}”', { text }), () => {
        setSide(true);
        setPane('toc');
        $('searchInput').value = text;
        runSearch(text);
      });
    }
    if (para) add(T('הקרא מכאן'), () => ttsFrom(doc, para));
    if (sourceAtHand() && para) {
      items.push(null);
      add(T('מה כתוב במקור'), onSelection(() => $('bubbleSource').click()));
      if (askAtHand()) add(T('הערה לתרגום'), onSelection(() => $('bubbleAsk').click()));
    }
    if (ways.length) items.push(null, ...ways);
    openMenu(items, f.left + e.clientX, f.top + e.clientY);
  }
  // A menu of the reader's own, at (x, y) in this page: items { label, run, hint, disabled }; null - a line.
  // Its start edge at the pointer: in a right-to-left page, it opens to the pointer's left. Opened from the
  // keyboard (keys), its first item is in focus, for the arrows and Enter.
  function openMenu(items, x, y, keys = false) {
    const menu = $('bookMenu');
    menu.replaceChildren(...items.map((it) => {
      if (!it) return document.createElement('hr');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-item';
      b.disabled = !!it.disabled;
      const label = document.createElement('span');
      label.textContent = it.label;
      b.title = it.label;
      b.append(label);
      if (it.hint) {
        const k = document.createElement('kbd');
        k.className = 'keys';
        k.textContent = it.hint;
        b.append(k);
      }
      b.addEventListener('click', () => { menu.hidePopover(); it.run(); });
      return b;
    }));
    const note = document.createElement('p');
    note.className = 'menu-note';
    note.textContent = T('⌥ וקליק ימני — התפריט של הדפדפן');
    menu.append(note);
    if (!menu.matches(':popover-open')) menu.showPopover();
    // from the point on, as the interface reads: to its left in Hebrew, to its right in English
    menu.style.left = Math.min(innerWidth - menu.offsetWidth - 8, Math.max(8, LTR ? x : x - menu.offsetWidth)) + 'px';
    menu.style.top = Math.min(innerHeight - menu.offsetHeight - 8, Math.max(8, y)) + 'px';
    if (keys) menu.querySelector('.menu-item:not(:disabled)')?.focus({ preventScroll: true });
  }
  // where a menu opens for a right-click: at the pointer - or, from the keyboard (the menu key), at the thing in
  // focus: [x, y, from the keyboard]
  function menuPlace(e) {
    if (e.clientX || e.clientY) return [e.clientX, e.clientY, false];
    const r = (e.target instanceof Element ? e.target : document.body).getBoundingClientRect();
    return [LTR ? r.left : r.right, r.bottom, true];
  }

  // Right-click on the screens out of a book - the start screen, "כל הספריות", a library - where nothing has a
  // menu of its own: back, forward and up, each saying where to; in a library and in "כל הספריות", their
  // refresh. The browser's menu (⌥ and right-click) has a back and a forward of its own, which know nothing of
  // this tab's places. Over words selected, in a box to type in, or in a window over the page - the browser's.
  addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented || e.altKey || state.book) return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t || t.closest('input, textarea, select, [contenteditable], dialog, [popover], a[href]')) return;
    if (!getSelection().isCollapsed) return;
    e.preventDefault();
    const back = epvLibrary.canBack();
    const fwd = epvLibrary.canForward();
    const upTo = epvLibrary.upName();
    const items = [
      { label: back ? T('חזרה ל{place}', { place: epvLibrary.placeName(-1) }) : T('חזרה'), run: navBack, hint: '⌘[', disabled: !back },
      { label: fwd ? T('קדימה ל{place}', { place: epvLibrary.placeName(1) }) : T('קדימה'), run: navForward, hint: '⌘]', disabled: !fwd },
      { label: upTo ? T('רמה למעלה — {upTo}', { upTo }) : T('רמה למעלה'), run: navUp, hint: '⌘↑', disabled: !upTo },
    ];
    if (epvLibrary.current && !$('shelf').hidden) {
      if ($('shelfRefresh').getClientRects().length) items.push(null, { label: epvLibrary.current.virtual ? T('רענון כל הספריות') : T('רענון הספרייה מהתיקייה'), run: () => $('shelfRefresh').click() });
    } else if (epvLibrary.allShown) {
      items.push(null, { label: T('רענון כל הספריות'), run: () => $('allLibsRefresh').click() });
    }
    openMenu(items, ...menuPlace(e));
  });

  // ---------- marks and notes ----------
  // A mark is kept by the book's identifier: where it is (a CFI), the words, and a note. foliate-js draws it
  // on the page (an annotation); a click on it opens it; the side lists the book's marks.
  const MARK_COLORS = { mark: '#f2c94c', note: '#5aa9e6', ask: '#ef8a3a', bookmark: '#9b7bd4' };
  const marksKey = (bookId = state.bookId) => 'epv.marks:' + bookId;
  function parseMarks(raw) {
    try { const list = JSON.parse(raw); return Array.isArray(list) ? list : []; } catch (e) { return []; }
  }
  const marks = (bookId = state.bookId) => parseMarks(store.get(marksKey(bookId)));
  function saveMarks(list, bookId = state.bookId) {
    store.set(marksKey(bookId), list.length ? JSON.stringify(list) : null);
    if (bookId === state.bookId) {
      renderMarks();
      renderBookmark();
      epvSync.push(state.syncLib, bookId);
    } else syncListedBook(bookId).catch(() => {}); // local deletion survives an unavailable library
  }
  // A mark in another book can be deleted without opening it or requesting file access.
  async function syncListedBook(bookId) {
    for (const lib of await epvLibrary.list()) {
      const cache = await epvLibrary.cacheOf(lib.id);
      if (cache?.books?.some(b => b.bookId === bookId)) {
        epvSync.push(lib, bookId);
        return;
      }
    }
  }
  addEventListener('storage', e => {
    if (!e.key?.startsWith('epv.marks:')) return;
    if (state.book && e.key === marksKey()) {
      const current = new Set(marks().map(m => m.cfi));
      for (const m of parseMarks(e.oldValue)) if (!current.has(m.cfi)) undrawMark(state.view, m.cfi);
      renderMarks();
      renderBookmark();
    }
    if ($('marksDialog').open) renderAllMarks();
  });
  // A mark drawn in the book, or taken off it. A mark whose place is not in the chapter as it is now - it
  // came from another computer, or its paragraph was edited since - stays in the list, and is not drawn.
  // The marks (not the bookmarks) of a chapter's page under a point of it (node, offset), or touched by a range:
  // [{ mark, range }] - to delete them, or open them, from where they are.
  function marksAt(doc, node, offset, range) {
    const index = state.docs.get(doc);
    const out = [];
    for (const mark of marks()) {
      if (mark.kind === 'bookmark') continue;
      let r = null;
      try {
        const at = state.view.resolveCFI(mark.cfi);
        if (at.index === index) r = at.anchor(doc);
      } catch (e) { /* a mark this chapter cannot place */ }
      if (!r || r.collapsed) continue;
      const hit = range ? r.comparePoint(range.endContainer, range.endOffset) >= 0 && r.comparePoint(range.startContainer, range.startOffset) <= 0
        : r.comparePoint(node, offset) === 0;
      if (hit) out.push({ mark, range: r });
    }
    return out;
  }
  // A paragraph's text, as a range from its first letter to its last. A range of the paragraph element itself
  // - (p, 0) to (p, n) - foliate keeps as a point: a mark of it was drawn as nothing, and no click found it.
  function textRangeOf(el) {
    const doc = el.ownerDocument;
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let first = null;
    let last = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.trim()) { first ||= n; last = n; }
    const r = doc.createRange();
    if (first) { r.setStart(first, 0); r.setEnd(last, last.length); } else r.selectNodeContents(el);
    return r;
  }
  // Marks of a whole paragraph kept so before (as a point - see textRangeOf), made its text again once their
  // chapter is shown, so that they are drawn and can be clicked; the old one goes as deleted (on the other
  // computer too), the new one in its place, with its note and time.
  function repairMarks(index) {
    const doc = state.view?.renderer?.getContents?.().find((c) => c.index === index)?.doc;
    if (!doc) return;
    for (const m of marks()) {
      if (m.kind === 'bookmark') continue;
      let r = null;
      try {
        const at = state.view.resolveCFI(m.cfi);
        if (at.index === index) r = at.anchor(doc);
      } catch (e) { /* a mark this chapter cannot place */ }
      if (!r || !r.collapsed) continue;
      const node = r.startContainer.nodeType === 1 ? (r.startContainer.childNodes[r.startOffset] || r.startContainer) : r.startContainer;
      const para = epvEdit.paragraphOf(node);
      if (!para || !para.textContent.trim()) continue;
      let cfi = null;
      try { cfi = state.view.getCFI(index, textRangeOf(para)); } catch (e) { /* not placed */ }
      if (!cfi || cfi === m.cfi) continue;
      removeMark(m.cfi);
      saveMarks([...marks().filter((x) => x.cfi !== cfi), { ...m, cfi }]);
    }
  }
  function deleteMarks(found) {
    for (const { mark } of found) removeMark(mark.cfi);
    toast(found.length === 1 ? T('הסימון נמחק') : T('נמחקו {n} סימונים', { n: found.length }));
  }
  function drawMark(view, cfi) {
    try { Promise.resolve(view?.addAnnotation({ value: cfi })).catch(() => {}); } catch (e) { /* not drawn */ }
  }
  function undrawMark(view, cfi) {
    try { Promise.resolve(view?.deleteAnnotation({ value: cfi })).catch(() => {}); } catch (e) { /* not drawn */ }
  }
  function addMark(sel, kind, note = '') {
    const cfi = state.view.getCFI(sel.index, sel.range);
    const list = marks().filter((m) => m.cfi !== cfi);
    const mark = { cfi, index: sel.index, text: sel.range.toString().replace(/\s+/g, ' ').trim().slice(0, 600), note, kind, at: Date.now(), chapter: (state.view.getProgressOf(sel.index, sel.range)?.tocItem?.label || chapterOf(sel.index)).trim() };
    list.push(mark);
    saveMarks(list);
    drawMark(state.view, cfi);
    sel.doc.getSelection().removeAllRanges();
    hideBubble();
    return mark;
  }
  function removeMark(cfi, bookId = state.bookId) {
    // deleted here, deleted on the other computer too (sync.js)
    const goneKey = 'epv.marksGone:' + bookId;
    let gone = {};
    try { gone = JSON.parse(store.get(goneKey) || '{}'); } catch (e) { /* none */ }
    gone[cfi] = Date.now();
    store.set(goneKey, JSON.stringify(gone));
    saveMarks(marks(bookId).filter((m) => m.cfi !== cfi), bookId);
    if (bookId === state.bookId) undrawMark(state.view, cfi);
  }
  function openMark(cfi, range, doc) {
    const mark = marks().find((m) => m.cfi === cfi);
    if (!mark) return;
    const pop = $('markPop');
    pop.dataset.cfi = cfi;
    $('markQuote').textContent = mark.text;
    $('markText').value = mark.note || '';
    // a note on the translation: what was sent, and what claude_translate answered - its words are the
    // note there, not here, so they are not edited here
    const ask = mark.kind === 'ask';
    $('markText').hidden = ask;
    $('markSave').hidden = ask;
    $('markCt').hidden = !ask;
    if (ask) {
      const st = mark.ct?.status || 'open';
      $('markCtSent').textContent = mark.note;
      $('markCtStatus').textContent = CT_STATUS[st] || st;
      $('markCtStatus').dataset.status = st;
      $('markCtReply').textContent = mark.ct?.reply || '';
      $('markCtReply').hidden = !mark.ct?.reply;
      $('markCtAnswerBox').hidden = st !== 'ask' || !mark.ct?.id;
      $('markCtAnswer').value = '';
    }
    pop.showPopover();
    if (range && doc) placeNear(pop, range, doc);
    $('markText').focus();
  }
  // ---------- what claude_translate answered ----------
  // The round of notes rules on each note: fixed, a question back to the reader, or rejected, with a reply.
  // When a book of claude_translate opens (and when its marks are shown), the reader reads its notes and
  // puts the status and the reply on each of its marks. A mark from before it knew its note's number is
  // matched by its words.
  const CT_STATUS = { open: T('נשלחה, ממתינה לסבב ההערות'), sent: T('בסבב ההערות'), fixed: T('תוקן'), ask: T('שאלה אליך'), rejected: T('לא תוקן') };
  async function ctRefresh() {
    if (!state.generated || !state.ct.root || !(await granted(state.ct.root))) return;
    if (!state.ct.checked) await ctFindSlug();
    if (!state.ct.slug) return;
    const notes = await epvCT.readNotes(state.ct.root, state.ct.slug);
    if (!notes.length) return;
    const list = marks();
    let changed = false;
    for (const m of list) {
      if (m.kind !== 'ask') continue;
      const n = (m.ct?.id && notes.find((x) => x.id === m.ct.id))
        || notes.find((x) => x.note === m.note || (x.want && 'נוסח מוצע: ' + x.want === m.note));
      if (!n) continue;
      const ct = { slug: state.ct.slug, id: n.id, status: n.status, reply: n.reply || '' };
      if (JSON.stringify(ct) !== JSON.stringify(m.ct)) { m.ct = ct; changed = true; }
    }
    if (changed) saveMarks(list);
  }
  $('markCtSend').addEventListener('click', async () => {
    const cfi = $('markPop').dataset.cfi;
    const list = marks();
    const mark = list.find((m) => m.cfi === cfi);
    const answer = $('markCtAnswer').value.trim();
    if (!mark?.ct?.id || !answer) return;
    const ct = await ctReady('readwrite');
    if (!ct) return;
    try {
      const n = await epvCT.answerNote(ct.root, mark.ct.slug, mark.ct.id, answer);
      mark.note = n.note;
      mark.ct = { ...mark.ct, status: n.status };
      saveMarks(list);
      $('markPop').hidePopover();
      toast(T('התשובה נשלחה לפרוייקט התרגום-לוח הבקרה, וההערה חזרה לסבב ההערות'));
    } catch (e) {
      toast(T('התשובה לא נשלחה: {reason}', { reason: reason(e) }), 'error');
    }
  });
  for (const id of ['markCtAnswer']) $(id).addEventListener('keydown', (e) => e.stopPropagation());

  $('markSave').addEventListener('click', () => {
    const cfi = $('markPop').dataset.cfi;
    const list = marks();
    const mark = list.find((m) => m.cfi === cfi);
    if (mark) {
      mark.note = $('markText').value.trim();
      if (mark.kind !== 'ask') mark.kind = mark.note ? 'note' : 'mark';
      saveMarks(list);
      // drawn again in its colour
      undrawMark(state.view, cfi);
      drawMark(state.view, cfi);
    }
    $('markPop').hidePopover();
  });
  $('markDelete').addEventListener('click', () => {
    removeMark($('markPop').dataset.cfi);
    $('markPop').hidePopover();
  });
  $('markText').addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('markSave').click();
  });
  let bubbleMarks = [];   // the marks the words selected touch
  $('bubbleMark').addEventListener('click', () => {
    const sel = selected();
    if (!sel) return;
    if (bubbleMarks.length) {
      sel.doc.getSelection().removeAllRanges();
      hideBubble();
      deleteMarks(bubbleMarks);
      bubbleMarks = [];
      return;
    }
    addMark(sel, 'mark');
    toast(T('סומן'));
  });
  $('bubbleNote').addEventListener('click', () => {
    const sel = selected();
    if (!sel) return;
    const range = sel.range.cloneRange();
    const mark = addMark(sel, 'note');
    openMark(mark.cfi, range, sel.doc);
  });
  // The side's two panes of marks, as Readest's: "הערות" - the words marked, with a note or without, and the notes
  // on the translation - and "סימניות", the pages kept. One list, of the pane shown.
  function renderMarks() {
    const all = state.book ? marks() : [];
    const CFI = foliate.CFI;
    all.sort((a, b) => CFI.compare(a.cfi, b.cfi));
    const pages = $('side').dataset.pane === 'bookmarks';
    const list = all.filter((m) => (m.kind === 'bookmark') === pages);
    const count = (n) => (n ? '(' + n + ')' : '');
    $('bookmarksCount').textContent = count(all.filter((m) => m.kind === 'bookmark').length);
    $('marksCount').textContent = count(all.filter((m) => m.kind !== 'bookmark').length);
    const box = $('marksList');
    if (!list.length) {
      const p = document.createElement('div');
      p.className = 'marks-empty';
      p.textContent = pages ? T('אין עדיין סימניות בספר. כפתור הסימנייה בסרגל (או B) שומר את העמוד.')
        : T('אין עדיין הערות או סימונים שלך בספר. מסמנים טקסט ולוחצים "סמן" או "הערה".');
      box.replaceChildren(p);
      if (!pages) showBookNotes(box);
      return;
    }
    box.replaceChildren(...list.map((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mark-item';
      b.dataset.cfi = m.cfi;
      b.style.setProperty('--mark', MARK_COLORS[m.kind] || MARK_COLORS.mark);
      const q = document.createElement('q');
      q.textContent = m.kind === 'bookmark' ? T('סימנייה · {chapter}', { chapter: m.chapter || '' }) : m.text;
      b.append(q);
      if (m.kind === 'bookmark') {
        const t = document.createElement('small');
        t.textContent = m.text;
        b.append(t);
      }
      if (m.note) {
        const n = document.createElement('small');
        n.textContent = (m.kind === 'ask' ? T('לתרגום: ') : '') + m.note;
        b.append(n);
      }
      if (m.kind === 'ask') {
        const st = document.createElement('small');
        st.className = 'mark-ct ' + (m.ct?.status || 'open');
        st.textContent = (CT_STATUS[m.ct?.status || 'open'] || '') + (m.ct?.reply ? ' — ' + m.ct.reply : '');
        b.append(st);
      }
      const x = document.createElement('span');
      x.className = 'mark-x';
      x.textContent = '×';
      x.title = T('מחק סימון');
      b.append(x);
      return b;
    }));
    if (!pages) showBookNotes(box);
  }

  // ---------- the book's own notes, under the reader's ----------
  // Every note the book refers to - a link marked as one (noteref), or a raised number linking inside the book -
  // with its text, in the order of the book; a click goes to the place in the text that refers to it. Read once
  // for each book, the first time "הערות" is shown.
  const NOTE_BLOCK = 'aside, li, p, div, section, dd, td';
  function refersToNote(a) {
    const href = a.getAttribute('href') || '';
    if (!href.includes('#') || /^[a-z][\w+.-]*:/i.test(href)) return false;
    const types = (a.getAttributeNS(EPUB_NS, 'type') || '').split(/\s+/);
    const roles = (a.getAttribute('role') || '').split(/\s+/);
    if (types.includes('backlink') || roles.includes('doc-backlink')) return false;
    // a link inside a note is the way back to the text
    if (a.closest('aside, [role~="doc-footnote"], [role~="doc-endnote"], [role~="doc-endnotes"]')) return false;
    for (let el = a.parentElement; el; el = el.parentElement) {
      if (/\b(footnotes?|endnotes?|rearnotes?)\b/.test(el.getAttributeNS(EPUB_NS, 'type') || '')) return false;
    }
    if (types.includes('noteref') || roles.includes('doc-noteref')) return true;
    const sup = (el) => el?.localName === 'sup';
    return sup(a) || sup(a.parentElement) || (a.children.length === 1 && sup(a.children[0]));
  }
  // the note's text, from the place the link leads to: the block around it, without its way back
  function noteText(el) {
    while (el.parentElement && el.parentElement !== el.ownerDocument.body && !el.matches(NOTE_BLOCK)) el = el.parentElement;
    const copy = el.cloneNode(true);
    for (const back of copy.querySelectorAll('a')) {
      const kind = (back.getAttributeNS(EPUB_NS, 'type') || '') + ' ' + (back.getAttribute('role') || '');
      if (/backlink/.test(kind) || /^\s*[\d*†‡§]+[.)]?\s*$/.test(back.textContent)) back.remove();
    }
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }
  async function readBookNotes(book) {
    if (book.pdf) return [];   // a PDF has no notes of an EPUB's kind - and reading all its pages is long
    const docs = new Map();
    const docOf = async (i) => {
      if (!docs.has(i)) docs.set(i, book.sections[i].createDocument().catch(() => null));
      return docs.get(i);
    };
    const notes = [];
    const seen = new Set();
    for (let i = 0; i < book.sections.length; i++) {
      const doc = await docOf(i);
      if (!doc) continue;
      for (const a of doc.querySelectorAll('a[href]')) {
        if (!refersToNote(a)) continue;
        const href = book.sections[i].resolveHref?.(a.getAttribute('href')) ?? a.getAttribute('href');
        if (seen.has(href)) continue;
        seen.add(href);
        let text = '';
        try {
          const target = await book.resolveHref(href);
          const noteDoc = target && await docOf(target.index);
          const el = noteDoc && typeof target.anchor === 'function' ? target.anchor(noteDoc) : null;
          if (el?.nodeType === 1) text = noteText(el);
        } catch (e) { /* a link that leads nowhere */ }
        if (!text) continue;
        const range = doc.createRange();
        range.selectNodeContents(a);
        let cfi = null;
        try { cfi = state.view.getCFI(i, range); } catch (e) { continue; }
        notes.push({ label: a.textContent.trim(), text, cfi });
      }
    }
    return notes;
  }
  function showBookNotes(box) {
    const book = state.book;
    if (!book || !state.view) return;
    if (state.bookNotes?.book !== book) {
      state.bookNotes = { book, list: null };
      readBookNotes(book).then((list) => {
        if (state.bookNotes?.book !== book) return;
        state.bookNotes.list = list;
        if ($('side').dataset.pane === 'marks') renderMarks();
      }).catch(() => { if (state.bookNotes?.book === book) state.bookNotes.list = []; });
    }
    const list = state.bookNotes.list;
    if (list && !list.length) return;   // a book without notes: nothing to say about them
    const head = document.createElement('div');
    head.className = 'book-notes-head';
    head.textContent = list ? T('הערות הספר ({n})', { n: list.length }) : T('קורא את הערות הספר…');
    box.append(head);
    for (const n of list || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mark-item book-note';
      b.dataset.cfi = n.cfi;
      b.style.setProperty('--mark', 'var(--border-strong)');
      const q = document.createElement('q');
      q.textContent = n.text;
      const t = document.createElement('small');
      t.textContent = T('הערה {label}', { label: n.label });
      b.append(q, t);
      box.append(b);
    }
  }
  $('marksList').addEventListener('click', (e) => {
    const b = e.target.closest('.mark-item');
    if (!b) return;
    if (e.target.closest('.mark-x')) { removeMark(b.dataset.cfi); return; }
    if (editPause()) return;
    state.view?.goTo(b.dataset.cfi);
    if (innerWidth <= 820) setSide(false);
  });
  function setPane(pane) {
    $('side').dataset.pane = pane;
    for (const x of document.querySelectorAll('.side-tabs button')) x.setAttribute('aria-pressed', String(x.dataset.pane === pane));
    if (pane === 'sofar') renderSoFar(true);
    else if (pane !== 'toc') renderMarks();
    if (pane === 'marks') ctRefresh().catch(() => {});
  }
  for (const b of document.querySelectorAll('.side-tabs button')) b.addEventListener('click', () => setPane(b.dataset.pane));

  // ---------- "עד כאן": what is written in the book up to the page read ----------
  // Of a book with a personal summary (bookcard.js: honestOf, contentsOf), its chapters read so far, each with
  // what is written in it - up to the chapter of the page shown, which is named and not told; nothing past it.
  // A side tab of its own, only for such a book. After two weeks and more away from the book, a line at the
  // foot of the page offers it, until a page is turned.
  const SOFAR_BREAK = 14 * 24 * 3600 * 1000;
  let sofar = null;        // { book, chapters: [{ ...chapter, index, anchor }] }
  let sofarDrawn = '';     // the chapters the pane shows, as a key: drawn again only when they change
  const oneSpace = (s) => s.replace(/\s+/g, ' ');
  const sofarText = new WeakMap();   // a chapter's document -> its text, spaces as one
  // Where a chapter starts in its document, in letters of the text before it (spaces as one): its first words
  // (a part of a long chapter), its anchor, else the document's start. Not found: never reached.
  function startOf(doc, c) {
    if (c.find) {
      if (!sofarText.has(doc)) sofarText.set(doc, oneSpace(doc.body.textContent));
      const i = sofarText.get(doc).indexOf(oneSpace(c.find).trim());
      return i < 0 ? Infinity : i;
    }
    if (!c.anchor) return 0;
    let node = null;
    try { node = c.anchor(doc); } catch (e) { /* none */ }
    if (node === doc.body) return 0;
    if (!node?.nodeType || !doc.body.contains(node)) return Infinity;
    return textBefore(doc, node, null);
  }
  function textBefore(doc, node, offset) {
    const r = doc.createRange();
    r.setStart(doc.body, 0);
    if (offset === null) r.setEndBefore(node);
    else r.setEnd(node, offset);
    return oneSpace(r.toString()).length;
  }
  // the chapters before the page shown, and the one it is in
  function readSoFar() {
    const loc = state.view?.lastLocation;
    const index = loc?.section?.current ?? state.view?.renderer?.index;
    if (!sofar || sofar.book !== state.book || !(index >= 0)) return null;
    const range = loc?.range;
    const doc = range?.startContainer?.ownerDocument;
    let here = -1;
    sofar.chapters.forEach((c, k) => {
      if (c.index < index) here = k;
      else if (c.index === index) {
        if (!doc?.body) { if (!c.find && !c.anchor) here = k; return; }   // a page of pictures: its chapter's start
        let at = 0;
        try { at = doc.body.contains(range.startContainer) ? textBefore(doc, range.startContainer, range.startOffset) : 0; } catch (e) { /* the page's start */ }
        if (startOf(doc, c) <= at) here = k;
      }
    });
    return { before: here < 0 ? [] : sofar.chapters.slice(0, here), here: sofar.chapters[here] || null };
  }
  // Only "הספרים שלי" indexes summaries on import. Folder libraries read the EPUB on demand, even on the site.
  const useEmbeddedSummary = () => state.source?.kind === 'zip' && !window.epvInApp?.isMine(state.source.handle);
  async function soFarChapters(book) {
    if (book.pdf) return [];   // the summaries are of EPUB books
    let meta = {};
    try { meta = await epvLibrary.readMeta(state.source); } catch (e) { /* the identifier foliate-js reads */ }
    if (state.book !== book) return [];
    const identifier = meta.identifier || book.metadata?.identifier;
    const embedded = useEmbeddedSummary() && await epvBook.embeddedSummary(state.source, identifier);
    if (state.book !== book) return [];
    const entry = embedded || epvCard.honestOf({ identifier, bookId: state.bookId, title: meta.title || state.title, name: state.source?.name });
    const data = entry && (entry.chapters || await epvCard.contentsOf(entry.contents));
    const chapters = [];
    for (const c of data?.chapters || []) {
      let to = null;
      try { to = c.href ? book.resolveHref(c.href) : null; } catch (e) { /* not in this book */ }
      if (to && to.index >= 0) chapters.push({ ...c, index: to.index, anchor: !c.find && c.href.includes('#') ? to.anchor : null });
    }
    return chapters;
  }
  // `away`: how long since the book was read last, anywhere
  let sofarAway = 0;   // of the book open, until a page is turned
  async function loadSoFar(book, away) {
    sofarAway = away;
    sofar = null;
    sofarDrawn = '';
    $('sofar').replaceChildren();
    hideSoFarNote();
    const chapters = await soFarChapters(book);
    if (state.book !== book) return;
    $('sofarTab').hidden = !chapters.length;
    if (!chapters.length) {
      if ($('side').dataset.pane === 'sofar') setPane('toc');
      return;
    }
    sofar = { book, chapters };
    if ($('side').dataset.pane === 'sofar') renderSoFar(true);
    // back after a long while, in the middle of the book: the line at the foot of the page
    if (away > SOFAR_BREAK && readSoFar()?.before.some((c) => c.summary)) {
      $('sofarNoteText').textContent = T('עברו {time} מאז שקראת בספר.', { time: awayText(away) });
      $('sofarNote').hidden = false;
    }
  }
  function awayText(ms) {
    const days = ms / 864e5;
    if (days < 60) { const w = Math.floor(days / 7); return w === 2 ? T('שבועיים') : T('{w} שבועות', { w }); }
    if (days < 365) { const m = Math.floor(days / 30.4); return m === 2 ? T('חודשיים') : T('{m} חודשים', { m }); }
    const y = Math.floor(days / 365);
    return y === 1 ? T('שנה') : y === 2 ? T('שנתיים') : T('{y} שנים', { y });
  }
  function hideSoFarNote() {
    $('sofarNote').hidden = true;
  }
  // on a phone the summaries are read from the device as the app starts - after the book, at times
  addEventListener('epv-summaries', () => {
    if (state.book && !sofar) loadSoFar(state.book, sofarAway);
  });
  $('sofarNoteHide').addEventListener('click', hideSoFarNote);
  $('sofarNoteGo').addEventListener('click', () => {
    hideSoFarNote();
    setSide(true);
    setPane('sofar');
  });
  // The pane: each chapter read, its title (a click opens it) and what is written in it; then the chapter of
  // the page, named. Drawn again when the page moves to another chapter; at its latest chapter.
  function renderSoFar(force) {
    const box = $('sofar');
    const at = readSoFar();
    if (!at) { box.replaceChildren(); sofarDrawn = ''; return; }
    const key = at.before.length + ':' + (at.here?.title || '');
    if (!force && key === sofarDrawn) return;
    sofarDrawn = key;
    const told = at.before.filter((c) => c.summary).length;
    const head = Object.assign(document.createElement('h3'), { className: 'sofar-head', textContent: T('מה היה עד כאן') });
    const sub = Object.assign(document.createElement('p'), { className: 'sofar-sub' });
    sub.textContent = !told ? T('מהתקציר האישי של הספר') : told === 1 ? T('מהתקציר האישי של הספר · פרק אחד') : T('מהתקציר האישי של הספר · {told} פרקים', { told });
    const list = document.createElement('ol');
    list.className = 'sofar-list';
    for (const c of at.before) {
      const li = document.createElement('li');
      li.style.setProperty('--depth', String(Math.min(c.depth || 0, 3)));
      const t = Object.assign(document.createElement('button'), { type: 'button', className: 'sofar-title', textContent: c.title, dir: 'auto' });
      t.title = T('פתח את הספר בתחילת הפרק');
      t.addEventListener('click', () => goSoFar(c));
      li.append(t);
      if (c.summary) li.append(Object.assign(document.createElement('p'), { className: 'sofar-text', textContent: c.summary, dir: 'auto' }));
      list.append(li);
    }
    const end = Object.assign(document.createElement('p'), { className: 'sofar-here' });
    if (at.here) {
      end.append(Object.assign(document.createElement('span'), { textContent: at.here.title, dir: 'auto' }), T(' · אתה כאן. מה שאחרי לא מוצג.'));
    } else end.textContent = T('עוד לא הגעת לפרק הראשון שבתקציר.');
    if (!at.before.length && at.here) end.append(T(' זה הפרק הראשון: מה שכתוב בו יופיע כאן כשתעבור לפרק הבא.'));
    box.replaceChildren(head, sub, list, end);
    // at the last chapter read: what was just before is what is wanted after a break
    const last = list.lastElementChild;
    box.scrollTop = last ? last.offsetTop - 8 : 0;
  }
  async function goSoFar(c) {
    if (editPause()) return;
    await state.view?.goTo((c.find && await firstHit(c.find)) || c.href);
    if (innerWidth <= 820) setSide(false);
  }
  function watchMarks(view) {
    // the marks of a chapter, drawn when it comes into view; their colour; a click on one opens it
    view.addEventListener('create-overlay', (e) => {
      repairMarks(e.detail.index);
      for (const m of marks()) if (m.index === e.detail.index && m.kind !== 'bookmark') drawMark(view, m.cfi);
    });
    view.addEventListener('draw-annotation', (e) => {
      const m = marks().find((x) => x.cfi === e.detail.annotation.value);
      e.detail.draw(foliate.Overlayer.highlight, { color: MARK_COLORS[m?.kind] || MARK_COLORS.mark });
    });
    view.addEventListener('show-annotation', (e) => {
      const { value, range } = e.detail;
      openMark(value, range, range?.startContainer?.ownerDocument);
    });
  }

  // ---------- claude_translate: the source of a paragraph, and a note on the translation ----------
  // The source of a translated book, and notes on its translation, are offered only where the source is at
  // hand: claude_translate's folder already connected (when a fix is saved, ctConnect), with this book in it.
  // The reader never sends anyone looking through folders for a source. After a restart Chrome may ask once
  // to allow the folder again - one click on its own question, nothing to find.
  // A book built since claude_translate puts its source in it (make_epub.py: claude_translate/source.json) has
  // it at hand always; an older one, with the folder connected. A note on the translation is written into the
  // folder, so it needs the folder.
  function askAtHand() {
    return !!(state.generated && state.ct.root && (state.ct.slug || !state.ct.checked));
  }
  function sourceAtHand() {
    return !!(state.generated && (state.ctBook || askAtHand()));
  }
  // the source the book carries: { he, src }, as the folder's two files - or null
  async function bookSourceOf(book, source) {
    const item = book.resources?.manifest?.find((m) => m.id === 'ct-source');
    if (!item) return null;
    try {
      const data = JSON.parse(await source.loadText(item.href));
      if (data?.version === 1 && data.bookId && data.bookId === book.metadata?.identifier && data.pages) {
        const pages = new Map();
        book.sections.forEach(({ id }, index) => {
          const rows = data.pages[id];
          if (!Array.isArray(rows)) return;
          const valid = rows.filter(b => Number.isInteger(b?.i) && typeof b.src === 'string' && b.src.trim()
            && typeof b.he === 'string');
          if (valid.length) pages.set(index, valid);
        });
        return pages.size ? { pages } : null;
      }
      return Array.isArray(data?.he) && Array.isArray(data?.src) ? { he: data.he, src: data.src } : null;
    } catch (e) {
      return null;
    }
  }
  // the blocks of the book in front: from the book itself, else from the folder (asking to read it)
  async function sourceData() {
    if (state.ctBook) return state.ctBook;
    const ct = await ctReady('read');
    if (!ct) return null;
    try {
      return await ctBlocks(ct);
    } catch (e) {
      toast(T('הטקסט של הספר בפרוייקט התרגום-לוח הבקרה לא נקרא: {reason}', { reason: reason(e) }), 'error');
      return null;
    }
  }
  // The book's folder in claude_translate, with the permission asked for - read for the source, write for a
  // note. Null, with the reason said, if not.
  async function ctReady(mode) {
    if (!askAtHand()) return null;   // not offered then (askAtHand)
    const root = state.ct.root;
    try {
      if ((await root.queryPermission({ mode })) !== 'granted' && (await root.requestPermission({ mode })) !== 'granted') {
        toast(T('לא ניתנה הרשאה לתיקייה של פרוייקט התרגום-לוח הבקרה'), 'error');
        return null;
      }
    } catch (e) {
      toast(reason(e), 'error');
      return null;
    }
    if (!state.ct.checked) await ctFindSlug();
    if (!state.ct.slug) {
      renderParallel();   // not this book's folder: the source is not offered any more
      toast(T('בתיקייה של פרוייקט התרגום-לוח הבקרה אין ספר עם המזהה של הספר הזה'), 'error');
      return null;
    }
    return { root, slug: state.ct.slug };
  }
  const ctCache = new Map();   // slug -> { he, src }
  async function ctBlocks(ct) {
    if (!ctCache.has(ct.slug)) {
      const [he, src] = await Promise.all([epvCT.readData(ct.root, ct.slug, 'he_blocks.json'), epvCT.readData(ct.root, ct.slug, 'src_blocks.json').catch(() => [])]);
      ctCache.set(ct.slug, { he, src });
    }
    return ctCache.get(ct.slug);
  }
  // a block's HTML, as text with its few tags (i, b, sup...) and nothing else
  function blockFragment(html) {
    const doc = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
    const keep = new Set(['I', 'B', 'EM', 'STRONG', 'SUP', 'SUB', 'BR', 'SMALL']);
    for (const el of [...doc.body.querySelectorAll('*')].reverse()) {
      if (!keep.has(el.tagName)) el.replaceWith(...el.childNodes);
      else for (const { name } of [...el.attributes]) el.removeAttribute(name);
    }
    return [...doc.body.childNodes].map((n) => document.importNode(n, true));
  }
  let sourceAt = { data: null, i: -1 };
  async function showSource(i) {
    const data = sourceAt.data;
    if (!data || i < 0 || i >= data.he.length) return;
    sourceAt.i = i;
    const src = data.src.find((b) => b.i === i) ?? data.src[i];
    $('sourceWhere').textContent = [T('בלוק {i}', { i }), src?.kind].filter(Boolean).join(' · ');
    $('sourceBody').replaceChildren(...(src ? blockFragment(src.src) : [document.createTextNode(T('אין לבלוק הזה מקור.'))]));
    $('sourceHe').replaceChildren(...blockFragment((data.he.find((b) => b.i === i) ?? data.he[i])?.src));
    $('sourcePrev').disabled = i <= 0;
    $('sourceNext').disabled = i >= data.he.length - 1;
  }
  $('bubbleSource').addEventListener('click', async () => {
    const sel = selected();
    if (!sel?.para) return;
    const data = await sourceData();
    if (!data) return;
    const k = epvCT.locateBlock(data.he, sel.para.textContent);
    if (k < 0) { toast(T('הפסקה לא נמצאה בטקסט של פרוייקט התרגום-לוח הבקרה'), 'error'); return; }
    sourceAt = { data, i: -1 };
    await showSource(data.he[k].i ?? k);
    hideBubble();
    $('sourcePop').showPopover();
    placeNear($('sourcePop'), sel.range, sel.doc);
  });
  $('sourcePrev').addEventListener('click', () => showSource(sourceAt.i - 1));

  // ---------- reading side by side: the source under each paragraph ----------
  // In a book of claude_translate, the button with two lines of text shows under every paragraph its block
  // in the source, all through the chapter (and the next ones, while it is on). The paragraphs are matched
  // to blocks as "מקור" matches one, in order.
  state.parallel = store.get('epv.parallel') === '1';
  const ctTexts = new WeakMap();   // the blocks of a book -> the texts of its Hebrew blocks
  function plainSource(html) {
    return blockFragment(html).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
  }
  async function annotateParallel(doc) {
    if (!state.parallel || !state.generated || !doc || state.pageSources) return;
    let data = state.ctBook;
    if (!data) {
      if (!state.ct.root || !(await granted(state.ct.root))) return;
      if (!state.ct.checked) await ctFindSlug();
      if (!state.ct.slug) return;
      data = await ctBlocks({ root: state.ct.root, slug: state.ct.slug });
    }
    if (!ctTexts.has(data)) ctTexts.set(data, epvCT.blockTexts(data.he));
    const texts = ctTexts.get(data);
    let from = -1;
    for (const el of doc.body.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, dd, dt')) {
      if (epvEdit.paragraphOf(el) !== el || !el.textContent.trim() || el.hasAttribute('data-epv-src')) continue;
      const k = epvCT.locateBlock(data.he, el.textContent, texts, from);
      // A paragraph that is not one of the book's blocks may share words with the block found for the
      // paragraph before it: a block is the source of one paragraph, unless the words are its words exactly.
      if (k < 0 || (k === from && texts[k] !== epvCT.flat(el.textContent))) continue;
      from = k;
      const i = data.he[k].i ?? k;
      const src = data.src.find((b) => b.i === i) ?? data.src[i];
      const text = plainSource(src?.src);
      if (text) el.setAttribute('data-epv-src', text);
    }
  }
  function clearParallel() {
    for (const c of state.view?.renderer?.getContents?.() || []) c.doc.querySelectorAll('[data-epv-src]').forEach((el) => el.removeAttribute('data-epv-src'));
  }
  // Fixed text boxes cannot expand to include another paragraph. Read the pairs outside
  // the page and follow the actual spine resources, including both pages of a spread.
  function closePageSource() {
    $('pageSource').hidden = true;
    $('sourceRows').replaceChildren();
    delete $('sourceRows').dataset.pages;
  }
  function renderPageSource(selectedIndex) {
    if ($('pageSource').hidden || !state.pageSources || !state.view?.isFixedLayout) return;
    const r = state.view.renderer;
    const indices = state.flow === 'scrolled' ? [selectedIndex ?? r.index] : r.getContents()
      .filter(({ doc }) => doc?.defaultView?.frameElement?.offsetWidth)
      .map(({ doc }) => state.docs.get(doc)).filter(Number.isInteger).sort((a, b) => a - b);
    const rows = $('sourceRows');
    if (!indices.length || rows.dataset.pages === indices.join()) return;
    rows.dataset.pages = indices.join();
    rows.replaceChildren();
    for (const index of indices) {
      const heading = document.createElement('h3');
      heading.textContent = T('עמוד {n}', { n: index + 1 });
      rows.append(heading);
      const blocks = state.pageSources.get(index);
      if (!blocks) {
        const empty = document.createElement('p');
        empty.className = 'empty-source';
        empty.textContent = T('לעמוד הזה אין טקסט מקור.');
        rows.append(empty);
        const next = [...state.pageSources.keys()].find(i => i > index);
        if (next != null && indices.length === 1) {
          const jump = document.createElement('button');
          jump.className = 'btn ghost';
          jump.textContent = T('לעמוד הבא עם מקור ({next})', { next: next + 1 });
          jump.addEventListener('click', () => state.view.goTo(next));
          rows.append(jump);
        }
        continue;
      }
      for (const block of blocks) {
        const pair = document.createElement('article');
        pair.dataset.page = index;
        pair.dataset.block = block.i;
        for (const [text, dir] of [[block.src, 'auto'], [block.he, 'rtl']]) {
          if (!text) continue;
          const p = document.createElement('p');
          p.dir = dir;
          p.append(...blockFragment(text));
          pair.append(p);
        }
        rows.append(pair);
      }
    }
    rows.scrollTop = 0;
    if (indices.length > 1 && indices.includes(r.index)) {
      rows.querySelectorAll('h3')[indices.indexOf(r.index)].scrollIntoView({ block: 'start' });
    }
  }
  $('closePageSource').addEventListener('click', () => {
    closePageSource();
    renderParallel();
    footUp(true, true);
    $('btnParallel').focus({ preventScroll: true });
  });
  async function toggleParallel() {
    if (state.pageSources && state.view?.isFixedLayout) {
      if ($('pageSource').hidden) {
        $('pageSource').hidden = false;
        renderPageSource();
      } else closePageSource();
      renderParallel();
      return;
    }
    if (!state.generated || editPause()) return;
    if (!state.parallel) {
      if (!(await sourceData())) return;
      state.parallel = true;
      store.set('epv.parallel', '1');
      for (const c of state.view.renderer.getContents()) await annotateParallel(c.doc);
      toast(T('המקור מוצג מתחת לכל פסקה'));
    } else {
      state.parallel = false;
      store.set('epv.parallel', null);
      clearParallel();
    }
    renderParallel();
  }
  // the button says what it does: show the source, or hide it
  // A book's own buttons in the bar: editing - its text, or its pages in a book of fixed pages - pressed while
  // the text is edited, and saying so; the place to the other device - a book with an identifier.
  function renderBookBtns() {
    const b = $('btnEditBook');
    const pages = !!state.view?.isFixedLayout;
    const editing = !!state.editing;
    const name = pages ? T('עריכת עמודים') : editing ? T('סיום עריכת הספר') : T('עריכת ספר');
    b.setAttribute('aria-pressed', String(editing));
    b.setAttribute('aria-label', name);
    b.title = pages ? T('עריכת עמודים: מחיקת עמודים ושינוי הסדר שלהם')
      : editing ? T('סיום עריכת הספר (כמו "סגור")')
        : T('עריכת ספר: תיקון הטקסט — כמה פסקאות שרוצים, ושמירה אחת בסוף.\nלתיקון משפט אחד: מסמנים אותו, ולוחצים על "ערוך" שמופיע לידו.');
    $('btnHandoff').hidden = !state.bookId;
    renderRecord();
  }
  // the open book, to be recorded, and the chapter it is open at
  const recordHere = () => ({ handle: state.source.handle, file: state.source.file, name: state.source.name, title: shownTitle(), bookId: state.bookId,
    here: state.view?.lastLocation?.section?.current ?? -1 });
  const renderRecord = () => window.epvRecord?.show(!!state.book && !state.book.pdf && state.source?.kind === 'zip' && ttsLang() === 'he');
  function renderParallel() {
    if (state.pageSources && state.view?.isFixedLayout) {
      const on = !$('pageSource').hidden;
      const button = $('btnParallel');
      button.hidden = false;
      button.setAttribute('aria-pressed', String(on));
      button.setAttribute('aria-controls', 'pageSource');
      button.title = button.ariaLabel = on ? T('הסתר את המקור') : T('הצג את המקור והתרגום של העמוד');
      return;
    }
    $('btnParallel').removeAttribute('aria-controls');
    $('btnParallel').hidden = !sourceAtHand();
    const on = !!(state.parallel && state.generated);
    $('btnParallel').setAttribute('aria-pressed', String(on));
    $('btnParallel').title = on ? T('הסתר את המקור שמתחת לפסקאות') : T('קריאה מקבילה: מתחת לכל פסקה — המקור שלה, בשפה שממנה הספר תורגם');
    $('btnParallel').setAttribute('aria-label', on ? T('הסתר את המקור') : T('הצג את המקור מתחת לכל פסקה'));
  }
  $('btnParallel').addEventListener('click', toggleParallel);
  $('sourceNext').addEventListener('click', () => showSource(sourceAt.i + 1));

  let asking = null;   // the selection a note on the translation is written about
  $('bubbleAsk').addEventListener('click', () => {
    const sel = selected();
    if (!sel?.para) return;
    asking = sel;
    $('askQuote').textContent = sel.range.toString().replace(/\s+/g, ' ').trim();
    $('askText').value = '';
    $('askWant').value = '';
    hideBubble();
    $('askPop').showPopover();
    placeNear($('askPop'), sel.range, sel.doc);
    $('askText').focus();
  });
  for (const id of ['askText', 'askWant']) $(id).addEventListener('keydown', (e) => e.stopPropagation());
  $('askCancel').addEventListener('click', () => $('askPop').hidePopover());
  $('askSend').addEventListener('click', async () => {
    const sel = asking;
    const note = $('askText').value.trim();
    const want = $('askWant').value.trim();
    if (!sel) return;
    if (!note && !want) { toast(T('כדאי לכתוב מה לא בסדר, או נוסח מוצע'), 'error'); return; }
    const ct = await ctReady('readwrite');
    if (!ct) return;
    try {
      const data = await ctBlocks(ct);
      const k = epvCT.locateBlock(data.he, sel.para.textContent);
      if (k < 0) throw new epvCT.NotRecorded(T('הפסקה לא נמצאה בטקסט של פרוייקט התרגום-לוח הבקרה'));
      // the words marked, as they stand in the block's text, and where they start in it
      const quote = epvCT.flat(sel.range.toString());
      const blockText = epvCT.textOf(data.he[k].src).text;
      const pos = blockText.indexOf(quote);
      if (!quote || pos < 0) throw new epvCT.NotRecorded(T('המילים שסומנו לא נמצאו כמו שהן בטקסט של פרוייקט התרגום-לוח הבקרה'));
      const entry = await epvCT.addNote(ct.root, ct.slug, { i: data.he[k].i ?? k, quote, pos, note, want });
      const mark = addMark(sel, 'ask', note || 'נוסח מוצע: ' + want);
      // the mark knows its note in claude_translate, to show what the round of notes answers
      const list = marks();
      const kept = list.find((m) => m.cfi === mark.cfi);
      if (kept) {
        kept.ct = { slug: ct.slug, id: entry.id, status: entry.status, reply: '' };
        saveMarks(list);
      }
      $('askPop').hidePopover();
      toast(T('ההערה נרשמה בפרוייקט התרגום-לוח הבקרה, לסבב ההערות של הספר'));
    } catch (e) {
      console.error(e);
      toast(T('ההערה לא נרשמה: {reason}', { reason: reason(e) }), 'error');
    }
  });

  // ---------- editing the book ----------
  // From "עריכת ספר" in the file menu, or "ערוך" at words selected: every paragraph of the book can be edited
  // in place - a click puts the caret in it - one after another, in any chapter, and nothing is written until
  // "שמור בספר" (⌘S), as in the pages' window of a book of fixed pages. Enter finishes a paragraph, Esc puts it
  // back as it was before it was opened; turning pages, the contents and the search work all the while.
  //
  // A paragraph finished is written at once into its chapter's new source, in the memory (edit.js: commit -
  // the same checks as ever), and the chapter is read from there when it comes into view again (open). The
  // save writes every chapter changed into the book in one go, and each paragraph changed into the list of
  // fixes of claude_translate.
  //
  // state.editing: { source, texts: href -> the chapter's source as it stands now, pending: href -> the new
  // source of a chapter changed, orig: href -> its source before, fixes: [{ id, href, before, after }] - a
  // paragraph changed, its words before and now, active: the paragraph open now, touched / origNodes: the
  // paragraphs changed on the page shown and what they held before, fromPending: chapters shown from the
  // edits, saving, told: whether the tab was told of changes not saved, picked: the picture marked { doc, unit },
  // cuts: how many pictures were deleted, cutPics: their references { base: the chapter, ref } }
  const hrefOfDoc = (doc) => state.book?.sections[state.docs.get(doc)]?.id ?? null;
  const paraChanged = (a) => !!a?.session && (a.para.textContent !== a.session.before || a.para.childNodes.length !== a.snapshot.length);
  function editDirty() {
    const ed = state.editing;
    return !!ed && (ed.pending.size > 0 || paraChanged(ed.active));
  }

  function beginEdit() {
    if (state.editing) return state.editing;
    if (!state.book || !state.view || state.view.isFixedLayout) return null;
    hideBubble();
    if (tts.on) ttsStop();
    state.editing = {
      source: state.source, texts: new Map(), pending: new Map(), orig: new Map(), fixes: [], nextId: 1,
      active: null, touched: new Set(), origNodes: new Map(), fromPending: new WeakSet(), saving: false, told: false,
      picked: null, cuts: 0, cutPics: [],
    };
    for (const c of state.view.renderer?.getContents?.() || []) chapterText(hrefOfDoc(c.doc)).catch(() => {});
    renderCtNote();
    renderEditBar();
    $('editBar').hidden = false;
    document.body.classList.add('editing');
    renderBookBtns();
    tellShell();
    return state.editing;
  }

  // the chapter's source as it stands in the editing: changed, or as in the book (read once)
  async function chapterText(href) {
    const ed = state.editing;
    if (!ed || !href) return null;
    if (!ed.texts.has(href)) {
      const text = await state.source.loadText(href);
      if (state.editing === ed && !ed.texts.has(href) && typeof text === 'string') ed.texts.set(href, text);
    }
    return ed.texts.get(href) ?? null;
  }

  // A chapter comes into view while editing: the paragraph open in the one before is finished, and the
  // paragraphs changed in this one - shown from the edits - are marked.
  function editLoaded(doc, index) {
    const ed = state.editing;
    if (ed.active && ed.active.doc !== doc) leavePara(true);
    const href = state.book?.sections[index]?.id;
    if (ed.pending.has(href)) {
      ed.fromPending.add(doc);
      const fixes = ed.fixes.filter((f) => f.href === href);
      for (const el of doc.body?.querySelectorAll(epvEdit.BLOCKS) || []) {
        if (!fixes.length) break;
        if (epvEdit.paragraphOf(el) !== el) continue;
        const k = fixes.findIndex((f) => f.after === el.textContent);
        if (k >= 0) el.dataset.epvFix = String(fixes.splice(k, 1)[0].id);
      }
    }
    chapterText(href).catch(() => {});
  }

  // The paragraph becomes the one open for editing. Synchronous when its chapter's source is at hand: from a
  // press, the browser then puts the caret where the press was.
  function openPara(doc, para) {
    const ed = state.editing;
    const href = hrefOfDoc(doc);
    const item = state.book.resources?.manifest?.find((m) => m.href === href);
    let session;
    try {
      const text = ed.texts.get(href);
      if (typeof text !== 'string') throw new epvEdit.EditError(T('המקור של הפרק לא נמצא בספר'));
      session = epvEdit.prepare(para, text, item?.mediaType || 'application/xhtml+xml');
    } catch (e) {
      toast(e instanceof epvEdit.EditError ? reason(e) : T('אי אפשר לערוך כאן: {reason}', { reason: reason(e) }), 'error');
      return false;
    }
    const snapshot = [...para.childNodes].map((n) => n.cloneNode(true));
    if (!ed.origNodes.has(para)) ed.origNodes.set(para, snapshot.map((n) => n.cloneNode(true)));
    ed.active = { doc, para, session, href, snapshot };
    para.contentEditable = 'plaintext-only';
    if (para.contentEditable !== 'plaintext-only') para.contentEditable = 'true';
    para.spellcheck = false;
    editChanged();
    return true;
  }

  // The paragraph open is finished: its change kept (written into its chapter's new source, in the memory),
  // or put back as it was when it was opened.
  function leavePara(keep) {
    const ed = state.editing;
    const a = ed?.active;
    if (!a) return;
    ed.active = null;
    a.para.removeAttribute('contenteditable');
    a.para.removeAttribute('spellcheck');
    if (!keep) a.para.replaceChildren(...a.snapshot);
    else if (paraChanged(a)) {
      try {
        const text = epvEdit.commit(a.session, a.para);
        epvEdit.settle(a.session, a.para);
        if (!ed.orig.has(a.href)) ed.orig.set(a.href, ed.texts.get(a.href));
        ed.texts.set(a.href, text);
        bookWords = null;
        if (text === ed.orig.get(a.href)) ed.pending.delete(a.href);
        else ed.pending.set(a.href, text);
        ed.touched.add(a.para);
        // the paragraph's words before the first change and now: one record however many times it is opened
        const after = a.para.textContent;
        let fix = ed.fixes.find((f) => String(f.id) === a.para.dataset.epvFix);
        if (!fix) {
          fix = { id: ed.nextId++, href: a.href, before: a.session.before, after };
          ed.fixes.push(fix);
          a.para.dataset.epvFix = String(fix.id);
        }
        fix.after = after;
        if (fix.before === fix.after) {
          ed.fixes.splice(ed.fixes.indexOf(fix), 1);
          delete a.para.dataset.epvFix;
        }
      } catch (e) {
        console.error(e);
        a.para.replaceChildren(...a.snapshot);
        toast(T('השינוי בפסקה לא נשמר: {reason}', { reason: reason(e) }), 'error');
      }
    }
    a.doc.getSelection()?.removeAllRanges();
    editChanged();
  }

  // moving inside the book while editing: the paragraph open is finished first, its change kept
  function editPause() {
    if (state.editing && !state.editing.saving) {
      leavePara(true);
      unpickPicture();
    }
    return false;
  }

  // a press on a paragraph while editing opens it; a press beside the paragraphs finishes the one open
  function onEditPointer(e) {
    const ed = state.editing;
    if (!ed || ed.saving || e.button !== 0) return;
    const doc = e.target.ownerDocument;
    // a picture: marked, to be deleted (and its chapter's source read meanwhile)
    const found = pictureUnit(e.target);
    if (found) {
      e.preventDefault();
      leavePara(true);
      pickPicture(doc, found);
      chapterText(hrefOfDoc(doc)).catch(() => {});
      return;
    }
    unpickPicture();
    const para = epvEdit.paragraphOf(e.target);
    const target = para && para.textContent.trim() ? para : null;
    if (target && ed.active?.para === target) return;
    leavePara(true);
    if (!target) return;
    if (ed.texts.has(hrefOfDoc(doc))) { openPara(doc, target); return; }
    // the chapter's source not read yet: read, and the caret put where the press was
    e.preventDefault();
    const { clientX: x, clientY: y } = e;
    chapterText(hrefOfDoc(doc)).then(() => {
      if (state.editing !== ed || ed.active || !openPara(doc, target)) return;
      target.focus();
      const r = doc.caretRangeFromPoint?.(x, y);
      if (r && target.contains(r.startContainer)) {
        doc.getSelection().removeAllRanges();
        doc.getSelection().addRange(r);
      }
    }).catch((err) => toast(T('אי אפשר לערוך כאן: {reason}', { reason: reason(err) }), 'error'));
  }

  // ----- a picture deleted -----
  // A press on a picture while editing marks it (a frame), with "מחק תמונה" over it - Delete does the same, Esc
  // or a press anywhere else lets it go. Deleted, the picture leaves the page at once with its frame: each parent
  // that holds nothing but it (and, in a figure, its caption) - no empty box is left, and no caption without
  // its picture. Its chapter's new source, in the memory, has it no more (edit.js: cut - checked as a paragraph
  // is), and the save writes it with the paragraphs changed; the picture's file leaves the book too when no
  // other file of the book names it, never the cover (pages.js: unusedPictures). A small sign in a line (under
  // 48 pixels each way, as picturesFromBook tells them) is part of its paragraph, not a picture.
  const UNIT_STOP = /^(html|body|section|article|main|aside|nav|header|footer)$/;
  // the picture at a press, and what goes with it: { pic, unit }
  function pictureUnit(target) {
    let el = target?.closest?.('picture') || target?.closest?.('img');
    if (!el) {
      el = target?.closest?.('svg');
      while (el?.parentElement?.closest('svg')) el = el.parentElement.closest('svg');
    }
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 48 && r.height < 48) return null;
    let unit = el;
    for (let p = unit.parentElement; p && !UNIT_STOP.test(p.localName); p = p.parentElement) {
      const alone = [...p.childNodes].every((n) => n === unit || n.nodeType === 8 || (n.nodeType === 3 && !n.data.trim())
        || (n.nodeType === 1 && (n.localName === 'br' || (n.localName === 'figcaption' && p.localName === 'figure'))));
      if (!alone) break;
      unit = p;
    }
    return { pic: el, unit };
  }
  // marked: the picture in its frame - a figure whole, with the caption that goes with it
  function pickPicture(doc, { pic, unit }) {
    const ed = state.editing;
    unpickPicture();
    const mark = unit.querySelector('figcaption') ? unit : pic;
    ed.picked = { doc, pic, unit, mark };
    mark.dataset.epvPicked = '';
    placePicDelete();
    renderEditBar();
  }
  function unpickPicture() {
    const ed = state.editing;
    const p = ed?.picked;
    if (!p) return;
    ed.picked = null;
    p.mark.removeAttribute('data-epv-picked');
    $('picDelete').hidden = true;
    renderEditBar();
  }
  // "מחק תמונה" at the top of the picture marked, in its middle, kept on the book's stage; a picture the
  // page turned away from is let go
  function placePicDelete() {
    const p = state.editing?.picked;
    const b = $('picDelete');
    if (!p) { b.hidden = true; return; }
    const f = p.doc.defaultView?.frameElement?.getBoundingClientRect();
    const r = p.pic.getBoundingClientRect();
    const s = $('stage').getBoundingClientRect();
    const left = (f?.left || 0) + r.left;
    const top = (f?.top || 0) + r.top;
    if (!p.unit.isConnected || !f || left + r.width <= s.left || left >= s.right || top + r.height <= s.top || top >= s.bottom) {
      unpickPicture();
      return;
    }
    b.hidden = false;
    const mid = (Math.max(left, s.left) + Math.min(left + r.width, s.right)) / 2;
    b.style.left = Math.min(Math.max(mid - b.offsetWidth / 2, s.left + 8), s.right - b.offsetWidth - 8) + 'px';
    b.style.top = Math.min(Math.max(top + 10, s.top + 8), s.bottom - b.offsetHeight - 8) + 'px';
  }
  async function deletePicked() {
    const ed = state.editing;
    const p = ed?.picked;
    if (!p || ed.saving) return;
    const href = hrefOfDoc(p.doc);
    const item = state.book.resources?.manifest?.find((m) => m.href === href);
    let out;
    try {
      const text = await chapterText(href);
      if (state.editing !== ed || ed.picked !== p) return;
      if (typeof text !== 'string') throw new epvEdit.EditError(T('המקור של הפרק לא נמצא בספר'));
      out = epvEdit.cut(p.unit, text, item?.mediaType || 'application/xhtml+xml');
    } catch (e) {
      toast(e instanceof epvEdit.EditError ? reason(e) : T('התמונה לא נמחקה: {reason}', { reason: reason(e) }), 'error');
      return;
    }
    unpickPicture();
    if (!ed.orig.has(href)) ed.orig.set(href, ed.texts.get(href));
    ed.texts.set(href, out.text);
    ed.pending.set(href, out.text);
    ed.fromPending.add(p.doc);   // "סגור" brings it back: the chapter read again from the book
    for (const ref of out.refs) ed.cutPics.push({ base: href, ref });
    ed.cuts++;
    p.unit.remove();
    editChanged();
  }
  $('picDelete').addEventListener('click', deletePicked);

  // "ערוך" at words selected: the book in editing, with this paragraph open and the words still selected,
  // so that typing replaces them
  async function startEdit(doc) {
    hideBubble();
    const sel = doc.getSelection();
    const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    const para = epvEdit.paragraphOf(range?.startContainer);
    if (!para || !state.docs.has(doc)) return;
    const ed = beginEdit();
    if (!ed || ed.active?.para === para) return;
    leavePara(true);
    try {
      await chapterText(hrefOfDoc(doc));
    } catch (e) {
      toast(T('אי אפשר לערוך כאן: {reason}', { reason: reason(e) }), 'error');
      return;
    }
    if (state.editing !== ed || !openPara(doc, para)) return;
    para.focus();
    if (range) { sel.removeAllRanges(); sel.addRange(range); }
  }

  function renderEditBar() {
    const ed = state.editing;
    if (!ed) return;
    const open = !!ed.active;
    $('editHintIdle').hidden = open || !!ed.picked;
    $('editHintPara').hidden = !open;
    $('editHintPic').hidden = open || !ed.picked;
    const n = ed.fixes.length + (paraChanged(ed.active) && !ed.active.para.dataset.epvFix ? 1 : 0);
    $('editCount').textContent = [!n ? '' : n === 1 ? T('פסקה אחת שונתה') : T('{n} פסקאות שונו', { n }),
      !ed.cuts ? '' : ed.cuts === 1 ? T('תמונה אחת נמחקה') : T('{cuts} תמונות נמחקו', { cuts: ed.cuts })].filter(Boolean).join(' · ');
    $('editSave').disabled = ed.saving || !editDirty();
  }
  // after every change: the bar, and the tab's mark of changes not saved
  function editChanged() {
    const ed = state.editing;
    if (!ed) return;
    renderEditBar();
    const dirty = editDirty();
    if (dirty !== ed.told) {
      ed.told = dirty;
      tellShell();
    }
  }

  // the keys of the editing, in a chapter: Esc and ⌘S anywhere in it, and Enter in the paragraph open - the
  // other keys there are the paragraph's (the tab strip's go on to onKey)
  function onEditKey(e) {
    const ed = state.editing;
    if (!ed) return;
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') {
      e.preventDefault();
      e.stopPropagation();
      saveEdit();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (ed.active) leavePara(false); else if (ed.picked) unpickPicture(); else closeEdit();
      return;
    }
    if (ed.picked && !ed.active && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      e.stopPropagation();
      deletePicked();
      return;
    }
    if (!ed.active?.para.contains(e.target) || (inShell && keyOfStrip(e))) return;
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      leavePara(true);
    }
  }
  // and on the page around the book (the bar, the side): Esc - unless it closes something open there
  addEventListener('keydown', (e) => {
    const ed = state.editing;
    if (!ed) return;
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') { e.preventDefault(); saveEdit(); return; }
    if (e.defaultPrevented || document.querySelector('[popover]:popover-open, dialog[open]') || e.target?.closest?.('input, textarea, select')) return;
    if (ed.picked && !ed.active && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      deletePicked();
      return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (ed.active) leavePara(false); else if (ed.picked) unpickPicture(); else closeEdit();
  });

  // The editing over: the page shown as it stands (saved, or put back), nothing open, nothing marked.
  function endEdit() {
    const ed = state.editing;
    if (!ed) return;
    if (ed.active) {
      ed.active.para.removeAttribute('contenteditable');
      ed.active.para.removeAttribute('spellcheck');
      ed.active.doc.getSelection()?.removeAllRanges();
    }
    ed.picked?.mark.removeAttribute('data-epv-picked');
    $('picDelete').hidden = true;
    for (const c of state.view?.renderer?.getContents?.() || []) {
      for (const el of c.doc.querySelectorAll('[data-epv-fix]')) el.removeAttribute('data-epv-fix');
    }
    state.editing = null;
    repDone = null;
    bookWords = null;
    if (rep) renderReplaceDo();
    $('editBar').hidden = true;
    $('editSave').textContent = T('שמור בספר');
    document.body.classList.remove('editing');
    renderBookBtns();
    tellShell();
  }

  // "סגור" (Esc): with changes not saved, asking first - and then the page shown as the book has it
  async function closeEdit() {
    const ed = state.editing;
    if (!ed || ed.saving) return;
    if (editDirty() && !confirm(ed.cuts ? T('השינויים בספר לא נשמרו. לסגור בלי לשמור?') : T('התיקונים בטקסט של הספר לא נשמרו. לסגור בלי לשמור?'))) return;
    leavePara(false);
    // A chapter shown from the edits is read again from the book: the book opens again, at the same place.
    // Otherwise each paragraph changed on the page gets back what it held.
    const shown = state.view?.renderer?.getContents?.() || [];
    const reopen = shown.some((c) => ed.fromPending.has(c.doc));
    if (!reopen) for (const el of ed.touched) if (el.isConnected) el.replaceChildren(...ed.origNodes.get(el));
    endEdit();
    if (!reopen) return;
    const source = state.source;
    const cfi = state.view?.lastLocation?.cfi;
    await openWith(async () => source);
    if (cfi && state.source === source) await state.view?.goTo(cfi)?.catch?.(() => {});
  }

  // "שמור בספר" (⌘S): every chapter changed written into the book in one go - and in a book of
  // claude_translate, each paragraph changed into its list of fixes too
  async function saveEdit() {
    const ed = state.editing;
    if (!ed || ed.saving) return;
    leavePara(true);
    if (!ed.pending.size) {
      endEdit();
      toast(T('לא היה שינוי'));
      return;
    }
    ed.saving = true;
    renderEditBar();
    $('editSave').textContent = T('שומר…');
    const n = ed.fixes.length;
    const cuts = ed.cuts;
    try {
      // claude_translate's folder is asked for writing first, while the key press still counts as the reader's
      const ct = state.generated && n ? await ctWritable() : null;
      let files = [...ed.pending].map(([name, data]) => ({ name, data }));
      let removed = [];
      if (ed.cutPics.length) {
        // the book's own permission too, before the whole book is read for the pictures no file names now
        if (state.source.handle && !(await epvBook.canWrite(state.source.handle))) throw new Error(T('לא ניתנה הרשאה לכתוב לספר.'));
        const out = await epvPages.unusedPictures(state.source, ed.cutPics, ed.pending).catch((e) => { console.error(e); return null; });
        if (out) {
          files = files.concat(out.files);
          removed = out.removed;
        }
      }
      const how = await epvBook.writeFiles(state.source, files, removed);
      const fixes = ed.fixes.map(({ before, after }) => ({ before, after }));
      ed.saving = false;
      endEdit();
      if (how !== 'file') {
        toast(n + cuts > 1 ? T('אין גישה לכתוב לקובץ: הספר עם השינויים ירד לתיקיית ההורדות')
          : n ? T('אין גישה לכתוב לקובץ: הספר עם התיקון ירד לתיקיית ההורדות')
          : T('אין גישה לכתוב לקובץ: הספר עם השינוי ירד לתיקיית ההורדות'), 'error');
        return;
      }
      // a book claude_translate builds: its list of fixes holds words, not pictures - a new build brings them back
      const back = !cuts || !state.generated ? '' : cuts > 1 ? T('. בנייה חדשה של הספר בפרוייקט התרגום תחזיר אותן') : T('. בנייה חדשה של הספר בפרוייקט התרגום תחזיר אותה');
      if (!ct) {
        const saved = n > 1 ? T('{n} תיקונים נשמרו בספר', { n }) : n ? T('התיקון נשמר בספר') : T('השינוי נשמר בספר');
        toast((n && cuts > 1 ? T('{saved} ו־{cuts} תמונות נמחקו', { saved, cuts }) : n && cuts ? T('{saved} והתמונה נמחקה', { saved })
          : cuts > 1 ? T('{cuts} תמונות נמחקו מהספר', { cuts }) : cuts ? T('התמונה נמחקה מהספר') : saved) + back);
        return;
      }
      const failed = [];
      for (const f of fixes) {
        try {
          await epvCT.recordFix(ct.root, ct.slug, f.before, f.after, whyText());
        } catch (e) {
          console.error(e);
          failed.push(reason(e));
        }
      }
      if (!failed.length) {
        const saved = n > 1 ? T('{n} תיקונים נשמרו בספר וברשימת התיקונים של פרוייקט התרגום-לוח הבקרה', { n })
          : T('התיקון נשמר בספר וברשימת התיקונים של פרוייקט התרגום-לוח הבקרה');
        toast(!cuts ? saved : cuts > 1 ? T('{saved}. {cuts} תמונות נמחקו, בנייה חדשה של הספר בפרוייקט התרגום תחזיר אותן', { saved, cuts })
          : T('{saved}. התמונה נמחקה, בנייה חדשה של הספר בפרוייקט התרגום תחזיר אותה', { saved }));
      } else {
        toast(n === 1 ? T('התיקון נשמר בספר. בפרוייקט התרגום-לוח הבקרה הוא לא נרשם: {why}', { why: failed[0] })
          : failed.length === n ? T('{n} תיקונים נשמרו בספר. בפרוייקט התרגום-לוח הבקרה הם לא נרשמו: {why}', { n, why: failed[0] })
          : T('{n} תיקונים נשמרו בספר. בפרוייקט התרגום-לוח הבקרה {failed} מהם לא נרשמו: {why}', { n, failed: failed.length, why: failed[0] }), 'error');
      }
    } catch (e) {
      console.error(e);
      ed.saving = false;
      $('editSave').textContent = T('שמור בספר');
      renderEditBar();
      const why = reason(e);
      toast(n + cuts > 1 ? T('השינויים לא נשמרו: {why}', { why }) : n ? T('התיקון לא נשמר: {why}', { why }) : T('המחיקה לא נשמרה: {why}', { why }), 'error');
    }
  }
  $('editSave').addEventListener('click', saveEdit);
  $('editCancel').addEventListener('click', closeEdit);

  // ---------- replacing words in the whole book ----------
  // From the search of a book: "החלפה בכל הספר…" finds the words searched for as whole words in every chapter
  // (replace.js), with the letters a Hebrew word may have before it, and offers the words of the book close to them
  // in meaning (words.js) - each with what to put in its place, none of them marked. Every place is shown as it is
  // and as it will be, and can be left out. "החלף" puts them all into the editing of the book (beginEdit), as if
  // each paragraph was edited by hand: nothing is written until "שמור בספר", and the last replacing can be undone.
  //
  // rep: { query, forms: [{ word, prefix, on, to, head }], places: [{ index, href, number, text, hit, form, off }],
  // shown: how many places are listed }
  const PLACES = 200;    // listed at a time
  let rep = null;
  let repRun = 0;
  let repDone = null;    // the last replacing, to be undone: { ed, chapters, count }
  let bookWords = null;  // { source, counts }: the words of the book, counted once - again after a change
  const canReplace = () => !!state.book && !state.book.pdf && !!state.view && !state.view.isFixedLayout;
  const oneWord = (q) => /^[א-ת]{2,}$/.test(epvReplace.plain(q).s);

  // every chapter, as its text stands now (with the changes not saved yet), one after another
  async function* chaptersNow(stop) {
    for (const [index, section] of state.book.sections.entries()) {
      if (!section.createDocument) continue;
      const doc = await section.createDocument();
      if (stop()) return;
      if (!doc?.body) continue;
      for (const s of doc.querySelectorAll('script')) s.remove();
      yield { index, href: section.id, doc };
    }
  }
  async function wordsOfBook(stop) {
    if (bookWords?.source === state.source) return bookWords.counts;
    const source = state.source;
    const counts = new Map();
    for await (const { doc } of chaptersNow(stop)) epvReplace.countWords(doc.body, counts);
    if (stop()) return null;
    bookWords = { source, counts };
    return counts;
  }
  // The words of the book close in meaning to the one word searched for, under what was found.
  async function offerNear(query, run) {
    if (!canReplace() || !oneWord(query)) return;
    const stop = () => run !== searchRun;
    try {
      if (!(await epvWords.ready()) || stop()) return;
      const counts = await wordsOfBook(stop);
      if (!counts) return;
      const list = (await epvWords.near(epvReplace.plain(query).s, counts)).filter((x) => !x.form);
      if (stop()) return;
      const box = $('searchNear');
      box.replaceChildren(T('קרובות במשמעות:'), ...list.map(({ word }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.word = word;
        b.append(word);
        return b;
      }));
      box.hidden = !list.length;
    } catch (e) { console.error(e); }
  }
  $('searchNear').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $('searchInput').value = b.dataset.word;
    $('searchInput').focus();
    runSearch(b.dataset.word);
  });

  function closeReplace() {
    repRun++;
    rep = null;
    $('replacePane').hidden = true;
    $('replaceOpen').setAttribute('aria-expanded', 'false');
  }
  async function openReplace() {
    const query = $('searchInput').value.trim();
    if (!query || !canReplace()) return;
    editPause();
    state.view.clearSearch?.();   // the places outlined on the page: the text under them is about to change
    $('replaceTo').value = '';
    $('replacePane').hidden = false;
    $('replaceOpen').setAttribute('aria-expanded', 'true');
    $('replaceTo').focus();
    await scanReplace(query);
  }
  // The places in the book, read again: with `kept`, the words marked and what replaces them stay.
  async function scanReplace(query, kept) {
    const run = ++repRun;
    const stop = () => run !== repRun || !canReplace();
    rep = null;
    renderReplace();
    const plain = epvReplace.plain(query).s;
    try {
      let near = [];
      if (oneWord(query) && await epvWords.ready() && !stop()) near = await epvWords.near(plain, (await wordsOfBook(stop)) || new Map());
      if (stop()) return;
      const words = [query, ...near.map((x) => x.word)];
      // letters before a short word often make another word ("לב" in "שלב"): then they are not marked at first
      const forms = [{ word: query, prefix: false, on: true }, { word: query, prefix: true, on: plain.length > 3 }];
      for (const x of near) forms.push({ word: x.word, near: true, on: false, to: '', head: x.form ? T('צורות אחרות של המילה') : T('מילים קרובות במשמעות') });
      const places = [];
      for await (const { index, href, doc } of chaptersNow(stop)) {
        for (const { number, text, hits } of epvReplace.find(doc.body, words)) {
          for (const hit of hits) {
            const form = forms.find((f) => f.word === hit.word && (f.near || f.prefix === !!hit.prefix));
            places.push({ index, href, number, text, hit, form, off: false });
          }
        }
      }
      if (stop()) return;
      for (const f of forms) {
        const was = kept?.find((k) => k.word === f.word && !!k.prefix === !!f.prefix);
        if (was) Object.assign(f, { on: was.on, to: was.to });
        f.count = places.filter((p) => p.form === f).length;
        f.seen = [...new Set(places.filter((p) => p.form === f).map((p) => p.hit.prefix + p.hit.word))];
      }
      rep = { query, forms: forms.filter((f) => f.count), places, shown: PLACES };
    } catch (e) {
      console.error(e);
      if (!stop()) toast(T('הספר לא נקרא: {reason}', { reason: reason(e) }), 'error');
      return;
    }
    renderReplace();
  }
  const toOf = (form) => (form.near ? form.to : $('replaceTo').value.trim());
  const chosen = () => (rep?.places || []).filter((p) => p.form.on && !p.off && toOf(p.form));

  function renderReplace() {
    const forms = $('replaceForms');
    forms.replaceChildren();
    if (!rep) {
      forms.textContent = T('קורא את הספר…');
      $('replacePlaces').replaceChildren();
      renderReplaceDo();
      return;
    }
    let head = '';
    rep.forms.forEach((f, i) => {
      const name = f.head || T('מה להחליף');
      if (name !== head) {
        const h = document.createElement('div');
        h.className = 'replace-head';
        h.textContent = head = name;
        forms.append(h);
      }
      const row = document.createElement('div');
      row.className = 'replace-form';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.id = 'replaceForm' + i;
      box.checked = f.on;
      const label = document.createElement('label');
      label.htmlFor = box.id;
      label.textContent = f.prefix ? T('עם אותיות לפניה: {names}{x}', { names: f.seen.slice(0, 4).join(', '), x: f.seen.length > 4 ? '…' : '' }) : f.word;
      const n = document.createElement('small');
      n.textContent = f.count;
      row.append(box, label, n);
      if (f.near) {   // a word of its own, with what replaces it: "חברים" is not replaced as "חבר" is
        const to = document.createElement('input');
        to.type = 'text';
        to.dir = 'auto';
        to.autocomplete = 'off';
        to.value = f.to;
        to.hidden = !f.on;
        to.setAttribute('aria-label', T('להחליף את „{word}” ב־', { word: f.word }));
        to.placeholder = T('להחליף ב־');
        to.addEventListener('input', () => { f.to = to.value.trim(); renderPlaces(); });
        row.append(to);
        box.addEventListener('change', () => { to.hidden = !box.checked; if (box.checked) to.focus(); });
      }
      box.addEventListener('change', () => { f.on = box.checked; renderPlaces(); });
      forms.append(row);
    });
    if (!rep.forms.length) forms.textContent = T('„{query}” לא נמצא בספר כמילה שלמה.', { query: rep.query });
    renderPlaces();
  }
  function renderReplaceDo() {
    const n = chosen().length;
    $('replaceDo').disabled = !n || !!state.editing?.saving || !!state.editing?.replacing;
    $('replaceDo').textContent = !n ? T('החלף') : n === 1 ? T('החלף מקום אחד') : T('החלף {n} מקומות', { n });
    const done = repDone && repDone.ed === state.editing ? repDone : null;
    $('replaceDone').hidden = !done;
    if (done) $('replaceDone').firstElementChild.textContent = done.count === 1 ? T('הוחלף מקום אחד · עוד לא נשמר בקובץ') : T('הוחלפו {count} מקומות · עוד לא נשמר בקובץ', { count: done.count });
  }
  function renderPlaces() {
    const list = $('replacePlaces');
    list.replaceChildren();
    renderReplaceDo();
    const all = rep.places.filter((p) => p.form.on);
    let chapter = -1;
    for (const p of all.slice(0, rep.shown)) {
      if (p.index !== chapter) {
        chapter = p.index;
        const h = document.createElement('div');
        h.className = 'replace-head';
        h.textContent = state.view.getProgressOf(p.index)?.tocItem?.label?.trim() || '—';
        list.append(h);
      }
      const row = document.createElement('div');
      row.className = 'replace-place';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !p.off;
      const { start, end, from, prefix } = p.hit;
      const a = Math.max(0, p.text.lastIndexOf(' ', from - 30) + 1);
      const z = p.text.indexOf(' ', end + 30);
      const go = document.createElement('button');
      go.type = 'button';
      go.dir = 'auto';
      const was = document.createElement('del');
      was.textContent = p.text.slice(from, end);
      const to = toOf(p.form);
      const now = document.createElement('ins');
      now.textContent = to ? p.text.slice(from, start) + epvReplace.joined(prefix, to) : '';
      go.append((a ? '…' : '') + p.text.slice(a, from), was, ...(to ? [' ', now] : []), p.text.slice(end, z < 0 ? undefined : z) + (z < 0 ? '' : '…'));
      go.title = T('למקום בספר');
      go.addEventListener('click', () => goPlace(p));
      box.setAttribute('aria-label', T('להחליף כאן: {text}', { text: was.textContent }));
      box.addEventListener('change', () => { p.off = !box.checked; renderReplaceDo(); });
      row.append(box, go);
      list.append(row);
    }
    if (all.length > rep.shown) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'btn';
      more.textContent = T('הצג עוד ({n})', { n: all.length - rep.shown });
      more.addEventListener('click', () => { rep.shown += PLACES; renderPlaces(); });
      list.append(more);
    }
  }
  async function goPlace(p) {
    editPause();
    try {
      const section = state.book.sections[p.index];
      const doc = await section.createDocument();
      for (const s of doc.querySelectorAll('script')) s.remove();
      const para = doc.body.querySelectorAll('*')[p.number];
      const cfi = foliate.CFI.joinIndir(section.cfi ?? foliate.CFI.fake.fromIndex(p.index), foliate.CFI.fromRange(epvReplace.rangeOf(para, p.hit)));
      if (innerWidth <= 820) setSide(false);
      await state.view?.goTo(cfi);
    } catch (e) { console.error(e); toast(T('המקום לא נמצא בספר'), 'error'); }
  }

  const shownDoc = (href) => (state.view?.renderer?.getContents?.() || []).find((c) => hrefOfDoc(c.doc) === href)?.doc;
  // the paragraph's record in the editing: its words before the first change and now (as leavePara keeps it)
  function recordFix(ed, href, para, shown, before, after) {
    let fix = para.dataset.epvFix ? ed.fixes.find((f) => String(f.id) === para.dataset.epvFix) : ed.fixes.find((f) => f.href === href && f.after === before);
    const was = fix ? fix.after : null;
    if (!fix) {
      fix = { id: ed.nextId++, href, before, after };
      ed.fixes.push(fix);
    }
    fix.after = after;
    if (shown) para.dataset.epvFix = String(fix.id);
    return { fix, was };
  }

  async function replaceNow() {
    const list = chosen().map((p) => ({ ...p, to: toOf(p.form) }));
    if (!list.length || state.editing?.saving || state.editing?.replacing) return;
    const kept = rep.forms.map(({ word, prefix, on, to }) => ({ word, prefix, on, to }));
    const query = rep.query;
    const ed = beginEdit();
    if (!ed) return;
    ed.replacing = true;
    renderReplaceDo();
    const chapters = [];
    const failed = [];
    let count = 0;
    try {
      for (const href of new Set(list.map((p) => p.href))) {
        const here = list.filter((p) => p.href === href);
        const index = here[0].index;
        const type = state.book.resources?.manifest?.find((m) => m.href === href)?.mediaType || 'application/xhtml+xml';
        await chapterText(href);
        const read = await state.book.sections[index].createDocument();
        for (const s of read.querySelectorAll('script')) s.remove();
        if (state.editing !== ed) return;
        // from here to the end of the chapter nothing waits: the page and the text cannot change meanwhile
        leavePara(true);
        const shown = shownDoc(href);
        const doc = shown || read;
        const all = doc.body.querySelectorAll('*');
        const numbers = [...new Set(here.map((p) => p.number))];
        const paras = numbers.map((number) => ({ number, para: all[number], hits: here.filter((p) => p.number === number) }));
        const start = ed.texts.get(href);
        let text = start;
        const done = [];
        try {
          if (typeof text !== 'string') throw new epvEdit.EditError(T('המקור של הפרק לא נמצא בספר'));
          if (paras.some((x) => !x.para || !epvReplace.find(doc.body, [...new Set(x.hits.map((p) => p.hit.word))]).some((f) => f.para === x.para && f.text === x.hits[0].text))) {
            throw new epvEdit.EditError(T('הטקסט השתנה מאז החיפוש'));
          }
          // a paragraph inside another (in an item of a list) waits for the next round
          let left = paras;
          while (left.length) {
            const now = left.filter((x) => !left.some((y) => y !== x && y.para.contains(x.para)));
            for (const x of now) done.push(Object.assign(x, { kept: epvReplace.keep(x.para), before: x.para.textContent, nodes: [...x.para.childNodes].map((n) => n.cloneNode(true)) }));
            text = epvEdit.changeMany(doc.body, now.map((x) => x.para), text, type,
              (para) => epvReplace.put(para, now.find((x) => x.para === para).hits.map((p) => ({ ...p.hit, to: p.to }))));
            left = left.filter((x) => !now.includes(x));
          }
        } catch (e) {
          console.error(e);
          for (const x of done.reverse()) epvReplace.putBack(x.para, x.kept);
          failed.push((state.view.getProgressOf(index)?.tocItem?.label?.trim() || href) + ' — ' + reason(e));
          continue;
        }
        if (!ed.orig.has(href)) ed.orig.set(href, start);
        ed.texts.set(href, text);
        if (text === ed.orig.get(href)) ed.pending.delete(href);
        else ed.pending.set(href, text);
        for (const x of done) {
          if (shown) {
            if (!ed.origNodes.has(x.para)) ed.origNodes.set(x.para, x.nodes);
            ed.touched.add(x.para);
          }
          Object.assign(x, recordFix(ed, href, x.para, !!shown, x.before, x.para.textContent));
        }
        chapters.push({ href, before: start, after: text, paras: done.map(({ number, kept, fix, was }) => ({ number, kept, fix, was })) });
        count += here.length;
      }
    } finally {
      ed.replacing = false;
    }
    if (count) {
      repDone = { ed, chapters, count };
      bookWords = null;
    }
    editChanged();
    if (failed.length) toast(failed.length === 1 ? T('לא הוחלף בפרק אחד: {why}', { why: failed[0] }) : T('לא הוחלף ב־{n} פרקים: {why}', { n: failed.length, why: failed[0] }), 'error');
    await scanReplace(query, kept);
  }

  // The last replacing undone: each chapter back to its text before it - unless it was edited since.
  async function undoReplace() {
    const done = repDone;
    const ed = state.editing;
    if (!done || done.ed !== ed || ed.saving || ed.replacing) return;
    leavePara(true);
    const later = done.chapters.filter((c) => ed.texts.get(c.href) !== c.after);
    if (later.length) {
      toast(T('אחרי ההחלפה תוקנו פסקאות באותם פרקים, ולכן אי אפשר לבטל אותה לבדה. „סגור” בלי לשמור מחזיר את כל הספר.'), 'error');
      return;
    }
    for (const c of done.chapters) {
      ed.texts.set(c.href, c.before);
      if (c.before === ed.orig.get(c.href)) ed.pending.delete(c.href);
      else ed.pending.set(c.href, c.before);
      const all = shownDoc(c.href)?.body.querySelectorAll('*');
      for (const x of [...c.paras].reverse()) {
        if (x.was === null) ed.fixes.splice(ed.fixes.indexOf(x.fix), 1);
        else x.fix.after = x.was;
        const para = all?.[x.number];
        if (!para) continue;
        epvReplace.putBack(para, x.kept);
        if (x.was === null) delete para.dataset.epvFix;
      }
    }
    repDone = null;
    bookWords = null;
    editChanged();
    if (rep) await scanReplace(rep.query, rep.forms.map(({ word, prefix, on, to }) => ({ word, prefix, on, to })));
  }
  $('replaceOpen').addEventListener('click', openReplace);
  $('replaceClose').addEventListener('click', () => { closeReplace(); runSearch($('searchInput').value); $('searchInput').focus(); });
  $('replacePane').addEventListener('submit', (e) => { e.preventDefault(); replaceNow(); });
  $('replacePane').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); $('replaceClose').click(); }
    if (!((e.metaKey || e.ctrlKey) && e.code === 'KeyS')) e.stopPropagation();
  });
  $('replaceTo').addEventListener('input', () => { if (rep) renderPlaces(); });
  $('replaceUndo').addEventListener('click', undoReplace);

  // ---------- a fix in a book claude_translate builds ----------
  // Such a book is built again from claude_translate's own text, and a build overwrites it, so a fix is
  // written also into the book's list of fixes there (claude_translate.js), which every build applies. The
  // reader connects claude_translate's folder once; the folder is kept with the recent books.
  state.ct = { root: null, slug: null, checked: false };
  async function ctLookup() {
    state.ct = { root: null, slug: null, checked: false };
    if (!state.generated) return;
    const root = await idbGet('ctRoot');
    if (!root) return;
    state.ct.root = root;
    if (await granted(root)) await ctFindSlug();
  }
  async function ctFindSlug() {
    try {
      state.ct.slug = await epvCT.findSlug(state.ct.root, state.book?.metadata?.identifier);
    } catch (e) {
      state.ct.slug = null;
      // the folder itself renamed or moved on the disk: to be connected again where it is now
      if (await epvLibrary.gone(state.ct.root)) state.ct.lost = true;
    }
    state.ct.checked = true;
  }
  function renderCtNote() {
    const note = $('editWarn');
    const button = $('ctConnect');
    note.hidden = !state.generated;
    note.classList.toggle('ok', !!state.ct.slug || (!!state.ct.root && !state.ct.checked));
    button.hidden = true;
    button.textContent = state.ct.lost ? T('חבר שוב את פרוייקט התרגום-לוח הבקרה') : T('חבר את פרוייקט התרגום-לוח הבקרה');
    if (!state.generated) return;
    if (state.ct.lost) {
      note.textContent = T('התיקייה של פרוייקט התרגום-לוח הבקרה לא נמצאה — אולי השם שלה שונה, או שהיא הועברה. חבר אותה שוב, אחרת בנייה חדשה של הספר תמחק את התיקונים.');
      button.hidden = false;
    } else if (state.ct.slug) {
      note.textContent = T('התיקונים יישמרו גם ברשימת התיקונים של פרוייקט התרגום-לוח הבקרה ({slug}), כדי שבנייה חדשה של הספר תשמור עליהם.', { slug: state.ct.slug });
    } else if (state.ct.root && state.ct.checked) {
      note.textContent = T('הספר נבנה בפרוייקט התרגום-לוח הבקרה, אבל בתיקייה שחוברה אין ספר עם המזהה שלו: בנייה חדשה שלו תמחק את התיקונים.');
    } else if (state.ct.root) {
      note.textContent = T('התיקונים יישמרו גם ברשימת התיקונים של פרוייקט התרגום-לוח הבקרה, כדי שבנייה חדשה של הספר תשמור עליהם.');
    } else {
      note.textContent = T('הספר נבנה בפרוייקט התרגום-לוח הבקרה: בנייה חדשה שלו תמחק את התיקונים, אלא אם הם נשמרים גם שם.');
      button.hidden = false;
    }
  }
  // Writing to claude_translate's folder: allowed by the reader (the save counts as a click), and the book
  // found in it. Null when the fix is to go into the book alone.
  async function ctWritable() {
    const root = state.ct.root;
    if (!root) return null;
    try {
      if ((await root.queryPermission({ mode: 'readwrite' })) !== 'granted'
        && (await root.requestPermission({ mode: 'readwrite' })) !== 'granted') return null;
    } catch (e) {
      return null;
    }
    if (!state.ct.checked) await ctFindSlug();
    return state.ct.slug ? { root, slug: state.ct.slug } : null;
  }
  $('ctConnect').addEventListener('mousedown', (e) => e.preventDefault());   // the paragraph keeps the focus
  // claude_translate's folder, chosen and kept - when it is that folder. The folder, or null.
  async function pickCt() {
    let dir;
    try {
      dir = await pick('showDirectoryPicker', { id: 'epv-ct', mode: 'readwrite' });
    } catch (e) {
      if (e.name !== 'AbortError') toast(reason(e), 'error');
      return null;
    }
    if (!(await epvCT.isRoot(dir))) {
      toast(T('זו לא התיקייה של פרוייקט התרגום-לוח הבקרה: אין בה CLAUDE.md ותיקיית code'), 'error');
      return null;
    }
    await idbPut('ctRoot', dir);
    return dir;
  }
  $('ctConnect').addEventListener('click', async () => {
    const dir = await pickCt();
    if (!dir) {
      state.editing?.active?.para.focus();
      return;
    }
    state.ct = { root: dir, slug: null, checked: false };
    await ctFindSlug();
    renderCtNote();
    renderParallel();
    state.editing?.active?.para.focus();
  });
  function whyText() {
    const day = new Date().toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' });
    return 'תיקון שנעשה בקורא הספרים (epub_viewer). (תיקון של המשתמש, ' + day + ')';
  }

  // Leaving the book (another book, a library) while editing it: with nothing changed the editing just ends;
  // changes not saved keep the reader in the book until they are saved or let go ("סגור"). Moving inside the
  // book is not leaving it (editPause).
  function busy() {
    const ed = state.editing;
    if (!ed) return false;
    if (!ed.saving && !editDirty()) {
      leavePara(false);
      endEdit();
      return false;
    }
    toast(ed.saving ? T('התיקונים נשמרים בספר…') : T('קודם לשמור את התיקונים בספר, או לסגור את העריכה'));
    ed.active?.para.focus();
    return true;
  }
  // something here would be lost, were the page to go: the browser asks first, and the page does not go by itself
  const held = () => !!(editDirty() || epvPages.dirty() || window.epvRecord?.working);
  addEventListener('beforeunload', (e) => { if (held()) e.preventDefault(); });

  // ---------- the tab strip asks; Finder hands a book ----------
  // What the strip asks of a tab. A book from Finder (open, claim) comes in the installed app alone, whose
  // strip calls these directly - a handle must stay one object. The rest comes in messages, which also pass
  // when the strip is opened from disk.
  window.epvTab = {
    held,   // the site's page, before it goes on to the strip (inapp_strip.js)
    open(handle) {
      return openWith(() => sourceOf(handle));
    },
    // Is this tab the book's - open here, or waiting to be opened again? If waiting, it opens now: a book
    // opened from Finder comes with permission to read it.
    async claim(handle) {
      await started;
      if (state.book && (await sameEntry(handle, state.source?.handle))) return true;
      if (!state.book && (await sameEntry(handle, state.pending?.handle))) {
        await window.epvTab.open(handle);
        return true;
      }
      return false;
    },
    canClose: () => (!editDirty() || confirm(T('התיקונים בטקסט של הספר לא נשמרו. לסגור את הלשונית בכל זאת?')))
      && (!window.epvRecord?.working || confirm(T('ההקלטה לטלפון עוד לא הסתיימה. לסגור את הלשונית בכל זאת? מה שכבר הוקלט נשמר, וההקלטה תמשיך משם.')))
      && (!epvPages.dirty() || confirm(T('השינויים בעמודים לא נשמרו. לסגור את הלשונית בכל זאת?'))),
    // the site's strip (inapp.js): a book from the computer, onto the shelf - opened as one added (openHandle)
    receive: ONE_WINDOW ? async (handle) => { await started; await epvInApp.receive([handle]); } : undefined,
  };

  addEventListener('message', async (e) => {
    const d = e.data;
    if (!FRAMED || e.source !== window.parent || !d || typeof d !== 'object' || typeof d.epvTabs !== 'string') return;
    if (d.epvTabs === 'shell') {
      inShell = true;
      tellShell();
    } else if (d.epvTabs === 'dismiss') {
      dismissPopovers();
    } else if (d.epvTabs === 'canClose') {
      toShell('answer', { n: d.n, value: await window.epvTab.canClose() });
    } else if (d.epvTabs === 'picked' && picking.has(d.key)) {
      picking.get(d.key)({ error: d.error && typeof d.error === 'object' ? d.error : null });
    } else if (d.epvTabs === 'openHere' && typeof d.query === 'string' && !state.book) {
      const q = new URLSearchParams(d.query);
      if (q.get('recent')) openRecentHere(q.get('recent'));
      else if (q.get('library')) showLibraryHere(q.get('library')).then(() => { if (typeof d.mark === 'string') epvLibrary.markBook(d.mark); });
      else if (q.get('libraries')) showAllHere();
    } else if (d.epvTabs === 'mark' && typeof d.mark === 'string' && !state.book) {
      epvLibrary.markBook(d.mark);
    }
  });

  // A window of the installed app that opened this page by itself (not the strip): Chrome hands it the
  // book through the launch queue.
  if (!FRAMED && 'launchQueue' in window) {
    window.launchQueue.setConsumer((params) => {
      const handle = ((params && params.files) || []).find((h) => h.kind === 'file');
      // on a tablet (an app installed by Chrome on Android): the book onto the shelf, and open
      if (handle) (ONE_WINDOW ? epvInApp.receive([handle]) : window.epvTab.open(handle));
    });
  }

  // ---------- start ----------
  // An address with ?recent= is a tab of the strip coming back, a book from the list opened in a tab of its
  // own, or a reload: it gets its book - at once if reading it is still allowed, else after a click.
  async function start() {
    if (ONE_WINDOW) {
      // the shelf of the books kept in the browser is a library from the first start; the app opens at the
      // book read last, else at the shelf - the start screen of a phone (it has no other library) - or, on a
      // computer with libraries of folders, at the start screen
      await epvLibrary.list();
      const last = store.get('epv.inapp.last');
      if (!location.search && last) history.replaceState(null, '', location.pathname + last);
      if (!location.search && SHELF_HOME) {
        await showLibraryHere(epvInApp.LIB_ID);
        return;
      }
    }
    const lib = new URLSearchParams(location.search).get('library');
    if (lib) {
      const mark = /^#mark=(.+)$/.exec(location.hash)?.[1];
      await showLibraryHere(lib);
      if (mark) epvLibrary.markBook(decodeURIComponent(mark));
      return;
    }
    if (new URLSearchParams(location.search).get('libraries')) {
      await showAllHere();
      return;
    }
    const id = new URLSearchParams(location.search).get('recent');
    if (!id) {
      await renderLibs();
      renderQuestions().catch(() => {});
      return;
    }
    const entry = (await recentList()).find((e) => e.id === id);
    if (!entry) {
      setAddress(null);
      if (SHELF_HOME) { await showLibraryHere(epvInApp.LIB_ID); return; }
      await renderLibs();
      renderQuestions().catch(() => {});
      toast(T('הספר כבר לא ברשימת הספרים האחרונים'), 'error');
      return;
    }
    state.pending = entry;
    tellShell();
    if (await granted(entry.handle)) await openWith(() => sourceOf(entry.handle));
    else {
      // not allowed yet since Chrome started: the reader's own copy, at once - no question, no start screen
      const copy = entry.kind === 'zip' || entry.kind === 'pdf' ? await copyOf(id) : null;
      if (copy) await openWith(async () => Object.assign(await epvBook.fromFile(copy, entry.handle), { fromCopy: true }));
    }
    if (!state.book) offerReopen(entry);
  }

  // ---------- libraries (library.js) ----------
  // Each folder added is a library of its own, listed on the start screen and in the file menu. A library
  // opens in a tab of its own - in this tab when it has no book, else in another: in the strip, a tab of its
  // own (or the tab that shows it already); outside it, a new browser tab. It closes with its × or with its
  // tab. A book opened from it: in the strip, in a tab of its own - the library stays; else, here.
  epvSync.init({ store, idbGet, libraries: () => epvLibrary.list() });

  // ---------- the reading settings, kept on the disk too ----------
  // The theme, the colours, the size of the text, the font, the spacing, the alignment, the margins, the width,
  // the columns, pages or scrolling, and the pinned bar - kept in the browser, and also in the file in every
  // library's folder (sync.js), with the time they were chosen. Read from there when a library or a book of one
  // opens: chosen later than the ones here (another computer, or a browser whose storage was cleared), they are
  // taken. Written into every library the reader may write in.
  let takingReading = false;
  function readingNow() {
    const prefs = {};
    for (const k of READING) {
      const v = store.get(k);
      if (v !== null) prefs[k] = v;
    }
    return prefs;
  }
  onReading = () => {
    if (takingReading) return;
    const at = Date.now();
    store.set('epv.readingAt', String(at));
    epvSync.pushReading({ at, prefs: readingNow() });
  };
  async function takeReading(lib) {
    if (!lib) return false;
    const there = await epvSync.readingOf(lib).catch(() => null);
    const here = Number(store.get('epv.readingAt')) || 0;
    if (!there) {
      // none there yet: the settings chosen here before they were kept in the folders
      const prefs = readingNow();
      if (Object.keys(prefs).length || here) {
        const at = here || Date.now();
        store.set('epv.readingAt', String(at));
        epvSync.pushReading({ at, prefs });
      }
      return false;
    }
    if (!(Number(there.at) > here)) return false;
    takingReading = true;
    try {
      for (const k of READING) store.set(k, typeof there.prefs[k] === 'string' ? there.prefs[k] : null);
      store.set('epv.readingAt', String(there.at));
    } finally {
      takingReading = false;
    }
    Object.assign(state, settings(state.view?.isFixedLayout));
    window.mdvLook.apply();
    renderLook();
    renderFootPin();
    const r = state.view?.renderer;
    if (r) {
      r.setAttribute('flow', state.flow);
      r.setAttribute('max-column-count', String(state.columns));
      r.setAttribute('gap', state.margin);
      r.setAttribute('max-inline-size', state.width);
      r.setAttribute('zoom', zoomOf(state.fit));
    }
    applyBookStyles();
    return true;
  }

  // Books found sharing one identifier (library.js: checkShared) are known by names of their own from now on.
  // What was kept under the identifier - the place, progress, marks, status, tags, reading time - goes to the
  // one of them that was read: the one whose title the reader last saw under it, else the one opened last. The
  // recent books are named anew by their files' names; the library's file (sync.js) gets the book's new name.
  const PER_BOOK = ['pos', 'frac', 'read', 'status', 'statusAt', 'marks', 'marksGone', 'tags', 'tagsAt', 'time', 'contOff', 'title'];
  async function rekey(groups) {
    const plainTitle = (t) => (t || '').replace(/\s+/g, ' ').trim();
    const recent = await underRecentLock(async () => {
      const list = await recentList();
      for (const e of list) {
        if (groups.some((g) => g.id === e.bookId)) e.bookId = epvLibrary.idOf(e.bookId, e.name);
      }
      await idbPut('recent', list);
      return list;
    });
    for (const g of groups) {
      const seen = plainTitle(store.get('epv.title:' + g.id));
      const opened = recent.find((e) => g.books.some((b) => b.bookId === e.bookId));
      const owner = g.books.find((b) => seen && plainTitle(b.title) === seen) || (opened && g.books.find((b) => b.bookId === opened.bookId));
      if (owner) {
        for (const k of PER_BOOK) {
          const v = store.get('epv.' + k + ':' + g.id);
          if (v == null) continue;
          if (store.get('epv.' + k + ':' + owner.bookId) == null) store.set('epv.' + k + ':' + owner.bookId, v);
          store.set('epv.' + k + ':' + g.id, null);
        }
        epvSync.push(owner.lib, owner.bookId);
      }
      if (state.bookId === g.id && state.source) state.bookId = epvLibrary.idOf(g.id, state.source.name);
    }
  }
  epvCard.init({ store, sync: epvSync, toast });
  epvPages.init({ toast, reason, source: () => state.source, title: () => state.title, current: () => state.view?.renderer?.index, saved: pagesSaved });
  // the open book's card: its details read as the library reads them, its cover as shown in the side
  $('bookInfo').addEventListener('click', async () => {
    if (!state.book || editPause()) return;
    let meta = {};
    const pdf = !!state.book.pdf;   // its details as pdfbook.js read them; nothing is written into it
    if (pdf) {
      const m = state.book.metadata;
      meta = { title: m.title, authors: m.author ? [m.author] : [], description: m.description, publisher: m.publisher, language: m.language, pages: state.book.sections.length };
    } else {
      try { meta = await epvLibrary.readMeta(state.source); } catch (e) { /* the details of foliate-js only */ }
    }
    epvCard.open({
      ...meta,
      bookId: state.bookId,
      title: meta.title || state.title,
      authors: meta.authors?.length ? meta.authors : [$('bookAuthor').textContent].filter(Boolean),
      cover: $('cover').hidden ? meta.cover : $('cover').src,
      kind: state.source.kind,
      size: state.source.file?.size,
      name: state.source.name,
      generated: state.generated,
    }, {
      sampleBook: pdf ? null : () => state.book,
      readSummary: useEmbeddedSummary() ? () => epvBook.embeddedSummary(state.source, meta.identifier) : null,
      syncLib: state.syncLib,
      onChange: renderBookmark,
      recordOf: recordHere,
      // a chapter's place; a part of a long chapter, by its first words
      onReadAt: async (href, find) => state.view?.goTo((find && await firstHit(find)) || href),
      // the details written into the open book; the toolbar, the side and the list of recent books follow
      onSave: pdf ? null : async (edits) => {
        if (editDirty()) throw new Error(T('קודם לשמור את התיקונים בטקסט של הספר, או לסגור את העריכה'));
        const meta = await epvLibrary.writeMeta(state.source, edits);
        state.title = meta.title;
        document.title = $('bookTitle').textContent = shownTitle();
        $('sideTitle').textContent = meta.title;
        $('bookAuthor').textContent = $('sideAuthor').textContent = (meta.authors || []).join(', ');
        if (state.source.handle) rememberRecent({ name: state.source.name, title: meta.title, author: (meta.authors || []).join(', '), subjects: meta.subjects, kind: state.source.kind, handle: state.source.handle, bookId: state.bookId });
        tellShell();
        return { ...meta, cover: $('cover').hidden ? meta.cover : $('cover').src, kind: state.source.kind, size: state.source.file?.size, name: state.source.name, generated: state.generated };
      },
      onSaveCover: pdf ? null : async (blob, extra) => {
        if (editDirty()) throw new Error(T('קודם לשמור את התיקונים בטקסט של הספר, או לסגור את העריכה'));
        const meta = await epvLibrary.writeCover(state.source, blob, extra);   // no series here: a book alone
        $('cover').src = URL.createObjectURL(blob);
        $('cover').hidden = false;
        return { ...meta, cover: $('cover').src, kind: state.source.kind, size: state.source.file?.size, name: state.source.name, generated: state.generated };
      },
    });
  });
  epvLibrary.init({
    $, store, toast, reason, idbGet, idbPut, pick, granted, allowRead, thumbnail, sync: epvSync, rekey, coverChanged, takeReading, resume,
    async openBook(handle, info) {
      if (busy()) return;
      if (inShell) {
        const id = await rememberRecent({
          name: handle.name, title: info.title, author: info.author, kind: handle.kind === 'directory' ? 'folder' : epvBook.isPdf(handle) ? 'pdf' : 'zip',
          handle, bookId: info.bookId, cover: info.cover,
        });
        if (id) { toShell('open', { query: '?recent=' + encodeURIComponent(id) }); return; }
      }
      await openWith(() => sourceOf(handle));
    },
    closeLibrary,
    openAt,
    // a book deleted (library.js: deleteBook): off the list of the books read last - its place and marks stay
    dropRecent: (handle) => underRecentLock(async () => {
      const list = await recentList();
      const same = await Promise.all(list.map((e) => sameEntry(e.handle, handle)));
      if (same.some(Boolean)) await idbPut('recent', list.filter((e, i) => !same[i]));
    }),
    showLibrary: showLibraryHere,
    addLibrary,
    allShown,
    takeOffLists,
    navChanged: () => renderNav(),
    openMenu,
    menuPlace,
    openLibrary,
    openLibraryTab,
  });

  async function libsWithCounts() {
    const libs = await epvLibrary.list();
    return Promise.all(libs.map(async (l) => ({ ...l, count: await epvLibrary.count(l.id) })));
  }
  const booksText = (n) => (n == null ? '' : n === 1 ? T('ספר אחד') : T('{n} ספרים', { n }));
  function libIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'ico');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M4 4v16M9 4v16M14 5l4 15M20 20H3');
    svg.append(path);
    return svg;
  }
  // the libraries, on the start screen, in "ספריות" and in the file menu
  async function renderLibs() {
    const libs = await libsWithCounts();
    libCount = libs.length;
    renderSearchBtn();
    homeResume();
    $('libs').hidden = !libs.length;
    $('menuAllBooks').hidden = $('libsPopBooks').hidden = libs.length < 2;
    $('menuLibsSep').hidden = $('libsPopSep').hidden = !libs.length;
    $('libsList').replaceChildren(...await epvLibrary.tiles());
    epvLibrary.showAllow().catch(() => {});   // one button for every library whose folder waits for permission
    freshCovers(libs).catch(() => {});
    const items = () => libs.map((l) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-item';
      b.dataset.id = l.id;
      const name = document.createElement('span');
      name.textContent = l.name;
      const n = document.createElement('kbd');
      n.textContent = booksText(l.count);
      b.append(libIcon(), name, n);
      return b;
    });
    $('menuLibs').replaceChildren(...items());
    $('libsPopList').replaceChildren(...items());
  }
  // A library in a tab of its own: in the strip, the tab that shows it, else a new one; outside it, a browser tab.
  function openLibraryTab(id) {
    const query = '?library=' + encodeURIComponent(id);
    if (inShell) toShell('open', { query });
    else openTab(query);
  }
  // mark: a book's place in it, to find and mark there (up from the book)
  async function openLibrary(id, mark) {
    closeMenus();
    if (busy()) return;
    const query = '?library=' + encodeURIComponent(id);
    const markData = typeof mark === 'string' ? { mark } : {};
    if (state.book) {
      if (inShell) toShell('open', { query, ...markData });
      else openTab(query + (mark ? '#mark=' + encodeURIComponent(mark) : ''));
      return;
    }
    if (inShell) toShell('open', { query, here: true, ...markData });   // the strip brings forward a tab that shows it already
    else {
      await showLibraryHere(id);
      if (mark) epvLibrary.markBook(mark);
    }
  }
  async function showLibraryHere(id) {
    $('empty').hidden = false;
    hideReopen();
    const lib = await epvLibrary.show(id);
    if (!lib) {
      setAddress(null);
      await renderLibs();
      toast(T('הספרייה כבר לא ברשימה'), 'error');
      return;
    }
    setAddress('?library=' + encodeURIComponent(id));
    document.title = libTitle(lib);
  }
  // "כל הספריות": here, when this tab has no book - else in a tab of its own (one that shows it already, in
  // the strip)
  function openAllLibraries() {
    closeMenus();
    const query = '?libraries=all';
    if (state.book) {
      if (inShell) toShell('open', { query });
      else openTab(query);
      return;
    }
    showAllHere();
  }
  async function showAllHere() {
    $('empty').hidden = false;
    hideReopen();
    await epvLibrary.showAll();
  }
  // shown - from here, or zooming out of a library: the address and the name of the tab
  function allShown() {
    setAddress('?libraries=all');
    document.title = T('כל הספריות');
  }
  // "הצג הכול" beside the libraries on the start screen: every book of all of them - "כל הספרים" (the
  // libraries themselves are all there already, a square each)
  $('libsAll').addEventListener('click', async () => {
    const libs = await epvLibrary.list();
    if (libs.length) openLibrary(libs.length > 1 ? epvLibrary.ALL : libs[0].id);
  });
  $('menuAllLibs').addEventListener('click', openAllLibraries);
  $('libsPopAll').addEventListener('click', openAllLibraries);
  // "כל הספרים": the books of all the libraries, as one library
  $('menuAllBooks').addEventListener('click', () => openLibrary(epvLibrary.ALL));
  $('libsPopBooks').addEventListener('click', () => openLibrary(epvLibrary.ALL));
  async function closeLibrary() {
    if (SHELF_HOME) { await showLibraryHere(epvInApp.LIB_ID); return; }   // the shelf is the start screen there
    epvLibrary.hide();
    setAddress(null);
    document.title = NEUTRAL_TITLE;
    await renderLibs();
    renderQuestions().catch(() => {});
  }
  $('libsList').addEventListener('click', (e) => {
    const b = e.target.closest('.lib-tile');
    if (b && !epvLibrary.pickClick(e, b)) openLibrary(b.dataset.id);
  });
  // libraries read in the background: their squares fill as they are read (one drawing at a time)
  let libsDrawing = null;
  let libsAgain = false;
  addEventListener('epv-libraries', () => {
    if (libsDrawing) { libsAgain = true; return; }
    libsDrawing = renderLibs().catch(() => {}).finally(() => {
      libsDrawing = null;
      if (libsAgain) { libsAgain = false; dispatchEvent(new CustomEvent('epv-libraries')); }
    });
  });
  for (const id of ['menuLibs', 'libsPopList']) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('.menu-item');
      if (b) openLibrary(b.dataset.id);
    });
  }
  // "ספריות" in the file menu: the libraries in a menu of their own beside it - on its left, as a menu of a
  // right-to-left page opens (in English, on its right), or on its other side where the window has no room there. The mouse resting on the item
  // opens it, and moving on to another item of the file menu closes it, a moment later (time to cross over to
  // it); a click opens it too - a finger, or the keyboard (which goes into it). Closing the file menu closes it.
  const libsMenu = $('libsMenu');
  const libsOpen = $('menuLibsOpen');
  let libsTimer = 0;
  // the side it opens to, for a file menu whose left edge is at left: its arrow points there
  function libsSide(left) {
    const w = libsMenu.offsetWidth || parseFloat(getComputedStyle(libsMenu).width) || 260;
    const menuW = $('fileMenu').offsetWidth || parseFloat(getComputedStyle($('fileMenu')).width) || 260;
    const right = LTR ? left + menuW + w <= innerWidth - 8 || left - w < 8 : left - w < 8;
    libsOpen.classList.toggle('to-right', right);
    return right;
  }
  function showLibsMenu(focus) {
    clearTimeout(libsTimer);
    if (!$('fileMenu').matches(':popover-open')) return;
    if (!libsMenu.matches(':popover-open')) {
      libsMenu.showPopover();
      const menu = $('fileMenu').getBoundingClientRect();
      const item = libsOpen.getBoundingClientRect();
      const w = libsMenu.offsetWidth;
      const left = libsSide(menu.left) ? Math.min(menu.right - 2, innerWidth - w - 8) : menu.left - w + 2;
      libsMenu.style.left = Math.max(8, left) + 'px';
      // its first item level with "ספריות" (the menu's padding and border above it), inside the window
      libsMenu.style.top = Math.max(8, Math.min(item.top - 7, innerHeight - libsMenu.offsetHeight - 8)) + 'px';
    }
    if (focus) libsMenu.querySelector('.menu-item:not([hidden])')?.focus();
  }
  libsMenu.addEventListener('beforetoggle', (e) => libsOpen.setAttribute('aria-expanded', String(e.newState === 'open')));
  libsOpen.addEventListener('click', (e) => showLibsMenu(e.detail === 0));
  libsOpen.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(libsTimer);
    libsTimer = setTimeout(() => showLibsMenu(false), 120);
  });
  libsMenu.addEventListener('pointerenter', () => clearTimeout(libsTimer));
  $('fileMenu').addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || libsOpen.contains(e.target) || libsMenu.contains(e.target)) return;
    if (!libsMenu.matches(':popover-open') || !e.target.closest('.menu-item, .recent-row')) return;
    clearTimeout(libsTimer);
    libsTimer = setTimeout(() => libsMenu.hidePopover(), 300);
  });
  async function addLibrary() {
    closeMenus();
    if (busy()) return;
    const r = await epvLibrary.add();
    if (!r) return;
    // a folder of folders of books: those chosen - one alone is shown, as a library added by itself
    if (typeof r === 'object') { await librariesAdded(r, true); return; }
    await renderLibs();
    await libraryAdded(r);
  }
  // A library just added is shown in this tab, in place of what it shows: a new tab is for opening a file,
  // not for adding to the libraries. A book open here stays: a word says where the library is.
  async function libraryAdded(id) {
    if (state.book) {
      const lib = (await epvLibrary.list()).find((l) => l.id === id);
      toast(T('נוספה הספרייה „{name}” — היא במסך הפתיחה, ב"כל הספריות" ובכפתור "ספריות"', { name: lib?.name || '' }));
      return;
    }
    if (epvLibrary.allShown) await epvLibrary.enter(id);
    else await showLibraryHere(id);
  }
  $('menuLibraryPick').addEventListener('click', addLibrary);
  $('libsPopAdd').addEventListener('click', addLibrary);
  $('emptyLibAdd').addEventListener('click', addLibrary);
  // Libraries added several at a time: their squares on the start screen, and a word on what was added and
  // what was not. One folder dropped alone, on the start screen, opens as the button would open it.
  async function librariesAdded({ added, skipped }, single) {
    await renderLibs();
    if (single && added.length === 1) { await libraryAdded(added[0]); return; }
    const home = !state.book && $('shelf').hidden;
    const names = (await epvLibrary.list()).filter((l) => added.includes(l.id)).map((l) => T('„{name}”', { name: l.name }));
    const parts = [];
    if (added.length === 1) parts.push(T('נוספה הספרייה {name}', { name: names[0] }));
    else if (added.length) parts.push(T('נוספו {n} ספריות', { n: added.length }));
    if (added.length && !home) parts.push(T('הן במסך הפתיחה, ב"כל הספריות" ובכפתור "ספריות"'));
    for (const x of skipped) parts.push(x.same ? T('„{name}” כבר ספרייה', { name: x.name }) : T('„{name}” כבר בתוך „{owner}”', { name: x.name, owner: x.owner }));
    if (parts.length) toast(parts.join(' · '), added.length ? undefined : 'error');
  }

  $('fileMenu').addEventListener('beforetoggle', (e) => {
    clearTimeout(libsTimer);
    if (e.newState !== 'open') return;
    libsSide(parseFloat($('fileMenu').style.left) || 0);
    renderMenuRecent();
    renderLibs();
    // Compact and phone toolbars put the book actions in this menu.
    const phone = SHELF_HOME;
    const book = !!state.book && !!state.view && (phone || toolbar.classList.contains('simple'));
    $('fileMenu').scrollTop = 0;
    $('menuBookInfo').hidden = state.discreet || $('bookInfo').hidden;
    for (const item of document.querySelectorAll('#fileMenu [data-action]')) {
      const target = $(item.dataset.action);
      item.hidden = !state.book || !!target.getClientRects().length || (state.book.pdf && target.id === 'btnTts');
      item.setAttribute('aria-pressed', target.getAttribute('aria-pressed') || 'false');
    }
    const pages = book && !!state.view.isFixedLayout;
    const pdf = !!state.book?.pdf;   // read only
    $('menuPages').hidden = !pages || pdf;
    $('menuEditBook').hidden = !book || pages || pdf;
    $('menuHandoff').hidden = !book || !state.bookId;
    renderRecord();
    $('menuPagesSep').hidden = !book;
    $('menuNote').hidden = $('menuNoteSep').hidden = !phone;
    // while editing, the same item ends it - as "סגור" does
    $('menuEditBookLabel').textContent = state.editing ? T('סיום עריכת הספר') : T('עריכת ספר');
  });
  // ---------- a recorded copy of the book, for the phone (record_book.js: only in the Mac app) ----------
  window.epvRecord?.attach({
    toast, reason, store, idbGet, idbPut, pick, closeMenu: closeMenus, inBar: (button) => barWatch.observe(button),
    book: recordHere,
  });
  // ---------- the place read, to the other device and from it (handoff.js) ----------
  epvHandoff.init({
    phone: SHELF_HOME,   // the site on a computer is a computer: "המשך בטלפון", "סרוק מהטלפון"
    place: () => (state.book && state.view?.lastLocation?.cfi ? {
      bookId: state.bookId, cfi: state.view.lastLocation.cfi, fraction: state.view.lastLocation.fraction,
      title: state.title, chapter: $('chapter').textContent.trim(),
    } : null),
    // a place read from the other's code: this book's, else its book's from the recent books or a library -
    // else (false) kept for the book a while, to open there once it is added. A book that needs a click to
    // open - the permission to read it asked for, or a tab of its own opened - comes back as what the click does.
    arrive: async (p) => {
      if (state.book && p.bookId === state.bookId) {
        setJump(p.bookId, p.cfi, null, 0, p.fraction);
        await takeJump();
        return true;
      }
      const found = await handleOf(p.bookId);
      if (!found) { setJump(p.bookId, p.cfi, null, 15 * 60 * 1000, p.fraction); return false; }
      if (busy()) throw new Error(T('קודם לסיים את מה שנעשה בספר הפתוח'));
      let granted = ONE_WINDOW;
      try { granted = (await found.handle.queryPermission({ mode: 'read' })) === 'granted'; } catch (e) { /* as the device keeps it */ }
      const go = () => openAt(found.handle, found.info, p.cfi, null, p.fraction);
      if (granted && (inShell || ONE_WINDOW || !state.book)) { await go(); return true; }
      return go;
    },
    pick: pickFile,
    reason,
  });
  $('menuHandoff').addEventListener('click', () => {
    closeMenus();
    epvHandoff.show();
  });
  $('menuScan').addEventListener('click', () => {
    closeMenus();
    epvHandoff.scan();
  });
  $('menuEditBook').addEventListener('click', () => {
    closeMenus();
    if (state.editing) closeEdit();
    else beginEdit();
  });
  $('menuPages').addEventListener('click', () => {
    closeMenus();
    if (!state.book || !state.view?.isFixedLayout || state.book.pdf || busy()) return;
    epvPages.open();
  });
  // the bar's own: the place from the other device; a book's editing - its pages in a book of fixed pages, else
  // its text (pressed while it is edited: a press ends it); the place to the other device
  $('btnScan').addEventListener('click', () => {
    closeMenus();
    epvHandoff.scan();
  });
  $('btnEditBook').addEventListener('click', () => {
    closeMenus();
    if (!state.book || !state.view || state.book.pdf) return;
    if (state.view.isFixedLayout) {
      if (!busy()) epvPages.open();
      return;
    }
    if (state.editing) closeEdit();
    else beginEdit();
  });
  $('btnHandoff').addEventListener('click', () => {
    closeMenus();
    epvHandoff.show();
  });
  // The pages were written into the book: it opens again, at the page that was shown (or the one that took its
  // place), and each mark and bookmark goes with its page - those of a page taken out go with it.
  async function pagesSaved({ place, near, how, taken }) {
    const view = state.view;
    const at = view?.renderer?.index ?? 0;
    const moved = marks().map((m) => {
      let i = -1;
      try { i = view.resolveCFI(m.cfi).index; } catch (e) { /* a mark this book cannot place */ }
      return { m, to: place.get(i) ?? -1 };
    });
    const source = state.source;
    flushPlace();
    store.set('epv.pos:' + state.bookId, null);
    await openWith(async () => source);
    if (state.source !== source || !state.view) return;
    saveMarks(moved.filter((x) => x.to >= 0).map(({ m, to }) => ({ ...m, cfi: state.view.getCFI(to) })));
    await state.view.renderer.goTo({ index: Math.max(0, near.get(at) ?? 0) });
    if (how !== 'file') toast(T('אין גישה לכתוב לקובץ: הספר עם השינויים ירד לתיקיית ההורדות'), 'error');
    else toast(taken > 1 ? T('העמודים נשמרו בספר: {taken} עמודים נמחקו', { taken }) : taken ? T('העמודים נשמרו בספר: עמוד אחד נמחק') : T('הסדר החדש של העמודים נשמר בספר'));
  }
  // the start screen's parts, for the checks, which run with a book open
  window.epvDebug = { renderQuestions, renderDaily };
  renderLook();
  toShell('ready');
  // A book added to the shelf, to open: here - but in the site's strip on a computer, from a tab that shows a book or
  // a library, in a tab of its own, as a book chosen in a library (or in the tab that shows it already). Its entry
  // in the recent books names it to that tab; its title and identifier come with the book itself, once it opens.
  async function openAdded(handle) {
    if (inShell && (state.book || epvLibrary.current || epvLibrary.allShown)) {
      let known = null;
      for (const e of await recentList()) {
        if (await sameEntry(handle, e.handle)) { known = e; break; }
      }
      const id = await rememberRecent({
        name: handle.name, title: known?.title || handle.name.replace(/\.(epub|pdf)$/i, ''), author: known?.author || '',
        kind: epvBook.isPdf(handle) ? 'pdf' : 'zip', handle, bookId: known?.bookId, cover: known?.cover,
      });
      if (id) { toShell('open', { query: '?recent=' + encodeURIComponent(id) }); return; }
    }
    await openWith(() => sourceOf(handle));
  }
  // on a phone: adding books from the device, and taking them off it (inapp.js)
  if (ONE_WINDOW) {
    epvInApp.attach({
      toast, reason, busy,
      hasBook: () => !!state.book,
      openHandle: openAdded,
      // in the strip, the shelf's own tab (the one that shows it, else this one when it shows nothing, else a new one)
      showShelf: () => (inShell ? openLibrary(epvInApp.LIB_ID) : showLibraryHere(epvInApp.LIB_ID)),
      // a book taken off the device: off the list of the books read last too (its place and marks stay)
      dropRecent: (path) => underRecentLock(async () => idbPut('recent', (await recentList()).filter((e) => e.handle?.inapp !== path))),
    });
  }
  loadSerifFonts();
  const started = start().finally(() => epvLibrary.navReady());
})();
