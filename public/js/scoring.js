// Calcul des points — module pur (pas de dépendance), testable avec Node.
export const BASE = 100;        // bonne réponse
export const SPEED_BONUS = 50;  // bonus max si on répond tout de suite (QCM / vrai-faux)
export const MAP_MAX_KM = 4000; // au-delà, 0 point sur la carte
export const GEO_SCALE_KM = 600; // Géo-défi : 100 pts au but, ~85 à 100 km, ~19 à 1000 km
export const ESTIMATE_RANK = [100, 70, 50, 30, 20]; // points selon le classement (ex æquo = même rang)
export const ESTIMATE_OTHERS = 10;
export const ESTIMATE_EXACT_BONUS = 50;

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0));

/**
 * @param q        question publique { type, ... }
 * @param sol      solution { answer }
 * @param answers  { [playerId]: { v: valeur, r: fraction de temps restante 0..1 } }
 * @param geo      { inCountry(name, lon, lat): bool, distanceKm(a, b): number } (pour les cartes)
 * @returns        { [playerId]: { v, points, correct, ... } }
 */
export function scoreAnswers(q, sol, answers, geo) {
  const res = {};
  const entries = Object.entries(answers || {});

  if (q.type === "qcm" || q.type === "vf") {
    for (const [pid, a] of entries) {
      const correct = a.v === sol.answer;
      res[pid] = { v: a.v, correct, points: correct ? Math.round(BASE + SPEED_BONUS * clamp01(a.r)) : 0 };
    }
  } else if (q.type === "estimate") {
    const rows = entries
      .map(([pid, a]) => ({ pid, v: Number(a.v) }))
      .filter((x) => Number.isFinite(x.v))
      .map((x) => ({ ...x, diff: Math.abs(x.v - sol.answer) }));
    const distinct = [...new Set(rows.map((x) => x.diff))].sort((a, b) => a - b);
    for (const x of rows) {
      const rank = distinct.indexOf(x.diff);
      const exact = x.diff === 0;
      res[x.pid] = {
        v: x.v, diff: x.diff, rank: rank + 1, correct: exact,
        points: (ESTIMATE_RANK[rank] ?? ESTIMATE_OTHERS) + (exact ? ESTIMATE_EXACT_BONUS : 0),
      };
    }
  } else if (q.type === "map") {
    const target = sol.answer;
    for (const [pid, a] of entries) {
      const lat = Number(a.v?.lat), lon = Number(a.v?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (target.mode === "point" || target.mode === "border") { // Géo-défi
        const inside = target.mode === "border" && !!geo.inCountry(target.country, lon, lat);
        const km = Math.round(target.mode === "point" ? geo.distanceKm({ lat, lon }, target)
          : inside ? 0 : (geo.distanceToCountryKm?.(target.country, lon, lat) ?? geo.distanceKm({ lat, lon }, target)));
        const points = inside ? BASE : Math.round(BASE * Math.exp(-km / GEO_SCALE_KM));
        res[pid] = { v: { lat, lon }, km, inside, correct: inside || (target.mode === "point" && km <= 100), points };
        continue;
      }
      const inside = !!geo.inCountry(target.country, lon, lat);
      const km = Math.round(geo.distanceKm({ lat, lon }, target));
      const points = inside ? BASE : Math.round(BASE * Math.max(0, 1 - km / MAP_MAX_KM));
      res[pid] = { v: { lat, lon }, km, inside, correct: inside, points };
    }
  }
  return res;
}

// ───────── Jeu du dictionnaire ─────────
export const DICO_FOUND = 100;  // a voté pour la vraie définition
export const DICO_FOOLED = 50;  // par joueur piégé par sa fausse définition
export const DICO_KNEW = 100;   // a écrit (presque) mot pour mot la vraie définition

export const normalizeText = (t) => String(t || "").toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Construit la liste mélangée des définitions à voter.
 * @param realDef  la vraie définition
 * @param answers  { [pid]: { v: "définition inventée" } }
 * @returns { options: [{ text, real, owners: [pid] }], knew: [pid] }
 */
export function buildDicoOptions(realDef, answers, random = Math.random) {
  const real = normalizeText(realDef);
  const knew = [];
  const byText = new Map();
  for (const [pid, a] of Object.entries(answers || {})) {
    const text = String(a?.v || "").trim();
    const key = normalizeText(text);
    if (!key) continue;
    if (key === real) { knew.push(pid); continue; }
    if (byText.has(key)) byText.get(key).owners.push(pid);
    else byText.set(key, { text, real: false, owners: [pid] });
  }
  const options = [{ text: realDef, real: true, owners: [] }, ...byText.values()];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return { options, knew };
}

/**
 * @param options  sortie de buildDicoOptions
 * @param votes    { [pid]: { v: index de l'option choisie } }
 * @param knew     joueurs ayant écrit la vraie définition
 */
export function scoreDico(options, votes, knew = []) {
  const res = {};
  const r = (pid) => (res[pid] ??= { points: 0, found: false, knew: false, fooled: 0, vote: null });
  for (const pid of knew) { r(pid).knew = true; r(pid).points += DICO_KNEW; }
  for (const [pid, vote] of Object.entries(votes || {})) {
    const opt = options[vote?.v];
    if (!opt || opt.owners.includes(pid)) continue; // pas de vote pour sa propre définition
    if (opt.real && knew.includes(pid)) continue;     // déjà récompensé pour l'avoir écrite
    r(pid).vote = vote.v;
    if (opt.real) { r(pid).found = true; r(pid).points += DICO_FOUND; }
    else for (const o of opt.owners) { r(o).fooled += 1; r(o).points += DICO_FOOLED; }
  }
  for (const x of Object.values(res)) x.correct = x.found || x.knew;
  return res;
}

// ───────── Le mot qui n'existe pas ─────────
export const INVENT_PER_VOTE = 100; // par vote reçu pour sa définition

// Définitions des joueurs (identiques fusionnées), mélangées
export function buildInventOptions(answers, random = Math.random) {
  const byText = new Map();
  for (const [pid, a] of Object.entries(answers || {})) {
    const text = String(a?.v || "").trim();
    const key = normalizeText(text);
    if (!key) continue;
    if (byText.has(key)) byText.get(key).owners.push(pid);
    else byText.set(key, { text, real: false, owners: [pid] });
  }
  const options = [...byText.values()];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return options;
}

export function scoreInvent(options, votes) {
  const res = {};
  const r = (pid) => (res[pid] ??= { points: 0, received: 0, vote: null, correct: false });
  for (const [pid, vote] of Object.entries(votes || {})) {
    const opt = options[vote?.v];
    if (!opt || opt.owners.includes(pid)) continue;
    r(pid).vote = vote.v;
    for (const o of opt.owners) { r(o).received += 1; r(o).points += INVENT_PER_VOTE; }
  }
  const best = Math.max(0, ...Object.values(res).map((x) => x.received));
  for (const x of Object.values(res)) x.correct = best > 0 && x.received === best; // meilleure(s) définition(s)
  return res;
}

// Nombre de mots d'un texte
export const wordCount = (t) => String(t || "").trim().split(/\s+/).filter(Boolean).length;
