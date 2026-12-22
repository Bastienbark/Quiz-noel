import { db, ref, ensureAuth, gref, get, set, update, push, onValue, onDisconnect, subscribeGame, now } from "./firebase.js";
import {
  root, esc, bindActions, toast, startTicker, timeLeft, TYPE_LABEL, LETTERS,
  playerAnswerText, sortedPlayers, deletedScreen, isOnline, TIMED_PHASES,
} from "./ui.js";
import { normalizeText } from "./scoring.js";
import { THEMES } from "./questions.js";
import { createMap } from "./map.js";
import { rememberGame } from "./home.js";

export async function playerView(code) {
  const user = await ensureAuth();
  if (!(await get(gref(code, "meta"))).exists()) {
    root().innerHTML = `<section class="screen center"><h1>Partie ${esc(code)} introuvable</h1>
      <p>Vérifie le code affiché sur la TV.</p><a class="btn primary" href="./">Accueil</a></section>`;
    return;
  }
  rememberGame(code, "player");

  const KEY = `noelquiz:${code}:pid`;
  let pid = localStorage.getItem(KEY);
  let game = {};
  let lastKey = null;
  let map = null;          // carte interactive en cours
  let pendingPin = null;   // repère placé mais pas encore validé
  const myAnswers = {};    // index → valeur envoyée
  const myVotes = {};      // index → option votée (jeu du dictionnaire)
  let presenceRef = null;

  const S = () => game.state || {};
  const me = () => (pid ? game.players?.[pid] : null);

  // ── Présence : une entrée « conn/<uid> » par appareil, supprimée à la déconnexion ──
  onValue(ref(db, ".info/connected"), (s) => {
    if (s.val() === true && pid) armPresence();
  });
  function armPresence() {
    presenceRef = gref(code, `players/${pid}/conn/${user.uid}`);
    onDisconnect(presenceRef).remove();
    set(presenceRef, true);
  }

  async function claim(id) {
    await update(gref(code, `players/${id}`), { uid: user.uid });
    pid = id;
    localStorage.setItem(KEY, id);
    armPresence();
    lastKey = null;
    render();
  }

  async function release() {
    dropIdentity();
    lastKey = null;
    render();
  }

  async function createPlayer(name) {
    const newRef = push(gref(code, "players"));
    await set(newRef, { name, uid: user.uid, joinedAt: now() });
    pid = newRef.key;
    localStorage.setItem(KEY, pid);
    armPresence();
    lastKey = null;
    render();
  }

  let gone = false;
  subscribeGame(code, ["meta", "state", "questions", "players", "scores", "reveal", "vote"], (g) => {
    if (gone) return;
    if (g.meta === null) { // partie supprimée par le maître du jeu
      gone = true;
      try { localStorage.removeItem(`noelquiz:${code}:pid`); } catch { /* */ }
      root().innerHTML = deletedScreen(code);
      return;
    }
    game = g;
    // Retiré par le MJ, ou repris sur un autre appareil ?
    if (pid && game.players) {
      const p = game.players[pid];
      if (!p) { toast("Tu as été retiré de la partie"); dropIdentity(); }
      else if (p.uid !== user.uid) { toast(`${p.name} joue maintenant sur un autre appareil`, 4000); dropIdentity(); }
    } else if (pid && game.players === null) {
      dropIdentity();
    }
    loadMyAnswer();
    render();
    updateLive();
  });

  function dropIdentity() {
    if (presenceRef) { onDisconnect(presenceRef).cancel(); set(presenceRef, null).catch(() => {}); presenceRef = null; }
    pid = null;
    localStorage.removeItem(KEY);
  }

  // Éléments mis à jour sans redessiner l'écran (pour ne pas perdre la saisie en cours)
  function updateLive() {
    const banner = document.getElementById("pause-banner");
    if (banner) banner.hidden = !S().paused;
  }
  startTicker(S);
  setInterval(updateTimeUp, 300);

  // Après un rechargement, retrouve sa réponse à la question en cours
  async function loadMyAnswer() {
    const st = S();
    if (!pid || !TIMED_PHASES.includes(st.phase)) return;
    const i = st.index;
    if (!(i in myAnswers)) {
      myAnswers[i] = undefined;
      const v = (await get(gref(code, `answers/${i}/${pid}`))).val();
      if (v) { myAnswers[i] = v.v; applyAnswerUI(); if (S().phase === "vote") { lastKey = null; render(); } }
    }
    if (st.phase === "vote" && !(i in myVotes)) {
      myVotes[i] = undefined;
      const v = (await get(gref(code, `votes/${i}/${pid}`))).val();
      if (v) { myVotes[i] = v.v; applyVoteUI(); }
    }
  }

  async function submitVote(opt) {
    const st = S();
    if (st.phase !== "vote") return;
    if (timeLeft(st) <= 0) return toast("Trop tard ! ⏱️");
    try {
      await set(gref(code, `votes/${st.index}/${pid}`), { v: opt });
      myVotes[st.index] = opt;
      applyVoteUI();
      if (navigator.vibrate) navigator.vibrate(40);
    } catch (e) {
      console.error(e);
      toast("Vote non enregistré, réessaie");
    }
  }

  function applyVoteUI() {
    const st = S();
    if (st.phase !== "vote") return;
    const v = myVotes[st.index];
    document.querySelectorAll("[data-opt]").forEach((b) => b.classList.toggle("selected", Number(b.dataset.opt) === v));
    const status = document.getElementById("answer-status");
    if (status) status.innerHTML = v === undefined ? "" :
      `🗳️ Vote enregistré<br><span class="muted">Tu peux changer d'avis jusqu'à la fin du temps.</span>`;
  }

  async function submit(value) {
    const st = S();
    if (st.phase !== "question") return;
    const left = timeLeft(st);
    if (left <= 0) return toast("Trop tard ! ⏱️");
    try {
      await set(gref(code, `answers/${st.index}/${pid}`), { v: value, r: st.duration ? left / st.duration : 0 });
      myAnswers[st.index] = value;
      applyAnswerUI();
      if (navigator.vibrate) navigator.vibrate(40);
    } catch (e) {
      console.error(e);
      toast("Réponse non enregistrée, réessaie");
    }
  }

  // Met à jour l'affichage de la réponse choisie sans tout redessiner
  function applyAnswerUI() {
    const st = S();
    const q = game.questions?.[st.index];
    if (!q || st.phase !== "question") return;
    const v = myAnswers[st.index];
    document.querySelectorAll("[data-choice]").forEach((b) => {
      b.classList.toggle("selected", v !== undefined && JSON.stringify(v) === b.dataset.choice);
    });
    const status = document.getElementById("answer-status");
    if (status) {
      status.innerHTML = v === undefined ? "" :
        `✅ Réponse envoyée : <b>${esc(playerAnswerText(q, v))}</b><br><span class="muted">Tu peux changer d'avis jusqu'à la fin du temps.</span>`;
    }
    if (q.type === "dico") {
      const input = document.getElementById("dico-def");
      if (input && v !== undefined && input.value === "") input.value = v;
    }
    if (q.type === "estimate") {
      const input = document.getElementById("estimate");
      if (input && v !== undefined && input.value === "") input.value = v;
    }
    if (q.type === "map" && map) {
      const pin = pendingPin || v;
      map.setMarkers(pin ? [{ ...pin, color: pendingPin ? "#f4a261" : "#2a9d8f" }] : []);
      const btn = document.getElementById("map-send");
      if (btn) btn.disabled = !pendingPin;
    }
  }

  function updateTimeUp() {
    const st = S();
    const sec = document.querySelector(".screen.player-q");
    if (!sec) return;
    const up = TIMED_PHASES.includes(st.phase) && timeLeft(st) <= 0;
    sec.classList.toggle("timeup", up);
  }

  bindActions(root(), {
    pick: (el) => claimWithCheck(el.dataset.id),
    notMe: () => release(),
    choice: (el) => submit(JSON.parse(el.dataset.choice)),
    sendEstimate: () => {
      const raw = document.getElementById("estimate").value.replace(",", ".").trim();
      const n = Number(raw);
      if (raw === "" || !Number.isFinite(n)) return toast("Entre un nombre");
      submit(n);
    },
    sendDef: () => {
      const text = document.getElementById("dico-def").value.replace(/\s+/g, " ").trim();
      if (text.length < 2) return toast("Écris une définition");
      submit(text.slice(0, 100));
    },
    vote: (el) => submitVote(Number(el.dataset.opt)),
    sendPin: () => {
      if (!pendingPin) return toast("Touche la carte pour placer ton repère");
      const pin = pendingPin;
      pendingPin = null;
      submit(pin);
    },
  });

  function claimWithCheck(id) {
    const p = game.players?.[id];
    if (!p) return;
    if (isOnline(p) && p.uid !== user.uid &&
      !confirm(`${p.name} semble encore connecté sur un autre appareil. Continuer avec ce téléphone ?`)) return;
    claim(id);
  }

  // ───────────── Rendu ─────────────
  function render() {
    if (gone) return;
    const st = S();
    const p = me();
    let key;
    if (!p) key = `choose|${JSON.stringify(sortedPlayers(game).map((x) => [x.id, x.name, x.online]))}`;
    else if (st.breakScreen) key = "break";
    else if (st.phase === "question") key = `q|${st.index}`;
    else if (st.phase === "vote") key = `v|${st.index}|${game.vote?.index}`;
    else key = `${st.phase}|${st.index}|${JSON.stringify(game.scores || {})}|${JSON.stringify(sortedPlayers(game).map((x) => x.name))}|${game.reveal?.index}`;
    if (key === lastKey) return;
    if (key.startsWith("q|")) pendingPin = null; // nouvelle question
    lastKey = key;
    map = null;
    // conserve une saisie de prénom en cours si la liste des joueurs change
    const typed = document.getElementById("pname");
    const typedValue = typed ? typed.value : "";
    const typedFocus = typed && document.activeElement === typed;

    if (!p) {
      renderChooser();
      const input = document.getElementById("pname");
      if (input && typedValue) { input.value = typedValue; if (typedFocus) input.focus(); }
      return;
    }
    if (st.breakScreen) {
      root().innerHTML = `<section class="screen center break"><div class="big-emoji">🍽️</div>
        <h1>Pause repas</h1><p>On reprend bientôt… Bon appétit !</p></section>`;
      return;
    }
    switch (st.phase) {
      case "question": return renderQuestion();
      case "vote": return renderVote();
      case "reveal": return renderReveal();
      case "scores": return renderScores();
      case "end": return renderEnd();
      default: return renderLobby();
    }
  }

  function renderChooser() {
    const players = sortedPlayers(game);
    root().innerHTML = `<section class="screen">
      <h1 class="title small">🎄 Partie ${esc(code)}</h1>
      ${players.length ? `<div class="card">
        <h2>Qui es-tu ?</h2>
        <p class="muted">Si tu as déjà rejoint la partie (téléphone éteint, lien perdu…), choisis ton prénom.</p>
        <div class="pick-list">
          ${players.map((x) => `<button class="btn pick" data-action="pick" data-id="${x.id}">
            <span class="dot ${x.online ? "on" : ""}"></span>${esc(x.name)}</button>`).join("")}
        </div></div>` : ""}
      <form class="card" id="new-player">
        <h2>${players.length ? "Je suis nouveau" : "Comment t'appelles-tu ?"}</h2>
        <input id="pname" maxlength="20" autocomplete="off" placeholder="Ton prénom" required>
        <button class="btn primary big" type="submit">C'est parti !</button>
      </form>
    </section>`;
    document.getElementById("new-player").onsubmit = (e) => {
      e.preventDefault();
      const name = document.getElementById("pname").value.trim().slice(0, 20);
      if (!name) return;
      const dup = players.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (dup) {
        if (confirm(`${dup.name} existe déjà. C'est toi ?`)) return claimWithCheck(dup.id);
        return toast("Choisis un autre prénom (ou ajoute une initiale)");
      }
      e.target.querySelector("[type=submit]").disabled = true;
      createPlayer(name).catch(() => toast("Impossible de rejoindre, réessaie"));
    };
  }

  function header() {
    const p = me();
    const score = game.scores?.[pid] || 0;
    return `<div class="phead"><span>🙋 ${esc(p.name)}</span><span class="pscore">${score} pts</span></div>`;
  }

  function renderLobby() {
    const players = sortedPlayers(game);
    root().innerHTML = `<section class="screen">
      ${header()}
      <div class="card center">
        <div class="big-emoji">🎅</div>
        <h1>C'est noté !</h1>
        <p>En attente du lancement par le maître du jeu…</p>
      </div>
      <div class="card"><h2>Joueurs (${players.length})</h2>
        <div class="chips">${players.map((x) => `<span class="chip ${x.online ? "" : "offline"}">${esc(x.name)}</span>`).join("")}</div>
      </div>
      <button class="btn ghost" data-action="notMe">Ce n'est pas moi</button>
    </section>`;
  }

  function renderQuestion() {
    const st = S();
    const q = game.questions[st.index];
    const total = game.questions.length;
    let input = "";
    if (q.type === "qcm") {
      input = `<div class="choices">${q.choices.map((c, i) => `
        <button class="choice c${i}" data-action="choice" data-choice="${i}"><b>${LETTERS[i]}</b>${esc(c)}</button>`).join("")}</div>`;
    } else if (q.type === "vf") {
      input = `<div class="choices two">
        <button class="choice vrai" data-action="choice" data-choice="true">👍 Vrai</button>
        <button class="choice faux" data-action="choice" data-choice="false">👎 Faux</button></div>`;
    } else if (q.type === "estimate") {
      input = `<div class="estimate">
        <input id="estimate" type="text" inputmode="decimal" autocomplete="off" placeholder="Ta réponse${q.unit ? " (" + esc(q.unit) + ")" : ""}">
        <button class="btn primary big" data-action="sendEstimate">Valider</button></div>`;
    } else if (q.type === "map") {
      input = `<p class="muted center">Touche la carte pour placer ton repère (pince pour zoomer).</p>
        <div id="map" class="map-box"><p class="muted center">Chargement de la carte…</p></div>
        <button id="map-send" class="btn primary big" data-action="sendPin" disabled>Valider mon repère</button>`;
    } else if (q.type === "dico") {
      input = `<p class="muted center">Invente une définition courte et crédible pour piéger les autres !</p>
        <div class="estimate">
          <textarea id="dico-def" maxlength="100" rows="3" placeholder="Ta fausse définition…"></textarea>
          <button class="btn primary big" data-action="sendDef">Envoyer ma définition</button></div>`;
    }
    const label = q.type === "dico" ? "✍️ Invente une définition" : `${esc(THEMES[q.theme] || "")} · ${TYPE_LABEL[q.type]}`;
    root().innerHTML = `<section class="screen player-q">
      ${header()}
      <div class="qhead"><span>${st.index + 1}/${total} · ${label}</span>
        <span class="timer" data-timer></span></div>
      <div class="timerbar"><div data-timerbar></div></div>
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause — prends ton temps, tu peux encore répondre</div>
      <p class="question ${q.type === "dico" ? "dico-word" : ""}">${esc(q.q)}</p>
      ${input}
      <p id="answer-status" class="status"></p>
      <p class="timeup-msg">⏱️ Temps écoulé ! Regarde la TV…</p>
    </section>`;

    if (q.type === "estimate") {
      document.getElementById("estimate").addEventListener("keydown", (e) => {
        if (e.key === "Enter") document.querySelector("[data-action=sendEstimate]").click();
      });
    }
    if (q.type === "map") {
      const idx = st.index;
      createMap(document.getElementById("map"), {
        interactive: true,
        onPick: (pt) => { pendingPin = pt; applyAnswerUI(); },
      }).then((m) => {
        if (S().index !== idx || S().phase !== "question") return;
        map = m;
        applyAnswerUI();
      }).catch(() => toast("Carte indisponible (connexion ?)"));
    }
    applyAnswerUI();
    updateTimeUp();
  }

  function renderVote() {
    const st = S();
    const q = game.questions[st.index];
    const vote = game.vote;
    if (!vote || vote.index !== st.index) {
      root().innerHTML = `<section class="screen center">${header()}<p>Préparation du vote…</p></section>`;
      return;
    }
    const mine = normalizeText(myAnswers[st.index]);
    root().innerHTML = `<section class="screen player-q">
      ${header()}
      <div class="qhead"><span>${st.index + 1}/${game.questions.length} · 🗳️ Quelle est la vraie définition ?</span>
        <span class="timer" data-timer></span></div>
      <div class="timerbar"><div data-timerbar></div></div>
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause — prends ton temps pour voter</div>
      <p class="question dico-word">${esc(q.q)}</p>
      <div class="defs-vote">${vote.options.map((o, k) => {
        const own = mine && normalizeText(o.text) === mine;
        return `<button class="def-opt" data-action="vote" data-opt="${k}" ${own ? "disabled" : ""}>
          <b>${k + 1}</b><span>${esc(o.text)}${own ? ` <small>(la tienne)</small>` : ""}</span></button>`;
      }).join("")}</div>
      <p id="answer-status" class="status"></p>
      <p class="timeup-msg">⏱️ Temps écoulé ! Regarde la TV…</p>
    </section>`;
    applyVoteUI();
    updateTimeUp();
  }

  function renderReveal() {
    const st = S();
    const rv = game.reveal;
    const q = game.questions[st.index];
    if (!rv || rv.index !== st.index) {
      root().innerHTML = `<section class="screen center">${header()}<p>Résultats…</p></section>`;
      return;
    }
    const r = rv.results?.[pid];
    if (q.type === "dico") {
      const lines = [];
      if (r?.knew) lines.push("Tu connaissais ce mot ! 🤓");
      if (r?.found) lines.push("Tu as trouvé la vraie définition 🎯");
      else if (r && r.vote !== null && r.vote !== undefined) lines.push("Raté, tu t'es fait piéger 😅");
      if (r?.fooled) lines.push(`Ta définition a piégé <b>${r.fooled}</b> joueur${r.fooled > 1 ? "s" : ""} 🎭`);
      if (!lines.length) lines.push("Pas de vote cette fois-ci");
      const good = r && r.points >= 100;
      root().innerHTML = `<section class="screen">
        ${header()}
        <div class="card center result ${good ? "good" : r?.points ? "meh" : "bad"}">
          <div class="big-emoji">${good ? "🎉" : r?.points ? "🙂" : "😬"}</div>
          <h1>${r ? `+${r.points} pts` : "0 pt"}</h1>
          ${lines.map((l) => `<p>${l}</p>`).join("")}
          <p class="solution"><b>${esc(rv.word)}</b> : ${esc(rv.answerText)}</p>
        </div>
      </section>`;
      return;
    }
    let detail = "";
    if (!r) detail = `<p>Tu n'as pas répondu à temps 😅</p>`;
    else if (q.type === "map") detail = r.inside ? `<p>En plein dans le bon pays ! 🎯</p>` : `<p>Ton repère était à <b>${r.km} km</b>.</p>`;
    else if (q.type === "estimate") detail = `<p>Tu as répondu <b>${esc(playerAnswerText(q, r.v))}</b> (écart : ${r.diff}). ${r.rank === 1 ? "Le plus proche ! 🎯" : `${r.rank}ᵉ plus proche.`}</p>`;
    const good = r && (r.correct || r.points >= 70);
    root().innerHTML = `<section class="screen">
      ${header()}
      <div class="card center result ${good ? "good" : r?.points ? "meh" : "bad"}">
        <div class="big-emoji">${good ? "🎉" : r?.points ? "🙂" : "😬"}</div>
        <h1>${r ? `+${r.points} pts` : "0 pt"}</h1>
        ${detail}
        <p class="solution">Réponse : <b>${esc(rv.answerText)}</b></p>
        ${rv.info ? `<p class="info">💡 ${esc(rv.info)}</p>` : ""}
      </div>
    </section>`;
  }

  function rankLine() {
    const list = sortedPlayers(game);
    const i = list.findIndex((x) => x.id === pid);
    return { list, rank: i + 1 };
  }

  function renderScores() {
    const { list, rank } = rankLine();
    root().innerHTML = `<section class="screen">
      ${header()}
      <div class="card center"><h1>${rank === 1 ? "🥇 Tu es en tête !" : `Tu es ${rank}ᵉ sur ${list.length}`}</h1></div>
      <div class="card"><ol class="ranking">${list.map((x) => `<li class="${x.id === pid ? "me" : ""}">
        <span>${esc(x.name)}</span><b>${x.score}</b></li>`).join("")}</ol></div>
    </section>`;
  }

  function renderEnd() {
    const { list, rank } = rankLine();
    const medal = ["🥇", "🥈", "🥉"][rank - 1] || "🎄";
    root().innerHTML = `<section class="screen">
      ${header()}
      <div class="card center"><div class="big-emoji">${medal}</div>
        <h1>${rank === 1 ? "Victoire !" : `${rank}ᵉ place`}</h1><p>Joyeux Noël ! 🎁</p></div>
      <div class="card"><ol class="ranking">${list.map((x) => `<li class="${x.id === pid ? "me" : ""}">
        <span>${esc(x.name)}</span><b>${x.score}</b></li>`).join("")}</ol></div>
    </section>`;
  }
}
