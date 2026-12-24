import { ensureAuth, gref, get, subscribeGame } from "./firebase.js";
import {
  root, esc, bindActions, startTicker, joinUrl, qrSvg, TYPE_LABEL, LETTERS,
  playerAnswerText, sortedPlayers, deletedScreen, PIN_COLORS, TIMED_PHASES,
} from "./ui.js";
import { THEMES } from "./questions.js";
import { createMap } from "./map.js";
import { ROLES } from "./undercover.js";
import { flagUrl, ZONE_VIEW } from "./geo.js";

export async function tvView(code) {
  document.body.classList.add("tv");
  await ensureAuth();
  if (!(await get(gref(code, "meta"))).exists()) {
    root().innerHTML = `<section class="screen center"><h1>Partie ${esc(code)} introuvable</h1></section>`;
    return;
  }

  let game = {};
  let lastKey = null;
  const S = () => game.state || {};
  const isUC = () => game.meta?.game === "undercover";
  const inUcRound = (st) => isUC() && st.phase && !["lobby", "scores", "end"].includes(st.phase);

  let gone = false;
  subscribeGame(code, ["meta", "state", "questions", "players", "scores", "reveal"], (g) => {
    if (gone) return;
    if (g.meta === null) { // partie supprimée par le maître du jeu
      gone = true;
      try { localStorage.removeItem(`noelquiz:${code}:pid`); } catch { /* */ }
      root().innerHTML = deletedScreen(code);
      return;
    }
    game = g;
    game.uc = g.reveal?.uc || null;
    game.vote = g.state?.voteOptions ? { index: g.state.index, options: g.state.voteOptions } : null;
    render();
    updateLive();
  });
  startTicker(S);

  bindActions(document.body, {
    fullscreen: () => document.documentElement.requestFullscreen?.().catch(() => {}),
  });

  // Couleur stable par joueur (ordre d'arrivée)
  function colorOf(id) {
    const ids = Object.entries(game.players || {})
      .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0)).map(([k]) => k);
    return PIN_COLORS[Math.max(0, ids.indexOf(id)) % PIN_COLORS.length];
  }

  function render() {
    if (gone) return;
    const st = S();
    let key;
    if (st.breakScreen) key = "break";
    else if (inUcRound(st)) {
      const uc = game.uc || {};
      key = `uc|${st.phase}|${st.qkey}|${JSON.stringify([uc.alive, uc.note, uc.elim, uc.result, uc.guessResult, uc.candidates, sortedPlayers(game).map((p) => [p.name, p.online])])}`;
    }
    else if (st.phase === "question") key = `q|${st.index}`;
    else if (st.phase === "vote") key = `v|${st.index}|${game.vote?.index}`;
    else if (st.phase === "reveal") key = `r|${st.index}|${game.reveal?.index}`;
    else key = `${st.phase}|${JSON.stringify(game.scores || {})}|${JSON.stringify(sortedPlayers(game).map((p) => [p.name, p.online]))}`;
    if (key === lastKey) return;
    lastKey = key;

    const fsBtn = `<button class="fs-btn" data-action="fullscreen" title="Plein écran">⛶</button>`;
    if (st.breakScreen) {
      root().innerHTML = `<section class="screen center break">${fsBtn}<div class="huge-emoji">🍽️</div>
        <h1 class="huge">Pause repas</h1><p class="big-text">On reprend bientôt… Bon appétit !</p></section>`;
      return;
    }
    if (inUcRound(st)) return renderUC(fsBtn);
    switch (st.phase) {
      case "question": return renderQuestion(fsBtn);
      case "vote": return renderVote(fsBtn);
      case "reveal": return renderReveal(fsBtn);
      case "scores": return renderScores(fsBtn, false);
      case "end": return renderScores(fsBtn, true);
      default: return renderLobby(fsBtn);
    }
  }

  // Parties qui changent souvent (réponses reçues, pause) : mises à jour sur place
  function updateLive() {
    const st = S();
    const banner = document.getElementById("pause-banner");
    if (banner) banner.hidden = !st.paused;
    const box = document.getElementById("answered");
    if (box && TIMED_PHASES.includes(st.phase)) {
      const list = sortedPlayers(game).filter((p) => !isUC() || game.uc?.alive?.[p.id]);
      const done = st.answered || {};
      const n = list.filter((p) => done[p.id]).length;
      const t = game.questions?.[st.index]?.type;
      const what = st.phase === "vote" ? "votes" : t === "dico" || t === "invent" ? "définitions" : "réponses";
      box.innerHTML = `<div class="answered-count">${n} / ${list.length} ${what}</div>
        <div class="chips">${list.map((p) => `<span class="chip ${done[p.id] ? "done" : ""} ${p.online ? "" : "offline"}">
          ${done[p.id] ? "✅" : "⏳"} ${esc(p.name)}</span>`).join("")}</div>`;
    }
  }

  function renderLobby(fsBtn) {
    const list = sortedPlayers(game);
    const url = joinUrl(code);
    root().innerHTML = `<section class="screen tv-lobby">${fsBtn}
      <h1 class="huge">🎄 Jingle Games 🎄</h1>
      <div class="lobby-grid">
        <div class="qr big">${qrSvg(url)}</div>
        <div>
          <p class="big-text">Scanne le QR code<br>ou va sur <b>${esc(url.replace(/^https?:\/\//, "").replace(/\?.*/, ""))}</b></p>
          <p class="big-text">Code de la partie</p>
          <div class="code huge">${esc(code)}</div>
        </div>
      </div>
      <h2>${list.length ? `${list.length} joueur${list.length > 1 ? "s" : ""} prêt${list.length > 1 ? "s" : ""}` : "En attente des joueurs…"}</h2>
      <div class="chips big">${list.map((p) => `<span class="chip ${p.online ? "" : "offline"}">${esc(p.name)}</span>`).join("")}</div>
    </section>`;
  }

  function questionBody(q, rv) {
    if (q.type === "qcm") {
      return `<div class="choices tv">${q.choices.map((c, i) => `
        <div class="choice c${i} ${rv ? (rv.answer === i ? "correct" : "wrong") : ""}"><b>${LETTERS[i]}</b>${esc(c)}</div>`).join("")}</div>`;
    }
    if (q.type === "vf") {
      return `<div class="choices tv two">
        <div class="choice vrai ${rv ? (rv.answer === true ? "correct" : "wrong") : ""}">👍 Vrai</div>
        <div class="choice faux ${rv ? (rv.answer === false ? "correct" : "wrong") : ""}">👎 Faux</div></div>`;
    }
    if (q.type === "estimate") {
      return rv ? `<div class="estimate-answer">${esc(rv.answerText)}</div>`
        : `<p class="big-text center">✍️ Tapez votre estimation sur votre téléphone${q.unit ? ` (en ${esc(q.unit)})` : ""}</p>`;
    }
    if (q.type === "map") return `<div id="tvmap" class="map-box tv"></div>`;
    return "";
  }

  function renderVote(fsBtn) {
    const st = S();
    const q = game.questions[st.index];
    const vote = game.vote?.index === st.index ? game.vote : null;
    root().innerHTML = `<section class="screen tv-q">${fsBtn}
      <div class="qhead"><span>Mot ${st.index + 1} / ${game.questions.length} · 🗳️ Votez pour la ${q.type === "invent" ? "meilleure" : "vraie"} définition</span>
        <span class="timer huge-timer" data-timer></span></div>
      <div class="timerbar"><div data-timerbar></div></div>
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause — prenez le temps de réfléchir</div>
      <p class="question tv dico-word">${esc(q.q)}</p>
      <ol class="tv-defs">${(vote?.options || []).map((o) => `<li>${esc(o.text)}</li>`).join("")}</ol>
      <div id="answered"></div>
    </section>`;
  }

  function renderDicoReveal(fsBtn, q, rv) {
    const st = S();
    const name = (id) => esc(game.players?.[id]?.name || "?");
    // Firebase ne stocke pas les listes vides : on les reconstitue
    const invent = q.type === "invent";
    const best = Math.max(0, ...(rv.options || []).map((o) => (o.voters || []).length));
    const opts = (rv.options || []).map((o) => ({ ...o, owners: o.owners || [], voters: o.voters || [] })).sort((a, b) => (b.real - a.real) || (b.voters.length - a.voters.length));
    root().innerHTML = `<section class="screen tv-q reveal">${fsBtn}
      <div class="qhead"><span>Mot ${st.index + 1} / ${game.questions.length} · Résultats</span></div>
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause</div>
      <p class="question tv dico-word">${esc(q.q)}</p>
      <div class="tv-results">${opts.map((o) => `
        <div class="tv-res ${o.real || (invent && best > 0 && o.voters.length === best) ? "real" : ""}">
          <div class="tv-res-text">${o.real ? "✅ " : invent && best > 0 && o.voters.length === best ? "🏆 " : ""}${esc(o.text)}</div>
          <div class="tv-res-meta">${o.real ? "La vraie définition" : (invent ? `${o.voters.length} vote${o.voters.length > 1 ? "s" : ""} · ` : "") + "Inventée par " + o.owners.map(name).join(", ")}
            · ${o.voters.length ? "🗳️ " + o.voters.map(name).join(", ") : "aucun vote"}</div>
        </div>`).join("")}</div>
      ${rv.knew?.length ? `<p class="big-text center">🤓 ${rv.knew.map(name).join(", ")} connaissai${rv.knew.length > 1 ? "ent" : "t"} ce mot !</p>` : ""}
    </section>`;
  }


  // ───────────── Undercover de Noël ─────────────
  function renderUC(fsBtn) {
    const st = S(); const uc = game.uc || {};
    const name = (id) => esc(game.players?.[id]?.name || "?");
    const order = (uc.order || []).filter((id) => game.players?.[id]);
    const c = uc.counts || {};
    const roles = `<p class="tv-roles">🧝 ${c.civil || 0} Lutin${c.civil > 1 ? "s" : ""} · 🎅 ${c.under || 0} Père${c.under > 1 ? "s" : ""} Noël${c.white ? ` · 🧹 ${c.white} Père Fouettard` : ""}</p>`;
    const orderList = `<ol class="tv-order">${order.map((id) => `<li class="${uc.alive?.[id] ? "" : "dead"}">${name(id)}</li>`).join("")}</ol>`;
    const head = (t) => `<div class="qhead"><span>🕵️ Undercover de Noël · Manche ${st.index + 1} / ${game.questions.length} · ${t}</span>
      ${st.phase === "vote" ? `<span class="timer huge-timer" data-timer></span>` : ""}</div>
      ${st.phase === "vote" ? `<div class="timerbar"><div data-timerbar></div></div>` : ""}
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause</div>`;
    let body = "";
    if (st.phase === "uc-talk") {
      body = `${head("🗣️ Tour d'indices")}
        ${uc.note === "novote" ? `<div class="banner">Personne n'a voté : nouveau tour d'indices !</div>` : ""}
        <p class="uc-big">Chacun dit un indice, dans l'ordre !</p>
        ${orderList}${roles}
        <p class="big-text center">Regardez votre mot sur votre téléphone… sans le montrer 🤫</p>`;
    } else if (st.phase === "vote") {
      const cands = (uc.candidates?.length ? uc.candidates : order.filter((id) => uc.alive?.[id]));
      body = `${head("🗳️ Vote")}
        <p class="uc-big">${uc.candidates ? "Égalité ! Second vote" : "Qui est l'imposteur ?"}</p>
        <div class="chips big" style="justify-content:center">${cands.filter((id) => game.players?.[id]).map((id) => `<span class="chip">${name(id)}</span>`).join("")}</div>
        <div id="answered"></div>${roles}`;
    } else if (st.phase === "uc-elim" || st.phase === "uc-white") {
      const e = uc.elim;
      body = `${head("Élimination")}
        <div class="huge-emoji center">${e ? ROLES[e.role].emoji : "❌"}</div>
        <p class="uc-big">${e ? name(e.pid) : "?"} est éliminé·e !</p>
        <p class="big-text center">C'était ${e?.role === "civil" ? "un" : "le"} <b>${e ? ROLES[e.role].name : "?"}</b></p>
        ${st.phase === "uc-white" ? `<p class="big-text center">🧹 Le Père Fouettard a une dernière chance : deviner le mot des Lutins…</p>` : ""}
        ${st.phase === "uc-elim" && uc.guessResult && e?.role === "white" ? `<p class="big-text center">Il a proposé « ${esc(uc.guessResult.text)} »… raté ! 🎉</p>` : ""}
        ${orderList}`;
    } else if (st.phase === "reveal") {
      const res = uc.result || {};
      const W = { civil: "🧝 Les Lutins gagnent !", impostors: "🎅 Les imposteurs gagnent !", white: "🧹 Le Père Fouettard a deviné le mot !" };
      const ids = Object.keys(res.roles || {}).filter((id) => game.players?.[id]);
      body = `${head("Fin de manche")}
        <p class="uc-big">${W[res.winner] || ""}</p>
        ${res.winner === "white" && uc.guessResult ? `<p class="big-text center">Il a trouvé : « ${esc(uc.guessResult.text)} »</p>` : ""}
        <p class="big-text center">🧝 Mot des Lutins : <b>${esc(res.civilWord || "")}</b> · 🎅 Mot du Père Noël : <b>${esc(res.underWord || "")}</b></p>
        <div class="uc-roles-grid">${ids.map((id) => `<span>${ROLES[res.roles[id]].emoji} ${name(id)} <b>+${res.points?.[id] || 0}</b></span>`).join("")}</div>`;
    }
    root().innerHTML = `<section class="screen tv-q">${fsBtn}${body}</section>`;
  }

  function renderQuestion(fsBtn) {
    const st = S();
    const q = game.questions[st.index];
    if (q.type === "dico" || q.type === "invent") {
      const invent = q.type === "invent";
      root().innerHTML = `<section class="screen tv-q">${fsBtn}
        <div class="qhead"><span>Mot ${st.index + 1} / ${game.questions.length} · ✍️ Écriture</span>
          <span class="timer huge-timer" data-timer></span></div>
        <div class="timerbar"><div data-timerbar></div></div>
        <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause — prenez le temps de réfléchir</div>
        <p class="big-text center">${invent ? "Ce mot n'existe pas… pour l'instant !" : "Que veut dire ce mot ?"}</p>
        <p class="dico-huge">${esc(q.q)}</p>
        <p class="big-text center">✍️ ${invent ? "Inventez-lui la définition la plus drôle (20 mots max)…" : "Inventez une définition crédible sur votre téléphone…"}</p>
        <div id="answered"></div>
      </section>`;
      return;
    }
    root().innerHTML = `<section class="screen tv-q">${fsBtn}
      <div class="qhead"><span>Question ${st.index + 1} / ${game.questions.length} · ${esc(THEMES[q.theme] || (q.theme === "geo" ? "🌍 Géo-défi" : ""))} · ${TYPE_LABEL[q.type]}</span>
        <span class="timer huge-timer" data-timer></span></div>
      <div class="timerbar"><div data-timerbar></div></div>
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause — prenez le temps de réfléchir</div>
      ${q.flag ? `<img class="flag tv" src="${flagUrl(q.flag)}" alt="">` : ""}
      <p class="question tv">${esc(q.q)}</p>
      ${questionBody(q, null)}
      <div id="answered"></div>
    </section>`;
    if (q.type === "map") createMap(document.getElementById("tvmap"), { view: ZONE_VIEW[game.meta?.zone] || null }).catch(() => {});
  }

  function renderReveal(fsBtn) {
    const st = S();
    const q = game.questions[st.index];
    const rv = game.reveal;
    if (!rv || rv.index !== st.index) { root().innerHTML = `<section class="screen center"><h1>…</h1></section>`; return; }
    if (q.type === "dico" || q.type === "invent") return renderDicoReveal(fsBtn, q, rv);
    const results = Object.entries(rv.results || {})
      .map(([id, r]) => ({ id, ...r, name: game.players?.[id]?.name || "?" }))
      .sort((a, b) => b.points - a.points);

    let extra = "";
    if (q.type === "estimate") {
      extra = `<ol class="ranking">${results.map((r) => `<li><span>${esc(r.name)} : ${esc(playerAnswerText(q, r.v))}</span><b>+${r.points}</b></li>`).join("")}</ol>`;
    } else if (q.type === "map") {
      extra = `<ol class="ranking">${results.map((r) => `<li><span><i class="pin" style="background:${colorOf(r.id)}"></i>${esc(r.name)} · ${r.inside ? "🎯 dans le pays" : `${r.km} km`}</span><b>+${r.points}</b></li>`).join("")}</ol>`;
    } else {
      extra = `<div class="chips big">${results.map((r) => `<span class="chip ${r.correct ? "done" : "offline"}">${r.correct ? "✅" : "❌"} ${esc(r.name)} <b>+${r.points}</b></span>`).join("")}</div>`;
    }

    root().innerHTML = `<section class="screen tv-q reveal">${fsBtn}
      <div class="qhead"><span>Question ${st.index + 1} / ${game.questions.length} · Réponse</span></div>
      <div id="pause-banner" class="banner" ${st.paused ? "" : "hidden"}>⏸️ Pause</div>
      ${q.flag ? `<img class="flag tv small" src="${flagUrl(q.flag)}" alt="">` : ""}
      <p class="question tv">${esc(q.q)}</p>
      ${q.type === "map" ? `<p class="solution big-text">✅ ${esc(rv.answerText)}</p>` : ""}
      ${questionBody(q, rv)}
      ${rv.info ? `<p class="info big-text">💡 ${esc(rv.info)}</p>` : ""}
      ${extra}
    </section>`;

    if (q.type === "map") {
      createMap(document.getElementById("tvmap")).then((m) => {
        const target = rv.answer;
        const pins = results.map((r) => ({ lat: r.v.lat, lon: r.v.lon, label: r.name, color: colorOf(r.id) }));
        m.highlight(target.country);
        m.setMarkers([...pins, { lat: target.lat, lon: target.lon, kind: "target" }]);
        m.fitTo([...pins, target]);
      }).catch(() => {});
    }
  }

  function renderScores(fsBtn, final) {
    const list = sortedPlayers(game);
    const max = Math.max(1, ...list.map((p) => p.score));
    const podium = final ? `<div class="podium">${[1, 0, 2].map((i) => list[i] ? `
      <div class="step s${i + 1}"><div class="pname">${esc(list[i].name)}</div>
        <div class="block">${["🥇", "🥈", "🥉"][i]}<br>${list[i].score}</div></div>` : "").join("")}</div>` : "";
    root().innerHTML = `<section class="screen tv-scores">${fsBtn}
      <h1 class="huge">${final ? "🏆 Podium final 🏆" : "📊 Classement"}</h1>
      ${podium}
      <div class="bars">${list.map((p, i) => `<div class="bar-row">
        <span class="bar-name">${i + 1}. ${esc(p.name)}</span>
        <span class="bar"><span style="width:${(p.score / max) * 100}%"></span></span>
        <b>${p.score}</b></div>`).join("")}</div>
      ${final ? `<p class="big-text center">Joyeux Noël à toutes et à tous ! 🎁</p>` : ""}
    </section>`;
  }
}
