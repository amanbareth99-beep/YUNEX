import { cp, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';

const root = process.cwd();
const output = `${root}/www`;

await mkdir(output, { recursive: true });

for (const file of [
  'index.html',
  'script.js',
  'style.css',
  'supabase-config.js'
]) {
  await cp(`${root}/${file}`, `${output}/${file}`);
}

await cp(`${root}/assets`, `${output}/assets`, {
  recursive: true,
  force: true
});

// Bundle the Capacitor App plugin bridge for the plain-JavaScript web app.
await build({
  entryPoints: [`${root}/scripts/android-back.js`],
  outfile: `${output}/android-back.js`,
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['es2022'],
  sourcemap: false
});

console.log('ABAROX web files and Android Back bridge prepared.');
