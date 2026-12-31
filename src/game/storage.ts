import type { CardPack, WhiteCard } from '../data/types';
import type { RoomState } from './types';

const KEYS = {
  playerId: 'caf.playerId',
  playerName: 'caf.playerName',
  activeRoom: 'caf.activeRoom',
  customPacks: 'caf.customPacks',
  soundMuted: 'caf.soundMuted',
  brokerUrl: 'caf.brokerUrl',
  handPrefix: 'caf.hand.',
  draftPrefix: 'caf.draft.',
  statePrefix: 'caf.state.',
  hostSecretsPrefix: 'caf.hostSecrets.',
} as const;

export interface HostSecrets {
  /** Maps submissionId -> { playerId, playerName } while judging is still anonymous. */
  submissionOwners: Record<string, { playerId: string; playerName: string }>;
  /** Tracks dealt cards per player so host can restore after failover/reload. */
  handsByPlayer: Record<string, WhiteCard[]>;
  /** Tracks starting-hand draft pools per player until they lock in. */
  draftPoolsByPlayer: Record<string, WhiteCard[]>;
}

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or Safari private-mode restrictions.
  }
}

function safeRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore.
  }
}

function randomId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreatePlayerId(): string {
  const existing = safeGet(KEYS.playerId);
  if (existing) return existing;
  const created = randomId('p');
  safeSet(KEYS.playerId, created);
  return created;
}

export function loadPlayerName(): string {
  return safeGet(KEYS.playerName) ?? '';
}

export function savePlayerName(name: string): void {
  safeSet(KEYS.playerName, name.trim().slice(0, 20));
}

export function loadActiveRoom(): string | null {
  const code = safeGet(KEYS.activeRoom);
  return code ? code.toUpperCase() : null;
}

export function saveActiveRoom(roomCode: string | null): void {
  if (!roomCode) {
    safeRemove(KEYS.activeRoom);
  } else {
    safeSet(KEYS.activeRoom, roomCode.toUpperCase());
  }
}

export function loadRoomSnapshot(roomCode: string): RoomState | null {
  const raw = safeGet(`${KEYS.statePrefix}${roomCode.toUpperCase()}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as RoomState;
  } catch {
    return null;
  }
}

export function saveRoomSnapshot(state: RoomState): void {
  safeSet(`${KEYS.statePrefix}${state.roomCode.toUpperCase()}`, JSON.stringify(state));
}

export function loadHand(roomCode: string): WhiteCard[] {
  const raw = safeGet(`${KEYS.handPrefix}${roomCode.toUpperCase()}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WhiteCard[]) : [];
  } catch {
    return [];
  }
}

export function saveHand(roomCode: string, cards: WhiteCard[]): void {
  safeSet(`${KEYS.handPrefix}${roomCode.toUpperCase()}`, JSON.stringify(cards));
}

export function loadDraftPool(roomCode: string): WhiteCard[] {
  const raw = safeGet(`${KEYS.draftPrefix}${roomCode.toUpperCase()}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WhiteCard[]) : [];
  } catch {
    return [];
  }
}

export function saveDraftPool(roomCode: string, cards: WhiteCard[]): void {
  if (cards.length === 0) {
    safeRemove(`${KEYS.draftPrefix}${roomCode.toUpperCase()}`);
  } else {
    safeSet(`${KEYS.draftPrefix}${roomCode.toUpperCase()}`, JSON.stringify(cards));
  }
}

export function loadHostSecrets(roomCode: string): HostSecrets {
  const raw = safeGet(`${KEYS.hostSecretsPrefix}${roomCode.toUpperCase()}`);
  if (!raw) return { submissionOwners: {}, handsByPlayer: {}, draftPoolsByPlayer: {} };
  try {
    const parsed = JSON.parse(raw) as HostSecrets;
    return {
      submissionOwners: parsed.submissionOwners ?? {},
      handsByPlayer: parsed.handsByPlayer ?? {},
      draftPoolsByPlayer: parsed.draftPoolsByPlayer ?? {},
    };
  } catch {
    return { submissionOwners: {}, handsByPlayer: {}, draftPoolsByPlayer: {} };
  }
}

export function saveHostSecrets(roomCode: string, secrets: HostSecrets): void {
  safeSet(`${KEYS.hostSecretsPrefix}${roomCode.toUpperCase()}`, JSON.stringify(secrets));
}

export function loadCustomPacks(): CardPack[] {
  const raw = safeGet(KEYS.customPacks);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CardPack[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomPacks(packs: CardPack[]): void {
  safeSet(KEYS.customPacks, JSON.stringify(packs));
}

export function loadSoundMuted(): boolean {
  return safeGet(KEYS.soundMuted) === '1';
}

export function saveSoundMuted(muted: boolean): void {
  safeSet(KEYS.soundMuted, muted ? '1' : '0');
}

export function loadCustomBrokerUrl(): string {
  return safeGet(KEYS.brokerUrl) ?? '';
}

export function saveCustomBrokerUrl(url: string): void {
  const trimmed = url.trim();
  if (!trimmed) {
    safeRemove(KEYS.brokerUrl);
  } else {
    safeSet(KEYS.brokerUrl, trimmed);
  }
}

export function clearRoomCache(roomCode: string): void {
  const upper = roomCode.toUpperCase();
  safeRemove(`${KEYS.handPrefix}${upper}`);
  safeRemove(`${KEYS.draftPrefix}${upper}`);
  safeRemove(`${KEYS.statePrefix}${upper}`);
  safeRemove(`${KEYS.hostSecretsPrefix}${upper}`);
  if (loadActiveRoom() === upper) {
    saveActiveRoom(null);
  }
}
