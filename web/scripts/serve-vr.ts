import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { lanAddresses } from '../controller-relay';
import { createFleetRelay } from '../vite-plugin-relay';

// Bundle as serve-vr.cjs beside dist/. Only serve the built game, never credentials.
const dist = path.join(__dirname, 'dist');
const cert = path.join(__dirname, 'certs/cert.pem');
const key = path.join(__dirname, 'certs/key.pem');
const port = Number(process.env.PORT ?? 5173);
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
};
const serve: http.RequestListener = (req, res) => {
  const route = (req.url ?? '').split('?')[0];
  const file = ['/', '/controller', '/admin', '/vr'].includes(route) ? '/index.html' : route;
  if ((req.method !== 'GET' && req.method !== 'HEAD') ||
      (file !== '/index.html' && !/^\/(assets|data)\/[\w.-]+\.(js|css|json)$/.test(file))) {
    res.writeHead(404).end();
    return;
  }
  fs.readFile(path.join(dist, file), (err, body) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(file)], 'Cache-Control': 'no-cache' });
    res.end(body);
  });
};
if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('Missing dist. Extract the full zip first.');
if (fs.existsSync(cert) !== fs.existsSync(key)) throw new Error('Place both cert.pem and key.pem in certs.');
const tls = fs.existsSync(cert);
const server = tls ? https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, serve)
  : http.createServer(serve);
createFleetRelay()(server);
server.on('error', (err) => { console.error(err.message); process.exitCode = 1; });
server.listen(port, '0.0.0.0', () => {
  const origin = (host: string) => `${tls ? 'https' : 'http'}://${host}:${port}`;
  const controller = origin('localhost') + '/controller';
  console.log('Space Matters | SC-B03 | Local simulation');
  console.log('Laptop & QR: ' + controller);
  for (const host of lanAddresses()) console.log('Phone direct: ' + origin(host) + '/vr');
  if (!tls) console.log('HTTP preview. For head tracking supply a trusted certificate in certs/.');
  console.log('Use a private Wi-Fi network. Keep this window open. Ctrl+C to stop.');
  if (process.platform === 'win32') execFile('explorer.exe', [controller]);
});
