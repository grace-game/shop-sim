const paths = {
  shop: '<path d="M3 10v10h18V10M2 7l2-4h16l2 4v3a3 3 0 0 1-5 2 3 3 0 0 1-5 0 3 3 0 0 1-5 0 3 3 0 0 1-5-2zM9 20v-6h6v6M7 7h10"/>',
  stock: '<path d="M3 7l9-4 9 4v10l-9 4-9-4zm0 0 9 4 9-4m-9 4v10M7.5 5l9 4"/>',
  team: '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 5a3 3 0 0 1 0 6m5 9v-2a5 5 0 0 0-4-5"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-13 4h2m4 0h2m-8 3h2"/>',
  chart: '<path d="M3 3v18h18M8 16v-4m5 4V8m5 8v-6"/>',
  research:
    '<path d="M9 3h6m-5 0v7l-6 8a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-6-8V3M7 15h10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3"/>',
  rotate: '<path d="M20 5v5h-5m5 0a8 8 0 1 0 0 5"/>',
  hammer: '<path d="m14 4 2-2 6 6-2 2-2-2-5 5 1 2-7 7-3-3 7-7 2 1 5-5z"/>',
  truck:
    '<path d="M2 6h13v11H2zm13 4h4l3 4v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 8a4 4 0 0 0-6 4c0 3 3 5 6 4m-8-5h6m-6 2h5"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="m12 8 4 3-2 5h-4l-2-5zm0 0V3m4 8 5-2m-7 7 3 4m-7-4-3 4m1-9-5-2"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  play: '<path d="m8 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="3"/>',
  step: '<path d="m5 5 11 7-11 7z" fill="currentColor" stroke="none"/><path d="M18 5v14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  settings:
    '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="2" fill="var(--icon-cutout,#1b2632)"/><circle cx="15" cy="12" r="2" fill="var(--icon-cutout,#1b2632)"/><circle cx="10" cy="17" r="2" fill="var(--icon-cutout,#1b2632)"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.1"/>',
  shelf: '<path d="M4 21V4h16v17M4 10h16M4 17h16M7 10V7h3v3m5 7v-4h3v4"/>',
  star: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6-5.4-2.9L6.6 20l1-6-4.4-4.3 6.1-.9z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
} as const;
export type Icon = keyof typeof paths;

export function icon(name: Icon, size = 20): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}
