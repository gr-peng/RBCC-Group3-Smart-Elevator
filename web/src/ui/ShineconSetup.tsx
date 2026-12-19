import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Gamepad2 } from 'lucide-react';
import { commands, listenRemote, PhoneInput, resolveCommand, saveBindings, type Bindings, type Command } from '../vr/shinecon';

export interface RemoteSetupProps {
  laptop?: boolean;
  enabled: boolean;
  bindings: Bindings;
  onChange: (enabled: boolean, bindings: Bindings) => void;
}

export const ShineconSetup: React.FC<RemoteSetupProps> = ({ enabled, bindings, onChange, laptop }) => {
  const iphone = !laptop && new URLSearchParams(location.search).get('iphone') === '1';
  const [open, setOpen] = useState(Boolean(laptop || iphone));
  const [last, setLast] = useState('');
  const [count, setCount] = useState(0);
  const [tested, setTested] = useState('');
  const [device, setDevice] = useState('');
  const [walking, setWalking] = useState(false);
  const dot = useRef<HTMLSpanElement>(null);
  const command = resolveCommand(last, bindings);
  const reserved = iphone && /^(key:Key[SAWDC]|key:Arrow\w+|pad:1[2-5])$/.test(last);

  useEffect(() => {
    if (!open) return;
    let name = '';
    let moving = false;
    setDevice('');
    setWalking(false);
    return listenRemote(bindings, true, (token, action) => {
      setLast(token);
      setCount((n) => n + 1);
      if (action === 'next') setTested(token);
    }, ({ x, y }, pad) => {
      if (name !== (pad?.id ?? '')) {
        name = pad?.id ?? '';
        setDevice(name);
      }
      const active = Math.hypot(x, y) > 0.05;
      if (moving !== active) {
        moving = active;
        setWalking(active);
      }
      if (dot.current) dot.current.style.transform = `translate(${x * 16}px,${-y * 16}px)`;
    }, iphone ? new PhoneInput() : undefined);
  }, [open, bindings, iphone]);

  function remap(action: Command) {
    const next = { ...bindings, [last]: action };
    saveBindings(next);
    setTested('');
    onChange(false, next);
  }

  return (
    <div className="mt-3 border border-ink bg-white text-ink">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-3 text-left text-xs font-bold">
        <Gamepad2 size={17} /> SC-B03 · {iphone ? 'Stick test' : laptop ? 'Laptop controller' : 'Phone controller'}
        <span className={`ml-auto px-1.5 py-0.5 font-mono text-[10px] ${enabled ? 'bg-signal' : 'bg-concrete'}`}>
          {iphone ? enabled ? 'ON' : tested ? 'OK' : 'TEST' : enabled ? 'ON' : 'TEST'}
        </span>
        <ChevronDown size={15} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div className="space-y-2.5 border-t border-ink/20 p-3 text-[12px] leading-snug">
          {iphone ? <p className="text-sm leading-relaxed">Forward (S) and back (W) move. Left (D) or right (A) confirms. Center (C) stops. Return to start to play.</p> : laptop ? (
            <p>Pair <b>SC-B03-XXXX</b> with this computer and try <b>@ + A</b> for mouse mode.
              You can also test with Enter or a gamepad.</p>
          ) : <p>Pair <b>SC-B03-XXXX</b> in phone Bluetooth settings. Try <b>@ + A</b> for a pointer
            (iPhone · enable AssistiveTouch) or <b>@ + X</b> for Android game mode.</p>}
          {!iphone && <p>Move the pointer into the dark box, then squeeze the rear trigger.
            For a gamepad, press a button and move the stick.</p>}
          <button type="button" data-remote-test="" aria-label="Test controller click"
            className="flex min-h-[86px] w-full touch-manipulation items-center gap-3 border border-ink bg-slatefloor px-3 py-2 text-left text-concrete">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/50">
              <span ref={dot} className="h-2.5 w-2.5 rounded-full bg-signal" />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-mono text-[10px] uppercase">
                {iphone ? device || (typeof navigator.getGamepads === 'function' ? 'Waiting for controller' : 'Use HTTPS to test a gamepad') :
                  walking ? 'Stick / direction active' : device || 'Pointer or key test'}
              </span>
              <span aria-live="polite" className="block break-words font-bold text-signal">
                {last ? `#${count} · ${last} → ${reserved ? 'Stick' : iphone && command==='next' ? 'Confirm' : command ? commands[command] : 'Unassigned'}` : iphone?'Move the stick':'Test trigger here'}
              </span>
              <span className="block text-[11px]">{iphone?'Hold briefly, then release.':'Finger taps also count as clicks.'}</span>
            </span>
          </button>
          {iphone && last && !reserved && last !== 'click' && (
            <button type="button" className="sm-btn w-full border border-ink bg-signal p-2 font-bold"
              onClick={() => remap('next')}>{command === 'next' ? 'Confirm assigned' : 'Set as confirm'}</button>
          )}
          {!iphone && last && last !== 'click' && (
            <div>
              <p className="mb-1.5">Assign <b>{last}</b>, then test Confirm again.</p>
              <div className="flex flex-wrap gap-1">
                {(Object.keys(commands) as Command[]).map((action) => (
                  <button type="button" key={action} aria-pressed={command === action} onClick={() => remap(action)}
                    className={`border border-ink px-2 py-2 text-[11px] font-bold ${command === action ? 'bg-signal' : ''}`}>
                    {commands[action]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {Object.keys(bindings).length > 0 && (
            <button type="button" className="underline" onClick={() => {
              saveBindings({});
              setTested('');
              setLast('');
              onChange(false, {});
            }}>Reset saved bindings</button>
          )}
          <p>{iphone ? tested ? 'Input received. Go back to start to play.' : 'No input? Enable keyboard controls on the pairing page and scan again.' : tested
            ? 'Confirm advances one prompt at a time. Look around with your head. Only direction signals move the player.'
            : laptop ? 'Test the rear button before forwarding. Only game commands are sent.' : 'No Confirm signal? Switch modes or leave the controller off to play by gaze. Volume and Home may stay on the phone.'}</p>
          {!iphone && <button type="button" disabled={!tested && !enabled}
            onClick={() => { onChange(!enabled, bindings); setOpen(false); }}
            className="sm-btn w-full border border-ink bg-signal px-2 py-3 font-bold disabled:bg-concrete disabled:text-ink/60">
            {enabled ? 'Switch back to gaze' : !tested ? 'Test Confirm to enable' : laptop ? 'Enable laptop controls' : 'Use controller in Phone VR'}
          </button>}
        </div>
      )}
    </div>
  );
};
