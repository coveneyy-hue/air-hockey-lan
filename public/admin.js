(() => {
  'use strict';

  const authBadge = document.getElementById('admin-auth-badge');
  const connBadge = document.getElementById('admin-conn-badge');
  const notHostWarn = document.getElementById('admin-not-host-warn');

  const btnModeQuick = document.getElementById('btn-mode-quick');
  const btnModeTournament = document.getElementById('btn-mode-tournament');
  const quickPanel = document.getElementById('admin-quick-panel');
  const tournamentPanel = document.getElementById('admin-tournament-panel');

  const slotP1 = document.getElementById('a-slot-p1');
  const slotP2 = document.getElementById('a-slot-p2');
  const btnRestartQuick = document.getElementById('btn-a-restart-quick');

  const rosterCount = document.getElementById('a-roster-count');
  const rosterList = document.getElementById('a-roster-list');
  const btnShuffle = document.getElementById('btn-a-shuffle');
  const btnStart = document.getElementById('btn-a-start');
  const btnNext = document.getElementById('btn-a-next');
  const liveActions = document.getElementById('a-live-actions');
  const btnRestartMatch = document.getElementById('btn-a-restart-match');
  const btnResetT = document.getElementById('btn-a-reset-t');
  const btnForfeit1 = document.getElementById('btn-a-forfeit1');
  const btnForfeit2 = document.getElementById('btn-a-forfeit2');
  const btnNewAfter = document.getElementById('btn-a-new-after');

  const qrImg = document.getElementById('a-qr-img');
  const lanUrl = document.getElementById('a-lan-url');

  const p1NameEl = document.getElementById('a-p1-name');
  const p2NameEl = document.getElementById('a-p2-name');
  const p1ScoreEl = document.getElementById('a-p1-score');
  const p2ScoreEl = document.getElementById('a-p2-score');
  const phaseLabel = document.getElementById('a-phase-label');
  const seriesLabel = document.getElementById('a-series-label');

  const championCard = document.getElementById('a-champion-card');
  const championName = document.getElementById('a-champion-name');
  const bracketCard = document.getElementById('a-bracket-card');
  const bracketTitle = document.getElementById('a-bracket-title');
  const bracketEl = document.getElementById('a-bracket');
  const lbBody = document.getElementById('a-lb-body');
  const historyCard = document.getElementById('a-history-card');
  const historyList = document.getElementById('a-history-list');

  let ws = null;
  let amHost = false;
  let lastBracketHash = '';
  let lastLbHash = '';
  let lastHistHash = '';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  async function loadInfo() {
    try {
      const res = await fetch('/api/info');
      const info = await res.json();
      lanUrl.textContent = info.url;
      if (info.qrDataUrl) qrImg.src = info.qrDataUrl;
    } catch {
      lanUrl.textContent = window.location.origin;
    }
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  function renderBracket(rounds, t) {
    const hash = JSON.stringify({ rounds, currentMatchId: t.currentMatchId, bestOf: t.bestOf, active: t.active });
    if (hash === lastBracketHash) return;
    lastBracketHash = hash;

    const showSeries = t.bestOf > 1;
    let html = '';
    for (const round of rounds) {
      html += `<div class="bracket-round">`;
      html += `<div class="bracket-round-title">${escapeHtml(round.name)}</div>`;
      html += `<div class="bracket-matches">`;
      for (const m of round.matches) {
        const cls = ['bracket-match', m.status].join(' ');
        const p1N = m.p1 ? m.p1.name : 'À déterminer';
        const p2N = m.p2 ? m.p2.name : m.status === 'bye' ? 'BYE' : 'À déterminer';
        const p1Win = m.winner && m.p1 && m.winner.id === m.p1.id;
        const p2Win = m.winner && m.p2 && m.winner.id === m.p2.id;
        const p1Cls = ['bracket-slot', !m.p1 ? 'tbd' : '', p1Win ? 'winner' : p2Win ? 'loser' : ''].join(' ');
        const p2Cls = ['bracket-slot', !m.p2 ? 'tbd' : '', p2Win ? 'winner' : p1Win ? 'loser' : ''].join(' ');
        const s1 = m.status === 'done' || m.status === 'playing' ? (showSeries ? m.series1 || 0 : m.score1) : '';
        const s2 = m.status === 'done' || m.status === 'playing' ? (showSeries ? m.series2 || 0 : m.score2) : '';

        html += `<div class="${cls}">`;
        html += `<div class="${p1Cls}"><span>${p1Win ? '👑 ' : ''}${escapeHtml(p1N)}</span><span class="bracket-score">${s1}</span></div>`;
        html += `<div class="${p2Cls}"><span>${p2Win ? '👑 ' : ''}${escapeHtml(p2N)}</span><span class="bracket-score">${s2}</span></div>`;
        if (m.status === 'playing') html += `<div class="bracket-tag">⚡ EN COURS</div>`;
        else if (m.status === 'ready') html += `<div class="bracket-tag">PROCHAIN</div>`;
        else if (m.status === 'bye') html += `<div class="bracket-tag">QUALIFIÉ D'OFFICE</div>`;
        html += `</div>`;
      }
      html += `</div></div>`;
    }
    bracketEl.innerHTML = html;
  }

  function renderLeaderboard(list) {
    if (!list) return;
    const hash = JSON.stringify(list);
    if (hash === lastLbHash) return;
    lastLbHash = hash;

    lbBody.innerHTML = list
      .map((row, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}`;
        const diff = row.goalsFor - row.goalsAgainst;
        const diffStr = diff >= 0 ? `+${diff}` : `${diff}`;
        const label =
          row.lastAvatar && row.lastAvatar !== row.name
            ? `${escapeHtml(row.name)} <span class="history-meta">(${escapeHtml(row.lastAvatar)})</span>`
            : escapeHtml(row.name);
        return `<tr>
          <td>${medal}</td>
          <td>${label}</td>
          <td>${row.tournamentsWon}</td>
          <td>${row.matchesWon}-${row.matchesLost}</td>
          <td>${row.goalsFor} (${diffStr})</td>
        </tr>`;
      })
      .join('');
  }

  function renderHistory(history) {
    if (!history || history.length === 0) {
      historyCard.classList.add('hidden');
      return;
    }
    historyCard.classList.remove('hidden');
    const hash = JSON.stringify(history);
    if (hash === lastHistHash) return;
    lastHistHash = hash;

    historyList.innerHTML = history
      .map(
        (h) => `<div class="history-item">
          <div>
            <div class="history-champ">👑 ${escapeHtml(h.championName)}${
          h.championName !== h.championProfile ? ` <span class="history-meta">(${escapeHtml(h.championProfile)})</span>` : ''
        }</div>
            <div class="history-meta">${escapeHtml(h.format)} • ${(h.players || []).map(escapeHtml).join(', ')}</div>
          </div>
          <div class="history-meta">${escapeHtml(h.date || '')}</div>
        </div>`
      )
      .join('');
  }

  function updateUI(state) {
    const isT = state.sessionMode === 'tournament';
    btnModeQuick.classList.toggle('active-quick', !isT);
    btnModeTournament.classList.toggle('active-tournament', isT);
    quickPanel.classList.toggle('hidden', isT);
    tournamentPanel.classList.toggle('hidden', !isT);

    // Quick slots
    slotP1.classList.toggle('connected', Boolean(state.players.p1));
    slotP1.querySelector('.slot-state').textContent = state.players.p1 ? 'Connecté' : 'Libre';
    slotP2.classList.toggle('connected', Boolean(state.players.p2));
    slotP2.querySelector('.slot-state').textContent = state.players.p2 ? 'Connecté' : 'Libre';

    // Live scoreboard
    p1NameEl.textContent = state.playerNames?.p1 || 'Joueur 1';
    p2NameEl.textContent = state.playerNames?.p2 || 'Joueur 2';
    p1ScoreEl.textContent = state.scores.p1;
    p2ScoreEl.textContent = state.scores.p2;

    const phaseMap = {
      waiting: 'En attente de joueurs',
      countdown: `Départ : ${state.countdown}`,
      playing: '⚡ Match en cours',
      goal_pause: '🚨 BUT !',
      gameover: 'Match terminé',
    };
    phaseLabel.textContent = phaseMap[state.phase] || state.phase;

    const t = state.tournament;
    if (!t) return;

    if (t.active && t.bestOf > 1 && t.currentMatch) {
      seriesLabel.textContent = `${t.currentMatch.roundName} • Manches ${t.currentMatch.series1} - ${t.currentMatch.series2} (${t.bestOf === 3 ? '2 de 3' : '3 de 5'})`;
    } else if (t.active && t.currentMatch) {
      seriesLabel.textContent = `${t.currentMatch.roundName} • ${t.winScore} pts`;
    } else {
      seriesLabel.textContent = `Objectif : ${state.winScore} pts`;
    }

    // Config pills
    document.querySelectorAll('[data-t-score]').forEach((b) => {
      b.classList.toggle('active', parseInt(b.dataset.tScore, 10) === t.winScore);
      b.disabled = !amHost || t.active;
    });
    document.querySelectorAll('[data-t-bestof]').forEach((b) => {
      b.classList.toggle('active', parseInt(b.dataset.tBestof, 10) === t.bestOf);
      b.disabled = !amHost || t.active;
    });
    document.querySelectorAll('[data-t-powers]').forEach((b) => {
      b.classList.toggle('active', (b.dataset.tPowers === 'on') === Boolean(t.powersEnabled));
      b.disabled = !amHost || t.active;
    });

    // Roster
    const online = t.roster.filter((p) => p.connected).length;
    rosterCount.textContent = `${online}`;
    rosterList.innerHTML =
      t.roster.length === 0
        ? `<span class="t-hint">En attente d'inscriptions sur les téléphones...</span>`
        : t.roster
            .map((p) => {
              const label = p.avatar ? `${escapeHtml(p.name)} <small style="opacity:.65">(${escapeHtml(p.profile)})</small>` : escapeHtml(p.name);
              return `<span class="roster-chip ${p.connected ? '' : 'offline'}"><span class="dot"></span>${label}</span>`;
            })
            .join('');

    btnShuffle.classList.toggle('hidden', t.active);
    btnShuffle.disabled = !amHost || online < 2;
    btnStart.classList.toggle('hidden', t.active);
    btnStart.disabled = !amHost || online < 2;

    btnNext.classList.toggle('hidden', !(t.active && t.state === 'between_matches'));
    if (t.nextMatch) {
      btnNext.textContent = `▶ Lancer ${t.nextMatch.p1?.name} vs ${t.nextMatch.p2?.name} (${t.nextMatchTimer}s)`;
    }

    liveActions.classList.toggle('hidden', !(t.active && t.state === 'match_live'));
    btnForfeit1.textContent = `Forfait ${t.currentMatch?.p1?.name || 'J1'}`;
    btnForfeit2.textContent = `Forfait ${t.currentMatch?.p2?.name || 'J2'}`;

    btnNewAfter.classList.toggle('hidden', !(t.active && (t.state === 'finished' || t.state === 'between_matches')));

    // Champion & Bracket
    if (t.active && t.state === 'finished' && t.champion) {
      championCard.classList.remove('hidden');
      championName.textContent = t.champion.name;
    } else {
      championCard.classList.add('hidden');
    }

    if (t.active && t.rounds.length > 0) {
      bracketCard.classList.remove('hidden');
      bracketTitle.textContent = 'Arbre du tournoi (en cours)';
      renderBracket(t.rounds, t);
    } else if (!t.active && t.previewRounds && t.previewRounds.length > 0) {
      bracketCard.classList.remove('hidden');
      bracketTitle.textContent = 'Aperçu du tirage (avant lancement)';
      renderBracket(t.previewRounds, t);
    } else {
      bracketCard.classList.add('hidden');
    }

    renderLeaderboard(t.leaderboard);
    renderHistory(t.history);
  }

  function connect() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}`);

    ws.addEventListener('open', () => {
      connBadge.textContent = 'EN LIGNE';
      connBadge.classList.remove('bad');
    });

    ws.addEventListener('message', (evt) => {
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      if (msg.type === 'host_status') {
        amHost = Boolean(msg.isHost);
        notHostWarn.classList.toggle('hidden', amHost);
        authBadge.textContent = amHost ? '👑 CONSOLE SERVEUR / ARBITRE' : '🔒 LECTURE SEULE (NON LOCAL)';
      } else if (msg.type === 'state') {
        updateUI(msg);
      }
    });

    ws.addEventListener('close', () => {
      connBadge.textContent = 'HORS LIGNE';
      connBadge.classList.add('bad');
      setTimeout(connect, 1200);
    });
  }

  // Controls
  btnModeQuick.addEventListener('click', () => send({ type: 'set_session_mode', mode: 'quick' }));
  btnModeTournament.addEventListener('click', () => send({ type: 'set_session_mode', mode: 'tournament' }));
  btnRestartQuick.addEventListener('click', () => send({ type: 'restart' }));
  btnRestartMatch.addEventListener('click', () => send({ type: 'restart' }));
  btnShuffle.addEventListener('click', () => send({ type: 'tournament_shuffle' }));
  btnStart.addEventListener('click', () => send({ type: 'tournament_start' }));
  btnNext.addEventListener('click', () => send({ type: 'tournament_next_match' }));
  btnResetT.addEventListener('click', () => send({ type: 'tournament_reset' }));
  btnNewAfter.addEventListener('click', () => send({ type: 'tournament_reset' }));
  btnForfeit1.addEventListener('click', () => send({ type: 'tournament_forfeit', slot: 1 }));
  btnForfeit2.addEventListener('click', () => send({ type: 'tournament_forfeit', slot: 2 }));

  document.querySelectorAll('[data-t-score]').forEach((b) => {
    b.addEventListener('click', () => send({ type: 'tournament_set_config', winScore: parseInt(b.dataset.tScore, 10) }));
  });
  document.querySelectorAll('[data-t-bestof]').forEach((b) => {
    b.addEventListener('click', () => send({ type: 'tournament_set_config', bestOf: parseInt(b.dataset.tBestof, 10) }));
  });
  document.querySelectorAll('[data-t-powers]').forEach((b) => {
    b.addEventListener('click', () => send({ type: 'tournament_set_config', powersEnabled: b.dataset.tPowers === 'on' }));
  });

  loadInfo();
  connect();
})();
