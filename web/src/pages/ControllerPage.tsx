import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Gamepad2, MousePointer2 } from 'lucide-react';
import { ShineconSetup } from '../ui/ShineconSetup';
import { connectController, newRoom, type LinkStatus } from '../vr/controllerLink';
import { commands, listenRemote, readBindings, type Motion } from '../vr/shinecon';

export const ControllerPage: React.FC = () => {
  const [room] = useState(newRoom);
  const [status, setStatus] = useState<LinkStatus>('connecting');
  const [hosts, setHosts] = useState<string[]>([]);
  const [host, setHost] = useState(location.hostname);
  const [entry,setEntry] = useState('');
  const [secureEntry,setSecureEntry] = useState('');
  const [useSecure,setUseSecure] = useState(false);
  useEffect(() => {
    if (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost') return;
    fetch('/connect-info').then(r=>r.json()).then(config=>{
      if (config.preview) setEntry(config.preview);
      if (config.secure) setSecureEntry(config.secure);
    }).catch(()=>{});
  },[]);
  const [bindings, setBindings] = useState(readBindings);
  const [enabled, setEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState(false);
  const [last, setLast] = useState('Waiting for trigger');
  const link = useRef<ReturnType<typeof connectController>>();
  const surface = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const url = new URL((useSecure && secureEntry) || entry || '/vr', location.origin);
  if (entry) url.searchParams.set('pad',room);
  else {
    url.hostname = host;
    url.hash = 'pad=' + room;
  }

  useEffect(() => {
    const session = connectController('laptop', room, (s, addresses) => {
      setStatus(s);
      if (addresses?.length) {
        setHosts(addresses);
        setHost((old) => addresses.includes(old) ? old : addresses[0]);
      }
    });
    link.current = session;
    return () => session.close();
  }, [room]);

  useEffect(() => {
    if (!enabled) return;
    // Mouse mode on the SC-B03 is relative motion. Pointer lock prevents hitting
    // a screen edge. Stop immediately on unlock, focus loss or a quiet stick.
    let pointerTimer: number | undefined;
    let lastSent = -Infinity;
    let moving = false;
    const stopMoving = () => {
      window.clearTimeout(pointerTimer);
      pointerTimer = undefined;
      if (marker.current) marker.current.style.transform = '';
      if (moving) link.current?.send({ action: 'move', x: 0, y: 0 });
      moving = false;
    };
    const sendMotion = ({ x, y }: Motion) => {
      const now = performance.now();
      if (Math.hypot(x, y) < 0.05) {
        if (moving) stopMoving();
      } else if (!moving || now - lastSent >= 40) {
        moving = true;
        lastSent = now;
        if (marker.current) marker.current.style.transform = `translate(${x * 19}px,${-y * 19}px)`;
        link.current?.send({ action: 'move', x, y });
      }
    };
    const lockChange = () => {
      setLocked(document.pointerLockElement === surface.current);
      stopMoving();
    };
    const failed = () => setError(true);
    const mouse = (e: MouseEvent) => {
      if (document.hidden || document.pointerLockElement !== surface.current) return;
      const len = Math.hypot(e.movementX, e.movementY);
      if (len < 1) return;
      // Send the first impulse immediately, even if the next animation frame is late.
      sendMotion({ x: e.movementX / len, y: -e.movementY / len });
      window.clearTimeout(pointerTimer);
      pointerTimer = window.setTimeout(stopMoving, 130);
    };
    document.addEventListener('mousemove', mouse);
    document.addEventListener('pointerlockchange', lockChange);
    document.addEventListener('pointerlockerror', failed);
    window.addEventListener('blur', stopMoving);
    const stop = listenRemote(bindings, false, (_, cmd) => {
      if (cmd === 'next' || cmd === 'guide' || cmd === 'center') {
        link.current?.send({ action: cmd });
        setLast(commands[cmd]);
      }
    }, (stick) => {
      if (pointerTimer === undefined) sendMotion(stick);
    });
    return () => {
      stopMoving();
      stop();
      document.removeEventListener('mousemove', mouse);
      document.removeEventListener('pointerlockchange', lockChange);
      document.removeEventListener('pointerlockerror', failed);
      window.removeEventListener('blur', stopMoving);
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, [enabled, bindings]);

  return (
    <main className="h-full overflow-y-auto bg-concrete p-5 text-ink">
      <div className="mx-auto max-w-3xl py-6">
        <div className="flex items-center justify-between border-b border-ink pb-3 font-mono text-xs font-bold">
          <span className="flex items-center gap-2"><Gamepad2 size={18} /> SPACE MATTERS · SC-B03</span>
          <span className={`border border-ink px-2 py-1 uppercase ${status === 'linked' ? 'bg-signal' : 'bg-white'}`}>
            {status === 'linked' ? 'Phone linked' : status === 'waiting' ? 'Waiting for phone' : status}
          </span>
        </div>
        <h1 className="mb-5 mt-4 text-3xl font-bold tracking-tight">Laptop controller</h1>
        <div className="grid gap-5 sm:grid-cols-[17rem_1fr]">
          <section className="sm-surface bg-white p-4 text-sm">
            <h2 className="font-bold">01 · Scan with your phone</h2>
            <QRCodeSVG value={url.href} size={204} marginSize={4} className="mx-auto my-2" />
            {!entry && hosts.length > 1 && <select aria-label="Laptop network address" className="mb-2 w-full border border-ink p-1 font-mono"
              value={host} onChange={(e) => setHost(e.target.value)}>
              {hosts.map((h) => <option key={h}>{h}</option>)}
            </select>}
            {secureEntry && <label className="mb-3 flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={useSecure} onChange={e=>setUseSecure(e.target.checked)} />
              I trust this certificate. Use HTTPS for head tracking.
            </label>}
            <p className="mb-2 break-all font-mono text-xs">{url.origin}</p>
            <p>Use the same Wi-Fi. Scan the QR to pair one phone. Keep this tab in front.</p>
            {url.protocol === 'http:' && <p className="mt-3 bg-signal/60 p-2 text-xs">HTTP preview · Use trusted HTTPS for phone head tracking.</p>}
          </section>
          <section className="text-sm">
            <h2 className="font-bold">02 · Keyboard or laptop controller</h2>
            {entry && <p className="mt-2 leading-relaxed">Scan the code with your phone. Test Enter, enable laptop controls and press Enter again. Keep this tab in front.</p>}
            {!enabled ? <ShineconSetup laptop enabled={false} bindings={bindings}
              onChange={(use, updated) => { setBindings(updated); setEnabled(use); }} /> : (
              <>
                <div ref={surface} data-remote-scene="" className="mt-3 flex min-h-[215px] select-none flex-col items-center justify-center border border-ink bg-slatefloor p-5 text-center text-concrete">
                  <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-full border border-white/40">
                    <span ref={marker} className="h-3 w-3 rounded-full bg-signal" />
                  </span>
                  <strong className="text-xl text-signal">{last}</strong>
                  <p className="mt-2">{locked ? 'Stick to walk · Esc to unlock' : 'Point here and squeeze the trigger'}</p>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs font-bold">
                  <button type="button" className="sm-btn flex items-center gap-1 border border-ink bg-signal px-3 py-2"
                    onClick={async () => {
                      setError(false);
                      try { await surface.current!.requestPointerLock(); } catch { setError(true); }
                    }}><MousePointer2 size={14} /> Lock mouse stick</button>
                  <button type="button" className="sm-btn border border-ink bg-white px-3 py-2" onClick={() => setEnabled(false)}>Reconfigure</button>
                </div>
                {error && <p className="mt-2">Mouse lock unavailable. Keep the pointer in the dark box or use direction keys.</p>}
              </>
            )}
            <h2 className="mb-2 mt-5 font-bold">03 · Verify, then put on the headset</h2>
            <p>After linking, press Confirm here once more. Check the phone for “Confirm received”, then tap Enter Phone VR. Follow the prompts in both eyes.</p>
          </section>
        </div>
      </div>
    </main>
  );
};
