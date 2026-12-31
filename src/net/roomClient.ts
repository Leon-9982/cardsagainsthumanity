import type { CardPack, WhiteCard } from '../data/types';
import {
  addOrReconnectPlayer,
  completePlayerDraft,
  createInitialRoomState,
  drawWhiteCards,
  forceAdvanceRound,
  handleTimerExpiry,
  kickPlayer,
  pickWinner,
  promoteNewHost,
  restartGame,
  revealSubmission,
  setPlayerOnline,
  startGame,
  startNextRound,
  submitCards,
  summarizePacks,
  updateSettings,
} from '../game/engine';
import {
  loadDraftPool,
  loadHand,
  loadHostSecrets,
  loadRoomSnapshot,
  saveActiveRoom,
  saveDraftPool,
  saveHand,
  saveHostSecrets,
  saveRoomSnapshot,
  type HostSecrets,
} from '../game/storage';
import type {
  ChatMessage,
  ClientAction,
  EmojiReaction,
  PresenceMessage,
  PrivateDraftMessage,
  PrivateHandMessage,
  PrivatePlayerMessage,
  RoomSettings,
  RoomState,
} from '../game/types';
import { DEFAULT_MQTT_BROKERS, MqttWsClient, type MqttStatus } from './mqttClient';

export type TransportMode = 'mqtt' | 'local';

export interface RoomClientEvents {
  onState: (state: RoomState | null) => void;
  onHand: (cards: WhiteCard[]) => void;
  onDraftPool: (cards: WhiteCard[]) => void;
  onConnection: (status: MqttStatus, brokerUrl?: string) => void;
  onChat: (msg: ChatMessage) => void;
  onReaction: (reaction: EmojiReaction) => void;
  onKicked: () => void;
  onNotice: (text: string) => void;
}

const HOST_TIMEOUT_MS = 7500;
const HEARTBEAT_MS = 2500;

export class RoomClient {
  readonly playerId: string;
  private playerName: string;
  private roomCode: string | null = null;
  private mode: TransportMode = 'mqtt';
  private customBrokerUrl = '';
  private packsProvider: () => CardPack[];
  private events: RoomClientEvents;

  private mqtt: MqttWsClient | null = null;
  private bc: BroadcastChannel | null = null;

  private state: RoomState | null = null;
  private myHand: WhiteCard[] = [];
  private myDraftPool: WhiteCard[] = [];
  private hostSecrets: HostSecrets = { submissionOwners: {}, handsByPlayer: {}, draftPoolsByPlayer: {} };
  private lastHostSeenAt = Date.now();
  private heartbeatTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private isCreating = false;
  private receivedRetainedState = false;

  constructor(
    playerId: string,
    playerName: string,
    packsProvider: () => CardPack[],
    events: RoomClientEvents,
  ) {
    this.playerId = playerId;
    this.playerName = playerName;
    this.packsProvider = packsProvider;
    this.events = events;

    document.addEventListener('visibilitychange', this.handleVisibility);
    window.addEventListener('pageshow', this.handleWake);
    window.addEventListener('online', this.handleWake);
    window.addEventListener('pagehide', this.handlePageHide);
  }

  destroy(): void {
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('pageshow', this.handleWake);
    window.removeEventListener('online', this.handleWake);
    window.removeEventListener('pagehide', this.handlePageHide);
    this.leaveRoom(false);
  }

  setPlayerName(name: string): void {
    this.playerName = name.trim().slice(0, 20) || 'Player';
  }

  setCustomBrokerUrl(url: string): void {
    this.customBrokerUrl = url.trim();
  }

  getRoomCode(): string | null {
    return this.roomCode;
  }

  getState(): RoomState | null {
    return this.state;
  }

  getHand(): WhiteCard[] {
    return this.myHand;
  }

  getDraftPool(): WhiteCard[] {
    return this.myDraftPool;
  }

  getMode(): TransportMode {
    return this.mode;
  }

  isHost(): boolean {
    return !!this.state && this.state.hostId === this.playerId;
  }

  createRoom(roomCode: string, mode: TransportMode): void {
    this.leaveRoom(false);
    this.roomCode = roomCode.toUpperCase();
    this.mode = mode;
    this.isCreating = true;
    this.receivedRetainedState = false;
    this.myHand = [];
    this.myDraftPool = [];
    this.hostSecrets = { submissionOwners: {}, handsByPlayer: {}, draftPoolsByPlayer: {} };

    const initial = createInitialRoomState(
      this.roomCode,
      this.playerId,
      this.playerName,
      this.packsProvider(),
    );
    this.applyState(initial);
    saveActiveRoom(this.roomCode);
    this.connectTransport();
  }

