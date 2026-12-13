import type { Id } from '../../model/types';

/**
 * Fixed namespace for game ids. Never change it: the same game must get the same id on every
 * device and in every version, or duplicates appear after sync (A7).
 */
export const GAME_ID_NAMESPACE = '6f1d3c8e-2b47-4a9d-8e5f-0c3a7b91d2e4';

const encoder = new TextEncoder();

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

async function digest(algorithm: 'SHA-1' | 'SHA-256', data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest(algorithm, data as BufferSource));
}

/**
 * What makes two PGNs "the same game" (spec 5.3): the main headers and the move sequence.
 * Names are lowercased; comments, clocks and other headers do not count.
 */
export function normalizedGameKey(headers: Record<string, string>, mainlineUci: string[]): string {
  return [
    (headers.White ?? '').trim().toLowerCase(),
    (headers.Black ?? '').trim().toLowerCase(),
    headers.UTCDate ?? headers.Date ?? '',
    headers.UTCTime ?? headers.StartTime ?? '',
    headers.Result ?? '',
    headers.FEN ?? '',
    mainlineUci.join(' '),
  ].join('|');
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(await digest('SHA-256', encoder.encode(text)));
}

/** RFC 4122 version 5 UUID (SHA-1 of namespace + name). */
export async function uuidV5(name: string, namespace = GAME_ID_NAMESPACE): Promise<Id> {
  const ns = Uint8Array.from(namespace.replace(/-/g, '').match(/../g)!, (b) => parseInt(b, 16));
  const nameBytes = encoder.encode(name);
  const input = new Uint8Array(ns.length + nameBytes.length);
  input.set(ns);
  input.set(nameBytes, ns.length);
  const bytes = (await digest('SHA-1', input)).slice(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = hex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
