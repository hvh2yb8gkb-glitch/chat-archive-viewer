export type Scene = 'tent' | 'vuur' | 'meer' | 'strand' | 'stad' | 'sneeuw' | 'bos' | 'koffie' | 'laag';

const [W, H] = [720, 960];
const done = new Map<string, Uint8Array<ArrayBuffer>>();

/** Tekent een eenvoudige plaat voor het voorbeeld, zodat er geen echte foto's nodig zijn. */
export function drawScene(scene: Scene, text = ''): Uint8Array<ArrayBuffer> {
  const known = done.get(scene + text);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const sky = (top: string, bottom: string) => {
    const fill = c.createLinearGradient(0, 0, 0, H * 0.7);
    fill.addColorStop(0, top);
    fill.addColorStop(1, bottom);
    c.fillStyle = fill;
    c.fillRect(0, 0, W, H);
  };
  const shape = (color: string, ...points: [number, number][]) => {
    c.fillStyle = color;
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x * W, y * H);
    c.fill();
  };
  const round = (color: string, x: number, y: number, rx: number, ry = rx) => {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x * W, y * H, rx * W, ry * W, 0, 0, 7);
    c.fill();
  };
  const box = (color: string, x: number, y: number, w: number, h: number) => { c.fillStyle = color; c.fillRect(x * W, y * H, w * W, h * H); };
  const hills = (color: string, y: number, ...heights: number[]) =>
    shape(color, [0, 1], ...heights.map((h, i): [number, number] => [i / (heights.length - 1), y - h]), [1, 1]);
  const pine = (color: string, x: number, y: number, size: number) => {
    for (const [up, wide] of [[0, 1], [0.35, 0.8], [0.7, 0.6]] as const) {
      shape(color, [x - size * wide * 0.4, y - size * up], [x, y - size * (up + 0.7)], [x + size * wide * 0.4, y - size * up]);
    }
  };

  switch (scene) {
    case 'tent':
      sky('#ff9a6b', '#ffd9a0');
      round('#fff0c9', 0.68, 0.4, 0.13);
      hills('#a65a6b', 0.55, 0.04, 0.2, 0.05, 0.17, 0.02);
      box('#5e7fa8', 0, 0.56, 1, 0.2);
      box('#2f4a45', 0, 0.74, 1, 0.26);
      shape('#f4e3c1', [0.15, 0.9], [0.42, 0.63], [0.69, 0.9]);
      shape('#6b4a3a', [0.35, 0.9], [0.42, 0.7], [0.49, 0.9]);
      break;
    case 'vuur':
      sky('#111a38', '#26345f');
      for (let i = 0; i < 40; i++) round('#dfe7ff', (i * 0.377) % 1, (i * 0.141) % 0.45, 0.004);
      hills('#0c1329', 0.62, 0.1, 0.2, 0.08, 0.22, 0.1, 0.17);
      round('#5b3526', 0.5, 0.86, 0.34, 0.07);
      shape('#ff8a3c', [0.34, 0.84], [0.42, 0.7], [0.5, 0.56], [0.59, 0.71], [0.66, 0.84]);
      shape('#ffd978', [0.42, 0.84], [0.5, 0.68], [0.58, 0.84]);
      break;
    case 'meer':
      sky('#7fb6e6', '#e6f2fb');
      hills('#6f8fae', 0.5, 0.1, 0.26, 0.12, 0.2, 0.08);
      hills('#3f6b57', 0.55, 0.03, 0.07, 0.02, 0.06, 0.03);
      box('#4a86b5', 0, 0.55, 1, 0.45);
      for (let i = 0; i < 9; i++) box('#7fb0d3', (i * 0.29) % 0.8, 0.6 + i * 0.04, 0.2, 0.004);
      shape('#8a5a3c', [0.3, 0.78], [0.7, 0.78], [0.62, 0.84], [0.38, 0.84]);
      break;
    case 'strand':
      sky('#58b7e8', '#d6f1ff');
      round('#fff3b0', 0.24, 0.2, 0.1);
      box('#1f8fb8', 0, 0.5, 1, 0.2);
      box('#f0d9a4', 0, 0.68, 1, 0.32);
      box('#8a6242', 0.655, 0.52, 0.012, 0.34);
      shape('#e8505b', [0.4, 0.58], [0.5, 0.46], [0.66, 0.42], [0.82, 0.46], [0.92, 0.58]);
      shape('#ffffff', [0.56, 0.58], [0.6, 0.47], [0.66, 0.42], [0.72, 0.47], [0.76, 0.58]);
      break;
    case 'stad':
      sky('#2c2f5b', '#f0907a');
      [0.42, 0.6, 0.35, 0.7, 0.5, 0.62, 0.38].forEach((h, i) => {
        box(i % 2 ? '#1d2140' : '#272c54', i / 7, 1 - h, 1 / 7 + 0.004, h);
        for (let row = 0; row < h * 14; row++) for (const col of [0.025, 0.085]) if ((i * 7 + row * 3 + col * 100) % 4 > 1.4) box('#ffd98a', i / 7 + col, 1.03 - h + row * 0.065, 0.03, 0.025);
      });
      break;
    case 'sneeuw':
      sky('#9fc0dd', '#eef5fb');
      hills('#cfdfec', 0.6, 0.12, 0.28, 0.14, 0.24, 0.1);
      hills('#ffffff', 0.72, 0.02, 0.05, 0.01, 0.04);
      for (const [x, y, s] of [[0.14, 0.78, 0.16], [0.86, 0.82, 0.2]] as const) pine('#2f5d50', x, y, s);
      round('#dbe6f0', 0.5, 0.85, 0.15); round('#e6eef6', 0.5, 0.69, 0.1);
      round('#22262e', 0.465, 0.68, 0.012); round('#22262e', 0.535, 0.68, 0.012);
      shape('#ff8a3c', [0.5, 0.69], [0.6, 0.705], [0.5, 0.71]);
      break;
    case 'bos':
      sky('#cfe8c6', '#f5f7dc');
      for (let i = 0; i < 9; i++) pine(i % 2 ? '#6fa07a' : '#83b38b', i / 8, 0.72, 0.24);
      for (let i = 0; i < 6; i++) pine(i % 2 ? '#2f6b4a' : '#3d7d58', i / 5, 0.88, 0.3);
      box('#4d6b3a', 0, 0.86, 1, 0.14);
      shape('#c9ad7d', [0.44, 0.86], [0.54, 0.86], [0.7, 1], [0.3, 1]);
      break;
    case 'koffie':
      box('#c98f5f', 0, 0, 1, 1);
      for (let i = 0; i < 6; i++) box('#b87e50', 0, i / 6, 1, 0.006);
      round('#f3efe8', 0.5, 0.52, 0.36); round('#ffffff', 0.5, 0.52, 0.27); round('#6b4028', 0.5, 0.52, 0.23);
      round('#e9cfa8', 0.44, 0.49, 0.07); round('#e9cfa8', 0.56, 0.49, 0.07);
      shape('#e9cfa8', [0.375, 0.505], [0.625, 0.505], [0.5, 0.61]);
      break;
    case 'laag':
      box('rgb(0 0 0 / .55)', 0, 0.44, 1, 0.09);
      c.fillStyle = '#ffffff';
      c.font = '600 40px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, W / 2, H * 0.485, W - 40);
  }
  // Niet met toBlob: dat wacht in Chrome en Edge per plaat tot een seconde op een rustig moment.
  const drawn = dataUrlBytes(canvas.toDataURL(scene === 'laag' ? 'image/png' : 'image/jpeg', 0.85));
  done.set(scene + text, drawn);
  return drawn;
}

export const dataUrlBytes = (url: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0));