  joinRoom(roomCode: string, mode: TransportMode): void {
    this.leaveRoom(false);
    this.roomCode = roomCode.toUpperCase();
    this.mode = mode;
    this.isCreating = false;
    this.receivedRetainedState = false;

    const cachedState = loadRoomSnapshot(this.roomCode);
    const cachedHand = loadHand(this.roomCode);
    const cachedDraft = loadDraftPool(this.roomCode);
    const cachedSecrets = loadHostSecrets(this.roomCode);
    this.myHand = cachedHand;
    this.myDraftPool = cachedDraft;
    this.hostSecrets = cachedSecrets;
    if (cachedState) {
      this.state = cachedState;
      this.events.onState(cachedState);
    }
    this.events.onHand(cachedHand);
    this.events.onDraftPool(cachedDraft);
    saveActiveRoom(this.roomCode);
    this.connectTransport();
  }

  leaveRoom(clearActive = true): void {
    this.stopLoops();
    if (this.roomCode && this.state) {
      this.publishPresence(false);
      this.dispatchAction({ type: 'leave', playerId: this.playerId });
    }
    if (this.mqtt) {
      this.mqtt.disconnect();
      this.mqtt = null;
    }
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
    if (clearActive) {
      saveActiveRoom(null);
    }
    this.roomCode = null;
    this.state = null;
    this.myHand = [];
    this.myDraftPool = [];
    this.events.onState(null);
    this.events.onHand([]);
    this.events.onDraftPool([]);
    this.events.onConnection('disconnected');
  }

  reconnectNow(): void {
    if (!this.roomCode) return;
    if (this.mode === 'mqtt' && this.mqtt) {
      this.mqtt.reconnectNow();
    } else if (this.mode === 'local') {
      this.publishPresence(true);
      this.sendJoinAndHandRequest();
    }
  }

  updateSettings(patch: Partial<RoomSettings>): void {
    this.dispatchAction({ type: 'update_settings', playerId: this.playerId, settings: patch });
  }

  syncAvailablePacks(): void {
    if (!this.isHost()) return;
    this.dispatchAction({
      type: 'sync_packs',
      playerId: this.playerId,
      packs: summarizePacks(this.packsProvider()),
    });
  }

  startGame(): void {
    this.dispatchAction({ type: 'start_game', playerId: this.playerId });
  }

  submitDraft(cards: WhiteCard[]): void {
    this.myHand = cards;
    this.myDraftPool = [];
    if (this.roomCode) {
      saveHand(this.roomCode, cards);
      saveDraftPool(this.roomCode, []);
    }
    this.events.onHand(cards);
    this.events.onDraftPool([]);
    this.dispatchAction({ type: 'submit_draft', playerId: this.playerId, cards });
  }

  submitCards(cards: WhiteCard[]): void {
    // Optimistically remove submitted cards from local hand; saved to disk so tab-switch keeps it synced.
    const submittedIds = new Set(cards.map((c) => c.id));
    this.myHand = this.myHand.filter((c) => !submittedIds.has(c.id));
    if (this.roomCode) saveHand(this.roomCode, this.myHand);
    this.events.onHand(this.myHand);
    this.dispatchAction({ type: 'submit_cards', playerId: this.playerId, cards });
  }

  revealSubmission(submissionId: string): void {
    this.dispatchAction({ type: 'reveal_submission', playerId: this.playerId, submissionId });
  }

  spotlightSubmission(submissionId: string): void {
    this.dispatchAction({ type: 'spotlight_submission', playerId: this.playerId, submissionId });
  }

  pickWinner(submissionId: string): void {
    this.dispatchAction({ type: 'pick_winner', playerId: this.playerId, submissionId });
  }

  nextRound(): void {
    this.dispatchAction({ type: 'next_round', playerId: this.playerId });
  }

  restartGame(): void {
    this.dispatchAction({ type: 'restart_game', playerId: this.playerId });
  }

  kickPlayer(targetPlayerId: string): void {
    this.dispatchAction({ type: 'kick_player', playerId: this.playerId, targetPlayerId });
  }

  forceAdvance(): void {
    this.dispatchAction({ type: 'force_advance', playerId: this.playerId });
  }

