// Browser demo only: answers this page's own fetch() calls to /api/... (and the other server
// paths) from pages/demo-backend.js, inside this tab. pages/build.mjs inlines both files into
// dist/demo-backend.js, which loads before app.js and stage.js make their first request.
const backend = createBackend({ mode: 'browser-demo' });
const realFetch = window.fetch.bind(window);
const basePath = new URL('./', document.baseURI).pathname;   // "/firsthand/" on GitHub Pages
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

window.fetch = async function demoFetch(input, init = {}) {
  const req = input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input), document.baseURI);
  if (url.origin !== location.origin || !url.pathname.startsWith(basePath)) return realFetch(input, init);
  const path = `/${url.pathname.slice(basePath.length)}`;
  if (!/^\/(api|a2a|mcp|vapi)(\/|$)|^\/\.well-known\//.test(path)) return realFetch(input, init);

  const method = String(init.method || req?.method || 'GET').toUpperCase();
  let body = {};
  try { body = init.body ? JSON.parse(init.body) : {}; } catch { return json(400, { error: 'Body must be JSON' }); }
  const [status, out] = await backend.handle(method, path, body);
  return json(status, out);
};
