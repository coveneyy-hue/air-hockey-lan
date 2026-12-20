const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

// ============================================================================
// Configuration
// ============================================================================
const PORT = parseInt(process.env.PORT, 10) || 4040;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

const TICK_RATE = 60;
const DT = 1 / TICK_RATE;
const SUBSTEPS = 6;
const SUB_DT = DT / SUBSTEPS;

// Logical table dimensions (portrait: P2 top, P1 bottom)
const TABLE_W = 600;
const TABLE_H = 1000;
const GOAL_W = 216;
const GOAL_LEFT = (TABLE_W - GOAL_W) / 2;
const GOAL_RIGHT = (TABLE_W + GOAL_W) / 2;

const BASE_MALLET_R = 38;
const XL_MALLET_R = 58;
const MAIN_PUCK_R = 23;
const MINI_PUCK_R = 16;
const ORB_R = 24;

const MAX_PUCK_SPEED = 2050;
const TURBO_PUCK_SPEED = 2350;
const MAX_MALLET_SPEED = 4800;
const PUCK_FRICTION = 0.9945; // per 60Hz frame
const WALL_RESTITUTION = 0.92;
const SHIELD_RESTITUTION = 1.06;
const WIN_SCORE = 7;

const LASER_CYCLE = 1.1; // seconds per on/off pulse cycle
const LASER_CHARGE_END = 0.42; // 0..0.42s: targeting sight, 0.42..0.82s: LIVE beam, 0.82..1.1s: off
const LASER_FIRE_END = 0.82;
const LASER_HALF_WIDTH = 10;
const LASER_STUN_DURATION = 3.0; // seconds opponent controller is paralyzed

const POWERUPS = {
  xl_mallet: {
    id: 'xl_mallet',
    name: 'Maillet XL',
    duration: 6.5,
  },
  shield: {
    id: 'shield',
    name: 'Mur bouclier',
    duration: 6.5,
  },
  multi_puck: {
    id: 'multi_puck',
    name: 'Multi-rondelle',
    duration: 7.0,
  },
  laser: {
    id: 'laser',
    name: 'Rayon Laser',
    duration: 5.5,
  },
};
const POWERUP_KEYS = Object.keys(POWERUPS);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// ============================================================================
// Network Helpers
// ============================================================================
function getLocalIPs() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push({ name, address: net.address });
      }
    }
  }
  // Prefer typical private LAN subnets (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  candidates.sort((a, b) => {
    const score = (ip) => {
      if (ip.startsWith('192.168.')) return 0;
      if (ip.startsWith('10.')) return 1;
      if (ip.startsWith('172.')) return 2;
      return 3;
    };
    return score(a.address) - score(b.address);
  });
  return candidates;
}

const localIPs = getLocalIPs();
const primaryIP = localIPs.length > 0 ? localIPs[0].address : '127.0.0.1';
const serverUrl = `http://${primaryIP}:${PORT}`;
let cachedQrDataUrl = '';

// ============================================================================
// Game State
// ============================================================================
const clients = new Set();
const slots = {
  p1: null, // ws
  p2: null, // ws
};

let nextPuckId = 1;
let nextPlayerId = 1;
let sessionMode = 'quick'; // 'quick' | 'tournament' — controlled exclusively by the Server/Referee page (/admin)

// ============================================================================
// Persistent Inter-Tournament Stats & History (stats.json)
// ============================================================================
const ALLOWED_PROFILES = ['Victor', 'Lily', 'Yannick', 'Julie', 'Invité'];
const STATS_FILE = path.join(__dirname, 'stats.json');
let playerStats = {}; // key: lowercase profile -> { profile, lastAvatar, tournamentsPlayed, tournamentsWon, matchesWon, matchesLost, goalsFor, goalsAgainst }
let tournamentHistory = []; // [{ date, format, winScore, championName, championProfile, players }]

function normalizeProfile(raw) {
  if (typeof raw !== 'string') return 'Invité';
  const clean = raw.trim().toLowerCase();
  const found = ALLOWED_PROFILES.find((p) => p.toLowerCase() === clean);
  return found || 'Invité';
}

function loadStats() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      const raw = fs.readFileSync(STATS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (parsed.players && typeof parsed.players === 'object') {
          playerStats = parsed.players;
          tournamentHistory = Array.isArray(parsed.history) ? parsed.history : [];
        } else {
          // Legacy format migration
          playerStats = parsed;
          tournamentHistory = [];
        }
      }
    }
  } catch (err) {
    console.warn('Impossible de lire stats.json :', err.message);
    playerStats = {};
    tournamentHistory = [];
  }
  // Ensure all 5 canonical profiles exist in stats
  for (const prof of ALLOWED_PROFILES) {
    getOrCreateStat(prof);
  }
}

function saveStats() {
  try {
    fs.writeFileSync(
      STATS_FILE,
      JSON.stringify({ players: playerStats, history: tournamentHistory.slice(0, 25) }, null, 2),
      'utf8'
    );
  } catch (err) {
    console.warn('Impossible de sauvegarder stats.json :', err.message);
  }
}

function getOrCreateStat(profile, avatar = '', alias = '') {
  const canonical = normalizeProfile(profile);
  const cleanAlias = typeof alias === 'string' ? alias.trim().slice(0, 14) : '';
  const isNamedGuest = canonical === 'Invité' && cleanAlias.length > 0;
  const key = isNamedGuest ? `invité:${cleanAlias.toLowerCase()}` : canonical.toLowerCase();
  const displayName = isNamedGuest ? `${cleanAlias} (Invité)` : canonical;

  if (!playerStats[key]) {
    playerStats[key] = {
      profile: canonical,
      name: displayName,
      lastAvatar: '',
      tournamentsPlayed: 0,
      tournamentsWon: 0,
      matchesWon: 0,
      matchesLost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
    };
  }
  playerStats[key].profile = canonical;
  playerStats[key].name = displayName;
  if (avatar && avatar.trim()) {
    playerStats[key].lastAvatar = avatar.trim().slice(0, 16);
  }
  return playerStats[key];
}

function getLeaderboard() {
  // Always ensure the 4 core family profiles are shown, plus any Invité entries (distinguished by alias)
  const core = ['Victor', 'Lily', 'Yannick', 'Julie'].map((prof) => getOrCreateStat(prof));
  const coreKeys = new Set(['victor', 'lily', 'yannick', 'julie']);
  const guests = Object.entries(playerStats)
    .filter(([k, v]) => !coreKeys.has(k) && (v.tournamentsPlayed > 0 || v.matchesWon > 0 || v.matchesLost > 0 || k === 'invité'))
    .map(([, v]) => v);

  return [...core, ...guests]
    .sort((a, b) => {
      if (b.tournamentsWon !== a.tournamentsWon) return b.tournamentsWon - a.tournamentsWon;
      if (b.matchesWon !== a.matchesWon) return b.matchesWon - a.matchesWon;
      const diffB = b.goalsFor - b.goalsAgainst;
      const diffA = a.goalsFor - a.goalsAgainst;
      if (diffB !== diffA) return diffB - diffA;
      return b.goalsFor - a.goalsFor;
    })
    .slice(0, 25);
}

loadStats();

// ============================================================================
// Tournament State & Engine
// ============================================================================
const tournament = {
  active: false, // true once tournament mode is started/live/finished
  state: 'idle', // 'idle' | 'registration' | 'between_matches' | 'match_live' | 'finished'
  winScore: 5, // points per round (3, 5, or 7)
  bestOf: 1, // 1 (1 manche), 3 (2 de 3), 5 (3 de 5)
  powersEnabled: true, // toggle power-ups in tournament
  roster: [], // [{ id, name, ws, connected }]
  rounds: [], // [{ name, matches: [...] }]
  currentMatchId: null,
  champion: null,
  nextMatchTimer: 0,
};

