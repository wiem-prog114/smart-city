import { useEffect, useState } from "react";
import { useTableau } from "./api";
import { Air } from "./blocs/Air";
import { Bloc, Vide } from "./blocs/Bloc";
import { Muets, Parc } from "./blocs/Capteurs";
import { Citoyens, Trajets } from "./blocs/Classements";
import { Indicateurs } from "./blocs/Indicateurs";
import { Couts } from "./blocs/Maintenance";
import { Preuves } from "./blocs/Preuves";
import { Profil } from "./blocs/Profil";
import { dateHeure, mois, pluriel, pm25, tnd } from "./format";
import type { CleSource, Tableau } from "./types";

const SECTIONS = [
  ["air", "Air"],
  ["capteurs", "Capteurs"],
  ["maintenance", "Maintenance"],
  ["citoyens", "Citoyens"],
  ["trajets", "Trajets"],
] as const;

/** Arrondissement choisi, gardé dans l'adresse pour pouvoir partager ou recharger la page. */
function useChoix() {
  const [choix, setChoix] = useState(() => new URLSearchParams(location.search).get("zone"));
  const choisir = (zone: string | null) => {
    const adresse = new URL(location.href);
    if (zone) adresse.searchParams.set("zone", zone);
    else adresse.searchParams.delete("zone");
    history.replaceState(null, "", adresse);
    setChoix(zone);
  };
  return [choix, choisir] as const;
}

function useTheme() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "jour");
  const basculer = () => {
    const nouveau = theme === "nuit" ? "jour" : "nuit";
    document.documentElement.dataset.theme = nouveau;
    localStorage.setItem("theme", nouveau);
    setTheme(nouveau);
  };
  return [theme, basculer] as const;
}

