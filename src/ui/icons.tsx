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
    path: <path d="m8 1.6 1.9 4.2 4.6.5-3.4 3.1.9 4.5L8 11.6l-4 2.3.9-4.5L1.5 6.3l4.6-.5z" />,
  },
  shield: {
    color: 'var(--shield)',
    path: <path d="M8 1.5 13.5 3.6v4.2c0 3.2-2.2 5.4-5.5 6.7-3.3-1.3-5.5-3.5-5.5-6.7V3.6z" />,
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
  play: 'M4 2.5v11l9-5.5z',
  pause: 'M4 2.5h3v11H4zm5 0h3v11H9z',
  restart: 'M3 2.5h2v4.6l8-4.6v11L5 8.9v4.6H3z',
  stepBack: 'M4 3h1.8v10H4zm9 0v10L6.5 8z',
  stepForward: 'M10.2 3H12v10h-1.8zM3 3l6.5 5L3 13z',
  undo: 'M6.5 2.5v3h3.2a4 4 0 1 1 0 8H5v-1.8h4.7a2.2 2.2 0 1 0 0-4.4H6.5v3L2 6.4z',
  redo: 'M9.5 2.5v3H6.3a4 4 0 1 0 0 8H11v-1.8H6.3a2.2 2.2 0 1 1 0-4.4h3.2v3L14 6.4z',
  close: 'm3.6 2.4 4.4 4.4 4.4-4.4 1.2 1.2L9.2 8l4.4 4.4-1.2 1.2L8 9.2l-4.4 4.4-1.2-1.2L6.8 8 2.4 3.6z',
  plus: 'M7.1 2.5h1.8v4.6h4.6v1.8H8.9v4.6H7.1V8.9H2.5V7.1h4.6z',
  minus: 'M2.5 7.1h11v1.8h-11z',
  folder: 'M1.5 3h4.7l1.5 1.7h6.8V13h-13z',
  share: 'M9 1.8 14.5 7 9 12.2V9.3c-3.3 0-5.7.9-7.5 3.4.5-3.6 2.7-6.8 7.5-7.6z',
  help: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM7.2 10.5v1.7h1.7v-1.7zM8 3.9c-1.6 0-2.7 1-2.7 2.5H7c0-.6.4-1 1-1s1 .4 1 .9c0 .9-1.8 1.2-1.8 3.2h1.6c0-1.3 2-1.6 2-3.3 0-1.4-1.1-2.3-2.8-2.3z',
  refresh: 'M8 2.5a5.5 5.5 0 0 1 4.7 2.6L14.5 3.5V8H10l1.5-1.7A3.7 3.7 0 1 0 11.6 9h1.9A5.5 5.5 0 1 1 8 2.5z',
  dice: 'M3 1.5h10A1.5 1.5 0 0 1 14.5 3v10a1.5 1.5 0 0 1-1.5 1.5H3A1.5 1.5 0 0 1 1.5 13V3A1.5 1.5 0 0 1 3 1.5zM5 3.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM8 6.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm-3 3a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z',
  copy: 'M5 1.5h8.5V11H11V5.5a.5.5 0 0 0-.5-.5H5zM2.5 6h7v8.5h-7z',
  trash: 'M6 1.5h4l.7 1.2H14v1.6H2V2.7h3.3zM3.2 5.5h9.6L12 14.5H4z',
  swap: 'M5 2 1.5 5.5 5 9V6.5h9v-2H5zm6 5v2.5H2v2h9V14l3.5-3.5z',
  gear: 'M6.8 1.5h2.4l.3 1.7 1.2.5 1.4-1 1.7 1.7-1 1.4.5 1.2 1.7.3v2.4l-1.7.3-.5 1.2 1 1.4-1.7 1.7-1.4-1-1.2.5-.3 1.7H6.8l-.3-1.7-1.2-.5-1.4 1-1.7-1.7 1-1.4-.5-1.2L1 9.7V7.3L2.7 7l.5-1.2-1-1.4 1.7-1.7 1.4 1 1.2-.5zM8 5.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z',
  edit: 'm11.2 1.8 3 3L5.6 13.4l-3.8.8.8-3.8z',
  chevron: 'm3 5.5 1.3-1.3L8 7.9l3.7-3.7L13 5.5l-5 5z',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 16 16" fill="currentColor" fillRule="evenodd" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);
