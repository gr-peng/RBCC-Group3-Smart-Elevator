import fs from 'fs';
import { attachControllerRelay } from './controller-relay';
import http from 'http';
import os from 'os';
import type { Plugin } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage } from 'http';
import type { Duplex } from 'stream';

interface RelayClientMeta {
  role: 'player' | 'admin';
  deviceId: string;
  lastTelemetry: unknown | null;
  lastPreview: { imageDataUrl: string; updatedAt: number } | null;
  lastSeen: number;
}

export interface FleetRelayPluginOptions {
  httpsEnabled?: boolean;
  certPath?: string;
  httpsPort?: number;
  certHelperPort?: number;
}

function getLocalLanIp(): string {
  const ifaces = os.networkInterfaces();
  for (const name of ['en0', 'en1']) {
    for (const i of ifaces[name] || []) {
      if (i.family === 'IPv4' && !i.internal) return i.address;
    }
  }
  for (const list of Object.values(ifaces)) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) return i.address;
    }
  }
  return '127.0.0.1';
}

/**
 * Lightweight built-in multi-device WebSocket relay on `/ws/relay`.
 * Runs directly on Vite's HTTP/HTTPS server (dev & preview) so phones, tablets,
 * and laptops on the same LAN or behind one cloudflared HTTPS tunnel sync
 * cleanly with zero Python backend required.
 *
 * When local TLS certs (`web/certs/cert.pem`) are present, also starts a tiny
 * plain-HTTP certificate onboarding helper on port 5174 (matching VR_Video_Streamer_Mac)
 * so iPhones/Androids can download & trust the local HTTPS cert in 30 seconds for gyroscope VR!
 */
