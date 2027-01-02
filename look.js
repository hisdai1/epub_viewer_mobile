// The editor's look, one place for index.html and app.html: the palettes, the palette nearest SQL Viewer's
// colour theme, and the attributes on the root element that the pages' CSS reads - data-theme, data-palette,
// data-headings, data-size. Each page loads it first in <head>: the attributes are set before anything is
// drawn, and the palettes' numbers become CSS (#paletteCss) that the colour tokens of both pages are made of.
'use strict';
window.mdvLook = (() => {
  // A palette: the book's page and its text, in the light theme and in the dark one - Readest's reading themes,
  // their very colours (readest-app/src/styles/themes.ts: bg, fg) - and the hue (--h) and strength (--c) of the
  // accent, from the same theme's primary colour, drawn in this page's lightness (index.html: --primary), with
  // the faint tint of the neutrals (--t). The other shades of the page - its second colour, its lines, the
  // muted text - are mixed from the page and its text (index.html: --paper-2 ...).
  // The first is the default: a white page, as Readest opens. name: what the view panel calls it.
  const PALETTES = [
    { id: 'white', name: 'לבן', h: 256, c: 0.177, t: 0.004, light: ['#ffffff', '#171717'], dark: ['#222222', '#e0e0e0'] },
    { id: 'gray', name: 'אפור', h: 251, c: 0.125, t: 0.004, light: ['#e0e0e0', '#222222'], dark: ['#444444', '#c6c6c6'] },
    { id: 'sepia', name: 'ספיה', h: 195, c: 0.098, t: 0.004, light: ['#f1e8d0', '#5b4636'], dark: ['#342e25', '#ffd595'] },
    { id: 'sunset', name: 'שקיעה', h: 25, c: 0.181, t: 0.004, light: ['#fff7f0', '#423126'], dark: ['#3c2b25', '#f6e1d7'] },
    { id: 'nord', name: 'ערפל', h: 254, c: 0.077, t: 0.004, light: ['#eceff4', '#2e3440'], dark: ['#2e3440', '#d8dee9'] },
    { id: 'grass', name: 'דשא', h: 157, c: 0.114, t: 0.004, light: ['#d7dbbd', '#232c16'], dark: ['#333627', '#d8deba'] },
    { id: 'cherry', name: 'דובדבן', h: 26, c: 0.2, t: 0.004, light: ['#f0d1d5', '#4e1609'], dark: ['#462f32', '#e5c4c8'] },
    { id: 'sky', name: 'שמיים', h: 267, c: 0.2, t: 0.004, light: ['#cedef5', '#262d48'], dark: ['#282e47', '#babee1'] },
  ];
  // The palettes before these (until December 2026), kept in the browser and in a library's file: the nearest one.
  const FORMER = { teal: 'sky', ink: 'sky', sage: 'grass', coral: 'cherry', paper: 'sepia', graphite: 'gray' };

  // SQL Viewer serves the editor from its own address, so the two share localStorage, where SQL Viewer
  // keeps its colour theme (selected_theme). Until a palette is chosen in the editor, the nearest one.
  const FROM_SQL_VIEWER = {
    'steel-crimson': 'gray',
    'ocean-breeze': 'sky',
    'forest-night': 'grass',
    'arctic-frost': 'nord',
    'sunset-ember': 'sunset',
    'midnight-violet': 'sky',
  };

  const read = (key) => {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  };
  const known = (id) => PALETTES.some((p) => p.id === id);

  // The palette to show: the one chosen in the editor, else the one nearest SQL Viewer's theme, else the first.
  function palette() {
    const chosen = read('mdv.palette');
    if (known(chosen)) return chosen;
    if (FORMER[chosen]) return FORMER[chosen];
    const near = FROM_SQL_VIEWER[read('selected_theme')];
    return known(near) ? near : PALETTES[0].id;
  }

  // The first palette on the bare root; each one on the root that names it, and on its swatch in the panel.
  const css = PALETTES.map((p, i) => (i ? ':root[data-palette="' + p.id + '"], ' : ':root, ')
    + '[data-palette-swatch="' + p.id + '"] { --h: ' + p.h + '; --c: ' + p.c + '; --t: ' + p.t
    + '; --page-l: ' + p.light[0] + '; --text-l: ' + p.light[1] + '; --page-d: ' + p.dark[0] + '; --text-d: ' + p.dark[1] + '; }').join('\n');

  // The root's attributes from what is kept. No attribute for a default: the system's theme, the first
  // palette, headings in one hue, text size 3. seen: a theme or a palette only looked at, in place of the kept
  // one (the reader's preview).
  function apply(root = document.documentElement, seen = {}) {
    const set = (key, value) => {
      if (value) root.dataset[key] = value;
      else delete root.dataset[key];
    };
    const theme = seen.theme ?? read('mdv.theme');
    set('theme', theme === 'light' || theme === 'dark' ? theme : '');
    const p = known(seen.palette) ? seen.palette : palette();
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

  return { PALETTES, FORMER, FROM_SQL_VIEWER, palette, css, apply };
})();
