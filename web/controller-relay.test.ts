// @vitest-environment node
import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { expect, it } from 'vitest';
import { attachControllerRelay } from './controller-relay';
import { linkPath } from './src/vr/linkProtocol';

it('pairs one laptop per phone and drops invalid or cross-room messages', async () => {
  const server = createServer();
  attachControllerRelay(server);
  const clients: WebSocket[] = [];
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw Error('Expected TCP');
    const origin = 'http://127.0.0.1:' + addr.port;
    const join = async (role: string, room = '1'.repeat(32)) => {
      const socket = new WebSocket(origin.replace('http:', 'ws:') + linkPath, { origin });
      clients.push(socket);
      await once(socket, 'open');
      socket.send(JSON.stringify({ role, room }));
      return socket;
    };
    const receive = async (ws: WebSocket) => JSON.parse((await once(ws, 'message'))[0].toString());
    const pc = await join('laptop');
    expect(await receive(pc)).toMatchObject({ linked: false });
    const other = await join('phone', '2'.repeat(32));
    expect(await receive(other)).toEqual({ linked: false });
    const cross: unknown[] = [];
    other.on('message', (msg) => cross.push(msg));
    const paired = receive(pc);
    const phone = await join('phone');
    expect(await receive(phone)).toEqual({ linked: true });
    expect(await paired).toMatchObject({ linked: true });
    const duplicate = await join('laptop');
    expect((await once(duplicate, 'close'))[0]).toBe(4009);
    pc.send(JSON.stringify({ action: 'move', x: 50, y: 0 }));
    pc.send(JSON.stringify({ action: 'next', key: 'KeyE' }));
    expect(await receive(phone)).toEqual({ action: 'next' });
    pc.send(JSON.stringify({ action: 'move', x: 0, y: 0.5 }));
    expect(await receive(phone)).toEqual({ action: 'move', x: 0, y: 0.5 });
    pc.close();
    expect(await receive(phone)).toEqual({ linked: false });
    expect(cross).toHaveLength(0);
  } finally {
    clients.forEach((ws) => ws.terminate());
    server.close();
  }
});
