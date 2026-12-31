import type { BlackCard, CardPack, WhiteCard } from '../data/types';
import {
  DEFAULT_SETTINGS,
  type PackSummary,
  type Player,
  type RoomSettings,
  type RoomState,
  type Submission,
} from './types';

export type Rng = () => number;

export function generateRoomCode(rng: Rng = Math.random): string {
  // Omit visually ambiguous chars (0/O, 1/I/L).
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += alphabet[Math.floor(rng() * alphabet.length)];
  }
  return out;
}

export function shuffle<T>(items: T[], rng: Rng = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function summarizePacks(packs: CardPack[]): PackSummary[] {
  return packs.map((p) => ({
    id: p.id,
    name: p.name,
    blackCount: p.black.length,
    whiteCount: p.white.length,
    custom: p.custom,
  }));
}

export function collectSelectedBlackCards(packs: CardPack[], selectedPackIds: string[]): BlackCard[] {
  const set = new Set(selectedPackIds);
  const cards = packs.filter((p) => set.has(p.id)).flatMap((p) => p.black);
  return cards.length > 0 ? cards : packs.flatMap((p) => p.black);
}

export function collectSelectedWhiteCards(packs: CardPack[], selectedPackIds: string[]): WhiteCard[] {
  const set = new Set(selectedPackIds);
  const cards = packs.filter((p) => set.has(p.id)).flatMap((p) => p.white);
  return cards.length > 0 ? cards : packs.flatMap((p) => p.white);
}

export function createInitialRoomState(
  roomCode: string,
  hostId: string,
  hostName: string,
  packs: CardPack[],
  now = Date.now(),
): RoomState {
  const packIds = packs.map((p) => p.id);
  const settings: RoomSettings = {
    ...DEFAULT_SETTINGS,
    selectedPackIds: packIds.length > 0 ? packIds : DEFAULT_SETTINGS.selectedPackIds,
  };

  return {
    version: 1,
    roomCode: roomCode.toUpperCase(),
    hostId,
    phase: 'lobby',
    roundNumber: 0,
    players: [
      {
        id: hostId,
        name: hostName.trim() || 'Host',
        score: 0,
        online: true,
        isLateJoiner: false,
        hasDrafted: false,
        hasSubmitted: false,
        lastSeen: now,
      },
    ],
    czarId: null,
    currentBlackCard: null,
    submissions: [],
    spotlightSubmissionId: null,
    winnerSubmissionId: null,
    winnerPlayerId: null,
    winnerPlayerName: null,
    roundEndsAt: null,
    settings,
    availablePacks: summarizePacks(packs),
    usedBlackIds: [],
    usedWhiteIds: [],
    updatedAt: now,
  };
}

function bump(state: RoomState, now: number): RoomState {
  return {
    ...state,
    version: state.version + 1,
    updatedAt: now,
  };
}

export function addOrReconnectPlayer(
  state: RoomState,
  playerId: string,
  playerName: string,
  now = Date.now(),
): { state: RoomState; isNew: boolean } {
  const cleanName = playerName.trim().slice(0, 20) || 'Player';
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx >= 0) {
    const updated = [...state.players];
    updated[idx] = {
      ...updated[idx],
      name: cleanName,
      online: true,
      lastSeen: now,
    };
    return { state: bump({ ...state, players: updated }, now), isNew: false };
  }

  const isLateJoiner = state.phase !== 'lobby' && state.phase !== 'game_over';
  const player: Player = {
    id: playerId,
    name: cleanName,
    score: 0,
    online: true,
    isLateJoiner,
    hasDrafted: false,
    hasSubmitted: false,
    lastSeen: now,
  };
  return { state: bump({ ...state, players: [...state.players, player] }, now), isNew: true };
}

