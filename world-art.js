// Metadata is only scored in this tab. The keys below name shipped drawings.
// Never put a filename, a search query or a bibliographic identifier into a URL.
'use strict';
window.epvWorldArt = (() => {
  const plain = s => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const rules = [
    ['witness', /ללא הכרה רשמית|חשיפה|עב.מ|רוז?וול|רוסוול|גריר|תוכני?ת (?:ה)?חלל (?:ה)?סודי|חוצנ|פרויקט מונטוק|אזור 51|\b(?:ufo|uap|unacknowledged|disclosure|roswell|extraterrestrial)s?\b/gu],
    ['deep', /למורי|בתוך האדמה|פנים (?:כדור )?הארץ|(?:כדור )?הארץ החלול|יבשות אבודות|גביש|תת.קרקע|אטלנטי[סד]|מערות|אטידורפה|lemuria|underground|crystal|atlantis|hollow earth/gu],
    ['cloud', /מחוץ לגוף|חוץ.גופי|אחרי המוות|העולם שאחרי|מוות|גלגול(?:י)? נשמות|חלומ|חלום|שינה|אסטרל|עולם הבא|מלאכים|dream|afterlife|angel|out.of.body|astral|reincarnation/gu],
    ['alchemy', /אלכימי|הכימי החדש|שחר הזהב|אבן המים של החכמים|כישוף|מאגי|קבלה מעשית|הרמטי|איזוטר|alchem|golden dawn|hermetic|magick/gu],
    ['science', /מתמטי|פי[זס]יק|אופטיקה|כימי|גאומטר|גיאומטר|ביולוגי|מחשבים|תכנות|למידת מכונה|בינה מלאכותית|אלגורית|תוכנה|סטטיסטי|מדעי|טכנולוגי|קוואנט|מכניק|אטומי|python|jquery|math|physics|science|computer|geometry|programming|optics/gu],
    ['dunes', /מצרי[םת]|פירמיד|פרעו|מקדש|הנילוס|חולית|מדבר |בעלי החניכה|עתיק|קדומ|ארכיאולוג|מסופוטמי|egypt|desert|pyramid|ancient/gu],
    ['coast', /^ami\b|^[עא]מי( |$)|ים התיכון|אוקי[אי]?נוס|חוף|ספינה|מלח[י]?ם בים|מסע ימי|נמל|סירה|ספינות|שיט ב|island|ocean|coast|\bsea\b|voyage/gu],
    ['grove', /יוג|(?:^|[^א-ת])בודה(?:ה|א|י[א-ת]*)?(?![א-ת])|ויפאס|סוטרה|נשמה|תודעה|מדיט|רוחני|הודו|הארה|אלוה|טאו|חכמה|סא?וויטרי|אורובינדו|שמבאלה|אג.נדה של האם|זן בודהי|מיסטי|היפנו|קבלה|טנטרה|תפילה|yoga|soul|spirit|india|buddha|tao\b|savitri|aurobindo|meditation|consciousness/gu],
    ['orbit', /כוכב|גלק|חללית|יקום|חלל|קוסמי|אסטרו|פלנט|שחקן המשחקים|מסע בזמן|מדע בדיוני|מושבת מאדים|חייזר|space|star|galax|planet|cosmos|sci.fi|player of games/gu],
    ['peaks', /טרנסילבנ|שלג|יער|אנטארקט|בעלי חיים|חיות הבר|טבע הבר|סודות הטבע|הרים|הימלאיה|דרקון|טירה|זאב|הרפתקאות|מפל מים|נהרות|transylvan|forest|castle|mountain|wildlife|wilderness/gu],
  ];

  // Prefer a named work or an explicit subject. Incidental words in chapter
  // summaries (work, chemistry, location) do not describe a workshop.
  function workshop(text) {
    if (/(?:^|[^א-ת])(?:ל?חריטה בעץ|חריטת עץ)(?![א-ת])|\bwood[ -]?turning\b/u.test(text)) return 'turning';
    if (/(?:^|[^א-ת])גימור (?:ה?עץ|לעץ)(?![א-ת])|\bwood finishing\b/u.test(text)) return 'finish';
    if (/(?:^|[^א-ת])(?:נגרות|עבודות עץ)(?![א-ת])|\b(woodworking|joinery|carpentry)\b/u.test(text)) return 'joinery';
  }

  function describe(title, book = {}, summary) {
    const name = plain(title);
    let seed = 41;
    for (const c of name) seed = (Math.imul(31, seed) + c.codePointAt(0)) >>> 0;
    const film = /אני זוכר את למוריה|\bi remember lemuria\b/.test(name);
    const entry = summary || window.epvCard?.honestOf(book);
    const chapters = entry?.chapters || window.epvContents?.[entry?.contents]?.chapters;
    const subjects = plain([book.subtitle,book.series,...(Array.isArray(book.subjects) ? book.subjects : [])].join(' '));
    const body = plain([entry?.summary,book.description, ...(Array.isArray(chapters) ?
      chapters.slice(0,28).map(c => c.title+' '+(c.summary||'').slice(0,145)) : [])].join(' ').slice(0,12000));
    let best = 0, kind = 'library';
    for (const [key,re] of rules) {
      const count = (s,n) => Math.min(n,(s.match(re)||[]).length);
      const score = 9*count(name,2)+4*count(subjects,2)+count(body,6);
      if (score>best) { best=score; kind=key; }
    }
    // Specific titles override incidental language in an introduction or subtitle.
    // Agartha is one story late in this travelogue. The catalogue's
    // subterranean-worlds subject must not turn the journey into polar fiction.
    const work = name.replace(/[,،]/gu,'').replace(/\s+/gu,' ').split(/\s*[-‐‑–—:]\s*|\s+\(/u,1)[0];
    if (/^(?:חיות אנשים ואלים|beasts men and gods)$/u.test(work)) kind='sayan';
    else if (film || /מסע אל פנים כדור הארץ|בתוך האדמה|כדור הארץ החלול/.test(name)) kind='deep';
    else if (/^(?:עמי [123]|ami\b)/.test(name)) kind='coast';
    else if (/ללא הכרה רשמית|תוכני?ת החלל הסודית|רוזוול/.test(name)) kind='witness';
    else if (/מסעות מחוץ לגוף/.test(name)) kind='cloud';
    else if (/הרפתקת התודעה|יסודות היוגה/.test(name)) kind='grove';
    else if (/תעלומת מצרים/.test(name)) kind='dunes';
    else kind=workshop(name) || workshop(subjects) || kind;
    const variant = /מתמט|math|גאומטר|גיאומטר/.test(name+' '+subjects) ? 'math' :
      /מחשב|תכנות|python|למידת מכונה|jquery|בינה מלאכותית/.test(name+' '+subjects) ? 'code' :
      /^(?:עמי [123]|ami\b)/.test(name) ? 'star' : '';
    const cover = typeof book.cover==='string' && /^(?:blob:|data:image\/(?:png|jpe?g|webp|avif|gif)[;,])/i.test(book.cover) ? book.cover : null;
    return { kind, seed, film, key: kind + '-' + seed, variant, cover };
  }
  const path = (kind,i) => 'worlds/'+kind+i+'.webp';
  const poster = spec => path(spec.kind,0);
  function image(src) {
    const im = new Image();
    im.src = src;
    return im.decode().then(() => im);
  }
  // Limit concurrent decoders on small devices. The home book borrows five
  // full-size paintings, so this path can otherwise launch 13 decodes at once.
  async function paintings(names, signal) {
    const frames = [];
    let next = 0;
    async function load() {
      while (next < names.length) {
        const i = next++;
        if (signal?.aborted) return;
        const path = 'worlds/'+names[i]+'.webp';
        try { frames[i] = await image(path); }
        catch (error) {
          if (signal?.aborted) throw error;
          frames[i] = await image(path);
        }
      }
    }
    await Promise.all(Array.from({length: 3}, load));
    return frames;
  }
  // Shot order first, then the clean backgrounds used behind moving parts.
  const shopPlates = {
    joinery: ['joinery0','joinery1','joinery2','joinery3','woodland0','joinery4'],
    finish: ['finish0','finish2','finish1','finish3','finish4','finish5'],
    turning: ['turning0','turning1','turning2','turning3','turning4'],
  };
  async function prepare(spec, signal) {
    const names = spec.lake ?
      ['home0','home1','home2','home3','home4','home5','home6','dunes1','deep2','orbit0','grove1','alchemy0','horizon'] :
      shopPlates[spec.kind] || [0,1,2,3].map(n=>spec.kind+n);
    const [art,cover,lake] = await Promise.all([
      paintings(names, signal),
      spec.cover && !document.body.classList.contains('discreet') ? image(spec.cover).catch(()=>null) : null,
      spec.lake ? epvLake.load() : null,
    ]);
    return { art,cover,lake };
  }
  return {describe,poster,prepare};
})();
