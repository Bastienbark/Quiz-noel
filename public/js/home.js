import { ensureAuth, gref, get, set, update, now } from "./firebase.js";
import { root, esc, bindActions, toast, APP_VERSION } from "./ui.js";
import { BANK, THEMES } from "./questions.js";
import { WORDS } from "./dico.js";
import { DICO_FOUND, DICO_FOOLED, INVENT_PER_VOTE } from "./scoring.js";
import { FAKE_WORDS } from "./invent.js";
import { PAIRS } from "./undercover.js";
import { COUNTRIES, ZONES, GEO_KINDS, buildGeoQuestions } from "./geo.js";

export const INVENT_MAX_WORDS = 20;

const CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ"; // consonnes seulement : pas de mot gênant ni de confusion I/1, O/0
const RECENT_KEY = "noelquiz:recent";

export function rememberGame(code, role) {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((g) => g.code !== code);
    list.unshift({ code, role, at: Date.now() });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 5)));
  } catch { /* stockage indisponible */ }
}

export function forgetGame(code) {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((g) => g.code !== code);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    localStorage.removeItem(`noelquiz:${code}:pid`);
  } catch { /* stockage indisponible */ }
}

function recentGames() {
  try {
    const dayAgo = Date.now() - 2 * 24 * 3600 * 1000;
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((g) => g.at > dayAgo);
  } catch { return []; }
}

export function homeView() {
  const recent = recentGames();
  root().innerHTML = `
    <section class="screen home">
      <h1 class="title">🎄 Jingle Games</h1>
      <p class="subtitle">Les jeux de Noël en famille, chacun sur son téléphone.</p>

      <form class="card" id="join-form">
        <h2>Rejoindre une partie</h2>
        <input id="join-code" class="code-input" maxlength="4" autocomplete="off" autocapitalize="characters"
          placeholder="CODE" aria-label="Code de la partie">
        <button class="btn primary big" type="submit">Rejoindre</button>
      </form>

      ${recent.length ? `
        <div class="card">
          <h2>Mes parties récentes</h2>
          ${recent.map((g) => `
            <a class="btn ghost" href="?g=${g.code}${g.role === "mj" ? "&m=mj" : ""}">
              ${g.role === "mj" ? "🎩 Maître du jeu" : "🙋 Joueur"} · partie ${esc(g.code)}
            </a>`).join("")}
        </div>` : ""}

      <button class="btn secondary" data-action="setup">🎩 Créer une partie (maître du jeu)</button>
      <p class="version">Version ${APP_VERSION}</p>
    </section>`;

  document.getElementById("join-form").onsubmit = (e) => {
    e.preventDefault();
    const code = document.getElementById("join-code").value.trim().toUpperCase();
    if (code.length !== 4) return toast("Le code fait 4 lettres");
    location.href = `?g=${code}`;
  };
  bindActions(root(), { setup: setupView });
}