function getSeriesTarget() {
  return Math.ceil(tournament.bestOf / 2);
}

function getRoundLabel(roundIdx, totalRounds) {
  const fromEnd = totalRounds - 1 - roundIdx;
  if (fromEnd === 0) return 'Finale';
  if (fromEnd === 1) return 'Demi-finales';
  if (fromEnd === 2) return 'Quarts de finale';
  return `Tour ${roundIdx + 1}`;
}

function findTournamentMatch(matchId) {
  for (const r of tournament.rounds) {
    for (const m of r.matches) {
      if (m.id === matchId) return m;
    }
  }
  return null;
}

function findRosterPlayer(playerId) {
  return tournament.roster.find((p) => p.id === playerId) || null;
}

function sendRoleToClient(ws, role) {
  if (!ws || ws.readyState !== 1) return;
  ws.role = role;
  ws.send(
    JSON.stringify({
      type: 'assigned',
      role,
      table: { w: TABLE_W, h: TABLE_H, goalW: GOAL_W },
    })
  );
}

function buildBracketRounds(players) {
  if (!players || players.length < 2) return [];

  let bracketSize = 2;
  while (bracketSize < players.length) bracketSize *= 2;
  const totalRounds = Math.log2(bracketSize);
  const firstRoundCount = bracketSize / 2;

  const rounds = [];
  for (let r = 0; r < totalRounds; r++) {
    const matchCount = bracketSize / Math.pow(2, r + 1);
    const matches = [];
    for (let m = 0; m < matchCount; m++) {
      matches.push({
        id: `r${r}_m${m}`,
        roundIndex: r,
        matchIndex: m,
        p1: null,
        p2: null,
        score1: 0,
        score2: 0,
        series1: 0,
        series2: 0,
        winner: null,
        status: 'pending', // 'pending' | 'ready' | 'playing' | 'done' | 'bye'
        nextMatchId: r + 1 < totalRounds ? `r${r + 1}_m${Math.floor(m / 2)}` : null,
        nextSlot: m % 2 === 0 ? 'p1' : 'p2',
      });
    }
    rounds.push({ name: getRoundLabel(r, totalRounds), matches });
  }

  // Spread players across Round 0 in their current seeded order
  const r0 = rounds[0].matches;
  for (let i = 0; i < firstRoundCount; i++) {
    r0[i].p1 = {
      id: players[i].id,
      profile: players[i].profile,
      avatar: players[i].avatar,
      alias: players[i].alias || '',
      name: players[i].name,
    };
  }
  for (let i = firstRoundCount; i < players.length; i++) {
    r0[i - firstRoundCount].p2 = {
      id: players[i].id,
      profile: players[i].profile,
      avatar: players[i].avatar,
      alias: players[i].alias || '',
      name: players[i].name,
    };
  }

  // Auto-resolve BYEs in Round 0
  const findIn = (id) => {
    for (const r of rounds) {
      for (const m of r.matches) {
        if (m.id === id) return m;
      }
    }
    return null;
  };

  for (const m of r0) {
    if (m.p1 && !m.p2) {
      m.winner = { ...m.p1 };
      m.status = 'bye';
      if (m.nextMatchId) {
        const nxt = findIn(m.nextMatchId);
        if (nxt) nxt[m.nextSlot] = { ...m.winner };
      }
    } else if (m.p1 && m.p2) {
      m.status = 'ready';
    }
  }

  for (let r = 1; r < rounds.length; r++) {
    for (const m of rounds[r].matches) {
      if (m.p1 && m.p2 && m.status === 'pending') {
        m.status = 'ready';
      }
    }
  }

  return rounds;
}

function shuffleRoster() {
  for (let i = tournament.roster.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tournament.roster[i], tournament.roster[j]] = [tournament.roster[j], tournament.roster[i]];
  }
}

function generateTournamentBracket() {
  const players = tournament.roster.filter((p) => p.connected);
  if (players.length < 2) return false;

  // Use the exact seeded order currently shown in the preview!
  tournament.rounds = buildBracketRounds(players);
  tournament.active = true;
  tournament.champion = null;
  tournament.currentMatchId = null;

  tournament.state = 'between_matches';
  tournament.nextMatchTimer = 10.0;
  game.phase = 'waiting';
  slots.p1 = null;
  slots.p2 = null;
  for (const pl of players) {
    getOrCreateStat(pl.profile, pl.avatar, pl.alias).tournamentsPlayed++;
  }
  saveStats();
  for (const c of clients) {
    sendRoleToClient(c, 'spectator');
  }
  emitEvent('tournament_started', { playerCount: players.length });
  return true;
}

function advanceWinnerToNextMatch(match) {
  if (!match.winner || !match.nextMatchId) return;
  const next = findTournamentMatch(match.nextMatchId);
  if (!next) return;
  next[match.nextSlot] = { ...match.winner };
  if (next.p1 && next.p2 && next.status === 'pending') {
    next.status = 'ready';
  }
}

function findNextReadyMatch() {
  for (const r of tournament.rounds) {
    for (const m of r.matches) {
      if (m.status === 'ready') return m;
    }
  }
  return null;
}

function startNextTournamentMatch() {
  if (!tournament.active) return false;
  const next = findNextReadyMatch();
  if (!next) return false;

  tournament.currentMatchId = next.id;
  tournament.state = 'match_live';
  tournament.nextMatchTimer = 0;
  next.status = 'playing';
  next.score1 = 0;
  next.score2 = 0;
  next.series1 = 0;
  next.series2 = 0;

  // Demote everyone to spectator first, then promote the two match players
  slots.p1 = null;
  slots.p2 = null;
  for (const c of clients) {
    c.role = 'spectator';
  }

  const rp1 = findRosterPlayer(next.p1.id);
  const rp2 = findRosterPlayer(next.p2.id);

  if (rp1 && rp1.ws && rp1.ws.readyState === 1) {
    slots.p1 = rp1.ws;
    rp1.ws.role = 'p1';
  }
  if (rp2 && rp2.ws && rp2.ws.readyState === 1) {
    slots.p2 = rp2.ws;
    rp2.ws.role = 'p2';
  }

  for (const c of clients) {
    sendRoleToClient(c, c.role);
  }

  // Reset match state
  game.scores.p1 = 0;
  game.scores.p2 = 0;
  game.winner = 0;
  clearPowers();
  resetMallets();
  game.pucks = [createPuck(TABLE_W / 2, TABLE_H / 2, 0, 0, false)];

  emitEvent('tournament_match_start', {
    matchId: next.id,
    roundName: tournament.rounds[next.roundIndex].name,
    p1: next.p1,
    p2: next.p2,
  });

  if (slots.p1 && slots.p2) {
    startCountdown(0);
  } else {
    game.phase = 'waiting';
  }
  return true;
}

