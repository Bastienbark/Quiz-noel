// Calcul des points — module pur (pas de dépendance), testable avec Node.
export const BASE = 100;        // bonne réponse
export const SPEED_BONUS = 50;  // bonus max si on répond tout de suite (QCM / vrai-faux)
export const MAP_MAX_KM = 4000; // au-delà, 0 point sur la carte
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
      const inside = !!geo.inCountry(target.country, lon, lat);
      const km = Math.round(geo.distanceKm({ lat, lon }, target));
      const points = inside ? BASE : Math.round(BASE * Math.max(0, 1 - km / MAP_MAX_KM));
      res[pid] = { v: { lat, lon }, km, inside, correct: inside, points };
    }
  }
  return res;
}
