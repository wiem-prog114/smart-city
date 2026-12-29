import { useEffect, useState } from "react";
import { useTableau } from "./api";
import { Base } from "./base/Base";
import { Air } from "./blocs/Air";
import { Bloc, Vide } from "./blocs/Bloc";
import { Muets, Parc } from "./blocs/Capteurs";
import { Citoyens, Trajets } from "./blocs/Classements";
import { Indicateurs } from "./blocs/Indicateurs";
import { Couts } from "./blocs/Maintenance";
import { EnDirect } from "./blocs/EnDirect";
import { Episodes, Visites } from "./blocs/Pilotage";
import { Preuves } from "./blocs/Preuves";
import { Profil } from "./blocs/Profil";
import type { Flux } from "./direct/flux";
import { useDirect, useVersion } from "./direct/useDirect";
import { dateHeure, heure, kgCo2, mois, numeroCapteur, pluriel, pm25, tnd, typographier } from "./format";
import type { Cle, Tableau } from "./types";

type VuePage = "tableau" | "base";
const SECTIONS: Record<VuePage, [string, string][]> = {
  tableau: [
    ["air", "Air"],
    ["capteurs", "Capteurs"],
    ["maintenance", "Maintenance"],
    ["citoyens", "Citoyens"],
    ["trajets", "Trajets"],
  ],
  base: [
    ["schema", "Schéma"],
    ["regles", "Règles"],
    ["equipe", "Équipes"],
    ["normalisation", "Normalisation"],
    ["index", "Index"],
    ["extension", "Extension"],
  ],
};
const AVEC_DIRECT: [string, string][] = [SECTIONS.tableau[0]!, ["direct", "Direct"], ...SECTIONS.tableau.slice(1)];

/** Page affichée, dans l'adresse : le bouton « Précédent » du navigateur fonctionne. */
function usePage() {
  const lire = (): VuePage => (new URLSearchParams(location.search).get("vue") === "base" ? "base" : "tableau");
  const [page, setPage] = useState(lire);
  useEffect(() => {
    const suivre = () => setPage(lire());
    addEventListener("popstate", suivre);
    return () => removeEventListener("popstate", suivre);
  }, []);
  const ouvrir = (vue: VuePage, parametres: Record<string, string> = {}) => {
    const p = new URLSearchParams({ ...(vue === "base" ? { vue } : {}), ...parametres });
    history.pushState(null, "", `/${p.size ? `?${p}` : ""}`);
    setPage(vue);
    window.scrollTo(0, 0);
  };
  return [page, ouvrir] as const;
}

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

/** Section en cours de lecture, soulignée dans l'en-tête. */
function useSection(pret: boolean, page: VuePage, direct: boolean) {
  const sections = page === "tableau" && direct ? AVEC_DIRECT : SECTIONS[page];
  const [section, setSection] = useState(sections[0]![0]);
  useEffect(() => {
    if (!pret) return;
    const suivre = () => {
      const passees = sections.filter(([id]) => {
        const e = document.getElementById(id);
        return e && e.getBoundingClientRect().top < innerHeight * 0.4;
      });
      // En bas de page, deux sections sont côte à côte : on garde celle demandée.
      const demandee = sections.find(([id]) => `#${id}` === location.hash)?.[0];
      const derniere = passees.at(-1)?.[0] ?? sections[0]![0];
      const memeHauteur = demandee && document.getElementById(demandee)!.offsetTop === document.getElementById(derniere)!.offsetTop;
      setSection(memeHauteur ? demandee : derniere);
    };
    suivre();
    addEventListener("scroll", suivre, { passive: true });
    addEventListener("hashchange", suivre);
    return () => {
      removeEventListener("scroll", suivre);
      removeEventListener("hashchange", suivre);
    };
  }, [pret, sections]);
  return [section, sections] as const;
}

