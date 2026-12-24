import { now } from "./firebase.js";

export const APP_VERSION = "v11";
export const root = () => document.getElementById("app");

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

let toastTimer;
export function toast(msg, ms = 2500) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// Délégation des clics : <button data-action="xxx">
export function bindActions(el, handlers) {
  el.onclick = (e) => {
    const target = e.target.closest("[data-action]");
    if (!target || !el.contains(target)) return;
    const fn = handlers[target.dataset.action];
    if (fn) fn(target, e);
  };
}

const base = () => `${location.origin}${location.pathname}`;
export const joinUrl = (code) => `${base()}?g=${code}`;
export const tvUrl = (code) => `${base()}?g=${code}&m=tv`;
export const masterUrl = (code) => `${base()}?g=${code}&m=mj`;

export function qrSvg(text) {
  /* global qrcode */
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

export async function copyText(text, msg = "Lien copié !") {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { window.prompt("Copie ce lien :", text); }
}

export async function shareLink(url, title) {
  if (navigator.share) {
    try { await navigator.share({ title, url }); return; } catch { /* annulé */ }
  }
  copyText(url);
}

export const TIMED_PHASES = ["question", "vote"];

// Temps restant (ms) d'une question ou d'un vote
export function timeLeft(state) {
  if (!state || !TIMED_PHASES.includes(state.phase)) return 0;
  if (state.paused) return Math.max(0, state.remaining ?? 0);
  return Math.max(0, (state.endsAt ?? 0) - now());
}

// Met à jour en continu tous les éléments [data-timer] et [data-timerbar]
export function startTicker(getState) {
  const tick = () => {
    const st = getState();
    const left = timeLeft(st);
    const frac = st?.duration ? left / st.duration : 0;
    document.querySelectorAll("[data-timer]").forEach((el) => {
      el.textContent = TIMED_PHASES.includes(st?.phase) ? Math.ceil(left / 1000) : "";
      el.classList.toggle("urgent", left > 0 && left < 5000 && !st.paused);
    });
    // Badge « Suite dans N s » (enchaînement automatique)
    const an = document.getElementById("autonext");
    if (an) {
      const show = !!st?.autoNextAt && ["reveal", "uc-elim"].includes(st.phase) && !st.breakScreen;
      an.hidden = !show;
      if (show) an.textContent = st.paused ? "⏸️ Suite en pause" : `⏭️ Suite dans ${Math.max(0, Math.ceil((st.autoNextAt - now()) / 1000))} s`;
    }
    document.querySelectorAll("[data-timerbar]").forEach((el) => {
      el.style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
    });
  };
  tick();
  return setInterval(tick, 200);
}

export const TYPE_LABEL = { qcm: "QCM", vf: "Vrai ou faux", estimate: "Estimation", map: "Sur la carte", dico: "Dictionnaire" };
export const LETTERS = ["A", "B", "C", "D"];

// Texte de la bonne réponse
export function answerText(q, sol) {
  switch (q.type) {
    case "qcm": return q.choices[sol.answer];
    case "vf": return sol.answer ? "Vrai" : "Faux";
    case "estimate": return `${sol.answer}${q.unit ? " " + q.unit : ""}`;
    case "map": return sol.answer.label;
    case "dico": return sol.answer;
    default: return "";
  }
}

// Texte d'une réponse de joueur
export function playerAnswerText(q, v) {
  if (v === undefined || v === null) return "—";
  switch (q.type) {
    case "qcm": return q.choices[v] ?? "—";
    case "vf": return v ? "Vrai" : "Faux";
    case "estimate": return `${v}${q.unit ? " " + q.unit : ""}`;
    case "map": return "📍 repère placé";
    case "dico": return `« ${v} »`;
    default: return String(v);
  }
}

// Un joueur est « connecté » si l'appareil qui l'incarne actuellement a une connexion ouverte
export const isOnline = (p) => !!(p && p.uid && p.conn && p.conn[p.uid]);

export function sortedPlayers(game) {
  const players = game.players || {};
  const scores = game.scores || {};
  return Object.entries(players)
    .filter(([, p]) => p && p.name)
    .map(([id, p]) => ({ id, ...p, online: isOnline(p), score: scores[id] || 0 }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

// Écran affiché quand le maître du jeu a supprimé la partie
export function deletedScreen(code) {
  return `<section class="screen center">
    <div class="big-emoji">🗑️</div>
    <h1>Partie ${esc(code)} supprimée</h1>
    <p>Le maître du jeu a supprimé cette partie.</p>
    <a class="btn primary" href="./">Retour à l'accueil</a>
  </section>`;
}

export const PIN_COLORS = ["#e63946", "#2a9d8f", "#f4a261", "#457b9d", "#9b5de5", "#f15bb5",
  "#00bbf9", "#8ac926", "#ff924c", "#6a4c93", "#1982c4", "#c9184a"];
