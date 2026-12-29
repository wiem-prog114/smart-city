import type { Niveau } from "./regles";

const BOUCHES = ["M9 19c2 4 12 4 14 0", "M10 21h12", "M9 23c2-4 12-4 14 0", "M9 24c2-5 12-5 14 0"];

/** Un visage par réponse : la forme de la bouche suffit, sans la couleur. */
export function Visage({ niveau }: { niveau: Niveau | null }) {
  return (
    <svg className={`visage n${niveau ?? "x"}`} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14.5" />
      {niveau == null ? (
        <text x="16" y="22" textAnchor="middle">?</text>
      ) : (
        <g>
          {niveau === 3
            ? <path d="M8.5 11l4 3M23.5 11l-4 3" />
            : <path d="M11 12.5v1M21 12.5v1" className="yeux" />}
          <path d={BOUCHES[niveau]} />
        </g>
      )}
    </svg>
  );
}

const TRACES = {
  heure: "M16 4a12 12 0 1 0 0 24 12 12 0 0 0 0-24zM16 9v7l5 3",
  arbre: "M16 29V17M16 22l5-4M16 20l-4-3M16 3c-6 0-9 5-8 9-4 1-4 8 1 8h14c5 0 5-7 1-8 1-4-2-9-8-9z",
  bus: "M6 6h20a2 2 0 0 1 2 2v16H4V8a2 2 0 0 1 2-2zM4 16h24M16 6v10M9 24v3M23 24v3M8.5 20h1M22.5 20h1",
  outil: "M20 4a7 7 0 0 0-6 10L4 24l4 4 10-10a7 7 0 0 0 9-9l-4 4-4-1-1-4z",
  ville: "M3 28h26M6 28V12h8v16M14 28V5h11v23M18 10h3M18 15h3M18 20h3M9 17h2M9 22h2",
  savoir: "M16 4a12 12 0 1 0 0 24 12 12 0 0 0 0-24zM12.5 12.5c0-5 7-5 7-.5 0 3-3.5 3-3.5 6M16 22v.6",
  ici: "M16 29s9-9 9-16a9 9 0 0 0-18 0c0 7 9 16 9 16zM16 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  son: "M4 12v8h5l7 6V6l-7 6zM21 11c2 3 2 7 0 10M25 8c4 5 4 11 0 16",
  stop: "M8 8h16v16H8z",
  envoyer: "M5 16h21M18 8l8 8-8 8",
  chaleur: "M13 18V7a3 3 0 0 1 6 0v11a6 6 0 1 1-6 0zM16 12v10M23 8h4M23 13h3",
  voiture: "M4 23v-6l3-2 3-6h12l3 6 3 2v6zM7 15h18M8 23v3M24 23v3M8.5 19h1M22.5 19h1",
  poubelle: "M6 9h20M12 9V5h8v4M8 9l2 18h12l2-18M13.5 14v8M18.5 14v8",
  lampe: "M12 28h6M15 28V6a3 3 0 0 1 3-3h3a4 4 0 0 1 4 4v1M20 8h10M22 12l-2 4M25 12v5M28 12l2 4",
  eclair: "M18 3L7 18h8l-2 11 12-16h-8z",
  avis: "M5 6h22v15H15l-6 6v-6H5zM10 11h12M10 16h8",
  feuille: "M6 26C6 12 14 6 27 5c0 13-6 21-17 19M6 28c2-7 7-12 13-15",
  trajet: "M7 27a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM25 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM10 24h9a4 4 0 0 0 0-8h-6a4 4 0 0 1 0-8h9",
  urgence: "M12 4h8v8h8v8h-8v8h-8v-8H4v-8h8z",
  inconnu: "M16 4a12 12 0 1 0 0 24 12 12 0 0 0 0-24zM8 8l16 16",
  carte: "M4 8l8-4 8 4 8-4v20l-8 4-8-4-8 4zM12 4v20M20 8v20",
  tous: "M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 27v-4c0-9 16-9 16 0v4M21 5.5a4 4 0 0 1 0 7.5M24 17c3 1 4 3 4 6v4",
  bebe: "M16 5a11 11 0 1 0 0 22 11 11 0 0 0 0-22zM16 5c-3 0-3 4 0 4M11.5 15v.5M20.5 15v.5M13 21c2 2 4 2 6 0",
  enfant: "M16 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM7 13l9 3 9-3M16 16v6M16 22l-5 7M16 22l5 7",
  enceinte: "M14 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 29V19l-1-4c0-3 6-3 6 0 8 1 8 9 0 9v5M17 19h3",
  age: "M14 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM10 29l2-7v-6c0-3 5-3 6 0l1 3 5 1M17 21l1 8M24 29V18",
  asthme: "M16 4v11M16 13c-2 2-2 0-3-3-2-3-8 5-8 13 0 5 8 4 8 0v-7M16 13c2 2 2 0 3-3 2-3 8 5 8 13 0 5-8 4-8 0v-7",
  nonfumeur: "M16 4a12 12 0 1 0 0 24 12 12 0 0 0 0-24zM8 8l16 16M8 18h9M21 18h3M8 15h6M22 14c0-2-2-1-2-4",
  dehors: "M17 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 15l4-4h5l3 4h4M16 11l-2 8 5 4v6M14 19l-3 4H6",
};
export const Icone = ({ nom }: { nom: keyof typeof TRACES }) => (
  <svg className="icone" viewBox="0 0 32 32" aria-hidden="true"><path d={TRACES[nom]} /></svg>
);
