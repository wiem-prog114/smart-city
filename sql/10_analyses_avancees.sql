-- Extension facultative, après 09. Neuf analyses (le point 4 en compte deux), dans un schéma à part : les
-- six vues du contrat ne bougent pas. Fenêtres bornées à now(), fuseau de Tunis.
BEGIN;
CREATE SCHEMA pilotage;

-- 1. Épisodes de pollution : heures consécutives au-dessus d'un seuil.
--    Technique « lacunes et îlots » : heure − rang est constant dans une suite
--    continue. Seuil réglable ; 25 µg/m³ est le 4e palier intermédiaire de
--    l'OMS (2021) pour 24 h, ici simple repère pour des moyennes horaires.
CREATE FUNCTION pilotage.episodes_pollution(seuil numeric DEFAULT 25, jours integer DEFAULT 7)
RETURNS TABLE (arrondissement text, debut timestamptz, fin timestamptz, duree_h bigint,
               pm25_moyen numeric, pm25_pic numeric)
LANGUAGE sql STABLE AS $$
    WITH horaire AS (
        SELECT code_arrondissement, date_trunc('hour', m.instant) AS heure, avg(m.valeur) AS moy
        FROM mesure m JOIN capteur USING (uuid_capteur)
        WHERE m.code_grandeur = 'PM2.5'
          AND m.instant > now() - make_interval(days => jours) AND m.instant <= now()
        GROUP BY 1, 2
    ), ilots AS (
        SELECT *, heure - row_number() OVER (PARTITION BY code_arrondissement ORDER BY heure)
                          * interval '1 hour' AS ilot
        FROM horaire WHERE moy > seuil
    )
    SELECT a.nom, min(heure), max(heure) + interval '1 hour', count(*),
           round(avg(moy), 1), round(max(moy), 1)
    FROM ilots JOIN arrondissement a USING (code_arrondissement)
    GROUP BY a.code_arrondissement, ilot
    ORDER BY count(*) DESC, max(moy) DESC, a.nom, min(heure)
$$;

-- 2. Air pollué ou sonde en cause ? Chaque relevé est comparé à la médiane des
--    sondes de sa zone au même instant. On retire l'écart habituel de la sonde
--    (médiane sur 7 jours), puis on compte les écarts > 3 × 1,4826 × MAD.
--    Médiane et MAD résistent aux valeurs extrêmes, pas la moyenne.
CREATE VIEW pilotage.v_diagnostic_sondes AS
WITH fenetre AS (
    SELECT m.uuid_capteur, c.code_arrondissement, m.instant, m.valeur
    FROM mesure m JOIN capteur c USING (uuid_capteur)
    WHERE m.code_grandeur = 'PM2.5' AND m.instant > now()-interval '7 days' AND m.instant <= now()
), zone AS (
    SELECT code_arrondissement, instant,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY valeur) AS mediane
    FROM fenetre GROUP BY 1, 2 HAVING count(*) >= 3  -- sinon, pas de voisins à comparer
), ecart AS (
    SELECT f.uuid_capteur, f.code_arrondissement, f.instant, f.valeur::float8 - z.mediane AS e
    FROM fenetre f JOIN zone z USING (code_arrondissement, instant)
), habituel AS (
    SELECT uuid_capteur, percentile_cont(0.5) WITHIN GROUP (ORDER BY e) AS biais FROM ecart GROUP BY 1
), dispersion AS (
    SELECT uuid_capteur, h.biais,
           1.4826 * percentile_cont(0.5) WITHIN GROUP (ORDER BY abs(e - h.biais)) AS sigma
    FROM ecart JOIN habituel h USING (uuid_capteur) GROUP BY uuid_capteur, h.biais
)
SELECT uuid_capteur, a.nom AS arrondissement,
       round(d.biais::numeric, 1) AS ecart_habituel,
       count(*) AS releves_7j,
       count(*) FILTER (WHERE abs(e - d.biais) > 3*d.sigma) AS ecarts_isoles_7j,
       count(*) FILTER (WHERE abs(e - d.biais) > 3*d.sigma AND instant > now()-interval '24 hours') AS ecarts_isoles_24h,
       round(max(abs(e - d.biais))::numeric, 1) AS ecart_max
FROM ecart JOIN dispersion d USING (uuid_capteur) JOIN arrondissement a USING (code_arrondissement)
GROUP BY uuid_capteur, a.code_arrondissement, d.biais;

