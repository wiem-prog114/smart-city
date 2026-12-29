import type { Ecriture } from "../direct/flux";
import { decimal } from "../format";
import { projeter, type Point, type Vue } from "./projection";
import { couleur, GRAINS_PAR_MICROGRAMME, niveauPm, ouvrir } from "./rendu";

/** Ce qui se voit quelques secondes à l'endroit d'une écriture. */
export interface Onde extends Point {
  t: number;
  duree: number;
  jeton: string;
  texte: string | null;
  /** Grains qui tombent : le relevé, à la même échelle que les nuages. */
  grains: number;
}

export function ondes(e: Ecriture, t: number): Onde[] {
  if (e.table !== "mesure" && e.table !== "capteur") return [];
  return e.lignes.map((l) => {
    const lieu = projeter(Number(l.longitude), Number(l.latitude));
    if (e.table === "capteur") return { ...lieu, t, duree: 5000, jeton: "--choix", texte: String(l.statut), grains: 0 };
    const air = l.grandeur === "PM2.5";
    const v = Number(l.valeur);
    return air
      ? { ...lieu, t, duree: 2800, jeton: `--pm-${niveauPm(v)}`, texte: decimal(v), grains: Math.round(v * GRAINS_PAR_MICROGRAMME) }
      : { ...lieu, t, duree: 1500, jeton: "--serie-1", texte: null, grains: 0 };
  });
}

export function dessinerDirect(canvas: HTMLCanvasElement, l: number, h: number, vue: Vue, trajets: Point[][], actives: Onde[], t: number) {
  const ctx = ouvrir(canvas, l, h);
  const px = (p: Point) => [l / 2 + (p.x - vue.x) * vue.k, h / 2 + (p.y - vue.y) * vue.k] as const;

  // Traînées : plus le passage est ancien, plus il s'efface.
  ctx.strokeStyle = couleur("--serie-1");
  ctx.lineCap = "round";
  ctx.lineWidth = 3;
  for (const trajet of trajets)
    for (let i = 1; i < trajet.length; i++) {
      ctx.globalAlpha = 0.75 * (i / trajet.length) ** 1.5;
      ctx.beginPath();
      ctx.moveTo(...px(trajet[i - 1]!));
      ctx.lineTo(...px(trajet[i]!));
      ctx.stroke();
    }

  ctx.font = `620 13px "Archivo Variable", system-ui, sans-serif`;
  ctx.textAlign = "center";
  for (const o of actives) {
    const p = (t - o.t) / o.duree;
    const [x, y] = px(o);
    if (p < 0 || x < -120 || x > l + 120 || y < -120 || y > h + 120) continue;
    const teinte = couleur(o.jeton);
    ctx.fillStyle = teinte;
    // Les grains du relevé convergent vers le capteur pendant la première moitié.
    const chute = Math.min(1, p * 2);
    if (chute < 1)
      for (let i = 0; i < o.grains; i++) {
        const angle = i * 2.39996;
        const r = (1 - chute) ** 2 * (30 + 60 * Math.sqrt(i / o.grains));
        ctx.globalAlpha = 0.85 * Math.min(1, p * 8);
        ctx.fillRect(x + Math.cos(angle) * r, y - (1 - chute) * 46 + Math.sin(angle) * r, 2, 2);
      }
    // L'onde part à l'impact.
    const onde = o.grains ? (p - 0.4) / 0.6 : p;
    if (onde > 0) {
      const large = o.grains ? 44 : o.texte ? 36 : 16;
      ctx.strokeStyle = teinte;
      for (const retard of o.texte ? [0, 0.18] : [0]) {
        const q = (onde - retard) / (1 - retard);
        if (q <= 0) continue;
        ctx.globalAlpha = (1 - q) ** 1.5;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, 4 + large * (1 - (1 - q) ** 3), 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.globalAlpha = 1 - onde;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 2 * Math.PI);
      ctx.fill();
    }
    if (o.texte && onde > 0) {
      ctx.globalAlpha = Math.min(1, onde * 10, (1 - onde) * 4);
      const haut = y - 16 - 8 * onde;
      const w = ctx.measureText(o.texte).width + 12;
      ctx.fillStyle = couleur("--page");
      ctx.beginPath();
      ctx.roundRect(x - w / 2, haut - 14, w, 19, 4);
      ctx.fill();
      ctx.fillStyle = couleur("--encre");
      ctx.fillText(o.texte, x, haut);
    }
  }
  ctx.globalAlpha = 1;
}
