import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";
import * as topojson from "https://cdn.jsdelivr.net/npm/topojson-client@3/+esm";

const ATLAS_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";
const W = 960, H = 500;

let worldPromise;
export function loadWorld() {
  worldPromise ??= fetch(ATLAS_URL).then((r) => r.json()).then((t) => ({
    countries: topojson.feature(t, t.objects.countries).features,
    borders: topojson.mesh(t, t.objects.countries, (a, b) => a !== b),
  }));
  return worldPromise;
}

// Fonctions géo synchrones (le monde doit être chargé) pour le calcul des points
export function makeGeo(world) {
  return {
    inCountry(name, lon, lat) {
      const f = world.countries.find((c) => c.properties.name === name);
      return f ? d3.geoContains(f, [lon, lat]) : false;
    },
    // distance (km) entre un point et la frontière la plus proche d'un pays
    distanceToCountryKm(name, lon, lat) {
      const f = world.countries.find((c) => c.properties.name === name);
      if (!f) return null;
      const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      let best = Infinity;
      for (const p of polys) for (const ring of p) for (const pt of ring) best = Math.min(best, d3.geoDistance(pt, [lon, lat]));
      return best * 6371;
    },
    distanceKm(a, b) {
      return d3.geoDistance([a.lon, a.lat], [b.lon, b.lat]) * 6371;
    },
  };
}

/**
 * Crée une carte du monde dans `el`.
 * interactive : zoom/déplacement + toucher pour placer un repère (onPick({lat, lon})).
 */
export async function createMap(el, { interactive = false, onPick, view = null } = {}) {
  const world = await loadWorld();
  const projection = d3.geoNaturalEarth1().fitExtent([[4, 4], [W - 4, H - 4]], { type: "Sphere" });
  const path = d3.geoPath(projection);

  el.innerHTML = "";
  const svg = d3.select(el).append("svg")
    .attr("viewBox", `0 0 ${W} ${H}`)
    .attr("class", "worldmap" + (interactive ? " interactive" : ""));
  const g = svg.append("g");
  g.append("path").datum({ type: "Sphere" }).attr("class", "ocean").attr("d", path);
  g.append("path").datum(d3.geoGraticule10()).attr("class", "graticule").attr("d", path);
  const land = g.append("g").selectAll("path").data(world.countries).join("path")
    .attr("class", "land").attr("d", path);
  g.append("path").datum(world.borders).attr("class", "border").attr("d", path);
  const mg = g.append("g").attr("class", "markers");

  let k = 1;
  let markers = [];

  function draw() {
    mg.selectAll("*").remove();
    for (const m of markers) {
      const p = projection([m.lon, m.lat]);
      if (!p) continue;
      const grp = mg.append("g").attr("transform", `translate(${p[0]},${p[1]})`);
      if (m.kind === "target") {
        grp.append("path").attr("class", "m-target")
          .attr("d", d3.symbol(d3.symbolStar, 420 / (k * k))());
      } else {
        grp.append("circle").attr("r", 7 / k).attr("class", "m-pin")
          .attr("fill", m.color || "#e63946").attr("stroke-width", 2 / k);
      }
      if (m.label) {
        grp.append("text").attr("class", "m-label").attr("y", -11 / k)
          .attr("font-size", 15 / k).attr("stroke-width", 3 / k).text(m.label);
      }
    }
  }

  // Cadrage initial sur une zone : view = [[lonOuest, latSud], [lonEst, latNord]]
  function viewTransform(v) {
    const pts = [[v[0][0], v[0][1]], [v[1][0], v[1][1]], [v[0][0], v[1][1]], [v[1][0], v[0][1]], [(v[0][0] + v[1][0]) / 2, v[1][1]], [(v[0][0] + v[1][0]) / 2, v[0][1]]]
      .map((p) => projection(p)).filter(Boolean);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const kk = Math.max(1, Math.min(8, 0.95 / Math.max((x1 - x0) / W, (y1 - y0) / H)));
    const tx = Math.min(0, Math.max(W - W * kk, W / 2 - ((x0 + x1) / 2) * kk));
    const ty = Math.min(0, Math.max(H - H * kk, H / 2 - ((y0 + y1) / 2) * kk));
    return { k: kk, tx, ty };
  }

  let zoom = null;
  if (interactive) {
    zoom = d3.zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [W, H]])
      .on("zoom", (e) => { g.attr("transform", e.transform); k = e.transform.k; draw(); });
    svg.call(zoom).on("dblclick.zoom", null);
    if (view) { const t = viewTransform(view); svg.call(zoom.transform, d3.zoomIdentity.translate(t.tx, t.ty).scale(t.k)); }
    svg.on("click", (e) => {
      const [x, y] = d3.pointer(e, g.node());
      const ll = projection.invert([x, y]);
      if (!ll || !Number.isFinite(ll[0]) || Math.abs(ll[0]) > 180 || Math.abs(ll[1]) > 90) return;
      const back = projection(ll);
      if (!back || Math.hypot(back[0] - x, back[1] - y) > 1) return; // clic hors du globe
      onPick?.({ lon: +ll[0].toFixed(3), lat: +ll[1].toFixed(3) });
    });
  }

  if (!interactive && view) { const t = viewTransform(view); k = t.k; g.attr("transform", `translate(${t.tx},${t.ty}) scale(${t.k})`); draw(); }

  return {
    // Adapte le zoom à la taille réelle de la carte (plein écran, portrait/paysage) : la carte remplit tout l'espace
    fitContainer() {
      if (!zoom) return;
      const r = svg.node().getBoundingClientRect();
      if (!r.width || !r.height) return;
      const s = Math.min(r.width / W, r.height / H);
      const vw = r.width / s, vh = r.height / s;
      const kmin = Math.max(vw / W, vh / H);
      zoom.extent([[(W - vw) / 2, (H - vh) / 2], [(W + vw) / 2, (H + vh) / 2]]).scaleExtent([kmin, 12 * kmin]);
      const cur = d3.zoomTransform(svg.node());
      svg.call(zoom.scaleTo, Math.max(cur.k, kmin));
    },
    setMarkers(list) { markers = list || []; draw(); },
    highlight(name) { land.classed("hl", (d) => d.properties.name === name); },
    // Zoom automatique pour cadrer une liste de points {lat, lon}
    fitTo(points) {
      const pts = points.map((p) => projection([p.lon, p.lat])).filter(Boolean);
      if (!pts.length) return;
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const dx = Math.max(x1 - x0, 160), dy = Math.max(y1 - y0, 90);
      k = Math.max(1, Math.min(6, 0.8 / Math.max(dx / W, dy / H)));
      const tx = Math.min(0, Math.max(W - W * k, W / 2 - cx * k));
      const ty = Math.min(0, Math.max(H - H * k, H / 2 - cy * k));
      g.transition().duration(900).attr("transform", `translate(${tx},${ty}) scale(${k})`);
      draw();
    },
  };
}
