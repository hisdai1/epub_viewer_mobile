const VERSION = "e02892d32a815167";
const FILES = ["app.html", "app.js", "book.js", "bookcard.js", "claude_translate.js", "coverart.js", "design.css", "docs/lemuria-flight/tean.jpg", "edit.js", "english.js", "handoff.js", "icons/apple-touch-icon.png", "icons/favicon.ico", "icons/icon-24.png", "icons/icon-full-192.png", "icons/icon-full-512.png", "icons/icon-maskable-512.png", "icons/icon.svg", "icons/lake.jpg", "inapp.css", "inapp.js", "inapp_strip.js", "index.html", "lake-flight.js", "lang.js", "library.js", "look.js", "manifest.webmanifest", "metadata.js", "pages.js", "pdfbook.js", "reader.js", "replace.js", "summaries.js", "sync.js", "vendor/assistant.pack.js", "vendor/foliate.js", "vendor/hebrew-serif.pack.js", "vendor/jsQR.js", "vendor/pdfjs.js", "vendor/pdfjs.worker.js", "vendor/qrcode.js", "vendor/words.LICENSE", "vendor/words.pack.js", "wood-stage.js", "words.js", "world-art.js", "world-stage.js", "worlds.js", "worlds/alchemy0.webp", "worlds/alchemy1.webp", "worlds/alchemy2.webp", "worlds/alchemy3.webp", "worlds/cloud0.webp", "worlds/cloud1.webp", "worlds/cloud2.webp", "worlds/cloud3.webp", "worlds/coast0.webp", "worlds/coast1.webp", "worlds/coast2.webp", "worlds/coast3.webp", "worlds/deep0.webp", "worlds/deep1.webp", "worlds/deep2.webp", "worlds/deep3.webp", "worlds/dunes0.webp", "worlds/dunes1.webp", "worlds/dunes2.webp", "worlds/dunes3.webp", "worlds/finish0.webp", "worlds/finish1.webp", "worlds/finish2.webp", "worlds/finish3.webp", "worlds/finish4.webp", "worlds/finish5.webp", "worlds/grove0.webp", "worlds/grove1.webp", "worlds/grove2.webp", "worlds/grove3.webp", "worlds/home0.webp", "worlds/home1.webp", "worlds/home2.webp", "worlds/home3.webp", "worlds/home4.webp", "worlds/home5.webp", "worlds/home6.webp", "worlds/horizon.webp", "worlds/joinery0.webp", "worlds/joinery1.webp", "worlds/joinery2.webp", "worlds/joinery3.webp", "worlds/joinery4.webp", "worlds/library0.webp", "worlds/library1.webp", "worlds/library2.webp", "worlds/library3.webp", "worlds/orbit0.webp", "worlds/orbit1.webp", "worlds/orbit2.webp", "worlds/orbit3.webp", "worlds/peaks0.webp", "worlds/peaks1.webp", "worlds/peaks2.webp", "worlds/peaks3.webp", "worlds/sayan0.webp", "worlds/sayan1.webp", "worlds/sayan2.webp", "worlds/sayan3.webp", "worlds/science0.webp", "worlds/science1.webp", "worlds/science2.webp", "worlds/science3.webp", "worlds/turning0.webp", "worlds/turning1.webp", "worlds/turning2.webp", "worlds/turning3.webp", "worlds/turning4.webp", "worlds/witness0.webp", "worlds/witness1.webp", "worlds/witness2.webp", "worlds/witness3.webp", "worlds/woodland0.webp"];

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
  // Only fetch the large film when requested. worlds.js plays a complete blob, including on iOS.
  if (url.pathname === BASE.pathname + 'docs/lemuria-flight/lemuria.mp4' && !request.headers.has('Range')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(key);
      if (saved) return saved;
      const film = await fetch(request).catch(() => new Response(null, { status: 503 }));
      if (film.status === 200) {
        try { await cache.put(key, film.clone()); } catch (_) { /* no room, still playable */ }
      }
      return film;
    })());
    return;
  }
  event.respondWith(caches.open(CACHE)
    .then((cache) => cache.match(key))
    .then((kept) => kept || fetch(request)));
});
