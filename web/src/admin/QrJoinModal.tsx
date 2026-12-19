import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, X } from 'lucide-react';
import { isHostedLive } from '../services/backend/notebook';

interface QrJoinModalProps {
  onClose: () => void;
  backendOnline?: boolean;
}

export const QrJoinModal: React.FC<QrJoinModalProps> = ({ onClose, backendOnline = false }) => {
  const defaultOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  const [baseUrl, setBaseUrl] = useState(defaultOrigin);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [useLiveBackend, setUseLiveBackend] = useState(() => {
    if (typeof window === 'undefined') return backendOnline || isHostedLive;
    const q = new URLSearchParams(window.location.search);
    return isHostedLive || backendOnline || q.get('backend') === 'live';
  });

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const query = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  if (useLiveBackend) {
    if (isHostedLive) {
      query.delete('backend');
      query.delete('ai');
    } else {
      query.set('backend', 'live');
      query.set('ai', '1');
    }
  } else if (isHostedLive) {
    query.set('backend', 'local');
    query.delete('ai');
  } else {
    query.delete('backend');
    query.delete('ai');
  }
  const qs = query.toString();
  const mode = qs ? '?' + qs : '';
  const vrUrl = `${cleanBase}/vr${mode}`;
  const desktopUrl = `${cleanBase}/${mode}`;

  const copyLink = (key: string, url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="swiss-panel w-full max-w-2xl p-5">
        <div className="flex items-center justify-between border-b-2 border-ink pb-3">
          <div>
            <div className="font-mono text-[11px] font-bold text-ink/70">
              MULTI-DEVICE ONBOARDING · ZERO INSTALL
            </div>
            <h2 className="text-xl font-bold tracking-tight">Scan to Join Space Matters</h2>
          </div>
          <button onClick={onClose} className="swiss-btn bg-white p-1.5" aria-label="Close QR modal">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Editable Base URL + Backend Mode Toggle */}
        <div className="mt-3 space-y-2">
          <div>
            <label className="mb-1 block font-mono text-[10px] font-bold text-ink/70">
              PUBLIC HTTPS / LAN ORIGIN (PASTE CLOUDFLARED OR LAN URL FOR SMARTPHONE VR)
            </label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full border border-ink bg-white px-3 py-1.5 font-mono text-xs"
              placeholder="https://xxxx.trycloudflare.com"
            />
          </div>
          <div className="flex items-center justify-between border border-ink/30 bg-concrete/50 px-3 py-1.5 text-xs">
            <span className="font-mono text-[10px] font-bold text-ink/80">
              JOIN ENGINE MODE {backendOnline ? '(FASTAPI ONLINE)' : '(FASTAPI OFFLINE)'}
            </span>
            <div className="flex border border-ink font-mono text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setUseLiveBackend(true)}
                className={`px-2 py-0.5 ${useLiveBackend ? 'bg-emerald-300 text-ink' : 'bg-white'}`}
              >
                FastAPI Live (?backend=live)
              </button>
              <button
                type="button"
                onClick={() => setUseLiveBackend(false)}
                className={`border-l border-ink px-2 py-0.5 ${!useLiveBackend ? 'bg-signal text-ink' : 'bg-white'}`}
              >
                Local Engine
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Phone VR Card */}
          <div className="flex flex-col items-center border-2 border-ink bg-signal/25 p-4 text-center">
            <div className="mb-2 border border-ink bg-signal px-2.5 py-0.5 font-mono text-xs font-bold">
              PHONE VR & TOUCH (/vr)
            </div>
            <div className="border-2 border-ink bg-white p-3">
              <QRCodeSVG value={vrUrl} size={168} level="M" />
            </div>
            <div className="mt-2 break-all font-mono text-[10px] text-ink/80">{vrUrl}</div>
            <button
              onClick={() => copyLink('vr', vrUrl)}
              className="swiss-btn mt-2 flex items-center gap-1.5 bg-white px-3 py-1 text-xs font-bold"
            >
              {copiedKey === 'vr' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'vr' ? 'Copied' : 'Copy /vr Link'}
            </button>
          </div>

          {/* Desktop / Tablet 3D Game Card */}
          <div className="flex flex-col items-center border-2 border-ink bg-white p-4 text-center">
            <div className="mb-2 border border-ink bg-slatefloor px-2.5 py-0.5 font-mono text-xs font-bold text-signal">
              DESKTOP / TABLET 3D (/)
            </div>
            <div className="border-2 border-ink bg-white p-3">
              <QRCodeSVG value={desktopUrl} size={168} level="M" />
            </div>
            <div className="mt-2 break-all font-mono text-[10px] text-ink/80">{desktopUrl}</div>
            <button
              onClick={() => copyLink('desk', desktopUrl)}
              className="swiss-btn mt-2 flex items-center gap-1.5 bg-white px-3 py-1 text-xs font-bold"
            >
              {copiedKey === 'desk' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'desk' ? 'Copied' : 'Copy / Link'}
            </button>
          </div>
        </div>

        <p className="mt-3 font-mono text-[11px] text-ink/70">
          Every phone or browser tab that opens these links auto-registers in the Backdoor Operator
          Dashboard via <code>/ws/relay</code> (or <code>BroadcastChannel</code> locally). For
          iPhone/Android gyroscope over local Wi-Fi, run <code>npm run setup:https</code> once and
          open <code>http://&lt;your-LAN-IP&gt;:5174</code> on your phone to install the local HTTPS
          cert.
        </p>
      </div>
    </div>
  );
};
