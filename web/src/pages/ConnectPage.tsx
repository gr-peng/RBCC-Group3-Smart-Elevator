import React, {useState, useEffect} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {ArrowDown, ArrowUp, ArrowUpRight, CheckCircle2, Gamepad2, Headset, ScanLine, Smartphone} from 'lucide-react';
import {connectController, newRoom, type LinkStatus} from '../vr/controllerLink';
import {PhoneMirror, usePhoneMirror} from './PhoneMirror';

type Config = {ip:string; game:string; preview:string; secure:string; fingerprint:string; expires:string};

export function ConnectPage() {
  const [conf, setConf] = useState<Config>();
  const live = usePhoneMirror(!!conf);
  const [showQR, setShowQR] = useState(false);
  useEffect(() => { if (!live) setShowQR(false); }, [live]);
  const [step, setStep] = useState(() => new URLSearchParams(location.search).get('head') === '1' ? 1 : 0);
  const [sessions, setSessions] = useState(-1);
  const [room] = useState(newRoom);
  const [keyboard, setKeyboard] = useState(() => new URLSearchParams(location.search).get('keys') === '1');
  const [link, setLink] = useState<LinkStatus>('waiting');
  const [presses, setPresses] = useState(0);
  useEffect(() => {
    if (!keyboard) return;
    let linked = false;
    const session = connectController('laptop', room, status => { linked = status === 'linked'; setLink(status); });
    function confirm(e: KeyboardEvent) {
      if (document.hidden || e.metaKey || e.ctrlKey || e.altKey ||
          !['Enter','NumpadEnter','Space'].includes(e.code)) return;
      if (!linked) return;
      e.preventDefault();
      if (e.repeat) return;
      session.send({action:'next'});
      setPresses(n=>n+1);
    }
    window.addEventListener('keydown', confirm, true);
    return () => {
      window.removeEventListener('keydown', confirm, true);
      session.close();
    };
  },[keyboard, room]);
  useEffect(() => {
    fetch('/connect-info').then(r=>r.json()).then(setConf).catch(()=>{});
    const ping = () => fetch('/health').then(r=>r.json()).then(d=>setSessions(d.sessions)).catch(()=>setSessions(-1));
    ping();
    const timer = setInterval(ping,2500);
    return ()=>clearInterval(timer);
  },[]);
  if(!conf) return <div className="grid h-full place-items-center">Run Start-iPhone-VR.cmd on your computer to pair.</div>;
  if (live && !showQR) return <PhoneMirror live={live} onPair={() => setShowQR(true)} />;
  const full = step === 1;
  const code = new URL(full ? conf.secure : conf.preview);
  if (keyboard) code.searchParams.set('pad',room);
  return <main className="h-full overflow-y-auto bg-concrete text-ink">
    {live && <button onClick={() => setShowQR(false)} className="w-full bg-ink py-3 text-sm font-bold text-signal">
      Return to live view
    </button>}
    <div className="mx-auto max-w-[990px] px-6 pb-12 pt-7 md:pt-12">
      <header className="mb-10 flex items-center justify-between border-b-2 border-ink pb-4">
        <div className="flex items-center gap-3 font-mono text-sm font-black tracking-[.1em]">
          <span className="flex border-2 border-ink bg-signal p-1.5"><ArrowUp size={18} strokeWidth={3}/><ArrowDown size={18} strokeWidth={3}/></span>
          SPACE MATTERS
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold">
          <span className={'h-2.5 w-2.5 rounded-full '+(sessions>=0?'bg-emerald-600':'bg-orange-500')}/>
          {sessions>=0?'Server online · '+sessions+' active rides':'Connecting to server'}
        </div>
      </header>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
        <div><p className="mb-2 font-mono text-xs font-bold tracking-[.16em]">S1 &nbsp; / &nbsp; MAKE ROOM</p>
        <h1 className="text-3xl font-black tracking-tight md:text-[40px]">Play on iPhone</h1></div>
        <div className="flex border-2 border-ink bg-white p-1 text-sm font-bold">
          {['Controller test','Head tracking'].map((s,i)=><button key={s} onClick={()=>setStep(i)} aria-pressed={step===i}
            className={'px-4 py-2.5 '+(step===i?'bg-ink text-signal':'hover:bg-concrete')}>{s}</button>)}
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-[340px_1fr]">
        <section className="flex flex-col items-center border-2 border-ink bg-white p-5 shadow-[5px_5px_0_#161616]">
          <div className="flex items-center gap-2 text-sm font-bold"><ScanLine size={19} />Scan with your iPhone</div>
          <QRCodeSVG value={code.href} size={266} marginSize={4} className="my-2 h-auto w-full max-w-[266px]"/>
          <div className="font-mono text-xs tracking-wider">{full?'HTTPS':'HTTP'} &nbsp; / &nbsp; {conf.ip}:{full?'8443':'5173'}</div>
          <label className="mt-4 flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={keyboard} onChange={e=>{setKeyboard(e.target.checked);setLink('waiting');setPresses(0);}}/>
            Use Enter or Space on this PC
          </label>
          {keyboard && <div className="mt-2 bg-signal px-3 py-1 text-center text-sm font-bold" aria-live="polite">
            {link==='linked'?'Keyboard linked · '+presses+' sent':'Scan this code to link the keyboard'}
          </div>}
        </section>
        <section className="flex flex-col justify-center gap-5 py-1 md:pl-4">
          {(!full ? [
            [Smartphone,'Join the same Wi-Fi network','Open the link to test the controls and stereo view. Choose Head tracking for motion access.'],
            [Gamepad2,'Pair the controller and hold @ + Y','Connect SC-B03 to the iPhone. Push forward or back to walk. Release to stop. If the pointer moves, switch modes again.'],
            [Headset,'Tap to enter VR with sound','The first elevator opens automatically. Flick left or right to confirm. This screen will show the headset view.']
          ] as const : [
            [Smartphone,'Start with Controller test','Tap the phone with two fingers to download the temporary certificate. Use a trusted network and verify the SHA-256 fingerprint below before installing.'],
            [CheckCircle2,'Verify the certificate on iPhone','In Settings, open Profile Downloaded. In General › About › Certificate Trust Settings, trust only this Space Matters VR profile. Remove it after the demo in VPN & Device Management.'],
            [Headset,'Tap to enter VR with sound','Hold the phone sideways and allow motion. This page will show the live view automatically. Stop if you see a certificate warning.']
          ] as const).map(([Icon,title,desc],i)=><div key={i} className="flex gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center border border-ink bg-signal"><Icon size={22}/></div>
            <div><h2 className="mb-1.5 text-lg font-bold leading-snug">{title}</h2>
            <p className="text-sm leading-relaxed text-ink/75">{desc}</p></div></div>)}
          {full && <div className="break-all border-l-2 border-ink pl-3 font-mono text-xs">SHA-256 · expires {conf.expires}<br/>{conf.fingerprint.match(/../g)?.join(' ')}</div>}
        </section>
      </div>
      <footer className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-ink/40 pt-5 text-sm">
        <span>16 rides · 10s to the next ride · Hold left or right for 5s to choose</span>
        <nav className="flex flex-wrap gap-4 font-bold">{[[conf.game,'Play on PC'],['/admin','Monitor'],['/controller','Controller']].map(([href,title])=>
          <a key={title} href={href} target="_blank" rel="noreferrer" className="flex items-center gap-1 underline underline-offset-4">{title}<ArrowUpRight size={14}/></a>)}</nav>
      </footer>
    </div>
  </main>;
}
