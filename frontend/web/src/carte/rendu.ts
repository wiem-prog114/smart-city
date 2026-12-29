import type { Point, Vue } from "./projection";

export interface Fond {
  source: string;
  couches: Record<string, string>;
}
export type Traces = Record<string, Path2D>;

export const preparer = (fond: Fond): Traces =>
  Object.fromEntries(Object.entries(fond.couches).map(([nom, d]) => [nom, new Path2D(d)]));

/** Ajuste la taille du canvas à son cadre et place l'origine en unités de la ville (mètres). */
export function ouvrir(canvas: HTMLCanvasElement, largeur: number, hauteur: number, vue?: Vue) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(largeur * dpr) || canvas.height !== Math.round(hauteur * dpr)) {
    canvas.width = Math.round(largeur * dpr);
    canvas.height = Math.round(hauteur * dpr);
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (vue) {
    const k = vue.k * dpr;
    ctx.setTransform(k, 0, 0, k, (largeur / 2) * dpr - vue.x * k, (hauteur / 2) * dpr - vue.y * k);
  } else ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

export const couleur = (nom: string) => getComputedStyle(document.documentElement).getPropertyValue(nom).trim();

/** Largeur d'un trait : réelle en mètres, mais jamais sous `min` pixels. */
const epaisseur = (metres: number, min: number, k: number) => Math.max(metres, min / k);

export function dessinerFond(canvas: HTMLCanvasElement, l: number, h: number, vue: Vue, t: Traces) {
  const ctx = ouvrir(canvas, l, h, vue);
  const remplir = (nom: string, jeton: string) => {
    ctx.fillStyle = couleur(jeton);
    if (t[nom]) ctx.fill(t[nom], "evenodd");
  };
  const tracer = (nom: string, jeton: string, metres: number, min: number) => {
    ctx.strokeStyle = couleur(jeton);
    ctx.lineWidth = epaisseur(metres, min, vue.k);
    if (t[nom]) ctx.stroke(t[nom]);
  };
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.fillStyle = couleur("--terre");
  ctx.fillRect(-60000, -60000, 120000, 120000);
  remplir("mer", "--mer");
  // Le golfe continue au-delà du cadre du fichier.
  ctx.fillStyle = couleur("--mer");
  ctx.fillRect(9270, -60000, 60000, 66650);
  ctx.fillRect(-1800, -60000, 60000, 60000 - 8860);
  remplir("vert", "--vert");
  remplir("plages", "--plage");
  remplir("eaux", "--mer");
  tracer("oueds", "--mer", 8, 1);
  tracer("routes", "--rue", 9, 0.7);
  tracer("axes", "--axe", 16, 1.3);
  tracer("rail", "--rail", 5, 0.8);
}

/** Rues résidentielles, sur leur propre canvas : trop nombreuses pour chaque image d'un vol. */
export function dessinerRues(canvas: HTMLCanvasElement, l: number, h: number, vue: Vue, t: Traces) {
  const ctx = ouvrir(canvas, l, h, vue);
  ctx.strokeStyle = couleur("--rue");
  ctx.lineWidth = epaisseur(6, 0.45, vue.k);
  if (t.rues) ctx.stroke(t.rues);
}

// --- Grains : 1 grain = 0,1 µg/m³ de PM2.5 moyen -------------------------------

export const GRAINS_PAR_MICROGRAMME = 10;

export interface Nuage extends Point {
  zone: string;
  valeur: number;
  /** Par grain : angle, distance (écarts-types), phase, vitesse, taille. */
  grains: Float32Array;
}

/** Tirage reproductible : le même capteur dessine toujours le même nuage. */
function aleatoire(graine: string) {
  let s = 2166136261;
  for (const c of graine) s = Math.imul(s ^ c.charCodeAt(0), 16777619);
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function semer(id: string, zone: string, position: Point, valeur: number): Nuage {
  const tirer = aleatoire(id);
  const n = Math.round(valeur * GRAINS_PAR_MICROGRAMME);
  const grains = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) {
    grains[i * 5] = tirer() * 2 * Math.PI;
    grains[i * 5 + 1] = Math.sqrt(-2 * Math.log(1 - tirer() * 0.99));
    grains[i * 5 + 2] = tirer() * 2 * Math.PI;
    grains[i * 5 + 3] = 0.25 + tirer() * 0.5;
    grains[i * 5 + 4] = 1.3 + tirer() * 1.1;
  }
  return { x: position.x, y: position.y, zone, valeur, grains };
}

/** Position d'une teneur sur la rampe --pm-0 … --pm-3 (0 à 45 µg/m³). */
export const niveauPm = (valeur: number) => Math.min(3, Math.max(0, Math.floor(valeur / 10)));

export function dessinerGrains(
  canvas: HTMLCanvasElement,
  l: number,
  h: number,
  vue: Vue,
  nuages: Nuage[],
  secondes: number,
  arrivee: number,
  /** Zone survolée : les autres nuages s'effacent. */
  survol: string | null,
) {
  const ctx = ouvrir(canvas, l, h);
  const ecart = Math.min(46, Math.max(24, l * 0.034));
  // À l'ouverture, les grains viennent du large et se posent sur leurs capteurs.
  const reste = (1 - arrivee) ** 3;
  for (const n of nuages) {
    const x0 = l / 2 + (n.x - vue.x) * vue.k;
    const y0 = h / 2 + (n.y - vue.y) * vue.k;
    if (x0 < -300 || x0 > l + 300 || y0 < -300 || y0 > h + 300) continue;
    ctx.fillStyle = couleur(`--pm-${niveauPm(n.valeur)}`);
    ctx.globalAlpha = (survol && survol !== n.zone ? 0.18 : 0.8) * Math.min(1, arrivee * 3);
    const g = n.grains;
    for (let i = 0; i < g.length; i += 5) {
      const r = g[i + 1]! * ecart * (1 + reste * 3);
      const derive = secondes * g[i + 3]! + g[i + 2]!;
      const x = x0 + Math.cos(g[i]!) * r + Math.sin(derive) * 4 + reste * (260 + 200 * g[i + 3]!);
      const y = y0 + Math.sin(g[i]!) * r + Math.cos(derive * 0.8) * 4 - reste * 180;
      ctx.fillRect(x, y, g[i + 4]!, g[i + 4]!);
    }
  }
  ctx.globalAlpha = 1;
}

// --- Carte thermique ---------------------------------------------------------------

/** Rampe garance de 0 à 45 µg/m³, lue dans les jetons du thème. */
function rampe(): Uint8ClampedArray {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  [0, 1, 2, 3].forEach((i) => g.addColorStop(i / 3, couleur(`--pm-${i}`)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
}

/**
 * Chaque point prend la moyenne des capteurs voisins, pondérée par la distance ; sa
 * couleur donne la valeur et son opacité la proximité d'un capteur. Loin de tout
 * capteur, rien n'est colorié : la carte n'invente pas de mesure.
 */
export function dessinerChaleur(canvas: HTMLCanvasElement, l: number, h: number, vue: Vue, nuages: Nuage[]) {
  const PAS = 5;
  const w = Math.ceil(l / PAS);
  const m = Math.ceil(h / PAS);
  const portee = Math.min(80, Math.max(48, l * 0.06)) / PAS;
  const points = nuages.map((n) => ({
    x: (l / 2 + (n.x - vue.x) * vue.k) / PAS,
    y: (h / 2 + (n.y - vue.y) * vue.k) / PAS,
    v: n.valeur,
  }));
  const teintes = rampe();
  const petit = document.createElement("canvas");
  petit.width = w;
  petit.height = m;
  const ctxPetit = petit.getContext("2d")!;
  const image = ctxPetit.createImageData(w, m);
  for (let y = 0; y < m; y++) {
    for (let x = 0; x < w; x++) {
      let poids = 0;
      let somme = 0;
      for (const p of points) {
        const d = ((x - p.x) ** 2 + (y - p.y) ** 2) / (portee * portee);
        if (d > 6) continue;
        const g = Math.exp(-d * 1.6);
        poids += g;
        somme += g * p.v;
      }
      if (poids < 0.01) continue;
      const t = Math.min(255, Math.round((somme / poids / 45) * 255)) * 4;
      const i = (y * w + x) * 4;
      image.data[i] = teintes[t]!;
      image.data[i + 1] = teintes[t + 1]!;
      image.data[i + 2] = teintes[t + 2]!;
      // Plus on est près des capteurs, plus la teinte est dense.
      image.data[i + 3] = 235 * (1 - Math.exp(-0.75 * poids));
    }
  }
  ctxPetit.putImageData(image, 0, 0);
  const ctx = ouvrir(canvas, l, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(petit, 0, 0, w * PAS, m * PAS);
}
