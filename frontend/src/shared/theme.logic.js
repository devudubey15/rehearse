// Appearance themes (APP-18): the list the Settings picker shows. The colours of each theme live in styles/tokens.css
// (class tm-<id> on <html>; Colourful cards, the default, has no class). The swatches here only draw the small previews,
// so they are fixed pictures of each theme: [page, card, plane, explain card, ink, soft text, line, accent].

const sw = (page, card, plane, explain, ink, soft, line, accent) => ({page, card, plane, explain, ink, soft, line, accent});
const NEUTRAL_L = ['#141413', '#4a4a46', '#cdcdc8'], NEUTRAL_D = ['#efeee8', '#c2c1ba', '#4a4944'];

export const THEMES = [
  {id: 'colourful', name: 'Colourful cards', kind: 'Accent', what: 'Yellow accent, and each Home card has its own soft colour.',
    light: sw('#ffffff', '#fff8d6', '#e6efff', '#ecf7f0', ...NEUTRAL_L, '#ffe600'), dark: sw('#1c1c1a', '#26241a', '#1b2230', '#19251e', ...NEUTRAL_D, '#ffe600')},
  {id: 'plain', name: 'Plain', kind: 'Accent', what: 'Yellow accent on white cards and grey planes, as Rehearse first looked.',
    light: sw('#ffffff', '#ffffff', '#d8d8d4', '#ffffff', ...NEUTRAL_L, '#ffe600'), dark: sw('#1c1c1a', '#1c1c1a', '#121211', '#1c1c1a', ...NEUTRAL_D, '#ffe600')},
  {id: 'sky', name: 'Sky', kind: 'Accent', what: 'A cool blue accent and blue-grey planes.',
    light: sw('#ffffff', '#ffffff', '#dde5ee', '#ffffff', ...NEUTRAL_L, '#8ccbff'), dark: sw('#1c1c1a', '#1c1c1a', '#0f141a', '#1c1c1a', ...NEUTRAL_D, '#8ccbff')},
  {id: 'mint', name: 'Mint', kind: 'Accent', what: 'A fresh green accent and green-grey planes.',
    light: sw('#ffffff', '#ffffff', '#dce8e0', '#ffffff', ...NEUTRAL_L, '#7fe0a6'), dark: sw('#1c1c1a', '#1c1c1a', '#0f1411', '#1c1c1a', ...NEUTRAL_D, '#7fe0a6')},
  {id: 'coral', name: 'Coral', kind: 'Accent', what: 'A warm coral accent and warm planes.',
    light: sw('#ffffff', '#ffffff', '#eee1db', '#ffffff', ...NEUTRAL_L, '#ffb59e'), dark: sw('#1c1c1a', '#1c1c1a', '#151110', '#1c1c1a', ...NEUTRAL_D, '#ffb59e')},
  {id: 'paper', name: 'Paper', kind: 'Full theme', what: 'Cream pages and an amber accent, like a notebook. At night, warm brown.',
    light: sw('#fcf8f0', '#fcf8f0', '#ece4d4', '#fcf8f0', '#231d14', '#4f4434', '#d9cdb8', '#f2b544'),
    dark: sw('#1d1a15', '#1d1a15', '#14120e', '#1d1a15', '#f1e9da', '#c9bda8', '#4d4436', '#f2b544')},
  {id: 'midnight', name: 'Midnight', kind: 'Full theme', what: 'Deep blue pages and a gold accent. In the light, cool blue-white.',
    light: sw('#ffffff', '#ffffff', '#dfe5f0', '#ffffff', '#111827', '#3d4656', '#c6cfdd', '#ffd84d'),
    dark: sw('#151d2c', '#151d2c', '#0b111c', '#151d2c', '#e8edf6', '#aeb8ca', '#2e3a52', '#ffd84d')},
];

export const DEFAULT_THEME = 'colourful';

/** A saved theme id, or the default when it is missing or unknown. */
export const themeOf = id => THEMES.some(t => t.id === id) ? id : DEFAULT_THEME;

/** The class for <html>: '' for the default, else 'tm-<id>'. */
export const themeClass = id => { const t = themeOf(id); return t === DEFAULT_THEME ? '' : 'tm-' + t; };