function handleTournamentRoundWin(winnerSlot) {
  const match = findTournamentMatch(tournament.currentMatchId);
  if (!match) return;

  if (winnerSlot === 1) match.series1 = (match.series1 || 0) + 1;
  else match.series2 = (match.series2 || 0) + 1;

  match.score1 = game.scores.p1;
  match.score2 = game.scores.p2;

  // Record round goals into persistent stats (keyed by canonical profile, or invité:alias for guests)
  if (match.p1 && match.p2) {
    const s1 = getOrCreateStat(match.p1.profile || match.p1.name, match.p1.avatar, match.p1.alias);
    const s2 = getOrCreateStat(match.p2.profile || match.p2.name, match.p2.avatar, match.p2.alias);
    s1.goalsFor += game.scores.p1;
    s1.goalsAgainst += game.scores.p2;
    s2.goalsFor += game.scores.p2;
    s2.goalsAgainst += game.scores.p1;
    saveStats();
  }

  const seriesTarget = getSeriesTarget();
  if (match.series1 >= seriesTarget || match.series2 >= seriesTarget) {
    finishTournamentMatch(winnerSlot);
  } else {
    // Next round of the same Best-of-3 / Best-of-5 series!
    const roundWinner = winnerSlot === 1 ? match.p1 : match.p2;
    game.scores.p1 = 0;
    game.scores.p2 = 0;
    game.winner = 0;
    clearPowers();
    resetMallets();
    game.pucks = [createPuck(TABLE_W / 2, TABLE_H / 2, 0, 0, false)];
    emitEvent('tournament_series_round', {
      winner: roundWinner,
      series1: match.series1,
      series2: match.series2,
      bestOf: tournament.bestOf,
    });
    startCountdown(0);
  }
}