export function setPlayerOnline(
  state: RoomState,
  playerId: string,
  online: boolean,
  now = Date.now(),
): RoomState {
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx < 0) return state;
  const current = state.players[idx];
  if (current.online === online) {
    return state;
  }
  const updated = [...state.players];
  updated[idx] = {
    ...current,
    online,
    lastSeen: online ? now : current.lastSeen,
  };
  return bump({ ...state, players: updated }, now);
}

export function updateSettings(
  state: RoomState,
  patch: Partial<RoomSettings>,
  now = Date.now(),
): RoomState {
  const targetScore =
    patch.targetScore !== undefined
      ? Math.max(3, Math.min(20, Math.round(patch.targetScore)))
      : state.settings.targetScore;
  const handSize =
    patch.handSize !== undefined
      ? Math.max(5, Math.min(12, Math.round(patch.handSize)))
      : state.settings.handSize;
  const roundTimerSeconds =
    patch.roundTimerSeconds !== undefined
      ? Math.max(0, Math.min(180, Math.round(patch.roundTimerSeconds)))
      : state.settings.roundTimerSeconds;
  const selectedPackIds =
    patch.selectedPackIds && patch.selectedPackIds.length > 0
      ? [...new Set(patch.selectedPackIds)]
      : state.settings.selectedPackIds;

  return bump(
    {
      ...state,
      settings: {
        targetScore,
        handSize,
        roundTimerSeconds,
        selectedPackIds,
      },
    },
    now,
  );
}

export function drawWhiteCards(
  packs: CardPack[],
  selectedPackIds: string[],
  usedWhiteIds: string[],
  count: number,
  rng: Rng = Math.random,
  excludeIds: string[] = [],
): { drawn: WhiteCard[]; usedWhiteIds: string[] } {
  const pool = collectSelectedWhiteCards(packs, selectedPackIds);
  if (pool.length === 0 || count <= 0) return { drawn: [], usedWhiteIds };

  let usedSet = new Set(usedWhiteIds);
  const heldSet = new Set(excludeIds);
  const drawn: WhiteCard[] = [];

  for (let i = 0; i < count; i++) {
    // 1) Strictly prefer cards neither used nor currently held/drafted by anyone.
    let available = pool.filter((c) => !usedSet.has(c.id) && !heldSet.has(c.id));
    // 2) Only if unused cards are exhausted, recycle discard pile WITHOUT duplicating held cards.
    if (available.length === 0) {
      available = pool.filter((c) => !heldSet.has(c.id));
      if (available.length > 0) {
        usedSet = new Set(heldSet);
      }
    }
    // 3) Absolute last resort (tiny custom deck smaller than total player hands).
    if (available.length === 0) {
      available = pool;
      usedSet = new Set();
    }
    const card = available[Math.floor(rng() * available.length)];
    usedSet.add(card.id);
    heldSet.add(card.id);
    drawn.push(card);
  }

  return { drawn, usedWhiteIds: [...usedSet] };
}

function drawBlackCard(
  packs: CardPack[],
  selectedPackIds: string[],
  usedBlackIds: string[],
  rng: Rng,
): { card: BlackCard; usedBlackIds: string[] } {
  const pool = collectSelectedBlackCards(packs, selectedPackIds);
  const usedSet = new Set(usedBlackIds);
  let available = pool.filter((c) => !usedSet.has(c.id));
  if (available.length === 0) {
    available = pool;
    usedSet.clear();
  }
  const card = available[Math.floor(rng() * available.length)];
  usedSet.add(card.id);
  return { card, usedBlackIds: [...usedSet] };
}

function pickNextCzar(players: Player[], previousCzarId: string | null): string | null {
  const eligible = players.filter((p) => p.online && !p.isLateJoiner);
  const pool = eligible.length > 0 ? eligible : players;
  if (pool.length === 0) return null;
  if (!previousCzarId) return pool[0].id;
  const idx = pool.findIndex((p) => p.id === previousCzarId);
  if (idx < 0) return pool[0].id;
  return pool[(idx + 1) % pool.length].id;
}

