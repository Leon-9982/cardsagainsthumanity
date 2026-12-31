import { sfx } from './audio/sfx';
import { DEFAULT_PACKS } from './data/defaultDecks';
import { parseCardPacksJson } from './data/importer';
import type { BlackCard, CardPack, WhiteCard } from './data/types';
import { generateRoomCode } from './game/engine';
import {
  clearRoomCache,
  getOrCreatePlayerId,
  loadActiveRoom,
  loadAvatarId,
  loadCustomBrokerUrl,
  loadCustomPacks,
  loadPlayerName,
  saveAvatarId,
  saveCustomBrokerUrl,
  saveCustomPacks,
  savePlayerName,
} from './game/storage';
import {
  REACTION_EMOJIS,
  type ChatMessage,
  type EmojiReaction,
  type RoomState,
} from './game/types';
import type { MqttStatus } from './net/mqttClient';
import { RoomClient, type TransportMode } from './net/roomClient';
import './style.css';
import { AVATARS, renderAvatarSvg, renderPovHandSvg } from './ui/avatars';
import { renderQrSvg } from './ui/qr';

const appEl = document.getElementById('app')!;

const params = new URLSearchParams(window.location.search);
const urlRoom = (params.get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
const urlLocal = params.get('local') === '1';

const playerId = getOrCreatePlayerId();
let playerName = loadPlayerName();
let playerAvatarId = loadAvatarId();
let customPacks: CardPack[] = loadCustomPacks();
let customBrokerUrl = loadCustomBrokerUrl();
let transportMode: TransportMode = urlLocal ? 'local' : 'mqtt';
let showAdvanced = urlLocal;

let roomState: RoomState | null = null;
let myHand: WhiteCard[] = [];
let selectedCardIds: string[] = [];
let handFocusIndex = 0;
let lastRoundNumber = 0;
let lastPhase: RoomState['phase'] | null = null;
let connStatus: MqttStatus = 'disconnected';
let connBroker = '';

let chatMessages: ChatMessage[] = [];
let unreadChat = 0;
let activeDrawer: 'none' | 'scores' | 'chat' | 'host' = 'none';
let toastText: string | null = null;
let toastTimer: number | null = null;
let qrCodeUrl = '';
let qrSvg = '';
let joinCodeInput = urlRoom;
let pendingNotice: string | null = null;
let lastWinnerPlayedForRound = 0;
let prevRevealedIds = new Set<string>();
let prevSubmittedPlayerIds = new Set<string>();
let throwingPlayerIds = new Set<string>();
let seenHandCardIds = new Set<string>();
let drawerJustOpened = false;
let tickSecondPlayed = -1;
let swipeStartX: number | null = null;
let swipeStartY: number | null = null;

function getAllPacks(): CardPack[] {
  return [...DEFAULT_PACKS, ...customPacks];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(text: string): void {
  toastText = text;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastText = null;
    renderToast();
  }, 2800);
  renderToast();
}

function renderToast(): void {
  let el = document.querySelector('.toast') as HTMLElement | null;
  if (!toastText) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = toastText;
}

const reactionLayer = document.createElement('div');
reactionLayer.className = 'reaction-layer';
document.body.appendChild(reactionLayer);

const fxLayer = document.createElement('div');
fxLayer.className = 'fx-layer';
document.body.appendChild(fxLayer);

