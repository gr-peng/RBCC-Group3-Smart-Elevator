import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { connectController, phoneRoom, type LinkStatus } from './controllerLink';
import type { LinkInput } from './linkProtocol';
import type { Command, Motion } from './shinecon';

export function useLaptopInput(
  atMenu: boolean, manual: boolean, move: MutableRefObject<Motion>,
  command: (cmd?: Command) => void, enable: (active: boolean) => void,
) {
  const [room, setRoom] = useState(phoneRoom);
  const [status, setStatus] = useState<LinkStatus>('connecting');
  const handle = useRef<(input: LinkInput) => void>(() => {});
  const start = useRef<(() => void) | null>(null);
  const timeout = useRef<number>();
  useEffect(() => {
    if (!room) return;
    const reset = () => {
      window.clearTimeout(timeout.current);
      move.current = { x: 0, y: 0 };
    };
    handle.current = (event) => {
      if (document.hidden) return;
      if (atMenu && event.action === 'next') {
        if (start.current) start.current();
        else enable(true);
      }
      if (!manual) return;
      if (event.action !== 'move') return command(event.action);
      move.current = { x: event.x, y: event.y };
      window.clearTimeout(timeout.current);
      // A closed lid or a lost Wi-Fi packet must never leave the player walking.
      timeout.current = window.setTimeout(reset, 250);
    };
    document.addEventListener('visibilitychange', reset);
    return () => {
      handle.current = () => {};
      document.removeEventListener('visibilitychange', reset);
      reset();
    };
  }, [room, atMenu, manual, move, command, enable]);

  useEffect(() => {
    if (!room) return;
    const session = connectController('phone', room, (state) => {
      setStatus(state);
      if (state !== 'linked') move.current = { x: 0, y: 0 };
    }, (input) => handle.current(input));
    return () => session.close();
  }, [room, move]);

  function disconnect() {
    history.replaceState(history.state, '', location.pathname + location.search);
    setRoom('');
    enable(false);
  }
  return room ? { status, disconnect, start } : null;
}