export function startGame(
  state: RoomState,
  packs: CardPack[],
  _rng: Rng = Math.random,
  now = Date.now(),
): RoomState {
  if (state.players.length < 2) return state;
  const resetPlayers = state.players.map((p) => ({
    ...p,
    score: 0,
    isLateJoiner: false,
    hasDrafted: false,
    hasSubmitted: false,
  }));
  const timerMs =
    state.settings.roundTimerSeconds > 0
      ? Math.max(45, state.settings.roundTimerSeconds) * 1000
      : null;

  return bump(
    {
      ...state,
      phase: 'drafting',
      players: resetPlayers,
      roundNumber: 0,
      czarId: null,
      currentBlackCard: null,
      submissions: [],
      usedBlackIds: [],
      usedWhiteIds: [],
      availablePacks: summarizePacks(packs),
      spotlightSubmissionId: null,
      winnerSubmissionId: null,
      winnerPlayerId: null,
      winnerPlayerName: null,
      roundEndsAt: timerMs ? now + timerMs : null,
    },
    now,
  );
}

/**
 * Records that a player finished picking their starting hand from their draft pool.
 * Returns any unpicked pool card IDs back to the draw deck by removing them from usedWhiteIds.
 */
export function completePlayerDraft(
  state: RoomState,
  playerId: string,
  chosenIds: string[],
  poolIds: string[],
  now = Date.now(),
): { state: RoomState; allReady: boolean } {
  const chosenSet = new Set(chosenIds);
  const rejectedSet = new Set(poolIds.filter((id) => !chosenSet.has(id)));
  const usedWhiteIds =
    rejectedSet.size > 0
      ? state.usedWhiteIds.filter((id) => !rejectedSet.has(id))
      : state.usedWhiteIds;

  const nextPlayers = state.players.map((p) =>
    p.id === playerId ? { ...p, hasDrafted: true } : p,
  );
  const onlinePlayers = nextPlayers.filter((p) => p.online);
  const allReady =
    state.phase === 'drafting' &&
    onlinePlayers.length > 0 &&
    onlinePlayers.every((p) => p.hasDrafted);

  return {
    state: bump(
      {
        ...state,
        players: nextPlayers,
        usedWhiteIds,
      },
      now,
    ),
    allReady,
  };
}

export function startNextRound(
  state: RoomState,
  packs: CardPack[],
  rng: Rng = Math.random,
  now = Date.now(),
): RoomState {
  // Promote late joiners and reset per-round flags.
  const promoted = state.players.map((p) => ({
    ...p,
    isLateJoiner: false,
    hasSubmitted: false,
  }));
  const czarId = pickNextCzar(promoted, state.czarId);
  const { card, usedBlackIds } = drawBlackCard(
    packs,
    state.settings.selectedPackIds,
    state.usedBlackIds,
    rng,
  );
  const timerMs = state.settings.roundTimerSeconds > 0 ? state.settings.roundTimerSeconds * 1000 : null;

  return bump(
    {
      ...state,
      phase: 'picking',
      roundNumber: state.roundNumber + 1,
      players: promoted,
      czarId,
      currentBlackCard: card,
      submissions: [],
      spotlightSubmissionId: null,
      winnerSubmissionId: null,
      winnerPlayerId: null,
      winnerPlayerName: null,
      roundEndsAt: timerMs ? now + timerMs : null,
      usedBlackIds,
    },
    now,
  );
}

export function activeSubmitters(state: RoomState): Player[] {
  return state.players.filter((p) => p.online && !p.isLateJoiner && p.id !== state.czarId);
}

