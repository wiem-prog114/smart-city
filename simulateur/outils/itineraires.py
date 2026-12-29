"""Construit simulateur/itineraires.json : les trajets des véhicules sur les vraies rues de Sousse.

Source : Overture Maps, objets issus d'OpenStreetMap, licence ODbL. Les sens
uniques sont respectés. À relancer seulement pour changer les lignes :

    pip install pyarrow
    python simulateur/outils/itineraires.py [version, ex. 2026-12-16.0]
"""
import heapq
import json
import math
import os
import struct
import sys
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs

SORTIE = Path(__file__).resolve().parents[1] / "itineraires.json"
OUEST, SUD, EST, NORD = 10.56, 35.775, 10.68, 35.87
# Vitesse de croisière en km/h, plafonnée par la prudence d'un véhicule autonome.
VITESSES = {"motorway": 70, "trunk": 60, "primary": 50, "secondary": 45, "tertiary": 40,
            "unclassified": 30, "residential": 25, "living_street": 15}
# Mêmes points que sql/03_data.sql.
LIEUX = {
    "Gare de Sousse": (35.8290, 10.6365), "Port de Sousse": (35.8230, 10.6430), "Bab Bhar": (35.8275, 10.6395),
    "Boujaafar": (35.8350, 10.6385), "Jawhara": (35.8270, 10.6070), "Hôpital Sahloul": (35.8370, 10.5900),
    "Riadh": (35.7958, 10.5960), "Zone industrielle": (35.7900, 10.6550), "Sahloul": (35.8360, 10.5950),
}
# Boucle de chaque véhicule, et sa dernière position dans les données de démonstration.
LIGNES = {
    "241 TU 3100": ((35.83870, 10.64158), ["Boujaafar", "Gare de Sousse", "Bab Bhar", "Port de Sousse"]),
    "241 TU 3101": ((35.80532, 10.59185), ["Riadh", "Zone industrielle", "Port de Sousse", "Jawhara"]),
    "242 TU 1520": ((35.81862, 10.61380), ["Jawhara", "Gare de Sousse", "Riadh"]),
    "243 TU 0877": ((35.84788, 10.60010), ["Sahloul", "Hôpital Sahloul", "Jawhara", "Boujaafar"]),
}


def metres(a, b):
    return math.hypot((a[1] - b[1]) * 111320 * math.cos(math.radians(35.82)), (a[0] - b[0]) * 110950)


def lire(version):
    systeme = fs.S3FileSystem(anonymous=True, region="us-west-2",
                              proxy_options=os.environ.get("HTTPS_PROXY") or None,
                              tls_ca_file_path=os.environ.get("SSL_CERT_FILE") or None)
    b = lambda nom: pc.field("bbox", nom)  # noqa: E731
    filtre = ((b("xmin") < EST) & (b("xmax") > OUEST) & (b("ymin") < NORD) & (b("ymax") > SUD)
              & (pc.field("subtype") == "road") & pc.field("class").isin(list(VITESSES)))
    return ds.dataset(f"overturemaps-us-west-2/release/{version}/theme=transportation/type=segment",
                      filesystem=systeme, format="parquet").to_table(
        columns=["class", "geometry", "sources", "access_restrictions"], filter=filtre).to_pylist()


def points(wkb):
    n = struct.unpack("<I", wkb[5:9])[0]
    c = struct.unpack(f"<{2 * n}d", wkb[9:9 + 16 * n])
    return [(round(c[i + 1], 6), round(c[i], 6)) for i in range(0, 2 * n, 2)]


def interdit(voie, sens):
    """Sens entièrement interdit aux véhicules : règle « denied » sans condition d'usage."""
    for r in voie["access_restrictions"] or []:
        quand = r.get("when") or {}
        if r["access_type"] == "denied" and quand.get("heading") == sens and not quand.get("mode"):
            return True
    return False


def graphe(voies):
    g = {}
    for v in voies:
        if any(s["dataset"] != "OpenStreetMap" for s in v["sources"]):
            continue
        p, vitesse = points(v["geometry"]), VITESSES[v["class"]]
        for a, b in zip(p, p[1:]):
            cout = metres(a, b) / vitesse
            g.setdefault(a, []), g.setdefault(b, [])
            if not interdit(v, "forward"):
                g[a].append((b, cout, vitesse))
            if not interdit(v, "backward"):
                g[b].append((a, cout, vitesse))
    return g


def composante(g):
    """Points d'où l'on peut partir et revenir : composante fortement connexe autour de Jawhara."""
    inverse = {}
    for a, voisins in g.items():
        for b, *_ in voisins:
            inverse.setdefault(b, []).append((a,))
    depart = min((n for n in g if len(g[n]) > 2), key=lambda n: metres(n, LIEUX["Jawhara"]))

    def atteints(voisins):
        vus, pile = {depart}, [depart]
        while pile:
            for b, *_ in voisins.get(pile.pop(), []):
                if b not in vus:
                    vus.add(b)
                    pile.append(b)
        return vus
    return atteints(g) & atteints(inverse)


def chemin(g, a, b):
    file, venu, cout = [(0, a)], {a: None}, {a: 0}
    while file:
        c, n = heapq.heappop(file)
        if n == b:
            break
        if c > cout[n]:
            continue
        for m, d, v in g[n]:
            if c + d < cout.get(m, math.inf):
                cout[m], venu[m] = c + d, (n, v)
                heapq.heappush(file, (c + d, m))
    trace = [(b, venu[b][1])]
    while venu[trace[-1][0]]:
        n = venu[trace[-1][0]][0]
        trace.append((n, venu[n][1] if venu[n] else trace[-1][1]))
    return trace[::-1]


def main():
    g = graphe(lire(sys.argv[1] if len(sys.argv) > 1 else "2026-12-16.0"))
    sommets = composante(g)
    proche = lambda p: min(sommets, key=lambda n: metres(n, p))  # noqa: E731
    lieux = {nom: proche(p) for nom, p in LIEUX.items()}
    print({nom: round(metres(LIEUX[nom], p)) for nom, p in lieux.items()}, "m du lieu à la rue")

    def etape(de, vers, a, b):
        t = chemin(g, a, b)
        km = sum(metres(p[0], q[0]) for p, q in zip(t, t[1:])) / 1000
        print(f"  {de} -> {vers} : {km:.2f} km, {len(t)} points")
        return {"de": de, "vers": vers, "km": round(km, 3), "points": [[*p, v] for p, v in t]}

    lignes = {}
    for plaque, (depart, arrets) in LIGNES.items():
        print(plaque)
        lignes[plaque] = {
            "approche": etape(None, arrets[0], proche(depart), lieux[arrets[0]]),
            "boucle": [etape(x, y, lieux[x], lieux[y]) for x, y in zip(arrets, arrets[1:] + arrets[:1])]}
    SORTIE.write_text(json.dumps({
        "source": "Overture Maps, © les contributeurs d'OpenStreetMap (ODbL)",
        "format": "points : [latitude, longitude, vitesse maximale en km/h]", "lignes": lignes},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(SORTIE, SORTIE.stat().st_size)


if __name__ == "__main__":
    main()
