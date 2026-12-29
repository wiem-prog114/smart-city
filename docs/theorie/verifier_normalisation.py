"""Vérifie Q5 à Q8 par le calcul, à partir des seules DF déclarées en Q5.

    python docs/theorie/verifier_normalisation.py                 # théorie seule
    python docs/theorie/verifier_normalisation.py --base NOM      # + base réelle (psycopg2)

Pour chaque relation : clés candidates (fermeture d'attributs), minimalité des DF,
plus haute forme normale. Puis trois tables volontairement mal conçues sont
décomposées en FNBC, avec preuve de jointure sans perte (algorithme de poursuite)
et contrôle de conservation des DF. Avec --base : les clés calculées sont
comparées aux clés primaires, et les DF confrontées aux données. Un jeu de
données peut réfuter une DF ; il ne peut jamais la prouver.
"""
import argparse
import sys
from itertools import combinations

# relation: (attributs, [(source, cibles)])
RELATIONS = {
    "arrondissement": ("code_arrondissement nom", [("code_arrondissement", "nom")]),
    "proprietaire": ("id_proprietaire nom type numero rue ville code_postal telephone courriel",
                     [("id_proprietaire", "nom type numero rue ville code_postal telephone courriel")]),
    "capteur": ("uuid_capteur type latitude longitude statut date_installation id_proprietaire code_arrondissement",
                [("uuid_capteur", "type latitude longitude statut date_installation id_proprietaire code_arrondissement")]),
    "grandeur": ("code_grandeur libelle unite", [("code_grandeur", "libelle unite")]),
    "mesure": ("uuid_capteur code_grandeur instant valeur", [("uuid_capteur code_grandeur instant", "valeur")]),
    "technicien": ("matricule nom reference_certification", [("matricule", "nom reference_certification")]),
    "intervention": ("id_intervention uuid_capteur matricule_validateur date_intervention nature duree_min cout_tnd "
                     "reduction_co2_kg economie_estimee_tnd statut_ia date_decision_ia",
                     [("id_intervention", "uuid_capteur matricule_validateur date_intervention nature duree_min cout_tnd "
                       "reduction_co2_kg economie_estimee_tnd statut_ia date_decision_ia")]),
    "effectue": ("id_intervention matricule", []),
    "citoyen": ("id_citoyen nom numero rue ville code_postal telephone courriel score_engagement",
                [("id_citoyen", "nom numero rue ville code_postal telephone courriel score_engagement")]),
    "preference_mobilite": ("id_citoyen preference", []),
    "consultation": ("id_consultation intitule date_consultation", [("id_consultation", "intitule date_consultation")]),
    "participe_a": ("id_citoyen id_consultation instant_participation",
                    [("id_citoyen id_consultation", "instant_participation")]),
    "vehicule": ("plaque type energie", [("plaque", "type energie")]),
    "trajet": ("id_trajet plaque date_depart origine destination duree_min economie_co2_kg",
               [("id_trajet", "plaque date_depart origine destination duree_min economie_co2_kg")]),
    "position": ("plaque instant latitude longitude", [("plaque instant", "latitude longitude")]),
    # Extension (sql/09_regles_avancees.sql)
    "compatibilite": ("code_grandeur type_capteur", []),
    "historique_statut": ("uuid_capteur periode statut", [("uuid_capteur periode", "statut")]),
    # Vrais quartiers (sql/11_vie_quotidienne.sql) : le nom est une seconde clé.
    "secteur": ("code_secteur nom code_arrondissement latitude longitude",
                [("code_secteur", "nom code_arrondissement latitude longitude"), ("nom", "code_secteur")]),
}
EXTENSION = {"compatibilite", "historique_statut", "secteur"}

