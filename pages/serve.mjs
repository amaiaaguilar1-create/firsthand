// Serves dist/ under /firsthand/, the way GitHub Pages serves this repo, to try the build locally.
//   npm run preview:pages   then open http://localhost:4173/firsthand/
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 4173);
const BASE = '/firsthand/';
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

function send(res, status, headers, body = '') { res.writeHead(status, headers); res.end(body); }
function notFound(res, path) { console.log(`404 ${path}`); send(res, 404, { 'Content-Type': 'text/plain' }, 'Not found'); }

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/' || pathname === BASE.slice(0, -1)) return send(res, 302, { Location: BASE });
  if (!pathname.startsWith(BASE)) return notFound(res, pathname);
  let file = normalize(join(dist, decodeURIComponent(pathname.slice(BASE.length))));
  if (!file.startsWith(dist) && `${file}${sep}` !== dist) return notFound(res, pathname);
  try {
    if ((await stat(file)).isDirectory()) {
      if (!pathname.endsWith('/')) return send(res, 301, { Location: `${pathname}/` });
      file = join(file, 'index.html');
    }
    const body = await readFile(file);
    send(res, 200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }, body);
  } catch {
    notFound(res, pathname);
  }
}).listen(PORT, () => console.log(`Browser demo on http://localhost:${PORT}${BASE}`));
