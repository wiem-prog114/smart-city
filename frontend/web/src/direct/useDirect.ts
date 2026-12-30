import { useEffect, useState, useSyncExternalStore } from "react";
import { Flux } from "./flux";

/** Entre deux relectures des vues : assez court pour suivre, assez long pour ne pas harceler la base. */
const RELECTURE_MS = 4000;
const rien = () => () => {};

/** Ouvre le flux si la base est en direct ; chaque écriture provoque une relecture des vues. */
export function useDirect(demarreLe: string | undefined, suspendu: boolean, relire: () => void): Flux | null {
  const [flux, setFlux] = useState<Flux | null>(null);
  useEffect(() => {
    if (!demarreLe) return setFlux(null);
    setFlux(new Flux());
  }, [demarreLe]);
  useEffect(() => {
    if (!flux || suspendu) return;
    let prevue = 0;
    const cesser = flux.observer((e) => {
      if (e.table === "position" || e.table === "instantane" || e.table === "rejet" || prevue) return;
      prevue = window.setTimeout(() => {
        prevue = 0;
        if (!document.hidden) relire();
      }, RELECTURE_MS);
    });
    const retour = () => !document.hidden && relire();
    document.addEventListener("visibilitychange", retour);
    flux.surReprise = relire;
    flux.ouvrir();
    return () => {
      cesser();
      clearTimeout(prevue);
      document.removeEventListener("visibilitychange", retour);
      flux.fermer();
    };
  }, [flux, suspendu, relire]);
  return flux;
}

/** Redessine le composant à chaque message du flux. */
export const useVersion = (flux: Flux | null) => useSyncExternalStore(flux?.abonner ?? rien, () => flux?.version ?? 0);
