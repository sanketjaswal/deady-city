const s = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const F = 'fill="currentColor" stroke="none"';
const SCAR = 'stroke="#2a0006" stroke-width="1.3"';

// Horror-style icons: drips, claw marks, tombstones, stitches.
export const ICON = {
  // tombstone with a question mark
  info: s(`<path d="M5 21V10.5a7 7 0 0 1 14 0V21" stroke-width="2.2"/><path d="M2.5 21.2h19" stroke-width="2.4"/><path d="M9.8 10.2a2.3 2.3 0 1 1 3.2 2.1c-.7.3-1 .8-1 1.5v.7" stroke-width="2.2"/><circle cx="12" cy="17.4" r="1.15" ${F}/>`),
  // speaker with sound waves / clawed out
  soundOn: s(`<path d="M3.5 9.2h4l5.2-4.4v14.4l-5.2-4.4h-4z" ${F}/><path d="M16 9.2c1.3 1.6 1.3 4 0 5.6M18.8 6.5c2.8 3.1 2.8 7.9 0 11" stroke-width="2.1"/>`),
  soundOff: s(`<path d="M3.5 9.2h4l5.2-4.4v14.4l-5.2-4.4h-4z" ${F}/><path d="M16 8.5l5.5 7M21.2 8.2l-4.9 7.6" stroke-width="2.4"/>`),
  // two claw scratches
  pause: s(`<path d="M8.9 3.8 7.4 20.3" stroke-width="3.6"/><path d="M16.4 3.6 14.9 20.1" stroke-width="3.6"/>`),
  // play triangle bleeding at the bottom edge
  play: s(`<path d="M6.5 3.2 20.2 12 6.5 20.8z" ${F}/><path d="M8.6 19.4v2.7a.95.95 0 0 0 1.9 0v-3.9z" ${F}/><path d="M12.4 17v1.8a.8.8 0 0 0 1.6 0v-2.8z" ${F}/>`),
  up: s(`<path d="M12 3l8 9h-5v8H9v-8H4z" ${F}/>`),
  down: s(`<path d="M12 21l8-9h-5V4H9v8H4z" ${F}/>`),
  // revolver cylinder
  reload: s(`<circle cx="12" cy="12" r="9" stroke-width="2.2"/><circle cx="12" cy="7" r="1.7" ${F}/><circle cx="16.3" cy="9.5" r="1.7" ${F}/><circle cx="16.3" cy="14.5" r="1.7" ${F}/><circle cx="12" cy="17" r="1.7" ${F}/><circle cx="7.7" cy="14.5" r="1.7" ${F}/><circle cx="7.7" cy="9.5" r="1.7" ${F}/>`),
  // bleeding heart with a cross cut into it (heal)
  kit: s(`<path d="M12 20.5s-8-4.8-8-10.8a4.4 4.4 0 0 1 8-2.6 4.4 4.4 0 0 1 8 2.6c0 6-8 10.8-8 10.8z" ${F}/><path d="M12 9.2v6.2M8.9 12.3h6.2" stroke="#2a0006" stroke-width="2.4"/>`),
  // claw slash X
  close: s(`<path d="M6 5.5 18.5 18" stroke-width="2.6"/><path d="M18 5.5 5.5 18" stroke-width="2.6"/>`),
  // crooked haunted house
  home: s(`<path d="M3.5 11.5 12.3 3.8 20.5 11" stroke-width="2.2"/><path d="M5.6 10.2 5 20.6h14.2l-.4-10.4" stroke-width="2.2"/><path d="M10.1 20.6v-4.8h3.6v4.8" stroke-width="2"/><path d="M8.2 13h1.6M14.4 12.6h1.6" stroke-width="1.8"/>`),
  restart: s(`<path d="M4.5 12.5a7.8 7.8 0 1 0 2.3-5.8" stroke-width="2.3"/><path d="M4.2 3.8v5h5" stroke-width="2.3"/><path d="M12 20.3v1.6" stroke-width="1.8"/>`),
  user: s(`<circle cx="12" cy="8" r="4" ${F}/><path d="M4 21c1-5 4-7 8-7s7 2 8 7z" ${F}/>`),
  // power-up icons
  clock: s(`<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>`),
  bullet: s(`<path d="M9 21V10c0-4 3-7 3-7s3 3 3 7v11z"/><path d="M9 16h6"/>`),
  heartplus: s(`<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/><path d="M12 9v6M9 12h6"/>`),
  bolt: s(`<path d="M13 2L4 14h7l-1 8 9-12h-7z" ${F}/>`),
  mag: s(`<path d="M8 3h8l-1 18H9z"/><path d="M9 8h6M9 12h6M9 16h6"/>`),
  clover: s(`<circle cx="9" cy="9" r="3.2"/><circle cx="15" cy="9" r="3.2"/><circle cx="9" cy="15" r="3.2"/><circle cx="15" cy="15" r="3.2"/><path d="M15 15l5 6"/>`),
  gun: s(`<path d="M3 8h17v4h-9l-1 2H8l-1 6H3l1-6z"/><path d="M14 12v2"/>`),
  skull: s(`<path d="M12 3a7 7 0 0 0-7 7v4l2 2v3h10v-3l2-2v-4a7 7 0 0 0-7-7z"/><circle cx="9" cy="11" r="1.6" ${F}/><circle cx="15" cy="11" r="1.6" ${F}/><path d="M10 19v-2M14 19v-2"/>`),
  pierce: s(`<path d="M2 12h17M15 8l4 4-4 4"/><circle cx="8" cy="12" r="3"/>`),
  drop: s(`<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>`),
  fist: s(`<path d="M6 10V7a2 2 0 0 1 4 0v3M10 9V6a2 2 0 0 1 4 0v4M14 9V7a2 2 0 0 1 4 0v6c0 4-3 7-6 7s-6-2-6-6v-3"/>`),
  cross: s(`<path d="M12 3v18M7 8h10"/>`),
  lungs: s(`<path d="M12 4v8M12 12c-2-1-3 0-4-3S4 9 4 14s1 6 4 6 4-3 4-8zM12 12c2-1 3 0 4-3s4 0 4 5-1 6-4 6-4-3-4-8z"/>`),
  pumpkin: s(`<path d="M12 7c-5 0-8 3-8 7s3 6 8 6 8-2 8-6-3-7-8-7z"/><path d="M12 7V4l2-1"/><path d="M9 12l1 1M15 12l-1 1M9 16c2 1 4 1 6 0"/>`),
};
