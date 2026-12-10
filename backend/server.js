// Zero-dependency HTTP server: JSON API + static frontend.  Run: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const db = require('./src/store');
const agent = require('./src/agent');

const PORT = process.env.PORT || 3000;
const WEB = path.join(__dirname, '..', 'frontend');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

const readBody = (req) => new Promise((res, rej) => {
  try {
    if (req.body !== undefined) {
      return res(typeof req.body === 'string' ? (req.body ? JSON.parse(req.body) : {}) : (req.body || {}));
    }
  } catch {
    return rej(new agent.HttpError(400, 'Invalid JSON'));
  }
  let b = '';
  req.on('data', (c) => { b += c; if (b.length > 1e6) { req.destroy(); rej(new agent.HttpError(413, 'Body too large')); } });
  req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch { rej(new agent.HttpError(400, 'Invalid JSON')); } });
});
const send = (res, status, data) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
};

async function api(req, res, url) {
  const { pathname } = url, m = req.method;
  let r;
  if (m === 'GET' && pathname === '/api/places') r = db.PLACES;
  else if (m === 'GET' && pathname === '/api/stats') {
    const D = db.get();
    r = { found: D.found.filter((f) => f.status === 'available').length, openReports: D.lost.filter((l) => l.status === 'open').length, returned: D.found.filter((f) => f.status === 'returned').length };
  }
  else if (m === 'POST' && pathname === '/api/lost') r = agent.reportLost(await readBody(req));
  else if (m === 'POST' && pathname === '/api/found') r = agent.reportFound(await readBody(req));
  else if (m === 'POST' && pathname === '/api/claims') r = agent.claim(await readBody(req));
  else if (m === 'POST' && pathname === '/api/handover/redeem') r = agent.redeem((await readBody(req)).code);
  else if (m === 'GET' && /^\/api\/reports\/[\w-]+\/matches$/.test(pathname)) r = agent.matchesForReport(pathname.split('/')[3]);
  else if (m === 'GET' && pathname === '/api/notifications') r = db.get().notifications.slice(-50);
  else return send(res, 404, { error: 'Not found' });
  send(res, 200, r);
}

function serveStatic(req, res, url) {
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.join(WEB, path.normalize(rel));
  if (!file.startsWith(WEB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    if (!(e instanceof agent.HttpError)) console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
  }
}

if (require.main === module) {
  http.createServer(handler).listen(PORT, () => console.log(`Tagback running at http://localhost:${PORT}`));
}

module.exports = handler;
