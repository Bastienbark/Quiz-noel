import { ensureAuth, gref, get, update, onValue, subscribeGame, now } from "./firebase.js";
import {
  root, esc, bindActions, toast, joinUrl, tvUrl, qrSvg, copyText, shareLink,
  startTicker, timeLeft, TYPE_LABEL, answerText, playerAnswerText, sortedPlayers, isOnline,
} from "./ui.js";
import { THEMES } from "./questions.js";
import { scoreAnswers } from "./scoring.js";
import { loadWorld, makeGeo } from "./map.js";
import { rememberGame } from "./home.js";

export async function masterView(code) {
  const user = await ensureAuth();
  const metaSnap = await get(gref(code, "meta"));
  if (!metaSnap.exists()) {
    root().innerHTML = `<section class="screen center"><h1>Partie ${esc(code)} introuvable</h1><a class="btn primary" href="./">Accueil</a></section>`;
    return;
  }
  const meta = metaSnap.val();
  if (meta.master !== user.uid) {
    root().innerHTML = `<section class="screen center">
      <h1>Tu n'es pas le maître du jeu de cette partie</h1>
      <a class="btn primary big" href="?g=${code}">Rejoindre comme joueur</a></section>`;
    return;
  }
  rememberGame(code, "mj");

  const solutions = (await get(gref(code, "solutions"))).val() || [];
  let game = { meta };
  let answers = {};        // réponses de la question en cours
  let watchedIndex = null;
  let unwatchAnswers = null;
  let busy = false;        // évite les doubles révélations
  let autoRevealTimer = null;
  const world = loadWorld(); // préchargée pour noter les questions « carte »

  const S = () => game.state || {};
  const save = (patch) => update(gref(code), patch);

  subscribeGame(code, ["meta", "state", "questions", "players", "scores", "reveal"], (g) => {
    game = g;
    watchAnswers();
    syncAnswered();
    render();
  });
  startTicker(S);

  // Révélation automatique quand le temps est écoulé (le téléphone du MJ fait foi)
  setInterval(() => {
    const st = S();
    if (st.phase === "question" && !st.paused && now() >= st.endsAt) reveal();
  }, 300);

  function watchAnswers() {
    const st = S();
    const idx = st.phase === "question" || st.phase === "reveal" ? st.index : null;
    if (idx === watchedIndex) return;
    unwatchAnswers?.();
    unwatchAnswers = null;
    answers = {};
    watchedIndex = idx;
    if (idx === null) return;
    unwatchAnswers = onValue(gref(code, `answers/${idx}`), (s) => {
      answers = s.val() || {};
      syncAnswered();
      render();
    });
  }

  // Publie la liste de ceux qui ont répondu (sans les réponses) pour la TV et les joueurs
  function syncAnswered() {
    const st = S();
    if (st.phase !== "question" || st.index !== watchedIndex) return;
    const players = game.players || {};
    const answered = Object.fromEntries(Object.keys(answers).filter((p) => players[p]).map((p) => [p, true]));
    const prev = st.answered || {};
    const same = Object.keys(answered).length === Object.keys(prev).length && Object.keys(answered).every((k) => prev[k]);
    if (!same) save({ "state/answered": Object.keys(answered).length ? answered : null });

    // Tout le monde (connecté) a répondu → révélation automatique
    clearTimeout(autoRevealTimer);
    const online = Object.entries(players).filter(([, p]) => isOnline(p)).map(([id]) => id);
    if (game.meta?.autoReveal && !st.paused && online.length && online.every((id) => answered[id])) {
      autoRevealTimer = setTimeout(() => {
        const s2 = S();
        if (s2.phase === "question" && !s2.paused && s2.index === watchedIndex) reveal();
      }, 1200);
    }
  }

  async function startQuestion(i) {
    const q = game.questions[i];
    const secs = q.type === "map" || q.type === "estimate" ? game.meta.durLong : game.meta.durShort;
    await save({
      state: {
        phase: "question", index: i, qkey: String(i), duration: secs * 1000, endsAt: now() + secs * 1000,
        paused: false, breakScreen: false,
      },
      reveal: null,
    });
  }

  async function reveal() {
    const st = S();
    if (busy || st.phase !== "question") return;
    busy = true;
    try {
      const i = st.index;
      const q = game.questions[i];
      const sol = solutions[i];
      const fresh = (await get(gref(code, `answers/${i}`))).val() || {};
      const players = game.players || {};
      const valid = Object.fromEntries(Object.entries(fresh).filter(([pid]) => players[pid]));
      const geo = q.type === "map" ? makeGeo(await world) : null;
      const results = scoreAnswers(q, sol, valid, geo);

      const patch = {
        "state/phase": "reveal", "state/paused": false, "state/breakScreen": false, "state/remaining": null,
        reveal: { index: i, answer: sol.answer, answerText: answerText(q, sol), info: sol.info || "", results },
      };
      for (const [pid, r] of Object.entries(results)) {
        patch[`scores/${pid}`] = (game.scores?.[pid] || 0) + r.points;
      }
      await save(patch);
    } finally {
      busy = false;
    }
  }

  const actions = {
    start: () => {
      if (!Object.keys(game.players || {}).length) return toast("Attends qu'au moins un joueur rejoigne la partie");
      startQuestion(0);
    },
    pause: () => {
      const st = S();
      if (st.phase === "question") save({ "state/paused": true, "state/remaining": timeLeft(st) });
      else save({ "state/paused": true });
    },
    resume: () => {
      const st = S();
      const patch = { "state/paused": false, "state/breakScreen": false };
      if (st.phase === "question") {
        patch["state/endsAt"] = now() + (st.remaining ?? 0);
        patch["state/remaining"] = null;
      }
      save(patch);
    },
    breakScreen: () => {
      const st = S();
      if (st.breakScreen) return actions.resume();
      const patch = { "state/breakScreen": true, "state/paused": true };
      if (st.phase === "question" && !st.paused) patch["state/remaining"] = timeLeft(st);
      save(patch);
    },
    addTime: () => {
      const st = S();
      const patch = { "state/duration": (st.duration || 0) + 15000 };
      if (st.paused) patch["state/remaining"] = (st.remaining || 0) + 15000;
      else patch["state/endsAt"] = Math.max(st.endsAt, now()) + 15000;
      save(patch);
    },
    reveal: () => reveal(),
    skip: () => {
      const st = S();
      if (st.phase !== "question") return;
      const last = st.index + 1 >= (game.questions?.length || 0);
      if (!confirm(last ? "Passer cette dernière question et afficher le podium ? Aucun point ne sera attribué."
        : "Passer directement à la question suivante ? Aucun point ne sera attribué pour celle-ci.")) return;
      clearTimeout(autoRevealTimer);
      actions.next();
    },
    scores: () => save({ "state/phase": "scores" }),
    next: () => {
      const i = S().index + 1;
      if (i < game.questions.length) startQuestion(i);
      else save({ "state/phase": "end" });
    },
    end: () => { if (confirm("Terminer la partie et afficher le podium ?")) save({ "state/phase": "end", "state/paused": false, "state/breakScreen": false }); },
    removePlayer: (el) => {
      const p = game.players?.[el.dataset.id];
      if (p && confirm(`Retirer ${p.name} de la partie ?`)) {
        save({ [`players/${el.dataset.id}`]: null, [`scores/${el.dataset.id}`]: null });
      }
    },
    share: () => shareLink(joinUrl(code), "Rejoins le Quiz de Noël"),
    copyTv: () => copyText(tvUrl(code), "Lien de l'écran TV copié !"),
  };
  bindActions(root(), actions);

  function playersList({ withAnswers = false, removable = false } = {}) {
    const st = S();
    const q = game.questions?.[st.index];
    const list = sortedPlayers(game);
    if (!list.length) return `<p class="muted">Aucun joueur pour l'instant…</p>`;
    return `<ul class="players">${list.map((p) => {
      const ans = answers[p.id];
      const done = !!st.answered?.[p.id];
      return `<li class="${p.online ? "" : "offline"}">
        <span class="dot ${p.online ? "on" : ""}" title="${p.online ? "Connecté" : "Déconnecté"}"></span>
        <span class="pname">${esc(p.name)}</span>
        ${withAnswers ? `<span class="pans">${answerCell(p.id, q, done, ans)}</span>` : ""}
        <span class="pscore">${p.score}</span>
        ${removable ? `<button class="icon" data-action="removePlayer" data-id="${p.id}" aria-label="Retirer">✕</button>` : ""}
      </li>`;
    }).join("")}</ul>`;
  }

  // Pendant la question : qui a répondu (et quoi). Après la révélation : juste ou faux + points.
  function answerCell(id, q, done, ans) {
    const st = S();
    const r = st.phase === "reveal" && game.reveal?.index === st.index ? game.reveal.results?.[id] : null;
    if (st.phase === "reveal") {
      if (!r) return "— pas de réponse";
      const what = q.type === "map" ? (r.inside ? "dans le pays" : `${r.km} km`) : playerAnswerText(q, r.v);
      return `${r.correct ? "✅" : r.points ? "🟡" : "❌"} ${esc(what)} <b>+${r.points}</b>`;
    }
    return done ? "✅ " + esc(playerAnswerText(q, ans?.v)) : "⏳";
  }

  function controls() {
    const st = S();
    const b = [];
    if (st.phase === "question") {
      b.push(st.paused && !st.breakScreen
        ? `<button class="btn primary" data-action="resume">▶️ Reprendre</button>`
        : !st.paused ? `<button class="btn primary" data-action="pause">⏸️ Pause</button>` : "");
      b.push(`<button class="btn" data-action="addTime">+15 s</button>`);
      b.push(`<button class="btn" data-action="reveal">👀 Révéler</button>`);
      b.push(`<button class="btn" data-action="skip">⏭️ Passer la question</button>`);
    }
    if (st.phase === "reveal") {
      const last = st.index + 1 >= (game.questions?.length || 0);
      b.push(last
        ? `<button class="btn primary" data-action="next">🏆 Podium final</button>`
        : `<button class="btn primary" data-action="next">➡️ Question suivante</button>`);
      b.push(`<button class="btn" data-action="scores">📊 Classement</button>`);
    }
    if (st.phase === "scores") {
      const last = st.index + 1 >= (game.questions?.length || 0);
      b.push(`<button class="btn primary" data-action="next">${last ? "🏆 Podium final" : "➡️ Question suivante"}</button>`);
    }
    if (["question", "reveal", "scores"].includes(st.phase)) {
      b.push(`<button class="btn ${st.breakScreen ? "primary" : ""}" data-action="breakScreen">
        ${st.breakScreen ? "▶️ Fin de la pause repas" : "🍽️ Pause repas"}</button>`);
      if (st.paused && st.phase !== "question" && !st.breakScreen) b.push(`<button class="btn primary" data-action="resume">▶️ Reprendre</button>`);
    }
    return `<div class="controls">${b.join("")}</div>`;
  }

  function render() {
    const st = S();
    const total = game.questions?.length || 0;
    const tools = `<div class="row small-links">
      <button class="btn ghost" data-action="copyTv">📺 Lien écran TV</button>
      <button class="btn ghost" data-action="share">🔗 Lien joueurs</button>
      ${st.phase !== "lobby" && st.phase !== "end" ? `<button class="btn ghost danger" data-action="end">Terminer</button>` : ""}
    </div>`;

    if (st.phase === "lobby" || !st.phase) {
      root().innerHTML = `<section class="screen">
        <h1 class="title small">🎩 Partie <span class="code">${esc(code)}</span></h1>
        <div class="card center">
          <div class="qr">${qrSvg(joinUrl(code))}</div>
          <p>Les joueurs scannent ce QR code ou saisissent le code <b>${esc(code)}</b>.</p>
          <div class="row">
            <button class="btn" data-action="share">🔗 Partager le lien</button>
            <button class="btn" data-action="copyTv">📺 Lien écran TV</button>
          </div>
          <p class="muted">Ouvre le lien « écran TV » sur la télé (navigateur de la TV, Chromecast, ordinateur branché…).</p>
        </div>
        <div class="card">
          <h2>Joueurs (${Object.keys(game.players || {}).length})</h2>
          ${playersList({ removable: true })}
        </div>
        <button class="btn primary big" data-action="start">🚀 Lancer la partie (${total} questions)</button>
      </section>`;
      return;
    }

    if (st.phase === "end") {
      root().innerHTML = `<section class="screen">
        <h1 class="title small">🏆 Partie terminée</h1>
        <div class="card">${playersList()}</div>
        <a class="btn primary" href="./">Nouvelle partie</a>
      </section>`;
      return;
    }

    const q = game.questions[st.index];
    const sol = solutions[st.index];
    const nbAnswered = Object.keys(st.answered || {}).length;
    const nbPlayers = Object.keys(game.players || {}).length;

    root().innerHTML = `<section class="screen master">
      <div class="qhead">
        <span>Question ${st.index + 1}/${total} · ${esc(THEMES[q.theme] || "")} · ${TYPE_LABEL[q.type]}</span>
        ${st.phase === "question" ? `<span class="timer" data-timer></span>` : ""}
      </div>
      ${st.phase === "question" ? `<div class="timerbar"><div data-timerbar></div></div>` : ""}
      ${st.breakScreen ? `<div class="banner">🍽️ Pause repas affichée sur tous les écrans</div>`
        : st.paused ? `<div class="banner">⏸️ En pause — les joueurs peuvent encore réfléchir et répondre</div>` : ""}
      <div class="card">
        <p class="question">${esc(q.q)}</p>
        <p class="solution">✅ ${esc(answerText(q, sol))}</p>
        ${st.phase === "reveal" && sol.info ? `<p class="info">💡 ${esc(sol.info)}</p>` : ""}
      </div>
      ${controls()}
      <div class="card">
        <h2>${st.phase === "question" ? `Réponses : ${nbAnswered}/${nbPlayers}` : "Joueurs"}</h2>
        ${playersList({ withAnswers: st.phase !== "scores" })}
      </div>
      ${tools}
    </section>`;
  }
}
