// Pictures of ports. The shapes come from
// docs/superpowers/specs/2026-12-22-port-artwork.svg. A symbol's body takes
// the fill of its <use>; the plug takes its text colour.
import { memo } from 'react';
import type { ListedPort } from '../../../types.ts';
import { untagged, vlanColour, type PortUse } from './cables.ts';

const JACK = 'M3 3.2H21V14H17V16.4H14.8V18.6H9.2V16.4H7V14H3Z';
const PINS = [5.1, 7.07, 9.04, 11.01, 12.98, 14.95, 16.92, 18.89].map((x) => `M${x} 3.4V7.6`).join('');
const DARK = '#0b0e13';
const HOLE = '#07090c';

function Jack({ edge, blank }: { edge: string; blank?: boolean }) {
  return (
    <>
      <rect x=".5" y=".5" width="23" height="20" rx="1.4" stroke={edge} />
      {!blank && (
        <>
          <path d="M1.5 1.4H22.5" stroke="#fff" strokeOpacity=".45" strokeWidth=".8" />
          <path d={JACK} fill={HOLE} stroke="#000" strokeWidth=".5" />
          <path d={PINS} stroke="#e0b04a" strokeWidth=".95" />
        </>
      )}
    </>
  );
}

const Lights = ({ a, b }: { a: string; b: string }) => (
  <>
    <rect x="1.8" y="15.8" width="4" height="3" rx=".5" fill={a} stroke="#1b2028" strokeWidth=".4" />
    <rect x="18.2" y="15.8" width="4" height="3" rx=".5" fill={b} stroke="#1b2028" strokeWidth=".4" />
  </>
);

const Plug = () => (
  <>
    <path d="M4 5.2H20V13.4H14.6V17.6H9.4V13.4H4Z" fill="#dfe8ee" fillOpacity=".55" stroke="#f4f8fa" strokeWidth=".5" />
    <path d="M10.3 13V17H13.7V13" fill="#fff" fillOpacity=".7" />
    <rect x="6" y="5.8" width="12" height="7" rx="2" fill="currentColor" stroke={DARK} strokeWidth=".6" />
    <circle cx="12" cy="9.3" r="2.5" fill="currentColor" stroke={DARK} strokeWidth=".7" />
    <path d="M7.4 7H16.6" stroke="#fff" strokeOpacity=".55" strokeWidth=".8" />
  </>
);

const Cage = () => (
  <>
    <rect x=".5" y="3" width="25" height="15" rx="1" stroke="#5d6874" />
    <path d="M1.5 4H24.5" stroke="#fff" strokeOpacity=".45" strokeWidth=".8" />
    <rect x="3" y="5.6" width="20" height="10" fill={HOLE} />
  </>
);

/** Any other connector, such as one that stacks switches. */
const Slot = () => (
  <>
    <rect x=".5" y="3" width="23" height="15" rx="1" stroke="#5d6874" />
    <path d="M1.5 4H22.5" stroke="#fff" strokeOpacity=".45" strokeWidth=".8" />
    <rect x="3" y="7.5" width="18" height="6" rx="1" fill={HOLE} />
  </>
);

const Inlet = () => (
  <>
    <rect x=".5" y=".5" width="29" height="23" rx="2" stroke="#10141a" />
    <path d="M7 3H23L27 7.5V21H3V7.5Z" fill={HOLE} stroke="#59636f" strokeWidth=".8" />
  </>
);