  sendChat(text: string): void {
    const clean = text.trim().slice(0, 240);
    if (!clean || !this.roomCode) return;
    const msg: ChatMessage = {
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      playerId: this.playerId,
      playerName: this.playerName,
      text: clean,
      ts: Date.now(),
    };
    this.publishJson(this.topic('chat'), msg);
    if (this.mode === 'local') {
      // BroadcastChannel doesn't echo back to sender.
      this.events.onChat(msg);
    }
  }

  sendReaction(emoji: string): void {
    if (!this.roomCode) return;
    const reaction: EmojiReaction = {
      id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      emoji,
      playerName: this.playerName,
      ts: Date.now(),
    };
    this.publishJson(this.topic('reaction'), reaction);
    if (this.mode === 'local') {
      this.events.onReaction(reaction);
    }
  }

  private topic(suffix: string): string {
    return `cah-v1/${this.roomCode}/${suffix}`;
  }

  private connectTransport(): void {
    if (!this.roomCode) return;
    this.lastHostSeenAt = Date.now();

    if (this.mode === 'local') {
      const ch = new BroadcastChannel(`cah-v1-local-${this.roomCode}`);
      ch.onmessage = (ev) => {
        const data = ev.data as { topic: string; payload: string; retain?: boolean };
        if (data?.topic && typeof data.payload === 'string') {
          this.handleIncoming(data.topic, data.payload, !!data.retain);
        }
      };
      this.bc = ch;
      this.events.onConnection('connected', 'local-tabs');
      this.onTransportConnected();
      return;
    }

    const brokers = this.customBrokerUrl
      ? [this.customBrokerUrl, ...DEFAULT_MQTT_BROKERS.filter((b) => b !== this.customBrokerUrl)]
      : DEFAULT_MQTT_BROKERS;

    const client = new MqttWsClient(brokers, {
      onStatus: (status, brokerUrl) => {
        this.events.onConnection(status, brokerUrl);
        if (status === 'connected') {
          this.onTransportConnected();
        }
      },
      onMessage: (topic, payload, retain) => {
        this.handleIncoming(topic, payload, retain);
      },
    });
    this.mqtt = client;

    const willPayload: PresenceMessage = {
      playerId: this.playerId,
      playerName: this.playerName,
      online: false,
      ts: Date.now(),
    };

    client.connect(
      {
        clientId: `caf-${this.roomCode}-${this.playerId}-${Math.random().toString(36).slice(2, 6)}`,
        keepAliveSeconds: 20,
        cleanSession: true,
        will: {
          topic: this.topic(`presence/${this.playerId}`),
          payload: JSON.stringify(willPayload),
          qos: 0,
          retain: false,
        },
      },
      [
        this.topic('state'),
        this.topic('action'),
        this.topic(`private/${this.playerId}`),
        this.topic('presence/+'),
        this.topic('chat'),
        this.topic('reaction'),
      ],
    );
  }

  private onTransportConnected(): void {
    this.lastHostSeenAt = Date.now();
    this.publishPresence(true);
    this.startLoops();

    if (this.isCreating && this.state) {
      this.isCreating = false;
      this.broadcastState(this.state);
      return;
    }

    // Request current state / join seat.
    this.sendJoinAndHandRequest();
    if (this.mode === 'local' && !this.isHost()) {
      this.publishJson(this.topic('action'), {
        type: 'join',
        playerId: this.playerId,
        playerName: this.playerName,
      } satisfies ClientAction);
    }
  }

  private sendJoinAndHandRequest(): void {
    this.dispatchAction({ type: 'join', playerId: this.playerId, playerName: this.playerName });
    if (this.state && this.state.phase !== 'lobby' && this.myHand.length === 0) {
      this.dispatchAction({ type: 'request_hand', playerId: this.playerId });
    }
  }

  private publishPresence(online: boolean): void {
    if (!this.roomCode) return;
    const msg: PresenceMessage = {
      playerId: this.playerId,
      playerName: this.playerName,
      online,
      ts: Date.now(),
      isHost: this.isHost(),
    };
    this.publishJson(this.topic(`presence/${this.playerId}`), msg);
  }

  private publishJson(topic: string, data: unknown, retain = false): boolean {
    const payload = JSON.stringify(data);
    if (this.mode === 'local') {
      this.bc?.postMessage({ topic, payload, retain });
      return true;
    }
    return this.mqtt?.publish(topic, payload, { retain, qos: 0 }) ?? false;
  }

