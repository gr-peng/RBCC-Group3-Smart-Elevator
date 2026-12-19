import { linkPath, parseInput, roomPattern, type LinkInput, type Role } from './linkProtocol';

export type LinkStatus = 'connecting' | 'waiting' | 'linked' | 'offline' | 'busy';
export function newRoom() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function phoneRoom() {
  const id = new URLSearchParams(location.hash.slice(1)).get('pad');
  return id && roomPattern.test(id) ? id : '';
}

export function connectController(role: Role, room: string,
    status: (s: LinkStatus, hosts?: string[]) => void, input?: (i: LinkInput) => void) {
  let ws: WebSocket | undefined;
  let closed = false;
  let linked = false;
  let retry: number | undefined;

  function connect() {
    const url = new URL(linkPath, location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    ws = socket;
    socket.onopen = () => socket.send(JSON.stringify({ role, room }));
    socket.onmessage = (event) => {
      if (closed) return;
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (typeof msg?.linked === 'boolean') {
        linked = msg.linked;
        status(linked ? 'linked' : 'waiting', msg.hosts);
      } else if (linked) {
        const signal = parseInput(msg);
        if (signal) input?.(signal);
      }
    };
    socket.onclose = (event) => {
      if (closed) return;
      linked = false;
      const busy = event.code === 4009;
      status(busy ? 'busy' : 'offline');
      if (!busy) retry = window.setTimeout(connect, 1600);
    };
  }
  connect();
  return {
    send(event: LinkInput) {
      if (linked && ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 4096)
        ws.send(JSON.stringify(event));
    },
    close() {
      closed = true;
      window.clearTimeout(retry);
      ws?.close();
    },
  };
}
