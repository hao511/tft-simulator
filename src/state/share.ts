import type { Scenario } from '../engine/scenario.ts';

/** What a link carries: the boards, the patch they were made on and the fight that was watched. */
export interface Shared {
  data?: string;
  seed?: number;
  scenario: Scenario;
}

const toBase64Url = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (s: string): Uint8Array<ArrayBuffer> => {
  const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream) {
  const body = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(body).arrayBuffer());
}

/** Largest scenario a link may unpack to. Real ones stay below 20 KB. */
const LIMIT = 400_000;

export async function encodeShare(x: Shared): Promise<string> {
  // Board ids only matter inside a scenario, so short ones keep the link short.
  const ids = new Map<string, string>();
  x.scenario.teams.forEach((t, i) => {
    t.units.forEach((u, j) => {
      ids.set(u.uid, `${i ? 'e' : 'y'}${j}`);
    });
  });
  const text = JSON.stringify(x, (_k, v) => (typeof v === 'string' ? (ids.get(v) ?? v) : v));
  return toBase64Url(await pipe(new TextEncoder().encode(text), new CompressionStream('deflate-raw')));
}

export async function decodeShare(code: string): Promise<Shared | null> {
  try {
    const bytes = await pipe(fromBase64Url(code), new DecompressionStream('deflate-raw'));
    if (bytes.length > LIMIT) return null;
    const x = JSON.parse(new TextDecoder().decode(bytes)) as Shared;
    return x && typeof x === 'object' && x.scenario ? x : null;
  } catch {
    return null;
  }
}
