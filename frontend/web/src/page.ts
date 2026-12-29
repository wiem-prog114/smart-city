import { useEffect, useState } from "react";

export type VuePage = "accueil" | "tableau" | "base";

export const adresse = (vue: VuePage, parametres: Record<string, string> = {}) => {
  const p = new URLSearchParams({ ...(vue === "accueil" ? {} : { vue }), ...parametres });
  return `/${p.size ? `?${p}` : ""}`;
};

/** Page affichée, dans l'adresse : le bouton « Précédent » du navigateur fonctionne. */
export function usePage() {
  const lire = (): VuePage => {
    const vue = new URLSearchParams(location.search).get("vue");
    return vue === "base" || vue === "tableau" ? vue : "accueil";
  };
  const [page, setPage] = useState(lire);
  useEffect(() => {
    const suivre = () => setPage(lire());
    addEventListener("popstate", suivre);
    return () => removeEventListener("popstate", suivre);
  }, []);
  const ouvrir = (vue: VuePage, parametres: Record<string, string> = {}) => {
    history.pushState(null, "", adresse(vue, parametres));
    dispatchEvent(new PopStateEvent("popstate")); // prévient aussi Racine
    window.scrollTo(0, 0);
  };
  return [page, ouvrir] as const;
}