function finishTournamentMatch(winnerSlot) {
  const match = findTournamentMatch(tournament.currentMatchId);
  if (!match) return;

  match.score1 = game.scores.p1;
  match.score2 = game.scores.p2;
  match.winner = winnerSlot === 1 ? { ...match.p1 } : { ...match.p2 };
  match.status = 'done';

  // Record match win/loss into persistent stats (keyed by canonical profile, or invité:alias for guests)
  if (match.p1 && match.p2) {
    const winObj = winnerSlot === 1 ? match.p1 : match.p2;
    const loseObj = winnerSlot === 1 ? match.p2 : match.p1;
    getOrCreateStat(winObj.profile || winObj.name, winObj.avatar, winObj.alias).matchesWon++;
    getOrCreateStat(loseObj.profile || loseObj.name, loseObj.avatar, loseObj.alias).matchesLost++;
    if (!match.nextMatchId) {
      getOrCreateStat(winObj.profile || winObj.name, winObj.avatar, winObj.alias).tournamentsWon++;
      const formatLabel = tournament.bestOf === 1 ? '1 manche' : tournament.bestOf === 3 ? '2 de 3' : '3 de 5';
      tournamentHistory.unshift({
        date: new Date().toLocaleDateString('fr-CA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
        format: `${formatLabel} (${tournament.winScore} pts)`,
        championName: winObj.name,
        championProfile: winObj.profile || winObj.name,
        players: tournament.roster.map((p) => p.name),
      });
      if (tournamentHistory.length > 25) tournamentHistory.length = 25;
    }
    saveStats();
  }

  clearPowers();
  slots.p1 = null;
  slots.p2 = null;
  for (const c of clients) {
    sendRoleToClient(c, 'spectator');
  }

  if (match.nextMatchId) {
    advanceWinnerToNextMatch(match);
    tournament.state = 'between_matches';
    tournament.nextMatchTimer = 10.0;
    game.phase = 'waiting';
    emitEvent('tournament_match_end', {
      matchId: match.id,
      winner: match.winner,
      score1: match.score1,
      score2: match.score2,
    });
  } else {
    // Finale complete!
    tournament.state = 'finished';
    tournament.champion = { ...match.winner };
    game.phase = 'gameover';
    emitEvent('tournament_champion', {
      champion: tournament.champion,
      score1: match.score1,
      score2: match.score2,
    });
  }
}

function resetTournament(keepRoster = true) {
  tournament.active = false;
  tournament.state = keepRoster ? 'registration' : 'idle';
  tournament.rounds = [];
  tournament.currentMatchId = null;
  tournament.champion = null;
  tournament.nextMatchTimer = 0;
  if (!keepRoster) {
    tournament.roster = [];
  } else {
    tournament.roster = tournament.roster.filter((p) => p.connected);
  }
  clearPowers();
  game.scores.p1 = 0;
  game.scores.p2 = 0;
  game.winner = 0;
  game.phase = 'waiting';
  slots.p1 = null;
  slots.p2 = null;
}

function serializeTournament() {
  const currentMatch = tournament.currentMatchId ? findTournamentMatch(tournament.currentMatchId) : null;
  const nextReady = tournament.state === 'between_matches' ? findNextReadyMatch() : null;
  const onlinePlayers = tournament.roster.filter((p) => p.connected);
  return {
    active: tournament.active,
    state: tournament.state,
    winScore: tournament.winScore,
    bestOf: tournament.bestOf,
    seriesTarget: getSeriesTarget(),
    powersEnabled: tournament.powersEnabled,
    roster: tournament.roster.map((p) => ({
      id: p.id,
      profile: p.profile,
      avatar: p.avatar,
      name: p.name,
      connected: p.connected,
    })),
    profiles: ALLOWED_PROFILES,
    rounds: tournament.rounds,
    previewRounds: !tournament.active ? buildBracketRounds(onlinePlayers) : [],
    currentMatchId: tournament.currentMatchId,
    currentMatch: currentMatch
      ? {
          id: currentMatch.id,
          roundName: tournament.rounds[currentMatch.roundIndex]?.name || '',
          p1: currentMatch.p1,
          p2: currentMatch.p2,
          series1: currentMatch.series1 || 0,
          series2: currentMatch.series2 || 0,
        }
      : null,
    nextMatch: nextReady
      ? {
          id: nextReady.id,
          roundName: tournament.rounds[nextReady.roundIndex]?.name || '',
          p1: nextReady.p1,
          p2: nextReady.p2,
        }
      : null,
    champion: tournament.champion,
    nextMatchTimer: Math.max(0, Math.ceil(tournament.nextMatchTimer)),
    leaderboard: getLeaderboard(),
    history: tournamentHistory.slice(0, 12),
  };
}

function createMallet(player) {
  return {
    x: TABLE_W / 2,
    y: player === 1 ? TABLE_H * 0.8 : TABLE_H * 0.2,
    tx: TABLE_W / 2, // target x from touch input
    ty: player === 1 ? TABLE_H * 0.8 : TABLE_H * 0.2,
    lastInputX: TABLE_W / 2,
    lastInputY: player === 1 ? TABLE_H * 0.8 : TABLE_H * 0.2,
    lastInputTime: 0,
    swipeVx: 0,
    swipeVy: 0,
    vx: 0,
    vy: 0,
    r: BASE_MALLET_R,
    destroyedTimer: 0,
    active: false,
  };
}

function createPuck(x, y, vx = 0, vy = 0, isBonus = false) {
  return {
    id: nextPuckId++,
    x,
    y,
    vx,
    vy,
    r: isBonus ? MINI_PUCK_R : MAIN_PUCK_R,
    isBonus,
    lastTouchedBy: 0, // 1 or 2
  };
}

const game = {
  phase: 'waiting', // 'waiting' | 'countdown' | 'playing' | 'goal_pause' | 'gameover'
  scores: { p1: 0, p2: 0 },
  winner: 0,
  countdownTimer: 0,
  lastCountdownInt: 0,
  goalPauseTimer: 0,
  serveTo: 1, // 1 or 2
  mallets: {
    1: createMallet(1),
    2: createMallet(2),
  },
  pucks: [createPuck(TABLE_W / 2, TABLE_H / 2)],
  orb: null, // { x, y, r, type, spawnTime }
  orbSpawnTimer: 6.5,
  activePowers: {
    1: null, // { type, name, remaining, duration }
    2: null,
  },
  events: [], // flushed every tick
};

function emitEvent(type, data = {}) {
  game.events.push({ type, ...data });
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function resetMallets() {
  game.mallets[1] = createMallet(1);
  game.mallets[2] = createMallet(2);
}

function resetPuckForServe(serveToPlayer) {
  const y = serveToPlayer === 1 ? TABLE_H * 0.62 : TABLE_H * 0.38;
  game.pucks = [createPuck(TABLE_W / 2, y, 0, 0, false)];
}

function clearPowers() {
  game.activePowers[1] = null;
  game.activePowers[2] = null;
  game.mallets[1].r = BASE_MALLET_R;
  game.mallets[2].r = BASE_MALLET_R;
  game.mallets[1].destroyedTimer = 0;
  game.mallets[2].destroyedTimer = 0;
  game.orb = null;
  game.orbSpawnTimer = 6.5;
}

function startCountdown(serveTo = 0) {
  if (!slots.p1 || !slots.p2) {
    game.phase = 'waiting';
    return;
  }
  game.phase = 'countdown';
  game.countdownTimer = 3.0;
  game.lastCountdownInt = 4;
  resetMallets();
  if (serveTo === 1 || serveTo === 2) {
    resetPuckForServe(serveTo);
  } else {
    game.pucks = [createPuck(TABLE_W / 2, TABLE_H / 2, 0, 0, false)];
  }
}

function restartMatch() {
  game.scores.p1 = 0;
  game.scores.p2 = 0;
  game.winner = 0;
  clearPowers();
  resetMallets();
  game.pucks = [createPuck(TABLE_W / 2, TABLE_H / 2, 0, 0, false)];
  emitEvent('match_restart');
  if (slots.p1 && slots.p2) {
    startCountdown(0);
  } else {
    game.phase = 'waiting';
  }
}

function getPlayerCount() {
  return (slots.p1 ? 1 : 0) + (slots.p2 ? 1 : 0);
}

function getSpectatorCount() {
  let count = 0;
  for (const ws of clients) {
    if (ws.role === 'spectator') count++;
  }
  return count;
}

function activatePower(player, type, orbX, orbY) {
  const def = POWERUPS[type];
  if (!def) return;

  // Reset previous power side-effects for this player
  if (game.activePowers[player]?.type === 'xl_mallet') {
    game.mallets[player].r = BASE_MALLET_R;
  }

  game.activePowers[player] = {
    type: def.id,
    name: def.name,
    remaining: def.duration,
    duration: def.duration,
    elapsed: 0,
    laserPhase: type === 'laser' ? 'charging' : null,
  };

  if (type === 'xl_mallet') {
    game.mallets[player].r = XL_MALLET_R;
  } else if (type === 'multi_puck') {
    // Launch a smaller, fast neon bonus puck toward the opponent's half
    const dirY = player === 1 ? -1 : 1;
    const angle = (Math.random() - 0.5) * 0.9;
    const speed = 780;
    const bonusPuck = createPuck(
      orbX,
      orbY,
      Math.sin(angle) * speed,
      Math.cos(angle) * speed * dirY,
      true
    );
    bonusPuck.lastTouchedBy = player;
    game.pucks.push(bonusPuck);

    // Slight speed boost to main puck too
    const mainPuck = game.pucks.find((p) => !p.isBonus);
    if (mainPuck) {
      mainPuck.vx *= 1.18;
      mainPuck.vy *= 1.18;
    }
  }

  emitEvent('powerup_pickup', {
    player,
    powerType: type,
    powerName: def.name,
    x: orbX,
    y: orbY,
  });
}

function updatePowers(dt) {
  // Update destroyed mallet timers
  for (const p of [1, 2]) {
    const m = game.mallets[p];
    if (m.destroyedTimer > 0) {
      m.destroyedTimer -= dt;
      if (m.destroyedTimer <= 0) {
        m.destroyedTimer = 0;
        emitEvent('mallet_recovered', { player: p, x: m.x, y: m.y });
      }
    }
  }

  for (const p of [1, 2]) {
    const active = game.activePowers[p];
    if (!active) continue;
    active.remaining -= dt;
    active.elapsed = (active.elapsed || 0) + dt;

    if (active.remaining <= 0) {
      const endedType = active.type;
      game.activePowers[p] = null;
      if (endedType === 'xl_mallet') {
        game.mallets[p].r = BASE_MALLET_R;
      } else if (endedType === 'multi_puck') {
        // Remove bonus pucks if neither player has multi_puck active
        const other = p === 1 ? 2 : 1;
        if (game.activePowers[other]?.type !== 'multi_puck') {
          game.pucks = game.pucks.filter((pk) => !pk.isBonus);
        }
      }
      emitEvent('powerup_end', { player: p, powerType: endedType });
      continue;
    }

    // Pulsed Laser logic ("laser coupé")
    if (active.type === 'laser') {
      const shooter = game.mallets[p];
      const other = p === 1 ? 2 : 1;
      const opp = game.mallets[other];

      if (shooter.destroyedTimer > 0) {
        active.laserPhase = 'off';
        continue;
      }

      const prevPhase = active.laserPhase;
      const cyclePos = active.elapsed % LASER_CYCLE;
      let nextPhase = 'off';
      if (cyclePos < LASER_CHARGE_END) nextPhase = 'charging';
      else if (cyclePos < LASER_FIRE_END) nextPhase = 'firing';

      active.laserPhase = nextPhase;

      if (prevPhase !== 'firing' && nextPhase === 'firing') {
        emitEvent('laser_fire', { player: p, x: shooter.x, y: shooter.y });
      }

      if (nextPhase === 'firing' && opp.destroyedTimer <= 0) {
        if (Math.abs(opp.x - shooter.x) < opp.r + LASER_HALF_WIDTH) {
          opp.destroyedTimer = LASER_STUN_DURATION;
          opp.vx = 0;
          opp.vy = 0;
          opp.swipeVx = 0;
          opp.swipeVy = 0;
          game.activePowers[p] = null; // Consume laser on confirmed hit
          emitEvent('mallet_paralyzed', {
            victim: other,
            attacker: p,
            x: opp.x,
            y: opp.y,
            duration: LASER_STUN_DURATION,
          });
        }
      }
    }
  }

  // Spawn orb periodically near center line (respects tournament powers toggle)
  const powersAllowed = !tournament.active || tournament.powersEnabled;
  if (powersAllowed && !game.orb) {
    game.orbSpawnTimer -= dt;
    if (game.orbSpawnTimer <= 0) {
      const type = POWERUP_KEYS[Math.floor(Math.random() * POWERUP_KEYS.length)];
      const x = 115 + Math.random() * (TABLE_W - 230);
      const y = TABLE_H / 2 + (Math.random() - 0.5) * 140;
      game.orb = {
        x,
        y,
        r: ORB_R,
        type,
        name: POWERUPS[type].name,
      };
      emitEvent('powerup_spawn', { powerType: type, x, y });
    }
  }
}

// ============================================================================
// Physics Engine (60 Hz with 6 substeps)
// ============================================================================
function resolveCirclePostCollision(puck, postX, postY) {
  const dx = puck.x - postX;
  const dy = puck.y - postY;
  const distSq = dx * dx + dy * dy;
  const minDist = puck.r + 5; // post radius = 5
  if (distSq > 0 && distSq < minDist * minDist) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    puck.x = postX + nx * minDist;
    puck.y = postY + ny * minDist;
    const vn = puck.vx * nx + puck.vy * ny;
    if (vn < 0) {
      puck.vx -= (1 + WALL_RESTITUTION) * vn * nx;
      puck.vy -= (1 + WALL_RESTITUTION) * vn * ny;
      emitEvent('wall_hit', {
        x: postX,
        y: postY,
        intensity: clamp(Math.abs(vn) / 900, 0.2, 1),
      });
    }
  }
}

function stepPhysics() {
  const frameFriction = Math.pow(PUCK_FRICTION, 1 / SUBSTEPS);

  // Pre-compute constant mallet velocity for this 60 Hz frame so all 6 substeps
  // share the true strike velocity (no exponential velocity drop-off mid-frame).
  const malletSubStep = { 1: { dx: 0, dy: 0 }, 2: { dx: 0, dy: 0 } };
  for (const p of [1, 2]) {
    const m = game.mallets[p];
    if (m.destroyedTimer > 0) {
      m.vx = 0;
      m.vy = 0;
      m.swipeVx = 0;
      m.swipeVy = 0;
      continue;
    }
    const minY = p === 1 ? TABLE_H / 2 + m.r : m.r;
    const maxY = p === 1 ? TABLE_H - m.r : TABLE_H / 2 - m.r;
    const targetX = clamp(m.tx, m.r, TABLE_W - m.r);
    const targetY = clamp(m.ty, minY, maxY);

    let dx = targetX - m.x;
    let dy = targetY - m.y;

    const maxFrameDist = MAX_MALLET_SPEED * DT;
    const dist = Math.hypot(dx, dy);
    if (dist > maxFrameDist) {
      const ratio = maxFrameDist / dist;
      dx *= ratio;
      dy *= ratio;
    }

    malletSubStep[p].dx = dx / SUBSTEPS;
    malletSubStep[p].dy = dy / SUBSTEPS;

    // Decay tracked swipe velocity gently so fast flicks keep momentum across packet jitter
    m.swipeVx *= 0.82;
    m.swipeVy *= 0.82;
  }

  for (let s = 0; s < SUBSTEPS; s++) {
    // 1. Advance mallets evenly across substeps
    for (const p of [1, 2]) {
      const m = game.mallets[p];
      const minY = p === 1 ? TABLE_H / 2 + m.r : m.r;
      const maxY = p === 1 ? TABLE_H - m.r : TABLE_H / 2 - m.r;

      const prevX = m.x;
      const prevY = m.y;
      m.x = clamp(m.x + malletSubStep[p].dx, m.r, TABLE_W - m.r);
      m.y = clamp(m.y + malletSubStep[p].dy, minY, maxY);

      const stepVx = (m.x - prevX) / SUB_DT;
      const stepVy = (m.y - prevY) / SUB_DT;

      // Use the stronger of geometric step velocity and recent swipe velocity
      const stepSpd = Math.hypot(stepVx, stepVy);
      const swipeSpd = Math.hypot(m.swipeVx, m.swipeVy);
      if (swipeSpd > stepSpd) {
        m.vx = stepVx * 0.35 + m.swipeVx * 0.65;
        m.vy = stepVy * 0.35 + m.swipeVy * 0.65;
      } else {
        m.vx = stepVx;
        m.vy = stepVy;
      }
    }

    // 2. Move & collide each puck
    let scoredBy = 0;
    let goalX = TABLE_W / 2;
    let goalY = 0;

    for (let i = 0; i < game.pucks.length; i++) {
      const pk = game.pucks[i];

      pk.vx *= frameFriction;
      pk.vy *= frameFriction;

      // Clamp max speed
      const maxSpd = pk.isBonus ? TURBO_PUCK_SPEED : MAX_PUCK_SPEED;
      const spd = Math.hypot(pk.vx, pk.vy);
      if (spd > maxSpd) {
        const ratio = maxSpd / spd;
        pk.vx *= ratio;
        pk.vy *= ratio;
      }

      pk.x += pk.vx * SUB_DT;
      pk.y += pk.vy * SUB_DT;

      // Left / Right walls
      if (pk.x - pk.r < 0) {
        pk.x = pk.r;
        pk.vx = Math.abs(pk.vx) * WALL_RESTITUTION;
        emitEvent('wall_hit', {
          x: 0,
          y: pk.y,
          intensity: clamp(Math.abs(pk.vx) / 900, 0.15, 1),
        });
      } else if (pk.x + pk.r > TABLE_W) {
        pk.x = TABLE_W - pk.r;
        pk.vx = -Math.abs(pk.vx) * WALL_RESTITUTION;
        emitEvent('wall_hit', {
          x: TABLE_W,
          y: pk.y,
          intensity: clamp(Math.abs(pk.vx) / 900, 0.15, 1),
        });
      }

      const inGoalMouthX = pk.x > GOAL_LEFT + pk.r * 0.25 && pk.x < GOAL_RIGHT - pk.r * 0.25;

      // Shield barriers (protecting P2 at top y=16, P1 at bottom y=TABLE_H-16)
      if (game.activePowers[2]?.type === 'shield') {
        const shieldY = 18;
        if (pk.x > GOAL_LEFT - 12 && pk.x < GOAL_RIGHT + 12 && pk.y - pk.r < shieldY && pk.vy < 0) {
          pk.y = shieldY + pk.r;
          pk.vy = Math.abs(pk.vy) * SHIELD_RESTITUTION;
          if (pk.vy < 420) pk.vy = 420;
          emitEvent('shield_hit', { player: 2, x: pk.x, y: shieldY });
        }
      }
      if (game.activePowers[1]?.type === 'shield') {
        const shieldY = TABLE_H - 18;
        if (pk.x > GOAL_LEFT - 12 && pk.x < GOAL_RIGHT + 12 && pk.y + pk.r > shieldY && pk.vy > 0) {
          pk.y = shieldY - pk.r;
          pk.vy = -Math.abs(pk.vy) * SHIELD_RESTITUTION;
          if (pk.vy > -420) pk.vy = -420;
          emitEvent('shield_hit', { player: 1, x: pk.x, y: shieldY });
        }
      }

      // Top wall / P2 goal
      if (pk.y - pk.r < 0) {
        if (!inGoalMouthX) {
          pk.y = pk.r;
          pk.vy = Math.abs(pk.vy) * WALL_RESTITUTION;
          emitEvent('wall_hit', {
            x: pk.x,
            y: 0,
            intensity: clamp(Math.abs(pk.vy) / 900, 0.15, 1),
          });
        } else if (pk.y < -pk.r * 0.85) {
          scoredBy = 1; // P1 scored in top goal
          goalX = pk.x;
          goalY = 0;
          break;
        }
      }

      // Bottom wall / P1 goal
      if (pk.y + pk.r > TABLE_H) {
        if (!inGoalMouthX) {
          pk.y = TABLE_H - pk.r;
          pk.vy = -Math.abs(pk.vy) * WALL_RESTITUTION;
          emitEvent('wall_hit', {
            x: pk.x,
            y: TABLE_H,
            intensity: clamp(Math.abs(pk.vy) / 900, 0.15, 1),
          });
        } else if (pk.y > TABLE_H + pk.r * 0.85) {
          scoredBy = 2; // P2 scored in bottom goal
          goalX = pk.x;
          goalY = TABLE_H;
          break;
        }
      }

      // Goal post corners
      resolveCirclePostCollision(pk, GOAL_LEFT, 0);
      resolveCirclePostCollision(pk, GOAL_RIGHT, 0);
      resolveCirclePostCollision(pk, GOAL_LEFT, TABLE_H);
      resolveCirclePostCollision(pk, GOAL_RIGHT, TABLE_H);

      // Mallet-Puck collisions (paralyzed mallet stays solid on the table, just frozen in place)
      for (const p of [1, 2]) {
        const m = game.mallets[p];
        const dx = pk.x - m.x;
        const dy = pk.y - m.y;
        const distSq = dx * dx + dy * dy;
        const minDist = pk.r + m.r;

        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq) || 0.001;
          const nx = dx / dist;
          const ny = dy / dist;

          // Separate completely
          const overlap = minDist - dist;
          pk.x += nx * (overlap + 0.5);
          pk.y += ny * (overlap + 0.5);

          // Relative velocity
          const rvx = pk.vx - m.vx;
          const rvy = pk.vy - m.vy;
          const velAlongNormal = rvx * nx + rvy * ny;

          if (velAlongNormal < 0) {
            const isXL = game.activePowers[p]?.type === 'xl_mallet';
            const malletSpd = Math.hypot(m.vx, m.vy);
            // Strike intensity from 0 (soft block) to 1 (hard smash)
            const strikeForce = clamp(malletSpd / 1600, 0, 1);

            // Soft touches stay controlled; hard strikes transfer extra kinetic punch
            const restitution = (isXL ? 0.96 : 0.84) + strikeForce * 0.24;
            const powerMult = (isXL ? 1.24 : 1.0) * (1.0 + strikeForce * 0.35);

            const impulse = -(1 + restitution) * velAlongNormal;
            pk.vx += nx * impulse * powerMult + m.vx * (0.28 + strikeForce * 0.32);
            pk.vy += ny * impulse * powerMult + m.vy * (0.28 + strikeForce * 0.32);

            // Prevent double-accelerating on the very next substep by slightly damping swipe memory
            m.swipeVx *= 0.45;
            m.swipeVy *= 0.45;

            pk.lastTouchedBy = p;

            const impactIntensity = clamp(
              (Math.abs(velAlongNormal) * 0.65 + malletSpd * 0.55) / 1450,
              0.12,
              1
            );

            emitEvent('paddle_hit', {
              player: p,
              x: m.x + nx * m.r,
              y: m.y + ny * m.r,
              intensity: impactIntensity,
            });
          }

          // Keep puck inside horizontal bounds if pinched against a wall
          pk.x = clamp(pk.x, pk.r, TABLE_W - pk.r);
        }
      }

      // Power-up orb pickup
      if (game.orb) {
        const odx = pk.x - game.orb.x;
        const ody = pk.y - game.orb.y;
        const oMinDist = pk.r + game.orb.r;
        if (odx * odx + ody * ody < oMinDist * oMinDist) {
          let owner = pk.lastTouchedBy;
          if (owner !== 1 && owner !== 2) {
            owner = pk.vy < 0 ? 1 : 2;
          }
          const orb = game.orb;
          game.orb = null;
          game.orbSpawnTimer = 8.5 + Math.random() * 3.5;
          activatePower(owner, orb.type, orb.x, orb.y);
        }
      }
    }

    if (scoredBy !== 0) {
      handleGoal(scoredBy, goalX, goalY);
      return;
    }

    // 3. Puck-Puck collisions (when Multi-rondelle is active)
    for (let i = 0; i < game.pucks.length; i++) {
      for (let j = i + 1; j < game.pucks.length; j++) {
        const a = game.pucks[i];
        const b = game.pucks[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        const minDist = a.r + b.r;
        if (distSq > 0 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) / 2;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const imp = -1.9 * vn * 0.5;
            a.vx -= imp * nx;
            a.vy -= imp * ny;
            b.vx += imp * nx;
            b.vy += imp * ny;
            emitEvent('wall_hit', {
              x: (a.x + b.x) / 2,
              y: (a.y + b.y) / 2,
              intensity: clamp(Math.abs(vn) / 800, 0.25, 1),
            });
          }
        }
      }
    }
  }
}

