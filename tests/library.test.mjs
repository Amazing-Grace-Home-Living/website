import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
test('story editions retain their chapter structure and source credits', async () => {
 const data = JSON.parse(await readFile('stories/library.json', 'utf8'));
 assert.equal(data.entries.length, 2);
 for (const e of data.entries) {
  const html = await readFile(`stories/${e.slug}/index.html`, 'utf8');
  assert.equal((html.match(/<section(?:\s|>)/g) || []).length, e.slug === 'the-matrix-of-conscience' ? 1 : 6);
  assert.ok(html.includes('Sheila Garcia')); assert.ok(!html.includes('Coming soon'));
 }
});
test('the removed recordings stay out of the repository', async () => {
 for (const directory of ['audio-library', 'assets/audio', 'assets/music']) {
  const names = await readdir(directory, { recursive: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  assert.deepEqual(names.filter(name => /\.(mp3|mid|midi|zip|wav|ogg|m4a|flac)$/i.test(name)), [], directory);
 }
});
