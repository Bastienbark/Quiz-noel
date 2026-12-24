// Géo-défi : pays, drapeaux et capitales à placer sur la carte.
// [nom français, nom world-atlas, code drapeau (ISO 3166-1 alpha-2), capitale, lat, lon, zone, niveau]
// niveau 1 = pays très connus, 2 = plus difficiles. capitale = null quand elle est ambiguë.
export const ZONES = {
  monde: "Monde entier", europe: "Europe", afrique: "Afrique", ameriques: "Amériques", asie: "Asie et Océanie",
};

const RAW = [
  // Europe
  ["France", "France", "fr", "Paris", 48.857, 2.352, "europe", 1],
  ["Allemagne", "Germany", "de", "Berlin", 52.520, 13.405, "europe", 1],
  ["Italie", "Italy", "it", "Rome", 41.903, 12.496, "europe", 1],
  ["Espagne", "Spain", "es", "Madrid", 40.417, -3.704, "europe", 1],
  ["Portugal", "Portugal", "pt", "Lisbonne", 38.722, -9.139, "europe", 1],
  ["Royaume-Uni", "United Kingdom", "gb", "Londres", 51.507, -0.128, "europe", 1],
  ["Irlande", "Ireland", "ie", "Dublin", 53.350, -6.260, "europe", 1],
  ["Belgique", "Belgium", "be", "Bruxelles", 50.850, 4.352, "europe", 1],
  ["Pays-Bas", "Netherlands", "nl", "Amsterdam", 52.370, 4.895, "europe", 1],
  ["Luxembourg", "Luxembourg", "lu", "Luxembourg", 49.612, 6.130, "europe", 2],
  ["Suisse", "Switzerland", "ch", "Berne", 46.948, 7.447, "europe", 1],
  ["Autriche", "Austria", "at", "Vienne", 48.208, 16.373, "europe", 1],
  ["Pologne", "Poland", "pl", "Varsovie", 52.230, 21.012, "europe", 1],
  ["Tchéquie", "Czechia", "cz", "Prague", 50.075, 14.438, "europe", 1],
  ["Slovaquie", "Slovakia", "sk", "Bratislava", 48.149, 17.107, "europe", 2],
  ["Hongrie", "Hungary", "hu", "Budapest", 47.498, 19.040, "europe", 1],
  ["Roumanie", "Romania", "ro", "Bucarest", 44.426, 26.103, "europe", 2],
  ["Bulgarie", "Bulgaria", "bg", "Sofia", 42.698, 23.322, "europe", 2],
  ["Grèce", "Greece", "gr", "Athènes", 37.984, 23.728, "europe", 1],
  ["Croatie", "Croatia", "hr", "Zagreb", 45.815, 15.982, "europe", 2],
  ["Slovénie", "Slovenia", "si", "Ljubljana", 46.057, 14.506, "europe", 2],
  ["Serbie", "Serbia", "rs", "Belgrade", 44.787, 20.457, "europe", 2],
  ["Bosnie-Herzégovine", "Bosnia and Herz.", "ba", "Sarajevo", 43.856, 18.413, "europe", 2],
  ["Monténégro", "Montenegro", "me", "Podgorica", 42.441, 19.263, "europe", 2],
  ["Albanie", "Albania", "al", "Tirana", 41.328, 19.819, "europe", 2],
  ["Macédoine du Nord", "Macedonia", "mk", "Skopje", 41.998, 21.425, "europe", 2],
  ["Danemark", "Denmark", "dk", "Copenhague", 55.676, 12.568, "europe", 1],
  ["Norvège", "Norway", "no", "Oslo", 59.913, 10.752, "europe", 1],
  ["Suède", "Sweden", "se", "Stockholm", 59.329, 18.069, "europe", 1],
  ["Finlande", "Finland", "fi", "Helsinki", 60.170, 24.938, "europe", 1],
  ["Islande", "Iceland", "is", "Reykjavik", 64.147, -21.942, "europe", 1],
  ["Estonie", "Estonia", "ee", "Tallinn", 59.437, 24.754, "europe", 2],
  ["Lettonie", "Latvia", "lv", "Riga", 56.950, 24.105, "europe", 2],
  ["Lituanie", "Lithuania", "lt", "Vilnius", 54.687, 25.280, "europe", 2],
  ["Ukraine", "Ukraine", "ua", "Kyiv", 50.450, 30.524, "europe", 1],
  ["Biélorussie", "Belarus", "by", "Minsk", 53.900, 27.567, "europe", 2],
  ["Moldavie", "Moldova", "md", "Chisinau", 47.011, 28.864, "europe", 2],
  ["Russie", "Russia", "ru", "Moscou", 55.756, 37.617, "europe", 1],
  ["Turquie", "Turkey", "tr", "Ankara", 39.934, 32.860, "europe", 1],
  // Amériques
  ["États-Unis", "United States of America", "us", "Washington", 38.907, -77.037, "ameriques", 1],
  ["Canada", "Canada", "ca", "Ottawa", 45.421, -75.697, "ameriques", 1],
  ["Mexique", "Mexico", "mx", "Mexico", 19.433, -99.133, "ameriques", 1],
  ["Cuba", "Cuba", "cu", "La Havane", 23.113, -82.366, "ameriques", 2],
  ["Jamaïque", "Jamaica", "jm", "Kingston", 17.971, -76.793, "ameriques", 2],
  ["Haïti", "Haiti", "ht", "Port-au-Prince", 18.594, -72.307, "ameriques", 2],
  ["République dominicaine", "Dominican Rep.", "do", "Saint-Domingue", 18.486, -69.931, "ameriques", 2],
  ["Guatemala", "Guatemala", "gt", "Guatemala", 14.634, -90.507, "ameriques", 2],
  ["Costa Rica", "Costa Rica", "cr", "San José", 9.928, -84.091, "ameriques", 2],
  ["Panama", "Panama", "pa", "Panama", 8.983, -79.517, "ameriques", 2],
  ["Colombie", "Colombia", "co", "Bogota", 4.711, -74.072, "ameriques", 1],
  ["Venezuela", "Venezuela", "ve", "Caracas", 10.481, -66.904, "ameriques", 2],
  ["Équateur", "Ecuador", "ec", "Quito", -0.180, -78.468, "ameriques", 2],
  ["Pérou", "Peru", "pe", "Lima", -12.046, -77.043, "ameriques", 1],
  ["Bolivie", "Bolivia", "bo", null, -16.500, -68.150, "ameriques", 2],
  ["Brésil", "Brazil", "br", "Brasilia", -15.794, -47.882, "ameriques", 1],
  ["Chili", "Chile", "cl", "Santiago", -33.449, -70.669, "ameriques", 1],
  ["Argentine", "Argentina", "ar", "Buenos Aires", -34.604, -58.382, "ameriques", 1],
  ["Uruguay", "Uruguay", "uy", "Montevideo", -34.901, -56.165, "ameriques", 2],
  ["Paraguay", "Paraguay", "py", "Asuncion", -25.264, -57.576, "ameriques", 2],
  // Afrique
  ["Maroc", "Morocco", "ma", "Rabat", 34.020, -6.841, "afrique", 1],
  ["Algérie", "Algeria", "dz", "Alger", 36.754, 3.059, "afrique", 1],
  ["Tunisie", "Tunisia", "tn", "Tunis", 36.806, 10.181, "afrique", 1],
  ["Égypte", "Egypt", "eg", "Le Caire", 30.044, 31.236, "afrique", 1],
  ["Libye", "Libya", "ly", "Tripoli", 32.887, 13.191, "afrique", 2],
  ["Sénégal", "Senegal", "sn", "Dakar", 14.716, -17.467, "afrique", 1],
  ["Mali", "Mali", "ml", "Bamako", 12.639, -8.003, "afrique", 2],
  ["Côte d'Ivoire", "Côte d'Ivoire", "ci", "Yamoussoukro", 6.827, -5.289, "afrique", 2],
  ["Nigeria", "Nigeria", "ng", "Abuja", 9.076, 7.399, "afrique", 2],
  ["Ghana", "Ghana", "gh", "Accra", 5.604, -0.187, "afrique", 2],
  ["Cameroun", "Cameroon", "cm", "Yaoundé", 3.848, 11.502, "afrique", 2],
  ["Kenya", "Kenya", "ke", "Nairobi", -1.292, 36.822, "afrique", 1],
  ["Éthiopie", "Ethiopia", "et", "Addis-Abeba", 9.030, 38.740, "afrique", 2],
  ["République démocratique du Congo", "Dem. Rep. Congo", "cd", "Kinshasa", -4.441, 15.266, "afrique", 2],
  ["Afrique du Sud", "South Africa", "za", "Pretoria", -25.747, 28.229, "afrique", 1],
  ["Madagascar", "Madagascar", "mg", "Antananarivo", -18.879, 47.508, "afrique", 1],
  ["Tanzanie", "Tanzania", "tz", "Dodoma", -6.163, 35.752, "afrique", 2],
  ["Angola", "Angola", "ao", "Luanda", -8.839, 13.289, "afrique", 2],
  ["Namibie", "Namibia", "na", "Windhoek", -22.560, 17.084, "afrique", 2],
  ["Mauritanie", "Mauritania", "mr", "Nouakchott", 18.074, -15.958, "afrique", 2],
  ["Niger", "Niger", "ne", "Niamey", 13.512, 2.112, "afrique", 2],
  ["Tchad", "Chad", "td", "N'Djaména", 12.135, 15.056, "afrique", 2],
  ["Soudan", "Sudan", "sd", "Khartoum", 15.501, 32.560, "afrique", 2],
  ["Gabon", "Gabon", "ga", "Libreville", 0.416, 9.467, "afrique", 2],
  ["Burkina Faso", "Burkina Faso", "bf", "Ouagadougou", 12.371, -1.520, "afrique", 2],
  ["Guinée", "Guinea", "gn", "Conakry", 9.641, -13.578, "afrique", 2],
  // Asie et Océanie
  ["Chine", "China", "cn", "Pékin", 39.904, 116.407, "asie", 1],
  ["Japon", "Japan", "jp", "Tokyo", 35.676, 139.650, "asie", 1],
  ["Corée du Sud", "South Korea", "kr", "Séoul", 37.566, 126.978, "asie", 1],
  ["Corée du Nord", "North Korea", "kp", "Pyongyang", 39.039, 125.762, "asie", 2],
  ["Inde", "India", "in", "New Delhi", 28.614, 77.209, "asie", 1],
  ["Pakistan", "Pakistan", "pk", "Islamabad", 33.684, 73.048, "asie", 2],
  ["Bangladesh", "Bangladesh", "bd", "Dacca", 23.811, 90.413, "asie", 2],
  ["Népal", "Nepal", "np", "Katmandou", 27.717, 85.324, "asie", 2],
  ["Thaïlande", "Thailand", "th", "Bangkok", 13.756, 100.502, "asie", 1],
  ["Vietnam", "Vietnam", "vn", "Hanoï", 21.028, 105.854, "asie", 1],
  ["Cambodge", "Cambodia", "kh", "Phnom Penh", 11.556, 104.928, "asie", 2],
  ["Laos", "Laos", "la", "Vientiane", 17.975, 102.633, "asie", 2],
  ["Malaisie", "Malaysia", "my", "Kuala Lumpur", 3.139, 101.687, "asie", 2],
  ["Indonésie", "Indonesia", "id", "Jakarta", -6.208, 106.846, "asie", 1],
  ["Philippines", "Philippines", "ph", "Manille", 14.600, 120.984, "asie", 1],
  ["Mongolie", "Mongolia", "mn", "Oulan-Bator", 47.886, 106.906, "asie", 2],
  ["Kazakhstan", "Kazakhstan", "kz", "Astana", 51.169, 71.449, "asie", 2],
  ["Ouzbékistan", "Uzbekistan", "uz", "Tachkent", 41.299, 69.240, "asie", 2],
  ["Afghanistan", "Afghanistan", "af", "Kaboul", 34.555, 69.207, "asie", 2],
  ["Iran", "Iran", "ir", "Téhéran", 35.689, 51.389, "asie", 1],
  ["Irak", "Iraq", "iq", "Bagdad", 33.315, 44.366, "asie", 2],
  ["Arabie saoudite", "Saudi Arabia", "sa", "Riyad", 24.713, 46.675, "asie", 1],
  ["Émirats arabes unis", "United Arab Emirates", "ae", "Abou Dabi", 24.453, 54.377, "asie", 2],
  ["Qatar", "Qatar", "qa", "Doha", 25.286, 51.533, "asie", 2],
  ["Jordanie", "Jordan", "jo", "Amman", 31.954, 35.910, "asie", 2],
  ["Liban", "Lebanon", "lb", "Beyrouth", 33.894, 35.502, "asie", 2],
  ["Géorgie", "Georgia", "ge", "Tbilissi", 41.716, 44.783, "asie", 2],
  ["Arménie", "Armenia", "am", "Erevan", 40.179, 44.499, "asie", 2],
  ["Australie", "Australia", "au", "Canberra", -35.281, 149.130, "asie", 1],
  ["Nouvelle-Zélande", "New Zealand", "nz", "Wellington", -41.286, 174.776, "asie", 1],
  ["Papouasie-Nouvelle-Guinée", "Papua New Guinea", "pg", "Port Moresby", -9.444, 147.180, "asie", 2],
];