  private broadcastState(state: RoomState): void {
    this.applyState(state);
    this.publishJson(this.topic('state'), state, true);
  }

  private applyState(state: RoomState): void {
    this.state = state;
    saveRoomSnapshot(state);
    if (state.hostId === this.playerId) {
      this.lastHostSeenAt = Date.now();
    }
    this.events.onState(state);
  }

  private sendHandToPlayer(playerId: string, roundNumber: number, cards: WhiteCard[]): void {
    this.hostSecrets.handsByPlayer[playerId] = cards;
    if (this.roomCode) saveHostSecrets(this.roomCode, this.hostSecrets);

    if (playerId === this.playerId) {
      this.myHand = cards;
      if (this.roomCode) saveHand(this.roomCode, cards);
      this.events.onHand(cards);
      return;
    }

    const msg: PrivateHandMessage = {
      type: 'hand',
      roomCode: this.roomCode ?? '',
      playerId,
      roundNumber,
      cards,
    };
    this.publishJson(this.topic(`private/${playerId}`), msg);
  }

  private sendDraftPoolToPlayer(playerId: string, cards: WhiteCard[]): void {
    this.hostSecrets.draftPoolsByPlayer[playerId] = cards;
    if (this.roomCode) saveHostSecrets(this.roomCode, this.hostSecrets);

    if (playerId === this.playerId) {
      this.myDraftPool = cards;
      if (this.roomCode) saveDraftPool(this.roomCode, cards);
      this.events.onDraftPool(cards);
      return;
    }

    const msg: PrivateDraftMessage = {
      type: 'draft_pool',
      roomCode: this.roomCode ?? '',
      playerId,
      cards,
    };
    this.publishJson(this.topic(`private/${playerId}`), msg);
  }

  private getAllHeldCardIds(): string[] {
    const ids: string[] = [];
    for (const cards of Object.values(this.hostSecrets.handsByPlayer)) {
      for (const c of cards) ids.push(c.id);
    }
    for (const cards of Object.values(this.hostSecrets.draftPoolsByPlayer)) {
      for (const c of cards) ids.push(c.id);
    }
    return ids;
  }

  private dealDraftPoolToPlayer(state: RoomState, playerId: string): RoomState {
    const existingPool = this.hostSecrets.draftPoolsByPlayer[playerId];
    if (existingPool && existingPool.length > 0) {
      this.sendDraftPoolToPlayer(playerId, existingPool);
      return state;
    }
    const poolSize = Math.max(state.settings.handSize + 4, state.settings.handSize * 2);
    const res = drawWhiteCards(
      this.packsProvider(),
      state.settings.selectedPackIds,
      state.usedWhiteIds,
      poolSize,
      Math.random,
      this.getAllHeldCardIds(),
    );
    this.sendDraftPoolToPlayer(playerId, res.drawn);
    return { ...state, usedWhiteIds: res.usedWhiteIds };
  }

  private finalizeUnfinishedDrafts(state: RoomState): RoomState {
    let next = state;
    for (const player of next.players) {
      const existingHand = this.hostSecrets.handsByPlayer[player.id] ?? [];
      if (player.hasDrafted || existingHand.length > 0) continue;
      const pool = this.hostSecrets.draftPoolsByPlayer[player.id] ?? [];
      if (pool.length === 0) continue;
      const chosen = pool.slice(0, next.settings.handSize);
      const chosenIds = chosen.map((c) => c.id);
      const poolIds = pool.map((c) => c.id);
      delete this.hostSecrets.draftPoolsByPlayer[player.id];
      this.sendHandToPlayer(player.id, next.roundNumber, chosen);
      next = completePlayerDraft(next, player.id, chosenIds, poolIds).state;
    }
    if (this.roomCode) saveHostSecrets(this.roomCode, this.hostSecrets);
    return next;
  }

  private refillAllHands(state: RoomState): RoomState {
    const packs = this.packsProvider();
    let usedWhiteIds = [...state.usedWhiteIds];
    const targetSize = state.settings.handSize;

    for (const player of state.players) {
      const existing = this.hostSecrets.handsByPlayer[player.id] ?? [];
      const needed = Math.max(0, targetSize - existing.length);
      let nextHand = existing;
      if (needed > 0) {
        const res = drawWhiteCards(
          packs,
          state.settings.selectedPackIds,
          usedWhiteIds,
          needed,
          Math.random,
          this.getAllHeldCardIds(),
        );
        usedWhiteIds = res.usedWhiteIds;
        nextHand = [...existing, ...res.drawn];
      }
      this.sendHandToPlayer(player.id, state.roundNumber, nextHand);
    }

    return { ...state, usedWhiteIds };
  }

