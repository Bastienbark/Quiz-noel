import { ensureAuth, gref, get, set, update, now } from "./firebase.js";
import { root, esc, bindActions, toast } from "./ui.js";
import { BANK, THEMES } from "./questions.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sans I ni O (évite les confusions)
const RECENT_KEY = "noelquiz:recent";

export function rememberGame(code, role) {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((g) => g.code !== code);
    list.unshift({ code, role, at: Date.now() });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 5)));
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
      <h1 class="title">🎄 Quiz de Noël</h1>
      <p class="subtitle">Le quiz en famille, chacun sur son téléphone.</p>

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
        <label class="check"><input type="checkbox" name="autoReveal" checked>
          Révéler la réponse dès que tout le monde a répondu</label>

        <button class="btn primary big" type="submit">Créer la partie</button>
        <button class="btn ghost" type="button" data-action="back">Retour</button>
      </form>
    </section>`;

  bindActions(root(), { back: homeView });
  document.getElementById("setup-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const themes = f.getAll("theme");
    if (!themes.length) return toast("Choisis au moins un thème");
    e.target.querySelector("[type=submit]").disabled = true;
    try {
      const code = await createGame({
        themes,
        count: Number(f.get("count")),
        durShort: Number(f.get("durShort")),
        durLong: Number(f.get("durLong")),
        autoReveal: f.get("autoReveal") === "on",
      });
      location.href = `?g=${code}&m=mj`;
    } catch (err) {
      console.error(err);
      toast("Impossible de créer la partie : vérifie la configuration Firebase", 5000);
      e.target.querySelector("[type=submit]").disabled = false;
    }
  };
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

  const picked = shuffle(BANK.filter((q) => opts.themes.includes(q.theme))).slice(0, opts.count);
  const questions = [], solutions = [];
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
    createdAt: now(),
    durShort: opts.durShort,
    durLong: opts.durLong,
    autoReveal: opts.autoReveal,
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