export function App() {
  const [suspendu, suspendre] = useState(false);
  const { donnees: d, erreur, enCours, actualiser, relire } = useTableau(suspendu);
  const flux = useDirect(d?.direct?.demarre_le, suspendu, relire);
  const [choixBrut, choisir] = useChoix();
  const [theme, basculer] = useTheme();
  const [preuves, setPreuves] = useState<Cle[] | null>(null);
  const arrondissements = d?.sources.dispo.lignes.map((a) => a.arrondissement) ?? [];
  // Une adresse peut nommer un arrondissement qui n'existe pas.
  const choix = choixBrut && arrondissements.includes(choixBrut) ? choixBrut : null;

  const [page, ouvrir] = usePage();
  const [section, sections] = useSection(d !== null, page, flux !== null);

  useEffect(() => {
    document.title = page === "base" ? "Base de données, Neo-Sousse 2030" : choix ? `${choix}, Neo-Sousse 2030` : "Neo-Sousse 2030";
  }, [choix, page]);
  useEffect(() => {
    if (!d || !location.hash) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
    // Une seule fois, quand les sections existent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d !== null]);

  return (
    <>
      <header className="entete">
        <span className="marque">Neo-Sousse 2030</span>
        <nav className="pages" aria-label="Pages">
          {([["tableau", "Tableau de bord"], ["base", "Base de données"]] as const).map(([vue, nom]) => (
            <a
              key={vue}
              href={vue === "base" ? "/?vue=base" : "/"}
              aria-current={vue === page ? "page" : undefined}
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.preventDefault();
                if (vue !== page) ouvrir(vue);
              }}
            >
              {nom}
            </a>
          ))}
        </nav>
        <nav className="sections" aria-label="Sections">
          {sections.filter(([id]) => id !== "direct").map(([id, nom]) => (
            <a key={id} href={`#${id}`} aria-current={id === section ? "location" : undefined}>{nom}</a>
          ))}
        </nav>
        {page === "tableau" && (
          <>
            {d && (
              <select aria-label="Arrondissement" value={choix ?? ""} onChange={(e) => choisir(e.target.value || null)}>
                <option value="">Tous les arrondissements</option>
                {arrondissements.map((a) => <option key={a}>{a}</option>)}
              </select>
            )}
            {d && flux ? <EtatDirect flux={flux} suspendu={suspendu} ici={section === "direct"} /> : <button
              onClick={actualiser}
              disabled={enCours}
              className="principal"
              title={d ? `Dernière lecture de la base à ${heure(d.charge_le, d.fuseau)}, heure de Tunis` : undefined}
            >
              {enCours ? "Lecture…" : "Actualiser"}
            </button>}
          </>
        )}
        <button onClick={basculer} title="Changer de thème">
          {theme === "nuit" ? "Jour" : "Nuit"}
        </button>
      </header>
      <main>
        {page === "base" && <Base />}
        {page === "tableau" && erreur && (
          <div className="erreur" role="alert">
            <h1>Les données ne sont pas accessibles</h1>
            <p>{typographier(erreur)}</p>
            <button className="principal" onClick={actualiser} disabled={enCours}>Réessayer</button>
          </div>
        )}
        {page === "tableau" && !d && !erreur && <div className="attente" role="status"><p>Lecture de la base…</p></div>}
        {page === "tableau" && d && <Contenu d={d} choix={choix} choisir={choisir} prouver={setPreuves} {...{ theme, flux, suspendu, suspendre }} />}
      </main>
      {d && preuves && (
        <Preuves
          cles={preuves}
          d={d}
          fermer={() => setPreuves(null)}
          expliquer={(cle) => {
            setPreuves(null);
            if (cle in d.sources) ouvrir("base", { requete: cle });
            else ouvrir("base", { analyse: cle });
          }}
        />
      )}
    </>
  );
}

/** Témoin de l'en-tête : le flux vit, est suspendu ou s'est interrompu, et il est simulé. */
function EtatDirect({ flux, suspendu, ici }: { flux: Flux; suspendu: boolean; ici: boolean }) {
  useVersion(flux);
  const [etat, texte] = suspendu
    ? ["suspendu", "Direct suspendu"]
    : flux.liaison === "rompue"
      ? ["rompu", "Flux interrompu"]
      : ["vivant", "Direct, simulé"];
  return (
    <a className={`etat-direct ${etat}`} href="#direct" aria-current={ici ? "location" : undefined} title="Capteurs et véhicules simulés. Voir le chemin des données.">
      <i key={flux.compte.releves} aria-hidden="true" /><span role="status">{texte}</span>
    </a>
  );
}

interface PropsContenu {
  d: Tableau;
  choix: string | null;
  choisir: (zone: string | null) => void;
  prouver: (cles: Cle[]) => void;
  theme: string;
  flux: Flux | null;
  suspendu: boolean;
  suspendre: (s: boolean) => void;
}

