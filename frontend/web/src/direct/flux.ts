import { type Point, projeter } from "../carte/projection";
import { decimal, kgCo2, numeroCapteur, pm25, tnd, typographier } from "../format";

/** Une écriture validée par PostgreSQL, telle que l'envoie direct.signaler() (simulateur/direct.sql). */
export interface Ecriture {
  table: "mesure" | "position" | "trajet" | "capteur" | "intervention" | "rejet" | "instantane";
  operation: string;
  nombre: number;
  lignes: Record<string, any>[];
  /** « instantane » seulement : zones par code, puis [capteur, code de zone, grandeur, valeur]. */
  zones?: Record<string, string>;
  valeurs?: [string, string, string, number][];
}
/** Valeur du moment d'un capteur ou d'une zone, et la précédente. Montrée toutes les 3 s, jamais enregistrée. */
export interface Instant {
  valeur: number;
  avant: number;
}
export interface InstantCapteur extends Instant {
  capteur: string;
  zone: string;
  grandeur: string;
}
export interface Releve {
  capteur: string;
  zone: string;
  /** Millisecondes. */
  t: number;
  valeur: number;
}
interface Fixe extends Point {
  t: number;
}
export interface Nouvelle {
  id: number;
  t: number;
  genre: "refus" | "panne" | "fait";
  texte: string;
}
export type Liaison = "ouverture" | "ouverte" | "rompue";

export const FENETRE_MS = 5 * 60_000;
const TRACE_MS = 240_000;
/** Les positions tombent toutes les 2 s : la carte les joue avec ce retard, pour glisser de l'une à l'autre. */
const RETARD_MS = 2300;
const NOUVELLES_MAX = 30;

/** Dit en une phrase ce qui vient d'être écrit ; null pour ce qui se voit ailleurs. */
export function raconter(e: Ecriture, l: Record<string, any>): Pick<Nouvelle, "genre" | "texte"> | null {
  const capteur = l.capteur ? `capteur ${numeroCapteur(l.capteur)}` : "capteur";
  const lieu = l.zone ? `, ${l.zone}` : "";
  if (e.table === "rejet")
    return {
      genre: "refus",
      texte: typographier(l.par === "ETL"
        ? `L’ETL refuse un relevé du ${capteur}${lieu}\u00a0: ${l.raison}.`
        : `PostgreSQL refuse une écriture\u00a0: ${l.raison}.`),
    };
  if (e.table === "trajet")
    return { genre: "fait", texte: `${l.plaque} a relié ${l.origine} à ${l.destination} en ${l.duree_min}\u00a0min\u00a0: ${kgCo2(l.economie_co2_kg)} de CO₂ évités.` };
  if (e.table === "capteur") {
    if (e.operation === "insert") return { genre: "fait", texte: `Nouvelle sonde installée\u00a0: ${capteur}${lieu}.` };
    if (l.statut === "actif") return { genre: "fait", texte: `Le ${capteur}${lieu} émet de nouveau.` };
    if (l.statut === "hors service") return { genre: "panne", texte: `Le ${capteur}${lieu} est hors service.` };
    return null; // la mise en maintenance est dite par l'intervention
  }
  if (e.table === "intervention") {
    if (e.operation === "update" && l.statut_ia === "en attente") return null; // rien de décidé
    if (e.operation === "update") return { genre: "fait", texte: `Proposition de l’IA ${l.statut_ia} pour le ${capteur}${lieu}.` };
    return l.nature === "prédictive"
      ? { genre: "fait", texte: `Intervention prédictive proposée sur le ${capteur}${lieu}\u00a0: ${tnd(l.economie)} d’économie estimée.` }
      : { genre: "panne", texte: `Une équipe répare le ${capteur}${lieu}, ${l.duree_min}\u00a0min prévues.` };
  }
  return null;
}

/**
 * Le flux du serveur, hors de React : la carte l'anime image par image, les blocs
 * se redessinent quand `version` change.
 */
export class Flux {
  liaison: Liaison = "ouverture";
  version = 0;
  releves: Releve[] = [];
  nouvelles: Nouvelle[] = [];
  compte = { releves: 0, refusEtl: 0, refusBase: 0, ecritures: 0, deplacements: 0 };
  instants: InstantCapteur[] = [];
  /** Nombre de valeurs du moment reçues : relance l'éclat à chaque arrivée. */
  tour = 0;
  dernier: (Releve & { affichage: string }) | null = null;
  /** Du capteur à la page, en ms, mesuré sur la dernière écriture. */
  delai: number | null = null;

  /** Des écritures ont pu échapper à la page : elle doit relire les vues. */
  surReprise = () => {};

  private lieux = new Map<string, { longitude: number; latitude: number; instant: string }>();
  private traces = new Map<string, Fixe[]>();
  private decalage = Infinity;
  private abonnes = new Set<() => void>();
  private temoins = new Set<(e: Ecriture) => void>();
  private source: EventSource | null = null;

  abonner = (f: () => void) => {
    this.abonnes.add(f);
    return () => void this.abonnes.delete(f);
  };
  /** Appelé à chaque écriture, pour les animations. */
  observer(f: (e: Ecriture) => void) {
    this.temoins.add(f);
    return () => void this.temoins.delete(f);
  }
  private publier() {
    this.version++;
    this.abonnes.forEach((f) => f());
  }