  private dispatchAction(action: ClientAction): void {
    if (this.isHost()) {
      this.handleHostAction(action);
      return;
    }
    this.publishJson(this.topic('action'), action);
  }

  private handleIncoming(topic: string, payload: string, retain: boolean): void {
    if (!this.roomCode) return;
    let data: unknown;
    try {
      data = JSON.parse(payload);
    } catch {
      return;
    }

    if (topic === this.topic('state')) {
      const incoming = data as RoomState;
      if (!incoming || incoming.roomCode !== this.roomCode) return;
      this.receivedRetainedState = true;
      if (incoming.hostId !== this.playerId) {
        this.lastHostSeenAt = Date.now();
      }
      // Accept newer version, or retained snapshot when we have nothing yet.
      if (!this.state || incoming.version >= this.state.version || (retain && this.state.version <= 1)) {
        const wasInRoom = this.state?.players.some((p) => p.id === this.playerId) ?? false;
        const stillInRoom = incoming.players.some((p) => p.id === this.playerId);
        this.applyState(incoming);
        if (wasInRoom && !stillInRoom && incoming.version > 1) {
          this.events.onKicked();
          return;
        }
        if (!stillInRoom && !retain) {
          this.publishJson(this.topic('action'), {
            type: 'join',
            playerId: this.playerId,
            playerName: this.playerName,
          } satisfies ClientAction);
        }
      }
      return;
    }

    if (topic === this.topic(`private/${this.playerId}`)) {
      const msg = data as PrivatePlayerMessage;
      if (msg?.type === 'hand' && Array.isArray(msg.cards)) {
        this.myHand = msg.cards;
        saveHand(this.roomCode, msg.cards);
        this.events.onHand(msg.cards);
      } else if (msg?.type === 'draft_pool' && Array.isArray(msg.cards)) {
        this.myDraftPool = msg.cards;
        saveDraftPool(this.roomCode, msg.cards);
        this.events.onDraftPool(msg.cards);
      }
      return;
    }

    if (topic === this.topic('chat')) {
      const msg = data as ChatMessage;
      if (msg?.text && msg.playerName) {
        this.events.onChat(msg);
      }
      return;
    }

    if (topic === this.topic('reaction')) {
      const reaction = data as EmojiReaction;
      if (reaction?.emoji) {
        this.events.onReaction(reaction);
      }
      return;
    }

    if (topic.startsWith(this.topic('presence/'))) {
      const p = data as PresenceMessage;
      if (!p?.playerId) return;
      if (this.state && p.playerId === this.state.hostId && p.online) {
        this.lastHostSeenAt = Date.now();
      }
      if (this.isHost() && this.state && p.playerId !== this.playerId) {
        const updated = setPlayerOnline(this.state, p.playerId, p.online, Date.now());
        if (updated !== this.state) {
          this.broadcastState(updated);
        }
      }
      return;
    }

    if (topic === this.topic('action') && this.isHost()) {
      this.handleHostAction(data as ClientAction);
    }
  }

