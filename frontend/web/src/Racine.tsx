import { lazy, Suspense } from "react";
import { Accueil } from "./accueil/Accueil";
import { usePage } from "./page";

// Un téléphone qui ouvre l'accueil ne télécharge pas le tableau de bord.
const App = lazy(() => import("./App").then((m) => ({ default: m.App })));

export function Racine() {
  const [page, ouvrir] = usePage();
  if (page === "accueil") return <Accueil ouvrir={ouvrir} />;
  return <Suspense fallback={<div className="attente" role="status"><p>Ouverture…</p></div>}><App /></Suspense>;
}