function handleGoal(scorer, x, y) {
  if (scorer === 1) game.scores.p1++;
  else game.scores.p2++;

  // Clear bonus pucks and restore any destroyed mallets on goal
  game.pucks = game.pucks.filter((pk) => !pk.isBonus);
  game.mallets[1].destroyedTimer = 0;
  game.mallets[2].destroyedTimer = 0;

  emitEvent('goal', {
    scorer,
    x,
    y,
    scores: { ...game.scores },
  });

  const targetScore = tournament.active ? tournament.winScore : WIN_SCORE;

  if (game.scores.p1 >= targetScore || game.scores.p2 >= targetScore) {
    game.winner = game.scores.p1 >= targetScore ? 1 : 2;
    if (tournament.active && tournament.state === 'match_live') {
      emitEvent('win', { winner: game.winner, scores: { ...game.scores } });
      handleTournamentRoundWin(game.winner);
    } else {
      game.phase = 'gameover';
      clearPowers();
      emitEvent('win', { winner: game.winner, scores: { ...game.scores } });
    }
  } else {
    game.phase = 'goal_pause';
    game.goalPauseTimer = 1.6;
    game.serveTo = scorer === 1 ? 2 : 1; // Conceding player gets the serve
  }
}

// ============================================================================
// Main 60 Hz Loop
// ============================================================================
function tick() {
  if (tournament.active && tournament.state === 'between_matches') {
    tournament.nextMatchTimer -= DT;
    if (tournament.nextMatchTimer <= 0) {
      startNextTournamentMatch();
    }
  }

  if (game.phase === 'countdown') {
    game.countdownTimer -= DT;
    const currentInt = Math.ceil(game.countdownTimer);
    if (currentInt !== game.lastCountdownInt && currentInt > 0) {
      game.lastCountdownInt = currentInt;
      emitEvent('countdown', { value: currentInt });
    }
    if (game.countdownTimer <= 0) {
      game.phase = 'playing';
      emitEvent('countdown', { value: 0 }); // GO!
    }
  } else if (game.phase === 'playing') {
    updatePowers(DT);
    stepPhysics();
  } else if (game.phase === 'goal_pause') {
    game.goalPauseTimer -= DT;
    if (game.goalPauseTimer <= 0) {
      if (slots.p1 && slots.p2) {
        resetPuckForServe(game.serveTo);
        game.phase = 'playing';
        emitEvent('serve', { player: game.serveTo });
      } else {
        game.phase = 'waiting';
      }
    }
  }

  broadcastState();
  game.events = [];
}

