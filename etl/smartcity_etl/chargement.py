"""Extraction, validation et chargement de relevés CSV dans `mesure`.

Idempotence : la clé primaire de `mesure` (capteur, grandeur, instant)
identifie un relevé. Un relevé déjà présent avec la même valeur est compté
« déjà présent » et rien n'est écrit ; avec une valeur différente, la ligne
est rejetée : l'ETL n'écrase jamais une mesure enregistrée. Relancer le
script sur les mêmes fichiers ne modifie donc pas la base et réécrit à
l'identique le fichier de rejets.

Chaque fichier est chargé dans sa propre transaction : une erreur de base
annule ce fichier seulement.
"""
from __future__ import annotations

import csv
import logging
from dataclasses import dataclass, field
from pathlib import Path

import psycopg2
from psycopg2.extras import execute_values

from .validation import (
    COLONNES,
    LigneInvalide,
    Referentiel,
    Releve,
    dedoublonner,
    valider_ligne,
    verifier_entete,
)

journal = logging.getLogger("smartcity_etl.chargement")

COLONNES_REJETS = ("fichier", "ligne", *COLONNES, "raison")


@dataclass
class Bilan:
    fichier: str
    lues: int = 0
    inserees: int = 0
    deja_presentes: int = 0
    repetitions_ignorees: int = 0
    rejets: list[tuple[int, dict, str]] = field(default_factory=list)
    erreur: str | None = None

    @property
    def rejetees(self) -> int:
        return len(self.rejets)

    def resume(self) -> str:
        if self.erreur:
            return f"{self.fichier} : ÉCHEC ({self.erreur})"
        return (
            f"{self.fichier} : {self.lues} lues, {self.inserees} insérées, "
            f"{self.deja_presentes} déjà présentes, {self.repetitions_ignorees} répétitions ignorées, "
            f"{self.rejetees} rejetées"
        )


def lire_referentiel(cur) -> Referentiel:
    cur.execute("SELECT uuid_capteur::text, type, date_installation FROM capteur")
    lignes = cur.fetchall()
    capteurs = {u: t for u, t, _ in lignes}
    installations = {u: d for u, _, d in lignes}
    cur.execute("SELECT code_grandeur FROM grandeur")
    grandeurs = frozenset(r[0] for r in cur.fetchall())
    cur.execute("SELECT now()")
    return Referentiel(capteurs, grandeurs, cur.fetchone()[0], installations)


def _brut(releve: Releve) -> dict:
    return {
        "uuid_capteur": releve.uuid_capteur,
        "code_grandeur": releve.code_grandeur,
        "instant": releve.instant.isoformat(),
        "valeur": str(releve.valeur),
    }


def extraire_et_valider(chemin: Path, ref: Referentiel, bilan: Bilan) -> list[tuple[int, Releve]]:
    valides: list[tuple[int, Releve]] = []
    with chemin.open(encoding="utf-8-sig", newline="") as flux:
        lecteur = csv.DictReader(flux)
        verifier_entete(lecteur.fieldnames)
        for champs in lecteur:
            if not any((v or "").strip() for k, v in champs.items() if k is not None) and None not in champs:
                continue  # ligne vide
            bilan.lues += 1
            ligne = lecteur.line_num
            try:
                valides.append((ligne, valider_ligne(champs, ref)))
            except LigneInvalide as exc:
                brut = {c: (champs.get(c) or "") for c in COLONNES}
                bilan.rejets.append((ligne, brut, str(exc)))
    return valides


def _charger(cur, releves: list[tuple[int, Releve]], bilan: Bilan) -> None:
    cur.execute(
        "CREATE TEMP TABLE IF NOT EXISTS etl_lot (ligne int, uuid_capteur uuid, code_grandeur text,"
        " instant timestamptz, valeur numeric) ON COMMIT DELETE ROWS"
    )
    cur.execute("TRUNCATE etl_lot")
    execute_values(
        cur,
        "INSERT INTO etl_lot VALUES %s",
        [(n, r.uuid_capteur, r.code_grandeur, r.instant, r.valeur) for n, r in releves],
    )
    # Relevés déjà enregistrés : identiques (rien à faire) ou en conflit (rejet).
    cur.execute(
        "SELECT l.ligne, l.valeur = m.valeur, m.valeur FROM etl_lot l"
        " JOIN mesure m USING (uuid_capteur, code_grandeur, instant) ORDER BY l.ligne"
    )
    par_ligne = dict(releves)
    for ligne, identique, existante in cur.fetchall():
        if identique:
            bilan.deja_presentes += 1
        else:
            bilan.rejets.append(
                (ligne, _brut(par_ligne[ligne]), f"conflit : valeur déjà enregistrée {existante}")
            )
    # ON CONFLICT couvre une insertion concurrente entre la lecture et l'écriture.
    cur.execute(
        "INSERT INTO mesure (uuid_capteur, code_grandeur, instant, valeur)"
        " SELECT uuid_capteur, code_grandeur, instant, valeur FROM etl_lot l"
        " WHERE NOT EXISTS (SELECT FROM mesure m WHERE (m.uuid_capteur, m.code_grandeur, m.instant)"
        "                   = (l.uuid_capteur, l.code_grandeur, l.instant))"
        " ON CONFLICT DO NOTHING"
    )
    bilan.inserees = cur.rowcount


def ecrire_rejets(bilan: Bilan, dossier: Path) -> Path | None:
    cible = dossier / f"{Path(bilan.fichier).stem}_rejets.csv"
    if not bilan.rejets:
        cible.unlink(missing_ok=True)  # un ancien fichier de rejets ne vaut plus
        return None
    dossier.mkdir(parents=True, exist_ok=True)
    temporaire = cible.with_suffix(".tmp")
    with temporaire.open("w", encoding="utf-8", newline="") as flux:
        ecrivain = csv.writer(flux)
        ecrivain.writerow(COLONNES_REJETS)
        for ligne, brut, raison in sorted(bilan.rejets, key=lambda r: r[0]):
            ecrivain.writerow([bilan.fichier, ligne, *(brut[c] for c in COLONNES), raison])
    temporaire.replace(cible)
    return cible


def charger_fichier(conn, chemin: Path, dossier_rejets: Path) -> Bilan:
    bilan = Bilan(chemin.name)
    try:
        with conn:  # une transaction par fichier
            with conn.cursor() as cur:
                ref = lire_referentiel(cur)
                valides = extraire_et_valider(chemin, ref, bilan)
                uniques, bilan.repetitions_ignorees, doublons = dedoublonner(valides)
                bilan.rejets += [(n, _brut(r), raison) for n, r, raison in doublons]
                if uniques:
                    _charger(cur, uniques, bilan)
    except LigneInvalide as exc:  # en-tête invalide : fichier entier refusé
        bilan.erreur = str(exc)
    except (OSError, UnicodeDecodeError, csv.Error) as exc:
        bilan.erreur = f"lecture impossible : {exc}"
    except psycopg2.Error as exc:  # transaction du fichier annulée
        bilan.erreur = f"erreur de base ({exc.pgcode}) : {str(exc).strip()}"
    if bilan.erreur:
        journal.error(bilan.resume())
        return bilan
    ecrire_rejets(bilan, dossier_rejets)
    journal.info(bilan.resume())
    return bilan


def fichiers_csv(chemins: list[Path]) -> list[Path]:
    trouves: list[Path] = []
    for chemin in chemins:
        if chemin.is_dir():
            trouves += sorted(p for p in chemin.glob("*.csv") if p.is_file())
        else:
            trouves.append(chemin)
    return trouves
