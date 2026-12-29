import type { Avatar, ClientMsg, Lang, ServerMsg } from '../shared/types.ts';

export interface Profile { name: string; avatar: Avatar; clientId: string }

export type Intent =
  | { mode: 'create'; lang: Lang }
  | { mode: 'join'; code: string }
  | { mode: 'quick'; lang: Lang };

/** A live connection to a room, however it is carried. */
export interface Session {
  send(msg: ClientMsg): void;
  close(): void;
  readonly hosting: boolean;
  readonly route: 'host' | 'direct' | 'relay' | 'server' | 'offline';
}

export interface Handlers {
  onMessage(msg: ServerMsg): void;
  /** The connection ended for a reason other than close(). */
  onLost(reason: string): void;
  /** Something worth telling the player while they wait to get in. */
  onStatus?(text: string): void;
  /** The connection moved to a different route mid-game. */
  onRoute?(route: Session['route']): void;
}

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export const makeCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
export const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

export const PING_MS = 5000;
export const SILENCE_MS = 75000;

/** A different id for every room or server, so hosts can't recognise someone from another room or pass themselves off as them. */
export async function forRoom(profile: Profile, target: string): Promise<Profile> {
  // Only pages without HTTPS lack this, and ids there are never used anywhere else.
  if (!crypto.subtle) return profile;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${profile.clientId}|${target}`)));
  return { ...profile, clientId: Array.from(hash.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('') };
}
