import { useState } from "react";
import { Carte } from "../carte/Carte";
import { niveauPm } from "../carte/rendu";
import { decimal, pm25, REPERE_OMS, typographier } from "../format";
import type { Flux } from "../direct/flux";
import { useVersion } from "../direct/useDirect";
import { Vivant } from "../direct/Vivant";
import { Nombre, useGlissement } from "../mouvement";
import type { Tableau } from "../types";
import { BoutonPreuves, type Prouver, Vide } from "./Bloc";

interface Props {
  d: Tableau;
  choix: string | null;
  choisir: (zone: string | null) => void;
  prouver: Prouver;
  theme: string;
  flux?: Flux | null;
}

/** « soit 2,2 fois le repère », « sous le repère »… */
function face(valeur: number) {
  const rapport = valeur / REPERE_OMS;
  if (rapport < 0.95) return `sous le repère OMS de ${REPERE_OMS}\u00a0µg/m³`;
  if (rapport < 1.05) return `au niveau du repère OMS de ${REPERE_OMS}\u00a0µg/m³`;
  return `soit ${decimal(rapport)}\u00a0fois le repère OMS de ${REPERE_OMS}\u00a0µg/m³`;
}

export function Air({ d, choix, choisir, prouver, theme, flux = null }: Props) {
  useVersion(flux);
  const [survol, survoler] = useState<string | null>(null);
  const liste = useGlissement<HTMLOListElement>();
  const zones = d.sources.zones.lignes;
  const mesures = d.sources.carte.lignes;
  const pire = zones[0];
  const zone = choix ? zones.find((z) => z.arrondissement === choix) : pire;
  const estimations = d.pilotage?.estimation.lignes ?? [];
  const sansMesure = d.sources.dispo.lignes.filter(
    (a) => !zones.some((z) => z.arrondissement === a.arrondissement) && !estimations.some((e) => e.arrondissement === a.arrondissement),
  );
  const erreurs = (d.pilotage?.validation.lignes ?? []).flatMap((v) => v.erreur ?? []);
  const estimees = estimations.filter((e) => e.pm25_estime != null && (!choix || choix === e.arrondissement));
  const echelle = Math.max(REPERE_OMS * 1.3, pire?.pm25_moyen ?? 0);

  const moment = zone && flux?.instant(zone.arrondissement, "PM2.5");

  let titre: string;
  if (!pire) titre = "L’air de Sousse n’a pas été mesuré depuis 24 h";
  else if (!zone) titre = `${choix} n’a pas de mesure récente`;
  else if (choix) titre = `${choix} respire ${pm25(zone.pm25_moyen)}`;
  else titre = `${pire.arrondissement} respire l’air le plus chargé`;

  return (
    <section id="air" className="air">
      <Carte
        {...{ mesures, zones, choix, choisir, theme, survol, survoler, estimations, flux }}
        vehicules={d.pilotage?.vehicules.lignes ?? []}
        maintenant={d.charge_le}
      />
      <div className="large">
        <h1>{titre.replace("Sousse ", "Sousse\u00a0")}</h1>
        {zone && (
          <p className="constat">
            {choix ? "C’est sa moyenne de PM2.5 sur 24 h" : `${pm25(zone.pm25_moyen)} de PM2.5 en moyenne sur 24 h`},{" "}
            {face(zone.pm25_moyen)}.
          </p>
        )}
        {moment && flux && (
          <p className="moment">En ce moment <Vivant instant={moment} tour={flux.tour} format={pm25} /></p>
        )}
        {pire && !zone && (
          <p className="constat">Aucun relevé de PM2.5 dans les dernières 24 h : il n’apparaît donc pas sur la carte.</p>
        )}

        <h2>Zones les plus polluées (24 h)</h2>
        {zones.length === 0 ? (
          <Vide>{typographier(d.messages.sans_pm25)}</Vide>
        ) : (
          <>
            <ol ref={liste} className="zones" style={{ "--oms": `${(100 * REPERE_OMS) / echelle}%` } as React.CSSProperties}>
              <li className="repere-oms" aria-hidden="true"><span>OMS {REPERE_OMS}</span></li>
              {zones.map((z) => (
                <li key={z.arrondissement} data-cle={z.arrondissement}>
                  <button
                    onPointerEnter={() => survoler(z.arrondissement)}
                    onPointerLeave={() => survoler(null)}
                    aria-pressed={choix === z.arrondissement}
                    onClick={() => choisir(choix === z.arrondissement ? null : z.arrondissement)}
                  >
                    <span className="nom">{z.arrondissement}</span>
                    <span className="valeur"><Nombre valeur={z.pm25_moyen} format={decimal} /></span>
                    <span className="piste">
                      <span
                        className="barre"
                        style={{
                          width: `${(100 * z.pm25_moyen) / echelle}%`,
                          background: `var(--pm-${niveauPm(z.pm25_moyen)})`,
                        }}
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <p className="note">
              En µg/m³. Le trait marque le repère journalier de l’OMS (2021), pas un seuil réglementaire.
              {sansMesure.length > 0 &&
                ` Sans mesure sur 24 h, donc absents : ${sansMesure.map((a) => a.arrondissement).join(", ")}.`}
            </p>
          </>
        )}
        {estimees.map((e) => (
          <p key={e.arrondissement} className="note estimation">
            <strong>Rien n’est mesuré à {e.arrondissement}.</strong> Estimation d’après les zones voisines : {pm25(e.pm25_estime)}
            {erreurs.length > 1 && `, avec une erreur de ${decimal(Math.min(...erreurs))} à ${decimal(Math.max(...erreurs))} là où on peut la vérifier`}.
          </p>
        ))}
        <BoutonPreuves titre="pollution PM2.5" sources={["zones", "carte", ...(d.pilotage ? (["estimation", "validation", "vehicules"] as const) : [])]} prouver={prouver} />
      </div>
    </section>
  );
}