-- 3. Quel capteur visiter d'abord ? Score sur 100, explicable : chaque point a
--    une cause affichée. Il reprend
--    les trois questions de l'AMDEC : gravité (points_etat), occurrence
--    (points_pannes), détection (points_ecarts), plus l'ancienneté de la dernière
--    visite. Les poids restent une hypothèse du projet (docs/theorie/extension.md) ;
--    ce score propose, un technicien décide.
CREATE VIEW pilotage.v_priorite_maintenance AS
WITH faits AS (
    SELECT c.uuid_capteur, a.nom AS arrondissement, c.type, c.statut,
           (SELECT max(instant) FROM mesure m WHERE m.uuid_capteur=c.uuid_capteur AND instant <= now()) AS dernier,
           extract(day FROM now() - coalesce(i.derniere, c.date_installation::timestamptz))::int AS jours_sans_visite,
           i.pannes, coalesce(d.ecarts_isoles_7j::numeric / d.releves_7j, 0) AS part_ecarts
    FROM capteur c JOIN arrondissement a USING (code_arrondissement)
    CROSS JOIN LATERAL (
        SELECT max(date_intervention) AS derniere,
               count(*) FILTER (WHERE nature='curative' AND date_intervention > now()-interval '180 days') AS pannes
        FROM intervention i WHERE i.uuid_capteur=c.uuid_capteur AND date_intervention <= now()
    ) i
    LEFT JOIN pilotage.v_diagnostic_sondes d USING (uuid_capteur)
), points AS (
    SELECT *,
        CASE statut WHEN 'hors service' THEN 40 WHEN 'en maintenance' THEN 15
             ELSE CASE WHEN dernier IS NULL OR dernier <= now()-interval '24 hours' THEN 40 ELSE 0 END END AS p_etat,
        round(least(jours_sans_visite, 360) / 360.0 * 25) AS p_visite,
        least(pannes, 2) * 10 AS p_pannes,
        round(least(part_ecarts / 0.10, 1) * 15) AS p_ecarts
    FROM faits
)
SELECT uuid_capteur, arrondissement, type, statut,
       (p_etat + p_visite + p_pannes + p_ecarts)::int AS score,
       concat_ws(' ; ',
           CASE WHEN statut='hors service' THEN 'hors service'
                WHEN statut='en maintenance' THEN 'déjà en maintenance'
                WHEN dernier IS NULL THEN 'déclaré actif, n''a jamais émis'
                WHEN p_etat > 0 THEN 'déclaré actif, muet depuis plus de 24 h' END,
           jours_sans_visite || ' j sans visite',
           CASE WHEN pannes > 0 THEN pannes || ' panne(s) en 180 j' END,
           CASE WHEN p_ecarts > 0 THEN round(100*part_ecarts,1) || ' % de relevés isolés' END) AS motifs,
       p_etat AS points_etat, p_visite::int AS points_visite, p_pannes::int AS points_pannes, p_ecarts::int AS points_ecarts
FROM points;

-- 4. Estimer le PM2.5 là où il n'y a pas de sonde : moyenne des sondes sur
--    24 h, pondérée par l'inverse du carré de la distance (IDW). C'est une
--    ESTIMATION ; v_validation_estimation en mesure l'erreur.
CREATE FUNCTION pilotage.distance_km(lat1 numeric, lon1 numeric, lat2 numeric, lon2 numeric)
RETURNS float8 LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT 2*6371*asin(sqrt(power(sin(radians((lat2-lat1)::float8)/2),2)
         + cos(radians(lat1::float8))*cos(radians(lat2::float8))*power(sin(radians((lon2-lon1)::float8)/2),2)))
$$;
CREATE FUNCTION pilotage.estimer_pm25(lat numeric, lon numeric, zone_ignoree text DEFAULT NULL)
RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT round((sum(v.pm25_moyen::float8 / p.d2) / nullif(sum(1/p.d2), 0))::numeric, 1)
    FROM v_carte_pollution v
    CROSS JOIN LATERAL (SELECT greatest(power(pilotage.distance_km(lat, lon, v.latitude, v.longitude),2), 1e-4) AS d2) p
    WHERE v.arrondissement IS DISTINCT FROM zone_ignoree
$$;
CREATE VIEW pilotage.v_zones_sans_sonde AS
SELECT a.nom AS arrondissement, round(avg(c.latitude),4) AS latitude, round(avg(c.longitude),4) AS longitude,
       pilotage.estimer_pm25(avg(c.latitude), avg(c.longitude)) AS pm25_estime
FROM arrondissement a JOIN capteur c USING (code_arrondissement)
WHERE NOT EXISTS (SELECT FROM v_zones_polluees z WHERE z.arrondissement = a.nom)
GROUP BY a.code_arrondissement;
-- Validation croisée : on cache une zone mesurée, on l'estime avec les autres.
CREATE VIEW pilotage.v_validation_estimation AS
SELECT z.arrondissement, round(z.pm25_moyen,1) AS pm25_mesure, e.pm25_estime,
       abs(round(z.pm25_moyen,1) - e.pm25_estime) AS erreur