function buildStatePacket() {
  const activeMatch =
    tournament.active && tournament.currentMatchId
      ? findTournamentMatch(tournament.currentMatchId)
      : null;

  const quickP1Name = slots.p1?.displayName || 'Joueur 1';
  const quickP2Name = slots.p2?.displayName || 'Joueur 2';

  return JSON.stringify({
    type: 'state',
    t: Date.now(),
    sessionMode,
    phase: game.phase,
    countdown: Math.max(0, Math.ceil(game.countdownTimer)),
    scores: game.scores,
    winScore: tournament.active ? tournament.winScore : WIN_SCORE,
    winner: game.winner,
    playerNames: {
      p1: activeMatch?.p1?.name || quickP1Name,
      p2: activeMatch?.p2?.name || quickP2Name,
    },
    players: {
      p1: Boolean(slots.p1),
      p2: Boolean(slots.p2),
      spectators: getSpectatorCount(),
    },
    tournament: serializeTournament(),
    mallets: {
      1: {
        x: Math.round(game.mallets[1].x * 10) / 10,
        y: Math.round(game.mallets[1].y * 10) / 10,
        r: game.mallets[1].r,
        paralyzed: Math.max(0, Math.round(game.mallets[1].destroyedTimer * 100) / 100),
      },
      2: {
        x: Math.round(game.mallets[2].x * 10) / 10,
        y: Math.round(game.mallets[2].y * 10) / 10,
        r: game.mallets[2].r,
        paralyzed: Math.max(0, Math.round(game.mallets[2].destroyedTimer * 100) / 100),
      },
    },
    pucks: game.pucks.map((pk) => ({
      id: pk.id,
      x: Math.round(pk.x * 10) / 10,
      y: Math.round(pk.y * 10) / 10,
      vx: Math.round(pk.vx),
      vy: Math.round(pk.vy),
      r: pk.r,
      isBonus: pk.isBonus,
    })),
    orb: game.orb
      ? {
          x: Math.round(game.orb.x),
          y: Math.round(game.orb.y),
          r: game.orb.r,
          type: game.orb.type,
          name: game.orb.name,
        }
      : null,
    powers: {
      1: game.activePowers[1]
        ? {
            type: game.activePowers[1].type,
            name: game.activePowers[1].name,
            remaining: Math.max(0, Math.round(game.activePowers[1].remaining * 100) / 100),
            duration: game.activePowers[1].duration,
            laserPhase: game.activePowers[1].laserPhase || null,
          }
        : null,
      2: game.activePowers[2]
        ? {
            type: game.activePowers[2].type,
            name: game.activePowers[2].name,
            remaining: Math.max(0, Math.round(game.activePowers[2].remaining * 100) / 100),
            duration: game.activePowers[2].duration,
            laserPhase: game.activePowers[2].laserPhase || null,
          }
        : null,
    },
    events: game.events,
  });
}

