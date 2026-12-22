import { ensureAuth, gref, get, set, update, onValue, subscribeGame, now } from "./firebase.js";
import {
  root, esc, bindActions, toast, joinUrl, tvUrl, qrSvg, copyText, shareLink,
  startTicker, timeLeft, deletedScreen, APP_VERSION, TYPE_LABEL, answerText, playerAnswerText, sortedPlayers, isOnline, TIMED_PHASES,
} from "./ui.js";
import { THEMES } from "./questions.js";
import { scoreAnswers, buildDicoOptions, scoreDico } from "./scoring.js";
import { loadWorld, makeGeo } from "./map.js";
import { rememberGame, forgetGame } from "./home.js";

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
  const isDico = meta.game === "dico";
  const unit = isDico ? "mot" : "question";
  let game = { meta };
  let answers = {};        // réponses de la question en cours
  let watchedKey = null;   // "answers/3" ou "votes/3"
  let unwatchAnswers = null;
  let busy = false;        // évite les doubles révélations
  let autoRevealTimer = null;
  const world = loadWorld(); // préchargée pour noter les questions « carte »

  const S = () => game.state || {};
  const save = (patch) => update(gref(code), patch);

  let deleted = false;
  subscribeGame(code, ["meta", "state", "questions", "players", "scores", "reveal", "vote"], (g) => {
    if (deleted) return;
    if (g.meta === null) { deleted = true; forgetGame(code); root().innerHTML = deletedScreen(code); return; }
    game = g;
    watchAnswers();
    syncAnswered();
    render();
  });
  startTicker(S);

  // Fin du chrono : étape suivante (le téléphone du MJ fait foi)
  setInterval(() => {
    const st = S();
    if (!TIMED_PHASES.includes(st.phase) || st.paused || now() < st.endsAt) return;
    afterTimer();
  }, 300);

  // Question terminée → révélation ; pour le dictionnaire : écriture → vote → révélation
  function afterTimer() {
    const st = S();
    if (st.phase === "question" && isDico) startVote();
    else reveal();
  }

  const currentKey = (st) =>
    st.phase === "vote" ? `votes/${st.index}`
      : st.phase === "question" || st.phase === "reveal" ? `answers/${st.index}` : null;

  function watchAnswers() {
    const key = currentKey(S());
    if (key === watchedKey) return;
    unwatchAnswers?.();
    unwatchAnswers = null;
    answers = {};
    watchedKey = key;
    if (key === null) return;
    unwatchAnswers = onValue(gref(code, key), (s) => {
      answers = s.val() || {};
      syncAnswered();
      render();
    });
  }

  // Publie la liste de ceux qui ont répondu (sans les réponses) pour la TV et les joueurs
  function syncAnswered() {
    const st = S();
    if (!TIMED_PHASES.includes(st.phase) || currentKey(st) !== watchedKey) return;
    const players = game.players || {};
    const answered = Object.fromEntries(Object.keys(answers).filter((p) => players[p]).map((p) => [p, true]));
    const prev = st.answered || {};
    const same = Object.keys(answered).length === Object.keys(prev).length && Object.keys(answered).every((k) => prev[k]);
    if (!same) save({ "state/answered": Object.keys(answered).length ? answered : null });

    // Tout le monde (connecté) a répondu → révélation automatique
    clearTimeout(autoRevealTimer);
    const online = Object.entries(players).filter(([, p]) => isOnline(p)).map(([id]) => id);
    if (game.meta?.autoReveal && !st.paused && online.length && online.every((id) => answered[id])) {
      const key = watchedKey;
      autoRevealTimer = setTimeout(() => {
        const s2 = S();
        if (TIMED_PHASES.includes(s2.phase) && !s2.paused && currentKey(s2) === key) afterTimer();
      }, 1200);
    }
  }

  async function startQuestion(i) {
    const q = game.questions[i];
    const secs = ["map", "estimate", "dico"].includes(q.type) ? game.meta.durLong : game.meta.durShort;
    await save({
      state: {
        phase: "question", index: i, qkey: String(i), duration: secs * 1000, endsAt: now() + secs * 1000,
        paused: false, breakScreen: false,
      },
      reveal: null,
      vote: null,
    });
  }

  // Dictionnaire : on mélange la vraie définition avec celles des joueurs, puis on vote
  async function startVote() {
    const st = S();
    if (busy || st.phase !== "question") return;
    busy = true;
    try {
      const i = st.index;
      const fresh = (await get(gref(code, `answers/${i}`))).val() || {};
      const players = game.players || {};
      const valid = Object.fromEntries(Object.entries(fresh).filter(([pid]) => players[pid]));
      const { options, knew } = buildDicoOptions(solutions[i].answer, valid);
      solutions[i] = { ...solutions[i], options, knew };
      await save({ [`solutions/${i}/options`]: options, [`solutions/${i}/knew`]: knew.length ? knew : null });
      if (options.length < 2) { busy = false; await reveal(); return; } // personne n'a écrit de définition
      const secs = game.meta.durShort;
      await save({
        "state/phase": "vote", "state/duration": secs * 1000, "state/endsAt": now() + secs * 1000,
        "state/paused": false, "state/remaining": null, "state/answered": null,
        vote: { index: i, options: options.map((o) => ({ text: o.text })) },
      });
    } finally {
      busy = false;
    }
  }

  async function revealDico(i) {
    const sol = (await get(gref(code, `solutions/${i}`))).val() || solutions[i];
    const options = (sol.options || []).map((o) => ({ ...o, owners: o.owners || [] }));
    const knew = sol.knew || [];
    const votes = (await get(gref(code, `votes/${i}`))).val() || {};
    const players = game.players || {};
    const valid = Object.fromEntries(Object.entries(votes).filter(([pid]) => players[pid]));
    const results = scoreDico(options, valid, knew);
    const voters = options.map(() => []);
    for (const [pid, r] of Object.entries(results)) if (r.vote !== null && r.vote !== undefined) voters[r.vote].push(pid);
    return {
      index: i, word: game.questions[i].q, answer: sol.answer, answerText: sol.answer, info: "",
      options: options.map((o, k) => ({ text: o.text, real: !!o.real, owners: o.owners, voters: voters[k] })),
      knew, results,
    };
  }

  async function reveal() {
    const st = S();
    if (busy || !TIMED_PHASES.includes(st.phase)) return;
    busy = true;
    try {
      const i = st.index;
      const q = game.questions[i];
      if (q.type === "dico") {
        const rv = await revealDico(i);
        const patch = {
          "state/phase": "reveal", "state/paused": false, "state/breakScreen": false, "state/remaining": null,
          reveal: rv,
        };
        for (const [pid, r] of Object.entries(rv.results)) patch[`scores/${pid}`] = (game.scores?.[pid] || 0) + r.points;
        await save(patch);
        return;
      }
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
      if (TIMED_PHASES.includes(st.phase)) save({ "state/paused": true, "state/remaining": timeLeft(st) });
      else save({ "state/paused": true });
    },
    resume: () => {
      const st = S();
      const patch = { "state/paused": false, "state/breakScreen": false };
      if (TIMED_PHASES.includes(st.phase)) {
        patch["state/endsAt"] = now() + (st.remaining ?? 0);
        patch["state/remaining"] = null;
      }
      save(patch);
    },
    breakScreen: () => {
      const st = S();
      if (st.breakScreen) return actions.resume();
      const patch = { "state/breakScreen": true, "state/paused": true };
      if (TIMED_PHASES.includes(st.phase) && !st.paused) patch["state/remaining"] = timeLeft(st);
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
    toVote: () => startVote(),
    skip: () => {
      const st = S();
      if (!TIMED_PHASES.includes(st.phase)) return;
      const last = st.index + 1 >= (game.questions?.length || 0);
      if (!confirm(last ? `Passer ce dernier ${unit} et afficher le podium ? Aucun point ne sera attribué.`
        : `Passer directement au ${unit} suivant ? Aucun point ne sera attribué pour celui-ci.`)) return;
      clearTimeout(autoRevealTimer);
      actions.next();
    },
    scores: () => save({ "state/phase": "scores" }),
    next: () => {
      const i = S().index + 1;
      if (i < game.questions.length) startQuestion(i);
      else save({ "state/phase": "end" });
    },
    deleteGame: async () => {
      if (!confirm(`Supprimer définitivement la partie ${code} ?\n\nLes joueurs, les réponses et les scores seront effacés. Cette action est irréversible.`)) return;
      deleted = true;
      try {
        try {
          await set(gref(code), null); // suppression complète (règle « .write » au niveau de la partie)
        } catch {
          // Repli si cette règle n'est pas publiée : on efface tout ce que le maître du jeu a le droit d'effacer.
          // La partie disparaît (plus de « meta ») ; seules les réponses des joueurs restent orphelines.
          // Chaque morceau est effacé séparément : un refus (règle absente) n'empêche pas les autres.
          const paths = ["vote", "reveal", "scores", "solutions", "questions", "state",
            ...Object.keys(game.players || {}).map((pid) => `players/${pid}`)];
          const res = await Promise.allSettled(paths.map((p) => set(gref(code, p), null)));
          res.forEach((r, k) => r.status === "rejected" && console.warn("non effacé :", paths[k], r.reason));
          await set(gref(code, "meta"), null); // indispensable : sans « meta », la partie n'existe plus
        }
        forgetGame(code);
        location.href = "./";
      } catch (e) {
        console.error(e);
        deleted = false;
        toast("Suppression impossible : vérifie ta connexion ou les règles Firebase", 5000);
      }
    },
    end: () => { if (confirm("Terminer la partie et afficher le podium ?")) save({ "state/phase": "end", "state/paused": false, "state/breakScreen": false }); },
    removePlayer: (el) => {
      const p = game.players?.[el.dataset.id];
      if (p && confirm(`Retirer ${p.name} de la partie ?`)) {
        save({ [`players/${el.dataset.id}`]: null, [`scores/${el.dataset.id}`]: null });
      }
    },
    share: () => shareLink(joinUrl(code), isDico ? "Rejoins le jeu du dictionnaire" : "Rejoins le Quiz de Noël"),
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
    if (st.phase === "reveal" && q.type === "dico") {
      if (!r) return "—";
      const bits = [];
      if (r.knew) bits.push("connaissait le mot");
      if (r.found) bits.push("✅ trouvé");
      if (r.fooled) bits.push(`🎭 ${r.fooled} piégé${r.fooled > 1 ? "s" : ""}`);
      return `${bits.join(" · ") || "❌"} <b>+${r.points}</b>`;
    }
    if (st.phase === "vote") return done ? "🗳️ a voté" : "⏳";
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
    if (TIMED_PHASES.includes(st.phase)) {
      b.push(st.paused && !st.breakScreen
        ? `<button class="btn primary" data-action="resume">▶️ Reprendre</button>`
        : !st.paused ? `<button class="btn primary" data-action="pause">⏸️ Pause</button>` : "");
      b.push(`<button class="btn" data-action="addTime">+15 s</button>`);
      b.push(st.phase === "question" && isDico
        ? `<button class="btn" data-action="toVote">🗳️ Passer au vote</button>`
        : `<button class="btn" data-action="reveal">👀 Révéler</button>`);
      b.push(`<button class="btn" data-action="skip">⏭️ Passer ${isDico ? "le mot" : "la question"}</button>`);
    }
    if (st.phase === "reveal") {
      const last = st.index + 1 >= (game.questions?.length || 0);
      b.push(last
        ? `<button class="btn primary" data-action="next">🏆 Podium final</button>`
        : `<button class="btn primary" data-action="next">➡️ ${isDico ? "Mot suivant" : "Question suivante"}</button>`);
      b.push(`<button class="btn" data-action="scores">📊 Classement</button>`);
    }
    if (st.phase === "scores") {
      const last = st.index + 1 >= (game.questions?.length || 0);
      b.push(`<button class="btn primary" data-action="next">${last ? "🏆 Podium final" : isDico ? "➡️ Mot suivant" : "➡️ Question suivante"}</button>`);
    }
    if (["question", "vote", "reveal", "scores"].includes(st.phase)) {
      b.push(`<button class="btn ${st.breakScreen ? "primary" : ""}" data-action="breakScreen">
        ${st.breakScreen ? "▶️ Fin de la pause repas" : "🍽️ Pause repas"}</button>`);
      if (st.paused && !TIMED_PHASES.includes(st.phase) && !st.breakScreen) b.push(`<button class="btn primary" data-action="resume">▶️ Reprendre</button>`);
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
    const delBtn = `<button class="btn ghost danger" data-action="deleteGame">🗑️ Supprimer la partie</button>
      <p class="version">Version ${APP_VERSION}</p>`;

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
        <button class="btn primary big" data-action="start">🚀 Lancer ${isDico ? "le jeu du dictionnaire" : "le quiz"} (${total} ${unit}s)</button>
        ${delBtn}
      </section>`;
      return;
    }

    if (st.phase === "end") {
      root().innerHTML = `<section class="screen">
        <h1 class="title small">🏆 Partie terminée</h1>
        <div class="card">${playersList()}</div>
        <a class="btn primary" href="./">Nouvelle partie</a>
        ${delBtn}
      </section>`;
      return;
    }

    const q = game.questions[st.index];
    const sol = solutions[st.index];
    const nbAnswered = Object.keys(st.answered || {}).length;
    const nbPlayers = Object.keys(game.players || {}).length;
    const timed = TIMED_PHASES.includes(st.phase);
    const step = !isDico ? "" : st.phase === "question" ? " · ✍️ Écriture" : st.phase === "vote" ? " · 🗳️ Vote" : " · Résultats";

    if (isDico) {
      const rv = game.reveal?.index === st.index ? game.reveal : null;
      const pname = (id) => esc(game.players?.[id]?.name || "?");
      root().innerHTML = `<section class="screen master">
        <div class="qhead"><span>Mot ${st.index + 1}/${total}${step}</span>
          ${timed ? `<span class="timer" data-timer></span>` : ""}</div>
        ${timed ? `<div class="timerbar"><div data-timerbar></div></div>` : ""}
        ${st.breakScreen ? `<div class="banner">🍽️ Pause repas affichée sur tous les écrans</div>`
          : st.paused ? `<div class="banner">⏸️ En pause — les joueurs peuvent encore écrire ou voter</div>` : ""}
        <div class="card">
          <p class="question dico-word">${esc(q.q)}</p>
          <p class="solution">✅ ${esc(sol.answer)}</p>
        </div>
        ${controls()}
        ${rv && st.phase !== "scores" ? `<div class="card"><h2>Définitions</h2><ol class="defs">${(rv.options || [])
          .map((o) => ({ ...o, owners: o.owners || [], voters: o.voters || [] })).map((o) => `
          <li class="${o.real ? "real" : ""}"><span>« ${esc(o.text)} »</span>
            <small>${o.real ? "✅ la vraie" : "✍️ " + o.owners.map(pname).join(", ")}
            · ${o.voters.length ? "🗳️ " + o.voters.map(pname).join(", ") : "aucun vote"}</small></li>`).join("")}</ol></div>` : ""}
        <div class="card">
          <h2>${st.phase === "question" ? `Définitions reçues : ${nbAnswered}/${nbPlayers}`
            : st.phase === "vote" ? `Votes : ${nbAnswered}/${nbPlayers}` : "Joueurs"}</h2>
          ${playersList({ withAnswers: st.phase !== "scores" })}
        </div>
        ${tools}
        ${delBtn}
      </section>`;
      return;
    }

    root().innerHTML = `<section class="screen master">
      <div class="qhead">
        <span>Question ${st.index + 1}/${total} · ${esc(THEMES[q.theme] || "")} · ${TYPE_LABEL[q.type]}</span>
        ${timed ? `<span class="timer" data-timer></span>` : ""}
      </div>
      ${timed ? `<div class="timerbar"><div data-timerbar></div></div>` : ""}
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
      ${delBtn}
    </section>`;
  }
}
