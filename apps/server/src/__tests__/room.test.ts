import { describe, expect, it } from 'vitest';
import {
  nextInt,
  type GameState,
} from '@notn/engine';
import type {
  GameAction,
  PlayerGameView,
  ServerMessage,
} from '@notn/shared';
import {
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from '../room-code.js';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from '../room-host.js';

class InMemoryDurableStorage implements RoomStorageAdapter {
  private map = new Map<string, unknown>();
  public alarmAt: number | null = null;

  async get<T>(key: string): Promise<T | undefined> {
    const val = this.map.get(key);
    return val === undefined ? undefined : (JSON.parse(JSON.stringify(val)) as T);
  }

  async put<T>(key: string, value: T): Promise<void> {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }

  async setAlarm(timestampMs: number): Promise<void> {
    this.alarmAt = timestampMs;
  }

  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

class MockSocket implements RoomConnection {
  public meta: ConnectionMeta | null = null;
  public closed = false;
  public closeCode?: number;
  public closeReason?: string;
  public rawMessages: string[] = [];
  public parsedMessages: ServerMessage[] = [];
  public latestView: PlayerGameView | null = null;
  public playerId: string | null = null;

  constructor(public readonly id: string) {}

  send(payload: string): void {
    this.rawMessages.push(payload);
    const parsed = JSON.parse(payload) as ServerMessage;
    this.parsedMessages.push(parsed);
    if (parsed.type === 'WELCOME') {
      this.playerId = parsed.playerId;
    } else if (parsed.type === 'STATE') {
      this.latestView = parsed.view;
    }
  }

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.closeCode = code;
    this.closeReason = reason;
  }

  getMeta(): ConnectionMeta | null {
    return this.meta;
  }

  setMeta(meta: ConnectionMeta): void {
    this.meta = meta;
  }
}

class TestRoomHarness {
  public storage = new InMemoryDurableStorage();
  public sockets = new Map<string, MockSocket>();
  public clock = 10_000;
  public host: RoomHost;
  private sockSeq = 1;

  constructor(public readonly roomCode = 'ABCD', seed = 42) {
    this.host = this.createHost(seed);
  }

  private createHost(seed?: number): RoomHost {
    return new RoomHost({
      roomCode: this.roomCode,
      storage: this.storage,
      getConnections: () =>
        Array.from(this.sockets.values()).filter((s) => !s.closed),
      now: () => this.clock,
      seed,
    });
  }

  /** Simulates a Cloudflare Durable Object eviction / cold restart from storage. */
  simulateRestart(): void {
    this.sockets.clear();
    this.host = this.createHost();
  }

  async connect(sessionToken: string, name?: string): Promise<MockSocket> {
    const sock = new MockSocket(`conn-${this.sockSeq++}`);
    this.sockets.set(sock.id, sock);
    await this.host.onConnect(sock);
    await this.host.onMessage(
      sock,
      JSON.stringify({ type: 'HELLO', sessionToken, ...(name ? { name } : {}) }),
    );
    return sock;
  }

  async disconnect(sock: MockSocket): Promise<void> {
    sock.closed = true;
    await this.host.onClose(sock);
    this.sockets.delete(sock.id);
  }

  async sendAction(sock: MockSocket, action: GameAction): Promise<void> {
    this.clock += 50;
    await this.host.onMessage(sock, JSON.stringify({ type: 'ACTION', action }));
  }

  async triggerAlarm(): Promise<void> {
    if (this.storage.alarmAt !== null) {
      this.clock = Math.max(this.clock + 10, this.storage.alarmAt);
    } else {
      this.clock += 5_000;
    }
    await this.host.onAlarm();
  }
}

function chooseBotActionFromSocketView(
  view: PlayerGameView,
  playerId: string,
  botSeed: number,
): { action: GameAction; nextSeed: number } | null {
  let seed = botSeed;
  const prompt = view.prompt;
  const stepId = view.stepId;
  if (!prompt) return null;

  switch (prompt.kind) {
    case 'HOUSE_VIEW':
      if (prompt.ready) return null;
      return { action: { type: 'READY_HOUSE_VIEW', playerId, stepId }, nextSeed: seed };

    case 'DRAFT_PICK': {
      if (prompt.alreadyPicked) return null;
      const pack = view.self!.draftPack!;
      const idx = nextInt(seed, pack.length);
      seed = idx.nextSeed;
      return {
        action: { type: 'DRAFT_PICK', playerId, cardId: pack[idx.value]!.id, stepId },
        nextSeed: seed,
      };
    }

    case 'DECLARE_PHASE': {
      if (!prompt.canAct || prompt.alreadyDeclared) return null;
      const chosen: string[] = [];
      for (const id of prompt.matchingCardIds) {
        const r = nextInt(seed, 4);
        seed = r.nextSeed;
        if (r.value > 0) chosen.push(id);
      }
      return {
        action: { type: 'DECLARE_PHASE_CARDS', playerId, cardIds: chosen, stepId },
        nextSeed: seed,
      };
    }

    case 'PICK_TARGET': {
      const idx = nextInt(seed, prompt.validTargetIds.length);
      seed = idx.nextSeed;
      return {
        action: {
          type: 'SELECT_TARGET',
          playerId,
          targetId: prompt.validTargetIds[idx.value]!,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'PICK_TWO_TARGETS': {
      const pool = [...prompt.validTargetIds];
      const a = nextInt(seed, pool.length);
      seed = a.nextSeed;
      const [targetAId] = pool.splice(a.value, 1);
      const b = nextInt(seed, pool.length);
      seed = b.nextSeed;
      return {
        action: {
          type: 'SELECT_TWO_TARGETS',
          playerId,
          targetAId: targetAId!,
          targetBId: pool[b.value]!,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'DECIDE_SWAP': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: { type: 'SHAPESHIFTER_DECIDE', playerId, swap: r.value === 1, stepId },
        nextSeed: seed,
      };
    }

    case 'GRAVE_DIGGER_PICK': {
      const idx = nextInt(seed, prompt.offeredCards.length);
      seed = idx.nextSeed;
      const card = prompt.offeredCards[idx.value]!;
      const canPlay = prompt.immediatelyPlayableCardIds.includes(card.id);
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: {
          type: 'GRAVE_DIGGER_PICK',
          playerId,
          cardId: card.id,
          playImmediately: canPlay && r.value === 1,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'DECIDE_REVEAL': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: { type: 'TROUBLEMAKER_DECIDE', playerId, reveal: r.value === 1, stepId },
        nextSeed: seed,
      };
    }

    case 'SPIRIT_MERCHANT_PEEK': {
      const idx = nextInt(seed, prompt.validTargetIds.length);
      seed = idx.nextSeed;
      const targetId = prompt.validTargetIds[idx.value]!;
      const pub = view.players.find((p) => p.id === targetId)!;
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      if (pub.tokenCount > 0 && r.value === 1) {
        const t = nextInt(seed, pub.tokenCount);
        seed = t.nextSeed;
        return {
          action: {
            type: 'SPIRIT_MERCHANT_PEEK',
            playerId,
            targetId,
            peekType: 'TOKEN',
            tokenIndex: t.value,
            stepId,
          },
          nextSeed: seed,
        };
      }
      return {
        action: {
          type: 'SPIRIT_MERCHANT_PEEK',
          playerId,
          targetId,
          peekType: 'HOUSE',
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'SPIRIT_MERCHANT_SWAP': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      if (r.value === 1) {
        const my = nextInt(seed, prompt.myTokenCount);
        seed = my.nextSeed;
        const their = nextInt(seed, prompt.theirTokenCount);
        seed = their.nextSeed;
        return {
          action: {
            type: 'SPIRIT_MERCHANT_SWAP',
            playerId,
            swap: true,
            myTokenIndex: my.value,
            theirTokenIndex: their.value,
            stepId,
          },
          nextSeed: seed,
        };
      }
      return {
        action: { type: 'SPIRIT_MERCHANT_SWAP', playerId, swap: false, stepId },
        nextSeed: seed,
      };
    }

    case 'THIEF_STEAL': {
      const r = nextInt(seed, 3);
      seed = r.nextSeed;
      if (r.value === 0) {
        return {
          action: { type: 'THIEF_STEAL', playerId, targetId: null, stepId },
          nextSeed: seed,
        };
      }
      const idx = nextInt(seed, prompt.validTargetIds.length);
      seed = idx.nextSeed;
      const targetId = prompt.validTargetIds[idx.value]!;
      const pub = view.players.find((p) => p.id === targetId)!;
      const t = nextInt(seed, pub.tokenCount);
      seed = t.nextSeed;
      return {
        action: {
          type: 'THIEF_STEAL',
          playerId,
          targetId,
          theirTokenIndex: t.value,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'SHINOBI_DECIDE_KILL': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: { type: 'SHINOBI_DECIDE', playerId, kill: r.value === 1, stepId },
        nextSeed: seed,
      };
    }

    case 'REACT_TO_KILL': {
      if (prompt.playableReactionCardIds.length === 0) {
        return {
          action: { type: 'REACT_TO_KILL', playerId, cardId: null, stepId },
          nextSeed: seed,
        };
      }
      const idx = nextInt(seed, prompt.playableReactionCardIds.length);
      seed = idx.nextSeed;
      return {
        action: {
          type: 'REACT_TO_KILL',
          playerId,
          cardId: prompt.playableReactionCardIds[idx.value]!,
          stepId,
        },
        nextSeed: seed,
      };
    }

    default:
      return null;
  }
}

function assertWirePayloadHasNoLeaks(
  rawPayload: string,
  state: GameState,
  viewerId: string | null,
): void {
  const msg = JSON.parse(rawPayload) as ServerMessage;
  if (msg.type !== 'STATE') return;
  const view = msg.view;

  // Never leak opaque token IDs anywhere on the wire
  if (rawPayload.includes('"tok-') || rawPayload.includes('"extra-tok-')) {
    throw new Error(`Wire payload leaked opaque token ID to viewer=${String(viewerId)}`);
  }

  // Never leak individual hasSubmitted lock state
  if (rawPayload.includes('"hasSubmitted"')) {
    throw new Error(`Wire payload leaked hasSubmitted to viewer=${String(viewerId)}`);
  }

  // Never leak unrevealed opponent Houses or pre-GameOver token values
  for (const pub of view.players) {
    const p = state.players.find((sp) => sp.id === pub.id);
    if (!p) continue;
    if (!p.houseRevealed && pub.revealedHouse !== null) {
      throw new Error(`Wire payload leaked unrevealed House of ${p.id} to ${String(viewerId)}`);
    }
    if (state.phase !== 'GAME_OVER' && (pub.finalTokens !== null || pub.finalScore !== null)) {
      throw new Error(`Wire payload leaked pre-GameOver tokens of ${p.id} to ${String(viewerId)}`);
    }
  }

  // Never leak private log entries to unauthorized sockets
  for (const entry of view.log) {
    const authEntry = state.log.find((e) => e.id === entry.id);
    if (!authEntry) continue;
    if (authEntry.visibility !== 'PUBLIC') {
      if (viewerId === null || !authEntry.visibility.only.includes(viewerId)) {
        throw new Error(`Wire payload leaked private log ${entry.id} to ${String(viewerId)}`);
      }
    }
  }

  // Never leak secret Ninja cards (other hands, draftPacks, discard, setAside)
  const round = state.round;
  if (round) {
    const { log: _log, ...viewNoLog } = view;
    const bodyStr = JSON.stringify(viewNoLog);
    const allowedIds = new Set<string>();
    for (const rec of round.playedCards) allowedIds.add(rec.card.id);
    if (viewerId !== null) {
      const me = state.players.find((p) => p.id === viewerId);
      if (me) {
        for (const c of me.hand) allowedIds.add(c.id);
        for (const c of round.draftPacks[viewerId] ?? []) allowedIds.add(c.id);
        for (const k of me.knowledge) {
          if (k.kind === 'MYSTIC_PEEK' && k.ninjaCard) allowedIds.add(k.ninjaCard.id);
          if (k.kind === 'GRAVE_DIGGER_PICK') allowedIds.add(k.pickedCard.id);
        }
        if (
          round.pendingAction?.kind === 'GRAVE_DIGGER_PICK' &&
          round.pendingAction.actorId === viewerId
        ) {
          for (const c of round.pendingAction.offeredCards) allowedIds.add(c.id);
        }
      }
    }

    const checkHidden = (cardId: string, label: string) => {
      if (!allowedIds.has(cardId) && bodyStr.includes(`"${cardId}"`)) {
        throw new Error(
          `Wire payload leaked hidden card "${cardId}" (${label}) to viewer=${String(viewerId)}`,
        );
      }
    };
    for (const p of state.players) {
      if (p.id !== viewerId) {
        for (const c of p.hand) checkHidden(c.id, `${p.id}.hand`);
      }
    }
    for (const [pid, pack] of Object.entries(round.draftPacks)) {
      if (pid !== viewerId) {
        for (const c of pack) checkHidden(c.id, `${pid}.draftPack`);
      }
    }
    for (const c of round.discard) checkHidden(c.id, 'discard');
    for (const c of round.setAside) checkHidden(c.id, 'setAside');
  }
}

describe('Room Code Utilities', () => {
  it('generates and validates 4-letter room codes', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).toHaveLength(4);
    }
    expect(normalizeRoomCode(' ab-12cd ')).toBe('ABCD');
    expect(isValidRoomCode('AB12')).toBe(false);
  });
});

describe('RoomHost Server Integration', () => {
  it('supports lobby kick, pause/resume alarm control, spoofed-player rejection, and stale stepId rejection', async () => {
    const harness = new TestRoomHarness('KICK', 101);
    const s1 = await harness.connect('tok-1', 'Alice');
    const s2 = await harness.connect('tok-2', 'Bob');
    const s3 = await harness.connect('tok-3', 'Cara');
    const s4 = await harness.connect('tok-4', 'Dan');
    const s5 = await harness.connect('tok-5', 'Eve');
    const spec = await harness.connect('tok-spec');

    expect(s1.latestView!.players).toHaveLength(5);
    expect(spec.playerId).toBeNull();

    // Spectator cannot send actions
    await harness.sendAction(spec, { type: 'START_GAME', playerId: s1.playerId! });
    expect(spec.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'SPECTATOR_READ_ONLY',
    });

    // Spoofed playerId rejected
    await harness.sendAction(s2, { type: 'START_GAME', playerId: s1.playerId! });
    expect(s2.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'SPOOFED_PLAYER',
    });

    // Non-host cannot kick
    await harness.sendAction(s2, {
      type: 'KICK_PLAYER',
      playerId: s2.playerId!,
      targetPlayerId: s5.playerId!,
    });
    expect(s2.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'NOT_HOST',
    });

    // Host kicks Eve -> Eve receives KICKED and socket closes
    await harness.sendAction(s1, {
      type: 'KICK_PLAYER',
      playerId: s1.playerId!,
      targetPlayerId: s5.playerId!,
    });
    expect(s5.closed).toBe(true);
    expect(s5.parsedMessages.some((m) => m.type === 'KICKED')).toBe(true);
    expect(s1.latestView!.players).toHaveLength(4);

    // Host starts game -> Durable Object alarm is scheduled
    await harness.sendAction(s1, {
      type: 'START_GAME',
      playerId: s1.playerId!,
      stepId: s1.latestView!.stepId,
    });
    expect(s1.latestView!.phase).toBe('HOUSE_VIEW');
    expect(harness.storage.alarmAt).not.toBeNull();

    // Stale stepId rejected
    await harness.sendAction(s2, {
      type: 'READY_HOUSE_VIEW',
      playerId: s2.playerId!,
      stepId: 'step-stale-999',
    });
    expect(s2.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'STALE_STEP',
    });

    // Host pauses -> Durable Object alarm is deleted
    await harness.sendAction(s1, { type: 'TOGGLE_PAUSE', playerId: s1.playerId! });
    expect(s1.latestView!.paused).toBe(true);
    expect(harness.storage.alarmAt).toBeNull();

    // Host resumes -> Durable Object alarm is restored
    await harness.sendAction(s1, { type: 'TOGGLE_PAUSE', playerId: s1.playerId! });
    expect(s1.latestView!.paused).toBe(false);
    expect(harness.storage.alarmAt).not.toBeNull();

    // Cleanly keep s3/s4 referenced
    expect(s3.latestView!.phase).toBe('HOUSE_VIEW');
    expect(s4.latestView!.phase).toBe('HOUSE_VIEW');
  });

  it('plays a full multiplayer game with mid-Night disconnect, DO storage restart, and seamless reconnect to the same seat', async () => {
    const harness = new TestRoomHarness('FULL', 2026);
    const tokens = ['tok-a', 'tok-b', 'tok-c', 'tok-d', 'tok-e'];
    const names = ['Aiko', 'Bram', 'Chiyo', 'Daisuke', 'Emi'];

    let clients = await Promise.all(
      tokens.map((tok, i) => harness.connect(tok, names[i]!)),
    );
    const hostSock = clients[0]!;
    await harness.sendAction(hostSock, {
      type: 'START_GAME',
      playerId: hostSock.playerId!,
      stepId: hostSock.latestView!.stepId,
    });

    let botSeed = 777;
    let didReconnectTest = false;
    let steps = 0;

    while (clients[0]!.latestView!.phase !== 'GAME_OVER') {
      expect(steps).toBeLessThan(1_200);
      const phase = clients[0]!.latestView!.phase;
      const nightStep = clients[0]!.latestView!.nightStep;

      // Mid-Night: disconnect player 2, simulate a full Durable Object restart from storage,
      // and reconnect everyone with their original session tokens!
      if (!didReconnectTest && phase === 'NIGHT_SPY' && nightStep === 'DECLARE') {
        didReconnectTest = true;
        const targetIdx = 1;
        const origPlayerId = clients[targetIdx]!.playerId!;
        const origHandIds = clients[targetIdx]!.latestView!.self!.hand.map((c) => c.id);
        const origHouse = clients[targetIdx]!.latestView!.self!.seenHouseCard;

        // Player 2 drops connection
        await harness.disconnect(clients[targetIdx]!);
        expect(
          clients[0]!.latestView!.players.find((p) => p.id === origPlayerId)!.connected,
        ).toBe(false);

        // Simulate Durable Object restart / hibernation eviction!
        harness.simulateRestart();

        // All players reconnect using only their saved sessionToken (no name needed!)
        clients = await Promise.all(tokens.map((tok) => harness.connect(tok)));
        const reconnected = clients[targetIdx]!;

        expect(reconnected.playerId).toBe(origPlayerId);
        expect(reconnected.latestView!.phase).toBe('NIGHT_SPY');
        expect(reconnected.latestView!.nightStep).toBe('DECLARE');
        expect(reconnected.latestView!.self!.hand.map((c) => c.id)).toEqual(origHandIds);
        expect(reconnected.latestView!.self!.seenHouseCard).toEqual(origHouse);
        expect(
          reconnected.latestView!.players.find((p) => p.id === origPlayerId)!.connected,
        ).toBe(true);
      }

      // Advance beats via Durable Object alarm; otherwise pick a client with an actionable prompt
      if (clients[0]!.latestView!.prompt?.kind === 'PHASE_BEAT') {
        await harness.triggerAlarm();
      } else {
        let acted = false;
        for (const client of clients) {
          const picked = chooseBotActionFromSocketView(
            client.latestView!,
            client.playerId!,
            botSeed,
          );
          if (picked) {
            botSeed = picked.nextSeed;
            await harness.sendAction(client, picked.action);
            acted = true;
            break;
          }
        }
        if (!acted) {
          await harness.triggerAlarm();
        }
      }

      steps++;
    }

    expect(didReconnectTest).toBe(true);
    const finalView = clients[0]!.latestView!;
    expect(finalView.phase).toBe('GAME_OVER');
    expect(finalView.winnerIds.length).toBeGreaterThanOrEqual(1);
    expect(finalView.finalStandings).toHaveLength(5);
  });

  it('wire-level leak test: no raw WebSocket message ever leaks another player hidden data across 25 full games', async () => {
    let totalWireMessagesChecked = 0;

    for (let g = 0; g < 25; g++) {
      const playerCount = 4 + (g % 5); // 4..8 players
      const harness = new TestRoomHarness(`W${String(g).padStart(3, '0')}`, 5_000 + g);
      const clients: MockSocket[] = [];
      for (let i = 0; i < playerCount; i++) {
        clients.push(await harness.connect(`tok-${g}-${i}`, `P${i + 1}`));
      }
      const spectator = await harness.connect(`tok-spec-${g}`);
      const allSockets = [...clients, spectator];
      const checkedCount = new Map<string, number>();

      const auditNewWireMessages = () => {
        const authState = harness.host.getAuthoritativeState();
        for (const sock of allSockets) {
          const prev = checkedCount.get(sock.id) ?? 0;
          for (let i = prev; i < sock.rawMessages.length; i++) {
            assertWirePayloadHasNoLeaks(sock.rawMessages[i]!, authState, sock.playerId);
            totalWireMessagesChecked++;
          }
          checkedCount.set(sock.id, sock.rawMessages.length);
        }
      };

      await harness.sendAction(clients[0]!, {
        type: 'START_GAME',
        playerId: clients[0]!.playerId!,
        stepId: clients[0]!.latestView!.stepId,
      });
      auditNewWireMessages();

      let botSeed = 9_000 + g * 19;
      let steps = 0;
      while (clients[0]!.latestView!.phase !== 'GAME_OVER') {
        expect(steps).toBeLessThan(1_200);
        if (clients[0]!.latestView!.prompt?.kind === 'PHASE_BEAT') {
          await harness.triggerAlarm();
        } else {
          let acted = false;
          for (const client of clients) {
            const picked = chooseBotActionFromSocketView(
              client.latestView!,
              client.playerId!,
              botSeed,
            );
            if (picked) {
              botSeed = picked.nextSeed;
              await harness.sendAction(client, picked.action);
              acted = true;
              break;
            }
          }
          if (!acted) {
            await harness.triggerAlarm();
          }
        }
        auditNewWireMessages();
        steps++;
      }
    }

    expect(totalWireMessagesChecked).toBeGreaterThan(5_000);
  });
});
