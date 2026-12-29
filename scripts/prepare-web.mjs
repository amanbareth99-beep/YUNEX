import { cp, mkdir } from 'node:fs/promises';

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
  recursive: true
});

console.log('ABAROX web files prepared.');
