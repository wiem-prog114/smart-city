"""Le monde simulé : capteurs, véhicules, pannes et réparations, en temps réel.

Rien n'est accéléré. Un capteur est enregistré une fois par minute et montre sa
valeur du moment toutes les trois secondes, un véhicule donne sa
position toutes les deux secondes en suivant les vraies rues de Sousse, une
réparation de cinq minutes dure cinq minutes.

Tout passe par les chemins du projet : les relevés par l'ETL (fichier CSV,
validation, rejets), le reste par des transactions que la base contrôle.
"""
from __future__ import annotations

import csv
import json
import math
import random
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg2

RACINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RACINE / "etl"))
from smartcity_etl.chargement import charger_fichier  # noqa: E402

PERIODE_CAPTEUR = 60  # s entre deux relevés d'un même capteur
PERIODE_POSITION = 2
PERIODE_INSTANT = 3  # s entre deux valeurs du moment, montrées mais pas enregistrées
# Frémissement d'une valeur du moment autour du dernier relevé : (écart-type, décimales).
FREMISSEMENT = {"PM2.5": (0.6, 1), "TEMP": (0.12, 1), "DEBIT": (6, 0), "PIETONS": (6, 0),
                "PUISS": (0.15, 1), "ECL": (12, 0), "REMPL": (0.1, 1)}
ACCELERATION = 1.0  # m/s², confortable pour des passagers
FREINAGE = 1.3
GAIN_CO2 = {"Navette autonome": 0.17, "Utilitaire autonome": 0.09, "Bus municipal": 0.32}  # kg/km, docs/hypotheses.md
GRANDEUR = {"qualité de l’air": "PM2.5", "trafic": "DEBIT", "énergie": "PUISS", "déchets": "REMPL", "éclairage": "ECL"}
SONDES_NORD = (("00000000-0000-4000-8000-000000000041", 35.8528, 10.6116),
               ("00000000-0000-4000-8000-000000000042", 35.8442, 10.6068))


def metres(a, b) -> float:
    return math.hypot((a[1] - b[1]) * 111320 * math.cos(math.radians(35.82)), (a[0] - b[0]) * 110950)


