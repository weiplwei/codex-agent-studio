import React from 'react';

const paths = {
  folder: 'M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v1M3 8h17a1 1 0 0 1 1 1l-2 10a2 2 0 0 1-2 1H5a2 2 0 0 1-2-2Z',
  arrow: 'm6 9 6 6 6-6',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  fit: 'M3 9V5a2 2 0 0 1 2-2h4M15 3h4a2 2 0 0 1 2 2v4M21 15v4a2 2 0 0 1-2 2h-4M9 21H5a2 2 0 0 1-2-2v-4M8 12h8m-4-4v8',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.6 1.6m12.8 12.8L20 20M4 20l1.6-1.6M18.4 5.6 20 4',
  moon: 'M20.7 14.3A9 9 0 0 1 9.7 3.2a9.1 9.1 0 1 0 11 11.1ZM17 2v6m-3-3h6',
  muted: 'M11 4 6 9H3v6h3l5 5ZM16 9l6 6m0-6-6 6',
  sound: 'M11 4 6 9H3v6h3l5 5ZM15 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12',
  gear: 'M4 7h16M4 17h16M10 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M19 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  office: 'M4 20V6l8-4 8 4v14M2 21h20M8 9h1m6 0h1M8 13h1m6 0h1M10 21v-4h4v4',
  team: 'M15 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1M12.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 4a4 4 0 0 1 0 7m1 3a5 5 0 0 1 5 5v1',
  live: 'M2 12h5l3-8 4 16 3-8h5',
  demo: 'M5 5a2 2 0 0 1 3-2l13 8a1 1 0 0 1 0 2L8 21a2 2 0 0 1-3-2Z',
};

export function Icon({ name, size = 19 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

export function Artwork({ name }: { name: 'brand' | 'boss' | 'monitor' | 'customize' | 'achievements' }) {
  const art = {
    brand: <>
      <g stroke="#674572" strokeWidth="1.7">
        <path fill="#ffe6ae" d="M6 16h28v17q0 3-3 3H9q-3 0-3-3Z" />
        <path fill="#a898f0" d="M4 16Q3 7 6 4q3 0 9 6l5-3 5 3q6-6 9-6 3 4 2 12l2 3q0 4-5 3L20 18 7 22q-5 1-5-3Z"/>
        <path fill="#fff2e5" d="m7 8 4 4-4 2Zm26 0-4 4 4 2Z" stroke="none"/>
        <path fill="#ffe18b" d="m20 4 4 9 8 4-8 4-4 9-4-9-8-4 8-4Z"/>
        <path fill="#cf96f7" d="m20 10 3 5 4 2-4 2-3 5-3-5-4-2 4-2Z" stroke="#fff" strokeWidth=".9"/>
        <path d="M10 28v3m20-3v3"/>
      </g>
    </>,
    boss: <>
      <rect x="7" y="7" width="26" height="30" rx="5" fill="#ffb566" /><rect x="10" y="10" width="20" height="24" rx="2" fill="#fff9e5" stroke="none"/>
      <rect x="14" y="3" width="12" height="8" rx="3" fill="#f47f64"/><path d="m14 18 1.5 2 3-4m3 2h5m-12.5 8 1.5 2 3-4m3 2h5"/>
    </>,
    monitor: <>
      <path fill="#c3e5e1" d="M16 29h8l1 5h4v2H11v-2h4Z" />
      <rect x="3" y="6" width="34" height="24" rx="5" fill="#79cbbf" /><rect x="7" y="10" width="26" height="16" rx="2" fill="#f7f8dc" stroke="none"/>
      <path stroke="#26766e" strokeWidth="2.6" d="M10 19h4l3-6 4 10 3-6h5"/>
    </>,
    customize: <>
      <path fill="#f8a6a5" d="m14 5-6 2-6 7 6 6 3-3-1 17q10 3 20 0l-1-17 3 3 6-6-6-7-6-2q-6 9-12 0Z" />
      <path fill="#fff4cc" strokeWidth="1.5" d="m20 15 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" />
    </>,
    achievements: <>
      <path fill="#ffe8a0" d="M12 10H3q0 13 12 12M28 10h9q0 13-12 12"/>
      <path fill="#ffbe4d" d="M9 5h22q0 18-9 20v6h6l2 5H10l2-5h6v-6Q9 23 9 5Z"/>
      <path fill="#fff3c8" strokeWidth="1.3" d="m20 9 2 4 4 .5-3 3 .7 4-3.7-2-3.7 2 .7-4-3-3 4-.5Z"/>
    </>,
  };
  return <svg aria-hidden className="studio-art" viewBox="0 0 40 40" width="34" height="34" fill="none" stroke="#403d37" strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round">{art[name]}</svg>;
}