export function submitCards(
  state: RoomState,
  playerId: string,
  cards: WhiteCard[],
  ownerMap: Record<string, { playerId: string; playerName: string }>,
  rng: Rng = Math.random,
  now = Date.now(),
): {
  state: RoomState;
  ownerMap: Record<string, { playerId: string; playerName: string }>;
  submissionId?: string;
  accepted: boolean;
} {
  if (state.phase !== 'picking' || !state.currentBlackCard) {
    return { state, ownerMap, accepted: false };
  }
  if (playerId === state.czarId) return { state, ownerMap, accepted: false };
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.isLateJoiner || player.hasSubmitted) {
    return { state, ownerMap, accepted: false };
  }
  if (cards.length !== state.currentBlackCard.pick) {
    return { state, ownerMap, accepted: false };
  }

  const submissionId = `s-${state.roundNumber}-${state.submissions.length}-${Math.floor(rng() * 1e9).toString(36)}`;
  const newSubmission: Submission = {
    submissionId,
    cards: cards.map((c) => ({ id: c.id, text: c.text, packName: c.packName })),
    revealed: false,
  };
  const nextOwnerMap = {
    ...ownerMap,
    [submissionId]: { playerId: player.id, playerName: player.name },
  };
  const nextPlayers = state.players.map((p) =>
    p.id === playerId ? { ...p, hasSubmitted: true } : p,
  );
  const nextSubmissions = [...state.submissions, newSubmission];

  const required = nextPlayers.filter(
    (p) => p.online && !p.isLateJoiner && p.id !== state.czarId,
  );
  const allSubmitted = required.length > 0 && required.every((p) => p.hasSubmitted);

  if (allSubmitted) {
    const shuffled = shuffle(nextSubmissions, rng);
    return {
      accepted: true,
      submissionId,
      ownerMap: nextOwnerMap,
      state: bump(
        {
          ...state,
          phase: 'judging',
          players: nextPlayers,
          submissions: shuffled,
          roundEndsAt: null,
        },
        now,
      ),
    };
  }

  return {
    accepted: true,
    submissionId,
    ownerMap: nextOwnerMap,
    state: bump(
      {
        ...state,
        players: nextPlayers,
        submissions: nextSubmissions,
      },
      now,
    ),
  };
}

export function revealSubmission(
  state: RoomState,
  submissionId: string,
  now = Date.now(),
): RoomState {
  if (state.phase !== 'judging') return state;
  const idx = state.submissions.findIndex((s) => s.submissionId === submissionId);
  if (idx < 0) return state;
  if (state.submissions[idx].revealed) {
    if (state.spotlightSubmissionId === submissionId) return state;
    return bump({ ...state, spotlightSubmissionId: submissionId }, now);
  }
  const updated = [...state.submissions];
  updated[idx] = { ...updated[idx], revealed: true };
  return bump({ ...state, submissions: updated, spotlightSubmissionId: submissionId }, now);
}

export function pickWinner(
  state: RoomState,
  submissionId: string,
  ownerMap: Record<string, { playerId: string; playerName: string }>,
  now = Date.now(),
): RoomState {
  if (state.phase !== 'judging') return state;
  const target = state.submissions.find((s) => s.submissionId === submissionId);
  if (!target) return state;

  const owner = ownerMap[submissionId];
  const revealedSubmissions = state.submissions.map((s) => {
    const info = ownerMap[s.submissionId];
    return {
      ...s,
      revealed: true,
      playerId: info?.playerId ?? s.playerId,
      playerName: info?.playerName ?? s.playerName,
    };
  });

  const winnerId = owner?.playerId ?? null;
  const winnerName = owner?.playerName ?? 'Player';
  const nextPlayers = state.players.map((p) =>
    p.id === winnerId ? { ...p, score: p.score + 1 } : p,
  );
  const reachedTarget = nextPlayers.some((p) => p.score >= state.settings.targetScore);

  return bump(
    {
      ...state,
      phase: reachedTarget ? 'game_over' : 'round_end',
      players: nextPlayers,
      submissions: revealedSubmissions,
      spotlightSubmissionId: submissionId,
      winnerSubmissionId: submissionId,
      winnerPlayerId: winnerId,
      winnerPlayerName: winnerName,
      roundEndsAt: null,
    },
    now,
  );
}

