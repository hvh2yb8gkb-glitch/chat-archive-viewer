// Maakt kleine, echt afspeelbare testmedia met Edge. Eén keer nodig; het resultaat staat in tests/fixtures.
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: 'msedge', args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const files = await page.evaluate(async () => {
  const out: Record<string, string> = {};
  const save = async (name: string, blob: Blob) => {
    out[name] = await new Promise(ok => {
      const reader = new FileReader();
      reader.onload = () => ok((reader.result as string).split(',')[1]!);
      reader.readAsDataURL(blob);
    });
  };
  const canvas = document.createElement('canvas');
  canvas.width = 270;
  canvas.height = 480;
  const g = canvas.getContext('2d')!;
  const picture = (type: string) => new Promise<Blob>(ok => canvas.toBlob(b => ok(b!), type, 0.8));
  const scene = (hue: number, y: number) => {
    g.fillStyle = `hsl(${hue} 70% 75%)`; g.fillRect(0, 0, 270, 480);
    g.fillStyle = `hsl(${hue + 40} 80% 90%)`; g.beginPath(); g.arc(180, y, 34, 0, 7); g.fill();
    g.fillStyle = `hsl(${hue + 180} 35% 35%)`; g.beginPath();
    g.moveTo(0, 330); g.lineTo(90, 220); g.lineTo(160, 310); g.lineTo(270, 240); g.lineTo(270, 480); g.lineTo(0, 480); g.fill();
  };
  for (let i = 0; i < 4; i++) { scene(i * 85, 120); await save(`foto-${i + 1}.jpg`, await picture('image/jpeg')); }
  g.clearRect(0, 0, 270, 480);
  g.fillStyle = 'rgb(0 0 0 / .6)'; g.fillRect(0, 200, 270, 44);
  g.fillStyle = '#fff'; g.font = '20px sans-serif'; g.textAlign = 'center'; g.fillText('testlaag', 135, 229);
  await save('laag.png', await picture('image/png'));

  const record = (stream: MediaStream, mimeType: string, ms: number) => new Promise<Blob>(ok => {
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks: Blob[] = [];
    recorder.ondataavailable = e => chunks.push(e.data);
    recorder.onstop = () => ok(new Blob(chunks));
    recorder.start();
    setTimeout(() => recorder.stop(), ms);
  });
  let y = 60;
  const timer = setInterval(() => scene(200, y += 6), 40);
  await save('video.mp4', await record(canvas.captureStream(25), 'video/mp4;codecs=avc1.42E01E', 1200));
  clearInterval(timer);
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  const target = audio.createMediaStreamDestination();
  tone.connect(target);
  tone.start();
  await save('spraak.mp4', await record(target.stream, 'audio/mp4;codecs=mp4a.40.2', 1200));
  return out;
});
await browser.close();
for (const [name, data] of Object.entries(files)) {
  await writeFile(new URL(`../tests/fixtures/${name}`, import.meta.url), Buffer.from(data, 'base64'));
  console.log(name, Buffer.from(data, 'base64').length);
}
