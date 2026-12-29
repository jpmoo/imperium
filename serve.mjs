// Imperium's local server: serves web/ on this machine only, and opens the game in the
// default browser. No dependencies beyond Node itself (18 or later).
//
//   node serve.mjs            serve on port 8196 (or the next free one) and open the browser
//   node serve.mjs 9000       a given port
//   node serve.mjs --no-open  do not open the browser
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { exec } from 'node:child_process';

const root = path.join(path.dirname(url.fileURLToPath(import.meta.url)), 'web');
const args = process.argv.slice(2);
const want = Number(args.find((a) => /^\d+$/.test(a)) || process.env.PORT || 8196);
const open = !args.includes('--no-open') && !process.env.NO_OPEN;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(root, p).replace(/[\/]+$/, '');
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

function openBrowser(link) {
  const cmd = process.platform === 'win32' ? `start "" "${link}"` : process.platform === 'darwin' ? `open "${link}"` : `xdg-open "${link}"`;
  exec(cmd, (e) => { if (e) console.log(`Open ${link} in your browser.`); });
}

/** Is it this game that holds the port? */
function running(at, tell) {
  let said = false; const say = (v) => { if (!said) { said = true; tell(v); } };
  const q = http.get({ host: '127.0.0.1', port: at, path: '/', timeout: 1500 }, (r) => { let t = ''; r.setEncoding('utf8'); r.on('data', (d) => { t += d; if (t.length > 20000) q.destroy(); }); r.on('end', () => say(/<title>Imperium/.test(t))); r.on('close', () => say(false)); });
  q.on('timeout', () => q.destroy()); q.on('error', () => say(false));
}

// the port asked for, or the next free one; on 127.0.0.1 only, so nothing off this machine sees it
let port = want, tries = 20;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && tries-- > 0) return running(port, (yes) => {
    // started twice: show the game already running, where the saved game is, not a second one without it
    if (yes) { console.log(`\n  IMPERIUM is already running at http://127.0.0.1:${port}/\n`); if (open) openBrowser(`http://127.0.0.1:${port}/`); return; }
    port += 1; server.listen(port, '127.0.0.1');
  });
  console.error(`Could not start the server: ${e.message}`); process.exit(1);
});
server.on('listening', () => {
  const link = `http://127.0.0.1:${port}/`;
  console.log(`\n  IMPERIUM is running at ${link}\n  Leave this window open while you play. Close it (or press Ctrl+C) to stop.\n`);
  if (open) openBrowser(link);
});
server.listen(port, '127.0.0.1');
