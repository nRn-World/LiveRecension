import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEED = path.join(ROOT, 'data', 'seed-reviews.json');
const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL ? '/tmp' : path.join(ROOT, 'data');
const FILE = path.join(DATA_DIR, IS_VERCEL ? 'live-recension-reviews.json' : 'reviews.json');
const GIST_FILE = 'reviews.json';

let queue = Promise.resolve();

async function readSeed() {
  try {
    const parsed = JSON.parse(await fsp.readFile(SEED, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function gistConfig() {
  const token = process.env.GITHUB_TOKEN;
  const id = process.env.REVIEWS_GIST_ID;
  return token && id ? { token, id } : null;
}

async function readGist(cfg) {
  const res = await fetch(`https://api.github.com/gists/${cfg.id}`, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'LiveRecension',
    },
  });
  if (!res.ok) throw new Error(`Gist read failed (${res.status})`);
  const data = await res.json();
  const raw = data?.files?.[GIST_FILE]?.content;
  if (!raw) return readSeed();
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function writeGist(cfg, reviews) {
  const res = await fetch(`https://api.github.com/gists/${cfg.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'LiveRecension',
    },
    body: JSON.stringify({
      files: { [GIST_FILE]: { content: JSON.stringify(reviews, null, 2) } },
    }),
  });
  if (!res.ok) throw new Error(`Gist write failed (${res.status})`);
}

async function ensureFile() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  try {
    await fsp.access(FILE);
  } catch {
    await fsp.copyFile(SEED, FILE).catch(() => fsp.writeFile(FILE, '[]', 'utf8'));
  }
}

async function readAll() {
  const cfg = gistConfig();
  if (cfg) {
    try {
      return await readGist(cfg);
    } catch (error) {
      console.error('[LiveRecension:store] Gist read fallback:', error.message);
    }
  }
  await ensureFile();
  try {
    const parsed = JSON.parse(await fsp.readFile(FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeAll(reviews) {
  const cfg = gistConfig();
  if (cfg) {
    await writeGist(cfg, reviews);
    return;
  }
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(reviews, null, 2), 'utf8');
  await fsp.rename(tmp, FILE);
}

export async function listLocal() {
  return readAll();
}

/** Lägger till en recension och väntar tills den ligger lagrad. */
export function addLocal(review) {
  queue = queue.then(async () => {
    const all = await readAll();
    all.unshift(review);
    await writeAll(all);
    return review;
  });
  return queue;
}

/** Återställer demodata till ursprungsläget. */
export function resetLocal() {
  queue = queue.then(async () => {
    const seed = await readSeed();
    await writeAll(seed);
  });
  return queue;
}
