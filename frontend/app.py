"""Tableau de bord Smart City (Q10) — première version, lecture seule.

Lancement depuis la racine du dépôt : streamlit run frontend/app.py
"""
from __future__ import annotations

import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import altair as alt
import folium
import pandas as pd
import psycopg2
import streamlit as st
from folium.plugins import HeatMap
from streamlit_folium import st_folium

sys.path.insert(0, str(Path(__file__).resolve().parent))
import db  # noqa: E402

NOM_FUSEAU = "Africa/Tunis"
FUSEAU = ZoneInfo(NOM_FUSEAU)
SOUSSE = (35.8256, 10.6084)
REPERE_OMS = 15.0  # µg/m³, valeur guide journalière OMS 2021 (repère, pas un seuil réglementaire)
TOUS = "Tous les arrondissements"

st.set_page_config(page_title="Smart City Sousse", layout="wide")


@st.cache_data(ttl=60, show_spinner="Lecture de la base…")
def charger() -> dict:
    conn = db.connecter()
    try:
        donnees = {
            "carte": db.carte_pollution(conn),
            "zones": db.zones_polluees(conn),
            "dispo": db.disponibilite(conn),
            "predictif": db.predictif_mois(conn),
            "citoyens": db.citoyens_engages(conn),
            "trajets": db.trajets_co2(conn),
            "profil": db.profil_horaire(conn),
            "muets": db.capteurs_muets(conn),
            "couts": db.cout_economie_mois(conn),
        }
    finally:
        conn.close()
    donnees["charge_le"] = datetime.now(FUSEAU)
    return donnees


# --- En-tête : titre, actualisation, filtre --------------------------------
st.title("Smart City — Neo-Sousse 2030")

try:
    d = charger()
except db.BaseInjoignable as exc:
    st.error(str(exc))
    st.stop()
except psycopg2.Error as exc:
    st.error(f"La base répond mais la lecture a échoué : {str(exc).strip().splitlines()[0]}. "
             "Les vues du contrat (sql/04_views.sql) sont-elles chargées dans cette base ?")
    st.stop()

col_maj, col_bouton, col_filtre = st.columns([2, 1, 2])
col_maj.caption(f"Base « {db.nom_base()} » — dernier chargement : "
                f"{d['charge_le']:%d/%m/%Y %H:%M:%S} ({NOM_FUSEAU})")
if col_bouton.button("Actualiser"):
    charger.clear()
    st.rerun()
arrondissements = sorted(d["dispo"]["arrondissement"])
choix = col_filtre.selectbox("Arrondissement", [TOUS] + arrondissements)


def filtrer(df: pd.DataFrame) -> pd.DataFrame:
    """Lignes de l'arrondissement choisi (toutes si aucun filtre)."""
    return df if choix == TOUS else df[df["arrondissement"] == choix]


def dans_le_filtre() -> str:
    """Complément des messages : « dans « X » » si un arrondissement est choisi."""
    return "" if choix == TOUS else f" dans « {choix} »"


# --- Bandeau de KPI (indépendant du filtre) --------------------------------
nb_predictives, economie = db.valeurs_predictif(d["predictif"])
zones = d["zones"]

k1, k2, k3, k4 = st.columns(4)
k1.metric("Interventions prédictives du mois", nb_predictives)
k2.metric("Économie ESTIMÉE du mois", economie)
k3.metric("Disponibilité globale", db.format_taux(db.taux_global(d["dispo"])))
k4.metric(*db.zone_la_plus_polluee(zones))
st.caption("L'économie affichée est une estimation, pas une économie constatée.")

onglet_tdb, onglet_analyses = st.tabs(["Tableau de bord", "Analyses"])

