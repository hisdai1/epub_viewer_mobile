const VERSION = "db63e2fcf108fad6";
const FILES = ["app.html", "app.js", "book.js", "bookcard.js", "claude_translate.js", "coverart.js", "design.css", "edit.js", "english.js", "handoff.js", "icons/apple-touch-icon.png", "icons/favicon.ico", "icons/icon-24.png", "icons/icon-full-192.png", "icons/icon-full-512.png", "icons/icon-maskable-512.png", "icons/icon.svg", "icons/lake.jpg", "inapp.css", "inapp.js", "inapp_strip.js", "index.html", "lang.js", "library.js", "look.js", "manifest.webmanifest", "metadata.js", "pages.js", "pdfbook.js", "reader.js", "replace.js", "summaries.js", "sync.js", "vendor/assistant.pack.js", "vendor/foliate.js", "vendor/hebrew-serif.pack.js", "vendor/jsQR.js", "vendor/pdfjs.js", "vendor/pdfjs.worker.js", "vendor/qrcode.js", "vendor/words.LICENSE", "vendor/words.pack.js", "words.js"];

// The service worker of the reader on a phone or a tablet (inapp.js), on its site.
//
// build_mobile.py puts two constants before this file: VERSION, a hash of every file of the site, and FILES,
// their paths from the site's folder. The worker keeps a copy of all of them and answers the page from it,
// so the app opens and works without the network. A new build is a new VERSION, so a new worker: the
// browser checks the worker's file when the app opens, installs the new one, which keeps the new files and
// drops the old copy - and the app shows them from its next start.
/* global VERSION, FILES */
'use strict';

const PREFIX = 'epub-viewer-mobile-';
const CACHE = PREFIX + VERSION;
const BASE = new URL('./', self.location.href);   // the site's folder (a project's site is under a path)

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((path) => new Request(new URL(path, BASE), { cache: 'no-store' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== BASE.origin || !url.pathname.startsWith(BASE.pathname)) return;
  // The page under any address of its own (?recent=, ?library=) is the one page - but the tab strip of a computer's
  // window (app.html) is a page of its own; a file, by its path alone.
  const strip = url.pathname === BASE.pathname + 'app.html';
  const page = !strip && (request.mode === 'navigate' || url.pathname === BASE.pathname);
  const key = page ? new URL('index.html', BASE).href : url.origin + url.pathname;
  event.respondWith(caches.open(CACHE)
    .then((cache) => cache.match(key))
    .then((kept) => kept || fetch(request)));
});
