import type { IncomingMessage } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import { linkPath, parseInput, roomPattern, type Role } from './src/vr/linkProtocol';

export function lanAddresses() {
  let all;
  try { all = networkInterfaces(); } catch { return []; }
  return Object.values(all).flatMap((list) => list ?? [])
    .filter((n) => n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'))
    .map((n) => n.address);
}

// Separate from the fleet relay: a single laptop drives exactly one paired phone.
export function attachControllerRelay(server: {
  on: (event: 'upgrade', cb: (req: IncomingMessage, socket: Duplex, head: Buffer) => void) => void;
}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false });
  type Pair = Partial<Record<Role, WebSocket>>;
  const rooms = new Map<string, Pair>();
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== linkPath) return;
    const origin = req.headers.origin;
    if (!origin || !['https://', 'http://'].some((scheme) => origin === scheme + req.headers.host)) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      let role: Role | undefined;
      let room = '';
      const timer = setTimeout(() => ws.terminate(), 5000);
      // Release a room even if one device sleeps without a clean WebSocket close.
      let responded = true;
      ws.on('pong', () => { responded = true; });
      const heartbeat = setInterval(() => {
        if (!responded) return ws.terminate();
        responded = false;
        if (ws.readyState === WebSocket.OPEN) ws.ping();
      }, 10000);
      ws.on('error', () => ws.terminate());
      ws.on('message', (data, binary) => {
        if (binary) return ws.close(1003);
        let msg;
        try { msg = JSON.parse(data.toString()); } catch { return ws.close(1007); }
        if (!role) {
          if (typeof msg?.room !== 'string' || !roomPattern.test(msg.room) ||
              (msg.role !== 'laptop' && msg.role !== 'phone')) return ws.close(1008);
          const side: Role = msg.role;
          const pair: Pair = rooms.get(msg.room) ?? {};
          if (pair[side]) return ws.close(4009, 'Already paired');
          clearTimeout(timer);
          room = msg.room;
          role = side;
          pair[side] = ws;
          rooms.set(room, pair);
          const linked = !!(pair.phone && pair.laptop);
          pair.phone?.send(JSON.stringify({ linked }));
          const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(req.headers.host ?? '');
          pair.laptop?.send(JSON.stringify({ linked, hosts: side === 'laptop' && local ? lanAddresses() : undefined }));
          return;
        }
        const peer = rooms.get(room)?.phone;
        if (role !== 'laptop' || peer?.readyState !== WebSocket.OPEN) return;
        const input = parseInput(msg);
        if (input && peer.bufferedAmount < 4096) peer.send(JSON.stringify(input));
      });
      ws.on('close', () => {
        clearTimeout(timer);
        clearInterval(heartbeat);
        const pair = rooms.get(room);
        if (!pair || !role || pair[role] !== ws) return;
        delete pair[role];
        const other = pair.phone ?? pair.laptop;
        if (!other) rooms.delete(room);
        else if (other.readyState === WebSocket.OPEN) other.send(JSON.stringify({ linked: false }));
      });
    });
  });
}
