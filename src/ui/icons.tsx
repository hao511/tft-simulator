import type { ReactNode } from 'react';

/** Small glyphs for attributes, drawn for this project. */
const GLYPHS: Record<string, { color: string; path: ReactNode }> = {
  ad: {
    color: 'var(--physical)',
    path: (
      <path d="M13.5 2.5 8 8l-1-1 5.5-5.5zM6 8l2 2-1.2 1.2L8 12.4 6.9 13.5 5 11.6 3 13.6 2.4 13l2-2-1.9-1.9L3.6 8l1.2 1.2z" />
    ),
  },
  ap: { color: 'var(--ap)', path: <path d="M8 1.5 9.6 6 14.5 8 9.6 10 8 14.5 6.4 10 1.5 8 6.4 6z" /> },
  as: { color: 'var(--as)', path: <path d="M2 3h2.4L9 8l-4.6 5H2l4.6-5zm5.2 0h2.4L14 8l-4.4 5H7.2l4.6-5z" /> },
  health: { color: 'var(--heal)', path: <path d="M6.2 2.5h3.6v3.7h3.7v3.6H9.8v3.7H6.2V9.8H2.5V6.2h3.7z" /> },
  armor: {
    color: 'var(--armor)',
    path: <path d="M8 1.5 13.5 3.6v4.2c0 3.2-2.2 5.4-5.5 6.7-3.3-1.3-5.5-3.5-5.5-6.7V3.6z" />,
  },
  mr: {
    color: 'var(--mr)',
    path: (
      <path
        fillRule="evenodd"
        d="M8 1.5 13.5 3.6v4.2c0 3.2-2.2 5.4-5.5 6.7-3.3-1.3-5.5-3.5-5.5-6.7V3.6zm0 3L7 7 4.5 8 7 9l1 2.5L9 9l2.5-1L9 7z"
      />
    ),
  },
  mana: {
    color: 'var(--mana)',
    path: <path d="M8 1.5c2.4 3 4.2 5.4 4.2 7.9A4.2 4.2 0 0 1 8 13.8a4.2 4.2 0 0 1-4.2-4.4C3.8 6.9 5.6 4.5 8 1.5z" />,
  },
  manaregen: {
    color: 'var(--mana)',
    path: (
      <path d="M6 2.5c1.9 2.4 3.4 4.3 3.4 6.3A3.4 3.4 0 0 1 6 12.4a3.4 3.4 0 0 1-3.4-3.6c0-2 1.5-3.9 3.4-6.3zM11.2 3h1.6v2h2v1.6h-2v2h-1.6v-2h-2V5h2z" />
    ),
  },
  critchance: {
    color: 'var(--crit)',
    path: (
      <path d="m8 1 1.5 4.2L13.6 3l-2.2 4.1L15 8l-3.6 1.4 2.2 3.6-4.1-2.2L8 15l-1.5-4.2L2.4 13l2.2-3.6L1 8l3.6-.9L2.4 3l4.1 2.2z" />
    ),
  },
  critdmg: {
    color: 'var(--crit)',
    path: (
      <path
        fillRule="evenodd"
        d="m8 1 1.5 4.2L13.6 3l-2.2 4.1L15 8l-3.6 1.4 2.2 3.6-4.1-2.2L8 15l-1.5-4.2L2.4 13l2.2-3.6L1 8l3.6-.9L2.4 3l4.1 2.2zM8 6.2A1.8 1.8 0 1 0 8 9.8 1.8 1.8 0 0 0 8 6.2z"
      />
    ),
  },
  damageamp: { color: 'var(--physical)', path: <path d="M8 1.8 13 7h-3v2.2H6V7H3zM6 10.4h4v1.4H6zm0 2.4h4v1.4H6z" /> },
  dura: {
    color: 'var(--armor)',
    path: <path fillRule="evenodd" d="M8 1.5 13.8 4.8v6.4L8 14.5l-5.8-3.3V4.8zm0 2.6L4.5 6v4L8 11.9l3.5-1.9V6z" />,
  },
  omnivamp: {
    color: 'var(--vamp)',
    path: <path d="M2 3h12c0 3-.8 5.6-2.4 7.6L10.4 7 9 13.2 8 14l-1-.8L5.6 7l-1.2 3.6C2.8 8.6 2 6 2 3z" />,
  },
  range: {
    color: 'var(--muted)',
    path: (
      <path
        fillRule="evenodd"
        d="M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM8 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"
      />
    ),
  },
  coin: {
    color: 'var(--gold)',
    path: <path fillRule="evenodd" d="M8 1.8a6.2 6.2 0 1 1 0 12.4A6.2 6.2 0 0 1 8 1.8zm-.8 3v6.4h1.6V4.8z" />,
  },
  star: {
    color: 'var(--gold)',
    path: <path d="m8 1.6 1.9 4.2 4.6.5-3.4 3.1.9 4.5L8 11.6l-4 2.3.9-4.5L1.500 6.300l4.600-.5z" />,
  },
  shield: {
    color: 'var(--shield)',
    path: (
      <path d="M8 1.500 13.500 3.600v4.200c0 3.200-2.200 5.400-5.500 6.700-3.300-1.300-5.500-3.500-5.500-6.700V3.600z" />
    ),
  },
};

