import type {
  AuthUser,
  LeaderboardResponse,
  NinjaCard,
  PlayerGameView,
  PublicPlayerView,
  PublicProfile,
} from '@notn/shared';
import { DEFAULT_ROOM_SETTINGS } from '@notn/shared';

const DEMO_CARDS: Record<string, NinjaCard> = {
  spy2: {
    id: 'spy-2',
    kind: 'SPY',
    category: 'SPY',
    name: 'Spy',
    initiative: 2,
    description: "Look at another player's HOUSE card.",
  },
  mystic4: {
    id: 'mystic-4',
    kind: 'MYSTIC',
    category: 'MYSTIC',
    name: 'Mystic',
    initiative: 4,
    description: "Look at the HOUSE card and one NINJA card of another player.",
  },
  shapeshifter: {
    id: 'shapeshifter-1',
    kind: 'SHAPESHIFTER',
    category: 'TRICKSTER',
    name: 'Shapeshifter',
    initiative: 1,
    description:
      'Look at the HOUSE cards of two players. You may secretly swap them around. They may not look at their new HOUSES.',
  },
  shinobi3: {
    id: 'shinobi-3',
    kind: 'SHINOBI',
    category: 'SHINOBI',
    name: 'Shinobi',
    initiative: 3,
    description:
      "Choose a player. Look at their HOUSE card. You may choose to KILL them.",
  },
  mirrorMonk: {
    id: 'mirror_monk-c1',
    kind: 'MIRROR_MONK',
    category: 'REACTION',
    name: 'Mirror Monk',
    initiative: null,
    description:
      'Reveal this if a Shinobi or Blind Assassin chooses to KILL you. KILL them instead.',
  },
  martyr: {
    id: 'martyr-c1',
    kind: 'MARTYR',
    category: 'REACTION',
    name: 'Martyr',
    initiative: null,
    description:
      'Reveal this if a Shinobi or Blind Assassin chooses to KILL you. Gain an HONOR token.',
  },
  mastermind: {
    id: 'mastermind-c1',
    kind: 'MASTERMIND',
    category: 'REVEAL',
    name: 'Mastermind',
    initiative: null,
    description:
      'If you are still alive during the Reveal Phase, your HOUSE wins the round. (If you are the Ronin, no HOUSES win this round.)',
  },
};

function makePlayers(count = 7): PublicPlayerView[] {
  const names = [
    'Kenji',
    'Aiko',
    'Ren',
    'Sora',
    'Yuki',
    'Taro',
    'Hana',
    'Kaito',
    'Mei',
    'Riku',
    'Yumi',
  ];
  return names.slice(0, count).map((name, seat) => ({
    id: `p-${seat + 1}`,
    name,
    seat,
    connected: true,
    alive: true,
    tokenCount: seat % 3,
    revealedHouse: null,
    playedCards: [],
    handCount: 2,
    finalTokens: null,
    finalScore: null,
  }));
}

export interface DemoFixture {
  view: PlayerGameView;
  playerId: string;
  openGuidebook?: boolean;
  guidebookTab?: 'cards' | 'rules';
  openTutorial?: boolean;
  explainCard?: NinjaCard;
  openAuth?: boolean;
  demoUser?: AuthUser | null;
  demoProfile?: PublicProfile | null;
  demoLeaderboard?: LeaderboardResponse | null;
}

