// The place read, from one screen to another: a code on the screen (QR), read by the other device's camera
// inside the reader. On a computer, "המשך בטלפון…" shows the code and "סרוק מהטלפון" reads one with the
// computer's camera; on a phone, "המשך במחשב…" and "סרוק מהמחשב". The code holds the book's identifier, its
// place (a CFI, and how far in, if the place does not fit the other copy) and its name - for "not found" -
// and nothing else. Nothing goes to the network, and the camera's picture stays in the page.
//
// The code is made by qrcode-generator (MIT) and read by jsQR (Apache 2.0), both in vendor/ - loaded when
// first wanted, as the page loads its own scripts (from the app's kept copy too).
window.epvHandoff = (() => {
  const PREFIX = 'epub-viewer:1:';
  const $ = (id) => document.getElementById(id);
  // reader.js: { phone, place() -> { bookId, cfi, fraction, title, chapter } | null,
  //   arrive(place) -> true (opened) | false (no such book here) | what a click on "פתח אותו" does,
  //   pick(), reason(e) }
  let api = null;

  const loading = {};
  function load(src, name) {
    if (window[name]) return Promise.resolve(window[name]);
    return (loading[src] ||= new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => (window[name] ? resolve(window[name]) : reject(new Error(T('הקובץ {src} לא נטען', { src }))));
      s.onerror = () => { delete loading[src]; s.remove(); reject(new Error(T('הקובץ {src} לא נטען', { src }))); };
      document.head.append(s);
    }));
  }

  // ---------- what a code says ----------
  function encode(p) {
    return PREFIX + JSON.stringify({ b: p.bookId, c: p.cfi || '', f: Math.round((p.fraction || 0) * 10000) / 10000, t: (p.title || '').slice(0, 60) });
  }
  // A code read - whoever made it: only a book's identifier, a place in it and a name come out of it, or null.
  function decode(text) {
    if (typeof text !== 'string' || !text.startsWith(PREFIX) || text.length > 2000) return null;
    let j = null;
    try { j = JSON.parse(text.slice(PREFIX.length)); } catch (e) { return null; }
    if (!j || typeof j.b !== 'string' || !j.b.trim() || j.b.length > 400) return null;
    const cfi = typeof j.c === 'string' && /^epubcfi\([^\n]{1,800}\)$/.test(j.c) ? j.c : null;
    const f = typeof j.f === 'number' ? j.f : NaN;
    return { bookId: j.b, cfi, fraction: f >= 0 && f <= 1 ? f : null, title: typeof j.t === 'string' ? j.t.replace(/\s+/g, ' ').trim().slice(0, 60) : '' };
  }

  // ---------- a code, drawn ----------
  // Black on white, with its quiet margin of four squares, `px` pixels a square.
  async function draw(text, px = 8) {
    const qrcode = await load('vendor/qrcode.js', 'qrcode');
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];   // a Hebrew name, as the reader reads it back
    const q = qrcode(0, 'M');
    q.addData(text, 'Byte');
    q.make();
    const n = q.getModuleCount();
    const size = (n + 8) * px;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, size, size);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect((k + 4) * px, (r + 4) * px, px, px);
    return c;
  }

  // ---------- "המשך בטלפון…" / "המשך במחשב…": the code of the place read ----------
  async function show() {
    const p = api.place();
    if (!p) return;
    const box = $('handoffCode');
    box.replaceChildren();
    $('handoffTitle').textContent = api.phone ? T('המשך במחשב') : T('המשך בטלפון');
    $('handoffWhere').textContent = [p.title, p.chapter].filter(Boolean).join(' · ');
    $('handoffHow').textContent = api.phone
      ? T('במחשב, בקורא: „סרוק מהטלפון” בסרגל (מסגרת עם קו באמצע), והחזק את הטלפון מול המצלמה של המחשב.')
      : T('בטלפון, ביישום של הקורא: ⋯ ← „סרוק מהמחשב”, וכוון את המצלמה לקוד.');
    $('handoffDialog').showModal();
    try {
      const c = await draw(encode(p));
      c.id = 'handoffCanvas';
      c.setAttribute('role', 'img');
      c.setAttribute('aria-label', T('קוד מצולם של המקום בספר'));
      box.replaceChildren(c);
    } catch (e) {
      box.replaceChildren(Object.assign(document.createElement('p'), { className: 'handoff-error', textContent: T('לא ניתן להציג את הקוד: {reason}', { reason: api.reason(e) }) }));
    }
  }
  $('handoffClose').addEventListener('click', () => $('handoffDialog').close());

  // ---------- "סרוק מהטלפון" / "סרוק מהמחשב": the other's code, read by the camera ----------
  let scanning = null;   // { stream, timer }
  function stopCamera() {
    if (!scanning) return;
    clearTimeout(scanning.timer);
    for (const t of scanning.stream?.getTracks?.() || []) t.stop();
    $('scanVideo').srcObject = null;
    scanning = null;
  }
  function say(text) { $('scanSay').textContent = text; }
  async function scan() {
    const dialog = $('scanDialog');
    $('scanTitle').textContent = api.phone ? T('סרוק מהמחשב') : T('סרוק מהטלפון');
    $('scanHow').textContent = api.phone
      ? T('כוון את המצלמה לקוד שבמסך המחשב. הספר ייפתח כאן, באותו מקום.')
      : T('החזק את הטלפון, עם הקוד שבמסך שלו, מול המצלמה של המחשב. הספר ייפתח כאן, באותו מקום.');
    $('scanFrame').hidden = false;
    $('scanHow').hidden = false;
    $('scanMissing').hidden = true;
    $('scanVideo').classList.toggle('mirror', !api.phone);   // the computer's camera faces the reader: as a mirror
    say('');
    dialog.showModal();
    const reader = load('vendor/jsQR.js', 'jsQR');
    let stream = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(T('הדפדפן לא נותן לדף להשתמש במצלמה')), { name: 'NoCamera' });
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: api.phone ? 'environment' : 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch (e) {
      say(e?.name === 'NotAllowedError' ? T('אין הרשאה להשתמש במצלמה. אפשר לתת אותה בהגדרות של הדפדפן לאתר הזה.')
        : e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError' ? T('לא נמצאה מצלמה.')
          : T('לא ניתן להשתמש במצלמה: {reason}', { reason: api.reason(e) }));
      return;
    }
    if (!dialog.open) { for (const t of stream.getTracks()) t.stop(); return; }
    scanning = { stream, timer: 0 };
    const video = $('scanVideo');
    video.srcObject = stream;
    try { await video.play(); } catch (e) { /* it plays as it can */ }
    let jsQR = null;
    try { jsQR = await reader; } catch (e) { say(api.reason(e)); stopCamera(); return; }
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const look = async () => {
      if (!scanning || scanning.stream !== stream) return;
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (w && h) {
        const k = Math.min(1, 800 / Math.max(w, h));
        canvas.width = Math.round(w * k);
        canvas.height = Math.round(h * k);
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = g.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
        if (code) {
          let text = '';
          try { text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(code.binaryData)); } catch (e) { text = code.data || ''; }
          const p = decode(text);
          if (p) { await found(p); return; }
          say(api.phone ? T('זה לא קוד של הקורא. הקוד נמצא בקורא: במחשב, בספר הפתוח: „המשך בטלפון” בסרגל (סמל של טלפון).')
            : T('זה לא קוד של הקורא. הקוד נמצא בקורא: בטלפון, ⋯ ← „המשך במחשב…”.'));
        }
      }
      if (scanning?.stream === stream) scanning.timer = setTimeout(look, 150);
    };
    look();
  }
  // A place read: its book opened at it - or, when the book is not here, a way to add it (and once added, it
  // opens at the place: reader.js keeps the place for it a while)
  async function found(p) {
    stopCamera();
    say('');
    let opened = false;
    try {
      opened = await api.arrive(p);
    } catch (e) {
      say(T('הספר לא נפתח: {reason}', { reason: api.reason(e) }));
      return;
    }
    if (opened === true) { closeScan(); return; }
    $('scanFrame').hidden = true;
    $('scanHow').hidden = true;
    const name = p.title ? T('הספר „{title}”', { title: p.title }) : T('הספר');
    if (typeof opened === 'function') {
      next = opened;
      $('scanMissingText').textContent = T('{name} נמצא.', { name });
      $('scanAdd').textContent = T('פתח אותו');
    } else {
      next = api.pick;
      $('scanMissingText').textContent = api.phone
        ? T('{name} לא נמצא בטלפון. אחרי שתוסיף אותו, הוא ייפתח במקום מהקוד.', { name })
        : T('{name} לא נמצא במחשב — לא ברשימת הספרים האחרונים ולא בספרייה. אחרי שתפתח אותו, הוא ייפתח במקום מהקוד.', { name });
      $('scanAdd').textContent = api.phone ? T('הוסף ספרים') : T('פתח ספר…');
    }
    $('scanMissing').hidden = false;
  }
  let next = null;
  $('scanAdd').addEventListener('click', () => {
    closeScan();
    next?.();   // in the click itself: the window for files, a permission, a tab - only then
  });
  function closeScan() {
    stopCamera();
    $('scanDialog').close();
  }
  $('scanCancel').addEventListener('click', closeScan);
  // closed by Esc: its camera off - not the camera of the scan opened again since (the event comes later)
  $('scanDialog').addEventListener('close', () => { if (!$('scanDialog').open) stopCamera(); });

  function init(a) {
    api = a;
    $('menuHandoffLabel').textContent = api.phone ? T('המשך במחשב…') : T('המשך בטלפון…');
    $('menuScanLabel').textContent = api.phone ? T('סרוק מהמחשב') : T('סרוק מהטלפון');
    $('menuHandoff').title = api.phone ? T('קוד מצולם של המקום בספר, לקורא שבמחשב') : T('קוד מצולם של המקום בספר, לקורא שבטלפון');
    $('menuScan').title = api.phone ? T('פתיחת הספר במקום שבו הוא פתוח במחשב, מהקוד שבמסך שלו') : T('פתיחת הספר במקום שבו הוא פתוח בטלפון, מהקוד שבמסך שלו');
    $('menuHandoff').querySelector('.ico-phone').style.display = api.phone ? 'none' : '';
    $('menuHandoff').querySelector('.ico-computer').style.display = api.phone ? '' : 'none';
  }

  return { init, show, scan, encode, decode, draw };
})();
