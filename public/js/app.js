import { homeView } from "./home.js";
import { masterView } from "./master.js";
import { playerView } from "./player.js";
import { tvView } from "./tv.js";
import { root, esc } from "./ui.js";

const params = new URLSearchParams(location.search);
const code = (params.get("g") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
const mode = params.get("m");

const start = !code ? homeView
  : mode === "tv" ? () => tvView(code)
  : mode === "mj" ? () => masterView(code)
  : () => playerView(code);

Promise.resolve().then(start).catch((err) => {
  console.error(err);
  root().innerHTML = `<section class="screen center"><h1>Oups…</h1>
    <p>${esc(err?.message || err)}</p><a class="btn primary" href="./">Accueil</a></section>`;
});
