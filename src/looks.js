// Colour. One palette per region, one pair per comet. Values are linear light, may exceed 1.
const hex = h => [1, 3, 5].map(i => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 1.6));
// Dust is held to one brightness so that no region drowns the game or the words over it.
const even = (c, top) => { const l = 0.21 * c[0] + 0.72 * c[1] + 0.07 * c[2], k = Math.min(1, top / l); return c.map(v => v * k); };
const pal = (bg0, bg1, a, b, ink, accent) => ({ bg0: hex(bg0), bg1: hex(bg1), a: even(hex(a), 0.3), b: even(hex(b), 0.5), ink: hex(ink), accent: hex(accent), css: accent });

export const PALETTES = [
  pal('#040a14', '#08202c', '#0d6f8f', '#79e0c4', '#dff6f2', '#ffe0a0'), // Nightwater: tide-pool teal
  pal('#10060a', '#2a1014', '#b03c2c', '#ffb061', '#ffeeda', '#ffd08a'), // Giants: terracotta and apricot
  pal('#04100b', '#0a261a', '#1e8a58', '#d0ea6a', '#f0fbe2', '#f6ff9e'), // Drifters: moss and lime
  pal('#0b0a14', '#1c1830', '#5a62b8', '#ff8fa0', '#f3ecfa', '#ffb8a4'), // Belts: slate and rose
  pal('#030718', '#07154a', '#1d3fe0', '#52d8ff', '#e2f4ff', '#b8f2ff'), // Pulsars: ultramarine and ice
  pal('#070203', '#22060a', '#b8121e', '#ffb02e', '#fff0dc', '#ffd27a'), // Maw: ember and gold
  pal('#050508', '#14101e', '#8a3fb0', '#4fe0b0', '#f4f0ff', '#ffd9f0'), // Deep Field: aurora
  pal('#050806', '#101c1a', '#c0683a', '#5ac8d8', '#f6f2ea', '#ffe3b8'), // Deep Field II: copper and sea
  pal('#080610', '#1a0e2a', '#d03a78', '#ffc06a', '#fff0f0', '#ffe0b0'), // Deep Field III: magnolia
];
export const paletteFor = r => PALETTES[r < 6 ? r : 6 + ((r - 6) % 3)];

// Comets are looks only: nobody can buy an advantage.
export const COMETS = [
  { id: 'spark', name: 'First Light', c: ['#fff2cf', '#ffb35c'], cost: 0 },
  { id: 'tide', name: 'Tide', c: ['#dffcff', '#2fb8d8'], cost: 40 },
  { id: 'moss', name: 'Firefly', c: ['#faffd0', '#8fd62f'], cost: 90 },
  { id: 'koi', name: 'Koi', c: ['#fff6ee', '#ff5a2a'], cost: 160 },
  { id: 'rose', name: 'Rosewater', c: ['#fff0f3', '#ff6f9c'], cost: 260 },
  { id: 'ink', name: 'Octopus Ink', c: ['#e6e2ff', '#5a48ff'], cost: 400 },
  { id: 'jade', name: 'Jade', c: ['#eafff4', '#16c98a'], cost: 600 },
  { id: 'copper', name: 'Verdigris', c: ['#ffd9b0', '#2fc2a8'], cost: 900 },
  { id: 'giant', name: 'Giantslayer', c: ['#ffe9c4', '#e0752a'], feat: { grazes: 25 }, how: 'Skim 25 planets' },
  { id: 'nova', name: 'Afternova', c: ['#ffffff', '#ffd23a'], feat: { novas: 20 }, how: 'Ignite Nova 20 times' },
  { id: 'maw', name: 'Event Horizon', c: ['#ffe8d8', '#c01228'], feat: { region: 5 }, how: 'Reach The Maw' },
  { id: 'aurora', name: 'Aurora', c: ['#e8fff6', '#58f0c0'], shift: true, feat: { region: 6 }, how: 'Reach Deep Field' },
].map(c => ({ ...c, head: hex(c.c[0]), tail: hex(c.c[1]) }));
export const cometById = id => COMETS.find(c => c.id === id) || COMETS[0];

export const HOT = [1.3, 0.34, 0.16], GOLD = [1.25, 0.82, 0.28], WHITE = [1, 1, 1];
export function hue(h, out = [0, 0, 0]) {
  for (let i = 0; i < 3; i++) { const v = 0.5 + 0.5 * Math.cos(6.28318 * (h + i / 3)); out[i] = 0.15 + v * 1.05; }
  return out;
}
