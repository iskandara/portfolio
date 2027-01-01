// Password-protected projects.
// The readable files live in private/works/*.json, which is git-ignored because this repo is public.
// Only the encrypted result, content/locked.json, is committed.
//
//   LOCK_PASSWORD='...' node scripts/lock-works.mjs          encrypt private/works/ into content/locked.json
//   LOCK_PASSWORD='...' node scripts/lock-works.mjs --open   decrypt content/locked.json back into private/works/
//
// Then run `node scripts/build-works.mjs`. A forgotten password can't be recovered.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const password = (process.env.LOCK_PASSWORD || '').trim();
if (!password) { console.error('Set LOCK_PASSWORD first.'); process.exit(1); }

const dir = new URL('../private/works/', import.meta.url);
const out = new URL('../content/locked.json', import.meta.url);
const b64 = (u) => Buffer.from(u).toString('base64');

async function key(salt, iter) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

if (process.argv.includes('--open')) {
  const l = JSON.parse(readFileSync(out, 'utf8'));
  const [salt, iv, data] = [l.salt, l.iv, l.data].map((s) => Buffer.from(s, 'base64'));
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(salt, l.iter), data); }
  catch { console.error('Wrong password.'); process.exit(1); }
  const works = JSON.parse(new TextDecoder().decode(plain));
  mkdirSync(dir, { recursive: true });
  for (const w of works) writeFileSync(new URL(w.id + '.json', dir), JSON.stringify(w, null, 2) + '\n');
  console.log(`opened ${works.length} projects into private/works/`);
} else {
  const works = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
  if (!works.length) { console.error('private/works/ is empty. Run with --open first.'); process.exit(1); }
  const iter = 600000, salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(salt, iter), new TextEncoder().encode(JSON.stringify(works)));
  // everything in `cards` is public: it is what visitors see before unlocking
  const cards = works.map((w) => ({ order: w.order, id: w.id, title: w.title, cat: w.cat, cats: w.cats, locked: true }));
  writeFileSync(out, JSON.stringify({ cards, iter, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) }, null, 2) + '\n');
  console.log(`locked ${works.length} projects`);
}
