import { useEffect, useMemo, useRef, useState } from "react";
import type { CleSource } from "../types";
import { type FichiersSql, lireModele, tablesLues } from "./modele";
import { Extension, Volume } from "./Extension";
import { ANALYSES } from "./extension";
import { Normalisation, Performance } from "./Theorie";
import { PanneauSchema, sqlDe } from "./PanneauSchema";
import { Equipe, Refus } from "./Regles";
import { PanneauRequete } from "./Requete";
import { Schema, type Selection } from "./Schema";
import { ASSOCIATIONS, REQUETES, TABLES } from "./textes";

const GENRES = { table: TABLES, lien: ASSOCIATIONS, requete: REQUETES };

function selectionInitiale(): Selection {
  const p = new URLSearchParams(location.search);
  for (const genre of ["table", "lien", "requete"] as const) {
    const nom = p.get(genre);
    if (nom && Object.hasOwn(GENRES[genre], nom)) return { genre, nom };
  }
  return null;
}

export function Base() {
  const [fichiers, setFichiers] = useState<FichiersSql | null>(null);
  const [erreur, setErreur] = useState(false);
  const [selection, setSelection] = useState<Selection>(selectionInitiale);
  // On ouvre sur le modèle conceptuel, sauf si l'adresse désigne une table ou une requête.
  const [relationnel, setRelationnel] = useState(selection != null && selection.genre !== "lien");
  const [etape, setEtape] = useState(0);
  const scene = useRef<HTMLElement>(null);
  const panneau = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let actif = true;
    fetch("/api/sql")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((f) => actif && setFichiers(f))
      .catch(() => actif && setErreur(true));
    return () => {
      actif = false;
    };
  }, []);
  const modele = useMemo(() => (fichiers ? lireModele(fichiers) : null), [fichiers]);

  const choisir = (s: Selection) => {
    setSelection(s);
    setEtape(0);
    if (s && s.genre !== "lien" && !(s.genre === "table" && TABLES[s.nom]!.entite)) setRelationnel(true);
    const adresse = new URL(location.href);
    for (const g of Object.keys(GENRES)) adresse.searchParams.delete(g);
    adresse.searchParams.delete("analyse");
    if (s) adresse.searchParams.set(s.genre, s.nom);
    adresse.hash = "";
    history.replaceState(null, "", adresse);
    if (panneau.current) panneau.current.scrollTop = 0;
    // Depuis le bas de la page, on revient au schéma pour voir ce qui vient d'être choisi.
    if (scene.current && scene.current.getBoundingClientRect().bottom < innerHeight * 0.3) scene.current.scrollIntoView();
  };

  if (erreur)
    return (
      <div className="erreur" role="alert">
        <h1>Le schéma n’est pas accessible</h1>
        <p>Le serveur n’a pas pu lire les fichiers du dossier sql/. Vérifiez que « python frontend/app.py » tourne depuis le dépôt complet.</p>
      </div>
    );
  if (!modele) return <div className="attente" role="status"><p>Lecture du schéma…</p></div>;

  const requete = selection?.genre === "requete" ? (selection.nom as CleSource) : null;
  let allumees = null;
  if (requete) {
    // Le chemin se dessine au rythme des étapes : une table s'allume quand sa clause est lue.
    const { etapes, chemin } = REQUETES[requete];
    const vues = tablesLues(etapes.slice(0, etape + 1).map((e) => e.extrait).join("\n"), modele.tables);
    const toutes = tablesLues(sqlDe(modele, requete), modele.tables);
    const tables = vues.length ? toutes.filter((t) => vues.includes(t) || etape === etapes.length - 1) : toutes.slice(0, 1);
    // Une sous-requête LATERAL lit mesure sans que l'étape commence par JOIN.
    if (requete === "muets" && etape >= 2) tables.push("mesure");
    const liens = chemin.filter((n) => tables.includes(ASSOCIATIONS[n]!.a[0]) && tables.includes(ASSOCIATIONS[n]!.b[0]));
    allumees = { tables, liens };
  }

  return (
    <>
      <section id="schema" className="air base-scene" ref={scene}>
        <div className="cadre-schema">
          <div className="outils-schema">
            <div className="bascule" role="group" aria-label="Niveau du modèle">
              <button aria-pressed={!relationnel} onClick={() => { if (requete) choisir(null); setRelationnel(false); }}>Entité-association</button>
              <button aria-pressed={relationnel} onClick={() => setRelationnel(true)}>Relationnel</button>
            </div>
          </div>
          <Schema {...{ modele, relationnel, selection, choisir, allumees }} />
        </div>
        <div className="large" ref={panneau} tabIndex={-1}>
          {requete ? (
            <PanneauRequete cle={requete} sql={sqlDe(modele, requete)} etape={etape} allerA={setEtape} fermer={() => choisir(null)} />
          ) : (
            <PanneauSchema {...{ modele, selection, choisir, relationnel }} />
          )}
        </div>
      </section>

      <section id="regles" className="bloc">
        <header>
          <h2>Essayez de la casser</h2>
          <p className="constat">{modele.refus.length} écritures invalides, {modele.refus.length} refus. La base se défend seule, quel que soit le programme qui écrit.</p>
          <p className="note">Rien n’est exécuté ici : ces cas et leurs réponses viennent de sql/tests.sql, que la démo rejoue à chaque lancement.</p>
        </header>
        <div className="figure"><Refus modele={modele} /></div>
      </section>

      <section id="equipe" className="bloc">
        <header>
          <h2>Deux techniciens, deux rôles</h2>
          <p className="constat">L’un intervient, l’autre valide. Aucune clé ne sait l’exprimer : trois déclencheurs s’en chargent.</p>
          <p className="note">Composez une équipe et lisez la transaction. Simulation de verifier_equipe(), sans écriture en base.</p>
        </header>
        <div className="figure"><Equipe modele={modele} /></div>
      </section>

      <section id="normalisation" className="bloc fond">
        <header>
          <h2>Pourquoi {modele.tables.length} tables et pas moins</h2>
          <p className="constat">Chaque fait est écrit une seule fois. Voici ce qui arriverait sinon.</p>
          <p className="note">D’après docs/theorie, questions 4 à 8.</p>
        </header>
        <div className="figure"><Normalisation choisir={choisir} /></div>
      </section>

      <section id="index" className="bloc">
        <header>
          <h2>Sept fois moins de lectures</h2>
          <p className="constat">Un index partiel et couvrant ramène la carte de 80 blocs lus à 12.</p>
        </header>
        <div className="figure">
          <Performance modele={modele} />
          {modele.extension && <Volume />}
        </div>
      </section>

      {modele.extension && (
        <section id="extension" className="bloc fond">
          <header>
            <h2>Au-delà du sujet</h2>
            <p className="constat">2 relations, 9 règles, 4 index et {ANALYSES.length} analyses de plus, sans toucher aux {modele.tables.length} premières tables ni aux six vues du contrat.</p>
            <p className="note">Raisonnement et limites : docs/theorie/extension.md. SQL : sql/09, sql/10 et sql/11.</p>
          </header>
          <div className="figure"><Extension sql={modele.extension} /></div>
        </section>
      )}

      <footer className="pied">Schéma, règles et requêtes lus dans le dossier sql/ du dépôt.</footer>
    </>
  );
}
