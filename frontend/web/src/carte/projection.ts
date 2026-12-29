/** Projection locale en mètres, identique à celle de outils/fond_de_carte.py. */
const LON0 = 10.637;
const LAT0 = 35.825;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110950;

export interface Point {
  x: number;
  y: number;
}
/** Point de la ville au centre du cadre, et échelle en pixels par mètre. */
export interface Vue extends Point {
  k: number;
}

export const projeter = (longitude: number, latitude: number): Point => ({
  x: (longitude - LON0) * KX,
  y: -(latitude - LAT0) * KY,
});

export const ECHELLE_MIN = 0.026;
export const ECHELLE_MAX = 1.2;
/** Au-delà, les étiquettes des capteurs d'une même zone tiennent côte à côte. */
export const ECHELLE_CAPTEURS = 0.6;

const borner = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const limiter = (v: Vue): Vue => ({
  x: borner(v.x, -8000, 6000),
  y: borner(v.y, -13500, 5500),
  k: borner(v.k, ECHELLE_MIN, ECHELLE_MAX),
});

/** Vue qui contient tous les points, avec une marge en pixels. */
export function cadrer(points: Point[], largeur: number, hauteur: number, marge: number, kMax: number): Vue {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(
    kMax,
    Math.max(40, largeur - 2 * marge) / Math.max(1, x1 - x0),
    Math.max(40, hauteur - 2 * marge) / Math.max(1, y1 - y0),
  );
  return limiter({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, k });
}

/**
 * Trajectoire entre deux vues : l'échelle varie de façon géométrique, le centre suit.
 * Entre deux points éloignés vus de près, la carte prend du recul puis redescend,
 * pour que l'on voie le chemin parcouru.
 */
export function interpoler(a: Vue, b: Vue, t: number, largeur: number): Vue {
  const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
  const distance = Math.hypot(b.x - a.x, b.y - a.y) * Math.min(a.k, b.k);
  if (distance > largeur) {
    const recul = Math.log(distance / largeur) * Math.sin(Math.PI * e);
    return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, k: a.k * (b.k / a.k) ** e * Math.exp(-recul) };
  }
  const k = a.k * (b.k / a.k) ** e;
  // À échelle variable, un centre interpolé linéairement ferait un détour.
  const p = Math.abs(b.k - a.k) < 1e-6 ? e : (1 / a.k - 1 / k) / (1 / a.k - 1 / b.k);
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, k };
}
