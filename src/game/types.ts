import type { BlackCard, WhiteCard } from '../data/types';

export type Phase = 'lobby' | 'drafting' | 'picking' | 'judging' | 'round_end' | 'game_over';

export interface Player {
  id: string;
  name: string;
  score: number;
  online: boolean;
  isLateJoiner: boolean;
  hasDrafted: boolean;
  hasSubmitted: boolean;
  lastSeen: number;
}

export interface Submission {
  submissionId: string;
  /** Stripped during 'picking' and 'judging' so players can't peek in DevTools. */
  playerId?: string;
  playerName?: string;
  cards: WhiteCard[];
  revealed: boolean;
}

export interface RoomSettings {
  targetScore: number;
  handSize: number;
  /** 0 means no timer. */
  roundTimerSeconds: number;
  selectedPackIds: string[];
}

export interface PackSummary {
  id: string;
  name: string;
  blackCount: number;
  whiteCount: number;
  custom?: boolean;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  ts: number;
  system?: boolean;
}

export interface EmojiReaction {
  id: string;
  emoji: string;
  playerName: string;
  ts: number;
}

export interface RoomState {
  version: number;
  roomCode: string;
  hostId: string;
  phase: Phase;
  roundNumber: number;
  players: Player[];
  czarId: string | null;
  currentBlackCard: BlackCard | null;
  submissions: Submission[];
  spotlightSubmissionId: string | null;
  winnerSubmissionId: string | null;
  winnerPlayerId: string | null;
  winnerPlayerName: string | null;
  roundEndsAt: number | null;
  settings: RoomSettings;
  availablePacks: PackSummary[];
  usedBlackIds: string[];
  usedWhiteIds: string[];
  updatedAt: number;
}

export type ClientAction =
  | { type: 'join'; playerId: string; playerName: string }
  | { type: 'request_hand'; playerId: string }
  | { type: 'update_settings'; playerId: string; settings: Partial<RoomSettings> }
  | { type: 'sync_packs'; playerId: string; packs: PackSummary[] }
  | { type: 'start_game'; playerId: string }
  | { type: 'submit_draft'; playerId: string; cards: WhiteCard[] }
  | { type: 'submit_cards'; playerId: string; cards: WhiteCard[] }
  | { type: 'reveal_submission'; playerId: string; submissionId: string }
  | { type: 'spotlight_submission'; playerId: string; submissionId: string }
  | { type: 'pick_winner'; playerId: string; submissionId: string }
  | { type: 'next_round'; playerId: string }
  | { type: 'restart_game'; playerId: string }
  | { type: 'kick_player'; playerId: string; targetPlayerId: string }
  | { type: 'force_advance'; playerId: string }
  | { type: 'leave'; playerId: string };

export interface PrivateHandMessage {
  type: 'hand';
  roomCode: string;
  playerId: string;
  roundNumber: number;
  cards: WhiteCard[];
}

export interface PrivateDraftMessage {
  type: 'draft_pool';
  roomCode: string;
  playerId: string;
  cards: WhiteCard[];
}

export type PrivatePlayerMessage = PrivateHandMessage | PrivateDraftMessage;

export interface PresenceMessage {
  playerId: string;
  playerName: string;
  online: boolean;
  ts: number;
  isHost?: boolean;
}

export const REACTION_EMOJIS = ['😂', '💀', '🔥', '😬', '👑'] as const;

export const DEFAULT_SETTINGS: RoomSettings = {
  targetScore: 7,
  handSize: 10,
  roundTimerSeconds: 60,
  selectedPackIds: ['base-18plus', 'late-night-chaos'],
};
