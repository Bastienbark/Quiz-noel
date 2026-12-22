import { ensureAuth, gref, get, subscribeGame } from "./firebase.js";
import {
  root, esc, bindActions, startTicker, joinUrl, qrSvg, TYPE_LABEL, LETTERS,
  playerAnswerText, sortedPlayers, PIN_COLORS,
} from "./ui.js";
import { THEMES } from "./questions.js";
import { createMap } from "./map.js";

export async function tvView(code) {
  document.body.classList.add("tv");
  await ensureAuth();
  if (!(await get(gref(code, "meta"))).exists()) {
    root().innerHTML = `<section class="screen center"><h1>Partie ${esc(code)} introuvable</h1></section>`;
    return;
  }

  let game = {};
  let lastKey = null;
  const S = () => game.state || {};

  subscribeGame(code, ["meta", "state", "questions", "players", "scores", "reveal"], (g) => {
    game = g;
    render();
    updateLive();
  });
  startTicker(S);

  bindActions(document.body, {
    fullscreen: () => document.documentElement.requestFullscreen?.().catch(() => {}),
  });

  // Couleur stable par joueur (ordre d'arrivée)
  function colorOf(id) {
    const ids = Object.entries(game.players || {})
      .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0)).map(([k]) => k);
    return PIN_COLORS[Math.max(0, ids.indexOf(id)) % PIN_COLORS.length];
  }

  function render() {
    const st = S();
    let key;
    if (st.breakScreen) key = "break";
    else if (st.phase === "question") key = `q|${st.index}`;
    else if (st.phase === "reveal") key = `r|${st.index}|${game.reveal?.index}`;
    else key = `${st.phase}|${JSON.stringify(game.scores || {})}|${JSON.stringify(sortedPlayers(game).map((p) => [p.name, p.online]))}`;
    if (key === lastKey) return;
    lastKey = key;

    const fsBtn = `<button class="fs-btn" data-action="fullscreen" title="Plein écran">⛶</button>`;
    if (st.breakScreen) {
      root().innerHTML = `<section class="screen center break">${fsBtn}<div class="huge-emoji">🍽️</div>
        <h1 class="huge">Pause repas</h1><p class="big-text">On reprend bientôt… Bon appétit !</p></section>`;
      return;
    }
    switch (st.phase) {
      case "question": return renderQuestion(fsBtn);
      case "reveal": return renderReveal(fsBtn);
      case "scores": return renderScores(fsBtn, false);
      case "end": return renderScores(fsBtn, true);
      default: return renderLobby(fsBtn);
    }
  }

  // Parties qui changent souvent (réponses reçues, pause) : mises à jour sur place
  function updateLive() {
    const st = S();
    const banner = document.getElementById("pause-banner");
    if (banner) banner.hidden = !st.paused;
    const box = document.getElementById("answered");
    if (box && st.phase === "question") {
      const list = sortedPlayers(game);
      const done = st.answered || {};
      const n = list.filter((p) => done[p.id]).length;
      box.innerHTML = `<div class="answered-count">${n} / ${list.length} réponses</div>
        <div class="chips">${list.map((p) => `<span class="chip ${done[p.id] ? "done" : ""} ${p.online ? "" : "offline"}">
          ${done[p.id] ? "✅" : "⏳"} ${esc(p.name)}</span>`).join("")}</div>`;
    }
  }

  function renderLobby(fsBtn) {
    const list = sortedPlayers(game);
    const url = joinUrl(code);
    root().innerHTML = `<section class="screen tv-lobby">${fsBtn}
      <h1 class="huge">🎄 Quiz de Noël 🎄</h1>
      <div class="lobby-grid">
        <div class="qr big">${qrSvg(url)}</div>
        <div>
          <p class="big-text">Scanne le QR code<br>ou va sur <b>${esc(url.replace(/^https?:\/\//, "").replace(/\?.*/, ""))}</b></p>
          <p class="big-text">Code de la partie</p>
          <div class="code huge">${esc(code)}</div>
        </div>
      </div>
      <h2>${list.length ? `${list.length} joueur${list.length > 1 ? "s" : ""} prêt${list.length > 1 ? "s" : ""}` : "En attente des joueurs…"}</h2>
      <div class="chips big">${list.map((p) => `<span class="chip ${p.online ? "" : "offline"}">${esc(p.name)}</span>`).join("")}</div>
    </section>`;
  }

  function questionBody(q, rv) {
    if (q.type === "qcm") {
      return `<div class="choices tv">${q.choices.map((c, i) => `
        <div class="choice c${i} ${rv ? (rv.answer === i ? "correct" : "wrong") : ""}"><b>${LETTERS[i]}</b>${esc(c)}</div>`).join("")}</div>`;
    }
    if (q.type === "vf") {
      return `<div class="choices tv two">
        <div class="choice vrai ${rv ? (rv.answer === true ? "correct" : "wrong") : ""}">👍 Vrai</div>
        <div class="choice faux ${rv ? (rv.answer === false ? "correct" : "wrong") : ""}">👎 Faux</div></div>`;
    }
    if (q.type === "estimate") {
      return rv ? `<div class="estimate-answer">${esc(rv.answerText)}</div>`
        : `<p class="big-text center">✍️ Tapez votre estimation sur votre téléphone${q.unit ? ` (en ${esc(q.unit)})` : ""}</p>`;
    }
    if (q.type === "map") return `<div id="tvmap" class="map-box tv"></div>`;
    return "";
  }

  function renderQuestion(fsBtn) {
    const st = S();
    const q = game.questions[st.index];
    root().innerHTML = `<section class="screen tv-q">${fsBtn}
      <div class="qhead"><span>Question ${st.index + 1} / ${game.questions.length} · ${esc(THEMES[q.theme] || "")} · ${TYPE_LABEL[q.type]}</span>
        <span class="timer huge-timer" data-timer></span></div>
      <div class="timerbar"><div data-timerbar></div></div>
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause — prenez le temps de réfléchir</div>
      <p class="question tv">${esc(q.q)}</p>
      ${questionBody(q, null)}
      <div id="answered"></div>
    </section>`;
    if (q.type === "map") createMap(document.getElementById("tvmap")).catch(() => {});
  }

  function renderReveal(fsBtn) {
    const st = S();
    const q = game.questions[st.index];
    const rv = game.reveal;
    if (!rv || rv.index !== st.index) { root().innerHTML = `<section class="screen center"><h1>…</h1></section>`; return; }
    const results = Object.entries(rv.results || {})
      .map(([id, r]) => ({ id, ...r, name: game.players?.[id]?.name || "?" }))
      .sort((a, b) => b.points - a.points);

    let extra = "";
    if (q.type === "estimate") {
      extra = `<ol class="ranking">${results.map((r) => `<li><span>${esc(r.name)} : ${esc(playerAnswerText(q, r.v))}</span><b>+${r.points}</b></li>`).join("")}</ol>`;
    } else if (q.type === "map") {
      extra = `<ol class="ranking">${results.map((r) => `<li><span><i class="pin" style="background:${colorOf(r.id)}"></i>${esc(r.name)} · ${r.inside ? "🎯 dans le pays" : `${r.km} km`}</span><b>+${r.points}</b></li>`).join("")}</ol>`;
    } else {
      extra = `<div class="chips big">${results.map((r) => `<span class="chip ${r.correct ? "done" : "offline"}">${r.correct ? "✅" : "❌"} ${esc(r.name)} <b>+${r.points}</b></span>`).join("")}</div>`;
    }

    root().innerHTML = `<section class="screen tv-q reveal">${fsBtn}
      <div class="qhead"><span>Question ${st.index + 1} / ${game.questions.length} · Réponse</span></div>
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause</div>
      <p class="question tv">${esc(q.q)}</p>
      ${q.type === "map" ? `<p class="solution big-text">✅ ${esc(rv.answerText)}</p>` : ""}
      ${questionBody(q, rv)}
      ${rv.info ? `<p class="info big-text">💡 ${esc(rv.info)}</p>` : ""}
      ${extra}
    </section>`;

    if (q.type === "map") {
      createMap(document.getElementById("tvmap")).then((m) => {
        const target = rv.answer;
        const pins = results.map((r) => ({ lat: r.v.lat, lon: r.v.lon, label: r.name, color: colorOf(r.id) }));
        m.highlight(target.country);
        m.setMarkers([...pins, { lat: target.lat, lon: target.lon, kind: "target" }]);
        m.fitTo([...pins, target]);
      }).catch(() => {});
    }
  }

  function renderScores(fsBtn, final) {
    const list = sortedPlayers(game);
    const max = Math.max(1, ...list.map((p) => p.score));
    const podium = final ? `<div class="podium">${[1, 0, 2].map((i) => list[i] ? `
      <div class="step s${i + 1}"><div class="pname">${esc(list[i].name)}</div>
        <div class="block">${["🥇", "🥈", "🥉"][i]}<br>${list[i].score}</div></div>` : "").join("")}</div>` : "";
    root().innerHTML = `<section class="screen tv-scores">${fsBtn}
      <h1 class="huge">${final ? "🏆 Podium final 🏆" : "📊 Classement"}</h1>
      ${podium}
      <div class="bars">${list.map((p, i) => `<div class="bar-row">
        <span class="bar-name">${i + 1}. ${esc(p.name)}</span>
        <span class="bar"><span style="width:${(p.score / max) * 100}%"></span></span>
        <b>${p.score}</b></div>`).join("")}</div>
      ${final ? `<p class="big-text center">Joyeux Noël à toutes et à tous ! 🎁</p>` : ""}
    </section>`;
  }
}