export function createFleetRelay(options: FleetRelayPluginOptions = {}) {
  let certHelperServer: http.Server | null = null;

  const startCertHelperIfNeeded = () => {
    if (!options.httpsEnabled || !options.certPath || !fs.existsSync(options.certPath)) return;
    if (certHelperServer) return;

    const certBytes = fs.readFileSync(options.certPath);
    const helperPort = options.certHelperPort ?? 5174;
    const appPort = options.httpsPort ?? 5173;
    const ip = getLocalLanIp();

    certHelperServer = http.createServer((req, res) => {
      const pathname = (req.url || '/').split('?')[0];
      if (pathname === '/cert' || pathname === '/cert.pem') {
        res.writeHead(200, {
          'Content-Type': 'application/x-x509-ca-cert',
          'Content-Disposition': 'attachment; filename="space-matters-vr.crt"',
          'Cache-Control': 'no-store',
        });
        res.end(certBytes);
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Space Matters VR — Phone HTTPS Setup</title>
<body style="font-family:-apple-system,system-ui,sans-serif;background:#F2F1EC;color:#161616;max-width:34em;margin:2em auto;padding:1.25em;line-height:1.55">
  <div style="border:2px solid #000;background:#fff;padding:1.25em;box-shadow:4px 4px 0 #000">
    <div style="display:inline-block;background:#FAF089;border:1.5px solid #000;padding:2px 8px;font-family:monospace;font-size:12px;font-weight:700">SPACE MATTERS · PHONE VR SETUP</div>
    <h1 style="margin:0.5em 0 0.3em;font-size:1.45em">One-Time HTTPS Gyroscope Setup</h1>
    <p style="font-size:0.92em;color:#333">Mobile Safari &amp; Chrome require trusted HTTPS to enable your phone's gyroscope inside VR goggles.</p>
    <p><a href="/cert" style="display:inline-block;background:#FAF089;color:#000;border:2px solid #000;padding:10px 16px;font-weight:700;text-decoration:none">1. Download Local Certificate (.crt)</a></p>
    <p style="margin-top:1em"><b>2. Install &amp; Trust on Your Phone:</b></p>
    <ul style="font-size:0.9em;padding-left:1.3em">
      <li><b>iPhone:</b> Settings &rsaquo; <b>Profile Downloaded</b> &rsaquo; Install, then Settings &rsaquo; General &rsaquo; About &rsaquo; <b>Certificate Trust Settings</b> &rsaquo; enable full trust for <i>Space Matters VR</i>.</li>
      <li><b>Android:</b> Settings &rsaquo; Security &rsaquo; Encryption &amp; Credentials &rsaquo; <b>Install a certificate</b> &rsaquo; <b>CA certificate</b> &rsaquo; choose <code>space-matters-vr.crt</code>.</li>
    </ul>
    <p style="margin-top:1.1em"><b>3. Launch the Game:</b><br>
      <a href="https://${ip}:${appPort}/vr" style="display:inline-block;margin-top:6px;background:#161616;color:#FAF089;border:2px solid #000;padding:10px 16px;font-weight:700;text-decoration:none">Open Phone VR → https://${ip}:${appPort}/vr</a>
    </p>
  </div>
</body>`);
    });

    certHelperServer.on('error', () => {
      // Non-fatal if port 5174 is already in use
    });
    certHelperServer.listen(helperPort, '0.0.0.0', () => {
      console.log(`  ➜  Phone VR Cert Setup: http://${ip}:${helperPort}/`);
      console.log(`  ➜  Phone VR HTTPS URL:  https://${ip}:${appPort}/vr`);
    });
  };

  const attachRelay = (httpServer: {
    on: (event: string, cb: (req: IncomingMessage, socket: Duplex, head: Buffer) => void) => void;
  }) => {
    attachControllerRelay(httpServer);
    const wss = new WebSocketServer({ noServer: true });
    const clients = new Map<WebSocket, RelayClientMeta>();

    const broadcastToAdmins = (payload: unknown) => {
      const serialized = JSON.stringify(payload);
      for (const [ws, meta] of clients.entries()) {
        if (meta.role === 'admin' && ws.readyState === WebSocket.OPEN) {
          ws.send(serialized);
        }
      }
    };

    const countAdmins = () => {
      let count = 0;
      for (const [ws, meta] of clients.entries()) {
        if (meta.role === 'admin' && ws.readyState === WebSocket.OPEN) count++;
      }
      return count;
    };

    const notifyAdminPresence = () => {
      const adminCount = countAdmins();
      const msg = JSON.stringify({
        type: 'admin_presence',
        activeAdmins: adminCount,
      });
      for (const [ws, meta] of clients.entries()) {
        if (meta.role === 'player' && ws.readyState === WebSocket.OPEN) {
          ws.send(msg);
        }
      }
    };

    const buildSnapshot = () => {
      const devices: unknown[] = [];
      for (const [ws, meta] of clients.entries()) {
        if (meta.role === 'player' && ws.readyState === WebSocket.OPEN && meta.lastTelemetry) {
          devices.push({
            telemetry: meta.lastTelemetry,
            preview: meta.lastPreview,
          });
        }
      }
      return { type: 'fleet_snapshot', devices, serverTime: Date.now() };
    };

    httpServer.on('upgrade', (request, socket, head) => {
      const url = request.url || '';
      if (!url.startsWith('/ws/relay')) return;

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    });

    wss.on('connection', (ws) => {
      clients.set(ws, {
        role: 'player',
        deviceId: '',
        lastTelemetry: null,
        lastPreview: null,
        lastSeen: Date.now(),
      });

      ws.on('message', (raw) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        const meta = clients.get(ws);
        if (!meta) return;
        meta.lastSeen = Date.now();

        switch (msg.type) {
          case 'register': {
            meta.role = msg.role === 'admin' ? 'admin' : 'player';
            meta.deviceId = typeof msg.deviceId === 'string' ? msg.deviceId : '';
            if (meta.role === 'admin') {
              ws.send(JSON.stringify(buildSnapshot()));
              notifyAdminPresence();
            } else {
              ws.send(
                JSON.stringify({
                  type: 'admin_presence',
                  activeAdmins: countAdmins(),
                }),
              );
            }
            break;
          }
          case 'device_telemetry': {
            meta.role = 'player';
            const telemetry = msg.telemetry as Record<string, unknown> | undefined;
            if (telemetry && typeof telemetry.deviceId === 'string') {
              meta.deviceId = telemetry.deviceId;
              meta.lastTelemetry = telemetry;
              broadcastToAdmins({
                type: 'device_telemetry',
                telemetry,
              });
            }
            break;
          }
          case 'device_preview': {
            const deviceId = typeof msg.deviceId === 'string' ? msg.deviceId : meta.deviceId;
            const imageDataUrl = typeof msg.imageDataUrl === 'string' ? msg.imageDataUrl : '';
            if (deviceId && imageDataUrl) {
              meta.lastPreview = { imageDataUrl, updatedAt: Date.now() };
              broadcastToAdmins({
                type: 'device_preview',
                deviceId,
                imageDataUrl,
                updatedAt: meta.lastPreview.updatedAt,
              });
            }
            break;
          }
          case 'admin_command': {
            const targetDeviceId = typeof msg.targetDeviceId === 'string' ? msg.targetDeviceId : 'ALL';
            const serialized = JSON.stringify(msg);
            for (const [peerWs, peerMeta] of clients.entries()) {
              if (peerMeta.role !== 'player' || peerWs.readyState !== WebSocket.OPEN) continue;
              if (targetDeviceId === 'ALL' || peerMeta.deviceId === targetDeviceId) {
                peerWs.send(serialized);
              }
            }
            break;
          }
          case 'request_snapshot': {
            ws.send(JSON.stringify(buildSnapshot()));
            break;
          }
        }
      });

      ws.on('close', () => {
        const meta = clients.get(ws);
        clients.delete(ws);
        if (meta?.role === 'player' && meta.deviceId) {
          broadcastToAdmins({
            type: 'device_disconnected',
            deviceId: meta.deviceId,
          });
        } else if (meta?.role === 'admin') {
          notifyAdminPresence();
        }
      });
    });

    startCertHelperIfNeeded();
  };

  return attachRelay;
}

export function fleetRelayPlugin(options: FleetRelayPluginOptions = {}): Plugin {
  const attachRelay = createFleetRelay(options);
  return {
    name: 'space-matters-fleet-relay',
    configureServer(server) {
      if (server.httpServer) {
        attachRelay(server.httpServer);
      }
    },
    configurePreviewServer(server) {
      if (server.httpServer) {
        attachRelay(server.httpServer);
      }
    },
  };
}