function spawnFlyingCard(fromRect: DOMRect, toRect: DOMRect, durationMs = 520, rotateEnd = 6): void {
  const card = document.createElement('div');
  card.className = 'flying-card';
  const startX = fromRect.left + fromRect.width / 2 - 33;
  const startY = fromRect.top + fromRect.height / 2 - 45;
  const endX = toRect.left + toRect.width / 2 - 33;
  const endY = toRect.top + toRect.height / 2 - 45;

  card.style.left = `${startX}px`;
  card.style.top = `${startY}px`;
  fxLayer.appendChild(card);

  const dx = endX - startX;
  const dy = endY - startY;
  const anim = card.animate(
    [
      { transform: 'translate3d(0, 0, 0) scale(0.85) rotate(-8deg)', opacity: 0.95 },
      {
        transform: `translate3d(${dx * 0.55}px, ${dy * 0.45 - 32}px, 0) scale(1.05) rotate(${rotateEnd * 0.4}deg)`,
        opacity: 1,
      },
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.95) rotate(${rotateEnd}deg)`, opacity: 0.9 },
    ],
    {
      duration: durationMs,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    },
  );
  anim.onfinish = () => card.remove();
  window.setTimeout(() => card.remove(), durationMs + 120);
}

function animateOpponentThrow(oppPlayerId: string): void {
  const seatEl = document.querySelector(`[data-seat-id="${CSS.escape(oppPlayerId)}"]`);
  const pileEl = document.querySelector('.center-pile-zone');
  if (seatEl && pileEl) {
    const fromRect = seatEl.getBoundingClientRect();
    const toRect = pileEl.getBoundingClientRect();
    spawnFlyingCard(fromRect, toRect, 560, (Math.random() - 0.5) * 20);
    sfx.playCardSubmit();
  }
}

function animateDrawFromSpareDeck(count: number): void {
  const deckEl = document.querySelector('.white-deck');
  if (!deckEl) return;
  const fromRect = deckEl.getBoundingClientRect();
  const toRect = new DOMRect(window.innerWidth / 2 - 40, window.innerHeight - 170, 80, 100);
  const capped = Math.min(count, 4);
  for (let i = 0; i < capped; i++) {
    window.setTimeout(() => {
      spawnFlyingCard(fromRect, toRect, 480, (i - 1.5) * 6);
      sfx.playCardFlip();
    }, i * 110);
  }
}

function animateSelfPlayToPile(): void {
  const pileEl = document.querySelector('.center-pile-zone');
  if (!pileEl) return;
  const fromRect = new DOMRect(window.innerWidth / 2 - 40, window.innerHeight - 180, 80, 100);
  const toRect = pileEl.getBoundingClientRect();
  spawnFlyingCard(fromRect, toRect, 460, (Math.random() - 0.5) * 14);
}

function spawnFloatingReaction(r: EmojiReaction): void {
  sfx.playReaction();
  const node = document.createElement('div');
  node.className = 'floating-emoji';
  const left = 10 + Math.random() * 80;
  node.style.left = `${left}%`;
  node.innerHTML = `<span>${escapeHtml(r.emoji)}</span><small>${escapeHtml(r.playerName)}</small>`;
  reactionLayer.appendChild(node);
  window.setTimeout(() => node.remove(), 2300);
}

const client = new RoomClient(playerId, playerName || 'Player', getAllPacks, {
  onState: (next) => {
    const prev = roomState;
    const newlySubmittedOpponents: string[] = [];

    if (next && prev && next.roundNumber === prev.roundNumber && next.phase !== 'lobby') {
      for (const p of next.players) {
        if (
          p.id !== playerId &&
          p.hasSubmitted &&
          !prevSubmittedPlayerIds.has(p.id)
        ) {
          newlySubmittedOpponents.push(p.id);
        }
      }
    }

    roomState = next;
    if (!next) {
      selectedCardIds = [];
      handFocusIndex = 0;
      lastRoundNumber = 0;
      lastPhase = null;
      prevRevealedIds.clear();
      prevSubmittedPlayerIds.clear();
      throwingPlayerIds.clear();
      seenHandCardIds.clear();
      render();
      return;
    }

    if (next.roundNumber !== lastRoundNumber) {
      lastRoundNumber = next.roundNumber;
      selectedCardIds = [];
      handFocusIndex = 0;
      prevRevealedIds.clear();
      prevSubmittedPlayerIds.clear();
      tickSecondPlayed = -1;
    }

    // Track submitted player IDs for one-shot opponent throw animations.
    const currentSubmitted = new Set(
      next.players.filter((p) => p.hasSubmitted).map((p) => p.id),
    );
    prevSubmittedPlayerIds = currentSubmitted;

    for (const oppId of newlySubmittedOpponents) {
      throwingPlayerIds.add(oppId);
      window.setTimeout(() => {
        throwingPlayerIds.delete(oppId);
        const fig = document.querySelector(`[data-seat-id="${CSS.escape(oppId)}"] .avatar-fig`);
        fig?.classList.remove('throwing');
      }, 620);
    }

    // Play flip sound when a new submission is revealed.
    if (next.phase === 'judging') {
      const nowRevealed = new Set(
        next.submissions.filter((s) => s.revealed).map((s) => s.submissionId),
      );
      let anyNew = false;
      for (const id of nowRevealed) {
        if (!prevRevealedIds.has(id)) {
          anyNew = true;
          break;
        }
      }
      if (anyNew) {
        sfx.playCardFlip();
      }
      prevRevealedIds = nowRevealed;
    }

    if (
      (next.phase === 'round_end' || next.phase === 'game_over') &&
      next.roundNumber !== lastWinnerPlayedForRound
    ) {
      if (prev && prev.phase === 'judging') {
        lastWinnerPlayedForRound = next.roundNumber;
        sfx.playWinner();
      }
    }

    lastPhase = next.phase;

    // Update invite QR code when room code changes.
    const invite = buildInviteUrl(next.roomCode);
    if (invite !== qrCodeUrl) {
      qrCodeUrl = invite;
      qrSvg = '';
      void renderQrSvg(invite).then((svg) => {
        qrSvg = svg;
        const box = document.querySelector('.qr-box');
        if (box && svg) box.innerHTML = svg;
      });
    }

    render();

    // Fire opponent card-throw animations after painting the table.
    if (newlySubmittedOpponents.length > 0) {
      requestAnimationFrame(() => {
        for (const oppId of newlySubmittedOpponents) {
          animateOpponentThrow(oppId);
        }
      });
    }
  },
  onHand: (cards) => {
    const newCount = cards.filter((c) => !seenHandCardIds.has(c.id)).length;
    myHand = cards;
    const validIds = new Set(cards.map((c) => c.id));
    selectedCardIds = selectedCardIds.filter((id) => validIds.has(id));
    if (handFocusIndex >= myHand.length) {
      handFocusIndex = Math.max(0, myHand.length - 1);
    }
    render();
    if (newCount > 0 && roomState?.phase === 'picking') {
      requestAnimationFrame(() => animateDrawFromSpareDeck(newCount));
    }
  },
  onConnection: (status, brokerUrl) => {
    connStatus = status;
    connBroker = brokerUrl ?? '';
    updateConnectionIndicator();
  },
  onChat: (msg) => {
    chatMessages = [...chatMessages.slice(-80), msg];
    if (activeDrawer !== 'chat' && msg.playerId !== playerId) {
      unreadChat++;
    }
    if (activeDrawer === 'chat') {
      render();
      const body = document.querySelector('.chat-scroll');
      if (body) body.scrollTop = body.scrollHeight;
    } else {
      updateChatBadge();
    }
  },
  onReaction: (reaction) => {
    spawnFloatingReaction(reaction);
  },
  onKicked: () => {
    const code = client.getRoomCode();
    if (code) clearRoomCache(code);
    client.leaveRoom(true);
    activeDrawer = 'none';
    showToast('You were removed from the room.');
    render();
  },
  onNotice: (text) => {
    pendingNotice = text;
    showToast(text);
  },
});

client.setCustomBrokerUrl(customBrokerUrl);
client.setAvatarId(playerAvatarId);

function buildInviteUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('room', roomCode);
  if (transportMode === 'local') url.searchParams.set('local', '1');
  return url.toString();
}

function updateConnectionIndicator(): void {
  const dot = document.querySelector('.conn-dot');
  if (dot) {
    dot.className = `conn-dot ${connStatus}`;
    dot.setAttribute('title', connStatus === 'connected' ? `Connected (${connBroker})` : connStatus);
  }
}

function updateChatBadge(): void {
  const btn = document.querySelector('[data-action="open-chat"]');
  if (!btn) return;
  let badge = btn.querySelector('.badge-count') as HTMLElement | null;
  if (unreadChat > 0) {
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'badge-count';
      btn.appendChild(badge);
    }
    badge.textContent = unreadChat > 9 ? '9+' : String(unreadChat);
  } else {
    badge?.remove();
  }
}

// Unlock iOS WebKit audio on first interaction.
window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
window.addEventListener('touchstart', () => sfx.unlock(), { once: true });

// Keyboard navigation for PC hand carousel.
window.addEventListener('keydown', (ev) => {
  if (!roomState || roomState.phase !== 'picking' || activeDrawer !== 'none') return;
  const tag = (ev.target as HTMLElement)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (ev.key === 'ArrowLeft') {
    ev.preventDefault();
    stepHandFocus(-1);
  } else if (ev.key === 'ArrowRight') {
    ev.preventDefault();
    stepHandFocus(1);
  }
});

// Round countdown timer updater (no full re-render per second).
window.setInterval(() => {
  if (!roomState || roomState.phase !== 'picking' || !roomState.roundEndsAt) return;
  const remaining = Math.max(0, Math.ceil((roomState.roundEndsAt - Date.now()) / 1000));
  const pill = document.querySelector('.timer-pill');
  if (pill) {
    pill.textContent = `${remaining}s`;
    pill.classList.toggle('urgent', remaining <= 10);
  }
  if (remaining > 0 && remaining <= 5 && remaining !== tickSecondPlayed) {
    tickSecondPlayed = remaining;
    sfx.playTick();
  }
}, 250);

function ensurePlayerName(): string | null {
  const input = document.getElementById('name-input') as HTMLInputElement | null;
  const val = (input?.value ?? playerName).trim().slice(0, 20);
  if (!val) {
    showToast('Enter your name first.');
    input?.focus();
    return null;
  }
  playerName = val;
  savePlayerName(val);
  client.setPlayerName(val);
  return val;
}

function formatBlackCardHtml(card: BlackCard, selected: WhiteCard[]): string {
  let idx = 0;
  const escaped = escapeHtml(card.text);
  return escaped.replace(/_/g, () => {
    const picked = selected[idx++];
    if (picked) {
      const clean = picked.text.replace(/\.$/, '');
      return `<span class="blank-slot">${escapeHtml(clean)}</span>`;
    }
    return '<span class="blank-slot">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>';
  });
}

function getSelectedWhiteCards(): WhiteCard[] {
  return selectedCardIds
    .map((id) => myHand.find((c) => c.id === id))
    .filter((c): c is WhiteCard => !!c);
}

function countRemainingCards(state: RoomState): { whiteLeft: number; blackLeft: number } {
  const selectedSet = new Set(state.settings.selectedPackIds);
  const activePacks = state.availablePacks.filter((p) => selectedSet.has(p.id));
  const totalWhite = activePacks.reduce((s, p) => s + p.whiteCount, 0);
  const totalBlack = activePacks.reduce((s, p) => s + p.blackCount, 0);
  return {
    whiteLeft: Math.max(0, totalWhite - state.usedWhiteIds.length),
    blackLeft: Math.max(0, totalBlack - state.usedBlackIds.length),
  };
}

function renderHome(): string {
  const activeRoom = loadActiveRoom();
  return `
    <div class="home-wrap">
      <div class="brand-card">
        <h1 class="brand-title">Cards<br/>Against<br/>Humanity</h1>
        <p class="brand-sub">18+ Private Party Edition · iOS &amp; Android ready</p>
      </div>

      ${
        activeRoom
          ? `
        <div class="resume-banner">
          <div>
            <strong>Resume Room ${escapeHtml(activeRoom)}</strong>
            <small>Your seat &amp; hand are saved on this device.</small>
          </div>
          <div class="row">
            <button class="btn btn-primary btn-sm" data-action="resume-room" data-code="${escapeHtml(activeRoom)}">Rejoin</button>
            <button class="btn btn-ghost btn-sm" data-action="dismiss-resume" title="Forget saved room">✕</button>
          </div>
        </div>
      `
          : ''
      }

      <div class="panel">
        <div class="panel-label">Choose Your Avatar</div>
        <div class="avatar-picker-grid">
          ${AVATARS.map(
            (a) => `
            <button class="avatar-option ${playerAvatarId === a.id ? 'selected' : ''}" data-action="pick-avatar" data-avatar-id="${a.id}" type="button">
              ${renderAvatarSvg(a.id, { size: 54 })}
              <span>${escapeHtml(a.label)}</span>
            </button>
          `,
          ).join('')}
        </div>
      </div>

      <div class="panel">
        <div class="panel-label">Your Name</div>
        <input id="name-input" class="input" type="text" maxlength="20" placeholder="Enter nickname..." value="${escapeHtml(playerName)}" autocomplete="nickname" />
        <button class="btn btn-primary" data-action="create-room">Create New Room</button>
      </div>

      <div class="panel">
        <div class="panel-label">Join With Room Code</div>
        <div class="row">
          <input id="join-code-input" class="input input-code grow" type="text" maxlength="4" placeholder="ABCD" value="${escapeHtml(joinCodeInput)}" autocapitalize="characters" autocomplete="off" />
          <button class="btn btn-primary" data-action="join-room">Join</button>
        </div>
      </div>

      <div class="panel">
        <button class="advanced-toggle" data-action="toggle-advanced">
          ${showAdvanced ? '▾' : '▸'} Network &amp; Testing Settings
        </button>
        ${
          showAdvanced
            ? `
          <div class="setting-row">
            <span>Transport</span>
            <select id="transport-select" class="select">
              <option value="mqtt" ${transportMode === 'mqtt' ? 'selected' : ''}>Online (MQTT WSS)</option>
              <option value="local" ${transportMode === 'local' ? 'selected' : ''}>Local Tabs (Offline Test)</option>
            </select>
          </div>
          <div>
            <div class="panel-label" style="margin-bottom:6px">Custom WSS Broker (Optional)</div>
            <input id="broker-input" class="input" type="url" placeholder="wss://broker.emqx.io:8084/mqtt" value="${escapeHtml(customBrokerUrl)}" />
            <p class="hint" style="margin-top:6px">Leave blank to use automatic failover across public TLS WebSocket brokers (works on 4G/5G &amp; Brave Shields).</p>
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;
}

function renderHeader(state: RoomState): string {
  const remaining =
    state.phase === 'picking' && state.roundEndsAt
      ? Math.max(0, Math.ceil((state.roundEndsAt - Date.now()) / 1000))
      : null;
  const isHost = state.hostId === playerId;
  return `
    <header class="topbar">
      <div class="topbar-left">
        <button class="room-pill" data-action="reconnect" title="Tap to reconnect">
          <span class="conn-dot ${connStatus}"></span>
          &nbsp;${escapeHtml(state.roomCode)}
        </button>
        ${state.roundNumber > 0 ? `<span class="round-pill">R${state.roundNumber}</span>` : ''}
        ${
          remaining !== null
            ? `<span class="timer-pill ${remaining <= 10 ? 'urgent' : ''}">${remaining}s</span>`
            : ''
        }
      </div>
      <div class="topbar-right">
        <button class="btn-icon" data-action="open-scores" title="Scoreboard">🏆</button>
        <button class="btn-icon" data-action="open-chat" title="Chat">
          💬
          ${unreadChat > 0 ? `<span class="badge-count">${unreadChat > 9 ? '9+' : unreadChat}</span>` : ''}
        </button>
        <button class="btn-icon" data-action="toggle-mute" title="Toggle Sound">${sfx.isMuted() ? '🔇' : '🔊'}</button>
        ${isHost ? `<button class="btn-icon" data-action="open-host" title="Host Controls">⚙️</button>` : ''}
        <button class="btn-icon" data-action="leave-room" title="Leave Room">↩</button>
      </div>
    </header>
  `;
}

function renderLobby(state: RoomState): string {
  const isHost = state.hostId === playerId;
  const selectedSet = new Set(state.settings.selectedPackIds);
  const canStart = isHost && state.players.length >= 2;
  const activePacks = state.availablePacks.filter((p) => selectedSet.has(p.id));
  const totalBlack = activePacks.reduce((sum, p) => sum + p.blackCount, 0);
  const totalWhite = activePacks.reduce((sum, p) => sum + p.whiteCount, 0);

  return `
    <main class="lobby-grid">
      <section class="panel">
        <div class="panel-label">Room Code</div>
        <div class="code-display">${escapeHtml(state.roomCode)}</div>
        <div class="qr-box">${qrSvg || '<small style="color:#555">Generating QR…</small>'}</div>
        <button class="btn btn-primary" data-action="copy-invite">Copy Invite Link</button>
        <p class="hint" style="text-align:center">Friends can scan the QR code or open the link on iOS, Android, or desktop.</p>
      </section>

      <div style="display:flex;flex-direction:column;gap:14px">
        <section class="panel">
          <div class="row" style="justify-content:space-between">
            <span class="panel-label">Players (${state.players.length})</span>
            ${transportMode === 'local' ? '<span class="tag">Local Test</span>' : ''}
          </div>
          <div class="player-list">
            ${state.players
              .map(
                (p) => `
              <div class="player-row">
                <div class="player-meta">
                  <span class="mini-avatar">${renderAvatarSvg(p.avatarId, { size: 28, isAway: !p.online })}</span>
                  <span class="conn-dot ${p.online ? 'connected' : 'disconnected'}"></span>
                  <span class="player-name">${escapeHtml(p.name)}${p.id === playerId ? ' (You)' : ''}</span>
                  ${p.id === state.hostId ? '<span class="tag tag-host">Host</span>' : ''}
                  ${!p.online ? '<span class="tag tag-away">Away</span>' : ''}
                </div>
                ${
                  isHost && p.id !== playerId
                    ? `<button class="btn btn-danger btn-sm" data-action="kick-player" data-target="${escapeHtml(p.id)}">Kick</button>`
                    : ''
                }
              </div>
            `,
              )
              .join('')}
          </div>
          ${
            isHost
              ? `<button class="btn btn-primary" data-action="start-game" ${canStart ? '' : 'disabled'}>
                  ${state.players.length < 2 ? 'Waiting for at least 2 players…' : 'Start Game'}
                </button>`
              : `<p class="hint" style="text-align:center">Waiting for host to start the game…</p>`
          }
        </section>

        <section class="panel">
          <div class="panel-label">House Rules</div>
          <div class="setting-row">
            <span>Points to Win</span>
            <select class="select" data-setting="targetScore" ${isHost ? '' : 'disabled'}>
              ${[5, 7, 10, 12, 15].map((n) => `<option value="${n}" ${state.settings.targetScore === n ? 'selected' : ''}>${n}</option>`).join('')}
            </select>
          </div>
          <div class="setting-row">
            <span>Hand Size</span>
            <select class="select" data-setting="handSize" ${isHost ? '' : 'disabled'}>
              ${[5, 7, 8, 10].map((n) => `<option value="${n}" ${state.settings.handSize === n ? 'selected' : ''}>${n} cards</option>`).join('')}
            </select>
          </div>
          <div class="setting-row">
            <span>Round Timer</span>
            <select class="select" data-setting="roundTimerSeconds" ${isHost ? '' : 'disabled'}>
              <option value="0" ${state.settings.roundTimerSeconds === 0 ? 'selected' : ''}>Off</option>
              <option value="30" ${state.settings.roundTimerSeconds === 30 ? 'selected' : ''}>30s</option>
              <option value="45" ${state.settings.roundTimerSeconds === 45 ? 'selected' : ''}>45s</option>
              <option value="60" ${state.settings.roundTimerSeconds === 60 ? 'selected' : ''}>60s</option>
              <option value="90" ${state.settings.roundTimerSeconds === 90 ? 'selected' : ''}>90s</option>
              <option value="120" ${state.settings.roundTimerSeconds === 120 ? 'selected' : ''}>120s</option>
            </select>
          </div>
        </section>

        <section class="panel">
          <div class="row" style="justify-content:space-between;flex-wrap:wrap">
            <span class="panel-label">Card Decks</span>
            ${
              isHost
                ? `<div class="row" style="gap:6px">
                    <button class="btn btn-sm" data-action="select-all-packs">All</button>
                    <button class="btn btn-sm" data-action="select-base-pack">Base</button>
                    <label class="btn btn-sm" style="cursor:pointer">
                      + Import JSON
                      <input id="deck-import-input" type="file" accept=".json,application/json" style="display:none" />
                    </label>
                  </div>`
                : ''
            }
          </div>
          <p class="hint" style="margin:0">${totalBlack} black · ${totalWhite} white selected (${activePacks.length}/${state.availablePacks.length} decks)</p>
          <div class="pack-list">
            ${state.availablePacks
              .map(
                (p) => `
              <div class="pack-item">
                <label>
                  <input type="checkbox" data-pack-id="${escapeHtml(p.id)}" ${selectedSet.has(p.id) ? 'checked' : ''} ${isHost ? '' : 'disabled'} />
                  <span>
                    <strong>${escapeHtml(p.name)}</strong><br/>
                    <small style="color:var(--muted)">${p.blackCount} black · ${p.whiteCount} white</small>
                  </span>
                </label>
                ${
                  isHost && p.custom
                    ? `<button class="btn btn-ghost btn-sm" data-action="remove-pack" data-pack-id="${escapeHtml(p.id)}" title="Remove deck">🗑</button>`
                    : ''
                }
              </div>
            `,
              )
              .join('')}
          </div>
          <p class="hint">Supports standard <strong>JSON Against Humanity</strong> files (multi-pack or single-pack exports). Guests receive cards automatically — no upload needed.</p>
        </section>
      </div>
    </main>
  `;
}

function renderHandCarouselInner(state: RoomState): string {
  const me = state.players.find((p) => p.id === playerId);
  const locked = !!me?.hasSubmitted;
  const total = myHand.length;
  if (total === 0) {
    return `<div class="pov-hands-stage">
      ${renderPovHandSvg(playerAvatarId, 'left')}
      <div class="pov-counter-badge">Waiting for cards…</div>
      ${renderPovHandSvg(playerAvatarId, 'right')}
    </div>`;
  }
  const focus = Math.max(0, Math.min(total - 1, handFocusIndex));
  const isMobile = window.innerWidth < 520;
  const peekShift = isMobile ? 22 : 34;

  const fanCardsHtml = myHand
    .map((card, i) => {
      const offset = i - focus;
      const abs = Math.abs(offset);
      if (abs > 1) return '';
      const orderIdx = selectedCardIds.indexOf(card.id);
      const isSelected = orderIdx >= 0;

      const tx = offset * peekShift;
      const ty = abs * 10 + (isSelected ? -18 : 0);
      const rot = offset * 8;
      const scale = abs === 0 ? (isSelected ? 1.05 : 1) : 0.9;
      const zIndex = abs === 0 ? 12 : 8 - abs;
      const opacity = abs === 0 ? 1 : 0.6;

      return `
        <button
          class="pov-center-card ${isSelected ? 'is-selected' : ''} ${locked ? 'locked' : ''}"
          style="transform: translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg) scale(${scale}); z-index: ${zIndex}; opacity: ${opacity};"
          data-action="hand-card-tap"
          data-card-index="${i}"
          data-card-id="${escapeHtml(card.id)}"
          ${locked ? 'disabled' : ''}
          type="button"
        >
          <span>${escapeHtml(card.text)}</span>
          <span class="card-brand">${escapeHtml(card.packName || 'Cards Against Humanity')}</span>
          ${isSelected ? `<span class="order-badge">${orderIdx + 1}</span>` : ''}
        </button>
      `;
    })
    .join('');

  return `
    <div class="pov-hands-stage" id="hand-carousel-stage">
      ${renderPovHandSvg(playerAvatarId, 'left')}
      <button class="pov-arrow-btn prev" data-action="hand-prev" ${focus <= 0 ? 'disabled' : ''} aria-label="Previous card" type="button">‹</button>
      <div class="pov-cards-fan">
        ${fanCardsHtml}
      </div>
      <button class="pov-arrow-btn next" data-action="hand-next" ${focus >= total - 1 ? 'disabled' : ''} aria-label="Next card" type="button">›</button>
      ${renderPovHandSvg(playerAvatarId, 'right')}
      <div class="pov-counter-badge">${focus + 1} / ${total}${selectedCardIds.length > 0 ? ` · ${selectedCardIds.length} picked` : ''}</div>
    </div>
  `;
}

function updateHandCarouselAndPreview(): void {
  if (!roomState || roomState.phase !== 'picking') return;
  const shell = document.getElementById('hand-carousel-shell');
  if (shell) {
    shell.innerHTML = renderHandCarouselInner(roomState);
  }
  const black = roomState.currentBlackCard;
  const blackTextEl = document.getElementById('active-black-text');
  if (black && blackTextEl) {
    const isCzar = roomState.czarId === playerId;
    blackTextEl.innerHTML = formatBlackCardHtml(black, !isCzar ? getSelectedWhiteCards() : []);
  }
  const playBtn = document.querySelector('[data-action="submit-cards"]') as HTMLButtonElement | null;
  if (playBtn && black) {
    playBtn.disabled = selectedCardIds.length !== black.pick;
    playBtn.textContent = `Play (${selectedCardIds.length}/${black.pick})`;
  }
}

function stepHandFocus(delta: number): void {
  if (myHand.length === 0) return;
  const next = Math.max(0, Math.min(myHand.length - 1, handFocusIndex + delta));
  if (next === handFocusIndex) return;
  handFocusIndex = next;
  sfx.playCardSelect();
  updateHandCarouselAndPreview();
  const stage = document.getElementById('hand-carousel-stage');
  if (stage) {
    const cls = delta < 0 ? 'nudge-left' : 'nudge-right';
    stage.classList.add(cls);
    window.setTimeout(() => stage.classList.remove(cls), 180);
  }
}

function renderGameTable(state: RoomState): string {
  const me = state.players.find((p) => p.id === playerId);
  const opponents = state.players.filter((p) => p.id !== playerId);
  const czar = state.players.find((p) => p.id === state.czarId);
  const isCzar = state.czarId === playerId;
  const isHost = state.hostId === playerId;
  const black = state.currentBlackCard;
  const pickCount = black?.pick ?? 1;
  const selectedCards = getSelectedWhiteCards();
  const isTopDown = state.phase !== 'picking';
  const cameraMode = isTopDown ? 'topdown' : 'pov';
  const { whiteLeft, blackLeft } = countRemainingCards(state);

  const nonCzar = state.players.filter((p) => p.id !== state.czarId && !p.isLateJoiner);
  const submittedCount = nonCzar.filter((p) => p.hasSubmitted).length;
  const allRevealed = state.submissions.length > 0 && state.submissions.every((s) => s.revealed);
  const showHand = state.phase === 'picking' && !isCzar && !me?.isLateJoiner;

  let statusHeadline = '';
  if (state.phase === 'picking') {
    if (me?.isLateJoiner) {
      statusHeadline = 'Joining next round — sit tight!';
    } else if (isCzar) {
      statusHeadline = `You’re the Card Czar (${submittedCount}/${nonCzar.length} in)`;
    } else if (me?.hasSubmitted) {
      statusHeadline = `Card down! Waiting for others (${submittedCount}/${nonCzar.length})`;
    } else {
      statusHeadline = pickCount === 1 ? 'Pick 1 card from your hand' : `Pick ${pickCount} cards in order`;
    }
  } else if (state.phase === 'judging') {
    statusHeadline = isCzar
      ? allRevealed
        ? 'Tap your favorite to crown the winner!'
        : 'Tap each card to flip & reveal it'
      : `${czar?.name ?? 'Card Czar'} is judging…`;
  } else if (state.phase === 'round_end') {
    statusHeadline = `${state.winnerPlayerName ?? 'Winner'} won Round ${state.roundNumber}!`;
  } else if (state.phase === 'game_over') {
    const champ = [...state.players].sort((a, b) => b.score - a.score)[0];
    statusHeadline = `🏆 ${champ?.name ?? 'Winner'} wins the game!`;
  }

  return `
    <div class="scene-viewport">
      <div class="camera-rig" data-camera="${cameraMode}">
        <div class="opponents-arc">
          ${
            opponents.length > 0
              ? opponents
                  .map((p, idx) => {
                    const isPCzar = p.id === state.czarId;
                    const isWinner =
                      (state.phase === 'round_end' || state.phase === 'game_over') &&
                      p.id === state.winnerPlayerId;
                    const center = (opponents.length - 1) / 2;
                    const distFromCenter = Math.abs(idx - center);
                    const arcY = Math.round(distFromCenter * distFromCenter * 8);
                    return `
                      <div class="opponent-seat" style="--arc-y:${arcY}px" data-seat-id="${escapeHtml(p.id)}">
                        <div class="seat-avatar-wrap">
                          ${renderAvatarSvg(p.avatarId, {
                            size: window.innerWidth >= 720 ? 84 : 68,
                            isCzar: isPCzar,
                            isAway: !p.online,
                            isWinner,
                            isThrowing: throwingPlayerIds.has(p.id),
                            hasMiniCards: state.phase === 'picking' && !isPCzar && !p.hasSubmitted && p.online,
                          })}
                          ${
                            isPCzar
                              ? `<span class="seat-status-pill czar" title="Card Czar">👑</span>`
                              : state.phase === 'picking' && p.hasSubmitted
                                ? `<span class="seat-status-pill" title="Submitted">✓</span>`
                                : ''
                          }
                        </div>
                        <div class="seat-plate ${!p.online ? 'away' : ''}">
                          <span>${escapeHtml(p.name)}</span>
                          <span class="seat-score">${p.score}</span>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
              : `<div class="hint" style="margin-bottom:24px">Waiting for friends to sit down…</div>`
          }
        </div>

        <div class="oval-table-stage">
          <div class="oval-table">
            <div class="table-surface-row">
              <div class="table-prompt-mini">
                ${
                  black
                    ? `
                  <div class="cah-card black-card">
                    <div id="active-black-text">${formatBlackCardHtml(black, state.phase === 'picking' && !isCzar ? selectedCards : [])}</div>
                    <div class="black-footer">
                      <span>${escapeHtml(black.packName || `${czar?.name ?? 'Czar'} is judging`)}</span>
                      <span class="pick-badge">PICK ${pickCount}</span>
                    </div>
                  </div>
                `
                    : ''
                }
              </div>

              ${
                state.phase === 'picking'
                  ? `
                <div class="oval-center-pile center-pile-zone">
                  ${
                    state.submissions.length > 0
                      ? `<div class="played-pile" title="${state.submissions.length} card stack(s) played">
                          ${state.submissions
                            .map(
                              (_, idx) =>
                                `<div class="pile-card" style="transform: translate(${idx * 3 - 4}px, ${-idx * 2}px) rotate(${(idx % 2 === 0 ? 1 : -1) * (idx * 3 + 2)}deg);">CAH</div>`,
                            )
                            .join('')}
                        </div>`
                      : `<div class="pile-placeholder">Played cards</div>`
                  }
                </div>
              `
                  : ''
              }

              <div class="spare-decks" title="Spare draw decks — extra cards are dealt automatically after each round">
                <div class="deck-stack-wrap">
                  <div class="deck-stack black-deck">
                    <span class="deck-count">${blackLeft}</span>
                    <span>Black</span>
                  </div>
                  <span class="deck-label">Prompts</span>
                </div>
                <div class="deck-stack-wrap">
                  <div class="deck-stack white-deck">
                    <span class="deck-count">${whiteLeft}</span>
                    <span>Spare</span>
                  </div>
                  <span class="deck-label">Draw</span>
                </div>
              </div>
            </div>

            ${
              state.phase !== 'picking'
                ? `
              <div class="submission-grid-3d">
                ${state.submissions
                  .map((sub, i) => {
                    const isWinner = state.winnerSubmissionId === sub.submissionId;
                    const revealOwners =
                      state.phase === 'round_end' || state.phase === 'game_over';
                    const ownerPlayer = revealOwners
                      ? state.players.find((p) => p.id === sub.playerId)
                      : undefined;
                    return `
                      <div class="flip-card-wrap ${isWinner ? 'winner' : ''}">
                        <div class="flip-card-inner ${sub.revealed ? 'is-revealed' : ''}">
                          <button
                            class="flip-face flip-back"
                            data-action="reveal-sub"
                            data-sub-id="${escapeHtml(sub.submissionId)}"
                            ${isCzar && !sub.revealed ? '' : 'disabled'}
                            type="button"
                          >
                            <strong>Card #${i + 1}</strong>
                            <small>${isCzar ? 'Tap to flip' : 'Hidden until Czar flips'}</small>
                          </button>

                          <div class="flip-face flip-front">
                            <div class="submission-cards">
                              ${sub.cards.map((c) => `<div class="submission-card">${escapeHtml(c.text)}</div>`).join('')}
                            </div>
                            <div class="flip-owner-row">
                              ${
                                revealOwners
                                  ? `<span class="owner-badge">
                                      ${ownerPlayer ? `<span class="mini-avatar">${renderAvatarSvg(ownerPlayer.avatarId, { size: 24, isWinner })}</span>` : ''}
                                      <span>${isWinner ? '🏆 ' : ''}${escapeHtml(sub.playerName ?? 'Player')}</span>
                                    </span>`
                                  : `<span>Card #${i + 1}</span>`
                              }
                              ${
                                state.phase === 'judging' && isCzar
                                  ? `<button class="btn btn-primary btn-sm" data-action="pick-winner" data-sub-id="${escapeHtml(sub.submissionId)}">Pick</button>`
                                  : ''
                              }
                            </div>
                          </div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
                : ''
            }
          </div>

          <div class="table-status-pill">
            <span>${escapeHtml(statusHeadline)}</span>
            ${
              state.phase === 'round_end' && (isHost || isCzar)
                ? `<button class="btn btn-primary btn-sm" data-action="next-round">Next Round</button>`
                : ''
            }
            ${
              state.phase === 'game_over' && isHost
                ? `<button class="btn btn-primary btn-sm" data-action="restart-game">Play Again</button>`
                : ''
            }
          </div>
          ${pendingNotice && state.phase !== 'lobby' ? `<div class="hint" style="margin-top:4px">${escapeHtml(pendingNotice)}</div>` : ''}
        </div>
      </div>

      <div class="pov-hand-dock ${showHand ? '' : 'is-hidden'}">
        <div class="hand-carousel-shell" id="hand-carousel-shell">
          ${showHand ? renderHandCarouselInner(state) : ''}
        </div>
      </div>
    </div>

    <div class="bottom-bar">
      <div class="bottom-bar-inner">
        <div class="reaction-strip">
          ${REACTION_EMOJIS.map(
            (e) => `<button class="emoji-btn" data-action="send-reaction" data-emoji="${e}" title="React ${e}">${e}</button>`,
          ).join('')}
        </div>
        ${
          showHand && !me?.hasSubmitted
            ? `<button class="btn btn-primary" data-action="submit-cards" ${selectedCardIds.length === pickCount ? '' : 'disabled'}>
                Play (${selectedCardIds.length}/${pickCount})
              </button>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderDrawer(state: RoomState): string {
  if (activeDrawer === 'none') return '';
  const drawerClass = drawerJustOpened ? 'drawer slide-in' : 'drawer';

  if (activeDrawer === 'scores') {
    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    return `
      <div class="drawer-backdrop" data-action="close-drawer">
        <aside class="${drawerClass}" onclick="event.stopPropagation()">
          <div class="drawer-header">
            <h3>Scoreboard (First to ${state.settings.targetScore})</h3>
            <button class="btn btn-ghost btn-sm" data-action="close-drawer">✕</button>
          </div>
          <div class="drawer-body">
            ${sorted
              .map(
                (p, idx) => `
              <div class="player-row">
                <div class="player-meta">
                  <strong>#${idx + 1}</strong>
                  <span class="mini-avatar">${renderAvatarSvg(p.avatarId, { size: 28, isAway: !p.online })}</span>
                  <span class="player-name">${escapeHtml(p.name)}</span>
                  ${p.id === state.czarId ? '<span class="tag tag-czar">Czar</span>' : ''}
                  ${!p.online ? '<span class="tag tag-away">Away</span>' : ''}
                </div>
                <strong style="font-size:18px">${p.score}</strong>
              </div>
            `,
              )
              .join('')}
          </div>
        </aside>
      </div>
    `;
  }

  if (activeDrawer === 'chat') {
    return `
      <div class="drawer-backdrop" data-action="close-drawer">
        <aside class="${drawerClass}" onclick="event.stopPropagation()">
          <div class="drawer-header">
            <h3>Table Chat</h3>
            <button class="btn btn-ghost btn-sm" data-action="close-drawer">✕</button>
          </div>
          <div class="drawer-body chat-scroll">
            ${
              chatMessages.length === 0
                ? '<p class="hint" style="text-align:center;margin-top:20px">No messages yet. Say hi!</p>'
                : chatMessages
                    .map(
                      (m) => `
                  <div class="chat-msg ${m.playerId === playerId ? 'self' : ''}">
                    <strong>${escapeHtml(m.playerName)}</strong>
                    ${escapeHtml(m.text)}
                  </div>
                `,
                    )
                    .join('')
            }
          </div>
          <form class="drawer-footer" id="chat-form">
            <input id="chat-input" class="input" type="text" maxlength="240" placeholder="Send a message…" autocomplete="off" />
            <button class="btn btn-primary btn-sm" type="submit">Send</button>
          </form>
        </aside>
      </div>
    `;
  }

  if (activeDrawer === 'host') {
    return `
      <div class="drawer-backdrop" data-action="close-drawer">
        <aside class="${drawerClass}" onclick="event.stopPropagation()">
          <div class="drawer-header">
            <h3>Host Controls</h3>
            <button class="btn btn-ghost btn-sm" data-action="close-drawer">✕</button>
          </div>
          <div class="drawer-body">
            <p class="hint">Use these if someone goes AFK or iOS suspends their phone.</p>
            ${
              state.phase !== 'lobby' && state.phase !== 'game_over'
                ? `<button class="btn btn-primary" data-action="force-advance">Force Advance Round</button>`
                : ''
            }
            <button class="btn" data-action="copy-invite">Copy Invite Link</button>
            <button class="btn btn-danger" data-action="restart-game">Reset to Lobby</button>
            <div class="panel-label" style="margin-top:12px">Kick Player</div>
            ${state.players
              .filter((p) => p.id !== playerId)
              .map(
                (p) => `
              <div class="player-row">
                <span class="player-name">${escapeHtml(p.name)}</span>
                <button class="btn btn-danger btn-sm" data-action="kick-player" data-target="${escapeHtml(p.id)}">Kick</button>
              </div>
            `,
              )
              .join('')}
          </div>
        </aside>
      </div>
    `;
  }

  return '';
}

function render(): void {
  if (!roomState) {
    appEl.innerHTML = `<div class="app-shell">${renderHome()}</div>`;
    return;
  }

  // Preserve chat draft text & focus across background re-renders.
  const prevChatInput = document.getElementById('chat-input') as HTMLInputElement | null;
  const chatDraft = prevChatInput?.value ?? '';
  const chatHadFocus = prevChatInput !== null && document.activeElement === prevChatInput;
  const chatSelStart = prevChatInput?.selectionStart ?? null;
  const chatSelEnd = prevChatInput?.selectionEnd ?? null;

  appEl.innerHTML = `
    <div class="app-shell">
      ${renderHeader(roomState)}
      ${roomState.phase === 'lobby' ? renderLobby(roomState) : renderGameTable(roomState)}
      ${renderDrawer(roomState)}
    </div>
  `;

  drawerJustOpened = false;
  for (const card of myHand) {
    seenHandCardIds.add(card.id);
  }

  if (activeDrawer === 'chat' && chatDraft) {
    const nextChatInput = document.getElementById('chat-input') as HTMLInputElement | null;
    if (nextChatInput) {
      nextChatInput.value = chatDraft;
      if (chatHadFocus) {
        nextChatInput.focus();
        if (chatSelStart !== null && chatSelEnd !== null) {
          nextChatInput.setSelectionRange(chatSelStart, chatSelEnd);
        }
      }
    }
  } else if (activeDrawer === 'chat' && chatHadFocus) {
    (document.getElementById('chat-input') as HTMLInputElement | null)?.focus();
  }
}

// ---------- Mobile Touch Swipe for Hand Carousel ----------
appEl.addEventListener(
  'touchstart',
  (ev) => {
    const stage = (ev.target as HTMLElement).closest('#hand-carousel-stage');
    if (!stage || ev.touches.length !== 1) return;
    swipeStartX = ev.touches[0].clientX;
    swipeStartY = ev.touches[0].clientY;
  },
  { passive: true },
);

appEl.addEventListener(
  'touchend',
  (ev) => {
    if (swipeStartX === null || swipeStartY === null || ev.changedTouches.length !== 1) return;
    const dx = ev.changedTouches[0].clientX - swipeStartX;
    const dy = ev.changedTouches[0].clientY - swipeStartY;
    swipeStartX = null;
    swipeStartY = null;
    if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      stepHandFocus(dx < 0 ? 1 : -1);
    }
  },
  { passive: true },
);

// ---------- Event Delegation ----------
appEl.addEventListener('click', async (ev) => {
  const target = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
  if (!target) return;
  const action = target.dataset.action;

  switch (action) {
    case 'pick-avatar': {
      const id = target.dataset.avatarId;
      if (!id) return;
      playerAvatarId = id;
      saveAvatarId(id);
      client.setAvatarId(id);
      sfx.playCardSelect();
      render();
      break;
    }
    case 'toggle-advanced': {
      showAdvanced = !showAdvanced;
      render();
      break;
    }
    case 'create-room': {
      const name = ensurePlayerName();
      if (!name) return;
      const code = generateRoomCode();
      client.setCustomBrokerUrl(customBrokerUrl);
      client.setAvatarId(playerAvatarId);
      client.createRoom(code, transportMode);
      break;
    }
    case 'join-room': {
      const name = ensurePlayerName();
      if (!name) return;
      const codeEl = document.getElementById('join-code-input') as HTMLInputElement | null;
      const code = (codeEl?.value ?? joinCodeInput).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      if (code.length !== 4) {
        showToast('Enter a 4-letter room code.');
        codeEl?.focus();
        return;
      }
      joinCodeInput = code;
      client.setCustomBrokerUrl(customBrokerUrl);
      client.setAvatarId(playerAvatarId);
      client.joinRoom(code, transportMode);
      break;
    }
    case 'resume-room': {
      const name = ensurePlayerName() ?? 'Player';
      client.setPlayerName(name);
      client.setAvatarId(playerAvatarId);
      const code = target.dataset.code;
      if (code) client.joinRoom(code, transportMode);
      break;
    }
    case 'dismiss-resume': {
      const code = loadActiveRoom();
      if (code) clearRoomCache(code);
      render();
      break;
    }
    case 'copy-invite': {
      if (!roomState) return;
      const link = buildInviteUrl(roomState.roomCode);
      try {
        await navigator.clipboard.writeText(link);
        showToast('Invite link copied!');
      } catch {
        window.prompt('Copy invite link:', link);
      }
      break;
    }
    case 'start-game': {
      sfx.playCardSubmit();
      client.startGame();
      break;
    }
    case 'hand-prev': {
      stepHandFocus(-1);
      break;
    }
    case 'hand-next': {
      stepHandFocus(1);
      break;
    }
    case 'hand-card-tap': {
      if (!roomState?.currentBlackCard) return;
      const idx = Number(target.dataset.cardIndex);
      const id = target.dataset.cardId;
      if (!id || Number.isNaN(idx)) return;

      // Tapping a side card focuses it; tapping the centered card selects/deselects it.
      if (idx !== handFocusIndex) {
        handFocusIndex = idx;
        sfx.playCardSelect();
        updateHandCarouselAndPreview();
        break;
      }

      const pick = roomState.currentBlackCard.pick;
      const existing = selectedCardIds.indexOf(id);
      if (existing >= 0) {
        selectedCardIds.splice(existing, 1);
      } else if (selectedCardIds.length < pick) {
        selectedCardIds.push(id);
      } else if (pick === 1) {
        selectedCardIds = [id];
      } else {
        showToast(`You already picked ${pick} cards. Tap one to deselect.`);
      }
      sfx.playCardSelect();
      updateHandCarouselAndPreview();
      break;
    }
    case 'submit-cards': {
      const cards = getSelectedWhiteCards();
      if (cards.length === 0) return;
      sfx.playCardSubmit();
      animateSelfPlayToPile();
      selectedCardIds = [];
      client.submitCards(cards);
      break;
    }
    case 'reveal-sub': {
      const subId = target.dataset.subId;
      if (subId) client.revealSubmission(subId);
      break;
    }
    case 'pick-winner': {
      const subId = target.dataset.subId;
      if (subId) client.pickWinner(subId);
      break;
    }
    case 'next-round': {
      sfx.playCardSubmit();
      client.nextRound();
      break;
    }
    case 'restart-game': {
      activeDrawer = 'none';
      client.restartGame();
      break;
    }
    case 'force-advance': {
      activeDrawer = 'none';
      client.forceAdvance();
      break;
    }
    case 'kick-player': {
      const targetId = target.dataset.target;
      if (targetId) client.kickPlayer(targetId);
      break;
    }
    case 'send-reaction': {
      const emoji = target.dataset.emoji;
      if (emoji) client.sendReaction(emoji);
      break;
    }
    case 'toggle-mute': {
      sfx.toggleMute();
      render();
      break;
    }
    case 'reconnect': {
      client.reconnectNow();
      showToast('Reconnecting…');
      break;
    }
    case 'open-scores': {
      const nextDrawer = activeDrawer === 'scores' ? 'none' : 'scores';
      drawerJustOpened = activeDrawer === 'none' && nextDrawer !== 'none';
      activeDrawer = nextDrawer;
      render();
      break;
    }
    case 'open-chat': {
      const nextDrawer = activeDrawer === 'chat' ? 'none' : 'chat';
      drawerJustOpened = activeDrawer === 'none' && nextDrawer !== 'none';
      activeDrawer = nextDrawer;
      if (activeDrawer === 'chat') unreadChat = 0;
      render();
      const body = document.querySelector('.chat-scroll');
      if (body) body.scrollTop = body.scrollHeight;
      break;
    }
    case 'open-host': {
      const nextDrawer = activeDrawer === 'host' ? 'none' : 'host';
      drawerJustOpened = activeDrawer === 'none' && nextDrawer !== 'none';
      activeDrawer = nextDrawer;
      render();
      break;
    }
    case 'close-drawer': {
      drawerJustOpened = false;
      activeDrawer = 'none';
      render();
      break;
    }
    case 'leave-room': {
      drawerJustOpened = false;
      activeDrawer = 'none';
      chatMessages = [];
      unreadChat = 0;
      pendingNotice = null;
      seenHandCardIds.clear();
      prevSubmittedPlayerIds.clear();
      throwingPlayerIds.clear();
      client.leaveRoom(true);
      render();
      break;
    }
    case 'select-all-packs': {
      if (!roomState) return;
      client.updateSettings({
        selectedPackIds: roomState.availablePacks.map((p) => p.id),
      });
      break;
    }
    case 'select-base-pack': {
      if (!roomState) return;
      const baseId = roomState.availablePacks[0]?.id ?? DEFAULT_PACKS[0].id;
      client.updateSettings({
        selectedPackIds: [baseId],
      });
      break;
    }
    case 'remove-pack': {
      const packId = target.dataset.packId;
      if (!packId) return;
      customPacks = customPacks.filter((p) => p.id !== packId);
      saveCustomPacks(customPacks);
      client.syncAvailablePacks();
      if (roomState) {
        const remainingIds = roomState.settings.selectedPackIds.filter((id) => id !== packId);
        client.updateSettings({
          selectedPackIds: remainingIds.length > 0 ? remainingIds : [DEFAULT_PACKS[0].id],
        });
      }
      break;
    }
  }
});

appEl.addEventListener('change', async (ev) => {
  const el = ev.target as HTMLInputElement | HTMLSelectElement;

  if (el.id === 'transport-select') {
    transportMode = el.value === 'local' ? 'local' : 'mqtt';
    render();
    return;
  }

  if (el.id === 'broker-input') {
    customBrokerUrl = el.value.trim();
    saveCustomBrokerUrl(customBrokerUrl);
    client.setCustomBrokerUrl(customBrokerUrl);
    return;
  }

  if (el.id === 'deck-import-input' && el instanceof HTMLInputElement && el.files?.[0]) {
    try {
      const file = el.files[0];
      const text = await file.text();
      const imported = parseCardPacksJson(text, file.name.replace(/\.json$/i, ''));
      customPacks = [...customPacks, ...imported];
      saveCustomPacks(customPacks);
      client.syncAvailablePacks();
      if (roomState) {
        client.updateSettings({
          selectedPackIds: [
            ...new Set([...roomState.settings.selectedPackIds, ...imported.map((p) => p.id)]),
          ],
        });
      }
      showToast(`Imported ${imported.length} deck(s)!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to import deck.');
    } finally {
      el.value = '';
    }
    return;
  }

  if (el.dataset.setting && roomState) {
    const key = el.dataset.setting;
    const val = Number(el.value);
    if (key === 'targetScore') client.updateSettings({ targetScore: val });
    if (key === 'handSize') client.updateSettings({ handSize: val });
    if (key === 'roundTimerSeconds') client.updateSettings({ roundTimerSeconds: val });
    return;
  }

  if (el.dataset.packId && el instanceof HTMLInputElement && roomState) {
    const id = el.dataset.packId;
    const next = new Set(roomState.settings.selectedPackIds);
    if (el.checked) next.add(id);
    else if (next.size > 1) next.delete(id);
    else {
      el.checked = true;
      showToast('Keep at least one deck enabled.');
      return;
    }
    client.updateSettings({ selectedPackIds: [...next] });
  }
});

appEl.addEventListener('input', (ev) => {
  const el = ev.target as HTMLInputElement;
  if (el.id === 'join-code-input') {
    joinCodeInput = el.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    el.value = joinCodeInput;
  }
});

appEl.addEventListener('submit', (ev) => {
  const form = ev.target as HTMLFormElement;
  if (form.id === 'chat-form') {
    ev.preventDefault();
    const input = document.getElementById('chat-input') as HTMLInputElement | null;
    if (input?.value.trim()) {
      client.sendChat(input.value);
      input.value = '';
    }
  }
});

// Initial render
render();

void lastPhase;
