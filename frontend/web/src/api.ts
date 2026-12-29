import { useCallback, useEffect, useState } from "react";
import type { Infos, Tableau } from "./types";

/** Juste au-delà des 60 s de cache du serveur : chaque relecture atteint la base. */
const PERIODE_MS = 61_000;
/** Page en erreur : on réessaie plus souvent, le serveur est peut-être en train de redémarrer. */
const PERIODE_ERREUR_MS = 5_000;

type Etat<D> = { donnees: D | null; erreur: string | null; enCours: boolean };

async function lire<D>(chemin: string, actualiser: boolean): Promise<D> {
  let reponse: Response;
  try {
    reponse = await fetch(`${chemin}${actualiser ? "?actualiser=true" : ""}`);
  } catch {
    throw new Error(
      "Le serveur du tableau de bord ne répond pas. Vérifiez que « python frontend/app.py » tourne encore.",
    );
  }
  const corps = await reponse.json().catch(() => null);
  if (!reponse.ok || !corps) {
    throw new Error(corps?.erreur ?? `Le serveur a répondu par une erreur ${reponse.status}.`);
  }
  return corps as D;
}

export const useTableau = (suspendu = false) => useLecture<Tableau>("/api/tableau", suspendu);
export const useInfos = () => useLecture<Infos>("/api/citoyen", false);

function useLecture<D>(chemin: string, suspendu: boolean) {
  const [etat, setEtat] = useState<Etat<D>>({ donnees: null, erreur: null, enCours: true });

  const charger = useCallback(async (actualiser: boolean, discret = false) => {
    if (!discret) setEtat((e) => ({ ...e, enCours: true }));
    try {
      setEtat({ donnees: await lire<D>(chemin, actualiser), erreur: null, enCours: false });
    } catch (e) {
      // Pas de chiffres périmés à côté d'une erreur : l'erreur remplace la page.
      setEtat({ donnees: null, erreur: (e as Error).message, enCours: false });
    }
  }, [chemin]);

  useEffect(() => void charger(false), [charger]);
  /** Relecture du mode direct. Un échec garde l'affichage : l'état du flux le signale déjà. */
  const relire = useCallback(async () => {
    try {
      const donnees = await lire<D>(chemin, false);
      setEtat((e) => (e.enCours ? e : { donnees, erreur: null, enCours: false }));
    } catch {
      /* le suivi ci-dessous montrera l'erreur si elle dure */
    }
  }, [chemin]);
  // Suivi en continu : une relecture par minute, tant que l'onglet est visible.
  const enErreur = etat.erreur !== null;
  useEffect(() => {
    if (suspendu) return;
    const minuterie = setInterval(() => !document.hidden && charger(false, true), enErreur ? PERIODE_ERREUR_MS : PERIODE_MS);
    return () => clearInterval(minuterie);
  }, [charger, enErreur, suspendu]);
  return { ...etat, relire, actualiser: () => charger(true) };
}