with onglet_tdb:
    # --- Carte thermique PM2.5 ------------------------------------------
    st.subheader("Pollution PM2.5 — moyenne par capteur sur 24 h")
    carte = filtrer(d["carte"])
    message = db.message_carte(d["carte"], carte)
    if message:
        # Pas de carte vide : le message remplace la carte.
        st.info(message)
    else:
        fond = folium.Map(location=SOUSSE, zoom_start=12, tiles="OpenStreetMap")
        # Intensité relative au capteur le plus pollué de toute la ville.
        maximum = max(d["carte"]["pm25_moyen"].max(), 1e-9)
        HeatMap(
            [[r.latitude, r.longitude, r.pm25_moyen / maximum] for r in carte.itertuples()],
            radius=30, blur=20, min_opacity=0.3,
        ).add_to(fond)
        for r in carte.itertuples():
            folium.CircleMarker(
                location=(r.latitude, r.longitude), radius=5, weight=1,
                color="#333333", fill=True, fill_opacity=0.8,
                tooltip=f"{r.arrondissement} — {r.pm25_moyen:.1f} µg/m³",
            ).add_to(fond)
        st_folium(fond, height=450, use_container_width=True, returned_objects=[])
        st.caption(f"{len(carte)} capteur(s) avec mesure récente{dans_le_filtre()}. "
                   "Un capteur sans mesure sur 24 h n'apparaît pas.")

    gauche, droite = st.columns(2)

    # --- Zones les plus polluées ----------------------------------------
    with gauche:
        st.subheader("Zones les plus polluées (24 h)")
        if zones.empty:
            st.info(db.MESSAGE_SANS_PM25)
        else:
            barres = alt.Chart(zones).mark_bar().encode(
                x=alt.X("pm25_moyen:Q", title="PM2.5 moyen (µg/m³)"),
                y=alt.Y("arrondissement:N", sort="-x", title=None),
                tooltip=[alt.Tooltip("arrondissement:N", title="Arrondissement"),
                         alt.Tooltip("pm25_moyen:Q", title="µg/m³", format=".1f")],
            )
            repere = alt.Chart(pd.DataFrame({"x": [REPERE_OMS]})).mark_rule(
                color="red", strokeDash=[4, 4]).encode(x="x:Q")
            st.altair_chart(barres + repere, width="stretch")
            st.caption(f"Trait rouge : repère OMS 2021, {REPERE_OMS:g} µg/m³ "
                       "en moyenne journalière.")

    # --- Disponibilité par arrondissement -------------------------------
    with droite:
        st.subheader("Disponibilité par arrondissement")
        dispo = filtrer(d["dispo"]).copy()
        if dispo.empty:
            st.info("Aucun arrondissement dans v_disponibilite" + dans_le_filtre() + ".")
        else:
            dispo["taux_pct"] = dispo["taux_pct"].map(db.format_taux)
            st.dataframe(dispo, hide_index=True, width="stretch", column_config={
                "arrondissement": "Arrondissement",
                "actifs": "Capteurs actifs",
                "total": "Capteurs (total)",
                "taux_pct": "Taux de disponibilité",
            })

    # --- Classements ----------------------------------------------------
    gauche, droite = st.columns(2)
    with gauche:
        st.subheader("Top 10 citoyens engagés")
        if d["citoyens"].empty:
            st.info("Aucun citoyen enregistré.")
        else:
            st.dataframe(d["citoyens"], hide_index=True, width="stretch", column_config={
                "id_citoyen": "N°",
                "nom": "Nom",
                "score_engagement": st.column_config.NumberColumn("Score d'engagement",
                                                                  format="%.1f"),
            })
    with droite:
        st.subheader("Top 10 trajets — économie de CO2")
        if d["trajets"].empty:
            st.info("Aucun trajet déjà parti.")
        else:
            st.dataframe(d["trajets"], hide_index=True, width="stretch", column_config={
                "id_trajet": "N°",
                "plaque": "Véhicule",
                "origine": "Origine",
                "destination": "Destination",
                "economie_co2_kg": st.column_config.NumberColumn("Économie (kg CO2)",
                                                                 format="%.1f"),
            })
        st.caption("Trajets déjà partis uniquement ; les trajets planifiés sont exclus.")

with onglet_analyses:
    # --- Profil horaire -------------------------------------------------
    st.subheader("Profil horaire de la pollution PM2.5 (7 derniers jours)")
    profil = d["profil"]
    if profil.empty:
        st.info(db.MESSAGE_SANS_PM25_7J)
    else:
        st.bar_chart(profil.set_index("heure")["pm25_moyen"], x_label=f"Heure ({NOM_FUSEAU})",
                     y_label="PM2.5 moyen (µg/m³)")
        st.dataframe(profil, hide_index=True, width="stretch", column_config={
            "heure": "Heure",
            "nb_releves": "Relevés",
            "pm25_moyen": st.column_config.NumberColumn("Moyenne (µg/m³)", format="%.2f"),
            "pm25_min": st.column_config.NumberColumn("Min (µg/m³)", format="%.2f"),
            "pm25_p95": st.column_config.NumberColumn("95e centile (µg/m³)", format="%.1f"),
            "pm25_max": st.column_config.NumberColumn("Max (µg/m³)", format="%.2f"),
        })

    # --- Capteurs actifs muets ------------------------------------------
    st.subheader("Capteurs actifs sans relevé depuis 24 h")
    muets = filtrer(d["muets"]).copy()
    if muets.empty:
        st.info("Aucun capteur actif muet" + dans_le_filtre() + " : tous ont émis dans les 24 h.")
    else:
        muets["dernier_releve"] = pd.to_datetime(muets["dernier_releve"], utc=True) \
            .dt.tz_convert(FUSEAU).dt.strftime("%d/%m/%Y %H:%M").fillna(db.VIDE)
        muets["silence"] = muets["silence"].map(db.format_silence)
        st.dataframe(muets, hide_index=True, width="stretch", column_config={
            "uuid_capteur": "Capteur",
            "arrondissement": "Arrondissement",
            "type": "Type",
            "dernier_releve": f"Dernier relevé ({NOM_FUSEAU})",
            "silence": "Silence (h, min)",
        })

    # --- Coût contre économie estimée -----------------------------------
    st.subheader("Coût contre économie ESTIMÉE, par mois")
    couts = d["couts"]
    if couts.empty:
        st.info("Aucune intervention enregistrée.")
    else:
        st.bar_chart(couts.set_index("mois")[["cout_predictif_tnd", "economie_estimee_tnd"]]
                     .rename(columns={"cout_predictif_tnd": "Coût prédictif (TND)",
                                      "economie_estimee_tnd": "Économie estimée (TND)"}),
                     stack=False, y_label="TND")
        tnd = lambda titre: st.column_config.NumberColumn(titre, format="%.3f")  # noqa: E731
        st.dataframe(couts, hide_index=True, width="stretch", column_config={
            "mois": "Mois",
            "nb_predictives": "Interventions prédictives",
            "cout_predictif_tnd": tnd("Coût prédictif (TND)"),
            "economie_estimee_tnd": tnd("Économie estimée (TND)"),
            "solde_tnd": tnd("Solde estimé (TND)"),
            "cout_toutes_natures_tnd": tnd("Coût toutes natures (TND)"),
        })