function setupView() {
  const counts = Object.fromEntries(Object.keys(THEMES).map((t) => [t, BANK.filter((q) => q.theme === t).length]));
  root().innerHTML = `
    <section class="screen">
      <h1 class="title small">🎩 Nouvelle partie</h1>
      <form class="card" id="setup-form">
        <h2>Quel jeu ?</h2>
        <div class="game-pick">
          <label><input type="radio" name="game" value="quiz" checked><span>🎄 <b>Quiz de Noël</b><br><small>QCM, vrai/faux, carte, estimation</small></span></label>
          <label><input type="radio" name="game" value="dico"><span>📖 <b>Jeu du dictionnaire</b><br><small>Retrouver la vraie définition</small></span></label>
          <label><input type="radio" name="game" value="invent"><span>🤪 <b>Le mot qui n'existe pas</b><br><small>La définition la plus drôle</small></span></label>
          <label><input type="radio" name="game" value="geo"><span>🌍 <b>Géo-défi</b><br><small>Drapeaux, pays, capitales sur la carte</small></span></label>
          <label><input type="radio" name="game" value="undercover"><span>🕵️ <b>Undercover de Noël</b><br><small>Lutins, Père Noël, Père Fouettard</small></span></label>
        </div>

        <div data-for="quiz">
          <h2>Thèmes</h2>
          ${Object.entries(THEMES).map(([id, label]) => `
            <label class="check"><input type="checkbox" name="theme" value="${id}" checked>
              ${esc(label)} <span class="muted">(${counts[id]})</span></label>`).join("")}

          <h2>Réglages</h2>
          <label class="field">Nombre de questions
            <select name="count">
              ${[10, 15, 20, 25, 30, 40].map((n) => `<option ${n === 20 ? "selected" : ""}>${n}</option>`).join("")}
            </select></label>
          <label class="field">Temps pour un QCM / vrai-faux
            <select name="durShort">
              ${[15, 20, 30, 45, 60].map((n) => `<option value="${n}" ${n === 30 ? "selected" : ""}>${n} s</option>`).join("")}
            </select></label>
          <label class="field">Temps pour une carte / estimation
            <select name="durLong">
              ${[30, 45, 60, 90].map((n) => `<option value="${n}" ${n === 45 ? "selected" : ""}>${n} s</option>`).join("")}
            </select></label>
        </div>

        <div data-for="dico" hidden>
          <p class="muted">Un mot rare s'affiche. Chacun invente une définition crédible, puis tout le monde vote pour celle qu'il croit vraie.
            +${DICO_FOUND} pts si tu trouves la vraie, +${DICO_FOOLED} pts par joueur piégé par la tienne.</p>
          <h2>Réglages</h2>
          <label class="field">Nombre de mots
            <select name="dcount">
              ${[5, 8, 10, 15, 20].map((n) => `<option ${n === 8 ? "selected" : ""}>${n}</option>`).join("")}
            </select></label>
          <label class="field">Temps pour écrire sa définition
            <select name="dwrite">
              ${[45, 60, 90, 120, 180].map((n) => `<option value="${n}" ${n === 90 ? "selected" : ""}>${n} s</option>`).join("")}
            </select></label>
          <label class="field">Temps pour voter
            <select name="dvote">
              ${[20, 30, 45, 60].map((n) => `<option value="${n}" ${n === 45 ? "selected" : ""}>${n} s</option>`).join("")}
            </select></label>
        </div>

        <div data-for="invent" hidden>
          <p class="muted">Un mot inventé (qui n'existe pas !) s'affiche. Chacun lui invente une définition en ${INVENT_MAX_WORDS} mots maximum,
            puis tout le monde vote pour la meilleure. +${INVENT_PER_VOTE} pts par vote reçu.</p>
          <h2>Réglages</h2>
          <label class="field">Nombre de manches
            <select name="icount">
              ${[3, 5, 8, 10, 15].map((n) => `<option ${n === 5 ? "selected" : ""}>${n}</option>`).join("")}
            </select></label>
          <label class="field">Temps pour écrire sa définition
            <select name="iwrite">
              ${[45, 60, 90, 120].map((n) => `<option value="${n}" ${n === 60 ? "selected" : ""}>${n} s</option>`).join("")}
            </select></label>
          <label class="field">Temps pour voter
            <select name="ivote">
              ${[20, 30, 45, 60].map((n) => `<option value="${n}" ${n === 30 ? "selected" : ""}>${n} s</option>`).join("")}
            </select></label>
        </div>

        <div data-for="geo" hidden>
          <p class="muted">Un drapeau, un pays ou une capitale s'affiche : chacun place son repère sur la carte de son téléphone.
            Plus on est près, plus on marque de points (100 pts dans le bon pays ou pile sur la capitale).</p>
          <h2>Que faut-il placer ?</h2>
          ${Object.entries(GEO_KINDS).map(([k, label]) => `<label class="check"><input type="checkbox" name="gkind" value="${k}" checked> ${label}</label>`).join("")}
          <h2>Réglages</h2>
          <label class="field">Zone
            <select name="gzone">${Object.entries(ZONES).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
          <label class="field">Difficulté
            <select name="glevel"><option value="easy">Facile : pays très connus</option><option value="all" selected>Tous les pays (${COUNTRIES.length})</option></select></label>
          <label class="field">Nombre de questions
            <select name="gcount">${[10, 15, 20, 30].map((n) => `<option ${n === 15 ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <label class="field">Temps par question
            <select name="gdur">${[20, 30, 45, 60].map((n) => `<option value="${n}" ${n === 30 ? "selected" : ""}>${n} s</option>`).join("")}</select></label>
        </div>

        <div data-for="undercover" hidden>
          <p class="muted">Chacun reçoit un mot de Noël secret. Les 🧝 Lutins ont tous le même mot, le 🎅 Père Noël a un mot proche
            (sans le savoir !) et le 🧹 Père Fouettard n'a pas de mot. À tour de rôle, chacun dit un indice à voix haute,
            puis on vote pour éliminer un suspect. Il faut au moins 3 joueurs.</p>
          <h2>Réglages</h2>
          <label class="field">Nombre de manches
            <select name="ucount">
              ${[1, 2, 3, 4, 5, 6].map((n) => `<option ${n === 3 ? "selected" : ""}>${n}</option>`).join("")}
            </select></label>
          <label class="field">Pères Noël (undercover)
            <select name="uunder">
              <option value="auto" selected>Automatique (1, ou 2 dès 7 joueurs)</option>
              <option value="1">1</option><option value="2">2</option>
            </select></label>
          <label class="field">Père Fouettard (sans mot)
            <select name="uwhite">
              <option value="auto" selected>Automatique (dès 5 joueurs)</option>
              <option value="on">Toujours</option><option value="off">Jamais</option>
            </select></label>
          <label class="field">Temps pour voter
            <select name="uvote">
              ${[30, 45, 60, 90, 120].map((n) => `<option value="${n}" ${n === 60 ? "selected" : ""}>${n} s</option>`).join("")}
            </select></label>
        </div>

        <h2>Passage à la question suivante</h2>
        <div class="seg seg-radio">
          <label><input type="radio" name="flow" value="auto" checked><span>⚡ Automatique<small>Dès que tout le monde a répondu, la réponse s'affiche puis la suite arrive toute seule</small></span></label>
          <label><input type="radio" name="flow" value="manual"><span>🎩 Maître du jeu<small>C'est le maître du jeu qui révèle la réponse et passe à la suite</small></span></label>
        </div>
        <p class="muted">Tu pourras encore changer ce choix avant de lancer la partie, et même en cours de jeu.</p>

        <button class="btn primary big" type="submit">Créer la partie</button>
        <button class="btn ghost" type="button" data-action="back">Retour</button>
      </form>
    </section>`;

  bindActions(root(), { back: homeView });
  const form = document.getElementById("setup-form");
  form.onchange = () => {
    const game = new FormData(form).get("game");
    form.querySelectorAll("[data-for]").forEach((el) => (el.hidden = el.dataset.for !== game));
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const game = f.get("game");
    const themes = f.getAll("theme");
    if (game === "quiz" && !themes.length) return toast("Choisis au moins un thème");
    e.target.querySelector("[type=submit]").disabled = true;
    try {
      if (game === "geo" && !f.getAll("gkind").length) { e.target.querySelector("[type=submit]").disabled = false; return toast("Choisis au moins un type de question"); }
      const code = await createGame(game === "geo" ? {
        game, count: Number(f.get("gcount")), durShort: Number(f.get("gdur")), durLong: Number(f.get("gdur")),
        kinds: f.getAll("gkind"), zone: f.get("gzone"), level: f.get("glevel"), flow: f.get("flow"),
      } : game === "undercover" ? {
        game, count: Number(f.get("ucount")), durShort: Number(f.get("uvote")), durLong: 0,
        ucUnder: f.get("uunder"), ucWhite: f.get("uwhite"), flow: f.get("flow"),
      } : game === "invent" ? {
        game, count: Number(f.get("icount")), durShort: Number(f.get("ivote")), durLong: Number(f.get("iwrite")),
        flow: f.get("flow"),
      } : game === "dico" ? {
        game,
        count: Number(f.get("dcount")),
        durShort: Number(f.get("dvote")),
        durLong: Number(f.get("dwrite")),
        flow: f.get("flow"),
      } : {
        game,
        themes,
        count: Number(f.get("count")),
        durShort: Number(f.get("durShort")),
        durLong: Number(f.get("durLong")),
        flow: f.get("flow"),
      });
      location.href = `?g=${code}&m=mj`;
    } catch (err) {
      console.error(err);
      toast("Impossible de créer la partie : vérifie la configuration Firebase", 5000);
      e.target.querySelector("[type=submit]").disabled = false;
    }
  };
}

// Évite de reproposer les mêmes questions d'une partie à l'autre (mémorisé sur le téléphone du maître du jeu).
// On prend d'abord ce qui n'a jamais été joué ; quand tout a été vu, on recommence avec les plus anciennes.
function pickFresh(game, items, count, idOf) {
  const key = `noelquiz:seen:${game}`;
  let used = [];
  try { used = JSON.parse(localStorage.getItem(key) || "[]"); } catch { /* */ }
  const usedSet = new Set(used);
  let picked = shuffle(items.filter((x) => !usedSet.has(idOf(x)))).slice(0, count);
  if (picked.length < count) {
    const byId = new Map(items.map((x) => [idOf(x), x]));
    const oldest = used.map((id) => byId.get(id)).filter(Boolean); // du plus ancien au plus récent
    picked = [...picked, ...oldest.slice(0, count - picked.length)];
    used = []; // tout a été vu : on repart de zéro
  }
  const pickedIds = new Set(picked.map(idOf));
  const next = [...used.filter((id) => !pickedIds.has(id)), ...pickedIds];
  try { localStorage.setItem(key, JSON.stringify(next.slice(-1000))); } catch { /* */ }
  return shuffle(picked);
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Mélange les choix d'un QCM et renvoie la nouvelle position de la bonne réponse
function shuffleChoices(q) {
  const order = shuffle(q.choices.map((_, i) => i));
  return { choices: order.map((i) => q.choices[i]), answer: order.indexOf(q.answer) };
}

async function createGame(opts) {
  const user = await ensureAuth();

  let code;
  for (let tries = 0; tries < 20; tries++) {
    code = Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
    const exists = (await get(gref(code, "meta"))).exists();
    if (!exists) break;
  }

  const questions = [], solutions = [];
  const picked = opts.game !== "quiz" ? [] : pickFresh("quiz", BANK.filter((q) => opts.themes.includes(q.theme)), opts.count, (q) => q.id);
  if (opts.game === "geo") {
    const pool = COUNTRIES.filter((c) => (opts.zone === "monde" || c.zone === opts.zone) && (opts.level === "all" || c.level === 1));
    const g = buildGeoQuestions({ ...opts, pool: pickFresh("geo", pool, opts.count, (c) => c.flag) });
    questions.push(...g.questions); solutions.push(...g.solutions);
  }
  if (opts.game === "invent") {
    for (const [i, w] of pickFresh("invent", FAKE_WORDS, opts.count, (w) => w).entries()) {
      questions.push({ id: `i${i}`, type: "invent", q: w });
      solutions.push({ answer: "", info: "" });
    }
  }
  if (opts.game === "undercover") {
    for (const [i, pair] of pickFresh("undercover", PAIRS, opts.count, (p) => p.join("|")).entries()) {
      questions.push({ id: `u${i}`, type: "uc", q: `Manche ${i + 1}` });
      solutions.push({ answer: pair, info: "" });
    }
  }
  if (opts.game === "dico") {
    for (const [i, x] of pickFresh("dico", WORDS, opts.count, (x) => x.w).entries()) {
      questions.push({ id: `d${i}`, type: "dico", q: x.w });
      solutions.push({ answer: x.d, info: "" });
    }
  }
  for (const q of picked) {
    const pub = { id: q.id, theme: q.theme, type: q.type, q: q.q };
    const sol = { answer: q.answer, info: q.info || "" };
    if (q.type === "qcm") {
      const s = shuffleChoices(q);
      pub.choices = s.choices;
      sol.answer = s.answer;
    }
    if (q.unit) pub.unit = q.unit;
    questions.push(pub);
    solutions.push(sol);
  }

  // 1) la fiche de la partie (désigne le maître du jeu), 2) le reste
  await set(gref(code, "meta"), {
    master: user.uid,
    game: opts.game || "quiz",
    ...(opts.game === "undercover" ? { ucUnder: opts.ucUnder, ucWhite: opts.ucWhite } : {}),
    ...(opts.game === "geo" ? { zone: opts.zone } : {}),
    createdAt: now(),
    durShort: opts.durShort,
    durLong: opts.durLong,
    flow: opts.flow || "auto",
    total: questions.length,
  });
  await update(gref(code), {
    questions,
    solutions,
    state: { phase: "lobby", index: -1, paused: false, breakScreen: false },
  });
  rememberGame(code, "mj");
  return code;
}