class Vehicule:
    """Suit sa ligne : accélère, freine avant les virages et les feux, marque l'arrêt."""

    def __init__(self, plaque: str, type_: str, ligne: dict, hasard: random.Random):
        self.plaque, self.type, self.hasard = plaque, type_, hasard
        self.boucle, self.rang = ligne["boucle"], -1
        self.pause = 0.0
        self.vitesse = 0.0
        self._prendre(ligne["approche"])

    def _prendre(self, etape: dict) -> None:
        self.etape, self.depart = etape, None
        self.points = [(p[0], p[1]) for p in etape["points"]]
        plafond = 40 if "autonome" in self.type else 50  # km/h
        self.limites = [min(plafond, p[2]) / 3.6 for p in etape["points"]]
        self.cumul = [0.0]
        for a, b in zip(self.points, self.points[1:]):
            self.cumul.append(self.cumul[-1] + metres(a, b))
        self.s, self.i = 0.0, 0
        # Obstacles : (distance, vitesse à ne pas dépasser, pause en secondes).
        self.obstacles = [(self.cumul[-1], 0.0, 0.0)]
        for i in range(1, len(self.points) - 1):
            a, b, c = self.points[i - 1:i + 2]
            cap = lambda p, q: math.atan2((q[1] - p[1]) * 0.81, q[0] - p[0])  # noqa: E731
            virage = abs((cap(b, c) - cap(a, b) + math.pi) % (2 * math.pi) - math.pi)
            if virage > math.radians(20):
                self.obstacles.append((self.cumul[i], (12 if virage > math.radians(55) else 25) / 3.6, 0.0))
        feu = self.hasard.uniform(250, 700)
        while feu < self.cumul[-1] - 80:
            if self.hasard.random() < 0.45:
                self.obstacles.append((feu, 0.0, self.hasard.uniform(6, 22)))
            feu += self.hasard.uniform(350, 900)
        self.obstacles.sort()

    @property
    def position(self) -> tuple[float, float]:
        i = min(self.i, len(self.points) - 2)
        a, b = self.points[i], self.points[i + 1]
        longueur = self.cumul[i + 1] - self.cumul[i]
        t = 0.0 if longueur == 0 else min(1.0, max(0.0, (self.s - self.cumul[i]) / longueur))
        return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t

    def avancer(self, dt: float, maintenant: datetime) -> dict | None:
        """Avance de dt secondes ; renvoie le trajet terminé quand le véhicule arrive."""
        while dt > 1e-9:
            pas = min(0.25, dt)
            dt -= pas
            if self.pause > 0:
                self.pause -= pas
                continue
            if self.depart is None:
                self.depart = maintenant
            cible = self.limites[min(self.i, len(self.limites) - 1)]
            for s, v, _ in self.obstacles:
                cible = min(cible, math.sqrt(v * v + 2 * FREINAGE * max(0.0, s - self.s)))
            self.vitesse += max(-3 * FREINAGE * pas, min(ACCELERATION * pas, cible - self.vitesse))
            self.vitesse = max(self.vitesse, 0.4)  # termine l'approche d'un arrêt au pas
            self.s += self.vitesse * pas
            while self.i < len(self.points) - 2 and self.s >= self.cumul[self.i + 1]:
                self.i += 1
            while self.obstacles and self.s >= self.obstacles[0][0] - 0.3:
                _, v, pause = self.obstacles.pop(0)
                if v == 0:
                    self.vitesse, self.pause = 0.0, pause
            if not self.obstacles:
                fini, depart = self.etape, self.depart
                self.rang = (self.rang + 1) % len(self.boucle)
                self._prendre(self.boucle[self.rang])
                self.pause = self.hasard.uniform(65, 100)  # montée et descente ; plus d'une minute entre deux trajets
                return {"etape": fini, "depart": depart}
        return None


