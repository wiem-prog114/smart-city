"""Accès en lecture seule à la base Smart City pour le tableau de bord.

Sources lues : les six vues du contrat (docs/contrat_vues.md), les trois
requêtes de sql/07_analyses.sql, lues dans le fichier pour ne pas en diverger,
et, si l'extension est chargée, le schéma pilotage de sql/10. La session est ouverte en lecture seule côté serveur.

Connexion : variables libpq (PGHOST, PGPORT, PGUSER, PGDATABASE), complétées
par frontend/.env si présent. Le mot de passe n'est jamais dans le dépôt :
libpq le lit dans %APPDATA%\\postgresql\\pgpass.conf.
"""
from __future__ import annotations

import os
import re
from decimal import Decimal
from pathlib import Path

import pandas as pd
import psycopg2
from dotenv import load_dotenv

RACINE_FRONTEND = Path(__file__).resolve().parent
FICHIER_ANALYSES = RACINE_FRONTEND.parent / "sql" / "07_analyses.sql"
BASE_PAR_DEFAUT = "smart_city_q9"

# Colonnes figées par le contrat, dans l'ordre.
CONTRAT = {
    "v_carte_pollution": ["uuid_capteur", "latitude", "longitude", "arrondissement", "pm25_moyen"],
    "v_zones_polluees": ["arrondissement", "pm25_moyen"],
    "v_disponibilite": ["arrondissement", "actifs", "total", "taux_pct"],
    "v_predictif_mois": ["nb_interventions", "economie_tnd"],
    "v_citoyens_engages": ["id_citoyen", "nom", "score_engagement"],
    "v_trajets_co2": ["id_trajet", "plaque", "origine", "destination", "economie_co2_kg"],
}


class BaseInjoignable(Exception):
    """Serveur ou base inaccessible : le message s'affiche tel quel."""


def charger_env() -> None:
    """Lit frontend/.env ; les variables déjà définies dans la session restent prioritaires."""
    load_dotenv(RACINE_FRONTEND / ".env", override=False)


def nom_base() -> str:
    return os.environ.get("PGDATABASE") or BASE_PAR_DEFAUT


def connecter():
    """Connexion en lecture seule (autocommit) ; BaseInjoignable si le serveur ne répond pas."""
    charger_env()
    base = nom_base()
    try:
        conn = psycopg2.connect(
            dbname=base,
            application_name="smartcity_frontend",
            client_encoding="UTF8",
            connect_timeout=5,
            options="-c default_transaction_read_only=on",
        )
    except psycopg2.OperationalError as exc:
        texte = str(exc).strip()
        detail = texte.splitlines()[0] if texte else "erreur inconnue"
        hote = os.environ.get("PGHOST", "localhost")
        port = os.environ.get("PGPORT", "5432")
        raise BaseInjoignable(
            f"Base « {base} » injoignable sur {hote}:{port} ({detail}). "
            "Vérifier que le serveur PostgreSQL est démarré, les variables PGHOST, "
            "PGPORT, PGUSER, PGDATABASE (ou frontend/.env) et le mot de passe dans "
            "%APPDATA%\\postgresql\\pgpass.conf."
        ) from exc
    conn.set_session(readonly=True, autocommit=True)
    return conn


def _en_dataframe(cur) -> pd.DataFrame:
    colonnes = [d.name for d in cur.description]
    df = pd.DataFrame(cur.fetchall(), columns=colonnes)
    # numeric -> Decimal : converti en float pour les calculs et graphiques.
    for col in colonnes:
        if df[col].map(lambda v: isinstance(v, Decimal)).any():
            df[col] = df[col].map(lambda v: None if v is None else float(v)).astype("float64")
    return df


def _lire(conn, requete: str) -> pd.DataFrame:
    with conn.cursor() as cur:
        cur.execute(requete)
        return _en_dataframe(cur)


# --- Les six vues (requêtes de sql/05_queries.sql, sans arrondi SQL) -------

def carte_pollution(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT uuid_capteur, latitude, longitude, arrondissement, pm25_moyen "
                       "FROM v_carte_pollution ORDER BY arrondissement, uuid_capteur")


def zones_polluees(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, pm25_moyen FROM v_zones_polluees "
                       "ORDER BY pm25_moyen DESC, arrondissement")


def disponibilite(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, actifs, total, taux_pct FROM v_disponibilite "
                       "ORDER BY arrondissement")