  private handleHostAction(action: ClientAction): void {
    if (!this.state || !this.roomCode) return;
    const packs = this.packsProvider();
    let next: RoomState = this.state;

    switch (action.type) {
      case 'join': {
        const res = addOrReconnectPlayer(next, action.playerId, action.playerName);
        next = res.state;
        const playerObj = next.players.find((p) => p.id === action.playerId);
        if (next.phase === 'drafting' && playerObj && !playerObj.hasDrafted) {
          next = this.dealDraftPoolToPlayer(next, action.playerId);
        } else if (next.phase !== 'lobby' && next.phase !== 'game_over') {
          const existing = this.hostSecrets.handsByPlayer[action.playerId];
          if (existing && existing.length > 0) {
            this.sendHandToPlayer(action.playerId, next.roundNumber, existing);
          } else if (playerObj && !playerObj.hasDrafted) {
            // Give late joiners a draft pool to pick their starting hand before next round.
            next = this.dealDraftPoolToPlayer(next, action.playerId);
          } else {
            next = this.refillAllHands(next);
          }
        }
        this.broadcastState(next);
        return;
      }

      case 'request_hand': {
        const playerObj = next.players.find((p) => p.id === action.playerId);
        if (next.phase === 'drafting' && playerObj && !playerObj.hasDrafted) {
          next = this.dealDraftPoolToPlayer(next, action.playerId);
          this.broadcastState(next);
        } else if (next.phase !== 'lobby' && next.phase !== 'game_over') {
          const existing = this.hostSecrets.handsByPlayer[action.playerId] ?? [];
          if (existing.length > 0) {
            this.sendHandToPlayer(action.playerId, next.roundNumber, existing);
          } else if (playerObj && !playerObj.hasDrafted) {
            next = this.dealDraftPoolToPlayer(next, action.playerId);
            this.broadcastState(next);
          } else {
            next = this.refillAllHands(next);
            this.broadcastState(next);
          }
        }
        return;
      }

      case 'update_settings': {
        if (action.playerId !== next.hostId) return;
        next = updateSettings(next, action.settings);
        this.broadcastState(next);
        return;
      }

      case 'sync_packs': {
        if (action.playerId !== next.hostId) return;
        next = { ...next, version: next.version + 1, availablePacks: action.packs, updatedAt: Date.now() };
        this.broadcastState(next);
        return;
      }

      case 'start_game': {
        if (action.playerId !== next.hostId) return;
        if (next.players.length < 2) return;
        this.hostSecrets = { submissionOwners: {}, handsByPlayer: {}, draftPoolsByPlayer: {} };
        next = startGame(next, packs);
        for (const player of next.players) {
          next = this.dealDraftPoolToPlayer(next, player.id);
        }
        this.broadcastState(next);
        return;
      }

      case 'submit_draft': {
        const player = next.players.find((p) => p.id === action.playerId);
        if (!player || player.hasDrafted) return;
        if (action.cards.length !== next.settings.handSize) return;
        const pool = this.hostSecrets.draftPoolsByPlayer[action.playerId] ?? action.cards;
        delete this.hostSecrets.draftPoolsByPlayer[action.playerId];
        this.sendHandToPlayer(action.playerId, next.roundNumber, action.cards);
        const draftRes = completePlayerDraft(
          next,
          action.playerId,
          action.cards.map((c) => c.id),
          pool.map((c) => c.id),
        );
        next = draftRes.state;
        if (draftRes.allReady) {
          next = startNextRound(next, packs);
          next = this.refillAllHands(next);
        }
        this.broadcastState(next);
        return;
      }

      case 'submit_cards': {
        const res = submitCards(next, action.playerId, action.cards, this.hostSecrets.submissionOwners);
        if (!res.accepted) return;
        this.hostSecrets.submissionOwners = res.ownerMap;
        const playedIds = new Set(action.cards.map((c) => c.id));
        const prevHand = this.hostSecrets.handsByPlayer[action.playerId] ?? [];
        this.hostSecrets.handsByPlayer[action.playerId] = prevHand.filter((c) => !playedIds.has(c.id));
        saveHostSecrets(this.roomCode, this.hostSecrets);
        this.broadcastState(res.state);
        return;
      }

      case 'reveal_submission':
      case 'spotlight_submission': {
        if (action.playerId !== next.czarId && action.playerId !== next.hostId) return;
        next = revealSubmission(next, action.submissionId);
        this.broadcastState(next);
        return;
      }

      case 'pick_winner': {
        if (action.playerId !== next.czarId && action.playerId !== next.hostId) return;
        next = pickWinner(next, action.submissionId, this.hostSecrets.submissionOwners);
        saveHostSecrets(this.roomCode, this.hostSecrets);
        this.broadcastState(next);
        return;
      }

      case 'next_round': {
        if (action.playerId !== next.hostId && action.playerId !== next.czarId) return;
        if (next.phase !== 'round_end') return;
        this.hostSecrets.submissionOwners = {};
        next = this.finalizeUnfinishedDrafts(next);
        next = startNextRound(next, packs);
        next = this.refillAllHands(next);
        this.broadcastState(next);
        return;
      }

      case 'restart_game': {
        if (action.playerId !== next.hostId) return;
        this.hostSecrets = { submissionOwners: {}, handsByPlayer: {}, draftPoolsByPlayer: {} };
        saveHostSecrets(this.roomCode, this.hostSecrets);
        this.myDraftPool = [];
        saveDraftPool(this.roomCode, []);
        this.events.onDraftPool([]);
        next = restartGame(next);
        this.broadcastState(next);
        return;
      }

      case 'kick_player': {
        if (action.playerId !== next.hostId) return;
        next = kickPlayer(next, action.targetPlayerId, packs);
        delete this.hostSecrets.handsByPlayer[action.targetPlayerId];
        delete this.hostSecrets.draftPoolsByPlayer[action.targetPlayerId];
        saveHostSecrets(this.roomCode, this.hostSecrets);
        this.broadcastState(next);
        return;
      }

      case 'force_advance': {
        if (action.playerId !== next.hostId) return;
        const prevPhase = next.phase;
        if (prevPhase === 'drafting') {
          next = this.finalizeUnfinishedDrafts(next);
          next = startNextRound({ ...next, roundEndsAt: null }, packs);
          next = this.refillAllHands(next);
        } else {
          next = forceAdvanceRound(next, packs);
          if (prevPhase === 'judging' || prevPhase === 'round_end') {
            next = this.finalizeUnfinishedDrafts(next);
            this.hostSecrets.submissionOwners = {};
            next = this.refillAllHands(next);
          }
        }
        this.broadcastState(next);
        return;
      }

      case 'leave': {
        next = setPlayerOnline(next, action.playerId, false);
        this.broadcastState(next);
        return;
      }
    }
  }

