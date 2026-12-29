from dataclasses import replace
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest

from smartcity_etl.validation import GRANDEURS_PAR_TYPE, LigneInvalide, Referentiel, dedoublonner, valider_ligne, verifier_entete

AIR = "00000000-0000-4000-8000-000000000001"


def ligne(**champs):
    base = {"uuid_capteur": AIR, "code_grandeur": "PM2.5",
            "instant": "2026-12-16T09:07:00+01:00", "valeur": "21.5"}
    base.update(champs)
    return base


def test_ligne_valide_normalisee(referentiel):
    r = valider_ligne(ligne(uuid_capteur=AIR.upper(), valeur=" 21.50 "), referentiel)
    assert r.uuid_capteur == AIR
    assert r.valeur == Decimal("21.5")
    assert r.instant == datetime(2026, 12, 16, 8, 7, tzinfo=timezone.utc)


def test_zero_et_utc_acceptes(referentiel):
    assert valider_ligne(ligne(valeur="0", instant="2026-12-16T08:07:00Z"), referentiel).valeur == 0


@pytest.mark.parametrize("champs, raison", [
    ({"uuid_capteur": "capteur-01"}, "uuid_capteur invalide"),
    ({"uuid_capteur": "00000000-0000-4000-8000-000000000099"}, "capteur inconnu"),
    ({"code_grandeur": "NO2"}, "grandeur inconnue"),
    ({"uuid_capteur": "00000000-0000-4000-8000-000000000031"}, "incompatible"),
    ({"instant": "2026-12-16 09:07:00"}, "sans fuseau"),
    ({"instant": "16/12/2026 09:07"}, "illisible"),
    ({"instant": "2026-12-17T13:00:01+01:00"}, "futur"),
    ({"valeur": "-0.1"}, "négative"),
    ({"valeur": "NaN"}, "non finie"),
    ({"valeur": "Infinity"}, "non finie"),
    ({"valeur": "12,5"}, "non numérique"),
    ({"valeur": ""}, "champ valeur vide"),
    ({"valeur": None}, "nombre de champs"),
])
def test_lignes_rejetees(referentiel, champs, raison):
    with pytest.raises(LigneInvalide, match=raison):
        valider_ligne(ligne(**champs), referentiel)


def test_champ_en_trop(referentiel):
    champs = ligne()
    champs[None] = ["en trop"]
    with pytest.raises(LigneInvalide, match="nombre de champs"):
        valider_ligne(champs, referentiel)


def test_instant_egal_a_maintenant_accepte(referentiel):
    valider_ligne(ligne(instant="2026-12-17T13:00:00+01:00"), referentiel)


@pytest.mark.parametrize("entete", [None, ["uuid_capteur", "instant", "valeur"],
                                    ["uuid_capteur", "code_grandeur", "valeur", "instant"]])
def test_entete_invalide(entete):
    with pytest.raises(LigneInvalide):
        verifier_entete(entete)


def test_dedoublonnage(referentiel):
    a = valider_ligne(ligne(), referentiel)
    meme_en_utc = valider_ligne(ligne(instant="2026-12-16T08:07:00Z", valeur="21.50"), referentiel)
    autre_valeur = valider_ligne(ligne(instant="2026-12-16T09:37:00+01:00", valeur="30"), referentiel)
    contradictoire = valider_ligne(ligne(instant="2026-12-16T09:37:00+01:00", valeur="31"), referentiel)
    uniques, ignorees, rejets = dedoublonner([(2, a), (3, meme_en_utc), (4, autre_valeur), (5, contradictoire)])
    assert [n for n, _ in uniques] == [2]
    assert ignorees == 1
    assert [n for n, _, _ in rejets] == [4, 5]
    assert "lignes 4, 5" in rejets[0][2]


def test_remplissage_plafonne():
    dechets = "00000000-0000-4000-8000-000000000003"
    ref = Referentiel({dechets: "déchets"}, frozenset({"REMPL"}), datetime(2026, 12, 17, tzinfo=timezone.utc))
    assert valider_ligne(ligne(uuid_capteur=dechets, code_grandeur="REMPL", valeur="100"), ref).valeur == 100
    with pytest.raises(LigneInvalide, match="maximum"):
        valider_ligne(ligne(uuid_capteur=dechets, code_grandeur="REMPL", valeur="100.1"), ref)


def test_releve_avant_installation(referentiel):
    capteur = ligne()["uuid_capteur"]
    ref = replace(referentiel, installations={capteur: date(2026, 12, 16)})
    # 23:30 UTC le 15 est déjà le 16 à Tunis.
    valider_ligne(ligne(instant="2026-12-15T23:30:00Z"), ref)
    with pytest.raises(LigneInvalide, match="installation"):
        valider_ligne(ligne(instant="2026-12-15T22:30:00Z"), ref)


def test_temperature_et_pietons():
    """Grandeurs de sql/11 : acceptées pour leur capteur, refusées ailleurs."""
    assert "TEMP" in GRANDEURS_PAR_TYPE["qualité de l’air"] and "PIETONS" in GRANDEURS_PAR_TYPE["trafic"]
    assert not any("TEMP" in g for t, g in GRANDEURS_PAR_TYPE.items() if t != "qualité de l’air")