def predictif_mois(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT nb_interventions, economie_tnd FROM v_predictif_mois")


def citoyens_engages(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT id_citoyen, nom, score_engagement FROM v_citoyens_engages "
                       "ORDER BY score_engagement DESC, id_citoyen")


def trajets_co2(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT id_trajet, plaque, origine, destination, economie_co2_kg "
                       "FROM v_trajets_co2 ORDER BY economie_co2_kg DESC, id_trajet")


# --- Les trois analyses de sql/07_analyses.sql -----------------------------

def requetes_analyses(chemin: Path = FICHIER_ANALYSES) -> list[str]:
    """Les requêtes du fichier, sans commentaires, dans l'ordre du fichier."""
    texte = chemin.read_text(encoding="utf-8")
    sans_commentaires = "\n".join(re.sub(r"--.*$", "", ligne) for ligne in texte.splitlines())
    requetes = [r.strip() for r in sans_commentaires.split(";") if r.strip()]
    if len(requetes) != 3 or not all(re.match(r"(?i)(select|with)\b", r) for r in requetes):
        raise ValueError(f"{chemin} : 3 requêtes SELECT attendues, {len(requetes)} trouvées")
    return requetes


def profil_horaire(conn) -> pd.DataFrame:
    return _lire(conn, requetes_analyses()[0])


def capteurs_muets(conn) -> pd.DataFrame:
    return _lire(conn, requetes_analyses()[1])


def cout_economie_mois(conn) -> pd.DataFrame:
    return _lire(conn, requetes_analyses()[2])


# --- Extension facultative : schéma pilotage de sql/10_analyses_avancees.sql

SEUIL_EPISODE = 25  # µg/m³, valeur par défaut de pilotage.episodes_pollution


def pilotage_present(conn) -> bool:
    """L'extension est-elle chargée, et lisible par le rôle connecté ?"""
    with conn.cursor() as cur:
        cur.execute("SELECT count(*) = 4 AND bool_and(has_table_privilege(c.oid, 'SELECT')) "
                    "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                    "WHERE n.nspname = 'pilotage' AND has_schema_privilege(n.oid, 'USAGE') "
                    "AND c.relname IN ('v_positions_actuelles', 'v_priorite_maintenance', "
                    "'v_zones_sans_sonde', 'v_validation_estimation')")
        return bool(cur.fetchone()[0])


def positions_actuelles(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT plaque, type, energie, instant, latitude, longitude "
                       "FROM pilotage.v_positions_actuelles ORDER BY plaque")


def episodes_pollution(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, debut, fin, duree_h, pm25_moyen, pm25_pic "
                       f"FROM pilotage.episodes_pollution({SEUIL_EPISODE}, 7)")


def priorite_maintenance(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT uuid_capteur, arrondissement, type, statut, score, motifs, "
                       "points_etat, points_visite, points_pannes, points_ecarts "
                       "FROM pilotage.v_priorite_maintenance ORDER BY score DESC, uuid_capteur")


def zones_sans_sonde(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, latitude, longitude, pm25_estime "
                       "FROM pilotage.v_zones_sans_sonde ORDER BY arrondissement")


def validation_estimation(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, pm25_mesure, pm25_estime, erreur "
                       "FROM pilotage.v_validation_estimation ORDER BY erreur, arrondissement")


# --- Extension facultative : schéma vie de sql/11_vie_quotidienne.sql ------

def vie_presente(conn) -> bool:
    with conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM pg_namespace WHERE nspname = 'vie' "
                    "AND has_schema_privilege(oid, 'USAGE')")
        return bool(cur.fetchone()[0])