  private startLoops(): void {
    this.stopLoops();

    this.heartbeatTimer = window.setInterval(() => {
      this.publishPresence(true);
      if (this.isHost() && this.state) {
        if (this.state.phase === 'drafting' && this.state.roundEndsAt && Date.now() >= this.state.roundEndsAt) {
          let finalized = this.finalizeUnfinishedDrafts(this.state);
          finalized = startNextRound({ ...finalized, roundEndsAt: null }, this.packsProvider());
          finalized = this.refillAllHands(finalized);
          this.broadcastState(finalized);
          return;
        }
        const expired = handleTimerExpiry(this.state, this.packsProvider());
        if (expired !== this.state) {
          this.broadcastState(expired);
        }
      }
    }, HEARTBEAT_MS);

    this.watchdogTimer = window.setInterval(() => {
      if (!this.state || this.isHost()) return;
      const silentMs = Date.now() - this.lastHostSeenAt;
      if (silentMs < HOST_TIMEOUT_MS) return;

      // Mark old host offline and check if we should deterministically take over.
      const marked = setPlayerOnline(this.state, this.state.hostId, false);
      const promoted = promoteNewHost(marked);
      if (promoted.hostId === this.playerId) {
        this.events.onNotice('Host went away — you are now the host.');
        this.lastHostSeenAt = Date.now();
        if (this.roomCode) {
          this.hostSecrets = loadHostSecrets(this.roomCode);
          if (this.myHand.length > 0) {
            this.hostSecrets.handsByPlayer[this.playerId] = this.myHand;
          }
        }
        this.broadcastState(promoted);
      } else {
        this.lastHostSeenAt = Date.now() - HOST_TIMEOUT_MS / 2;
      }
    }, 1500);

    // If joining a brand new room code that has no retained state yet, let the user know.
    if (!this.isCreating) {
      window.setTimeout(() => {
        if (!this.state && !this.receivedRetainedState) {
          this.events.onNotice('Waiting for host state… check the room code if this takes too long.');
        }
      }, 4000);
    }
  }

  private stopLoops(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private handleVisibility = (): void => {
    if (document.visibilityState === 'visible') {
      this.handleWake();
    } else if (this.roomCode && this.state) {
      // Save latest snapshot before iOS potentially suspends/kills the tab.
      saveRoomSnapshot(this.state);
      saveHand(this.roomCode, this.myHand);
      if (this.isHost()) saveHostSecrets(this.roomCode, this.hostSecrets);
    }
  };

  private handleWake = (): void => {
    if (!this.roomCode) return;
    if (this.mode === 'mqtt' && this.mqtt && this.mqtt.getStatus() !== 'connected') {
      this.mqtt.reconnectNow();
    } else {
      this.publishPresence(true);
      this.sendJoinAndHandRequest();
    }
  };

  private handlePageHide = (): void => {
    if (this.roomCode && this.state) {
      saveRoomSnapshot(this.state);
      saveHand(this.roomCode, this.myHand);
      if (this.isHost()) saveHostSecrets(this.roomCode, this.hostSecrets);
      this.publishPresence(false);
    }
  };
}
