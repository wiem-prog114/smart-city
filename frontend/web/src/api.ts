import { useCallback, useEffect, useState } from "react";
import type { Tableau } from "./types";

/** Juste au-delà des 60 s de cache du serveur : chaque relecture atteint la base. */
const PERIODE_MS = 61_000;

type Etat = { donnees: Tableau | null; erreur: string | null; enCours: boolean };

async function lire(actualiser: boolean): Promise<Tableau> {
  let reponse: Response;
  try {
    reponse = await fetch(`/api/tableau${actualiser ? "?actualiser=true" : ""}`);
  } catch {
    throw new Error(
      "Le serveur du tableau de bord ne répond pas. Vérifiez que « python frontend/app.py » tourne encore.",
    );
  }
  const corps = await reponse.json().catch(() => null);
  if (!reponse.ok || !corps) {
    throw new Error(corps?.erreur ?? `Le serveur a répondu par une erreur ${reponse.status}.`);
  }
  return corps as Tableau;
}

export function useTableau() {
  const [etat, setEtat] = useState<Etat>({ donnees: null, erreur: null, enCours: true });

  const charger = useCallback(async (actualiser: boolean, discret = false) => {
    if (!discret) setEtat((e) => ({ ...e, enCours: true }));
    try {
      setEtat({ donnees: await lire(actualiser), erreur: null, enCours: false });
    } catch (e) {
      // Pas de chiffres périmés à côté d'une erreur : l'erreur remplace la page.
      setEtat({ donnees: null, erreur: (e as Error).message, enCours: false });
    }
  }, []);

  useEffect(() => void charger(false), [charger]);
  // Suivi en continu : une relecture par minute, tant que l'onglet est visible.
  useEffect(() => {
    const minuterie = setInterval(() => !document.hidden && charger(false, true), PERIODE_MS);
    return () => clearInterval(minuterie);
  }, [charger]);
  return { ...etat, actualiser: () => charger(true) };
}
