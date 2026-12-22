import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getDatabase, ref, onValue, set, update, get, push, onDisconnect,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
export { ref, onValue, set, update, get, push, onDisconnect };

// Horloge synchronisée avec le serveur (pour que le chrono soit identique partout)
let offset = 0;
onValue(ref(db, ".info/serverTimeOffset"), (s) => { offset = s.val() || 0; });
export const now = () => Date.now() + offset;

// Connexion anonyme (persistée par le navigateur : même identifiant après un rechargement)
let authPromise;
export function ensureAuth() {
  authPromise ??= new Promise((resolve, reject) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) { unsub(); resolve(user); }
      else signInAnonymously(auth).catch(reject);
    });
  });
  return authPromise;
}

export const gref = (code, path = "") => ref(db, `games/${code}${path ? "/" + path : ""}`);

// Écoute les nœuds publics d'une partie et appelle cb(game) à chaque changement.
export function subscribeGame(code, nodes, cb) {
  const game = {};
  let scheduled = false;
  const fire = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; cb(game); });
  };
  const unsubs = nodes.map((n) =>
    onValue(gref(code, n), (s) => { game[n] = s.val(); fire(); })
  );
  return () => unsubs.forEach((u) => u());
}
