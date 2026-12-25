// Serves dist/ the way Vercel does: compressed text, trailing slashes, 404.html and the headers in vercel.json.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { brotliCompressSync, constants } from 'node:zlib';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2',
};
const TEXT = /html|javascript|css|svg|xml|plain|json/;
const { headers: RULES } = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
const packed = new Map(); // compressed files, by path

const headersFor = (path) => Object.fromEntries(
  RULES.filter((r) => new RegExp(`^${r.source}$`).test(path)).flatMap((r) => r.headers.map((h) => [h.key, h.value])));

async function send(res, path, file, status = 200) {
  const type = TYPES[extname(file)] ?? 'application/octet-stream', head = { 'Content-Type': type, ...headersFor(path) };
  if (!TEXT.test(type)) return res.writeHead(status, head).end(await readFile(file));
  if (!packed.has(file)) packed.set(file, brotliCompressSync(await readFile(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }));
  res.writeHead(status, { ...head, 'Content-Encoding': 'br' }).end(packed.get(file));
}

const handler = async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = normalize(join(ROOT, path));
    if (!file.startsWith(normalize(ROOT))) return res.writeHead(403).end();
    const info = await stat(file).catch(() => null);
    if (info?.isDirectory() && !path.endsWith('/')) return res.writeHead(308, { Location: `${path}/` }).end();
    const page = info?.isDirectory() ? join(file, 'index.html') : file;
    if (await stat(page).catch(() => null)) return await send(res, path, page);
    await send(res, path, join(ROOT, '404.html'), 404);
  } catch (e) {
    console.error(req.url, e);
    res.writeHead(500).end();
  }
};

/** Port 0 picks a free one. */
export const startServer = (port) => new Promise((done) => { const server = createServer(handler).listen(port, () => done(server)); });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4400);
  await startServer(port);
  console.log(`dist/ on http://localhost:${port}`);
}