  ouvrir() {
    const s = (this.source = new EventSource("/api/flux"));
    s.addEventListener("reprise", (m) => this.reprendre(JSON.parse((m as MessageEvent).data)));
    s.addEventListener("ecoute", (m) => {
      this.liaison = JSON.parse((m as MessageEvent).data).active ? "ouverte" : "rompue";
      this.publier();
    });
    s.addEventListener("ecriture", (m) => this.recevoir(JSON.parse((m as MessageEvent).data)));
    s.onerror = () => {
      // EventSource se reconnecte seul ; la reprise comble le trou.
      this.liaison = "rompue";
      this.publier();
    };
  }
  fermer() {
    this.source?.close();
    this.source = null;
  }

  reprendre(d: { releves: { capteur: string; zone: string; instant: string; valeur: number }[]; traces: Record<string, any>[] }) {
    this.liaison = "ouverte";
    this.releves = d.releves.map((r) => ({ ...r, t: Date.parse(r.instant) }));
    this.traces.clear();
    d.traces.forEach((p) => this.situer(p));
    this.publier();
    this.surReprise();
  }

  recevoir(e: Ecriture, maintenant = Date.now()) {
    this.liaison = "ouverte";
    if (e.table === "instantane") return this.battre(e);
    const instant = e.lignes.at(-1)?.instant;
    const ecart = instant ? maintenant - Date.parse(instant) : null;
    if (ecart != null) this.decalage = Math.min(this.decalage, ecart);

    if (e.table === "rejet") this.compte[e.lignes[0]?.par === "ETL" ? "refusEtl" : "refusBase"]++;
    else this.compte.ecritures += e.nombre;

    if (e.table === "position") {
      this.compte.deplacements += e.nombre;
      e.lignes.forEach((p) => this.situer(p));
    } else if (e.table === "mesure") {
      this.compte.releves += e.nombre;
      if (ecart != null && ecart >= 0 && ecart < 10_000) this.delai = ecart;
      for (const l of e.lignes) {
        const r = { capteur: l.capteur, zone: l.zone, t: Date.parse(l.instant), valeur: Number(l.valeur) };
        if (l.grandeur === "PM2.5") this.releves.push(r);
        this.dernier = { ...r, affichage: l.grandeur === "PM2.5" ? pm25(r.valeur) : `${decimal(r.valeur)}\u00a0${l.unite}` };
      }
      const limite = maintenant - FENETRE_MS - 60_000;
      while (this.releves.length && this.releves[0]!.t < limite) this.releves.shift();
    }
    for (const l of e.lignes) {
      const n = raconter(e, l);
      if (n) this.nouvelles = [{ ...n, id: (this.nouvelles[0]?.id ?? 0) + 1, t: maintenant }, ...this.nouvelles].slice(0, NOUVELLES_MAX);
    }
    this.temoins.forEach((f) => f(e));
    this.publier();
  }

  private battre(e: Ecriture) {
    const cle = (capteur: string, grandeur: string) => `${capteur} ${grandeur}`;
    const avant = new Map(this.instants.map((i) => [cle(i.capteur, i.grandeur), i.valeur]));
    this.instants = (e.valeurs ?? []).map(([capteur, zone, grandeur, valeur]) => ({
      capteur, zone: e.zones?.[zone] ?? zone, grandeur, valeur, avant: avant.get(cle(capteur, grandeur)) ?? valeur,
    }));
    this.tour++;
    this.publier();
  }

  /** Moyenne du moment d'une zone, sur les mêmes capteurs avant et après. */
  instant(zone: string, grandeur: string): Instant | null {
    const l = this.instants.filter((i) => i.zone === zone && i.grandeur === grandeur);
    const moy = (lire: (i: Instant) => number) => l.reduce((s, i) => s + lire(i), 0) / l.length;
    return l.length ? { valeur: moy((i) => i.valeur), avant: moy((i) => i.avant) } : null;
  }

  private situer(p: Record<string, any>) {
    this.lieux.set(p.plaque, { longitude: Number(p.longitude), latitude: Number(p.latitude), instant: p.instant });
    const trace = this.traces.get(p.plaque) ?? [];
    trace.push({ t: Date.parse(p.instant), ...projeter(Number(p.longitude), Number(p.latitude)) });
    while (trace[0]!.t < trace.at(-1)!.t - TRACE_MS) trace.shift();
    this.traces.set(p.plaque, trace);
  }

  /** Trajet récent d'un véhicule jusqu'à sa position affichée, qui en est le dernier point. */
  trace(plaque: string, maintenant = Date.now()): Fixe[] {
    const trace = this.traces.get(plaque);
    if (!trace) return [];
    const t = maintenant - (Number.isFinite(this.decalage) ? this.decalage : 0) - RETARD_MS;
    const i = trace.findIndex((p) => p.t > t);
    if (i === 0) return [trace[0]!];
    if (i < 0) return trace;
    const [a, b] = [trace[i - 1]!, trace[i]!];
    const f = (t - a.t) / (b.t - a.t);
    return [...trace.slice(0, i), { t, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }];
  }
  position = (plaque: string): Point | undefined => this.trace(plaque).at(-1);

  /** Dernière position reçue, en degrés, pour la dire en mots. */
  lieu = (plaque: string) => this.lieux.get(plaque);

  /** Vitesse en km/h sur les six dernières secondes ; à l'arrêt, le bruit du GPS compte pour 0. */
  vitesse(plaque: string): number | null {
    const fin = this.traces.get(plaque)?.slice(-4);
    if (!fin || fin.length < 2) return null;
    const [a, b] = [fin[0]!, fin.at(-1)!];
    const v = (Math.hypot(b.x - a.x, b.y - a.y) / ((b.t - a.t) / 1000)) * 3.6;
    return v < 3 ? 0 : v;
  }
}
