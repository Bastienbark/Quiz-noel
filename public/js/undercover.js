// Undercover de Noël : logique pure (pas de Firebase) — testable avec Node.
// Lutins = civils (même mot), Père Noël = undercover (mot proche), Père Fouettard = Mr White (pas de mot).
export const ROLES = {
  civil: { name: "Lutin", plural: "Lutins", emoji: "🧝" },
  under: { name: "Père Noël", plural: "Pères Noël", emoji: "🎅" },
  white: { name: "Père Fouettard", plural: "Pères Fouettard", emoji: "🧹" },
};

export const PAIRS = [
  ["Sapin", "Houx"], ["Bûche", "Galette des rois"], ["Guirlande", "Boule de Noël"], ["Renne", "Élan"],
  ["Traîneau", "Luge"], ["Cheminée", "Poêle à bois"], ["Chaussette", "Bonnet"], ["Neige", "Givre"],
  ["Lutin", "Elfe"], ["Étoile", "Comète"], ["Crèche", "Étable"], ["Chocolat chaud", "Vin chaud"],
  ["Dinde", "Chapon"], ["Foie gras", "Saumon fumé"], ["Huîtres", "Escargots"], ["Marrons", "Noisettes"],
  ["Pain d'épices", "Spéculoos"], ["Calendrier de l'Avent", "Agenda"], ["Bougie", "Lanterne"],
  ["Gui", "Lierre"], ["Clémentine", "Orange"], ["Papier cadeau", "Ruban"], ["Père Noël", "Saint Nicolas"],
  ["Réveillon", "Nouvel An"], ["Patins à glace", "Skis"], ["Bonhomme de neige", "Igloo"],
  ["Moufles", "Gants"], ["Cloche", "Grelot"], ["Champagne", "Cidre"], ["Marché de Noël", "Brocante"],
  ["Sucre d'orge", "Sucette"], ["Pull de Noël", "Écharpe"], ["Hotte", "Sac à dos"], ["Flocon", "Grêlon"],
  ["Cadeau", "Surprise"], ["Chorale", "Fanfare"], ["Pôle Nord", "Antarctique"], ["Boule à neige", "Boîte à musique"],
];

const shuffle = (arr, random = Math.random) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// Combien de Pères Noël / Père Fouettard selon le nombre de joueurs et les réglages
export function roleCounts(n, { under = "auto", white = "auto" } = {}) {
  let u = under === "auto" ? (n >= 7 ? 2 : 1) : Number(under);
  let w = white === "auto" ? (n >= 5 ? 1 : 0) : white === "on" ? 1 : 0;
  // Il faut au moins 2 lutins de plus que d'imposteurs… dans la limite du possible
  while (u + w > 0 && n - u - w < Math.max(2, u + w)) { if (w) w--; else if (u > 1) u--; else break; }
  return { civil: n - u - w, under: u, white: w };
}

// Attribue les rôles et l'ordre de parole (le Père Fouettard ne parle jamais en premier)
export function dealRoles(playerIds, pair, opts = {}, random = Math.random) {
  const counts = roleCounts(playerIds.length, opts);
  const ids = shuffle(playerIds, random);
  const roles = {};
  ids.forEach((pid, k) => {
    roles[pid] = k < counts.under ? "under" : k < counts.under + counts.white ? "white" : "civil";
  });
  const [civilWord, underWord] = random() < 0.5 ? pair : [pair[1], pair[0]];
  const secrets = Object.fromEntries(Object.entries(roles).map(([pid, role]) => [pid, {
    role, word: role === "civil" ? civilWord : role === "under" ? underWord : null,
  }]));
  let order = shuffle(playerIds, random);
  if (roles[order[0]] === "white" && order.length > 1) order = [...order.slice(1), order[0]];
  return { secrets, order, civilWord, underWord, counts };
}

// Dépouillement : renvoie les plus votés (plusieurs en cas d'égalité)
export function tally(votes, candidates) {
  const count = Object.fromEntries(candidates.map((c) => [c, 0]));
  for (const v of Object.values(votes || {})) if (v && v.v in count) count[v.v] += 1;
  const max = Math.max(0, ...Object.values(count));
  return { count, top: max > 0 ? candidates.filter((c) => count[c] === max) : [] };
}

// Qui a gagné ? null si la manche continue
export function winner(roles, alive) {
  const left = Object.keys(alive).filter((p) => alive[p]);
  const civ = left.filter((p) => roles[p] === "civil").length;
  const imp = left.length - civ;
  if (imp === 0) return "civil";
  if (civ <= 1) return "impostors";
  return null;
}

export const UC_POINTS = { civil: 100, under: 150, white: 150, whiteGuess: 200 };

// Points de fin de manche
export function ucScores(roles, result) {
  const pts = {};
  for (const [pid, role] of Object.entries(roles)) {
    let p = 0;
    if (result.winner === "civil" && role === "civil") p = UC_POINTS.civil;
    if (result.winner === "impostors" && role === "under") p = UC_POINTS.under;
    if (result.winner === "impostors" && role === "white") p = UC_POINTS.white;
    if (result.winner === "white" && role === "white") p = UC_POINTS.whiteGuess;
    pts[pid] = p;
  }
  return pts;
}
