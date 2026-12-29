"""Validation des relevés CSV, sans accès à la base.

Format attendu (UTF-8, séparateur virgule, point décimal) :

    uuid_capteur,code_grandeur,instant,valeur
    00000000-0000-4000-8000-000000000031,DEBIT,2026-12-16T08:00:00+01:00,240

Chaque règle rejetée produit une raison lisible, reprise dans le fichier
de rejets. Les règles reprennent les contraintes de la base (valeur finie
et >= 0, clés étrangères) pour rejeter la ligne seule, au lieu de faire
échouer tout le fichier à l'insertion.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation

# Tunisie : UTC+1 toute l'année ; décalage fixe pour ne pas dépendre de tzdata sous Windows.
TUNIS = timezone(timedelta(hours=1))

COLONNES = ("uuid_capteur", "code_grandeur", "instant", "valeur")

# Grandeur que chaque type de capteur du parc peut produire. Une mesure
# PM2.5 venant d'un compteur de trafic signale une erreur d'appariement.
GRANDEURS_PAR_TYPE = {
    "qualité de l’air": frozenset({"PM2.5", "TEMP"}),
    "trafic": frozenset({"DEBIT", "PIETONS"}),
    "énergie": frozenset({"PUISS"}),
    "déchets": frozenset({"REMPL"}),
    "éclairage": frozenset({"ECL"}),
}


# Plafond physique, comme mesure_remplissage_max dans sql/09.
MAXIMUMS = {"REMPL": Decimal(100)}


@dataclass(frozen=True)
class Releve:
    uuid_capteur: str
    code_grandeur: str
    instant: datetime
    valeur: Decimal

    @property
    def cle(self) -> tuple[str, str, datetime]:
        return (self.uuid_capteur, self.code_grandeur, self.instant)


class LigneInvalide(ValueError):
    """La ligne ne peut pas être chargée ; le message est la raison du rejet."""


@dataclass(frozen=True)
class Referentiel:
    """Ce que la base connaît au moment du chargement."""

    capteurs: dict[str, str]  # uuid -> type
    grandeurs: frozenset[str]
    maintenant: datetime  # now() du serveur, avec fuseau
    installations: dict[str, date] = field(default_factory=dict)  # uuid -> date d'installation (Tunis)


def verifier_entete(entete: list[str] | None) -> None:
    if entete is None:
        raise LigneInvalide("fichier vide")
    noms = [n.strip() for n in entete]
    if noms != list(COLONNES):
        raise LigneInvalide(
            f"en-tête attendu {','.join(COLONNES)}, reçu {','.join(noms)}"
        )


def _uuid(texte: str) -> str:
    try:
        return str(uuid.UUID(texte))
    except ValueError:
        raise LigneInvalide(f"uuid_capteur invalide : {texte!r}") from None


def _instant(texte: str, maintenant: datetime) -> datetime:
    try:
        instant = datetime.fromisoformat(texte)
    except ValueError:
        raise LigneInvalide(f"instant illisible (ISO 8601 attendu) : {texte!r}") from None
    # Sans décalage, l'heure est ambiguë (UTC ? Tunis ?) : on refuse de deviner.
    if instant.tzinfo is None or instant.utcoffset() is None:
        raise LigneInvalide(f"instant sans fuseau horaire : {texte!r}")
    if instant > maintenant:
        raise LigneInvalide(f"instant dans le futur : {texte}")
    return instant


def _valeur(texte: str) -> Decimal:
    try:
        valeur = Decimal(texte)
    except InvalidOperation:
        raise LigneInvalide(f"valeur non numérique : {texte!r}") from None
    if not valeur.is_finite():
        raise LigneInvalide(f"valeur non finie : {texte}")
    if valeur < 0:
        raise LigneInvalide(f"valeur négative : {texte}")
    return valeur


def valider_ligne(champs: dict, ref: Referentiel) -> Releve:
    """Retourne le relevé normalisé ou lève LigneInvalide avec la raison."""
    if None in champs or any(champs.get(c) is None for c in COLONNES):
        raise LigneInvalide("nombre de champs incorrect")
    brut = {c: champs[c].strip() for c in COLONNES}
    for colonne, texte in brut.items():
        if not texte:
            raise LigneInvalide(f"champ {colonne} vide")

    capteur = _uuid(brut["uuid_capteur"])
    grandeur = brut["code_grandeur"]
    instant = _instant(brut["instant"], ref.maintenant)
    valeur = _valeur(brut["valeur"])

    if capteur not in ref.capteurs:
        raise LigneInvalide(f"capteur inconnu : {capteur}")
    if grandeur not in ref.grandeurs:
        raise LigneInvalide(f"grandeur inconnue : {grandeur}")
    type_capteur = ref.capteurs[capteur]
    if grandeur not in GRANDEURS_PAR_TYPE.get(type_capteur, frozenset()):
        raise LigneInvalide(f"grandeur {grandeur} incompatible avec un capteur de type {type_capteur}")
    if grandeur in MAXIMUMS and valeur > MAXIMUMS[grandeur]:
        raise LigneInvalide(f"valeur {valeur} au-dessus du maximum {MAXIMUMS[grandeur]} de {grandeur}")
    installation = ref.installations.get(capteur)
    if installation and instant.astimezone(TUNIS).date() < installation:
        raise LigneInvalide(f"instant antérieur à l'installation du capteur ({installation})")
    return Releve(capteur, grandeur, instant, valeur)


def dedoublonner(releves: list[tuple[int, Releve]]):
    """Sépare les doublons internes au fichier.

    Même clé et même valeur : la répétition est ignorée (relance d'un envoi).
    Même clé, valeur différente : toutes les occurrences sont rejetées, car
    on ne sait pas laquelle est juste.
    Retourne (uniques, repetitions_ignorees, rejets[(ligne, releve, raison)]).
    """
    par_cle: dict[tuple, list[tuple[int, Releve]]] = {}
    for ligne, releve in releves:
        par_cle.setdefault(releve.cle, []).append((ligne, releve))
    uniques, rejets, ignorees = [], [], 0
    for occurrences in par_cle.values():
        valeurs = {r.valeur for _, r in occurrences}
        if len(valeurs) == 1:
            uniques.append(occurrences[0])
            ignorees += len(occurrences) - 1
        else:
            lignes = ", ".join(str(n) for n, _ in occurrences)
            for ligne, releve in occurrences:
                rejets.append((ligne, releve, f"doublon contradictoire dans le fichier (lignes {lignes})"))
    uniques.sort(key=lambda x: x[0])
    rejets.sort(key=lambda x: x[0])
    return uniques, ignorees, rejets
