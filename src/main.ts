import { sfx } from './audio/sfx';
import { DEFAULT_PACKS } from './data/defaultDecks';
import { parseCardPacksJson } from './data/importer';
import type { BlackCard, CardPack, WhiteCard } from './data/types';
import { generateRoomCode } from './game/engine';
import {
  clearRoomCache,
  getOrCreatePlayerId,
  loadActiveRoom,
  loadCustomBrokerUrl,
  loadCustomPacks,
  loadPlayerName,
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
import { renderQrSvg } from './ui/qr';

const appEl = document.getElementById('app')!;

const params = new URLSearchParams(window.location.search);
const urlRoom = (params.get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
const urlLocal = params.get('local') === '1';

const playerId = getOrCreatePlayerId();
let playerName = loadPlayerName();
let customPacks: CardPack[] = loadCustomPacks();
let customBrokerUrl = loadCustomBrokerUrl();
let transportMode: TransportMode = urlLocal ? 'local' : 'mqtt';
let showAdvanced = urlLocal;

let roomState: RoomState | null = null;
let myHand: WhiteCard[] = [];
let myDraftPool: WhiteCard[] = [];
let draftSelectedIds: string[] = [];
let selectedCardIds: string[] = [];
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
let justRevealedIds = new Set<string>();
let justFlippedDraftIds = new Set<string>();
let localSpotlightId: string | null = null;
let seenHandCardIds = new Set<string>();
let drawerJustOpened = false;
let phaseJustChanged = false;
let tickSecondPlayed = -1;

const ICONS = {
  chevronLeft: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>`,
  trophy: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9H4a2 2 0 0 1-2-2V5h4"/><path d="M18 9h2a2 2 0 0 0 2-2V5h-4"/><path d="M6 5h12v5a6 6 0 0 1-12 0V5z"/><path d="M12 16v4"/><path d="M8 20h8"/></svg>`,
  chat: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/></svg>`,
  soundOn: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
  soundOff: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`,
};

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
    roomState = next;
    if (!next) {
      selectedCardIds = [];
      draftSelectedIds = [];
      myDraftPool = [];
      lastRoundNumber = 0;
      lastPhase = null;
      prevRevealedIds.clear();
      justRevealedIds.clear();
      justFlippedDraftIds.clear();
      seenHandCardIds.clear();
      render();
      return;
    }

    if (next.roundNumber !== lastRoundNumber) {
      lastRoundNumber = next.roundNumber;
      selectedCardIds = [];
      localSpotlightId = null;
      prevRevealedIds.clear();
      justRevealedIds.clear();
      tickSecondPlayed = -1;
    }

    // Play flip sound and animate only submissions that just revealed.
    if (next.phase === 'judging') {
      const nowRevealed = new Set(next.submissions.filter((s) => s.revealed).map((s) => s.submissionId));
      const newlyRevealed = new Set<string>();
      for (const id of nowRevealed) {
        if (!prevRevealedIds.has(id)) {
          newlyRevealed.add(id);
        }
      }
      if (newlyRevealed.size > 0) {
        sfx.playCardFlip();
      }
      justRevealedIds = newlyRevealed;
      prevRevealedIds = nowRevealed;
    } else {
      justRevealedIds.clear();
    }

    if ((next.phase === 'round_end' || next.phase === 'game_over') && next.roundNumber !== lastWinnerPlayedForRound) {
      if (prev && prev.phase === 'judging') {
        lastWinnerPlayedForRound = next.roundNumber;
        sfx.playWinner();
      }
    }

    if (prev?.phase === 'picking' && next.phase === 'judging' && next.czarId === playerId) {
      sfx.playCzarReady();
    }

    if (lastPhase !== null && next.phase !== lastPhase) {
      phaseJustChanged = true;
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
  },
  onHand: (cards) => {
    myHand = cards;
    const validIds = new Set(cards.map((c) => c.id));
    selectedCardIds = selectedCardIds.filter((id) => validIds.has(id));
    render();
  },
  onDraftPool: (cards) => {
    myDraftPool = cards;
    const validIds = new Set(cards.map((c) => c.id));
    draftSelectedIds = draftSelectedIds.filter((id) => validIds.has(id));
    render();
  },
  onConnection: (status, brokerUrl) => {
    connStatus = status;
    connBroker = brokerUrl ?? '';
    updateConnectionIndicator();
  },
  onChat: (msg) => {
    chatMessages = [...chatMessages.slice(-80), msg];
    const hasDesktopChat = document.querySelector('.desktop-chat-scroll') !== null;
    if (activeDrawer !== 'chat' && !hasDesktopChat && msg.playerId !== playerId) {
      unreadChat++;
    }
    if (activeDrawer === 'chat') {
      render();
      const body = document.querySelector('.chat-scroll');
      if (body) body.scrollTop = body.scrollHeight;
    } else if (hasDesktopChat) {
      const desktopList = document.querySelector('.desktop-chat-scroll');
      if (desktopList) {
        desktopList.innerHTML = renderChatItemsHtml();
        desktopList.scrollTop = desktopList.scrollHeight;
      }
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

// Close open sheet with Escape on desktop.
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && activeDrawer !== 'none') {
    drawerJustOpened = false;
    activeDrawer = 'none';
    render();
  }
});

// Round countdown timer updater (no full re-render per second).
window.setInterval(() => {
  if (
    !roomState ||
    (roomState.phase !== 'picking' && roomState.phase !== 'drafting') ||
    !roomState.roundEndsAt
  ) {
    return;
  }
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
  const escaped = escapeHtml(card.text);
  if (escaped.includes('_')) {
    let idx = 0;
    return escaped.replace(/_/g, () => {
      const picked = selected[idx++];
      if (picked) {
        const clean = picked.text.replace(/\.$/, '');
        return `<span class="blank-slot">${escapeHtml(clean)}</span>`;
      }
      return '<span class="blank-slot">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>';
    });
  }
  if (selected.length > 0) {
    const joined = selected.map((c) => escapeHtml(c.text)).join(' / ');
    return `${escaped}<div class="prompt-answer-line">${joined}</div>`;
  }
  return escaped;
}

function renderHome(): string {
  const activeRoom = loadActiveRoom();
  return `
    <div class="home-wrap">
      <div class="home-hero-col">
        <div class="brand-card">
          <h1 class="brand-title">Cards<br/>Against<br/>Humanity</h1>
          <p class="brand-sub">18+ Private Party Edition · macOS, iOS, Android &amp; PC</p>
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
      </div>

      <div class="home-actions-col">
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
    </div>
  `;
}

function renderHeader(state: RoomState): string {
  const remaining =
    (state.phase === 'picking' || state.phase === 'drafting') && state.roundEndsAt
      ? Math.max(0, Math.ceil((state.roundEndsAt - Date.now()) / 1000))
      : null;
  const isHost = state.hostId === playerId;
  const hasSidebar = state.phase !== 'lobby';
  const sidebarHideClass = hasSidebar ? 'desktop-hide' : '';
  return `
    <header class="topbar">
      <div class="topbar-left">
        <button class="ios-back-btn" data-action="leave-room" aria-label="Leave room">
          ${ICONS.chevronLeft}
          <span>Leave</span>
        </button>
      </div>
      <div class="topbar-center">
        <button class="room-pill" data-action="reconnect" title="Tap to reconnect">
          <span class="conn-dot ${connStatus}"></span>
          <span>${escapeHtml(state.roomCode)}</span>
        </button>
        ${state.roundNumber > 0 ? `<span class="round-pill">R${state.roundNumber}</span>` : ''}
        ${
          remaining !== null
            ? `<span class="timer-pill ${remaining <= 10 ? 'urgent' : ''}">${remaining}s</span>`
            : ''
        }
      </div>
      <div class="topbar-right">
        <button class="btn-icon toolbar-action ${sidebarHideClass}" data-action="open-scores" title="Scoreboard" aria-label="Scoreboard">
          ${ICONS.trophy}
          <span class="desktop-label">Scores</span>
        </button>
        <button class="btn-icon toolbar-action ${sidebarHideClass}" data-action="open-chat" title="Chat" aria-label="Chat">
          ${ICONS.chat}
          <span class="desktop-label">Chat</span>
          ${unreadChat > 0 ? `<span class="badge-count">${unreadChat > 9 ? '9+' : unreadChat}</span>` : ''}
        </button>
        <button class="btn-icon toolbar-action" data-action="toggle-mute" title="Toggle Sound" aria-label="Toggle Sound">
          ${sfx.isMuted() ? ICONS.soundOff : ICONS.soundOn}
          <span class="desktop-label">${sfx.isMuted() ? 'Muted' : 'Sound'}</span>
        </button>
        ${
          isHost
            ? `<button class="btn-icon toolbar-action" data-action="open-host" title="Host Controls" aria-label="Host Controls">
                ${ICONS.sliders}
                <span class="desktop-label">Host</span>
              </button>`
            : ''
        }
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
      <div class="lobby-col lobby-left">
        <section class="panel invite-panel">
          <div class="invite-layout">
            <div class="invite-info">
              <div class="panel-label">Room Code</div>
              <div class="code-display">${escapeHtml(state.roomCode)}</div>
              <button class="btn btn-primary" data-action="copy-invite" type="button">Copy Invite Link</button>
              <p class="hint">Scan or share the link — works on iOS, Android, macOS &amp; PC.</p>
            </div>
            <div class="qr-box">${qrSvg || '<small style="color:#555">QR…</small>'}</div>
          </div>
        </section>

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
                  <span class="conn-dot ${p.online ? 'connected' : 'disconnected'}"></span>
                  <span class="player-name">${escapeHtml(p.name)}${p.id === playerId ? ' (You)' : ''}</span>
                  ${p.id === state.hostId ? '<span class="tag tag-host">Host</span>' : ''}
                  ${!p.online ? '<span class="tag tag-away">Away</span>' : ''}
                </div>
                ${
                  isHost && p.id !== playerId
                    ? `<button class="btn btn-danger btn-sm" data-action="kick-player" data-target="${escapeHtml(p.id)}" type="button">Kick</button>`
                    : ''
                }
              </div>
            `,
              )
              .join('')}
          </div>
          ${
            isHost
              ? `<button class="btn btn-primary" data-action="start-game" ${canStart ? '' : 'disabled'} type="button">
                  ${state.players.length < 2 ? 'Waiting for at least 2 players…' : 'Start Game'}
                </button>`
              : `<p class="hint" style="text-align:center">Waiting for host to start the game…</p>`
          }
        </section>
      </div>

      <div class="lobby-col lobby-right">
        <section class="panel">
          <div class="panel-label">House Rules</div>
          <div class="rules-grid">
            <label class="rule-field">
              <span>Points to Win</span>
              <select class="select" data-setting="targetScore" ${isHost ? '' : 'disabled'}>
                ${[5, 7, 10, 12, 15].map((n) => `<option value="${n}" ${state.settings.targetScore === n ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
            </label>
            <label class="rule-field">
              <span>Hand Size</span>
              <select class="select" data-setting="handSize" ${isHost ? '' : 'disabled'}>
                ${[5, 7, 8, 10, 12].map((n) => `<option value="${n}" ${state.settings.handSize === n ? 'selected' : ''}>${n} cards</option>`).join('')}
              </select>
            </label>
            <label class="rule-field">
              <span>Round Timer</span>
              <select class="select" data-setting="roundTimerSeconds" ${isHost ? '' : 'disabled'}>
                <option value="0" ${state.settings.roundTimerSeconds === 0 ? 'selected' : ''}>Off</option>
                <option value="30" ${state.settings.roundTimerSeconds === 30 ? 'selected' : ''}>30s</option>
                <option value="45" ${state.settings.roundTimerSeconds === 45 ? 'selected' : ''}>45s</option>
                <option value="60" ${state.settings.roundTimerSeconds === 60 ? 'selected' : ''}>60s</option>
                <option value="90" ${state.settings.roundTimerSeconds === 90 ? 'selected' : ''}>90s</option>
                <option value="120" ${state.settings.roundTimerSeconds === 120 ? 'selected' : ''}>120s</option>
              </select>
            </label>
          </div>
        </section>

        <section class="panel">
          <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
            <div>
              <span class="panel-label">Card Decks</span>
              <p class="hint" style="margin:2px 0 0">${totalBlack} black · ${totalWhite} white selected (${activePacks.length}/${state.availablePacks.length})</p>
            </div>
            ${
              isHost
                ? `<div class="row" style="gap:6px">
                    <button class="btn btn-sm" data-action="select-all-packs" type="button">All</button>
                    <button class="btn btn-sm" data-action="select-base-pack" type="button">Base</button>
                    <label class="btn btn-sm" style="cursor:pointer">
                      + Import JSON
                      <input id="deck-import-input" type="file" accept=".json,application/json" style="display:none" />
                    </label>
                  </div>`
                : ''
            }
          </div>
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
                    ? `<button class="btn btn-ghost btn-sm" data-action="remove-pack" data-pack-id="${escapeHtml(p.id)}" title="Remove deck" type="button">🗑</button>`
                    : ''
                }
              </div>
            `,
              )
              .join('')}
          </div>
          <p class="hint" style="margin:0">Supports standard <strong>JSON Against Humanity</strong> files. Guests receive cards automatically.</p>
        </section>
      </div>
    </main>
  `;
}

function renderChatItemsHtml(): string {
  if (chatMessages.length === 0) {
    return '<p class="hint" style="text-align:center;margin:14px 0">No messages yet. Say hi!</p>';
  }
  return chatMessages
    .map(
      (m) => `
      <div class="chat-msg ${m.playerId === playerId ? 'self' : ''}">
        <strong>${escapeHtml(m.playerName)}</strong>
        ${escapeHtml(m.text)}
      </div>
    `,
    )
    .join('');
}

function renderDesktopSidebar(state: RoomState): string {
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  const selectedSet = new Set(state.settings.selectedPackIds);
  const activePacks = state.availablePacks.filter((p) => selectedSet.has(p.id));
  const totalBlack = activePacks.reduce((s, p) => s + p.blackCount, 0);
  const totalWhite = activePacks.reduce((s, p) => s + p.whiteCount, 0);
  const blackLeft = Math.max(0, totalBlack - state.usedBlackIds.length);
  const whiteLeft = Math.max(0, totalWhite - state.usedWhiteIds.length);

  return `
    <aside class="desktop-sidebar">
      <div class="sidebar-card">
        <div class="row" style="justify-content:space-between">
          <div>
            <div class="panel-label">Room ${escapeHtml(state.roomCode)}</div>
            <div class="hint" style="margin-top:2px">${blackLeft} black · ${whiteLeft} white left</div>
          </div>
          <button class="btn btn-sm" data-action="copy-invite" type="button">Copy Link</button>
        </div>
      </div>

      <div class="sidebar-card">
        <div class="row" style="justify-content:space-between;margin-bottom:2px">
          <span class="panel-label">Scoreboard</span>
          <span class="hint">First to ${state.settings.targetScore}</span>
        </div>
        <div class="sidebar-scores">
          ${sorted
            .map((p, idx) => {
              const pct = Math.min(100, Math.round((p.score / Math.max(1, state.settings.targetScore)) * 100));
              return `
                <div class="sidebar-score-row">
                  <div class="row" style="justify-content:space-between;gap:8px">
                    <div class="player-meta">
                      <span class="hint" style="width:16px">#${idx + 1}</span>
                      <span class="player-name">${escapeHtml(p.name)}${p.id === playerId ? ' (You)' : ''}</span>
                      ${p.id === state.czarId ? '<span class="tag tag-czar">Czar</span>' : ''}
                      ${!p.online ? '<span class="tag tag-away">Away</span>' : ''}
                    </div>
                    <strong>${p.score}</strong>
                  </div>
                  <div class="score-track"><div class="score-fill" style="width:${pct}%"></div></div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="sidebar-card sidebar-chat-card">
        <div class="panel-label">Table Chat</div>
        <div class="desktop-chat-scroll">
          ${renderChatItemsHtml()}
        </div>
        <form class="sidebar-chat-form" id="desktop-chat-form">
          <input id="desktop-chat-input" class="input" type="text" maxlength="240" placeholder="Send a message…" autocomplete="off" />
          <button class="btn btn-primary btn-sm" type="submit">Send</button>
        </form>
      </div>
    </aside>
  `;
}

function renderGameTable(state: RoomState): string {
  const me = state.players.find((p) => p.id === playerId);
  const czar = state.players.find((p) => p.id === state.czarId);
  const isCzar = state.czarId === playerId;
  const isHost = state.hostId === playerId;
  const black = state.currentBlackCard;
  const pickCount = black?.pick ?? 1;
  const selectedCards = selectedCardIds
    .map((id) => myHand.find((c) => c.id === id))
    .filter((c): c is WhiteCard => !!c);

  const activeSpotlightSub =
    state.phase === 'judging'
      ? state.submissions.find((s) => s.submissionId === state.spotlightSubmissionId && s.revealed) ??
        [...state.submissions].reverse().find((s) => s.revealed)
      : state.phase === 'round_end' || state.phase === 'game_over'
        ? state.submissions.find((s) => s.submissionId === localSpotlightId) ??
          state.submissions.find((s) => s.submissionId === state.winnerSubmissionId) ??
          state.submissions.find((s) => s.submissionId === state.spotlightSubmissionId)
        : undefined;

  const promptPreviewCards =
    state.phase === 'picking'
      ? !isCzar
        ? selectedCards
        : []
      : activeSpotlightSub?.cards ?? [];

  const nonCzar = state.players.filter((p) => p.id !== state.czarId && !p.isLateJoiner);
  const submittedCount = nonCzar.filter((p) => p.hasSubmitted).length;
  const allRevealed = state.submissions.length > 0 && state.submissions.every((s) => s.revealed);

  let statusHeadline = '';
  if (state.phase === 'picking') {
    if (me?.isLateJoiner) {
      statusHeadline = 'Joining next round — sit tight!';
    } else if (isCzar) {
      statusHeadline = `You’re the Card Czar (${submittedCount}/${nonCzar.length} in)`;
    } else if (me?.hasSubmitted) {
      statusHeadline = `Locked in! Waiting for others (${submittedCount}/${nonCzar.length})`;
    } else {
      statusHeadline = pickCount === 1 ? 'Pick 1 white card' : `Pick ${pickCount} cards in order`;
    }
  } else if (state.phase === 'judging') {
    statusHeadline = isCzar
      ? allRevealed
        ? 'Tap your favorite to crown the winner!'
        : 'Tap each card stack to flip & reveal it'
      : `${czar?.name ?? 'Card Czar'} is judging…`;
  } else if (state.phase === 'round_end') {
    statusHeadline = `${state.winnerPlayerName ?? 'Winner'} won Round ${state.roundNumber}!`;
  } else if (state.phase === 'game_over') {
    const champ = [...state.players].sort((a, b) => b.score - a.score)[0];
    statusHeadline = `🏆 ${champ?.name ?? 'Winner'} wins the game!`;
  }

  return `
    <div class="desktop-stage-grid">
    <main class="table-wrap">
      <section class="prompt-section">
        ${
          black
            ? `
          <div class="cah-card black-card">
            <div>${formatBlackCardHtml(black, promptPreviewCards)}</div>
            <div class="black-footer">
              <span>${escapeHtml(black.packName || `${czar?.name ?? 'Czar'} is judging`)}</span>
              <span class="pick-badge">PICK ${pickCount}</span>
            </div>
          </div>
        `
            : ''
        }

        <div class="status-box ${state.phase === 'judging' && isCzar ? 'czar-turn' : ''}">
          <h2 class="status-title">${escapeHtml(statusHeadline)}</h2>
          <div class="progress-chips">
            ${state.players
              .map((p) => {
                const classes = ['chip'];
                if (p.id === state.czarId) classes.push('czar');
                else if (p.hasSubmitted && state.phase === 'picking') classes.push('done');
                if (!p.online) classes.push('away');
                const label =
                  p.id === state.czarId
                    ? `👑 ${p.name}`
                    : p.hasSubmitted && state.phase === 'picking'
                      ? `✓ ${p.name}`
                      : p.name;
                return `<span class="${classes.join(' ')}">${escapeHtml(label)} · ${p.score}</span>`;
              })
              .join('')}
          </div>
          ${
            state.phase === 'round_end' && (isHost || isCzar)
              ? `<button class="btn btn-primary" data-action="next-round">Start Next Round</button>`
              : ''
          }
          ${
            state.phase === 'game_over'
              ? isHost
                ? `<button class="btn btn-primary" data-action="restart-game">Play Again</button>`
                : `<p class="hint">Waiting for host to start a new game…</p>`
              : ''
          }
          ${
            pendingNotice && state.phase !== 'lobby'
              ? `<p class="hint">${escapeHtml(pendingNotice)}</p>`
              : ''
          }
        </div>
      </section>

      ${
        state.phase === 'picking' && !isCzar && !me?.isLateJoiner
          ? `
        <section>
          <div class="hand-grid">
            ${myHand
              .map((card) => {
                const orderIdx = selectedCardIds.indexOf(card.id);
                const isSelected = orderIdx >= 0;
                const isNewCard = !seenHandCardIds.has(card.id);
                return `
                  <button
                    class="cah-card white-card ${isSelected ? 'selected' : ''} ${me?.hasSubmitted ? 'locked' : ''} ${isNewCard ? 'deal-in' : ''}"
                    data-action="toggle-card"
                    data-card-id="${escapeHtml(card.id)}"
                    ${me?.hasSubmitted ? 'disabled' : ''}
                  >
                    <span>${escapeHtml(card.text)}</span>
                    <span class="card-brand">${escapeHtml(card.packName || 'Cards Against Humanity')}</span>
                    ${isSelected ? `<span class="order-badge">${orderIdx + 1}</span>` : ''}
                  </button>
                `;
              })
              .join('')}
          </div>
        </section>
      `
          : ''
      }

      ${
        state.phase === 'judging' || state.phase === 'round_end' || state.phase === 'game_over'
          ? `
        <section class="submission-grid">
          ${state.submissions
            .map((sub, i) => {
              const isWinner = state.winnerSubmissionId === sub.submissionId;
              if (!sub.revealed && state.phase === 'judging') {
                return `
                  <div class="submission-slot">
                    <button class="cah-card card-back ${isCzar ? 'czar-ready' : ''}" data-action="reveal-sub" data-sub-id="${escapeHtml(sub.submissionId)}" ${isCzar ? '' : 'disabled'}>
                      <strong>Submission #${i + 1}</strong>
                      <small>${isCzar ? 'Tap to flip' : 'Hidden until Czar flips'}</small>
                    </button>
                  </div>
                `;
              }
              const isSpotlight = activeSpotlightSub?.submissionId === sub.submissionId;
              return `
                <div class="submission-slot ${isWinner ? 'winner' : ''} ${isSpotlight ? 'spotlight' : ''} ${justRevealedIds.has(sub.submissionId) ? 'flipped' : ''}" data-action="spotlight-sub" data-sub-id="${escapeHtml(sub.submissionId)}" style="cursor:pointer">
                  <div class="submission-cards">
                    ${sub.cards.map((c) => `<div class="submission-card">${escapeHtml(c.text)}</div>`).join('')}
                  </div>
                  <div class="submission-owner">
                    <span>${
                      state.phase === 'judging'
                        ? `Entry #${i + 1}`
                        : `${isWinner ? '🏆 ' : ''}${escapeHtml(sub.playerName ?? 'Player')}`
                    }</span>
                    ${
                      state.phase === 'judging' && isCzar
                        ? `<button class="btn btn-primary btn-sm" data-action="pick-winner" data-sub-id="${escapeHtml(sub.submissionId)}">Pick Winner</button>`
                        : ''
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </section>
      `
          : ''
      }
    </main>
    ${renderDesktopSidebar(state)}
    </div>

    <div class="bottom-bar">
      <div class="bottom-bar-inner">
        <div class="reaction-strip">
          ${REACTION_EMOJIS.map(
            (e) => `<button class="emoji-btn" data-action="send-reaction" data-emoji="${e}" title="React ${e}">${e}</button>`,
          ).join('')}
        </div>
        ${
          state.phase === 'picking' && !isCzar && !me?.hasSubmitted && !me?.isLateJoiner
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
  const backdropClass = drawerJustOpened ? 'drawer-backdrop fade-in' : 'drawer-backdrop';

  if (activeDrawer === 'scores') {
    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    return `
      <div class="${backdropClass}" data-action="close-drawer">
        <aside class="${drawerClass}" role="dialog" aria-modal="true" aria-label="Scoreboard">
          <div class="sheet-grabber"></div>
          <div class="drawer-header">
            <h3>Scoreboard · First to ${state.settings.targetScore}</h3>
            <button class="ios-done-btn" data-action="close-drawer" type="button">Done</button>
          </div>
          <div class="drawer-body">
            ${sorted
              .map(
                (p, idx) => `
              <div class="player-row">
                <div class="player-meta">
                  <strong>#${idx + 1}</strong>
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
      <div class="${backdropClass}" data-action="close-drawer">
        <aside class="${drawerClass}" role="dialog" aria-modal="true" aria-label="Table Chat">
          <div class="sheet-grabber"></div>
          <div class="drawer-header">
            <h3>Table Chat</h3>
            <button class="ios-done-btn" data-action="close-drawer" type="button">Done</button>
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
      <div class="${backdropClass}" data-action="close-drawer">
        <aside class="${drawerClass}" role="dialog" aria-modal="true" aria-label="Host Controls">
          <div class="sheet-grabber"></div>
          <div class="drawer-header">
            <h3>Host Controls</h3>
            <button class="ios-done-btn" data-action="close-drawer" type="button">Done</button>
          </div>
          <div class="drawer-body">
            <p class="hint">Use these if someone goes AFK or iOS suspends their phone.</p>
            ${
              state.phase !== 'lobby' && state.phase !== 'game_over'
                ? `<button class="btn btn-primary" data-action="force-advance" type="button">Force Advance Round</button>`
                : ''
            }
            <button class="btn" data-action="copy-invite" type="button">Copy Invite Link</button>
            <button class="btn btn-danger" data-action="restart-game" type="button">Reset to Lobby</button>
            <div class="panel-label" style="margin-top:12px">Kick Player</div>
            ${state.players
              .filter((p) => p.id !== playerId)
              .map(
                (p) => `
              <div class="player-row">
                <span class="player-name">${escapeHtml(p.name)}</span>
                <button class="btn btn-danger btn-sm" data-action="kick-player" data-target="${escapeHtml(p.id)}" type="button">Kick</button>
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

function renderDraftScreen(state: RoomState): string {
  const me = state.players.find((p) => p.id === playerId);
  const target = state.settings.handSize;
  const pool = myDraftPool;
  const alreadyDrafted = !!me?.hasDrafted;
  const readyCount = state.players.filter((p) => p.hasDrafted).length;
  const isHost = state.hostId === playerId;

  if (alreadyDrafted && state.phase === 'drafting') {
    return `
      <main class="table-wrap">
        <div class="status-box">
          <h2 class="status-title">Starting hand locked in! (${readyCount}/${state.players.length} ready)</h2>
          <p class="hint">Waiting for the rest of the table to pick their ${target} cards…</p>
          <div class="progress-chips">
            ${state.players
              .map((p) => {
                const classes = ['chip'];
                if (p.hasDrafted) classes.push('done');
                if (!p.online) classes.push('away');
                return `<span class="${classes.join(' ')}">${p.hasDrafted ? '✓ ' : ''}${escapeHtml(p.name)}</span>`;
              })
              .join('')}
          </div>
          ${
            isHost
              ? `<button class="btn btn-sm" data-action="force-advance" style="align-self:flex-start">Start Round 1 Now</button>`
              : ''
          }
        </div>
        <div class="hand-grid">
          ${myHand
            .map(
              (card) => `
            <div class="cah-card white-card locked">
              <span>${escapeHtml(card.text)}</span>
              <span class="card-brand">${escapeHtml(card.packName || 'Cards Against Humanity')}</span>
            </div>
          `,
            )
            .join('')}
        </div>
      </main>
    `;
  }

  return `
    <div class="desktop-stage-grid">
    <main class="table-wrap">
      <div class="status-box">
        <div class="row" style="justify-content:space-between;flex-wrap:wrap">
          <div>
            <h2 class="status-title">Draw Your Starting Hand</h2>
            <p class="hint" style="margin-top:4px">Tap <strong>${target}</strong> face-down cards from the spare pile to draw them into your hand. Drawn cards are yours to keep.</p>
          </div>
          <span class="pick-badge" style="font-size:13px;padding:6px 12px">${draftSelectedIds.length} / ${target}</span>
        </div>
        ${
          state.phase === 'drafting'
            ? `<div class="progress-chips">
                ${state.players
                  .map((p) => {
                    const classes = ['chip'];
                    if (p.hasDrafted) classes.push('done');
                    if (!p.online) classes.push('away');
                    return `<span class="${classes.join(' ')}">${p.hasDrafted ? '✓ ' : ''}${escapeHtml(p.name)}</span>`;
                  })
                  .join('')}
              </div>`
            : `<p class="hint">You joined mid-round — draw ${target} spare cards now to play next round!</p>`
        }
      </div>

      ${
        pool.length === 0
          ? `<div class="status-box"><p class="hint">Shuffling the spare pile…</p></div>`
          : `<div class="draft-spare-grid">
              ${pool
                .map((card, i) => {
                  const idx = draftSelectedIds.indexOf(card.id);
                  const isDrawn = idx >= 0;
                  const doneDrawing = draftSelectedIds.length >= target;
                  if (isDrawn) {
                    return `<div class="draft-tile draft-tile-drawn" aria-label="Drawn card ${idx + 1}">✓ ${idx + 1}</div>`;
                  }
                  return `
                    <button
                      class="draft-tile draft-tile-back"
                      data-action="toggle-draft-card"
                      data-card-id="${escapeHtml(card.id)}"
                      ${doneDrawing ? 'disabled' : ''}
                      type="button"
                    >
                      <span>#${i + 1}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
            ${
              draftSelectedIds.length > 0
                ? `<div class="draft-drawn-strip">
                    ${[...draftSelectedIds]
                      .reverse()
                      .map((id) => {
                        const card = pool.find((c) => c.id === id);
                        if (!card) return '';
                        const orderNum = draftSelectedIds.indexOf(id) + 1;
                        const flippedClass = justFlippedDraftIds.has(card.id) ? 'just-flipped' : '';
                        return `
                          <div class="cah-card white-card selected locked ${flippedClass}">
                            <span>${escapeHtml(card.text)}</span>
                            <span class="card-brand">${escapeHtml(card.packName || 'Cards Against Humanity')}</span>
                            <span class="order-badge">${orderNum}</span>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>`
                : `<p class="hint" style="text-align:center;margin:4px 0">Tap any face-down tile above to draw your cards.</p>`
            }`
      }
    </main>
    ${renderDesktopSidebar(state)}
    </div>

    <div class="bottom-bar">
      <div class="bottom-bar-inner">
        <button class="btn btn-sm" data-action="randomize-draft" ${pool.length >= target && draftSelectedIds.length < target ? '' : 'disabled'}>
          Draw Rest
        </button>
        <button class="btn btn-primary" data-action="submit-draft" ${draftSelectedIds.length === target ? '' : 'disabled'}>
          Continue (${draftSelectedIds.length}/${target})
        </button>
      </div>
    </div>
  `;
}

function render(): void {
  if (!roomState) {
    appEl.innerHTML = `<div class="app-shell">${renderHome()}</div>`;
    return;
  }

  // Preserve horizontal carousel scroll positions across re-renders.
  const prevHandScroll = document.querySelector('.hand-grid')?.scrollLeft ?? 0;
  const prevSubScroll = document.querySelector('.submission-grid')?.scrollLeft ?? 0;
  const prevDraftScroll = document.querySelector('.draft-drawn-strip')?.scrollLeft ?? 0;

  // Preserve chat draft text & focus across background re-renders.
  const prevChatInput = document.getElementById('chat-input') as HTMLInputElement | null;
  const chatDraft = prevChatInput?.value ?? '';
  const chatHadFocus = prevChatInput !== null && document.activeElement === prevChatInput;
  const chatSelStart = prevChatInput?.selectionStart ?? null;
  const chatSelEnd = prevChatInput?.selectionEnd ?? null;

  const prevDesktopInput = document.getElementById('desktop-chat-input') as HTMLInputElement | null;
  const desktopDraft = prevDesktopInput?.value ?? '';
  const desktopHadFocus = prevDesktopInput !== null && document.activeElement === prevDesktopInput;
  const desktopSelStart = prevDesktopInput?.selectionStart ?? null;
  const desktopSelEnd = prevDesktopInput?.selectionEnd ?? null;

  const me = roomState.players.find((p) => p.id === playerId);
  const showDraft =
    roomState.phase === 'drafting' ||
    (roomState.phase !== 'lobby' &&
      roomState.phase !== 'game_over' &&
      !me?.hasDrafted &&
      myDraftPool.length > 0);

  const phaseWrapClass = phaseJustChanged ? 'phase-view phase-enter' : 'phase-view';

  appEl.innerHTML = `
    <div class="app-shell">
      ${renderHeader(roomState)}
      <div class="${phaseWrapClass}">
        ${
          roomState.phase === 'lobby'
            ? renderLobby(roomState)
            : showDraft
              ? renderDraftScreen(roomState)
              : renderGameTable(roomState)
        }
      </div>
      ${renderDrawer(roomState)}
    </div>
  `;

  // Restore horizontal carousel scroll positions (draft strip resets to 0 on new flip so newest card is visible).
  const nextHandEl = document.querySelector('.hand-grid');
  if (nextHandEl && prevHandScroll > 0) nextHandEl.scrollLeft = prevHandScroll;
  const nextSubEl = document.querySelector('.submission-grid');
  if (nextSubEl && prevSubScroll > 0) nextSubEl.scrollLeft = prevSubScroll;
  const nextDraftEl = document.querySelector('.draft-drawn-strip');
  if (nextDraftEl && justFlippedDraftIds.size === 0 && prevDraftScroll > 0) {
    nextDraftEl.scrollLeft = prevDraftScroll;
  }

  // Consume one-shot animation flags after painting.
  drawerJustOpened = false;
  phaseJustChanged = false;
  justRevealedIds.clear();
  justFlippedDraftIds.clear();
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

  const nextDesktopInput = document.getElementById('desktop-chat-input') as HTMLInputElement | null;
  if (nextDesktopInput && desktopDraft) {
    nextDesktopInput.value = desktopDraft;
    if (desktopHadFocus) {
      nextDesktopInput.focus();
      if (desktopSelStart !== null && desktopSelEnd !== null) {
        nextDesktopInput.setSelectionRange(desktopSelStart, desktopSelEnd);
      }
    }
  } else if (nextDesktopInput && desktopHadFocus) {
    nextDesktopInput.focus();
  }

  const desktopScroll = document.querySelector('.desktop-chat-scroll');
  if (desktopScroll) desktopScroll.scrollTop = desktopScroll.scrollHeight;
}

// ---------- Event Delegation ----------
appEl.addEventListener('click', async (ev) => {
  const target = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
  if (!target) return;
  const action = target.dataset.action;

  switch (action) {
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
      client.joinRoom(code, transportMode);
      break;
    }
    case 'resume-room': {
      const name = ensurePlayerName() ?? 'Player';
      client.setPlayerName(name);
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
    case 'toggle-draft-card': {
      if (!roomState) return;
      const id = target.dataset.cardId;
      if (!id) return;
      const targetSize = roomState.settings.handSize;
      // Blind draw: once drawn, cards stay in your hand.
      if (draftSelectedIds.includes(id) || draftSelectedIds.length >= targetSize) {
        return;
      }
      draftSelectedIds.push(id);
      justFlippedDraftIds.add(id);
      sfx.playCardFlip();
      render();
      break;
    }
    case 'randomize-draft': {
      if (!roomState) return;
      const targetSize = roomState.settings.handSize;
      if (draftSelectedIds.length >= targetSize) return;
      const poolIds = myDraftPool.map((c) => c.id);
      const selectedSet = new Set(draftSelectedIds);
      const remaining = poolIds.filter((id) => !selectedSet.has(id));
      for (let i = remaining.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = remaining[i];
        remaining[i] = remaining[j];
        remaining[j] = tmp;
      }
      const need = targetSize - draftSelectedIds.length;
      const drawn = remaining.slice(0, need);
      draftSelectedIds = [...draftSelectedIds, ...drawn];
      drawn.forEach((id) => justFlippedDraftIds.add(id));
      sfx.playCardFlip();
      render();
      break;
    }
    case 'submit-draft': {
      if (!roomState) return;
      const cards = draftSelectedIds
        .map((id) => myDraftPool.find((c) => c.id === id))
        .filter((c): c is WhiteCard => !!c);
      if (cards.length !== roomState.settings.handSize) return;
      sfx.playCardSubmit();
      draftSelectedIds = [];
      client.submitDraft(cards);
      break;
    }
    case 'toggle-card': {
      if (!roomState?.currentBlackCard) return;
      const id = target.dataset.cardId;
      if (!id) return;
      const pick = roomState.currentBlackCard.pick;
      const idx = selectedCardIds.indexOf(id);
      if (idx >= 0) {
        selectedCardIds.splice(idx, 1);
      } else if (selectedCardIds.length < pick) {
        selectedCardIds.push(id);
      } else if (pick === 1) {
        selectedCardIds = [id];
      } else {
        showToast(`You already picked ${pick} cards. Tap one to deselect.`);
      }
      sfx.playCardSelect();
      render();
      break;
    }
    case 'submit-cards': {
      const cards = selectedCardIds
        .map((id) => myHand.find((c) => c.id === id))
        .filter((c): c is WhiteCard => !!c);
      if (cards.length === 0) return;
      sfx.playCardSubmit();
      selectedCardIds = [];
      client.submitCards(cards);
      break;
    }
    case 'reveal-sub': {
      const subId = target.dataset.subId;
      if (subId) client.revealSubmission(subId);
      break;
    }
    case 'spotlight-sub': {
      if (!roomState) return;
      const subId = target.dataset.subId;
      if (!subId) return;
      if (roomState.phase === 'judging') {
        if (roomState.czarId === playerId || roomState.hostId === playerId) {
          client.spotlightSubmission(subId);
        } else {
          localSpotlightId = subId;
          render();
        }
      } else if (roomState.phase === 'round_end' || roomState.phase === 'game_over') {
        localSpotlightId = subId;
        render();
      }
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
      if (target.classList.contains('drawer-backdrop') && ev.target !== target) {
        return;
      }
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
      justRevealedIds.clear();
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
  if (form.id === 'chat-form' || form.id === 'desktop-chat-form') {
    ev.preventDefault();
    const inputId = form.id === 'desktop-chat-form' ? 'desktop-chat-input' : 'chat-input';
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    if (input?.value.trim()) {
      client.sendChat(input.value);
      input.value = '';
    }
  }
});

// Initial render
render();

// Keep ESLint/TS happy if lastPhase is used only for debugging transitions.
void lastPhase;
