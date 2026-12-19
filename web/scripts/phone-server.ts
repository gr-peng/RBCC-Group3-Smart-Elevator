import http, {type IncomingMessage} from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { createFleetRelay } from '../vite-plugin-relay';

// Only expose built assets and the routes this game needs. No Vite source server on Wi-Fi.
const root = __dirname;
const {ip, preview, secure, fingerprint, expires, backendPort} = JSON.parse(fs.readFileSync(path.join(root, 'join.json'), 'utf8'));
const game = '/vr?backend=live&mission=s1&ai=1&seed=42&loop=0&assist=0&iphone=1';
const hosts = ['127.0.0.1:5173', 'localhost:5173', ip+':5173', ip+':8443'];
const local = (r: IncomingMessage) => r.socket.remoteAddress === '127.0.0.1' && hosts.slice(0,2).includes(r.headers.host ?? '');
const tls = (r: IncomingMessage) => 'encrypted' in r.socket && r.socket.encrypted;
function validHost(r: IncomingMessage) {
  return local(r) || (r.socket.localAddress === ip && r.headers.host === ip + (tls(r) ? ':8443' : ':5173'));
}
function validOrigin(r: IncomingMessage) {
  return r.headers.origin === (tls(r) ? 'https://' : 'http://') + r.headers.host;
}
const key = (r: IncomingMessage) => tls(r) ? '__Host-SM=' + secure : 'SMpreview=' + preview;
function permitted(r: IncomingMessage) {
  return validHost(r) && (local(r) || (r.headers.cookie ?? '').split(/;\s*/).includes(key(r)));
}
const types: Record<string, string> = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css', '.json':'application/json' };
const listener: http.RequestListener = (req,res) => {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  if (!validHost(req) || (req.headers.origin && !validOrigin(req))) return res.writeHead(403).end();
  const url = new URL(req.url ?? '/', 'http://localhost');
  const route = url.pathname;
  if (route === '/enter' && req.method === 'GET' && url.searchParams.get('k') === (tls(req) ? secure : preview)) {
    const pad = url.searchParams.get('pad') ?? '';
    const marker = /^[a-f0-9]{32}$/.test(pad) ? '#pad='+pad : '';
    res.setHeader('Set-Cookie',key(req)+'; Path=/; HttpOnly; SameSite=Lax'+(tls(req)?'; Secure':''));
    return res.writeHead(303, {Location:game+marker}).end();
  }
  if (!permitted(req)) return res.writeHead(403, {'Content-Type':'text/plain; charset=utf-8'}).end('Scan the current pairing code on your computer.');
  if (route === '/connect-info' && local(req)) {
    return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
      ip, game, fingerprint, expires,
      preview:'http://'+ip+':5173/enter?k='+preview, secure:'https://'+ip+':8443/enter?k='+secure
    }));
  }
  if (route === '/Space-Matters.cer' && !tls(req)) {
    return res.writeHead(200,{'Content-Type':'application/x-x509-ca-cert','Content-Disposition':'attachment; filename="Space-Matters.cer"'}).end(fs.readFileSync(path.join(root,'root.cer')));
  }
  // Keep the team's backend monitor available on the PC without exposing its data to paired phones.
  const desktopMonitor = local(req) && (
    (req.method === 'GET' && ['/api/health','/api/sessions','/api/ai/detections','/api/ai/cabin-scans'].includes(route)) ||
    (req.method === 'POST' && validOrigin(req) && route === '/api/ai/detect-cabin')
  );
  if (desktopMonitor || (req.method==='GET' && ['/health','/api/catalog'].includes(route)) ||
      (req.method==='POST' && validOrigin(req) && /^\/api\/ai\/(scenario|triage-object|debrief)$/.test(route))) {
    const len = Number(req.headers['content-length'] ?? 0);
    if (!Number.isSafeInteger(len) || len>1048576 || req.headers['transfer-encoding']) return res.writeHead(413).end();
    const up = http.request({host:'127.0.0.1', port:backendPort, method:req.method, path:route, headers:{
      'Content-Type':'application/json', 'Content-Length':len
    }}, r => {res.writeHead(r.statusCode ?? 502, {'Content-Type':'application/json'});r.pipe(res);});
    up.on('error',()=> {if(!res.headersSent)res.writeHead(502); res.end();});
    req.pipe(up);
    return;
  }
  const file = (['/', '/vr', '/admin','/controller'].includes(route) || (local(req) && route==='/connect')) ? '/index.html' : route;
  if (!['GET','HEAD'].includes(req.method ?? '') || (file !== '/index.html' && !/^\/(assets|data)\/[\w.-]+\.(js|css|json)$/.test(file))) return res.writeHead(404).end();
  fs.readFile(path.join(root,'../web/dist',file),(err,body)=>{
    if(err)return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':types[path.extname(file)]}).end(body);
  });
};
// Share the controller and spectator rooms across the three listeners.
const relay = http.createServer();
createFleetRelay()(relay);
const desktop = http.createServer(listener);
const phone = http.createServer(listener);
const headset = https.createServer({cert:fs.readFileSync(path.join(root,'server.pem')),key:fs.readFileSync(path.join(root,'key.pem'))},listener);
for(const server of [desktop,phone,headset]) {
  server.on('upgrade',(req:IncomingMessage,socket:net.Socket,head:Buffer)=>{
    if (!permitted(req) || !validOrigin(req)) return socket.destroy();
    if(req.url==='/ws/relay' || req.url==='/ws/phone-controller') return relay.emit('upgrade',req,socket,head);
    if (!/^\/ws\/session\/[a-zA-Z0-9_-]{1,48}$/.test(req.url ?? '')) return socket.destroy();
    const upstream=net.connect(backendPort,'127.0.0.1');
    upstream.on('error',()=>socket.destroy());
    socket.on('error',()=>upstream.destroy());
    socket.on('close',()=>upstream.destroy());
    upstream.on('close',()=>socket.destroy());
    upstream.on('connect',()=>{
      upstream.write('GET '+req.url+' HTTP/1.1\r\nHost: 127.0.0.1:'+backendPort+'\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: '+req.headers['sec-websocket-key']+'\r\n\r\n');
      if(head.length)upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
  });
}
desktop.listen(5173, '127.0.0.1');
phone.listen(5173, ip);
headset.listen(8443, ip);