function broadcastState() {
  if (clients.size === 0) return;
  const payload = buildStatePacket();
  for (const ws of clients) {
    if (ws.readyState === 1) {
      ws.send(payload);
    }
  }
}

// ============================================================================
// HTTP Server (Static files + /api/info)
// ============================================================================
const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ profiles: ALLOWED_PROFILES, leaderboard: getLeaderboard(), history: tournamentHistory }));
    return;
  }

  if (pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ip: primaryIP,
        ips: localIPs,
        port: PORT,
        url: serverUrl,
        qrDataUrl: cachedQrDataUrl,
        players: {
          p1: Boolean(slots.p1),
          p2: Boolean(slots.p2),
          spectators: getSpectatorCount(),
        },
      })
    );
    return;
  }

  let filePath = pathname === '/' || pathname === '/tv' ? '/index.html' : pathname;
  if (pathname === '/admin' || pathname === '/serveur') {
    filePath = '/admin.html';
  }
  // Prevent directory traversal
  const resolved = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// ============================================================================
// WebSocket Server
// ============================================================================
const wss = new WebSocketServer({ server });

function assignRole(ws, requestedRole) {
  // Release previous slot if switching roles
  if (ws.role === 'p1' && slots.p1 === ws) slots.p1 = null;
  if (ws.role === 'p2' && slots.p2 === ws) slots.p2 = null;

  let assigned = 'spectator';

  if (requestedRole === 'p1') {
    if (!slots.p1) {
      slots.p1 = ws;
      assigned = 'p1';
    } else if (!slots.p2) {
      slots.p2 = ws;
      assigned = 'p2';
    }
  } else if (requestedRole === 'p2') {
    if (!slots.p2) {
      slots.p2 = ws;
      assigned = 'p2';
    } else if (!slots.p1) {
      slots.p1 = ws;
      assigned = 'p1';
    }
  } else if (requestedRole === 'auto') {
    if (!slots.p1) {
      slots.p1 = ws;
      assigned = 'p1';
    } else if (!slots.p2) {
      slots.p2 = ws;
      assigned = 'p2';
    } else {
      assigned = 'spectator';
    }
  } else {
    assigned = 'spectator';
  }

  ws.role = assigned;

  ws.send(
    JSON.stringify({
      type: 'assigned',
      role: assigned,
      table: { w: TABLE_W, h: TABLE_H, goalW: GOAL_W },
    })
  );

  // Start match automatically when both players are connected
  if (slots.p1 && slots.p2 && game.phase === 'waiting') {
    startCountdown(0);
  }
}

let manualHostWs = null;