FROM v_zones_polluees z
CROSS JOIN LATERAL (
    SELECT pilotage.estimer_pm25(avg(latitude), avg(longitude), z.arrondissement) AS pm25_estime
    FROM v_carte_pollution v WHERE v.arrondissement = z.arrondissement
) e;

-- 5. Disponibilité vécue sur 30 jours, à côté du taux instantané du sujet : la
--    part du temps passée « actif », et non un décompte à l'instant présent.
CREATE VIEW pilotage.v_disponibilite_30j AS
WITH f AS (SELECT tstzrange(now()-interval '30 days', now()) AS fenetre),
duree AS (
    SELECT uuid_capteur, statut,
           extract(epoch FROM upper(periode * fenetre) - lower(periode * fenetre)) AS s
    FROM historique_statut CROSS JOIN f WHERE periode && fenetre
)
SELECT a.nom AS arrondissement, v.taux_pct AS taux_instantane,
       round(100 * coalesce(sum(s) FILTER (WHERE d.statut='actif'),0) / nullif(sum(s),0), 2) AS taux_30j
FROM arrondissement a JOIN v_disponibilite v ON v.arrondissement = a.nom
LEFT JOIN capteur c USING (code_arrondissement) LEFT JOIN duree d USING (uuid_capteur)
GROUP BY a.code_arrondissement, v.taux_pct;

-- 6. CO₂ : quels trajets font l'essentiel du gain (Pareto), et bilan par
--    énergie et véhicule en une seule lecture (ROLLUP).
CREATE VIEW pilotage.v_pareto_co2 AS
SELECT row_number() OVER w AS rang, id_trajet, plaque, origine, destination, economie_co2_kg,
       round(100 * sum(economie_co2_kg) OVER w / nullif(sum(economie_co2_kg) OVER (), 0), 1) AS cumul_pct
FROM trajet WHERE date_depart <= now()
WINDOW w AS (ORDER BY economie_co2_kg DESC, id_trajet ROWS UNBOUNDED PRECEDING);
CREATE VIEW pilotage.v_bilan_co2 AS
SELECT CASE WHEN grouping(v.energie)=1 THEN 'Total' ELSE v.energie END AS energie,
       CASE WHEN grouping(v.plaque)=1 THEN 'Tous' ELSE v.plaque END AS vehicule,
       count(*) AS trajets, sum(t.economie_co2_kg) AS economie_kg,
       round(60 * sum(t.economie_co2_kg) / sum(t.duree_min), 2) AS kg_par_heure
FROM trajet t JOIN vehicule v USING (plaque) WHERE t.date_depart <= now()
GROUP BY ROLLUP (v.energie, v.plaque);

-- 7. Division relationnelle : les citoyens présents à TOUTES les consultations
--    suivies par le premier du classement. « Il n'existe aucune consultation du
--    premier à laquelle ce citoyen n'était pas » : double NOT EXISTS.
CREATE VIEW pilotage.v_citoyens_assidus AS
WITH premier AS (SELECT id_citoyen FROM v_citoyens_engages ORDER BY score_engagement DESC, id_citoyen LIMIT 1),
     reference AS (SELECT id_consultation FROM participe_a JOIN premier USING (id_citoyen))
SELECT c.id_citoyen, c.nom, c.score_engagement
FROM citoyen c
WHERE c.id_citoyen <> (SELECT id_citoyen FROM premier)
  AND EXISTS (SELECT FROM reference)
  AND NOT EXISTS (SELECT FROM reference r WHERE NOT EXISTS (
        SELECT FROM participe_a p WHERE p.id_citoyen=c.id_citoyen AND p.id_consultation=r.id_consultation));

-- 8. Suivi « en temps réel » demandé par le sujet : dernière position connue de
--    chaque véhicule. DISTINCT ON, servi par la clé (plaque, instant).
CREATE VIEW pilotage.v_positions_actuelles AS
SELECT DISTINCT ON (p.plaque) p.plaque, v.type, v.energie, p.instant, p.latitude, p.longitude
FROM position p JOIN vehicule v USING (plaque)
WHERE p.instant <= now()
ORDER BY p.plaque, p.instant DESC;

-- Lecture seule pour le tableau de bord, si son rôle existe (08). Ces vues sont
-- agrégées ou sans coordonnées de citoyen ; v_citoyens_assidus, nominative,
-- n'est pas accordée. Les fonctions lisent des tables et vues déjà accordées.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'smartcity_lecture') THEN
        GRANT USAGE ON SCHEMA pilotage TO smartcity_lecture;
        GRANT SELECT ON pilotage.v_diagnostic_sondes, pilotage.v_priorite_maintenance,
            pilotage.v_zones_sans_sonde, pilotage.v_validation_estimation, pilotage.v_disponibilite_30j,
            pilotage.v_pareto_co2, pilotage.v_bilan_co2, pilotage.v_positions_actuelles TO smartcity_lecture;
    END IF;
END;
$$;
COMMIT;