export function App() {
  const { donnees: d, erreur, enCours, actualiser } = useTableau();
  const [choixBrut, choisir] = useChoix();
  const [theme, basculer] = useTheme();
  const [preuves, setPreuves] = useState<CleSource[] | null>(null);
  const arrondissements = d?.sources.dispo.lignes.map((a) => a.arrondissement) ?? [];
  // Une adresse peut nommer un arrondissement qui n'existe pas.
  const choix = choixBrut && arrondissements.includes(choixBrut) ? choixBrut : null;

  useEffect(() => {
    if (!d || !location.hash) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
    // Une seule fois, quand les sections existent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d !== null]);

  return (
    <>
      <header className="entete">
        <a className="marque" href="#air">Neo-Sousse 2030</a>
        <nav aria-label="Sections">
          {SECTIONS.map(([id, nom]) => <a key={id} href={`#${id}`}>{nom}</a>)}
        </nav>
        {d && (
          <select aria-label="Arrondissement" value={choix ?? ""} onChange={(e) => choisir(e.target.value || null)}>
            <option value="">Tous les arrondissements</option>
            {arrondissements.map((a) => <option key={a}>{a}</option>)}
          </select>
        )}
        <button onClick={actualiser} disabled={enCours} className="principal">
          {enCours ? "Lecture…" : "Actualiser"}
        </button>
        <button onClick={basculer} aria-label={theme === "nuit" ? "Passer au thème clair" : "Passer au thème sombre"}>
          {theme === "nuit" ? "Jour" : "Nuit"}
        </button>
      </header>
      <main>
        {erreur && (
          <div className="erreur" role="alert">
            <h1>Les données ne sont pas accessibles</h1>
            <p>{erreur}</p>
            <button className="principal" onClick={actualiser} disabled={enCours}>Réessayer</button>
          </div>
        )}
        {!d && !erreur && <p className="attente" role="status">Lecture de la base…</p>}
        {d && <Contenu d={d} choix={choix} choisir={choisir} prouver={setPreuves} theme={theme} />}
      </main>
      {d && preuves && <Preuves cles={preuves} d={d} fermer={() => setPreuves(null)} />}
    </>
  );
}

interface PropsContenu {
  d: Tableau;
  choix: string | null;
  choisir: (zone: string | null) => void;
  prouver: (cles: CleSource[]) => void;
  theme: string;
}

function Contenu({ d, choix, choisir, prouver, theme }: PropsContenu) {
  const s = d.sources;
  const filtrer = <L extends { arrondissement: string }>(lignes: L[]) =>
    choix ? lignes.filter((l) => l.arrondissement === choix) : lignes;
  const dansLeFiltre = choix ? ` dans « ${choix} »` : "";

  const dispo = filtrer(s.dispo.lignes);
  const muets = filtrer(s.muets.lignes);
  const profil = s.profil.lignes;
  const couts = s.couts.lignes;
  const moisCourant = couts.at(-1);
  const extremes = profil.length
    ? [
        profil.reduce((a, b) => (b.pm25_moyen > a.pm25_moyen ? b : a)),
        profil.reduce((a, b) => (b.pm25_moyen < a.pm25_moyen ? b : a)),
      ]
    : null;
  const inactifs = dispo.reduce((n, a) => n + a.total - a.actifs, 0);
  const premier = s.citoyens.lignes[0];
  const trajet = s.trajets.lignes[0];

  return (
    <>
      <Air d={d} choix={choix} choisir={choisir} prouver={prouver} theme={theme} />
      <Indicateurs d={d} />

      <Bloc
        titre="Profil horaire de la pollution PM2.5"
        constat={extremes && <>L'air est le plus chargé à {extremes[0]!.heure} h et le plus léger à {extremes[1]!.heure} h, avec {pm25(extremes[1]!.pm25_moyen)} en moyenne.</>}
        note={`Toute la ville, 7 derniers jours, heure de Tunis. En µg/m³.`}
        sources={["profil"]}
        prouver={prouver}
      >
        {profil.length ? <Profil heures={profil} /> : <Vide>{d.messages.sans_pm25_7j}</Vide>}
      </Bloc>

      <Bloc
        id="capteurs"
        titre="Disponibilité par arrondissement"
        constat={dispo.length > 0 && (inactifs ? <>{pluriel(inactifs, "capteur")} {inactifs > 1 ? "ne sont pas actifs" : "n'est pas actif"}{dansLeFiltre}.</> : <>Tous les capteurs sont actifs{dansLeFiltre}.</>)}
        note="Un point plein est un capteur actif, un point vide un capteur en maintenance ou hors service."
        sources={["dispo"]}
        prouver={prouver}
      >
        {dispo.length ? <Parc lignes={dispo} /> : <Vide>Aucun arrondissement enregistré.</Vide>}
      </Bloc>

      <Bloc
        titre="Capteurs actifs sans relevé depuis 24 h"
        constat={muets.length > 0 && <>{pluriel(muets.length, "capteur")} déclaré{muets.length > 1 && "s"} actif{muets.length > 1 && "s"} {muets.length > 1 ? "n'ont" : "n'a"} rien envoyé{dansLeFiltre}.</>}
        note={muets.length > 0 && "Leur statut dit « actif », leurs relevés disent le contraire : à vérifier sur place."}
        sources={["muets"]}
        prouver={prouver}
      >
        {muets.length ? <Muets lignes={muets} fuseau={d.fuseau} /> : <Vide>Aucun capteur actif muet{dansLeFiltre} : tous ont émis dans les 24 h.</Vide>}
      </Bloc>

      <Bloc
        id="maintenance"
        titre="Coût contre économie estimée, par mois"
        constat={moisCourant && <>En {mois(moisCourant.mois, "long")}, {tnd(moisCourant.cout_predictif_tnd)} de maintenance prédictive pour {tnd(moisCourant.economie_estimee_tnd)} d'économie estimée.</>}
        note="L'économie est une estimation, pas une économie constatée."
        sources={["couts", "predictif"]}
        prouver={prouver}
      >
        {couts.length ? <Couts lignes={couts} /> : <Vide>Aucune intervention enregistrée.</Vide>}
      </Bloc>

      <div className="cote-a-cote">
        <Bloc
          id="citoyens"
          titre="Top 10 citoyens engagés"
          constat={premier && <>{premier.nom} mène le classement.</>}
          note="Score d'engagement écologique du profil."
          sources={["citoyens"]}
          prouver={prouver}
        >
          {s.citoyens.lignes.length ? <Citoyens lignes={s.citoyens.lignes} /> : <Vide>Aucun citoyen enregistré.</Vide>}
        </Bloc>
        <Bloc
          id="trajets"
          titre="Top 10 trajets, économie de CO₂"
          constat={trajet && <>De {trajet.origine} à {trajet.destination}, un seul trajet a évité {trajet.economie_co2_kg.toLocaleString("fr-FR")} kg.</>}
          note="Trajets déjà partis uniquement ; les trajets planifiés sont exclus."
          sources={["trajets"]}
          prouver={prouver}
        >
          {s.trajets.lignes.length ? <Trajets lignes={s.trajets.lignes} /> : <Vide>Aucun trajet déjà parti.</Vide>}
        </Bloc>
      </div>

      <footer className="pied">
        Base « {d.base} », dernier chargement : {dateHeure(d.charge_le, d.fuseau, true)} ({d.fuseau}). Lecture seule.
      </footer>
    </>
  );
}
