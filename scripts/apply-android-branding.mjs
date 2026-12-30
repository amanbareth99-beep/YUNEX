
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const root = process.cwd();
const res = `${root}/android/app/src/main/res`;
const source = `${root}/android-branding`;

if (!existsSync(`${res}/mipmap-mdpi`)) {
  throw new Error('Android project is not generated yet.');
}

if (!existsSync(`${source}/ic_launcher_foreground.png`)) {
  throw new Error('ABAROX foreground icon is missing.');
}

// Copy launcher icons for all screen densities
for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  const from = `${source}/mipmap-${density}`;
  const to = `${res}/mipmap-${density}`;

  await mkdir(to, { recursive: true });

  for (const file of ['ic_launcher.png', 'ic_launcher_round.png']) {
    const sourceFile = `${from}/${file}`;

    if (!existsSync(sourceFile)) {
      throw new Error(`Missing icon: ${sourceFile}`);
    }

    await cp(sourceFile, `${to}/${file}`, { force: true });
  }
}

// Copy foreground icon
await mkdir(`${res}/drawable`, { recursive: true });

await cp(
  `${source}/ic_launcher_foreground.png`,
  `${res}/drawable/ic_launcher_foreground.png`,
  { force: true }
);

// Create ABAROX launcher background color
await mkdir(`${res}/values`, { recursive: true });

const colors = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="abarox_launcher_background">#070B14</color>
</resources>
`;

await writeFile(`${res}/values/abarox_colors.xml`, colors, 'utf8');

// Create adaptive launcher icons
await mkdir(`${res}/mipmap-anydpi-v26`, { recursive: true });

const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/abarox_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
</adaptive-icon>
`;

for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  await writeFile(`${res}/mipmap-anydpi-v26/${name}`, adaptive, 'utf8');
}

console.log('ABAROX Android branding applied successfully.');
