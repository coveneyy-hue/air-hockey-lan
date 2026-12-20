(() => {
  'use strict';

  // ==========================================================================
  // Themes
  // ==========================================================================
  const THEMES = {
    cyber: {
      id: 'cyber',
      name: 'Néon Cyber',
      tableBg: '#080e24',
      tableBg2: '#0b1433',
      gridColor: 'rgba(56, 189, 248, 0.06)',
      borderColor: '#38bdf8',
      centerLine: 'rgba(56, 189, 248, 0.35)',
      creaseColor: 'rgba(148, 163, 184, 0.25)',
      goalBg: '#020617',
      p1: '#00f0ff',
      p1Dark: '#0369a1',
      p2: '#ff2e97',
      p2Dark: '#9d174d',
      puck: '#fff7d6',
      puckStroke: '#fbbf24',
      bonusPuck: '#bef264',
      bonusStroke: '#84cc16',
      glow: true,
    },
    ice: {
      id: 'ice',
      name: 'Glace Classique',
      tableBg: '#e2f1fc',
      tableBg2: '#cfe7f9',
      gridColor: 'rgba(14, 116, 144, 0.06)',
      borderColor: '#1e3a8a',
      centerLine: 'rgba(220, 38, 38, 0.55)',
      creaseColor: 'rgba(2, 132, 199, 0.45)',
      goalBg: '#0f172a',
      p1: '#0284c7',
      p1Dark: '#075985',
      p2: '#e11d48',
      p2Dark: '#9f1239',
      puck: '#1e293b',
      puckStroke: '#0f172a',
      bonusPuck: '#f59e0b',
      bonusStroke: '#b45309',
      glow: false,
    },
    synthwave: {
      id: 'synthwave',
      name: 'Synthwave 80s',
      tableBg: '#16062c',
      tableBg2: '#230a42',
      gridColor: 'rgba(232, 121, 249, 0.09)',
      borderColor: '#f472b6',
      centerLine: 'rgba(251, 191, 36, 0.45)',
      creaseColor: 'rgba(232, 121, 249, 0.35)',
      goalBg: '#090214',
      p1: '#ff9e00',
      p1Dark: '#c2410c',
      p2: '#e879f9',
      p2Dark: '#86198f',
      puck: '#fef08a',
      puckStroke: '#f59e0b',
      bonusPuck: '#22d3ee',
      bonusStroke: '#0891b2',
      glow: true,
    },
    lava: {
      id: 'lava',
      name: 'Lave & Émeraude',
      tableBg: '#170d09',
      tableBg2: '#22130d',
      gridColor: 'rgba(251, 146, 60, 0.07)',
      borderColor: '#f97316',
      centerLine: 'rgba(251, 146, 60, 0.38)',
      creaseColor: 'rgba(16, 185, 129, 0.32)',
      goalBg: '#090402',
      p1: '#fb923c',
      p1Dark: '#9a3412',
      p2: '#10b981',
      p2Dark: '#065f46',
      puck: '#fef9c3',
      puckStroke: '#f97316',
      bonusPuck: '#34d399',
      bonusStroke: '#059669',
      glow: true,
    },
  };

  const THEME_ORDER = ['cyber', 'ice', 'synthwave', 'lava'];

  const POWER_META = {
    xl_mallet: { icon: '🔷', label: 'Maillet XL', color: '#38bdf8', short: 'XL' },
    shield: { icon: '🛡️', label: 'Mur bouclier', color: '#22c55e', short: '🛡' },
    multi_puck: { icon: '⚡', label: 'Multi-rondelle', color: '#f59e0b', short: '2×' },
    laser: { icon: '🔴', label: 'Rayon Laser', color: '#ef4444', short: 'LZR' },
  };

  // ==========================================================================
  // Web Audio API Sound Engine (zero external files)
  // ==========================================================================
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.enabled = localStorage.getItem('airhockey_sound') !== 'off';
    }

    unlock() {
      if (!this.enabled) return;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
      localStorage.setItem('airhockey_sound', this.enabled ? 'on' : 'off');
      if (this.enabled) this.unlock();
    }

    _tone(freq, endFreq, duration, type = 'sine', gainVal = 0.2, delay = 0) {
      if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainVal, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playClick() {
      this._tone(640, 880, 0.05, 'triangle', 0.08);
    }

    playPaddleHit(intensity = 0.6) {
      const vol = 0.1 + intensity * 0.22;
      this._tone(210 + intensity * 140, 95, 0.075, 'triangle', vol);
      this._tone(780 + intensity * 420, 320, 0.04, 'sine', vol * 0.55);
    }

    playWallHit(intensity = 0.5) {
      const vol = 0.06 + intensity * 0.14;
      this._tone(340 + intensity * 120, 140, 0.055, 'sine', vol);
    }

    playShieldHit() {
      this._tone(420, 920, 0.14, 'sine', 0.18);
      this._tone(630, 1260, 0.14, 'triangle', 0.1, 0.02);
    }

    playPowerSpawn() {
      this._tone(520, 780, 0.18, 'sine', 0.09);
      this._tone(780, 1040, 0.2, 'sine', 0.07, 0.08);
    }

    playPowerPickup(type) {
      const notes =
        type === 'xl_mallet'
          ? [330, 440, 554, 659]
          : type === 'shield'
          ? [392, 494, 587, 784]
          : type === 'laser'
          ? [520, 390, 680, 960]
          : [440, 554, 659, 880];
      notes.forEach((n, idx) => {
        this._tone(n, n * 1.03, 0.13, 'triangle', 0.14, idx * 0.055);
      });
    }

    playLaserFire() {
      this._tone(1320, 260, 0.22, 'sawtooth', 0.14);
      this._tone(880, 180, 0.18, 'square', 0.07, 0.01);
    }

    playMalletDestroyed() {
      this._tone(190, 48, 0.45, 'sawtooth', 0.24);
      this._tone(420, 75, 0.35, 'square', 0.14, 0.03);
      this._tone(120, 38, 0.5, 'triangle', 0.2, 0.08);
    }

    playMalletRespawn() {
      this._tone(360, 720, 0.18, 'sine', 0.12);
      this._tone(540, 1080, 0.2, 'triangle', 0.1, 0.08);
    }

    playPowerEnd() {
      this._tone(480, 220, 0.2, 'sine', 0.08);
    }

    playCountdown(val) {
      if (val > 0) {
        this._tone(520, 520, 0.11, 'sine', 0.14);
      } else {
        this._tone(784, 1046, 0.22, 'triangle', 0.2);
      }
    }

    playGoal(positive = true) {
      if (positive) {
        this._tone(261.6, 261.6, 0.35, 'sawtooth', 0.12, 0);
        this._tone(329.6, 329.6, 0.35, 'sawtooth', 0.12, 0.05);
        this._tone(392.0, 523.2, 0.45, 'triangle', 0.18, 0.1);
        this._tone(523.2, 659.2, 0.45, 'sine', 0.16, 0.18);
      } else {
        this._tone(220, 140, 0.35, 'sawtooth', 0.14, 0);
        this._tone(165, 98, 0.4, 'triangle', 0.14, 0.1);
      }
    }

    playWin(isWinner = true) {
      const seq = isWinner ? [523, 659, 784, 1046] : [392, 349, 311, 261];
      seq.forEach((f, i) => {
        this._tone(f, f, 0.26, 'triangle', 0.16, i * 0.12);
      });
    }
  }

  const sfx = new SoundFX();

  // ==========================================================================
  // DOM References
  // ==========================================================================
  const lobbyScreen = document.getElementById('lobby-screen');
  const gameScreen = document.getElementById('game-screen');
  const slotP1El = document.getElementById('slot-p1');
  const slotP2El = document.getElementById('slot-p2');
  const qrImg = document.getElementById('qr-img');
  const lanUrlEl = document.getElementById('lan-url');

  const lobbySoundBtn = document.getElementById('lobby-sound-btn');
  const lobbyFsBtn = document.getElementById('lobby-fs-btn');
  const hudRoleTag = document.getElementById('hud-role-tag');
  const topLabelEl = document.getElementById('top-label');
  const bottomLabelEl = document.getElementById('bottom-label');
  const topScoreEl = document.getElementById('top-score');
  const bottomScoreEl = document.getElementById('bottom-score');
  const pingBadge = document.getElementById('ping-badge');

  const btnBackLobby = document.getElementById('btn-back-lobby');
  const btnThemeCycle = document.getElementById('btn-theme-cycle');
  const btnSoundToggle = document.getElementById('btn-sound-toggle');
  const btnFullscreen = document.getElementById('btn-fullscreen');
  const btnRestart = document.getElementById('btn-restart');
  const btnRematch = document.getElementById('btn-rematch');

  const powerTopEl = document.getElementById('power-top');
  const powerBottomEl = document.getElementById('power-bottom');

  const centerOverlay = document.getElementById('center-overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlaySub = document.getElementById('overlay-sub');
  const overlayActions = document.getElementById('overlay-actions');

  const stage = document.getElementById('stage');
  const canvas = document.getElementById('table-canvas');
  const ctx = canvas.getContext('2d');

  // ==========================================================================
  // Client State
  // ==========================================================================
  let currentThemeId = localStorage.getItem('airhockey_theme') || 'cyber';
  if (!THEMES[currentThemeId]) currentThemeId = 'cyber';

  let tableW = 600;
  let tableH = 1000;
  let goalW = 216;
  let scale = 1;

  let ws = null;
  let requestedRole = null;
  let myRole = null; // 'p1' | 'p2' | 'spectator'
  let inGame = false;
  let reconnectTimer = null;
  let pingInterval = null;

  let latestState = null;

  // Interpolated render state for silky-smooth 60+ fps visuals
  const renderMallets = {
    1: { x: 300, y: 800, r: 38 },
    2: { x: 300, y: 200, r: 38 },
  };
  const renderPucks = new Map(); // id -> { x, y, r, isBonus, trail: [] }

  // Local touch prediction
  let activePointerId = null;
  let localTarget = null; // { x, y } in logical server coords
  let lastInputSent = 0;

  // Visual FX
  const particles = [];
  const shockwaves = [];
  let screenShake = 0;
  let goalFlash = 0;
  let goalFlashColor = '#ffffff';

  // ==========================================================================
  // Theme & Sound UI Helpers
  // ==========================================================================
  function applyTheme(themeId) {
    if (!THEMES[themeId]) return;
    currentThemeId = themeId;
    document.documentElement.setAttribute('data-theme', themeId);
    localStorage.setItem('airhockey_theme', themeId);

    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeChoice === themeId);
    });
  }

  function updateSoundUI() {
    lobbySoundBtn.textContent = sfx.enabled ? '🔊 Sons : Activés' : '🔇 Sons : Coupés';
    btnSoundToggle.textContent = sfx.enabled ? '🔊' : '🔇';
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  applyTheme(currentThemeId);
  updateSoundUI();

  // ==========================================================================
  // Fetch LAN Info (QR code & IP)
  // ==========================================================================
  async function loadLanInfo() {
    try {
      const res = await fetch('/api/info');
      const info = await res.json();
      lanUrlEl.textContent = info.url;
      if (info.qrDataUrl) {
        qrImg.src = info.qrDataUrl;
      }
      updateLobbySlots(info.players);
    } catch {
      lanUrlEl.textContent = window.location.origin;
    }
  }

  function updateLobbySlots(players) {
    if (!players) return;
    slotP1El.classList.toggle('connected', Boolean(players.p1));
    slotP1El.querySelector('.slot-state').textContent = players.p1 ? 'Connecté' : 'Libre';
    slotP2El.classList.toggle('connected', Boolean(players.p2));
    slotP2El.querySelector('.slot-state').textContent = players.p2 ? 'Connecté' : 'Libre';
  }

  // ==========================================================================
  // WebSocket Connection
  // ==========================================================================
  function connectWS() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}`);

    ws.addEventListener('open', () => {
      if (requestedRole) {
        ws.send(JSON.stringify({ type: 'join', role: requestedRole }));
      }
      clearInterval(pingInterval);
      pingInterval = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping', t: Date.now() }));
        }
      }, 1500);
      ws.send(JSON.stringify({ type: 'ping', t: Date.now() }));
    });

    ws.addEventListener('message', (evt) => {
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }

      if (msg.type === 'pong') {
        const rtt = Math.max(1, Date.now() - msg.t);
        pingBadge.textContent = `${rtt} ms`;
        pingBadge.classList.toggle('warn', rtt >= 55 && rtt < 120);
        pingBadge.classList.toggle('bad', rtt >= 120);
        return;
      }

      if (msg.type === 'assigned') {
        myRole = msg.role;
        if (msg.table) {
          tableW = msg.table.w;
          tableH = msg.table.h;
          goalW = msg.table.goalW;
          resizeCanvas();
        }
        updateRoleLabels();
        return;
      }

      if (msg.type === 'state') {
        latestState = msg;
        updateLobbySlots(msg.players);
        if (inGame) {
          updateHUD(msg);
          if (msg.events && msg.events.length > 0) {
            handleServerEvents(msg.events);
          }
        }
      }
    });

    ws.addEventListener('close', () => {
      clearInterval(pingInterval);
      pingBadge.textContent = 'OFF';
      pingBadge.classList.add('bad');
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWS, 1200);
    });
  }

  function updateRoleLabels() {
    if (myRole === 'p1') {
      hudRoleTag.textContent = 'J1';
      topLabelEl.textContent = 'J2';
      bottomLabelEl.textContent = 'TOI (J1)';
    } else if (myRole === 'p2') {
      hudRoleTag.textContent = 'J2';
      topLabelEl.textContent = 'J1';
      bottomLabelEl.textContent = 'TOI (J2)';
    } else {
      hudRoleTag.textContent = 'TABLE';
      topLabelEl.textContent = 'J2';
      bottomLabelEl.textContent = 'J1';
    }
  }

  function joinAs(role) {
    sfx.unlock();
    sfx.playClick();
    requestedRole = role;
    inGame = true;
    lobbyScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    resizeCanvas();

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'join', role }));
    } else {
      connectWS();
    }
  }

  function returnToLobby() {
    sfx.playClick();
    inGame = false;
    requestedRole = 'spectator';
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'join', role: 'spectator' }));
    }
    gameScreen.classList.add('hidden');
    lobbyScreen.classList.remove('hidden');
    loadLanInfo();
  }

  // ==========================================================================
  // Coordinate Mapping (Asymmetric View for P2!)
  // ==========================================================================
  function isFlipped() {
    return myRole === 'p2';
  }

  function toViewCoords(lx, ly) {
    if (isFlipped()) {
      return { x: tableW - lx, y: tableH - ly };
    }
    return { x: lx, y: ly };
  }

  function clientToLogical(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const vx = ((clientX - rect.left) / rect.width) * tableW;
    const vy = ((clientY - rect.top) / rect.height) * tableH;
    if (isFlipped()) {
      return { x: tableW - vx, y: tableH - vy };
    }
    return { x: vx, y: vy };
  }

  // ==========================================================================
  // HUD & Events
  // ==========================================================================
  function updatePowerPill(el, power) {
    if (!power) {
      el.classList.add('hidden');
      return;
    }
    const meta = POWER_META[power.type] || { icon: '✨', label: power.name, color: '#38bdf8' };
    el.classList.remove('hidden');
    el.style.borderColor = meta.color;
    el.querySelector('.power-icon').textContent = meta.icon;
    el.querySelector('.power-name').textContent = meta.label;
    el.querySelector('.power-time').textContent = `${power.remaining.toFixed(1)}s`;
    const pct = Math.max(0, Math.min(100, (power.remaining / power.duration) * 100));
    const fill = el.querySelector('.power-fill');
    fill.style.width = `${pct}%`;
    fill.style.background = meta.color;
  }

  function updateHUD(state) {
    const flipped = isFlipped();
    // Bottom score = P2 if flipped, else P1
    const bottomPlayer = flipped ? 2 : 1;
    const topPlayer = flipped ? 1 : 2;

    bottomScoreEl.textContent = bottomPlayer === 1 ? state.scores.p1 : state.scores.p2;
    topScoreEl.textContent = topPlayer === 1 ? state.scores.p1 : state.scores.p2;

    updatePowerPill(powerBottomEl, state.powers[bottomPlayer]);
    updatePowerPill(powerTopEl, state.powers[topPlayer]);

    // Center overlay
    if (state.phase === 'waiting') {
      centerOverlay.classList.remove('hidden');
      overlayActions.classList.add('hidden');
      overlayTitle.textContent = 'En attente...';
      const missing = !state.players.p1 && !state.players.p2
        ? 'En attente des 2 joueurs'
        : !state.players.p1
        ? 'En attente du Joueur 1'
        : 'En attente du Joueur 2';
      overlaySub.textContent = missing;
    } else if (state.phase === 'countdown') {
      centerOverlay.classList.remove('hidden');
      overlayActions.classList.add('hidden');
      overlayTitle.textContent = state.countdown > 0 ? `${state.countdown}` : 'GO !';
      overlaySub.textContent = 'Préparez-vous !';
    } else if (state.phase === 'gameover') {
      centerOverlay.classList.remove('hidden');
      overlayActions.classList.remove('hidden');
      const iWon = (myRole === 'p1' && state.winner === 1) || (myRole === 'p2' && state.winner === 2);
      if (myRole === 'spectator') {
        overlayTitle.textContent = `🏆 Joueur ${state.winner} gagne !`;
      } else {
        overlayTitle.textContent = iWon ? '🏆 VICTOIRE !' : '💥 DÉFAITE';
      }
      overlaySub.textContent = `Score final : ${state.scores.p1} - ${state.scores.p2}`;
    } else {
      centerOverlay.classList.add('hidden');
    }
  }

  function spawnParticles(lx, ly, color, count = 14, speed = 260) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.85) * speed;
      particles.push({
        x: lx,
        y: ly,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 2.5 + Math.random() * 3.5,
        life: 1,
        decay: 1.8 + Math.random() * 1.4,
        color,
      });
    }
  }

  function spawnShockwave(lx, ly, color, maxR = 65) {
    shockwaves.push({ x: lx, y: ly, r: 8, maxR, color, life: 1 });
  }

  function handleServerEvents(events) {
    const theme = THEMES[currentThemeId];
    for (const ev of events) {
      switch (ev.type) {
        case 'paddle_hit': {
          const col = ev.player === 1 ? theme.p1 : theme.p2;
          const intense = ev.intensity || 0.5;
          spawnParticles(ev.x, ev.y, col, Math.round(5 + intense * 22), 180 + intense * 320);
          if (intense > 0.72) {
            spawnParticles(ev.x, ev.y, '#ffffff', Math.round(intense * 10), 260 + intense * 220);
          }
          spawnShockwave(ev.x, ev.y, col, 28 + intense * 68);
          screenShake = Math.max(screenShake, intense > 0.35 ? intense * 9 : 0);
          sfx.playPaddleHit(intense);
          break;
        }
        case 'wall_hit': {
          spawnParticles(ev.x, ev.y, theme.borderColor, 6, 170);
          sfx.playWallHit(ev.intensity);
          break;
        }
        case 'shield_hit': {
          spawnParticles(ev.x, ev.y, '#22c55e', 18, 320);
          spawnShockwave(ev.x, ev.y, '#22c55e', 80);
          screenShake = Math.max(screenShake, 7);
          sfx.playShieldHit();
          break;
        }
        case 'powerup_spawn': {
          const meta = POWER_META[ev.powerType];
          spawnShockwave(ev.x, ev.y, meta ? meta.color : '#fff', 70);
          sfx.playPowerSpawn();
          break;
        }
        case 'powerup_pickup': {
          const meta = POWER_META[ev.powerType];
          const col = meta ? meta.color : '#fff';
          spawnParticles(ev.x, ev.y, col, 26, 360);
          spawnShockwave(ev.x, ev.y, col, 110);
          sfx.playPowerPickup(ev.powerType);
          break;
        }
        case 'powerup_end': {
          sfx.playPowerEnd();
          break;
        }
        case 'laser_fire': {
          sfx.playLaserFire();
          break;
        }
        case 'mallet_paralyzed': {
          spawnParticles(ev.x, ev.y, '#facc15', 30, 380);
          spawnParticles(ev.x, ev.y, '#ef4444', 20, 320);
          spawnParticles(ev.x, ev.y, '#ffffff', 12, 260);
          spawnShockwave(ev.x, ev.y, '#facc15', 130);
          screenShake = 11;
          sfx.playMalletDestroyed();
          break;
        }
        case 'mallet_recovered': {
          const col = ev.player === 1 ? theme.p1 : theme.p2;
          spawnParticles(ev.x, ev.y, col, 16, 200);
          spawnShockwave(ev.x, ev.y, col, 70);
          sfx.playMalletRespawn();
          break;
        }
        case 'countdown': {
          sfx.playCountdown(ev.value);
          break;
        }
        case 'goal': {
          const col = ev.scorer === 1 ? theme.p1 : theme.p2;
          spawnParticles(ev.x, ev.y, col, 48, 520);
          spawnParticles(ev.x, ev.y, '#ffffff', 22, 420);
          spawnShockwave(ev.x, ev.y, col, 180);
          screenShake = 14;
          goalFlash = 0.55;
          goalFlashColor = col;
          const isMine =
            myRole === 'spectator' ||
            (myRole === 'p1' && ev.scorer === 1) ||
            (myRole === 'p2' && ev.scorer === 2);
          sfx.playGoal(isMine);
          break;
        }
        case 'win': {
          const isWinner =
            myRole === 'spectator' ||
            (myRole === 'p1' && ev.winner === 1) ||
            (myRole === 'p2' && ev.winner === 2);
          sfx.playWin(isWinner);
          break;
        }
        default:
          break;
      }
    }
  }

  // ==========================================================================
  // Pointer / Touch Controls (Mobile-first)
  // ==========================================================================
  function sendPointerInput(clientX, clientY, force = false) {
    if (myRole !== 'p1' && myRole !== 'p2') return;
    const pos = clientToLogical(clientX, clientY);
    const pNum = myRole === 'p1' ? 1 : 2;
    const r = renderMallets[pNum].r || 38;
    const minY = pNum === 1 ? tableH / 2 + r : r;
    const maxY = pNum === 1 ? tableH - r : tableH / 2 - r;

    pos.x = Math.max(r, Math.min(tableW - r, pos.x));
    pos.y = Math.max(minY, Math.min(maxY, pos.y));
    localTarget = pos;

    const now = performance.now();
    if (!force && now - lastInputSent < 11) return; // ~90 Hz cap
    lastInputSent = now;

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', x: Math.round(pos.x * 10) / 10, y: Math.round(pos.y * 10) / 10 }));
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    sfx.unlock();
    if (myRole !== 'p1' && myRole !== 'p2') return;
    if (activePointerId !== null) return;
    activePointerId = e.pointerId;
    canvas.setPointerCapture?.(e.pointerId);
    sendPointerInput(e.clientX, e.clientY, true);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activePointerId) return;
    sendPointerInput(e.clientX, e.clientY, false);
  });

  const endPointer = (e) => {
    if (e.pointerId === activePointerId) {
      activePointerId = null;
      localTarget = null;
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  // Prevent accidental pinch-zoom / scroll on Android Chrome
  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  // ==========================================================================
  // Canvas Sizing
  // ==========================================================================
  function resizeCanvas() {
    const availW = stage.clientWidth - 12;
    const availH = stage.clientHeight - 12;
    if (availW <= 0 || availH <= 0) return;

    const aspect = tableW / tableH;
    let cssW = availW;
    let cssH = cssW / aspect;
    if (cssH > availH) {
      cssH = availH;
      cssW = cssH * aspect;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${Math.floor(cssW)}px`;
    canvas.style.height = `${Math.floor(cssH)}px`;
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    scale = canvas.width / tableW;
  }

  window.addEventListener('resize', resizeCanvas);

  // ==========================================================================
  // Render Loop (60+ fps with smoothing & particles)
  // ==========================================================================
  let lastFrameTime = performance.now();

  function updateInterpolation(dt) {
    if (!latestState) return;
    const myNum = myRole === 'p1' ? 1 : myRole === 'p2' ? 2 : 0;

    // Smooth mallets (with snappy local prediction for own mallet)
    for (const p of [1, 2]) {
      const srv = latestState.mallets[p];
      const rm = renderMallets[p];
      rm.r += (srv.r - rm.r) * Math.min(1, dt * 16);

      if (p === myNum && localTarget && !(srv.paralyzed > 0)) {
        // Blend 70% local finger + 30% authoritative server to feel instant & stay synced
        const blendX = localTarget.x * 0.7 + srv.x * 0.3;
        const blendY = localTarget.y * 0.7 + srv.y * 0.3;
        rm.x += (blendX - rm.x) * Math.min(1, dt * 36);
        rm.y += (blendY - rm.y) * Math.min(1, dt * 36);
      } else {
        rm.x += (srv.x - rm.x) * Math.min(1, dt * 26);
        rm.y += (srv.y - rm.y) * Math.min(1, dt * 26);
      }
    }

    // Smooth pucks & trails
    const aliveIds = new Set();
    for (const sp of latestState.pucks) {
      aliveIds.add(sp.id);
      let rp = renderPucks.get(sp.id);
      if (!rp) {
        rp = { x: sp.x, y: sp.y, r: sp.r, isBonus: sp.isBonus, trail: [] };
        renderPucks.set(sp.id, rp);
      } else {
        // Snap if puck teleported (e.g. serve reset)
        if (Math.hypot(sp.x - rp.x, sp.y - rp.y) > 180) {
          rp.x = sp.x;
          rp.y = sp.y;
          rp.trail = [];
        } else {
          const factor = Math.min(1, dt * 30);
          rp.x += (sp.x - rp.x) * factor;
          rp.y += (sp.y - rp.y) * factor;
        }
        rp.r = sp.r;
        rp.isBonus = sp.isBonus;
      }
      rp.trail.push({ x: rp.x, y: rp.y });
      if (rp.trail.length > 12) rp.trail.shift();
    }
    for (const id of renderPucks.keys()) {
      if (!aliveIds.has(id)) renderPucks.delete(id);
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.life -= pt.decay * dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    // Update shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life -= dt * 2.8;
      sw.r = sw.maxR * (1 - sw.life);
      if (sw.life <= 0) shockwaves.splice(i, 1);
    }

    screenShake = Math.max(0, screenShake - dt * 32);
    goalFlash = Math.max(0, goalFlash - dt * 1.6);
  }

  function drawTable(theme, now) {
    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, 0, tableH);
    grad.addColorStop(0, theme.tableBg);
    grad.addColorStop(0.5, theme.tableBg2);
    grad.addColorStop(1, theme.tableBg);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, tableW, tableH);

    // Subtle grid
    ctx.strokeStyle = theme.gridColor;
    ctx.lineWidth = 1;
    const step = 40;
    ctx.beginPath();
    for (let x = step; x < tableW; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, tableH);
    }
    for (let y = step; y < tableH; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(tableW, y);
    }
    ctx.stroke();

    // Center line & center circle
    ctx.strokeStyle = theme.centerLine;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, tableH / 2);
    ctx.lineTo(tableW, tableH / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tableW / 2, tableH / 2, 82, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tableW / 2, tableH / 2, 10, 0, Math.PI * 2);
    ctx.fillStyle = theme.centerLine;
    ctx.fill();

    // Goal creases
    ctx.strokeStyle = theme.creaseColor;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(tableW / 2, 0, goalW * 0.56, 0, Math.PI);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tableW / 2, tableH, goalW * 0.56, Math.PI, Math.PI * 2);
    ctx.stroke();

    // Outer rails & goal cutouts
    const goalLeft = (tableW - goalW) / 2;
    const goalRight = (tableW + goalW) / 2;

    // Goal recessed pockets
    ctx.fillStyle = theme.goalBg;
    ctx.fillRect(goalLeft, 0, goalW, 12);
    ctx.fillRect(goalLeft, tableH - 12, goalW, 12);

    ctx.strokeStyle = theme.borderColor;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    if (theme.glow) {
      ctx.shadowColor = theme.borderColor;
      ctx.shadowBlur = 14;
    }

    ctx.beginPath();
    // Top-left to bottom-left
    ctx.moveTo(goalLeft, 4);
    ctx.lineTo(4, 4);
    ctx.lineTo(4, tableH - 4);
    ctx.lineTo(goalLeft, tableH - 4);
    // Top-right to bottom-right
    ctx.moveTo(goalRight, 4);
    ctx.lineTo(tableW - 4, 4);
    ctx.lineTo(tableW - 4, tableH - 4);
    ctx.lineTo(goalRight, tableH - 4);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Goal post caps
    const posts = [
      [goalLeft, 4],
      [goalRight, 4],
      [goalLeft, tableH - 4],
      [goalRight, tableH - 4],
    ];
    ctx.fillStyle = '#ffffff';
    for (const [px, py] of posts) {
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active Shield Barriers
    if (latestState) {
      for (const p of [1, 2]) {
        if (latestState.powers[p]?.type === 'shield') {
          const logicalY = p === 1 ? tableH - 18 : 18;
          const vPos = toViewCoords(tableW / 2, logicalY);
          const pulse = 0.75 + 0.25 * Math.sin(now * 0.012);

          ctx.save();
          ctx.strokeStyle = `rgba(34, 197, 94, ${pulse})`;
          ctx.lineWidth = 10;
          ctx.lineCap = 'round';
          ctx.shadowColor = '#22c55e';
          ctx.shadowBlur = 20;
          ctx.beginPath();
          ctx.moveTo(goalLeft - 10, vPos.y);
          ctx.lineTo(goalRight + 10, vPos.y);
          ctx.stroke();

          ctx.strokeStyle = '#dcfce7';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(goalLeft - 6, vPos.y);
          ctx.lineTo(goalRight + 6, vPos.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  function drawOrb(now) {
    if (!latestState || !latestState.orb) return;
    const orb = latestState.orb;
    const meta = POWER_META[orb.type] || { color: '#fff', short: '?' };
    const pos = toViewCoords(orb.x, orb.y);
    const pulse = 1 + Math.sin(now * 0.008) * 0.1;

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Outer rotating dashed ring
    ctx.save();
    ctx.rotate(now * 0.0025);
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, orb.r * 1.25 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Glowing orb body
    ctx.shadowColor = meta.color;
    ctx.shadowBlur = 22;
    ctx.fillStyle = meta.color;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(0, 0, orb.r * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, orb.r, 0, Math.PI * 2);
    ctx.stroke();

    // Label inside orb
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.short, 0, 1);

    ctx.restore();
  }

  function drawLasers(now) {
    if (!latestState) return;
    for (const p of [1, 2]) {
      const pwr = latestState.powers[p];
      if (!pwr || pwr.type !== 'laser') continue;
      if (pwr.laserPhase === 'off' || !pwr.laserPhase) continue;

      const rm = renderMallets[p];
      const start = toViewCoords(rm.x, rm.y);
      const end = toViewCoords(rm.x, p === 1 ? 0 : tableH);

      ctx.save();
      if (pwr.laserPhase === 'charging') {
        // Pulsing red aiming sight before beam fires
        const alpha = 0.35 + 0.35 * Math.sin(now * 0.03);
        ctx.strokeStyle = `rgba(239, 68, 68, ${alpha})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();

        // Charging glow on emitter
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
        ctx.beginPath();
        ctx.arc(start.x, start.y, 12 + Math.sin(now * 0.04) * 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (pwr.laserPhase === 'firing') {
        // Active scorching laser beam!
        const flicker = 0.85 + 0.15 * Math.sin(now * 0.09);
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 28;
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.85 * flicker})`;
        ctx.lineWidth = 20;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();

        // Incandescent white-hot inner core
        ctx.shadowBlur = 10;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();

        // Emitter muzzle flare
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(start.x, start.y, 14, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawMallet(player, theme, now) {
    const rm = renderMallets[player];
    const pos = toViewCoords(rm.x, rm.y);
    const color = player === 1 ? theme.p1 : theme.p2;
    const dark = player === 1 ? theme.p1Dark : theme.p2Dark;
    const paralyzed = latestState?.mallets[player]?.paralyzed || 0;
    const isXL = latestState?.powers[player]?.type === 'xl_mallet';

    ctx.save();
    // Subtle electric shiver when paralyzed
    const jitterX = paralyzed > 0 ? (Math.random() - 0.5) * 4 : 0;
    const jitterY = paralyzed > 0 ? (Math.random() - 0.5) * 4 : 0;
    ctx.translate(pos.x + jitterX, pos.y + jitterY);

    if (theme.glow || isXL || paralyzed > 0) {
      ctx.shadowColor = paralyzed > 0 ? '#facc15' : color;
      ctx.shadowBlur = paralyzed > 0 ? 24 : isXL ? 28 : 18;
    }

    // Outer body (stays solid on the table!)
    ctx.fillStyle = paralyzed > 0 ? '#334155' : dark;
    ctx.beginPath();
    ctx.arc(0, 0, rm.r, 0, Math.PI * 2);
    ctx.fill();

    // Bright rim
    ctx.strokeStyle = paralyzed > 0 ? '#facc15' : color;
    ctx.lineWidth = isXL ? 7 : 5.5;
    ctx.beginPath();
    ctx.arc(0, 0, rm.r - 3, 0, Math.PI * 2);
    ctx.stroke();

    // Inner handle knob
    ctx.shadowBlur = 0;
    ctx.fillStyle = paralyzed > 0 ? 'rgba(250, 204, 21, 0.35)' : color;
    ctx.beginPath();
    ctx.arc(0, 0, rm.r * 0.42, 0, Math.PI * 2);
    ctx.fill();

    if (paralyzed > 0) {
      // Crackling electric ring & countdown
      const pct = Math.max(0, Math.min(1, paralyzed / 3.0));
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(0, 0, rm.r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
      ctx.stroke();

      // Small jagged lightning arcs around the frozen mallet
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const a = (now * 0.008 + k * 2.1) % (Math.PI * 2);
        const r1 = rm.r * 0.7;
        const r2 = rm.r * 1.15;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.lineTo(Math.cos(a + 0.18) * ((r1 + r2) * 0.5), Math.sin(a + 0.18) * ((r1 + r2) * 0.5));
        ctx.lineTo(Math.cos(a + 0.05) * r2, Math.sin(a + 0.05) * r2);
        ctx.stroke();
      }

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`⚡${paralyzed.toFixed(1)}s`, 0, 1);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(-rm.r * 0.12, -rm.r * 0.12, rm.r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawPucks(theme) {
    for (const pk of renderPucks.values()) {
      const fill = pk.isBonus ? theme.bonusPuck : theme.puck;
      const stroke = pk.isBonus ? theme.bonusStroke : theme.puckStroke;

      // Motion trail
      for (let i = 0; i < pk.trail.length; i++) {
        const tp = toViewCoords(pk.trail[i].x, pk.trail[i].y);
        const alpha = ((i + 1) / pk.trail.length) * 0.35;
        const rad = pk.r * (0.4 + 0.55 * ((i + 1) / pk.trail.length));
        ctx.fillStyle = stroke;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Puck body
      const pos = toViewCoords(pk.x, pk.y);
      ctx.save();
      if (theme.glow) {
        ctx.shadowColor = stroke;
        ctx.shadowBlur = 18;
      }
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, pk.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = stroke;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, pk.r - 2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, pk.r * 0.52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawEffects() {
    // Shockwaves
    for (const sw of shockwaves) {
      const pos = toViewCoords(sw.x, sw.y);
      ctx.save();
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.life * 0.7);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (const pt of particles) {
      const pos = toViewCoords(pt.x, pt.y);
      ctx.save();
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, pt.r * pt.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Goal Flash
    if (goalFlash > 0) {
      ctx.save();
      ctx.fillStyle = goalFlashColor;
      ctx.globalAlpha = goalFlash * 0.35;
      ctx.fillRect(0, 0, tableW, tableH);
      ctx.restore();
    }
  }

  function renderFrame(now) {
    const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    if (inGame) {
      updateInterpolation(dt);

      const theme = THEMES[currentThemeId];
      ctx.save();
      ctx.scale(scale, scale);

      if (screenShake > 0.2) {
        const sx = (Math.random() - 0.5) * screenShake * 2;
        const sy = (Math.random() - 0.5) * screenShake * 2;
        ctx.translate(sx, sy);
      }

      drawTable(theme, now);
      drawOrb(now);
      drawLasers(now);
      drawPucks(theme);
      drawMallet(1, theme, now);
      drawMallet(2, theme, now);
      drawEffects();

      ctx.restore();
    }

    requestAnimationFrame(renderFrame);
  }

  // ==========================================================================
  // Event Listeners
  // ==========================================================================
  document.querySelectorAll('[data-join]').forEach((btn) => {
    btn.addEventListener('click', () => joinAs(btn.dataset.join));
  });

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.unlock();
      sfx.playClick();
      applyTheme(btn.dataset.themeChoice);
    });
  });

  lobbySoundBtn.addEventListener('click', () => {
    sfx.setEnabled(!sfx.enabled);
    updateSoundUI();
    if (sfx.enabled) sfx.playClick();
  });

  btnSoundToggle.addEventListener('click', () => {
    sfx.setEnabled(!sfx.enabled);
    updateSoundUI();
    if (sfx.enabled) sfx.playClick();
  });

  btnThemeCycle.addEventListener('click', () => {
    sfx.unlock();
    sfx.playClick();
    const idx = THEME_ORDER.indexOf(currentThemeId);
    applyTheme(THEME_ORDER[(idx + 1) % THEME_ORDER.length]);
  });

  lobbyFsBtn.addEventListener('click', toggleFullscreen);
  btnFullscreen.addEventListener('click', toggleFullscreen);
  btnBackLobby.addEventListener('click', returnToLobby);

  const sendRestart = () => {
    sfx.unlock();
    sfx.playClick();
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'restart' }));
    }
  };
  btnRestart.addEventListener('click', sendRestart);
  btnRematch.addEventListener('click', sendRestart);

  // ==========================================================================
  // Boot
  // ==========================================================================
  loadLanInfo();
  connectWS();
  requestAnimationFrame(renderFrame);
})();
