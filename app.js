// The tab strip (app.html): the window of the installed app, and a page of its own when opened from disk.
// Each tab is the reader (index.html) in a frame. Built as md_viewer's app.html, for books: a tab is named
// after its book, and is marked while a paragraph in it is being edited.
'use strict';
(() => {
  const APP_TITLE = 'Book Reader';
  const NEW_TAB = T('לשונית חדשה');
  const PAGE = 'index.html';
  const strip = document.getElementById('tabs');
  const stack = document.getElementById('stack');
  const tabs = [];       // { frame, el, name, dirty, book, address, fresh, live, gone, waiting }, in strip order
  // A tab's address names what it shows: ?recent=<a book's id in the list of recent books>,
  // ?library=<a library's id> (?library=all: "כל הספרים", the books of all of them as one), or ?libraries=all -
  // all the libraries. A tab without one is empty, and shows
  // the start screen.
  const ADDRESS = /^\?(recent|library|libraries)=[^&#]+$/;
  let active = null;
  // Opened by install_app.py in a tab of Chrome, to keep the new version (?install): one empty tab - the tabs
  // of the app are not brought back here, nor changed from here.
  const INSTALLING = new URLSearchParams(location.search).has('install');
  // The site's window on a computer comes here from the site's page (inapp_strip.js), with what that page showed
  // (an address: a tab of its own, after the kept ones) or with the books the computer opened with the app
  // (?open=<a key in IndexedDB>: they are kept there, as a handle cannot go in an address).
  const ASKED = ADDRESS.test(location.search) ? location.search : '';
  const LAUNCHED = /^launch\.\w+$/.test(new URLSearchParams(location.search).get('open') || '')
    ? new URLSearchParams(location.search).get('open') : '';

  // ---------------------------------------------------------------- talking with the tabs

  // The strip and the page in each tab talk in messages. A page opened from disk (file://) is, to the
  // browser, a place of its own that no other page reaches into - messages still pass. Only a book from
  // Finder is handed to a tab directly (openFile): that comes in the installed app alone, where the strip
  // and its tabs share one address.
  const MSG = 'epvTabs';
  const TARGET = location.protocol === 'file:' ? '*' : location.origin;
  const answers = new Map();   // question number -> { t, resolve }
  let asked = 0;

  function ask(t, what) {
    return new Promise((resolve) => {
      answers.set(++asked, { t, resolve });
      t.frame.contentWindow.postMessage({ [MSG]: what, n: asked }, TARGET);
    });
  }

  addEventListener('message', (e) => {
    const t = tabs.find((x) => x.frame.contentWindow === e.source);
    const d = e.data;
    if (!t || !d || typeof d !== 'object' || typeof d[MSG] !== 'string') return;
    if (d[MSG] === 'ready') {
      t.live = true;
      t.gone = false;
      settle(t);
      t.frame.contentWindow.postMessage({ [MSG]: 'shell' }, TARGET);
    } else if (d[MSG] === 'update') {
      update(t, d);
    } else if (d[MSG] === 'open' && typeof d.query === 'string' && ADDRESS.test(d.query)) {
      openAddress(d.query, d.here === true ? t : null, typeof d.mark === 'string' ? d.mark : null);
    } else if (d[MSG] === 'key' && typeof d.what === 'string') {
      if (t === active) onStripKey(d.what);
    } else if (d[MSG] === 'look') {
      // colours looked at in the tab in front, before one is chosen - and none, when it is over
      if (t === active && window.mdvLook) {
        window.mdvLook.apply(undefined, { theme: d.theme, palette: d.palette });
        barColour();
      }
    } else if (d[MSG] === 'clean') {
      // clean reading in the tab in front: the tabs hide too
      if (t === active) document.body.classList.toggle('clean', !!d.on);
    } else if (d[MSG] === 'answer' && answers.has(d.n) && answers.get(d.n).t === t) {
      answers.get(d.n).resolve(d.value);
      answers.delete(d.n);
    } else if (d[MSG] === 'pick' && PICKERS.includes(d.kind) && typeof d.key === 'string' && /^pick\.\w+$/.test(d.key)) {
      showPicker(t, d.kind, d.key);
    } else if (d[MSG] === 'reload') {
      location.reload();   // another language was chosen, in one tab for all (reader.js)
    }
  });

  // ---------------------------------------------------------------- file pickers, for a tab from disk

  // Opened from disk, a tab may not show a file picker - Chrome allows it only in the page that holds the
  // frames - so it asks the strip. The click in the tab counts for the strip too, for a few seconds. The
  // options come, and the chosen file or folder goes back, through IndexedDB, which pages opened from disk
  // share: a handle in a message arrives as nothing. The message only says the picker is done, or why not.
  const PICKERS = ['showOpenFilePicker', 'showDirectoryPicker', 'showSaveFilePicker'];

  function withStore(mode, use) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('epub_viewer');
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('handles')) req.result.createObjectStore('handles');
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('handles', mode);
          const out = use(tx.objectStore('handles'));
          tx.oncomplete = () => { db.close(); resolve(out.result); };
          tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new DOMException('', 'AbortError')); };
        } catch (e) {
          db.close();
          reject(e);
        }
      };
    });
  }

  async function showPicker(t, kind, key) {
    let error = null;
    try {
      const wanted = await withStore('readonly', (os) => os.get(key));
      const result = await window[kind]((wanted && wanted.options) || {});
      await withStore('readwrite', (os) => os.put({ result }, key));
    } catch (e) {
      error = { name: (e && e.name) || 'Error', message: (e && e.message) || String(e) };
    }
    if (t.frame.contentWindow) t.frame.contentWindow.postMessage({ [MSG]: 'picked', key, error }, TARGET);
  }

  // The page in a tab tells the strip what it shows: the book's title, whether a paragraph is being
  // edited, whether a book is open in it, and its address.
  function update(t, d) {
    const info = {
      name: typeof d.name === 'string' ? d.name : '',
      dirty: !!d.dirty,
      book: !!d.book,
      address: typeof d.address === 'string' && ADDRESS.test(d.address) ? d.address : '',
    };
    const moved = t.address !== info.address;
    Object.assign(t, info);
    if (t.name) t.fresh = false;
    paint(t);
    if (t === active) {
      setTitle();
      stripLook();
    }
    if (moved) remember();
  }

  // Whether the tab's page is up: it says so once its script has run. A frame that loaded and said nothing
  // has no page - it never came.
  function ready(t) {
    if (t.live || t.gone) return Promise.resolve(t.live);
    return new Promise((resolve) => t.waiting.push(resolve));
  }

  function settle(t) {
    for (const resolve of t.waiting.splice(0)) resolve(t.live);
  }

  // The page itself, in the installed app - null where the strip cannot reach it.
  function pageOf(t) {
    try { return t.frame.contentWindow.epvTab || null; } catch (e) { return null; }
  }

  // A tab's sign, before its name (as a site's icon in Chrome): an open book, a library's shelf, or the start
  // screen's house. A narrow tab keeps only it.
  const ICONS = {
    book: '<path d="M3 5.5c3-1.2 6-1.2 9 .8 3-2 6-2 9-.8V19c-3-1.2-6-1.2-9 .8-3-2-6-2-9-.8zM12 6.3v13.5"/>',
    library: '<path d="M4.5 4h3.5v16H4.5zM10 4h3.5v16H10zM16 5.2l3.3-.8 3.2 14.8-3.3.8z"/>',
    start: '<path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z"/>',
  };
  function signOf(t) {
    if (t.book || t.address.startsWith('?recent=')) return 'book';
    if (t.address.startsWith('?library=') || t.address.startsWith('?libraries=')) return 'library';
    return 'start';
  }
  function paint(t) {
    const label = t.name || NEW_TAB;
    const sign = signOf(t);
    const icon = t.el.querySelector('.icon');
    if (icon.dataset.sign !== sign) {
      icon.dataset.sign = sign;
      icon.innerHTML = '<svg viewBox="0 0 24 24">' + ICONS[sign] + '</svg>';
    }
    t.el.querySelector('.name').textContent = label;
    t.el.title = label;
    t.el.classList.toggle('dirty', !!t.dirty);
    t.frame.title = label;
  }

  function setTitle() {
    document.title = active && active.name ? (active.dirty ? '● ' : '') + active.name + ' · ' + APP_TITLE : APP_TITLE;
  }

  // ---------------------------------------------------------------- tabs

  function addTab(src, fresh) {
    const frame = document.createElement('iframe');
    frame.src = src;
    const el = document.createElement('div');
    el.className = 'tab';
    el.setAttribute('role', 'tab');
    const name = document.createElement('span');
    name.className = 'name';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.title = T('פסקה בעריכה');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = '×';
    close.title = close.ariaLabel = T('סגור לשונית');
    const icon = document.createElement('span');
    icon.className = 'icon';
    const sep = document.createElement('span');
    sep.className = 'sep';
    el.append(icon, name, dot, close, sep);
    const t = { frame, el, name: '', dirty: false, book: false, address: '', fresh: !!fresh, live: false, gone: false, waiting: [] };
    // The page says it is up before its frame has loaded; a second is left for that word to arrive.
    frame.addEventListener('load', () => setTimeout(() => {
      if (!t.live) {
        t.gone = true;
        settle(t);
      }
    }, 1000));
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('.close')) return;
      e.preventDefault();   // the focus goes into the tab's page, not to the strip
      select(t);
      drag = { t, x0: e.clientX, left0: el.offsetLeft, moved: false };   // and maybe dragged along the strip
    });
    el.addEventListener('auxclick', (e) => { if (e.button === 1) closeTab(t, true); });
    close.addEventListener('click', () => closeTab(t, true));
    unfreeze();
    tabs.push(t);
    strip.append(el);
    stack.append(frame);
    paint(t);
    return t;
  }

  function select(t) {
    if (active !== t) document.body.classList.remove('clean');
    active = t;
    for (const x of tabs) {
      x.el.classList.toggle('active', x === t);
      x.el.setAttribute('aria-selected', x === t ? 'true' : 'false');
      x.frame.classList.toggle('shown', x === t);
    }
    t.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    t.frame.focus();
    setTitle();
    stripLook();
    remember();
  }

  // byPointer: closed with the mouse - as in Chrome, the other tabs keep their widths until the pointer leaves
  // the strip, so the × of the next one comes under it.
  async function closeTab(t, byPointer = false) {
    if (!tabs.includes(t)) return;
    if (await ready(t)) {
      if (t.dirty && t !== active) select(t);   // an unsaved edit: the question is asked in its own tab
      if (!(await ask(t, 'canClose'))) return;
    }
    const i = tabs.indexOf(t);
    if (i < 0) return;
    if (byPointer && i < tabs.length - 1) {
      const now = tabs.map((x) => x.el.getBoundingClientRect().width);   // all measured first, then kept
      tabs.forEach((x, k) => {
        if (x === t) return;
        x.el.style.transition = 'none';   // kept at once - no growing first
        x.el.style.flex = 'none';         // and not shrunk with the others
        x.el.style.width = now[k] + 'px';
      });
      frozen = true;
    }
    if (t.address) {
      closed.push({ address: t.address, index: i });
      if (closed.length > 25) closed.shift();
    }
    tabs.splice(i, 1);
    t.el.remove();
    t.frame.remove();
    if (!tabs.length) select(addTab(PAGE + '?launch=tab', true));
    else if (active === t) select(tabs[Math.min(i, tabs.length - 1)]);
    else remember();
  }

  // ---------------------------------------------------------------- dragging a tab

  // As in Chrome: a tab pressed and moved goes along the strip under the pointer, and the others make way as it
  // passes their middles; let go, it stays in its new place - and the next start opens the tabs in that order.
  // Only the tab's label moves: its page stays where it is, and is not loaded again.
  let drag = null;   // { t, x0, left0, moved }
  addEventListener('mousemove', (e) => {
    if (!drag) return;
    if (!(e.buttons & 1)) { endDrag(); return; }   // let go outside the window
    const el = drag.t.el;
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.x0) < 5) return;
      drag.moved = true;
      el.classList.add('dragging');
    }
    // its place: after every other tab whose middle the pointer passed, in the strip's direction
    const rtl = getComputedStyle(strip).direction === 'rtl';
    const others = tabs.filter((x) => x !== drag.t);
    let k = 0;
    for (const x of others) {
      const r = x.el.getBoundingClientRect();
      const mid = r.left + r.width / 2;
      if (rtl ? e.clientX < mid : e.clientX > mid) k++;
    }
    if (tabs.indexOf(drag.t) !== k) {
      const before = new Map(others.map((x) => [x, x.el.getBoundingClientRect().left]));
      tabs.splice(tabs.indexOf(drag.t), 1);
      tabs.splice(k, 0, drag.t);
      strip.insertBefore(el, others[k] ? others[k].el : null);
      // the others slide into their new places, not jump
      for (const x of others) {
        const dx = before.get(x) - x.el.getBoundingClientRect().left;
        if (dx) x.el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
      }
    }
    el.style.transform = `translateX(${e.clientX - drag.x0 - (el.offsetLeft - drag.left0)}px)`;
  });
  addEventListener('mouseup', () => endDrag());
  function endDrag() {
    if (!drag) return;
    const { t, moved } = drag;
    drag = null;
    if (!moved) return;
    t.el.classList.remove('dragging');
    t.el.classList.add('settling');   // into its place
    t.el.style.transform = '';
    setTimeout(() => t.el.classList.remove('settling'), 200);
    remember();
  }

  let frozen = false;   // the widths kept after a close, until the pointer leaves the strip
  const closed = [];    // the tabs closed, last last: { address, index } - ⌘⇧T opens the last again
  // the widths free again: the pointer left the strip - or a tab was added, or the window changed its size
  function unfreeze() {
    if (!frozen) return;
    frozen = false;
    for (const x of tabs) {
      x.el.style.transition = '';   // and now they widen, gently
      x.el.style.flex = '';
      x.el.style.width = '';
    }
  }
  document.getElementById('strip').addEventListener('mouseleave', unfreeze);
  addEventListener('resize', unfreeze);
  function reopenClosed() {
    const last = closed.pop();
    if (!last) return;
    const there = tabs.find((x) => x.address === last.address);
    if (there) { select(there); return; }
    const t = addTab(PAGE + last.address);
    t.address = last.address;
    const at = Math.min(last.index, tabs.length - 1);
    tabs.splice(tabs.indexOf(t), 1);
    tabs.splice(at, 0, t);
    strip.insertBefore(t.el, tabs[at + 1] ? tabs[at + 1].el : null);
    select(t);
  }

  // ---------------------------------------------------------------- keys, as in Chrome

  // Pressed in a tab's page (it sends them here) or on the strip: ⌃Tab and ⌃⇧Tab - the next and the one before;
  // ⌘⌥ with an arrow - the tab on that side; ⌘1 to ⌘8 - that tab, ⌘9 - the last; ⌘T - a new tab; ⌘W - close the
  // one in front; ⌘⇧T - open the last one closed. (The window may keep some of them for itself.)
  function stripKeyOf(e) {
    const mod = e.metaKey || e.ctrlKey;
    if (e.ctrlKey && e.code === 'Tab') return e.shiftKey ? 'prev' : 'next';
    if (mod && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return e.key === 'ArrowLeft' ? 'left' : 'right';
    if (e.altKey) return null;
    if (mod && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) return 'tab' + e.code.slice(5);
    if (mod && e.code === 'KeyT') return e.shiftKey ? 'reopen' : 'new';
    if (mod && !e.shiftKey && e.code === 'KeyW') return 'close';
    return null;
  }
  function onStripKey(what) {
    const i = tabs.indexOf(active);
    const rtl = getComputedStyle(strip).direction === 'rtl';
    const go = (k) => { if (tabs.length) select(tabs[(k + tabs.length) % tabs.length]); };
    if (what === 'next') go(i + 1);
    else if (what === 'prev') go(i - 1);
    else if (what === 'left') go(rtl ? i + 1 : i - 1);
    else if (what === 'right') go(rtl ? i - 1 : i + 1);
    else if (/^tab[1-9]$/.test(what)) {
      const n = Number(what.slice(3));
      if (n === 9) go(tabs.length - 1);
      else if (n <= tabs.length) go(n - 1);
    } else if (what === 'new') select(addTab(PAGE + '?launch=tab', true));
    else if (what === 'close' && active) closeTab(active);
    else if (what === 'reopen') reopenClosed();
  }
  addEventListener('keydown', (e) => {
    const what = stripKeyOf(e);
    if (!what) return;
    e.preventDefault();
    onStripKey(what);
  });
  // a wheel over a strip too full to show every tab moves along it
  strip.addEventListener('wheel', (e) => {
    if (strip.scrollWidth <= strip.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    e.preventDefault();
    strip.scrollLeft += getComputedStyle(strip).direction === 'rtl' ? -e.deltaY : e.deltaY;
  }, { passive: false });

  // A book opened from Finder: the tab that has it, else an empty tab of its own. The handle goes to the
  // page itself, not in a message: a copy of a handle is another object.
  // On the site (inapp.js) a book from the computer goes onto the shelf "הספרים שלי" first, as it does in its one
  // window: the tab in front takes it there and opens it - in itself when it shows nothing, else in the tab that
  // shows it already or in a new one (reader.js: openHandle).
  let opening = Promise.resolve();
  function openFile(handle) {
    opening = opening.then(async () => {
      const front = active && (await ready(active)) && pageOf(active);
      if (front && typeof front.receive === 'function') {
        await front.receive(handle);
        return;
      }
      for (const t of tabs.slice()) {
        const page = (await ready(t)) && pageOf(t);
        if (page && (await page.claim(handle))) {
          select(t);
          return;
        }
      }
      const t = active && active.fresh && !active.name && !active.dirty ? active : addTab(PAGE + '?launch=file', true);
      t.fresh = false;   // taken: its name comes in a message, after the next book may already be here
      select(t);
      const page = (await ready(t)) && pageOf(t);
      if (page) await page.open(handle);
    }).catch(() => { /* the tab says what went wrong */ });
    return opening;
  }

  // A book from the list of recent books, or a library: the tab that shows it - an address names one -
  // else a tab of its own. from: the empty tab that asked for it from its own lists - it opens it itself,
  // unless another tab shows it. mark: in a library, a book's place in it, to find and mark there (up from
  // the book) - told to the tab that shows it, or put after the address of a new one (#mark=).
  function openAddress(query, from, mark) {
    const there = tabs.find((t) => t.address === query);
    if (there) {
      select(there);
      if (mark) there.frame.contentWindow.postMessage({ [MSG]: 'mark', mark }, TARGET);
      return;
    }
    if (from && !from.address && !from.name) {
      from.frame.contentWindow.postMessage({ [MSG]: 'openHere', query, ...(mark ? { mark } : {}) }, TARGET);
      return;
    }
    const t = addTab(PAGE + query + (mark ? '#mark=' + encodeURIComponent(mark) : ''));
    t.address = query;   // before its page says so: the same thing asked for again finds this tab
    select(t);
  }

  // a click on the strip closes the panels and menus open in the tab in front (they close by themselves only
  // on clicks in the tab's own page)
  document.getElementById('strip').addEventListener('pointerdown', () => {
    if (active?.frame.contentWindow) active.frame.contentWindow.postMessage({ [MSG]: 'dismiss' }, TARGET);
  });

  document.getElementById('newTab').addEventListener('click', () => select(addTab(PAGE + '?launch=tab', true)));

  // ---------------------------------------------------------------- the next start

  // The tabs with a book or a library, by their addresses, and which one was in front.
  function remember() {
    if (INSTALLING) return;   // the installer's tab: not the app's tabs
    const kept = tabs.filter((t) => t.address);
    try {
      localStorage.setItem('epv.tabs', JSON.stringify({ tabs: kept.map((t) => t.address), active: kept.indexOf(active) }));
    } catch (e) { /* storage unavailable - the next start opens one empty tab */ }
  }

  function restoreTabs() {
    if (INSTALLING) {
      select(addTab(PAGE + '?launch=tab', true));
      return;
    }
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('epv.tabs') || 'null'); } catch (e) { /* none */ }
    // an id alone is a book, as the first version kept its tabs
    const addresses = (saved && Array.isArray(saved.tabs) ? saved.tabs : [])
      .filter((x) => typeof x === 'string' && x)
      .map((x) => (x.startsWith('?') ? x : '?recent=' + encodeURIComponent(x)))
      .filter((x) => ADDRESS.test(x));
    if (ASKED && !addresses.includes(ASKED)) addresses.push(ASKED);
    const made = addresses.map((address) => {
      const t = addTab(PAGE + address);
      t.address = address;
      return t;
    });
    if (!made.length) made.push(addTab(PAGE + '?launch=tab', true));
    const front = ASKED ? addresses.indexOf(ASKED) : saved && saved.active >= 0 && saved.active < made.length ? saved.active : 0;
    select(made[front]);
  }

  // The books the computer opened the site's window with, kept by its page on the way here (inapp_strip.js): taken
  // out of IndexedDB, and opened as any book from the computer.
  async function takeLaunched(key) {
    let files = null;
    try {
      files = await withStore('readwrite', (os) => {
        const got = os.get(key);
        os.delete(key);
        return got;
      });
    } catch (e) { /* not kept: nothing to open */ }
    for (const h of Array.isArray(files) ? files : []) if (h && h.kind === 'file') openFile(h);
  }

  // ---------------------------------------------------------------- look

  // The look is kept in localStorage; a change in any tab reaches the strip as a storage event.
  addEventListener('storage', (e) => {
    if (['mdv.theme', 'mdv.palette', 'selected_theme', null].includes(e.key) && window.mdvLook) {
      window.mdvLook.apply();
      barColour();
    }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', barColour);

  // A book in the tab in front: the strip - and the window's title bar - in the colours of its page, as the
  // reader under it.
  function stripLook() {
    const book = !!active?.book;
    if (document.body.classList.contains('book') === book) return;
    document.body.classList.toggle('book', book);
    barColour();
  }

  // The colour of the window's title bar - and of the corner of its buttons, when the tabs are up in it - is
  // the strip's, not the manifest's one colour. The page gives it in sRGB, which the window takes: the strip's
  // colour is oklch, and a canvas of one dot turns it into red, green and blue.
  function barColour() {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.append(meta);
    }
    const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    dot.fillStyle = getComputedStyle(document.body).backgroundColor;
    dot.fillRect(0, 0, 1, 1);
    const [r, g, b] = dot.getImageData(0, 0, 1, 1).data;
    meta.content = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  // ---------------------------------------------------------------- the window's title bar

  // The tabs up in the window's title bar while the window gives it to the page (app.html: body.wco). Out of the
  // installed app there is no such bar, and the strip is a row of its own.
  const overlay = navigator.windowControlsOverlay;
  const titleBar = () => document.body.classList.toggle('wco', !!(overlay && overlay.visible));
  if (overlay) overlay.addEventListener('geometrychange', titleBar);

  // ---------------------------------------------------------------- the kept copy

  // While install_app.py runs, it answers with the version of the files it serves: the window registers the
  // service worker (sw.js) of that version - a new version is a new script, so the browser installs it -
  // and, once the copy is kept, tells the installer. The rest of the time there is no server, the question
  // fails, and the kept copy goes on as it is.
  async function keepAppCopy() {
    // the installer's server is plain http on this computer; opened from disk there is no app, and the site
    // (https, build_mobile.py) is kept by a worker of its own (inapp_sw.js)
    if (location.protocol !== 'http:' || !('serviceWorker' in navigator)) return;
    try {
      const reply = await fetch('version', { cache: 'no-store' });
      if (!reply.ok) return;
      const version = (await reply.text()).trim();
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      const reg = await navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(version));
      const worker = reg.installing || reg.waiting;
      if (worker) {
        await new Promise((resolve) => {
          const settled = () => worker.state === 'activated' || worker.state === 'redundant';
          if (settled()) resolve();
          else worker.addEventListener('statechange', () => { if (settled()) resolve(); });
        });
      }
      if ((await caches.keys()).includes('epub-viewer-' + version)) {
        const voices = INSTALLING && window.epvKeepVoices ? await window.epvKeepVoices() : '';
        await fetch('kept?version=' + encodeURIComponent(version) + '&voices=' + voices, { cache: 'no-store' });
      }
    } catch (e) { /* no server: nothing to update, nobody to tell */ }
  }

  // ---------------------------------------------------------------- start

  if (window.mdvLook) window.mdvLook.apply();
  barColour();
  titleBar();
  restoreTabs();
  // Books opened from Finder - also into a window that is already open (launch_handler in the manifest).
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer((params) => {
      for (const h of (params && params.files) || []) if (h.kind === 'file') openFile(h);
    });
  }
  if (LAUNCHED) takeLaunched(LAUNCHED);
  if (location.search) history.replaceState(null, '', location.pathname);   // a reload brings back the tabs, not the launch
  keepAppCopy();
})();