function isLoopbackAddress(addr) {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function hasLocalPcConnected() {
  for (const c of clients) {
    if (c.isLocalPC && c.readyState === 1) return true;
  }
  return false;
}

function isHost(ws) {
  if (!ws) return false;
  if (ws.isLocalPC) return true;
  if (hasLocalPcConnected()) return false;
  return manualHostWs === ws;
}

function broadcastHostStatus() {
  const hasPc = hasLocalPcConnected();
  for (const c of clients) {
    if (c.readyState === 1) {
      c.send(
        JSON.stringify({
          type: 'host_status',
          isHost: isHost(c),
          hasPcHost: hasPc,
          hasManualHost: Boolean(manualHostWs && manualHostWs.readyState === 1),
        })
      );
    }
  }
}

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.role = 'spectator';
  ws.isLocalPC = isLoopbackAddress(req?.socket?.remoteAddress);
  clients.add(ws);
  if (ws.isLocalPC) {
    manualHostWs = null; // Local PC automatically takes referee authority
  }
  broadcastHostStatus();

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'join': {
        if (msg.profile) {
          const prof = normalizeProfile(msg.profile);
          const av = typeof msg.avatar === 'string' ? msg.avatar.trim().slice(0, 4) : '';
          const al = typeof msg.alias === 'string' ? msg.alias.trim().slice(0, 14) : '';
          ws.profile = prof;
          ws.displayName = [av, al || prof].filter(Boolean).join(' ');
        }
        assignRole(ws, msg.role || 'auto');
        break;
      }

      case 'input': {
        if (ws.role !== 'p1' && ws.role !== 'p2') return;
        const pNum = ws.role === 'p1' ? 1 : 2;
        if (typeof msg.x === 'number' && typeof msg.y === 'number' && Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
          const m = game.mallets[pNum];
          const now = Date.now();
          const dtSec = (now - m.lastInputTime) / 1000;

          if (m.lastInputTime > 0 && dtSec > 0.004 && dtSec < 0.085) {
            const rawVx = (msg.x - m.lastInputX) / Math.max(dtSec, 0.01);
            const rawVy = (msg.y - m.lastInputY) / Math.max(dtSec, 0.01);
            const spd = Math.hypot(rawVx, rawVy);
            let cvx = rawVx;
            let cvy = rawVy;
            if (spd > MAX_MALLET_SPEED) {
              const r = MAX_MALLET_SPEED / spd;
              cvx *= r;
              cvy *= r;
            }
            // Smoothly blend new swipe velocity
            m.swipeVx = m.swipeVx * 0.3 + cvx * 0.7;
            m.swipeVy = m.swipeVy * 0.3 + cvy * 0.7;
          } else {
            m.swipeVx = 0;
            m.swipeVy = 0;
          }

          m.lastInputX = msg.x;
          m.lastInputY = msg.y;
          m.lastInputTime = now;
          m.tx = msg.x;
          m.ty = msg.y;
          m.active = true;
        }
        break;
      }

      case 'ping': {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
        }
        break;
      }

      case 'restart': {
        if (tournament.active && !isHost(ws)) break;
        restartMatch();
        break;
      }

      case 'claim_host': {
        if (!hasLocalPcConnected()) {
          manualHostWs = ws;
          broadcastHostStatus();
        }
        break;
      }

      case 'set_session_mode': {
        if (!isHost(ws)) break;
        const target = msg.mode === 'tournament' ? 'tournament' : 'quick';
        if (target === 'tournament') {
          sessionMode = 'tournament';
          if (!tournament.active) {
            tournament.state = 'registration';
            slots.p1 = null;
            slots.p2 = null;
            game.phase = 'waiting';
            for (const c of clients) {
              sendRoleToClient(c, 'spectator');
            }
          }
        } else {
          sessionMode = 'quick';
          resetTournament(false);
          for (const c of clients) {
            sendRoleToClient(c, 'spectator');
          }
        }
        break;
      }

      case 'tournament_register': {
        const profile = normalizeProfile(msg.profile || msg.name);
        const avatar = typeof msg.avatar === 'string' ? msg.avatar.trim().slice(0, 4) : '';
        const alias = typeof msg.alias === 'string' ? msg.alias.trim().slice(0, 14) : '';
        const displayName = [avatar, alias || profile].filter(Boolean).join(' ');
        const avatarSummary = [avatar, alias].filter(Boolean).join(' ');

        // Reconnect existing player by playerId if possible
        let existing = msg.playerId ? findRosterPlayer(msg.playerId) : null;
        if (existing) {
          existing.ws = ws;
          existing.connected = true;
          if (!tournament.active) {
            // Check if switching to a profile already taken by someone else
            const taken =
              profile !== 'Invité' &&
              tournament.roster.some((p) => p.id !== existing.id && p.connected && p.profile === profile);
            if (!taken) {
              existing.profile = profile;
              existing.avatar = avatarSummary;
              existing.alias = alias;
              existing.name = displayName;
            }
          }
          ws.playerId = existing.id;

          // If they are in the active match, re-assign their slot immediately!
          if (tournament.active && tournament.state === 'match_live') {
            const cur = findTournamentMatch(tournament.currentMatchId);
            if (cur?.p1?.id === existing.id) {
              slots.p1 = ws;
              sendRoleToClient(ws, 'p1');
              if (slots.p1 && slots.p2 && game.phase === 'waiting') startCountdown(0);
            } else if (cur?.p2?.id === existing.id) {
              slots.p2 = ws;
              sendRoleToClient(ws, 'p2');
              if (slots.p1 && slots.p2 && game.phase === 'waiting') startCountdown(0);
            }
          }
        } else {
          if (tournament.active && tournament.state !== 'finished') {
            ws.send(JSON.stringify({ type: 'tournament_error', message: 'Tournoi déjà en cours (mode spectateur).' }));
            break;
          }
          // Prevent duplicate registration for the 4 fixed family profiles
          const taken =
            profile !== 'Invité' &&
            tournament.roster.some((p) => p.connected && p.profile === profile);
          if (taken) {
            ws.send(JSON.stringify({ type: 'tournament_error', message: `${profile} est déjà inscrit sur un autre téléphone.` }));
            break;
          }
          if (tournament.state === 'idle' || tournament.state === 'finished') {
            tournament.state = 'registration';
            tournament.active = false;
          }
          const newId = `p_${nextPlayerId++}`;
          existing = { id: newId, profile, avatar: avatarSummary, alias, name: displayName, ws, connected: true };
          tournament.roster.push(existing);
          ws.playerId = newId;
        }

        ws.send(
          JSON.stringify({
            type: 'registered',
            playerId: existing.id,
            profile: existing.profile,
            avatar: existing.avatar,
            name: existing.name,
          })
        );
        break;
      }

      case 'tournament_leave': {
        if (!tournament.active && ws.playerId) {
          tournament.roster = tournament.roster.filter((p) => p.id !== ws.playerId);
          ws.playerId = null;
          ws.send(JSON.stringify({ type: 'unregistered' }));
        }
        break;
      }

      case 'tournament_set_config':
      case 'tournament_set_score': {
        if (!isHost(ws) || tournament.active) break;
        if (msg.winScore !== undefined) {
          const val = parseInt(msg.winScore, 10);
          if ([3, 5, 7].includes(val)) tournament.winScore = val;
        }
        if (msg.bestOf !== undefined) {
          const bo = parseInt(msg.bestOf, 10);
          if ([1, 3, 5].includes(bo)) tournament.bestOf = bo;
        }
        if (typeof msg.powersEnabled === 'boolean') {
          tournament.powersEnabled = msg.powersEnabled;
        }
        break;
      }

      case 'tournament_shuffle': {
        if (!isHost(ws) || tournament.active) break;
        shuffleRoster();
        break;
      }

      case 'tournament_start': {
        if (!isHost(ws)) break;
        if (!tournament.active) {
          const ok = generateTournamentBracket();
          if (!ok) {
            ws.send(JSON.stringify({ type: 'tournament_error', message: 'Il faut au moins 2 joueurs inscrits.' }));
          }
        }
        break;
      }

      case 'tournament_next_match': {
        if (!isHost(ws)) break;
        if (tournament.active && tournament.state === 'between_matches') {
          startNextTournamentMatch();
        }
        break;
      }

      case 'tournament_forfeit': {
        if (!isHost(ws)) break;
        if (tournament.active && tournament.state === 'match_live') {
          const forfeitSlot = msg.slot === 1 ? 1 : 2;
          const winnerSlot = forfeitSlot === 1 ? 2 : 1;
          finishTournamentMatch(winnerSlot);
        }
        break;
      }

      case 'tournament_reset': {
        if (!isHost(ws)) break;
        resetTournament(true);
        break;
      }

      case 'tournament_exit': {
        if (!isHost(ws)) break;
        resetTournament(false);
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    if (manualHostWs === ws) manualHostWs = null;
    if (ws.isLocalPC || manualHostWs === null) {
      broadcastHostStatus();
    }
    if (ws.playerId) {
      const rp = findRosterPlayer(ws.playerId);
      if (rp && rp.ws === ws) {
        rp.connected = false;
        rp.ws = null;
      }
    }
    let playerLeft = false;
    if (slots.p1 === ws) {
      slots.p1 = null;
      playerLeft = true;
    }
    if (slots.p2 === ws) {
      slots.p2 = null;
      playerLeft = true;
    }

    if (playerLeft && (game.phase === 'playing' || game.phase === 'countdown' || game.phase === 'goal_pause')) {
      game.phase = 'waiting';
      emitEvent('player_disconnected');
    }
  });

  ws.on('error', () => {
    // Handled cleanly by close
  });
});

// Dead-connection cleanup heartbeat every 10s
const heartbeatInterval = setInterval(() => {
  for (const ws of clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 10000);

// Start authoritative 60 Hz physics loop
const physicsInterval = setInterval(tick, Math.round(1000 / TICK_RATE));

// ============================================================================
// Startup
// ============================================================================
async function start() {
  try {
    cachedQrDataUrl = await QRCode.toDataURL(serverUrl, {
      margin: 2,
      width: 240,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch (err) {
    console.warn('Impossible de générer le QR code image :', err.message);
  }

  server.listen(PORT, HOST, async () => {
    console.clear();
    console.log('==============================================================');
    console.log('   🏒  NEON AIR HOCKEY LAN — SERVEUR AUTORITAIRE (60 Hz)  🏒');
    console.log('==============================================================');
    console.log(`  Console Arbitre (PC)  : http://localhost:${PORT}/admin`);
    console.log(`  URL locale (PC)       : http://localhost:${PORT}`);
    console.log(`  URL Wi-Fi (Android)   : ${serverUrl}`);
    if (localIPs.length > 1) {
      console.log('  Autres interfaces IP  :');
      for (const item of localIPs.slice(1)) {
        console.log(`    - http://${item.address}:${PORT} (${item.name})`);
      }
    }
    console.log(`  Port TCP à ouvrir     : ${PORT} (Pare-feu Windows, profil Privé)`);
    console.log('--------------------------------------------------------------');
    console.log('  Scanne ce QR code depuis les téléphones Android :');
    console.log('');
    try {
      const asciiQr = await QRCode.toString(serverUrl, { type: 'terminal', small: true });
      console.log(asciiQr);
    } catch {
      console.log(`  -> Ouvre ${serverUrl} sur les téléphones Android.`);
    }
    console.log('==============================================================');
  });
}

process.on('SIGINT', () => {
  clearInterval(physicsInterval);
  clearInterval(heartbeatInterval);
  wss.close();
  server.close(() => process.exit(0));
});

start();