class Simulation:
    def __init__(self, conn, dossier: Path, graine: int | None = None, dire=print):
        self.conn, self.dossier, self.dire = conn, dossier, dire
        self.hasard = random.Random(graine)
        self.erreurs = 0
        lignes = json.loads((Path(__file__).parent / "itineraires.json").read_text(encoding="utf-8"))["lignes"]
        with conn, conn.cursor() as cur:
            cur.execute("SELECT plaque, type FROM vehicule WHERE plaque = ANY(%s) ORDER BY plaque", (list(lignes),))
            self.vehicules = [Vehicule(p, t, lignes[p], self.hasard) for p, t in cur.fetchall()]
            cur.execute("SELECT count(*) > 0 FROM grandeur WHERE code_grandeur = 'TEMP'")  # sql/11
            self.vie = cur.fetchone()[0]
            cur.execute("SELECT matricule FROM technicien ORDER BY matricule")
            self.occupes = {m: 0.0 for m, in cur.fetchall()}
        self.niveaux: dict[str, float] = {}
        self.prochains: dict[str, float] = {}
        self.capteurs: dict[str, dict] = {}
        self.reperes: dict[tuple[str, str], float] = {}  # dernier relevé de chaque grandeur
        self.instants: dict[tuple[str, str], float] = {}
        self.prochain_instant = 0.0
        self.fremir = random.Random(graine)
        self.lire_capteurs(0.0)
        self.t = 0.0
        # Agenda : (échéance en secondes, action). Une action peut en planifier d'autres.
        self.agenda = [(18.0, self.releve_errone), (75.0, self.equiper_nord),
                       (130.0, self.intervention_predictive), (170.0, self.panne)]

    # --- Capteurs -----------------------------------------------------------

    def lire_capteurs(self, t: float) -> None:
        """Les capteurs qui émettent : actifs, et déjà entendus depuis moins de 24 h."""
        with self.conn, self.conn.cursor() as cur:
            cur.execute("SELECT c.uuid_capteur::text, c.type, c.code_arrondissement, a.nom FROM capteur c "
                        "JOIN arrondissement a USING (code_arrondissement) WHERE c.statut = 'actif' "
                        "AND (c.uuid_capteur::text = ANY(%s) OR EXISTS (SELECT FROM mesure m WHERE "
                        "m.uuid_capteur = c.uuid_capteur AND m.instant > now() - interval '24 hours'))",
                        ([s[0] for s in SONDES_NORD],))
            self.capteurs = {u: {"type": ty, "code": co, "zone": z} for u, ty, co, z in cur.fetchall()}
        for u in self.capteurs:
            # Des départs décalés : les relevés arrivent un par un, pas en rafale.
            self.prochains.setdefault(u, t + self.hasard.uniform(1, PERIODE_CAPTEUR))

    def valeur(self, cur, uuid: str) -> float:
        """Prolonge les données de démonstration sans rupture : même profil, avec inertie et bruit."""
        c = self.capteurs[uuid]
        heure = datetime.now(timezone(timedelta(hours=1)))  # Tunis, UTC+1 toute l'année
        h = heure.hour + heure.minute / 60
        if c["type"] == "qualité de l’air":
            # Moyenne du générateur sur une heure : sa tendance, sans son bruit au quart d'heure.
            cur.execute("SELECT avg(demo.pm25(%s, %s, now() - n * interval '15 minutes')) FROM generate_series(0, 3) n",
                        (c["code"], int(uuid[-2:])))
            cible, bruit, inertie = float(cur.fetchone()[0]), 1.3, 0.35
        elif c["type"] == "trafic":
            cur.execute("SELECT demo.debit(%s, %s, now())", (c["code"], int(uuid[-2:])))
            cible, bruit, inertie = float(cur.fetchone()[0]), 9.0, 0.6
        elif c["type"] == "énergie":
            cur.execute("SELECT demo.puissance(%s, %s, now())", (c["code"], int(uuid[-2:])))
            cible, bruit, inertie = float(cur.fetchone()[0]), 0.2, 0.3
        elif c["type"] == "déchets":
            # Un point par heure, comme dans la démo, puis la collecte vide le bac.
            if uuid not in self.niveaux:
                cur.execute("SELECT valeur FROM mesure WHERE uuid_capteur = %s AND code_grandeur = 'REMPL' "
                            "ORDER BY instant DESC LIMIT 1", (uuid,))
                self.niveaux[uuid] = float(cur.fetchone()[0])
            ancien = self.niveaux[uuid]
            cible, bruit, inertie = 25.0 if ancien >= 73 else ancien + 1 / 60, 0.0, 1.0
        else:
            cible, bruit, inertie = (2100, 60.0, 0.5) if 7 <= h < 18 else (25, 1.0, 0.5)
        avant = self.niveaux.get(uuid, cible)
        self.niveaux[uuid] = max(0.0, avant + (cible - avant) * inertie + self.hasard.gauss(0, bruit))
        return round(self.niveaux[uuid], 1)

    def mesurer(self, cur, u: str) -> list[tuple[str, str, float]]:
        """Ce qu'un capteur relève maintenant : une ou deux grandeurs."""
        c = self.capteurs[u]
        lignes = [(u, GRANDEUR[c["type"]], self.valeur(cur, u))]
        fonction, grandeur = {"qualité de l’air": ("temperature", "TEMP"), "trafic": ("pietons", "PIETONS")}.get(
            c["type"], (None, None))
        if self.vie and fonction:
            cur.execute(f"SELECT demo.{fonction}(%s, %s, now())", (c["code"], int(u[-2:])))
            lignes.append((u, grandeur, float(cur.fetchone()[0])))
        for _, g, v in lignes:
            self.reperes[u, g] = self.instants[u, g] = v
        return lignes

    def montrer(self, t: float) -> None:
        """La valeur du moment de chaque capteur. Rien n'est écrit : la base garde un relevé par minute."""
        if t < self.prochain_instant:
            return
        self.prochain_instant = max(self.prochain_instant + PERIODE_INSTANT, t + PERIODE_INSTANT / 2)
        with self.conn, self.conn.cursor() as cur:
            for u, c in self.capteurs.items():
                if (u, GRANDEUR[c["type"]]) not in self.reperes:
                    self.mesurer(cur, u)
            valeurs, communs = [], {}  # un même mouvement par zone : l'air ou le trafic bougent ensemble
            for (u, g), repere in self.reperes.items():
                if u not in self.capteurs:
                    continue  # en panne : il n'envoie plus rien
                ecart, decimales = FREMISSEMENT[g]
                avant = self.instants[u, g]
                cle = self.capteurs[u]["code"], g
                if cle not in communs:
                    communs[cle] = self.fremir.gauss(0, ecart)
                commun = communs[cle]
                v = round(max(0.0, avant + 0.3 * (repere - avant) + commun + self.fremir.gauss(0, ecart)), decimales)
                if v == round(avant, decimales):  # un appareil réel ne donne presque jamais deux fois le même chiffre
                    v = round(v + (1 if v < repere or v == 0 else -1) * 10 ** -decimales, decimales)
                self.instants[u, g] = v
                valeurs.append((u[-4:], self.capteurs[u]["code"], g, v))
            cur.execute("SELECT pg_notify('direct', %s)", (json.dumps(
                {"table": "instantane", "operation": "lecture", "nombre": len(valeurs), "lignes": [],
                 "zones": {c["code"]: c["zone"] for c in self.capteurs.values()}, "valeurs": valeurs},
                ensure_ascii=False, separators=(",", ":")),))

    def relever(self, t: float) -> None:
        dus = [u for u, quand in self.prochains.items() if quand <= t and u in self.capteurs]
        if not dus:
            return
        with self.conn, self.conn.cursor() as cur:
            lignes = [x for u in dus for x in self.mesurer(cur, u)]
        for u in dus:
            self.prochains[u] = t + PERIODE_CAPTEUR + self.hasard.uniform(-3, 3)
        self.charger(lignes)

    def charger(self, lignes: list[tuple[str, str, float]]) -> None:
        """Dépose un CSV et le confie à l'ETL, comme le ferait une passerelle de capteurs."""
        chemin = self.dossier / f"flux_{time.time_ns()}.csv"
        with chemin.open("w", encoding="utf-8", newline="") as f:
            ecrivain = csv.writer(f)
            ecrivain.writerow(("uuid_capteur", "code_grandeur", "instant", "valeur"))
            for u, g, v in lignes:
                ecrivain.writerow((u, g, datetime.now(timezone.utc).isoformat(), v))
        bilan = charger_fichier(self.conn, chemin, self.dossier / "rejets")
        chemin.unlink()
        if bilan.erreur:
            raise RuntimeError(bilan.erreur)
        for _, brut, raison in bilan.rejets:
            self.signaler_rejet("ETL", raison, brut["uuid_capteur"], f"{brut['code_grandeur']} = {brut['valeur']}")

    def signaler_rejet(self, par: str, raison: str, capteur: str | None = None, ecriture: str = "") -> None:
        """Un rejet n'écrit aucune ligne : seul le simulateur peut l'annoncer."""
        zone = self.capteurs.get(capteur or "", {}).get("zone")
        with self.conn, self.conn.cursor() as cur:
            cur.execute("SELECT pg_notify('direct', %s)", (json.dumps(
                {"table": "rejet", "operation": "rejet", "nombre": 1, "lignes": [
                    {"par": par, "raison": raison[:300], "capteur": capteur, "zone": zone, "ecriture": ecriture,
                     "instant": datetime.now(timezone.utc).isoformat()}]}, ensure_ascii=False),))
        self.dire(f"refusé par {par} : {raison}")

    # --- Événements -----------------------------------------------------------

    def planifier(self, delai: float, action) -> None:
        self.agenda.append((self.t + delai, action))

    def releve_errone(self) -> None:
        """Un appareil déréglé : l'ETL doit refuser son relevé."""
        trafic = [u for u, c in self.capteurs.items() if c["type"] == "trafic"]
        air = [u for u, c in self.capteurs.items() if c["type"] == "qualité de l’air"]
        choix = []
        if trafic:
            choix.append((self.hasard.choice(trafic), "PM2.5", 512.0))
        if air:
            choix.append((self.hasard.choice(air), "PM2.5", -round(self.hasard.uniform(1, 9), 1)))
        if choix:
            self.charger([self.hasard.choice(choix)])
        self.planifier(self.hasard.uniform(45, 90), self.releve_errone)

    def equiper_nord(self) -> None:
        """Sousse Nord reçoit deux sondes d'air : l'estimation va laisser place à une mesure."""
        def poser(cur):
            for u, lat, lon in SONDES_NORD:
                cur.execute("INSERT INTO capteur (uuid_capteur, type, latitude, longitude, statut, date_installation, "
                            "id_proprietaire, code_arrondissement) SELECT %s, 'qualité de l’air', %s, %s, 'actif', "
                            "(now() AT TIME ZONE 'Africa/Tunis')::date, id_proprietaire, 'SNO' FROM capteur "
                            "WHERE uuid_capteur = '00000000-0000-4000-8000-000000000001' ON CONFLICT DO NOTHING", (u, lat, lon))
        if self.ecrire(poser, "deux sondes d'air installées à Sousse Nord"):
            self.lire_capteurs(self.t)
            for n, (u, *_) in enumerate(SONDES_NORD):
                self.prochains[u] = self.t + 5 + 4 * n

    def _equipe(self, duree_s: float) -> tuple[str, str] | None:
        libres = [m for m, jusqua in self.occupes.items() if jusqua <= self.t]
        if len(libres) < 2:
            return None
        intervenant, validateur = self.hasard.sample(libres, 2)
        self.occupes[intervenant] = self.t + duree_s + 60
        return intervenant, validateur

    def _intervenir(self, cur, uuid, equipe, nature, duree, economie=None) -> int:
        cur.execute("INSERT INTO intervention SELECT coalesce(max(id_intervention), 0) + 1, %s, %s, now(), %s, %s, %s, %s, "
                    "%s, 'en attente', NULL FROM intervention RETURNING id_intervention",
                    (uuid, equipe[1], nature, duree, 30 + 10 * duree, round(0.1 * duree, 1), economie))
        numero = cur.fetchone()[0]
        cur.execute("INSERT INTO effectue VALUES (%s, %s)", (numero, equipe[0]))
        return numero

    def panne(self) -> None:
        """Hors service, puis réparation par une équipe, puis retour en service."""
        candidats = [u for u, c in self.capteurs.items() if c["type"] != "qualité de l’air"]
        self.planifier(self.hasard.uniform(420, 660), self.panne)
        if not candidats:
            return
        uuid = self.hasard.choice(candidats)
        nom, duree = f"capteur {uuid[-4:]}", self.hasard.randint(3, 5)

        def statut(valeur):
            return lambda cur: cur.execute("UPDATE capteur SET statut = %s WHERE uuid_capteur = %s", (valeur, uuid))

        def reparer():
            equipe = self._equipe(duree * 60)
            if not equipe:
                return self.planifier(30, reparer)

            def commencer(cur):
                self._intervenir(cur, uuid, equipe, "curative", duree)
                statut("en maintenance")(cur)
            self.ecrire(commencer, f"{nom} : {equipe[0]} répare, {equipe[1]} valide")
            self.planifier(duree * 60, finir)

        def finir():
            if self.ecrire(statut("actif"), f"{nom} : de nouveau actif"):
                self.lire_capteurs(self.t)
                self.prochains[uuid] = self.t + 4

        if self.ecrire(statut("hors service"), f"{nom} : hors service"):
            self.capteurs.pop(uuid)
            self.planifier(self.hasard.uniform(50, 80), reparer)

    def intervention_predictive(self) -> None:
        """Une intervention anticipée, avec son estimation, puis la décision humaine."""
        self.planifier(self.hasard.uniform(300, 480), self.intervention_predictive)
        duree = self.hasard.randint(10, 25)
        equipe = self._equipe(duree * 60)
        if not equipe or not self.capteurs:
            return
        uuid, economie = self.hasard.choice(sorted(self.capteurs)), self.hasard.randrange(80, 270, 10)
        numero = []
        if self.ecrire(lambda cur: numero.append(self._intervenir(cur, uuid, equipe, "prédictive", duree, economie)),
                       f"capteur {uuid[-4:]} : intervention prédictive, {economie} TND estimés"):
            self.planifier(self.hasard.uniform(30, 60), lambda: self.ecrire(
                lambda cur: cur.execute("UPDATE intervention SET statut_ia = 'acceptée', date_decision_ia = now() "
                                        "WHERE id_intervention = %s", (numero[0],)),
                f"intervention {numero[0]} : proposition de l'IA acceptée par {equipe[1]}"))

    def ecrire(self, action, texte: str) -> bool:
        """Une transaction. Si une règle de la base la refuse, on le montre et on continue."""
        try:
            with self.conn, self.conn.cursor() as cur:
                action(cur)
        except psycopg2.IntegrityError as exc:
            self.signaler_rejet("PostgreSQL", (exc.diag.message_primary or str(exc)).strip(),
                                ecriture=exc.diag.constraint_name or "")
            return False
        self.dire(texte)
        return True

    # --- Véhicules --------------------------------------------------------------

    def deplacer(self, dt: float) -> None:
        maintenant = datetime.now(timezone.utc)
        arrivees = [(v, a) for v in self.vehicules if (a := v.avancer(dt, maintenant))]
        positions = []
        for v in self.vehicules:
            lat, lon = v.position
            # Bruit d'un récepteur GPS urbain corrigé : un mètre environ.
            positions.append((v.plaque, maintenant, round(lat + self.hasard.gauss(0, 8e-6), 6),
                              round(lon + self.hasard.gauss(0, 1e-5), 6)))
        with self.conn, self.conn.cursor() as cur:
            # Une seule instruction : un seul message pour toute la flotte.
            modele = ",".join(["(%s,%s,%s,%s)"] * len(positions))
            cur.execute(f"INSERT INTO position (plaque, instant, latitude, longitude) VALUES {modele}",
                        [x for p in positions for x in p])
        for v, a in arrivees:
            e = a["etape"]
            if e["de"] is None:
                continue  # rejoint le début de sa ligne : ce n'est pas un trajet
            minutes = max(1, int((maintenant - a["depart"]).total_seconds() // 60))
            co2 = round(e["km"] * GAIN_CO2[v.type] * self.hasard.uniform(0.9, 1.1), 2)
            self.ecrire(lambda cur, v=v, a=a: cur.execute(
                "INSERT INTO trajet SELECT coalesce(max(id_trajet), 0) + 1, %s, %s, %s, %s, %s, %s FROM trajet",
                (v.plaque, a["depart"], e["de"], e["vers"], minutes, co2)),
                f"{v.plaque} : {e['de']} -> {e['vers']}, {e['km']:.1f} km, {co2} kg de CO2 évités")

    # --- Horloge ------------------------------------------------------------------

    def pas(self, t: float) -> None:
        """Tout ce qui est dû à l'instant t (secondes depuis le départ)."""
        self.t = t
        dus = [a for a in self.agenda if a[0] <= t]
        self.agenda = [a for a in self.agenda if a[0] > t]
        for _, action in dus:
            action()
        self.relever(t)
        self.montrer(t)

    def tourner(self, arret) -> None:
        debut = time.monotonic()
        flotte = -PERIODE_POSITION
        while not arret():
            t = time.monotonic() - debut
            self.pas(t)
            if t - flotte >= PERIODE_POSITION:
                # Après une mise en veille du PC, on ne rattrape pas des kilomètres d'un coup.
                self.deplacer(min(t - flotte, 3 * PERIODE_POSITION))
                flotte = t
            time.sleep(0.5)