# Tables à ne pas faire : chacune viole une forme normale différente.
CONTRE_EXEMPLES = {
    "mesure avec unité et type recopiés": (
        "uuid_capteur code_grandeur instant valeur unite type",
        [("uuid_capteur code_grandeur instant", "valeur"), ("code_grandeur", "unite"), ("uuid_capteur", "type")]),
    "fiche d'intervention à plat": (
        "id_intervention uuid_capteur code_arrondissement nom_arrondissement matricule_validateur nom_validateur cout_tnd",
        [("id_intervention", "uuid_capteur matricule_validateur cout_tnd"), ("uuid_capteur", "code_arrondissement"),
         ("code_arrondissement", "nom_arrondissement"), ("matricule_validateur", "nom_validateur")]),
    "citoyen, si code_postal → ville était imposé": (
        "id_citoyen nom numero rue code_postal ville score_engagement",
        [("id_citoyen", "nom numero rue code_postal score_engagement"), ("code_postal", "ville")]),
}
# DF écartées en Q4 et Q7 : (table, source, cible)
DF_ECARTEES = [
    ("citoyen", "code_postal", "ville"), ("capteur", "latitude longitude", "code_arrondissement"),
    ("vehicule", "type", "energie"), ("intervention", "nature", "economie_estimee_tnd"),
    ("trajet", "origine destination", "economie_co2_kg"), ("citoyen", "nom", "id_citoyen"),
]


def ens(texte):
    return frozenset(texte.split())


def elementaires(dfs):
    return [(ens(s), a) for s, cibles in dfs for a in cibles.split()]


def fermeture(x, dfs):
    x, avant = set(x), -1
    while len(x) != avant:
        avant = len(x)
        for s, a in dfs:
            if s <= x:
                x.add(a)
    return frozenset(x)


def cles(attributs, dfs):
    """Toutes les clés candidates, par taille croissante."""
    # Un attribut jamais déterminé est dans toute clé.
    noyau = attributs - {a for _, a in dfs}
    reste, trouvees = sorted(attributs - noyau), []
    for n in range(len(reste) + 1):
        for plus in combinations(reste, n):
            k = noyau | set(plus)
            if not any(c <= k for c in trouvees) and fermeture(k, dfs) >= attributs:
                trouvees.append(frozenset(k))
    return trouvees


def minimales(dfs):
    """Aucune DF déductible des autres, aucune source réductible."""
    return all(a not in fermeture(s, [d for d in dfs if d != (s, a)]) for s, a in dfs) and \
        all(a not in fermeture(s - {x}, dfs) for s, a in dfs for x in s)


def forme_normale(attributs, dfs):
    ks = cles(attributs, dfs)
    premiers = frozenset().union(*ks)
    mauvaises = [(s, a) for s, a in dfs if a not in s and fermeture(s, dfs) < attributs]
    if not mauvaises:
        return "FNBC"
    if all(a in premiers for _, a in mauvaises):
        return "3FN"
    if any(a not in premiers and any(s < k for k in ks) for s, a in mauvaises):
        return "1FN"
    return "2FN"


def projeter(dfs, attributs):
    """DF de la relation réduites à un sous-ensemble d'attributs."""
    resultat = []
    for n in range(1, len(attributs)):
        for s in map(frozenset, combinations(sorted(attributs), n)):
            for a in (fermeture(s, dfs) & attributs) - s:
                if not any(t <= s and b == a for t, b in resultat):
                    resultat.append((s, a))
    return resultat


def decomposer(attributs, dfs):
    for s, _ in sorted(projeter(dfs, attributs), key=lambda d: (len(d[0]), sorted(d[0]), d[1])):
        plus = fermeture(s, dfs) & attributs
        if plus < attributs:
            return decomposer(plus, dfs) + decomposer(s | (attributs - plus), dfs)
    return [attributs]


def sans_perte(attributs, dfs, morceaux):
    """Poursuite : une ligne par morceau ; sans perte si une ligne devient connue partout."""
    t = [{a: 0 if a in m else i + 1 for a in attributs} for i, m in enumerate(morceaux)]
    change = True
    while change:
        change = False
        for s, a in dfs:
            for l1, l2 in combinations(t, 2):
                if l1[a] != l2[a] and all(l1[x] == l2[x] for x in s):
                    bas, haut = sorted((l1[a], l2[a]))
                    for ligne in t:
                        if ligne[a] == haut:
                            ligne[a] = bas
                    change = True
    return any(all(v == 0 for v in ligne.values()) for ligne in t)


def conservees(dfs, morceaux):
    locales = [d for m in morceaux for d in projeter(dfs, m)]
    return all(a in fermeture(s, locales) for s, a in dfs)