/** The symbols, once per page. */
export const PortSymbols = memo(function PortSymbols() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <symbol id="port-rj0" viewBox="0 0 24 21"><Jack edge="#5d6874" /><Lights a="#46505d" b="#46505d" /></symbol>
      <symbol id="port-rj1" viewBox="0 0 24 21"><Jack edge="#5d6874" /><Lights a="#3ddc84" b="#f5b83d" /><Plug /></symbol>
      <symbol id="port-pj0" viewBox="0 0 24 21"><Jack edge="#10141a" /></symbol>
      <symbol id="port-pj1" viewBox="0 0 24 21"><Jack edge="#10141a" /><Plug /></symbol>
      <symbol id="port-pjx" viewBox="0 0 24 21">
        <Jack edge="#10141a" blank />
        <rect x="3" y="3" width="18" height="15" rx="1" fill="#3f4956" stroke="#10141a" strokeWidth=".6" />
        <path d="M3.6 3.8H20.4" stroke="#fff" strokeOpacity=".3" strokeWidth=".8" />
        <path d="M9.5 16H14.5" stroke="#10141a" strokeWidth="1.2" />
      </symbol>
      <symbol id="port-sf0" viewBox="0 0 26 21"><Cage /><path d="M5 14H21M7 8H19" stroke="#39434f" strokeWidth="1" /></symbol>
      <symbol id="port-sf1" viewBox="0 0 26 21">
        <Cage />
        <rect x="4" y="6.2" width="18" height="8.8" fill="#8d99a6" />
        <rect x="5.4" y="7" width="6.8" height="7.2" rx=".8" fill="currentColor" stroke={DARK} strokeWidth=".6" />
        <rect x="13.8" y="7" width="6.8" height="7.2" rx=".8" fill="currentColor" stroke={DARK} strokeWidth=".6" />
        <circle cx="8.8" cy="10.6" r="1.4" fill="#fff" />
        <circle cx="17.2" cy="10.6" r="1.4" fill="#fff" />
      </symbol>
      <symbol id="port-ot0" viewBox="0 0 24 21"><Slot /><path d="M5 10.5H19" stroke="#59636f" strokeWidth="1.2" /></symbol>
      <symbol id="port-ot1" viewBox="0 0 24 21">
        <Slot />
        <rect x="4" y="6" width="16" height="9" rx="1.5" fill="currentColor" stroke={DARK} strokeWidth=".6" />
        <path d="M6 7.3H18" stroke="#fff" strokeOpacity=".55" strokeWidth=".8" />
      </symbol>
      <symbol id="port-po0" viewBox="0 0 30 24"><Inlet /><path d="M15 6V10.5M9 12.5V17M21 12.5V17" stroke="#8b97a7" strokeWidth="2.2" /></symbol>
      <symbol id="port-po1" viewBox="0 0 30 24">
        <Inlet />
        <path d="M8 5H22L25 8.5V19.5H5V8.5Z" fill="#39434f" stroke={DARK} strokeWidth=".6" />
        <circle cx="15" cy="12.4" r="4.4" fill="currentColor" stroke={DARK} />
      </symbol>
    </svg>
  );
});

export const PLUG = '#37b6d3';
const METAL = '#a9b4c0';
const PANEL = '#56616f';

export type PortColour = 'use' | 'vlan';
type Look = Pick<ListedPort, 'medium' | 'connector' | 'transceiver' | 'role'>;

function symbol(p: Look, use: PortUse): string {
  const n = use === 'used' ? 1 : 0;
  if (p.medium === 'power') return `po${n}`;
  if (use === 'nowire') return 'pjx';
  if (p.medium === 'fiber' || /sfp|xfp|gbic/i.test(`${p.connector ?? ''} ${p.transceiver ?? ''}`)) return `sf${n}`;
  if (p.connector === 'Other') return `ot${n}`;
  return `${p.role === 'passive' ? 'pj' : 'rj'}${n}`;
}

export function PortArt({ port, use, colour, x = 0, y = 0, w, h, flip }: { port: ListedPort | Look; use: PortUse; colour: string | null; x?: number; y?: number; w: number; h: number; flip?: boolean }) {
  const power = port.medium === 'power';
  const body = colour && !power ? colour : power ? '#2b333e' : port.role === 'passive' ? PANEL : METAL;
  return (
    <use
      href={`#port-${symbol(port, use)}`}
      x={x}
      y={y}
      width={w}
      height={h}
      fill={body}
      color={colour ?? PLUG}
      transform={flip ? `translate(0 ${2 * y + h}) scale(1 -1)` : undefined}
    />
  );
}

/** What the drawing's ports mean. */
export function PortKey({ colour, ports }: { colour: PortColour; ports: ListedPort[] }) {
  const sample = (text: string, look: Look, use: PortUse, c: string | null = null) => (
    <span key={text}>
      <svg width="24" height="21" aria-hidden="true"><PortArt port={look} use={use} colour={c} w={24} h={21} /></svg> {text}
    </span>
  );
  const jack: Look = { medium: 'copper', connector: 'RJ45', transceiver: null, role: 'active' };
  if (colour === 'vlan') {
    const vlans = new Map<number, string>();
    for (const p of ports) {
      const v = untagged(p);
      if (v) vlans.set(v.vid, v.name);
    }
    if (vlans.size === 0) return <p className="small muted">No ports have a VLAN yet.</p>;
    return (
      <div className="port-key">
        {[...vlans].sort((a, b) => a[0] - b[0]).map(([vid, name]) => sample(`VLAN ${vid}${name ? ` ${name}` : ''}`, jack, 'free', vlanColour(vid)))}
      </div>
    );
  }
  return (
    <div className="port-key">
      {sample('In use', jack, 'used')}
      {sample('Free', jack, 'free')}
      {ports.some((p) => p.role === 'passive' && p.requires_permanent && !p.rear) && sample('No wire behind it', { ...jack, role: 'passive' }, 'nowire')}
    </div>
  );
}