const ALIASES: Record<string, string> = {
  hp: 'health',
  hpPct: 'health',
  crit: 'critchance',
  critDmg: 'critdmg',
  amp: 'damageamp',
  dur: 'dura',
  vamp: 'omnivamp',
  regen: 'manaregen',
};
const glyph = (id: string) => GLYPHS[id] ?? GLYPHS[ALIASES[id] ?? ''];

export const hasIcon = (id: string): boolean => glyph(id) !== undefined;

export function GameIcon({ id }: { id: string }) {
  const g = glyph(id);
  if (!g) return null;
  return (
    <svg className="gicon" viewBox="0 0 16 16" fill={g.color} aria-hidden="true">
      {g.path}
    </svg>
  );
}

/** Icons of the interface itself. */
const PATHS = {
  play: 'M4 2.500v11l9-5.500z',
  pause: 'M4 2.500h3v11H4zm5 0h3v11H9z',
  restart: 'M3 2.500h2v4.600l8-4.600v11L5 8.900v4.600H3z',
  stepBack: 'M4 3h1.800v10H4zm9 0v10L6.500 8z',
  stepForward: 'M10.200 3H12v10h-1.800zM3 3l6.500 5L3 13z',
  undo: 'M6.500 2.500v3h3.200a4 4 0 1 1 0 8H5v-1.800h4.700a2.200 2.200 0 1 0 0-4.400H6.500v3L2 6.400z',
  redo: 'M9.500 2.500v3H6.300a4 4 0 1 0 0 8H11v-1.800H6.300a2.200 2.200 0 1 1 0-4.400h3.200v3L14 6.400z',
  close:
    'm3.600 2.400 4.400 4.400 4.400-4.400 1.200 1.200L9.200 8l4.400 4.400-1.200 1.200L8 9.200l-4.400 4.400-1.200-1.200L6.800 8 2.400 3.600z',
  plus: 'M7.100 2.500h1.800v4.600h4.600v1.800H8.900v4.600H7.100V8.900H2.500V7.100h4.600z',
  minus: 'M2.500 7.100h11v1.800h-11z',
  folder: 'M1.500 3h4.700l1.500 1.700h6.800V13h-13z',
  share: 'M9 1.800 14.500 7 9 12.200V9.300c-3.300 0-5.700.9-7.500 3.400.5-3.600 2.700-6.800 7.500-7.600z',
  help: 'M8 1.500a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM7.200 10.500v1.700h1.700v-1.700zM8 3.900c-1.600 0-2.700 1-2.700 2.500H7c0-.6.400-1 1-1s1 .4 1 .9c0 .9-1.800 1.200-1.800 3.200h1.600c0-1.300 2-1.600 2-3.300 0-1.400-1.100-2.300-2.800-2.300z',
  refresh:
    'M8 2.500a5.500 5.500 0 0 1 4.700 2.600L14.500 3.500V8H10l1.500-1.700A3.700 3.700 0 1 0 11.600 9h1.900A5.500 5.500 0 1 1 8 2.500z',
  dice: 'M3 1.500h10A1.500 1.500 0 0 1 14.500 3v10a1.500 1.500 0 0 1-1.500 1.500H3A1.500 1.500 0 0 1 1.500 13V3A1.500 1.500 0 0 1 3 1.500zM5 3.900a1.100 1.100 0 1 0 0 2.200 1.100 1.100 0 0 0 0-2.200zm6 0a1.100 1.100 0 1 0 0 2.200 1.100 1.100 0 0 0 0-2.200zM8 6.900a1.100 1.100 0 1 0 0 2.200 1.100 1.100 0 0 0 0-2.200zm-3 3a1.100 1.100 0 1 0 0 2.200 1.100 1.100 0 0 0 0-2.200zm6 0a1.100 1.100 0 1 0 0 2.200 1.100 1.100 0 0 0 0-2.200z',
  copy: 'M5 1.500h8.500V11H11V5.500a.5.500 0 0 0-.5-.5H5zM2.500 6h7v8.500h-7z',
  trash: 'M6 1.500h4l.7 1.200H14v1.600H2V2.700h3.300zM3.200 5.500h9.600L12 14.500H4z',
  swap: 'M5 2 1.500 5.500 5 9V6.500h9v-2H5zm6 5v2.500H2v2h9V14l3.500-3.500z',
  gear: 'M6.800 1.500h2.400l.3 1.700 1.200.5 1.400-1 1.700 1.700-1 1.400.5 1.200 1.700.3v2.400l-1.700.3-.5 1.200 1 1.400-1.700 1.700-1.400-1-1.200.5-.3 1.700H6.800l-.3-1.700-1.200-.5-1.400 1-1.700-1.700 1-1.400-.5-1.200L1 9.700V7.300L2.700 7l.5-1.200-1-1.400 1.700-1.700 1.400 1 1.200-.5zM8 5.700a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600z',
  edit: 'm11.200 1.800 3 3L5.600 13.400l-3.800.8.8-3.800z',
  chevron: 'm3 5.500 1.300-1.300L8 7.900l3.700-3.700L13 5.500l-5 5z',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 16 16" fill="currentColor" fillRule="evenodd" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);