def texte(attributs, ordre):
    return ", ".join(a for a in ordre.split() if a in attributs)


def verifier_theorie():
    ok = True
    print("| Relation | Clé(s) candidate(s) calculée(s) | DF minimales | Forme normale |\n|---|---|---|---|")
    for nom, (attrs, dfs) in RELATIONS.items():
        a, d = ens(attrs), elementaires(dfs)
        nf, mini = forme_normale(a, d), minimales(d)
        ok &= nf == "FNBC" and mini
        print(f"| {nom} | {' ; '.join('(' + texte(k, attrs) + ')' for k in cles(a, d))} | {'oui' if mini else 'NON'} | {nf} |")
    for nom, (attrs, dfs) in CONTRE_EXEMPLES.items():
        a, d = ens(attrs), elementaires(dfs)
        morceaux = decomposer(a, d)
        perte, garde = not sans_perte(a, d, morceaux), conservees(d, morceaux)
        ok &= not perte and garde and all(forme_normale(m, projeter(d, m)) == "FNBC" for m in morceaux)
        print(f"\nContre-exemple : {nom} → {forme_normale(a, d)} seulement. Décomposition FNBC :")
        for m in morceaux:
            print(f"  ({texte(m, attrs)}), clé ({texte(cles(m, projeter(d, m))[0], attrs)})")
        print(f"  Jointure {'AVEC PERTE' if perte else 'sans perte'} ; DF {'toutes conservées' if garde else 'NON toutes conservées'}.")
    return ok


def verifier_base(nom_base):
    import psycopg2
    ok = True
    # Paramètres PG* habituels ; noms de tables et colonnes issus des constantes ci-dessus.
    with psycopg2.connect(dbname=nom_base) as conn, conn.cursor() as cur:
        cur.execute("""SELECT c.conrelid::regclass::text, array_agg(a.attname::text) FROM pg_constraint c
                       JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
                       WHERE c.contype='p' AND c.connamespace='public'::regnamespace GROUP BY 1""")
        primaires = {t.strip('"'): frozenset(c) for t, c in cur.fetchall()}
        print(f"\nBase {nom_base}")
        if not EXTENSION & primaires.keys():
            print("  Extension absente : 15 relations comparées.")
        attendues = {r for r in RELATIONS if r not in EXTENSION or r in primaires}
        for r in sorted(attendues ^ primaires.keys()):
            ok = False
            print(f"  ÉCART : relation {r} absente de la théorie ou de la base")
        for r in sorted(attendues & primaires.keys()):
            attrs, dfs = RELATIONS[r]
            if primaires[r] not in cles(ens(attrs), elementaires(dfs)):
                ok = False
                print(f"  ÉCART : {r}, clé primaire {sorted(primaires[r])}")

        def violations(table, source, cible):
            s = ", ".join(source.split())
            cur.execute(f"SELECT count(*) FROM (SELECT 1 FROM {table} GROUP BY {s} "
                        f"HAVING count(DISTINCT ({cible})) + (count(*) > count({cible}) AND count({cible}) > 0)::int > 1) v")
            return cur.fetchone()[0]

        refutees = [(r, s, c) for r in sorted(attendues & primaires.keys()) for s, cs in RELATIONS[r][1]
                    for c in cs.split() if violations(r, s, c)]
        ok &= not refutees
        print(f"  Clés primaires comparées aux clés calculées : {len(attendues & primaires.keys())} relations.")
        print(f"  DF déclarées réfutées par les données : {refutees or 'aucune'}.")
        print("  DF écartées en Q4 et Q7 :")
        for table, s, c in DF_ECARTEES:
            n = violations(table, s, c)
            print(f"    {table} : {s} → {c} : " + (f"réfutée par {n} valeur(s) de la source" if n else
                  "aucun contre-exemple ici ; le rejet repose sur l'hypothèse, pas sur les données"))
    return ok


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--base")
    base = p.parse_args().base
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    juste = verifier_theorie()
    if base:
        juste &= verifier_base(base)
    print("\nRésultat :", "tout concorde." if juste else "ÉCART, voir ci-dessus.")
    sys.exit(0 if juste else 1)