function Contenu({ d, choix, choisir, prouver, theme, flux, suspendu, suspendre }: PropsContenu) {
  const s = d.sources;
  const filtrer = <L extends { arrondissement: string }>(lignes: L[]) =>
    choix ? lignes.filter((l) => l.arrondissement === choix) : lignes;
  const dansLeFiltre = choix ? ` dans « ${choix} »` : "";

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
  const p = d.pilotage;
  const episodes = filtrer(p?.episodes.lignes ?? []);
  const pire = episodes[0];
  const mesurees = filtrer(s.zones.lignes).map((z) => z.arrondissement);
  const visites = filtrer(p?.priorite.lignes ?? []);
  const premier = s.citoyens.lignes[0];
  const trajet = s.trajets.lignes[0];

  return (
    <>
      <Air d={d} choix={choix} choisir={choisir} prouver={prouver} theme={theme} flux={flux} />
      <Indicateurs d={d} />
      {flux && <EnDirect {...{ flux, suspendu, suspendre, choix }} fuseau={d.fuseau} />}

      <Bloc
        titre="Profil horaire de la pollution PM2.5"
        constat={extremes && <>L’air est le plus chargé à {extremes[0]!.heure} h et le plus léger à {extremes[1]!.heure} h, avec {pm25(extremes[1]!.pm25_moyen)} en moyenne.</>}
        note={`Toute la ville, 7 derniers jours, heure de Tunis. En µg/m³.`}
        sources={["profil"]}
        prouver={prouver}
      >
        {profil.length ? <Profil heures={profil} /> : <Vide>{typographier(d.messages.sans_pm25_7j)}</Vide>}
      </Bloc>

      {p && mesurees.length > 0 && (
        <Bloc
          titre="Épisodes de pollution, 7 jours"
          constat={pire && (pire.duree_h >= 168
            ? <>{pire.arrondissement} dépasse 25 µg/m³ sans interruption depuis au moins 7 jours.</>
            : <>{pire.arrondissement} a dépassé 25 µg/m³ pendant {pire.duree_h} h d’affilée.</>)}
          note="Heures consécutives où la moyenne de la zone dépasse 25 µg/m³, seuil choisi comme repère."
          sources={["episodes"]}
          prouver={prouver}
        >
          <Episodes lignes={episodes} zones={mesurees} maintenant={d.charge_le} fuseau={d.fuseau} />
        </Bloc>
      )}

      <Bloc
        id="capteurs"
        titre="Disponibilité par arrondissement"
        constat={dispo.length > 0 && (inactifs ? <>{pluriel(inactifs, "capteur")} {inactifs > 1 ? "ne sont pas actifs" : "n’est pas actif"}{dansLeFiltre}.</> : <>Tous les capteurs sont actifs{dansLeFiltre}.</>)}
        note="Un point plein est un capteur actif, un point vide un capteur en maintenance ou hors service."
        sources={["dispo"]}
        prouver={prouver}
      >
        {dispo.length ? <Parc lignes={dispo} /> : <Vide>Aucun arrondissement enregistré.</Vide>}
      </Bloc>

      <Bloc
        titre="Capteurs actifs sans relevé depuis 24 h"
        constat={muets.length > 0 && <>{pluriel(muets.length, "capteur")} déclaré{muets.length > 1 && "s"} actif{muets.length > 1 && "s"} {muets.length > 1 ? "n’ont" : "n’a"} rien envoyé{dansLeFiltre}.</>}
        note={muets.length > 0 && "Leur statut dit « actif », leurs relevés disent le contraire : à vérifier sur place."}
        sources={["muets"]}
        prouver={prouver}
      >
        {muets.length ? <Muets lignes={muets} fuseau={d.fuseau} /> : <Vide>Aucun capteur actif muet{dansLeFiltre} : tous ont émis dans les 24 h.</Vide>}
      </Bloc>

      {p && visites.length > 0 && (
        <Bloc
          titre="Quel capteur visiter d’abord"
          constat={<>Le capteur {numeroCapteur(visites[0]!.uuid_capteur)} arrive en tête{dansLeFiltre}, avec {visites[0]!.score} points sur 100.</>}
          note="Trois questions de l’AMDEC (gravité, occurrence, détection), plus l’ancienneté de la visite. Les poids sont une hypothèse : le score propose, un technicien décide."
          sources={["priorite"]}
          prouver={prouver}
        >
          <Visites lignes={visites} />
        </Bloc>
      )}

      <Bloc
        id="maintenance"
        titre="Coût contre économie estimée, par mois"
        constat={moisCourant && <>En {mois(moisCourant.mois, "long")}, {tnd(moisCourant.cout_predictif_tnd)} de maintenance prédictive pour {tnd(moisCourant.economie_estimee_tnd)} d’économie estimée.</>}
        note="L’économie est une estimation, pas une économie constatée."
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
          note="Score d’engagement écologique du profil."
          sources={["citoyens"]}
          prouver={prouver}
        >
          {s.citoyens.lignes.length ? <Citoyens lignes={s.citoyens.lignes} /> : <Vide>Aucun citoyen enregistré.</Vide>}
        </Bloc>
        <Bloc
          id="trajets"
          titre="Top 10 trajets, économie de CO₂"
          constat={trajet && <>De {trajet.origine} à {trajet.destination}, un seul trajet a évité {kgCo2(trajet.economie_co2_kg)}.</>}
          note="Trajets déjà partis uniquement ; les trajets planifiés sont exclus."
          sources={["trajets"]}
          prouver={prouver}
        >
          {s.trajets.lignes.length ? <Trajets lignes={s.trajets.lignes} /> : <Vide>Aucun trajet déjà parti.</Vide>}
        </Bloc>
      </div>

      <footer className="pied">
        Base « {d.base} », dernier chargement : {dateHeure(d.charge_le, d.fuseau, true)} ({d.fuseau}). Lecture seule.{d.direct && ` ${d.direct.libelle} depuis ${heure(d.direct.demarre_le, d.fuseau)}.`}
      </footer>
    </>
  );
}