export function getDemoFixture(screen: string): DemoFixture | null {
  const players = makePlayers(7);
  const base: PlayerGameView = {
    roomCode: 'NINJ',
    rulesVersion: '1.0.0-v1',
    stepId: 'step-demo',
    hostId: 'p-1',
    settings: DEFAULT_ROOM_SETTINGS,
    phase: 'LOBBY',
    nightStep: null,
    roundNumber: 2,
    deadline: Date.now() + 18_000,
    paused: false,
    submissionProgress: null,
    players,
    self: {
      id: 'p-1',
      seenHouseCard: { id: 'lotus-1', house: 'LOTUS', rank: 1 },
      houseInspectionLocked: false,
      hand: [DEMO_CARDS.spy2!, DEMO_CARDS.shinobi3!],
      tokens: [3, 4],
      totalHonor: 7,
      knowledge: [
        {
          id: 'intel-1',
          round: 2,
          kind: 'MYSTIC_PEEK',
          targetId: 'p-2',
          houseCard: { id: 'crane-1', house: 'CRANE', rank: 1 },
          ninjaCard: DEMO_CARDS.shapeshifter!,
        },
        {
          id: 'intel-2',
          round: 2,
          kind: 'SPY_PEEK',
          targetId: 'p-5',
          houseCard: { id: 'lotus-3', house: 'LOTUS', rank: 3 },
          seenBeforeSwap: true,
        },
      ],
      draftPack: null,
      shapeshifterActedThisRound: false,
    },
    prompt: null,
    remainingTokensCount: 28,
    discardCount: 7,
    lastRoundSummary: null,
    winnerIds: [],
    finalStandings: null,
    log: [
      {
        id: 'log-0',
        round: 2,
        phase: 'HOUSE_VIEW',
        timestamp: Date.now() - 12_000,
        text: 'Round 2 begins. House cards dealt.',
        isPrivate: false,
      },
      {
        id: 'log-1',
        round: 2,
        phase: 'NIGHT_SPY',
        timestamp: Date.now() - 8_000,
        text: 'Spy Phase begins.',
        isPrivate: false,
      },
      {
        id: 'log-2',
        round: 2,
        phase: 'NIGHT_SPY',
        timestamp: Date.now() - 6_000,
        text: 'No Spy cards were revealed.',
        isPrivate: false,
      },
      {
        id: 'log-3',
        round: 2,
        phase: 'NIGHT_MYSTIC',
        timestamp: Date.now() - 4_000,
        text: 'Kenji (Mystic) inspected Aiko\'s House and a Ninja card.',
        isPrivate: false,
      },
      {
        id: 'log-4',
        round: 2,
        phase: 'NIGHT_MYSTIC',
        timestamp: Date.now() - 3_500,
        text: 'Mystic result: Aiko is Crane 1 and holds Shapeshifter #1.',
        isPrivate: true,
      },
    ],
  };

  switch (screen) {
    case 'lobby':
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'LOBBY',
          roundNumber: 0,
          deadline: null,
          players: players.slice(0, 5),
        },
      };

    case 'house-view':
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'HOUSE_VIEW',
          submissionProgress: {
            submitted: 4,
            total: 7,
            waitingOnPlayerIds: ['p-1', 'p-4', 'p-6'],
          },
          prompt: { kind: 'HOUSE_VIEW', ready: false },
        },
      };

    case 'draft':
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'DRAFT_PICK_1',
          submissionProgress: {
            submitted: 3,
            total: 7,
            waitingOnPlayerIds: ['p-1', 'p-3', 'p-5', 'p-7'],
          },
          self: {
            ...base.self!,
            hand: [],
            knowledge: [],
            draftPack: [DEMO_CARDS.spy2!, DEMO_CARDS.shapeshifter!, DEMO_CARDS.shinobi3!],
          },
          prompt: { kind: 'DRAFT_PICK', pickNumber: 1, alreadyPicked: false },
        },
      };

    case 'table-4p':
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'DRAFT_PICK_1',
          players: makePlayers(4),
          submissionProgress: {
            submitted: 2,
            total: 4,
            waitingOnPlayerIds: ['p-1', 'p-3'],
          },
          self: {
            ...base.self!,
            hand: [],
            knowledge: [],
            draftPack: [DEMO_CARDS.spy2!, DEMO_CARDS.shapeshifter!, DEMO_CARDS.shinobi3!],
          },
          prompt: { kind: 'DRAFT_PICK', pickNumber: 1, alreadyPicked: false },
        },
      };

    case 'table-11p':
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'NIGHT_SPY',
          nightStep: 'DECLARE',
          players: makePlayers(11),
          self: {
            ...base.self!,
            knowledge: [],
          },
          submissionProgress: { submitted: 6, total: 11 },
          prompt: {
            kind: 'DECLARE_PHASE',
            canAct: true,
            alreadyDeclared: false,
            matchingCardIds: ['spy-2'],
          },
        },
      };

    case 'night-declare':
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'NIGHT_SPY',
          nightStep: 'DECLARE',
          submissionProgress: { submitted: 4, total: 7 },
          prompt: {
            kind: 'DECLARE_PHASE',
            canAct: true,
            alreadyDeclared: false,
            matchingCardIds: ['spy-2'],
          },
        },
      };

    case 'night-waiting': {
      const waitPlayers = makePlayers(7);
      waitPlayers[1]!.playedCards = [DEMO_CARDS.shapeshifter!];
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'NIGHT_TRICKSTER',
          nightStep: 'RESOLVE',
          players: waitPlayers,
          prompt: {
            kind: 'WAITING_FOR_ACTION',
            actorId: 'p-2',
            cardKind: 'SHAPESHIFTER',
            targetIds: ['p-3', 'p-5'],
          },
        },
      };
    }

    case 'night-react': {
      const reactPlayers = makePlayers(7);
      reactPlayers[3]!.alive = false;
      reactPlayers[1]!.playedCards = [DEMO_CARDS.shinobi3!];
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'NIGHT_SHINOBI',
          nightStep: 'REACT',
          players: reactPlayers,
          self: {
            ...base.self!,
            hand: [DEMO_CARDS.mirrorMonk!, DEMO_CARDS.martyr!],
          },
          prompt: {
            kind: 'REACT_TO_KILL',
            attackerId: 'p-2',
            sourceCardKind: 'SHINOBI',
            playableReactionCardIds: ['mirror_monk-c1', 'martyr-c1'],
          },
        },
      };
    }

    case 'house-reveal': {
      const revealPlayers = makePlayers(7);
      revealPlayers[0]!.revealedHouse = { id: 'lotus-1', house: 'LOTUS', rank: 1 };
      revealPlayers[1]!.alive = false;
      revealPlayers[2]!.revealedHouse = { id: 'crane-2', house: 'CRANE', rank: 2 };
      revealPlayers[3]!.alive = false;
      revealPlayers[4]!.revealedHouse = { id: 'lotus-3', house: 'LOTUS', rank: 3 };
      revealPlayers[5]!.revealedHouse = { id: 'crane-3', house: 'CRANE', rank: 3 };
      revealPlayers[6]!.revealedHouse = { id: 'ronin', house: 'RONIN', rank: null };
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'HOUSE_REVEAL',
          players: revealPlayers,
          lastRoundSummary: {
            roundNumber: 2,
            winningHouse: 'LOTUS',
            isTotalTie: false,
            mastermindPlayerId: null,
            roninWinnerId: 'p-7',
            awardedPlayerIds: ['p-1', 'p-4', 'p-5', 'p-7'],
            revealedHouses: {
              'p-1': { id: 'lotus-1', house: 'LOTUS', rank: 1 },
              'p-3': { id: 'crane-2', house: 'CRANE', rank: 2 },
              'p-5': { id: 'lotus-3', house: 'LOTUS', rank: 3 },
              'p-6': { id: 'crane-3', house: 'CRANE', rank: 3 },
              'p-7': { id: 'ronin', house: 'RONIN', rank: null },
            },
          },
          prompt: { kind: 'PHASE_BEAT', beat: 'HOUSE_REVEAL' },
        },
      };
    }

    case 'game-over': {
      const overPlayers = makePlayers(5);
      const scores = [11, 11, 8, 6, 4];
      const toks: (2 | 3 | 4)[][] = [
        [4, 4, 3],
        [4, 4, 3],
        [3, 3, 2],
        [4, 2],
        [2, 2],
      ];
      overPlayers.forEach((p, i) => {
        p.finalScore = scores[i]!;
        p.finalTokens = toks[i]!;
        p.tokenCount = toks[i]!.length;
      });
      return {
        playerId: 'p-1',
        view: {
          ...base,
          phase: 'GAME_OVER',
          roundNumber: 4,
          deadline: null,
          players: overPlayers,
          self: {
            ...base.self!,
            seenHouseCard: null,
            hand: [],
            tokens: [4, 4, 3],
            totalHonor: 11,
            knowledge: [],
          },
          winnerIds: ['p-1', 'p-2'],
          finalStandings: overPlayers.map((p, i) => ({
            playerId: p.id,
            name: p.name,
            place: i <= 1 ? 1 : i + 1,
            score: scores[i]!,
            tokens: toks[i]!,
          })),
          prompt: null,
        },
      };
    }

    case 'guidebook':
      return {
        playerId: 'p-1',
        openGuidebook: true,
        guidebookTab: 'rules',
        view: {
          ...base,
          phase: 'NIGHT_SPY',
          nightStep: 'DECLARE',
          prompt: {
            kind: 'DECLARE_PHASE',
            canAct: true,
            alreadyDeclared: false,
            matchingCardIds: ['spy-2'],
          },
        },
      };

    case 'guidebook-cards':
      return {
        playerId: 'p-1',
        openGuidebook: true,
        guidebookTab: 'cards',
        view: {
          ...base,
          phase: 'NIGHT_SPY',
          nightStep: 'DECLARE',
          prompt: {
            kind: 'DECLARE_PHASE',
            canAct: true,
            alreadyDeclared: false,
            matchingCardIds: ['spy-2'],
          },
        },
      };

    case 'tutorial':
      return {
        playerId: 'p-1',
        openTutorial: true,
        view: {
          ...base,
          phase: 'HOUSE_VIEW',
          submissionProgress: { submitted: 2, total: 7 },
          prompt: { kind: 'HOUSE_VIEW', ready: false },
        },
      };

    case 'card-explain':
      return {
        playerId: 'p-1',
        explainCard: DEMO_CARDS.shinobi3!,
        view: {
          ...base,
          phase: 'NIGHT_SHINOBI',
          nightStep: 'DECLARE',
          prompt: {
            kind: 'DECLARE_PHASE',
            canAct: true,
            alreadyDeclared: false,
            matchingCardIds: ['shinobi-3'],
          },
        },
      };

    case 'auth':
      return {
        playerId: 'p-1',
        openAuth: true,
        view: {
          ...base,
          phase: 'LOBBY',
          roundNumber: 0,
          deadline: null,
          players: players.slice(0, 5),
        },
      };

    case 'profile':
      return {
        playerId: 'p-1',
        demoUser: {
          id: 'usr_demo_kenji',
          displayName: 'Kenji',
          avatarStandee: 1,
          isAdmin: false,
        },
        demoProfile: {
          id: 'usr_demo_kenji',
          displayName: 'Kenji',
          avatarStandee: 1,
          createdAt: Date.now() - 86_400_000 * 14,
          stats: {
            gamesPlayed: 18,
            wins: 11,
            winRate: 61.1,
            roundsPlayed: 64,
            roundsSurvived: 45,
            kills: 19,
            lotusRounds: 28,
            lotusWins: 17,
            craneRounds: 27,
            craneWins: 14,
            roninRounds: 9,
            roninWins: 6,
            mostPlayedCards: [
              { kind: 'SHINOBI', count: 16 },
              { kind: 'SPY', count: 14 },
              { kind: 'MYSTIC', count: 11 },
              { kind: 'SHAPESHIFTER', count: 8 },
              { kind: 'MIRROR_MONK', count: 6 },
            ],
          },
        },
        view: {
          ...base,
          phase: 'LOBBY',
          roundNumber: 0,
          deadline: null,
          players: players.slice(0, 5),
        },
      };

    case 'leaderboard':
      return {
        playerId: 'p-1',
        demoUser: {
          id: 'usr_demo_kenji',
          displayName: 'Kenji',
          avatarStandee: 1,
          isAdmin: false,
        },
        demoLeaderboard: {
          sort: 'wins',
          minGamesForWinRate: 5,
          entries: [
            {
              profileId: 'usr_demo_aiko',
              displayName: 'Aiko',
              avatarStandee: 2,
              gamesPlayed: 20,
              wins: 14,
              winRate: 70,
            },
            {
              profileId: 'usr_demo_kenji',
              displayName: 'Kenji',
              avatarStandee: 1,
              gamesPlayed: 18,
              wins: 11,
              winRate: 61.1,
            },
            {
              profileId: 'usr_demo_ren',
              displayName: 'Ren',
              avatarStandee: 3,
              gamesPlayed: 15,
              wins: 9,
              winRate: 60,
            },
            {
              profileId: 'usr_demo_sora',
              displayName: 'Sora',
              avatarStandee: 4,
              gamesPlayed: 12,
              wins: 6,
              winRate: 50,
            },
            {
              profileId: 'usr_demo_yuki',
              displayName: 'Yuki',
              avatarStandee: 5,
              gamesPlayed: 8,
              wins: 4,
              winRate: 50,
            },
          ],
        },
        view: {
          ...base,
          phase: 'LOBBY',
          roundNumber: 0,
          deadline: null,
          players: players.slice(0, 5),
        },
      };

    default:
      return null;
  }
}
