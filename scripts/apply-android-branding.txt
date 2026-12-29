import { cp, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const root = process.cwd();
const res = `${root}/android/app/src/main/res`;
const source = `${root}/android-branding`;
if (!existsSync(`${res}/mipmap-mdpi`)) throw new Error('Android project is not generated yet.');
for (const density of ['mdpi','hdpi','xhdpi','xxhdpi','xxxhdpi']) {
  const from = `${source}/mipmap-${density}`;
  const to = `${res}/mipmap-${density}`;
  await mkdir(to, { recursive: true });
  for (const file of ['ic_launcher.png','ic_launcher_round.png']) {
    await cp(`${from}/${file}`, `${to}/${file}`);
  }
}
await mkdir(`${res}/drawable`, { recursive: true });
await cp(`${source}/ic_launcher_foreground.png`, `${res}/drawable/ic_launcher_foreground.png`);
await mkdir(`${res}/values`, { recursive: true });
const colorsPath = `${res}/values/abarox_colors.xml`;
const colors = `<?xml version="1.0" encoding="utf-8"?>\\n<resources>\\n    <color name="ic_launcher_background">#070B14</color>\\n</resources>\\n`;
await (await import('node:fs/promises')).writeFile(colorsPath, colors);
await mkdir(`${res}/mipmap-anydpi-v26`, { recursive: true });
const adaptive = `<?xml version="1.0" encoding="utf-8"?>\\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\\n    <background android:drawable="@color/ic_launcher_background"/>\\n    <foreground android:drawable="@drawable/ic_launcher_foreground"/>\\n</adaptive-icon>\\n`;
for (const name of ['ic_launcher.xml','ic_launcher_round.xml']) {
  await (await import('node:fs/promises')).writeFile(`${res}/mipmap-anydpi-v26/${name}`, adaptive);
}
console.log('Applied ABAROX launcher icon.');