export function handleTimerExpiry(
  state: RoomState,
  packs: CardPack[],
  rng: Rng = Math.random,
  now = Date.now(),
): RoomState {
  if (!state.roundEndsAt || now < state.roundEndsAt) {
    return state;
  }
  if (state.phase === 'drafting') {
    return startNextRound({ ...state, roundEndsAt: null }, packs, rng, now);
  }
  if (state.phase !== 'picking') {
    return state;
  }
  if (state.submissions.length === 0) {
    // Nobody submitted in time — rotate Czar and deal a fresh black card.
    return startNextRound({ ...state, roundEndsAt: null }, packs, rng, now);
  }
  return bump(
    {
      ...state,
      phase: 'judging',
      submissions: shuffle(state.submissions, rng),
      roundEndsAt: null,
    },
    now,
  );
}

export function forceAdvanceRound(
  state: RoomState,
  packs: CardPack[],
  rng: Rng = Math.random,
  now = Date.now(),
): RoomState {
  if (state.phase === 'drafting') {
    return startNextRound({ ...state, roundEndsAt: null }, packs, rng, now);
  }
  if (state.phase === 'picking') {
    if (state.submissions.length > 0) {
      return bump(
        {
          ...state,
          phase: 'judging',
          submissions: shuffle(state.submissions, rng),
          roundEndsAt: null,
        },
        now,
      );
    }
    return startNextRound({ ...state, roundEndsAt: null }, packs, rng, now);
  }
  if (state.phase === 'judging' || state.phase === 'round_end') {
    return startNextRound(state, packs, rng, now);
  }
  return state;
}

export function kickPlayer(
  state: RoomState,
  targetPlayerId: string,
  packs: CardPack[],
  rng: Rng = Math.random,
  now = Date.now(),
): RoomState {
  if (targetPlayerId === state.hostId) return state;
  const remaining = state.players.filter((p) => p.id !== targetPlayerId);
  if (remaining.length === state.players.length) return state;

  let next: RoomState = {
    ...state,
    players: remaining,
  };

  if (next.phase !== 'lobby' && next.phase !== 'game_over' && remaining.length < 2) {
    return bump({ ...next, phase: 'lobby', roundNumber: 0, czarId: null, roundEndsAt: null }, now);
  }

  if (next.phase === 'picking' || next.phase === 'judging') {
    if (next.czarId === targetPlayerId) {
      return startNextRound(next, packs, rng, now);
    }
    const required = next.players.filter((p) => p.online && !p.isLateJoiner && p.id !== next.czarId);
    if (next.phase === 'picking' && required.length > 0 && required.every((p) => p.hasSubmitted)) {
      next = {
        ...next,
        phase: 'judging',
        submissions: shuffle(next.submissions, rng),
        roundEndsAt: null,
      };
    }
  }

  return bump(next, now);
}

/**
 * Deterministically picks the lowest-ID online player as the new host when
 * the previous host disconnects or is killed by iOS background management.
 */
export function promoteNewHost(state: RoomState, now = Date.now()): RoomState {
  const candidates = state.players.filter((p) => p.online && p.id !== state.hostId);
  if (candidates.length === 0) return state;
  candidates.sort((a, b) => a.id.localeCompare(b.id));
  const nextHost = candidates[0];
  return bump({ ...state, hostId: nextHost.id }, now);
}

export function restartGame(
  state: RoomState,
  now = Date.now(),
): RoomState {
  return bump(
    {
      ...state,
      phase: 'lobby',
      roundNumber: 0,
      czarId: null,
      currentBlackCard: null,
      submissions: [],
      spotlightSubmissionId: null,
      winnerSubmissionId: null,
      winnerPlayerId: null,
      winnerPlayerName: null,
      roundEndsAt: null,
      players: state.players.map((p) => ({
        ...p,
        score: 0,
        isLateJoiner: false,
        hasDrafted: false,
        hasSubmitted: false,
      })),
    },
    now,
  );
}