def quartiers(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, latitude, longitude FROM vie.v_quartiers ORDER BY arrondissement")


def chaleur(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, temperature, maximum_24h FROM vie.v_chaleur "
                       "ORDER BY temperature DESC, arrondissement")


def passages(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, code_grandeur, par_heure, heure_pointe FROM vie.v_passages "
                       "ORDER BY code_grandeur, par_heure DESC, arrondissement")


def dechets(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, remplissage_pct, bacs FROM vie.v_dechets "
                       "ORDER BY remplissage_pct DESC, arrondissement")


def electricite(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, puissance FROM vie.v_electricite ORDER BY puissance DESC, arrondissement")


def eclairage(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT arrondissement, lux_nuit FROM vie.v_eclairage ORDER BY arrondissement")


def consultations(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT intitule, date_consultation::text, participants FROM vie.v_consultations "
                       "ORDER BY date_consultation DESC LIMIT 3")


def departs(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT origine, destination, date_depart, type FROM vie.v_departs ORDER BY date_depart")


def durees(conn) -> pd.DataFrame:
    return _lire(conn, "SELECT origine, destination, trajets, duree_min FROM vie.v_durees "
                       "ORDER BY origine, duree_min, destination")


# --- Mode direct (facultatif) : schéma direct de simulateur/direct.sql ------

def etat_direct(conn) -> dict | None:
    """Origine du flux et heure de départ, ou None si la base n'est pas en direct."""
    with conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM pg_namespace WHERE nspname = 'direct' "
                    "AND has_schema_privilege(oid, 'USAGE')")
        if not cur.fetchone()[0]:
            return None
        cur.execute("SELECT libelle, demarre_le FROM direct.source")
        libelle, demarre_le = cur.fetchone()
    return {"libelle": libelle, "demarre_le": demarre_le.isoformat()}


def ecouter_direct():
    """Connexion en lecture seule abonnée au canal « direct »."""
    conn = connecter()
    with conn.cursor() as cur:
        cur.execute("LISTEN direct")
    return conn


def reprise_direct() -> dict:
    """Les dernières minutes, pour une page ouverte en cours de route."""
    conn = connecter()
    try:
        if etat_direct(conn) is None:
            return {"releves": [], "traces": []}
        releves = _lire(conn, "SELECT capteur::text, zone, instant, valeur FROM direct.v_releves_recents "
                              "ORDER BY instant")
        traces = _lire(conn, "SELECT plaque, instant, latitude, longitude FROM direct.v_traces_recentes "
                             "ORDER BY instant")
    finally:
        conn.close()
    return {nom: [{**ligne, "instant": ligne["instant"].isoformat()} for ligne in df.to_dict("records")]
            for nom, df in (("releves", releves), ("traces", traces))}


# --- Présentation ----------------------------------------------------------

# Les données de démonstration sont datées au chargement : une base chargée la
# veille n'a presque plus de relevés dans la fenêtre de 24 h des vues.
CONSEIL_FRAICHEUR = ("Les données de démonstration sont datées au chargement : "
                     "rechargez la base (voir frontend/README.md) ou lancez l'ETL.")
MESSAGE_SANS_PM25 = f"Aucune mesure PM2.5 dans les dernières 24 h. {CONSEIL_FRAICHEUR}"
MESSAGE_SANS_PM25_7J = f"Aucune mesure PM2.5 sur les 7 derniers jours. {CONSEIL_FRAICHEUR}"
MESSAGE_ARRONDISSEMENT_VIDE = "Aucune mesure récente pour cet arrondissement"
VIDE = "—"  # valeur absente (NULL, aucun résultat), jamais confondue avec 0


def message_carte(carte_ville: pd.DataFrame, carte_filtree: pd.DataFrame) -> str | None:
    """Message à afficher à la place de la carte, ou None s'il y a des points.

    Ville entière sans mesure : message de fraîcheur ; seul l'arrondissement
    choisi est vide : message propre au filtre.
    """
    if carte_ville.empty:
        return MESSAGE_SANS_PM25
    if carte_filtree.empty:
        return MESSAGE_ARRONDISSEMENT_VIDE
    return None


def zone_la_plus_polluee(zones: pd.DataFrame) -> tuple[str, str]:
    """(libellé, valeur) du KPI ; « — » si v_zones_polluees est vide.

    zones est trié par PM2.5 décroissant (voir zones_polluees).
    """
    libelle = "Zone la plus polluée (24 h)"
    if zones.empty:
        return libelle, VIDE
    pire = zones.iloc[0]
    return f"{libelle} : {pire['arrondissement']}", f"{pire['pm25_moyen']:.1f} µg/m³"


def format_tnd(valeur) -> str:
    """Montant en TND, 3 décimales (millimes) ; 0 reste 0, NULL devient « — »."""
    if valeur is None or pd.isna(valeur):
        return VIDE
    return f"{valeur:,.3f} TND".replace(",", " ")


def valeurs_predictif(predictif: pd.DataFrame) -> tuple[str, str]:
    """(nombre, économie) du KPI. (0, 0) est un vrai résultat, affiché tel quel."""
    if predictif.empty:  # la vue renvoie toujours une ligne : garde-fou seulement
        return VIDE, VIDE
    ligne = predictif.iloc[0]
    return str(int(ligne["nb_interventions"])), format_tnd(ligne["economie_tnd"])


def format_taux(valeur) -> str:
    """Taux NULL (zone sans capteur, 0/0) : « — », jamais 0 %."""
    if valeur is None or pd.isna(valeur):
        return VIDE
    return f"{valeur:.2f} %"


def taux_global(dispo: pd.DataFrame) -> float | None:
    """100 × actifs / total sur les lignes données ; None si aucun capteur
    (y compris un tableau vide)."""
    total = dispo["total"].sum()
    return None if total == 0 else 100.0 * dispo["actifs"].sum() / total


def format_silence(duree) -> str:
    """Durée depuis le dernier relevé, en heures et minutes ; « jamais relevé » si NULL."""
    if duree is None or pd.isna(duree):
        return "jamais relevé"
    minutes = int(pd.Timedelta(duree).total_seconds() // 60)
    return f"{minutes // 60} h {minutes % 60:02d} min"
