// The site on a computer (build_mobile.py): the window of the installed app is the tab strip (app.html), as the
// reader's app on the Mac - each tab the reader (index.html) in a frame.
//
// Chrome opens an installed site at its start address, one address for a phone and a computer
// (manifest.webmanifest: start_url - and an installed app does not take a new one). So the page there, in the
// app's window on a computer whose browser opens folders (inapp.js: folders), goes on to the strip at once:
// window.stop() - nothing after this script is read, drawn or run. A phone, a tablet, a tab of the browser and
// a tab of the strip stay where they are.
//
// A book opened from the computer's files (manifest: file_handlers) comes to the window that opens for it through
// its launch queue - to this page, not to the strip it goes on to. Its handle is kept for the strip in IndexedDB
// for a moment (a handle cannot go in an address: ?open=<key>, app.js takes it). Chrome hands the queue's word
// soon after the page starts; when nothing was opened with the app it may say nothing, and the page waits for it
// a moment only.
//
// What the window showed - its address, ?recent= or ?library= - goes on with it as a tab; at the first start with
// tabs, so does the book read last in the one window of before (epv.inapp.last).
//
// Chrome also moves a tab of the browser into the app's window - as the site is installed, or by "open in app" -
// without loading the page again. So a page that started in a tab goes on to the strip when its window becomes the
// app's; not while something in it is unsaved (reader.js: epvTab.held) - then, once it is saved.
'use strict';
(() => {
  if (window.parent !== window) return;
  const folders = typeof window.showDirectoryPicker === 'function' && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (!folders) return;
  const modes = ['standalone', 'window-controls-overlay', 'minimal-ui'].map((m) => matchMedia('(display-mode: ' + m + ')'));
  const inApp = () => modes.some((m) => m.matches);

  const ADDRESS = /^\?(recent|library|libraries)=[^&#]+$/;
  function showing() {
    let shown = location.search;
    try {
      if (!shown && localStorage.getItem('epv.tabs') === null) shown = localStorage.getItem('epv.inapp.last') || '';
    } catch (e) { /* no storage: the strip opens with one empty tab */ }
    return ADDRESS.test(shown) ? shown : '';
  }

  let gone = false;
  let taking = false;   // the launched books on their way into IndexedDB
  function go(query) {
    if (gone) return;
    gone = true;
    location.replace('app.html' + query);
  }

  if (!inApp()) {
    let again = 0;
    const moved = () => {
      clearTimeout(again);
      if (!inApp()) return;
      if (window.epvTab?.held()) again = setTimeout(moved, 1000);
      else go(showing());
    };
    for (const m of modes) m.addEventListener('change', moved);
    return;
  }

  window.stop();
  document.documentElement.style.colorScheme = 'light dark';   // no white flash in the dark, while it waits
  const shown = showing();

  // the launched books, kept for the strip under a key of their own; null if they could not be kept
  function keep(files) {
    return new Promise((resolve) => {
      const key = 'launch.' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      let req;
      try { req = indexedDB.open('epub_viewer', 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = () => req.result.createObjectStore('handles');
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('handles', 'readwrite');
          tx.objectStore('handles').put(files, key);
          tx.oncomplete = () => { db.close(); resolve(key); };
          tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
        } catch (e) {
          db.close();
          resolve(null);
        }
      };
    });
  }

  if (!('launchQueue' in window)) { go(shown); return; }
  window.launchQueue.setConsumer(async (params) => {
    if (gone || taking) return;
    const files = ((params && params.files) || []).filter((h) => h && h.kind === 'file');
    if (!files.length) { go(shown); return; }
    taking = true;
    const key = await keep(files);
    go(key ? '?open=' + key : shown);
  });
  setTimeout(() => { if (!taking) go(shown); }, 600);
})();