export const COUNTRIES = RAW.map(([name, atlas, flag, capital, lat, lon, zone, level]) =>
  ({ name, atlas, flag, capital, lat, lon, zone, level }));

// Cadrage initial de la carte selon la zone choisie
export const ZONE_VIEW = {
  europe: [[-25, 34], [45, 71]],
  afrique: [[-20, -36], [52, 38]],
  ameriques: [[-170, -56], [-30, 72]],
  asie: [[25, -48], [180, 60]],
};

export const GEO_KINDS = { flag: "Drapeaux", country: "Pays", capital: "Capitales" };

export const flagUrl = (code) => `https://flagcdn.com/w320/${code}.png`;

// Construit les questions d'une partie
export function buildGeoQuestions({ count, kinds, zone, level, pool: given }, random = Math.random) {
  const pool = given || COUNTRIES.filter((c) => (zone === "monde" || c.zone === zone) && (level === "all" || c.level === 1));
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  const questions = [], solutions = [];
  for (const c of shuffled) {
    if (questions.length >= count) break;
    const possible = kinds.filter((k) => k !== "capital" || c.capital);
    if (!possible.length) continue;
    const kind = possible[Math.floor(random() * possible.length)];
    const i = questions.length;
    const q = { id: `g${i}`, theme: "geo", type: "map", geo: kind };
    let answer;
    if (kind === "capital") {
      q.q = `Où se trouve ${c.capital} ?`;
      answer = { country: c.atlas, lat: c.lat, lon: c.lon, label: `${c.capital} (${c.name})`, mode: "point" };
    } else {
      q.q = kind === "flag" ? "À quel pays appartient ce drapeau ? Place-le sur la carte !" : `Où se trouve ce pays : ${c.name} ?`;
      if (kind === "flag") q.flag = c.flag;
      answer = { country: c.atlas, lat: c.lat, lon: c.lon, label: c.name, mode: "border" };
    }
    questions.push(q);
    solutions.push({ answer, info: kind === "capital" ? `C'est la capitale du pays : ${c.name}.` : c.capital ? `Capitale : ${c.capital}.` : "" });
  }
  return { questions, solutions };
}
