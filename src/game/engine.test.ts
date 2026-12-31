import { describe, expect, it } from 'vitest';
import { parseCardPacksJson } from '../data/importer';
import type { CardPack } from '../data/types';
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
  revealSubmission,
  setPlayerOnline,
  startGame,
  startNextRound,
  submitCards,
  updateSettings,
} from './engine';

const testPack: CardPack = {
  id: 'test-pack',
  name: 'Test Pack',
  black: [
    { id: 'b1', text: 'Pick one: _.', pick: 1 },
    { id: 'b2', text: 'Pick two: _ and _.', pick: 2 },
  ],
  white: [
    { id: 'w1', text: 'One' },
    { id: 'w2', text: 'Two' },
    { id: 'w3', text: 'Three' },
    { id: 'w4', text: 'Four' },
  ],
};

const fixedRng = () => 0.1;

describe('game engine', () => {
  it('runs a full anonymous round, reveals, crowns winner, and handles game over', () => {
    let state = createInitialRoomState('ABCD', 'p1', 'Alice', [testPack], 1000);
    state = addOrReconnectPlayer(state, 'p2', 'Bob', 1001).state;
    state = addOrReconnectPlayer(state, 'p3', 'Cara', 1002).state;
    state = updateSettings(state, { targetScore: 3 }, 1003);
    state = startGame(state, [testPack], fixedRng, 1004);
    expect(state.phase).toBe('drafting');

    state = startNextRound(state, [testPack], fixedRng, 1004);
    expect(state.phase).toBe('picking');
    expect(state.czarId).toBe('p1');

    let owners: Record<string, { playerId: string; playerName: string }> = {};
    const subBob = submitCards(state, 'p2', [{ id: 'w1', text: 'One' }], owners, fixedRng, 1005);
    expect(subBob.accepted).toBe(true);
    state = subBob.state;
    owners = subBob.ownerMap;
    expect(state.phase).toBe('picking');

    const subCara = submitCards(state, 'p3', [{ id: 'w2', text: 'Two' }], owners, fixedRng, 1006);
    expect(subCara.accepted).toBe(true);
    state = subCara.state;
    owners = subCara.ownerMap;

    // Transitions to judging and hides owners.
    expect(state.phase).toBe('judging');
    expect(state.submissions.every((s) => s.playerId === undefined)).toBe(true);

    const targetSub = state.submissions[0].submissionId;
    state = revealSubmission(state, targetSub, 1007);
    expect(state.submissions[0].revealed).toBe(true);
    expect(state.spotlightSubmissionId).toBe(targetSub);

    state = pickWinner(state, targetSub, owners, 1008);
    expect(state.spotlightSubmissionId).toBe(targetSub);
    expect(state.phase).toBe('round_end');
    expect(state.winnerPlayerId).toBeDefined();
    expect(state.submissions.every((s) => !!s.playerName)).toBe(true);

    // Reaching targetScore triggers game_over.
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === state.winnerPlayerId ? { ...p, score: 2 } : p,
      ),
    };
    state = startNextRound(state, [testPack], fixedRng, 1009);
    const nonCzar = state.players.filter((p) => p.id !== state.czarId);
    owners = {};
    for (const p of nonCzar) {
      const pick = state.currentBlackCard!.pick;
      const cards = testPack.white.slice(0, pick);
      const r = submitCards(state, p.id, cards, owners, fixedRng, 1010);
      state = r.state;
      owners = r.ownerMap;
    }
    const winSub = state.submissions.find((s) => owners[s.submissionId]?.playerId === nonCzar[0].id);
    expect(winSub).toBeDefined();
    state = {
      ...state,
      players: state.players.map((p) => (p.id === nonCzar[0].id ? { ...p, score: 2 } : p)),
    };
    state = pickWinner(state, winSub!.submissionId, owners, 1011);
    expect(state.phase).toBe('game_over');
  });

  it('deals disjoint unique white cards and never duplicates held cards when deck runs low', () => {
    // 4 cards in testPack: w1, w2, w3, w4
    const p1 = drawWhiteCards([testPack], ['test-pack'], [], 2, fixedRng, []);
    expect(new Set(p1.drawn.map((c) => c.id)).size).toBe(2);

    const p2 = drawWhiteCards(
      [testPack],
      ['test-pack'],
      p1.usedWhiteIds,
      2,
      fixedRng,
      p1.drawn.map((c) => c.id),
    );
    const p1Ids = new Set(p1.drawn.map((c) => c.id));
    expect(p2.drawn.every((c) => !p1Ids.has(c.id))).toBe(true);

    // Suppose w1 and w2 were already played/used and only w3 is currently held.
    // Drawing 1 card must give w4 (neither used nor held).
    const p3 = drawWhiteCards([testPack], ['test-pack'], ['w1', 'w2', 'w3'], 1, fixedRng, ['w3']);
    expect(p3.drawn[0].id).toBe('w4');

    // Deck exhausted now: recycle discard pile WITHOUT stealing w3 (currently held).
    const p4 = drawWhiteCards([testPack], ['test-pack'], ['w1', 'w2', 'w3', 'w4'], 1, fixedRng, ['w3']);
    expect(p4.drawn[0].id).not.toBe('w3');
  });

  it('handles starting hand draft and returns unpicked cards to deck', () => {
    let state = createInitialRoomState('DRFT', 'p1', 'Alice', [testPack], 100);
    state = addOrReconnectPlayer(state, 'p2', 'Bob', 101).state;
    state = startGame(state, [testPack], fixedRng, 102);
    expect(state.phase).toBe('drafting');

    state = { ...state, usedWhiteIds: ['w1', 'w2', 'w3', 'w4'] };
    const first = completePlayerDraft(state, 'p1', ['w1', 'w2'], ['w1', 'w2', 'w3'], 103);
    expect(first.allReady).toBe(false);
    expect(first.state.usedWhiteIds).not.toContain('w3');
    expect(first.state.usedWhiteIds).toContain('w1');

    const second = completePlayerDraft(first.state, 'p2', ['w4'], ['w4'], 104);
    expect(second.allReady).toBe(true);
  });

  it('handles late joiners and promotes them next round', () => {
    let state = createInitialRoomState('ROOM', 'p1', 'Alice', [testPack], 100);
    state = addOrReconnectPlayer(state, 'p2', 'Bob', 101).state;
    state = startGame(state, [testPack], fixedRng, 102);

    state = addOrReconnectPlayer(state, 'p3', 'LateLou', 103).state;
    expect(state.players.find((p) => p.id === 'p3')?.isLateJoiner).toBe(true);

    state = startNextRound(state, [testPack], fixedRng, 200);
    expect(state.players.find((p) => p.id === 'p3')?.isLateJoiner).toBe(false);
  });

  it('does not bump state version on redundant online heartbeats', () => {
    const state = createInitialRoomState('HEART', 'p1', 'Alice', [testPack], 100);
    const afterOnline = setPlayerOnline(state, 'p1', true, 200);
    expect(afterOnline).toBe(state);
    expect(afterOnline.version).toBe(state.version);

    const afterOffline = setPlayerOnline(state, 'p1', false, 201);
    expect(afterOffline).not.toBe(state);
    expect(afterOffline.version).toBe(state.version + 1);
    expect(setPlayerOnline(afterOffline, 'p1', false, 202)).toBe(afterOffline);
  });

  it('promotes the lowest-ID online player on host failover', () => {
    let state = createInitialRoomState('FAIL', 'p3', 'Host', [testPack], 100);
    state = addOrReconnectPlayer(state, 'p1', 'Alpha', 101).state;
    state = addOrReconnectPlayer(state, 'p2', 'Beta', 102).state;

    state = setPlayerOnline(state, 'p3', false, 200);
    const promoted = promoteNewHost(state, 201);
    expect(promoted.hostId).toBe('p1');
  });

  it('advances on timer expiry and force advance without soft-locks', () => {
    let state = createInitialRoomState('TIME', 'p1', 'Alice', [testPack], 100);
    state = addOrReconnectPlayer(state, 'p2', 'Bob', 101).state;
    state = updateSettings(state, { roundTimerSeconds: 30 }, 102);
    state = startGame(state, [testPack], fixedRng, 1000);
    state = startNextRound(state, [testPack], fixedRng, 1000);

    // No submissions yet -> starts next round when timer expires
    const expired = handleTimerExpiry(state, [testPack], fixedRng, 40_000);
    expect(expired.roundNumber).toBe(2);

    const forced = forceAdvanceRound(expired, [testPack], fixedRng, 41_000);
    expect(forced.roundNumber).toBe(3);

    // Kick drops below 2 players -> returns to lobby
    const afterKick = kickPlayer(forced, 'p2', [testPack], fixedRng, 42_000);
    expect(afterKick.phase).toBe('lobby');
  });
});

describe('JSON Against Humanity importer', () => {
  it('parses multi-pack JSON format and normalizes blanks & entities', () => {
    const sample = JSON.stringify([
      {
        name: 'Custom Adult Pack',
        black: [{ text: 'Why is ___ &amp; ___ broken?', pick: 2 }],
        white: [{ text: 'Bad &quot;ideas&quot;' }, 'Plain string'],
      },
    ]);
    const packs = parseCardPacksJson(sample);
    expect(packs).toHaveLength(1);
    expect(packs[0].black[0]).toMatchObject({ text: 'Why is _ & _ broken?', pick: 2 });
    expect(packs[0].white.map((c) => c.text)).toEqual(['Bad "ideas"', 'Plain string']);
  });

  it('parses legacy blackCards/whiteCards format', () => {
    const sample = JSON.stringify({
      blackCards: [{ text: 'Legacy ____.', pick: 1 }],
      whiteCards: ['Legacy answer'],
    });
    const packs = parseCardPacksJson(sample, 'Legacy');
    expect(packs[0].name).toBe('Legacy');
    expect(packs[0].black[0].text).toBe('Legacy _.');
    expect(packs[0].white[0].text).toBe('Legacy answer');
  });
});
