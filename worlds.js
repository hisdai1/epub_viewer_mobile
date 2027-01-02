// Playback and seeking belong to the open dialog. The home banner pauses behind the dialog.
'use strict';
window.epvWorld = (() => {
  const $ = id => document.getElementById('world' + id);
  const dialog = $('Dialog'), film = $('Film'), canvas = $('Scene'), status = $('Status');
  const controls = $('Controls'), play = $('Play'), seek = $('Seek'), expand = $('Expand');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const base = 'docs/lemuria-flight/';
  let duration = 28;
  let current;
  let enabled = false;

  // Each preference is available in both the compact menu and Appearance.
  function bindPreference(name, key, label, update) {
    const inputs = ['menu','look'].map(prefix => document.getElementById(prefix + name));
    function apply(on) {
      for (const input of inputs) input.checked = on;
      update(on);
    }
    function read() {
      let on = false;
      try { on = localStorage.getItem(key) === '1'; } catch (_) { /* use default */ }
      apply(on);
    }
    for (const input of inputs) {
      input.nextElementSibling.textContent = label;
      input.addEventListener('change', () => {
        apply(input.checked);
        try { localStorage.setItem(key, input.checked ? '1' : '0'); } catch (_) { /* this window only */ }
      });
    }
    read();
    addEventListener('storage', event => {
      if (event.key === key || event.key === null) read();
    });
    addEventListener('pageshow', event => { if (event.persisted) read(); });
  }
  bindPreference('StillLake', 'epv.stillLake', T('הצגת האגם ללא תנועה'), epvLake.setStill);
  bindPreference('Animations', 'epv.showAnimations', T('הצגת כפתורי הסרטונים'), on => {
    enabled = on;
    document.documentElement.classList.toggle('book-worlds', on);
    if (!on && dialog.open) dialog.close();
  });

  function bind(box, book) {
    const spec = epvWorldArt.describe(book.title,book);
    if (box.dataset.world !== spec.key) {
      box.dataset.world = spec.key;
      box.style.removeProperty('--world-still');
      // Let the shelf finish opening and restore its navigation state first.
      requestAnimationFrame(() => {
        if (box.dataset.world !== spec.key) return;
        const still = spec.film ? base + 'tean.jpg' : epvWorldArt.poster(spec);
        box.style.setProperty('--world-still', 'url("' + still + '")');
      });
    }
    const button = box.querySelector('.world-launch');
    button.onclick = () => open(book, button);
  }

  function time(t) {
    const text = '0:' + String(Math.floor(t)).padStart(2, '0') + ' / 0:' + duration;
    seek.value = t;
    seek.setAttribute('aria-valuetext', text);
    $('Time').textContent = text;
  }

  function animate(s, now) {
    if (!s.playing || current !== s) return;
    if (now - s.drawn >= 31) {
      s.position = Math.max(0, now - s.start) / 1000 % duration;
      s.paint(s.position / duration);
      time(s.position);
      s.drawn = now;
    }
    s.frame = requestAnimationFrame(t => animate(s, t));
  }

  function indicate(on) {
    play.title = on ? T('השהה') : T('נגן');
    play.setAttribute('aria-label', play.title);
    play.querySelector('path').setAttribute('d', on ? 'M5 3H10V21H5ZM14 3H19V21H14Z' : 'M5 3L21 12L5 21Z');
  }

  function running(s, on) {
    cancelAnimationFrame(s.frame);
    s.playing = on;
    indicate(on);
    if (on) {
      s.start = performance.now() - s.position * 1000;
      s.frame = requestAnimationFrame(t => animate(s, t));
    }
  }

  async function landscape(s, fallback = false) {
    if (!fallback) status.textContent = T('הסרטון נטען…');
    try {
      const resources = await epvWorldArt.prepare(s.spec, s.controller.signal);
      if (current !== s) return;
      s.paint = epvStage.scene(canvas, s.spec, resources);
      if (!fallback) status.textContent = '';
    } catch (_) {
      if (current !== s) return;
      status.textContent = T('הסרטון אינו זמין. מוצג נוף חלופי.');
      try {
        const lake = await epvLake.load();
        if (current !== s) return;
        s.paint = epvLake.scene(canvas, lake);
      } catch (_) {
        if (current === s) status.textContent = T('לא ניתן לטעון את האיור');
        return;
      }
    }
    film.hidden = true;
    controls.hidden = canvas.hidden = false;
    s.position = s.drawn = 0;
    time(0);
    s.observer = new ResizeObserver(() => s.paint(s.position / duration));
    s.observer.observe(canvas);
    running(s, s.auto);
  }

  function clearStep(s) {
    clearTimeout(s.stepTimer);
    if (s.videoFrame != null) film.cancelVideoFrameCallback(s.videoFrame);
    s.videoFrame = null;
    film.onseeked = null;
    if (s.stepping) film.playbackRate = s.rate;
    s.stepping = false;
  }

  // WebKit can leave a paused blob stuck in 'seeking' with the old frame on
  // screen. On a cold decoder the first normal seek can take seconds.
  // Interrupting it with play() after 150 ms can leave the old picture
  // visible even after 'seeked'. Wake playback only for a stalled seek.
  function seekFilm(s, target) {
    const paused = film.paused || s.stepping;
    clearStep(s);
    if (paused) film.pause();
    film.currentTime = target;
    time(target);
    if (!s.url || !paused) return;
    s.stepTimer = setTimeout(() => {
      if (s !== current || !film.seeking || !film.paused || document.hidden) return;
      s.stepping = true;
      s.rate = film.playbackRate;
      film.playbackRate = .25;
      const finish = () => {
        film.pause();
        clearStep(s);
      };
      // WebKit may still deliver a frame from before the seek. Check its
      // media timestamp, not just the updated time on the player.
      const presented = (_, frame) => {
        if (Math.abs(frame.mediaTime - target) < .25) finish();
        else s.videoFrame = film.requestVideoFrameCallback(presented);
      };
      s.stepTimer = setTimeout(finish, 2500);
      film.onseeked = () => {
        clearTimeout(s.stepTimer);
        s.videoFrame = film.requestVideoFrameCallback?.(presented);
        s.stepTimer = setTimeout(finish, 185);
      };
      film.play().catch(() => { if (current === s) clearStep(s); });
    }, 3250);
  }

  function releaseFilm(s) {
    clearStep(s);
    film.onerror = film.onloadedmetadata = film.onplay = film.onpause = film.ontimeupdate = null;
    film.pause();
    film.removeAttribute('src');
    film.removeAttribute('poster');
    film.load();
    if (s.url) URL.revokeObjectURL(s.url);
  }

  async function video(s) {
    film.poster = base + 'tean.jpg';
    film.hidden = false;
    status.textContent = T('הסרטון נטען…');
    const fallback = () => {
      if (s !== current || s.paint) return;
      releaseFilm(s);
      status.textContent = T('הסרטון אינו זמין. מוצג נוף חלופי.');
      landscape(s,true);
    };
    try {
      let src = base + 'lemuria.mp4';
      if (location.protocol !== 'file:') {
        // Use one full response, not byte ranges, also for the installed offline app.
        const response = await fetch(src, { signal: s.controller.signal });
        if (!response.ok) return fallback();
        const blob = await response.blob();
        if (s !== current) return;
        s.url = src = URL.createObjectURL(blob);
      }
      film.onerror = fallback;
      film.onloadedmetadata = () => {
        status.textContent = '';
        controls.hidden = false;
        time(film.currentTime);
        indicate(!film.paused);
        if (film.webkitSupportsFullscreen) expand.hidden = false;
      };
      film.onplay = film.onpause = () => {
        if (s.stepping) return;
        time(film.currentTime);
        indicate(!film.paused);
      };
      film.ontimeupdate = () => time(film.currentTime);
      film.preload = 'auto';
      film.src = src;
      if (s.auto) film.play().catch(() => {});
    } catch (_) { fallback(); }
  }

  function open(book, trigger, summary) {
    const title = document.body.classList.contains('discreet') ? T('עולם הספר') : book.title || T('עולם הספר');
    show(epvWorldArt.describe(book.title,book,summary), title, trigger);
  }

  function openLake(trigger) {
    show({ lake: true, kind: 'home', seed: 23 }, T('מסע אל עולם הספרים'), trigger);
  }

  function attachLake(box) {
    const button = box.querySelector('.lake-launch');
    button.onclick = () => openLake(button);
    epvLake.preview(box, reduce);
  }
  document.querySelectorAll('.empty-card, .resume').forEach(attachLake);
  document.getElementById('menuLake').onclick = () => {
    document.getElementById('fileMenu').hidePopover();
    openLake(document.getElementById('btnFile'));
  };

  function show(spec, title, trigger) {
    if (!enabled || current || dialog.open) return;
    const s = current = { trigger, spec, controller: new AbortController(), wasFull: full(),
                          auto: !reduce.matches && !document.hidden };
    $('Title').textContent = title;
    status.textContent = '';
    controls.hidden = canvas.hidden = film.hidden = true;
    expand.hidden = !document.fullscreenEnabled || !document.documentElement.requestFullscreen;
    duration = spec.lake ? 40 : 28;
    seek.max = duration;
    dialog.showModal();
    if (spec.film) video(s);
    else landscape(s);
  }

  function pause() {
    if (!current) return;
    current.auto = false;
    if (current.paint) running(current, false);
    else {
      clearStep(current);
      film.pause();
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('pagehide', pause);
  reduce.addEventListener('change', () => { if (reduce.matches) pause(); });
  play.onclick = () => {
    if (!current || controls.hidden) return;
    if (current.paint) running(current, !current.playing);
    else if (film.paused || current.stepping) {
      clearStep(current);
      film.play().then(() => indicate(!film.paused)).catch(() => indicate(false));
    } else film.pause();
  };
  seek.oninput = () => {
    if (!current || controls.hidden) return;
    if (!current.paint) {
      seekFilm(current, +seek.value);
      return;
    }
    current.position = +seek.value;
    current.start = performance.now() - current.position * 1000;
    current.paint(current.position / duration);
    time(current.position);
  };
  dialog.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.code === 'Space' && !controls.hidden && !e.target.closest('button')) {
      e.preventDefault();
      play.click();
    }
  });
  // A modal dialog cannot itself be the fullscreen element.
  const full = () => document.fullscreenElement === document.documentElement;
  expand.onclick = () => {
    if (!document.fullscreenEnabled && !film.hidden && film.webkitSupportsFullscreen) {
      film.webkitEnterFullscreen();
      return;
    }
    const request = full() ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    request.catch(() => { expand.hidden = true; });
  };
  document.addEventListener('fullscreenchange', () => {
    expand.title = full() ? T('יציאה ממסך מלא') : T('מסך מלא');
    expand.setAttribute('aria-label', expand.title);
  });
  $('Close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    const s = current;
    if (!s) return;
    current = null;
    if (full() && !s.wasFull) document.exitFullscreen().catch(() => {});
    s.controller.abort();
    cancelAnimationFrame(s.frame);
    s.observer?.disconnect();
    if (s.spec.film) releaseFilm(s);
    canvas.width = canvas.height = 1;
    $('Title').textContent = status.textContent = '';
    if (s.trigger.isConnected) s.trigger.focus({ preventScroll: true });
  });
  return { bind, open, openLake, attachLake };
})();
