import { ensureAuth, gref, get, set, update, onValue, subscribeGame, now } from "./firebase.js";
import {
  root, esc, bindActions, toast, joinUrl, tvUrl, qrSvg, copyText, shareLink,
  startTicker, timeLeft, deletedScreen, APP_VERSION, TYPE_LABEL, answerText, playerAnswerText, sortedPlayers, isOnline, TIMED_PHASES,
} from "./ui.js";
import { THEMES } from "./questions.js";
import { scoreAnswers, buildDicoOptions, scoreDico, buildInventOptions, scoreInvent, normalizeText } from "./scoring.js";
import { flagUrl } from "./geo.js";
import { dealRoles, tally, winner, ucScores, ROLES, roleCounts } from "./undercover.js";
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
  const isInvent = meta.game === "invent";
  const isWV = isDico || isInvent;          // jeux « écrire puis voter »
  const isUC = meta.game === "undercover";
  const GAME_NAME = { quiz: "le Quiz de Noël", dico: "le jeu du dictionnaire", invent: "Le mot qui n'existe pas", undercover: "l'Undercover de Noël", geo: "le Géo-défi" }[meta.game || "quiz"];
  const unitThis = isUC ? "cette manche" : isWV ? "ce mot" : "cette question";
  const unitCount = (n) => `${n} ${isUC ? "manche" : isWV ? "mot" : "question"}${n > 1 ? "s" : ""}`;
  let game = { meta };
  let answers = {};        // réponses de la question en cours
  let watchedKey = null;   // "answers/3" ou "votes/3"
  let unwatchAnswers = null;
  let busy = false;        // évite les doubles révélations
  let autoRevealTimer = null;
  let advancing = false;   // évite un double passage automatique
  // Enchaînement : "auto" (dès que tout le monde a répondu, puis question suivante toute seule) ou "manual" (le MJ décide)
  const flow = () => game.meta?.flow || (game.meta?.autoReveal === false ? "manual" : "auto");
  const AUTO_NEXT_MS = { quiz: 8000, geo: 8000, dico: 15000, invent: 15000, ucElim: 8000, ucEnd: 15000 };
  const autoNext = (ms) => ({ "state/autoNextAt": flow() === "auto" ? now() + ms : null });
  const world = loadWorld(); // préchargée pour noter les questions « carte »

  const S = () => game.state || {};
  const save = (patch) => update(gref(code), patch);

  let deleted = false;
  subscribeGame(code, ["meta", "state", "questions", "players", "scores", "reveal"], (g) => {
    if (deleted) return;
    if (g.meta === null) { deleted = true; forgetGame(code); root().innerHTML = deletedScreen(code); return; }
    game = g;
    game.uc = g.reveal?.uc || null; // Undercover : état public rangé dans « reveal/uc » (compatible avec les règles d'origine)
    watchAnswers();
    if (S().phase === "vote") { answers = votesOf(game.players, S().qkey ?? S().index); }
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

  // Enchaînement automatique : après la révélation, on passe tout seul à la suite
  setInterval(() => {
    const st = S();
    if (advancing || flow() !== "auto" || !st.autoNextAt || st.paused || st.breakScreen) return;
    if (!["reveal", "uc-elim"].includes(st.phase) || now() < st.autoNextAt) return;
    advancing = true;
    const p = st.phase === "uc-elim" ? actions.ucNextTurn() : actions.next();
    Promise.resolve(p).finally(() => setTimeout(() => { advancing = false; }, 1500));
  }, 400);

  // Question terminée → révélation ; pour le dictionnaire : écriture → vote → révélation
  function afterTimer() {
    const st = S();
    if (isUC) { if (st.phase === "vote") ucCount(); return; }
    if (st.phase === "question" && isWV) startVote();
    else reveal();
  }

  // Votes : rangés dans players/<pid>/votes/<clé> (autorisé par les règles d'origine)
  const votesOf = (players, key) => Object.fromEntries(Object.entries(players || {})
    .filter(([, p]) => p?.votes && p.votes[key] !== undefined && p.votes[key] !== null).map(([pid, p]) => [pid, { v: p.votes[key] }]));

  const currentKey = (st) =>
    st.phase === "vote" ? `players:${st.qkey ?? st.index}`
      : st.phase === "question" || st.phase === "reveal" ? `answers/${st.index}` : null;

  function watchAnswers() {
    const key = currentKey(S());
    if (key === watchedKey) return;
    unwatchAnswers?.();
    unwatchAnswers = null;
    answers = {};
    watchedKey = key;
    if (key === null) return;
    if (key.startsWith("players:")) { answers = votesOf(game.players, key.slice(8)); return; } // suivi via l'abonnement « players »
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
    const online = Object.entries(players).filter(([id, p]) => isOnline(p) && (!isUC || game.uc?.alive?.[id])).map(([id]) => id);
    if (flow() === "auto" && !st.paused && online.length && online.every((id) => answered[id])) {
      const key = watchedKey;
      autoRevealTimer = setTimeout(() => {
        const s2 = S();
        if (TIMED_PHASES.includes(s2.phase) && !s2.paused && currentKey(s2) === key) afterTimer();
      }, 1200);
    }
  }

  async function startQuestion(i) {
    const q = game.questions[i];
    if (isUC) return ucStartRound(i);
    const secs = ["map", "estimate", "dico", "invent"].includes(q.type) ? game.meta.durLong : game.meta.durShort;
    await save({
      state: {
        phase: "question", index: i, qkey: String(i), duration: secs * 1000, endsAt: now() + secs * 1000,
        paused: false, breakScreen: false,
      },
      reveal: null,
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
      const { options, knew } = isInvent ? { options: buildInventOptions(valid), knew: [] }
        : buildDicoOptions(solutions[i].answer, valid);
      solutions[i] = { ...solutions[i], options, knew };
      await save({ [`solutions/${i}/options`]: options, [`solutions/${i}/knew`]: knew.length ? knew : null });
      if (options.length < 2) { busy = false; await reveal(); return; } // personne n'a écrit de définition
      const secs = game.meta.durShort;
      await save({
        "state/phase": "vote", "state/duration": secs * 1000, "state/endsAt": now() + secs * 1000,
        "state/paused": false, "state/remaining": null, "state/answered": null,
        "state/voteOptions": options.map((o) => ({ text: o.text })),
      });
    } finally {
      busy = false;
    }
  }

  async function revealDico(i) {
    const sol = (await get(gref(code, `solutions/${i}`))).val() || solutions[i];
    const options = (sol.options || []).map((o) => ({ ...o, owners: o.owners || [] }));
    const knew = sol.knew || [];
    const votes = votesOf((await get(gref(code, "players"))).val(), S().qkey ?? i);
    const players = game.players || {};
    const valid = Object.fromEntries(Object.entries(votes).filter(([pid]) => players[pid]));
    const results = isInvent ? scoreInvent(options, valid) : scoreDico(options, valid, knew);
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
      if (q.type === "dico" || q.type === "invent") {
        const rv = await revealDico(i);
        const patch = {
          "state/phase": "reveal", "state/paused": false, "state/breakScreen": false, "state/remaining": null,
          ...autoNext(AUTO_NEXT_MS[meta.game] || 8000),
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
        ...autoNext(AUTO_NEXT_MS[meta.game] || 8000),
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


  // ───────────── Undercover de Noël ─────────────
  const UC = () => game.uc || {};
  const pname = (id) => game.players?.[id]?.name || "?";
  // ne garde que les joueurs encore inscrits (le MJ a pu en retirer un)
  const present = (alive) => Object.fromEntries(Object.entries(alive).filter(([p]) => game.players?.[p]));

  async function ucStartRound(i) {
    const ids = Object.keys(game.players || {});
    if (ids.length < 3) return toast("Il faut au moins 3 joueurs pour l'Undercover");
    const deal = dealRoles(ids, solutions[i].answer, { under: game.meta.ucUnder || "auto", white: game.meta.ucWhite || "auto" });
    const roles = Object.fromEntries(Object.entries(deal.secrets).map(([pid, x]) => [pid, x.role]));
    solutions[i] = { ...solutions[i], roles, civilWord: deal.civilWord, underWord: deal.underWord };
    const perPlayer = {};
    for (const [pid, x] of Object.entries(deal.secrets)) {
      perPlayer[`players/${pid}/secret`] = { ...x, index: i }; // mot secret du joueur
      perPlayer[`players/${pid}/guess`] = null;
    }
    await save({
      [`solutions/${i}/roles`]: roles, [`solutions/${i}/civilWord`]: deal.civilWord, [`solutions/${i}/underWord`]: deal.underWord,
      ...perPlayer,
      reveal: { uc: { index: i, order: deal.order, alive: Object.fromEntries(ids.map((p) => [p, true])), counts: deal.counts, voteRound: 0 } },
      state: { phase: "uc-talk", index: i, qkey: `${i}-0`, paused: false, breakScreen: false },
    });
  }

  async function ucStartVote(candidates = null) {
    const st = S(); const uc = UC();
    const vr = (uc.voteRound || 0) + 1;
    const secs = game.meta.durShort || 60;
    await save({
      "reveal/uc/voteRound": vr, "reveal/uc/candidates": candidates, "reveal/uc/note": candidates ? "tie" : null,
      state: { phase: "vote", index: st.index, qkey: `${st.index}-${vr}`, duration: secs * 1000, endsAt: now() + secs * 1000,
        paused: false, breakScreen: false },
    });
  }

  async function ucCount() {
    const st = S(); const uc = UC();
    if (busy || st.phase !== "vote") return;
    busy = true;
    try {
      const alive = Object.keys(uc.alive || {}).filter((p) => uc.alive[p] && game.players?.[p]);
      const candidates = uc.candidates?.length ? uc.candidates.filter((p) => alive.includes(p)) : alive;
      const raw = votesOf((await get(gref(code, "players"))).val(), st.qkey);
      const votes = Object.fromEntries(Object.entries(raw).filter(([pid, v]) => alive.includes(pid) && v.v !== pid));
      const { top } = tally(votes, candidates);
      if (!top.length) { // personne n'a voté
        await save({ "state/phase": "uc-talk", "reveal/uc/note": "novote", "reveal/uc/candidates": null });
        return;
      }
      if (top.length > 1 && !uc.candidates) { busy = false; await ucStartVote(top); return; } // égalité → second vote
      const out = top[Math.floor(Math.random() * top.length)];
      await ucEliminate(out);
    } finally {
      busy = false;
    }
  }

  async function ucEliminate(pid) {
    const st = S(); const uc = UC();
    const roles = solutions[st.index].roles;
    const role = roles[pid];
    const alive = { ...(uc.alive || {}), [pid]: false };
    const eliminated = [...(uc.eliminated || []), { pid, role }];
    const patch = { "reveal/uc/alive": alive, "reveal/uc/eliminated": eliminated, "reveal/uc/elim": { pid, role }, "reveal/uc/candidates": null, "reveal/uc/note": null };
    if (role === "white") {
      await save({ ...patch, "state/phase": "uc-white", "state/paused": false });
      return;
    }
    const w = winner(roles, present(alive));
    if (w) { await save(patch); await ucEndRound(w); }
    else await save({ ...patch, "state/phase": "uc-elim", ...autoNext(AUTO_NEXT_MS.ucElim) });
  }

  async function ucJudgeGuess(ok) {
    const st = S(); const uc = UC();
    if (st.phase !== "uc-white") return;
    const roles = solutions[st.index].roles;
    const g = game.players?.[uc.elim?.pid]?.guess;
    await save({ "reveal/uc/guessResult": { text: g?.v || "", ok } });
    if (ok) return ucEndRound("white");
    const w = winner(roles, present(uc.alive || {}));
    if (w) await ucEndRound(w);
    else await save({ "state/phase": "uc-elim", ...autoNext(AUTO_NEXT_MS.ucElim) });
  }

  async function ucEndRound(w) {
    const st = S(); const i = st.index;
    const sol = solutions[i];
    const pts = ucScores(sol.roles, { winner: w });
    const patch = {
      "reveal/uc/result": { winner: w, civilWord: sol.civilWord, underWord: sol.underWord, roles: sol.roles, points: pts },
      "state/phase": "reveal", "state/paused": false, ...autoNext(AUTO_NEXT_MS.ucEnd),
    };
    for (const [pid, p] of Object.entries(pts)) if (game.players?.[pid]) patch[`scores/${pid}`] = (game.scores?.[pid] || 0) + p;
    await save(patch);
  }

  function ucPlayersList() {
    const st = S(); const uc = UC();
    const roles = solutions[st.index]?.roles || {};
    const ids = (uc.order || []).filter((p) => game.players?.[p]);
    const late = Object.keys(game.players || {}).filter((p) => !ids.includes(p));
    return `<ul class="players">${[...ids, ...late].map((id) => {
      const p = game.players[id]; const role = roles[id];
      const dead = uc.alive && uc.alive[id] === false;
      const voted = st.phase === "vote" && st.answered?.[id];
      return `<li class="${isOnline(p) ? "" : "offline"} ${dead ? "dead" : ""}">
        <span class="dot ${isOnline(p) ? "on" : ""}"></span>
        <span class="pname">${esc(p.name)}</span>
        <span class="pans">${role ? `${ROLES[role].emoji} ${ROLES[role].name}` : "en attente"}${dead ? " · éliminé" : ""}${voted ? " · 🗳️" : ""}</span>
        <span class="pscore">${game.scores?.[id] || 0}</span>
      </li>`;
    }).join("")}</ul>`;
  }

  function renderUC({ tools, delBtn, total }) {
    const st = S(); const uc = UC();
    const sol = solutions[st.index] || {};
    const timed = st.phase === "vote";
    const alive = Object.keys(uc.alive || {}).filter((p) => uc.alive[p] && game.players?.[p]);
    const b = [];
    if (st.phase === "uc-talk") {
      if (uc.note === "novote") b.push(`<div class="banner">Personne n'a voté : nouveau tour d'indices.</div>`);
      b.push(`<button class="btn primary" data-action="toVote">🗳️ Passer au vote</button>`);
    }
    if (st.phase === "vote") {
      b.push(st.paused && !st.breakScreen ? `<button class="btn primary" data-action="resume">▶️ Reprendre</button>`
        : !st.paused ? `<button class="btn primary" data-action="pause">⏸️ Pause</button>` : "");
      b.push(`<button class="btn" data-action="addTime">+15 s</button>`);
      b.push(`<button class="btn" data-action="reveal">🗳️ Dépouiller maintenant</button>`);
    }
    if (st.phase === "uc-elim") b.push(`<button class="btn primary" data-action="ucNextTurn">🗣️ Nouveau tour d'indices</button>`);
    if (st.phase === "uc-white") {
      const g = game.players?.[uc.elim?.pid]?.guess;
      const auto = g && normalizeText(g.v) === normalizeText(sol.civilWord);
      b.push(`<div class="card center"><p>🧹 <b>${esc(pname(uc.elim?.pid))}</b> était le Père Fouettard et tente de deviner le mot des lutins.</p>
        <p class="question">${g ? `« ${esc(g.v)} »` : "⏳ En attente de sa proposition…"}</p>
        ${g ? `<p class="muted">${auto ? "✅ Ça correspond au mot des lutins" : "Ça ne correspond pas exactement : à toi de juger"}</p>` : ""}</div>`);
      b.push(`<button class="btn primary" data-action="ucGuessOk">✅ Bonne réponse</button>`);
      b.push(`<button class="btn" data-action="ucGuessKo">❌ Mauvaise réponse</button>`);
    }
    if (st.phase === "reveal" || st.phase === "scores") {
      const last = st.index + 1 >= total;
      b.push(`<button class="btn primary" data-action="next">${last ? "🏆 Podium final" : "➡️ Manche suivante"}</button>`);
      if (st.phase === "reveal") b.push(`<button class="btn" data-action="scores">📊 Classement</button>`);
    }
    b.push(`<button class="btn ${st.breakScreen ? "primary" : ""}" data-action="breakScreen">${st.breakScreen ? "▶️ Fin de la pause repas" : "🍽️ Pause repas"}</button>`);
    if (st.phase !== "reveal" && st.phase !== "scores") b.push(`<button class="btn" data-action="skip">⏭️ Passer la manche</button>`);

    const res = uc.result;
    const W = { civil: "🧝 Les Lutins gagnent !", impostors: "🎅 Les imposteurs gagnent !", white: "🧹 Le Père Fouettard a deviné le mot !" };
    const step = { "uc-talk": "🗣️ Tour d'indices", vote: "🗳️ Vote", "uc-elim": "Élimination", "uc-white": "🧹 Père Fouettard", reveal: "Fin de manche", scores: "Classement" }[st.phase] || "";
    root().innerHTML = `<section class="screen master">
      <div class="qhead"><span>Manche ${st.index + 1}/${total} · ${step}</span>${timed ? `<span class="timer" data-timer></span>` : ""}</div>
      ${timed ? `<div class="timerbar"><div data-timerbar></div></div>` : ""}
      ${st.breakScreen ? `<div class="banner">🍽️ Pause repas affichée sur tous les écrans</div>` : st.paused ? `<div class="banner">⏸️ En pause</div>` : ""}
      <div class="card">
        <p>🧝 Mot des Lutins : <b>${esc(sol.civilWord || "")}</b></p>
        <p>🎅 Mot du Père Noël : <b>${esc(sol.underWord || "")}</b></p>
        ${uc.counts ? `<p class="muted">${uc.counts.civil} lutins · ${uc.counts.under} Père${uc.counts.under > 1 ? "s" : ""} Noël · ${uc.counts.white} Père Fouettard</p>` : ""}
        ${st.phase === "vote" ? `<p><b>Votes : ${Object.keys(st.answered || {}).length}/${alive.length}</b>${uc.candidates ? " · égalité, second vote" : ""}</p>` : ""}
        ${uc.elim && (st.phase === "uc-elim") ? `<p>❌ ${esc(pname(uc.elim.pid))} éliminé : ${ROLES[uc.elim.role].emoji} ${ROLES[uc.elim.role].name}</p>` : ""}
        ${res && st.phase === "reveal" ? `<p class="solution">${W[res.winner]}</p>` : ""}
      </div>
      <div class="controls">${b.join("")}</div>
      <div class="card"><h2>Joueurs (ordre de parole)</h2>${ucPlayersList()}</div>
      ${tools}
      ${delBtn}
    </section>`;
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
      if (st.autoNextAt) patch["state/autoNextAt"] = now() + 5000; // la suite reprend 5 s après la pause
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
    reveal: () => (isUC ? ucCount() : reveal()),
    toVote: () => (isUC ? ucStartVote() : startVote()),
    ucNextTurn: () => save({ "state/phase": "uc-talk", "state/paused": false, "state/autoNextAt": null }),
    setFlow: (el) => {
      const mode = el.dataset.flow;
      const st = S();
      const patch = { "meta/flow": mode };
      if (["reveal", "uc-elim"].includes(st.phase)) patch["state/autoNextAt"] = mode === "auto" ? now() + 8000 : null;
      save(patch);
      toast(mode === "auto" ? "⚡ Enchaînement automatique" : "🎩 C'est toi qui passes à la suite");
    },
    ucGuessOk: () => ucJudgeGuess(true),
    ucGuessKo: () => ucJudgeGuess(false),
    skip: () => {
      const st = S();
      if (!TIMED_PHASES.includes(st.phase) && !st.phase?.startsWith("uc-")) return;
      const last = st.index + 1 >= (game.questions?.length || 0);
      if (!confirm(last ? `Passer ${unitThis} et afficher le podium ? Aucun point ne sera attribué.`
        : `Passer directement à la suite ? Aucun point ne sera attribué pour ${unitThis}.`)) return;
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
          const paths = ["vote", "reveal", "scores", "solutions", "questions", "state", "uc", "secrets",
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
    share: () => shareLink(joinUrl(code), `Rejoins ${GAME_NAME}`),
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
    if (st.phase === "reveal" && q.type === "invent") {
      if (!r) return "—";
      return `${r.correct ? "🏆 " : ""}🗳️ ${r.received} vote${r.received > 1 ? "s" : ""} <b>+${r.points}</b>`;
    }
    if (st.phase === "vote") return done ? "🗳️ a voté" : "⏳";
    if (st.phase === "reveal") {
      if (!r) return "— pas de réponse";
      const what = q.type === "map" ? (r.inside ? "dans le pays" : `${r.km} km`) : playerAnswerText(q, r.v);
      return `${r.correct ? "✅" : r.points ? "🟡" : "❌"} ${esc(what)} <b>+${r.points}</b>`;
    }
    return done ? "✅ " + esc(playerAnswerText(q, ans?.v)) : "⏳";
  }

  const nextLabel = isUC ? "Manche suivante" : isWV ? "Mot suivant" : "Question suivante";

  function flowChooser() {
    const f = flow();
    return `<div class="seg">
      <button class="${f === "auto" ? "on" : ""}" data-action="setFlow" data-flow="auto">⚡ Automatique<small>Dès que tout le monde a répondu, la réponse s'affiche puis la suite arrive toute seule</small></button>
      <button class="${f === "manual" ? "on" : ""}" data-action="setFlow" data-flow="manual">🎩 Maître du jeu<small>C'est toi qui révèles la réponse et qui passes à la suite</small></button>
    </div>`;
  }

  function controls() {
    const st = S();
    const b = [];
    if (TIMED_PHASES.includes(st.phase)) {
      b.push(st.paused && !st.breakScreen
        ? `<button class="btn primary" data-action="resume">▶️ Reprendre</button>`
        : !st.paused ? `<button class="btn primary" data-action="pause">⏸️ Pause</button>` : "");
      b.push(`<button class="btn" data-action="addTime">+15 s</button>`);
      b.push(st.phase === "question" && isWV
        ? `<button class="btn" data-action="toVote">🗳️ Passer au vote</button>`
        : `<button class="btn" data-action="reveal">👀 Révéler</button>`);
      b.push(`<button class="btn" data-action="skip">⏭️ Passer ${isUC ? "la manche" : isWV ? "le mot" : "la question"}</button>`);
    }
    if (st.phase === "reveal") {
      const last = st.index + 1 >= (game.questions?.length || 0);
      b.push(last
        ? `<button class="btn primary" data-action="next">🏆 Podium final</button>`
        : `<button class="btn primary" data-action="next">➡️ ${nextLabel}</button>`);
      b.push(`<button class="btn" data-action="scores">📊 Classement</button>`);
    }
    if (st.phase === "scores") {
      const last = st.index + 1 >= (game.questions?.length || 0);
      b.push(`<button class="btn primary" data-action="next">${last ? "🏆 Podium final" : "➡️ " + nextLabel}</button>`);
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
      <button class="btn ghost" data-action="setFlow" data-flow="${flow() === "auto" ? "manual" : "auto"}">Mode : ${flow() === "auto" ? "⚡ Auto" : "🎩 Manuel"}</button>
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
        <div class="card">
          <h2>Passage à la question suivante</h2>
          ${flowChooser()}
        </div>
        <button class="btn primary big" data-action="start">🚀 Lancer ${GAME_NAME} (${unitCount(total)})</button>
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
    const step = !isWV ? "" : st.phase === "question" ? " · ✍️ Écriture" : st.phase === "vote" ? " · 🗳️ Vote" : " · Résultats";

    if (isUC) return renderUC({ tools, delBtn, total });

    if (isWV) {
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
          ${isDico ? `<p class="solution">✅ ${esc(sol.answer)}</p>` : `<p class="muted">Mot inventé : pas de bonne réponse, la définition la plus votée gagne !</p>`}
        </div>
        ${controls()}
        ${rv && st.phase !== "scores" ? `<div class="card"><h2>Définitions</h2><ol class="defs">${(rv.options || [])
          .map((o) => ({ ...o, owners: o.owners || [], voters: o.voters || [] })).map((o) => `
          <li class="${o.real ? "real" : ""}"><span>« ${esc(o.text)} »${isInvent ? ` <b>— ${o.voters.length} vote${o.voters.length > 1 ? "s" : ""}</b>` : ""}</span>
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
        <span>Question ${st.index + 1}/${total} · ${esc(THEMES[q.theme] || (q.theme === "geo" ? "🌍 Géo-défi" : ""))} · ${TYPE_LABEL[q.type]}</span>
        ${timed ? `<span class="timer" data-timer></span>` : ""}
      </div>
      ${timed ? `<div class="timerbar"><div data-timerbar></div></div>` : ""}
      ${st.breakScreen ? `<div class="banner">🍽️ Pause repas affichée sur tous les écrans</div>`
        : st.paused ? `<div class="banner">⏸️ En pause — les joueurs peuvent encore réfléchir et répondre</div>` : ""}
      <div class="card">
        ${q.flag ? `<img class="flag" src="${flagUrl(q.flag)}" alt="">` : ""}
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
