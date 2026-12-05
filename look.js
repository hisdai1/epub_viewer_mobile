// The editor's look, one place for index.html and app.html: the palettes, the palette nearest SQL Viewer's
// colour theme, and the attributes on the root element that the pages' CSS reads - data-theme, data-palette,
// data-headings, data-size. Each page loads it first in <head>: the attributes are set before anything is
// drawn, and the palettes' numbers become CSS (#paletteCss) that the colour tokens of both pages are made of.
'use strict';
window.mdvLook = (() => {
  // A palette is five numbers: the hue (--h), the strength of the accent (--c), the tint of the neutrals
  // (--t), and the book's page - the strength of its colour (--p) and its lightness in the light theme (--pl),
  // near Readest's reading themes: the page takes the palette's colour, not only a hint of it. Every colour of
  // the pages is an oklch() of them, in the light theme and in the dark one.
  // The first is the default. name: what the view panel calls it.
  const PALETTES = [
    { id: 'teal', name: 'טורקיז', h: 214, c: 0.1, t: 0.007, p: 0.035, pl: 0.91 },
    { id: 'ink', name: 'דיו', h: 268, c: 0.14, t: 0.008, p: 0.036, pl: 0.9 },
    { id: 'sage', name: 'מרווה', h: 150, c: 0.09, t: 0.009, p: 0.04, pl: 0.89 },
    { id: 'coral', name: 'אלמוג', h: 35, c: 0.14, t: 0.007, p: 0.035, pl: 0.905 },
    { id: 'paper', name: 'נייר', h: 75, c: 0.09, t: 0.018, p: 0.035, pl: 0.93 },
    { id: 'graphite', name: 'גרפיט', h: 250, c: 0.045, t: 0.003, p: 0.006, pl: 0.91 },
  ];

  // SQL Viewer serves the editor from its own address, so the two share localStorage, where SQL Viewer
  // keeps its colour theme (selected_theme). Until a palette is chosen in the editor, the nearest one.
  const FROM_SQL_VIEWER = {
    'steel-crimson': 'graphite',
    'ocean-breeze': 'teal',
    'forest-night': 'sage',
    'arctic-frost': 'ink',
    'sunset-ember': 'coral',
    'midnight-violet': 'ink',
  };

  const read = (key) => {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  };
  const known = (id) => PALETTES.some((p) => p.id === id);

  // The palette to show: the one chosen in the editor, else the one nearest SQL Viewer's theme, else the first.
  function palette() {
    const chosen = read('mdv.palette');
    if (known(chosen)) return chosen;
    const near = FROM_SQL_VIEWER[read('selected_theme')];
    return known(near) ? near : PALETTES[0].id;
  }

  // The first palette on the bare root; each one on the root that names it, and on its swatch in the panel.
  const css = PALETTES.map((p, i) => (i ? ':root[data-palette="' + p.id + '"], ' : ':root, ')
    + '[data-palette-swatch="' + p.id + '"] { --h: ' + p.h + '; --c: ' + p.c + '; --t: ' + p.t
    + '; --p: ' + p.p + '; --pl: ' + p.pl + '; }').join('\n');

  // The root's attributes from what is kept. No attribute for a default: the system's theme, the first
  // palette, headings in one hue, text size 3.
  function apply(root = document.documentElement) {
    const set = (key, value) => {
      if (value) root.dataset[key] = value;
      else delete root.dataset[key];
    };
    const theme = read('mdv.theme');
    set('theme', theme === 'light' || theme === 'dark' ? theme : '');
    const p = palette();
    set('palette', p === PALETTES[0].id ? '' : p);
    set('headings', read('mdv.headings') === 'rainbow' ? 'rainbow' : '');
    const size = read('mdv.size');
    set('size', /^[1245]$/.test(size || '') ? size : '');
  }

  const sheet = document.createElement('style');
  sheet.id = 'paletteCss';
  sheet.textContent = css;
  document.head.append(sheet);
  apply();

  return { PALETTES, FROM_SQL_VIEWER, palette, css, apply };
})();
