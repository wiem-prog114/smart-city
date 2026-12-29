-- Extension facultative, après 09 et 10 : ce qu'un habitant veut savoir de son
-- quartier. Elle montre que le modèle s'étend sans changer de schéma : la
-- température et les piétons sont deux grandeurs de plus, relevées par les sondes
-- d'air et les compteurs de trafic existants. Deux lignes dans grandeur, deux
-- dans compatibilite, et des mesures. Aucune table
-- ajoutée ni modifiée. Contrôle : tests_vie_quotidienne.sql.
BEGIN;
SET LOCAL TIME ZONE 'Africa/Tunis';

INSERT INTO grandeur VALUES ('TEMP','Température de l''air','°C'), ('PIETONS','Passages de piétons','piétons/h');
INSERT INTO compatibilite VALUES ('TEMP','qualité de l’air'), ('PIETONS','trafic');

-- Générateur de démonstration, reproductible comme demo.pm25. Minimum et maximum
-- moyens de Sousse par mois, 1991-2020 (climatsetvoyages.com), minimum vers 5 h
-- et maximum vers 15 h. L'écart entre zones est une hypothèse : un centre dense
-- garde la chaleur, surtout la nuit.
CREATE FUNCTION demo.temperature(zone text, site int, t timestamptz) RETURNS numeric
LANGUAGE sql IMMUTABLE STRICT AS $$
    WITH p AS (
        SELECT extract(month FROM t AT TIME ZONE 'Africa/Tunis')::int AS m,
               extract(hour FROM t AT TIME ZONE 'Africa/Tunis')
               + extract(minute FROM t AT TIME ZONE 'Africa/Tunis')/60.0 AS h,
               md5('temp:'||site||':'||floor(extract(epoch FROM t)/900)::bigint) AS e,
               md5('jour:'||(t AT TIME ZONE 'Africa/Tunis')::date) AS j
    ), n AS (
        SELECT p.*, (ARRAY[8.7,9.2,11.3,13.7,17,20.8,23.4,24.4,22.2,18.9,13.7,10])[m] AS mini,
               (ARRAY[16.7,17,19.3,21.6,25.2,29.3,32.4,32.9,29.6,26.3,21.7,18])[m] AS maxi,
               0.5 - 0.5*cos(pi()*CASE WHEN h BETWEEN 5 AND 15 THEN (h-5)/10
                                       WHEN h > 15 THEN 1+(h-15)/14 ELSE 1+(h+9)/14 END) AS jour
        FROM p
    )
    SELECT round((mini + (maxi-mini)*jour
           + CASE zone WHEN 'MED' THEN 1.8 WHEN 'JWH' THEN 1.0 WHEN 'SNO' THEN 0.4 ELSE 0 END*(1.2-0.5*jour)
           + 4*(('x'||substr(j,1,8))::bit(32)::bigint/4294967296.0 - 0.5)          -- d'un jour à l'autre
           + 0.6*(('x'||substr(e,1,8))::bit(32)::bigint/4294967296.0 - 0.5))::numeric, 1)
    FROM n
$$;

-- Passages de piétons : la médina est la plus fréquentée, surtout en fin de
-- matinée et en fin d'après-midi, et davantage le week-end. Niveaux inventés.
CREATE FUNCTION demo.pietons(zone text, site int, t timestamptz) RETURNS numeric
LANGUAGE sql IMMUTABLE STRICT AS $$
    WITH p AS (
        SELECT extract(hour FROM t AT TIME ZONE 'Africa/Tunis')
               + extract(minute FROM t AT TIME ZONE 'Africa/Tunis')/60.0 AS h,
               extract(isodow FROM t AT TIME ZONE 'Africa/Tunis') AS jour,
               md5('pietons:'||site||':'||floor(extract(epoch FROM t)/900)::bigint) AS e
    )
    SELECT round((CASE zone WHEN 'MED' THEN 900 WHEN 'JWH' THEN 420 WHEN 'SNO' THEN 300 ELSE 220 END
           * (0.02 + CASE WHEN h BETWEEN 7 AND 22 THEN 0.15 ELSE 0 END
              + 0.55*exp(-power(h-11,2)/4) + 0.65*exp(-power(h-18,2)/4))
           * CASE WHEN jour >= 6 THEN 1.25 ELSE 1 END
           * (0.9 + 0.2*('x'||substr(e,1,8))::bit(32)::bigint/4294967296.0))::numeric)
    FROM p
$$;

INSERT INTO mesure
SELECT uuid_capteur, CASE type WHEN 'trafic' THEN 'PIETONS' ELSE 'TEMP' END, t,
       CASE type WHEN 'trafic' THEN demo.pietons(code_arrondissement, right(uuid_capteur::text,2)::int, t)
                 ELSE demo.temperature(code_arrondissement, right(uuid_capteur::text,2)::int, t) END
FROM capteur CROSS JOIN LATERAL (
    SELECT date_trunc('hour',now()) - n*interval '1 hour' AS t FROM generate_series(0,167) AS g(n)) AS heures
WHERE type IN ('qualité de l’air','trafic') AND (t AT TIME ZONE 'Africa/Tunis')::date >= date_installation
  -- Un compteur muet l'est pour les voitures comme pour les piétons.
  AND (type <> 'trafic' OR EXISTS (SELECT FROM mesure m WHERE m.uuid_capteur = capteur.uuid_capteur AND m.instant = t));

CREATE SCHEMA vie;
-- Repère d'un quartier sur la carte : le milieu de ses capteurs, pas une limite.
CREATE VIEW vie.v_quartiers AS
SELECT a.nom AS arrondissement, avg(c.latitude) AS latitude, avg(c.longitude) AS longitude
FROM arrondissement a JOIN capteur c USING (code_arrondissement) GROUP BY a.code_arrondissement;

-- Une zone sans relevé récent n'a pas de ligne : l'application dit « pas mesuré ».
CREATE VIEW vie.v_chaleur AS
SELECT a.nom AS arrondissement, avg(m.valeur) FILTER (WHERE m.instant > now()-interval '3 hours') AS temperature,
       max(m.valeur) AS maximum_24h
FROM mesure m JOIN capteur c USING (uuid_capteur) JOIN arrondissement a USING (code_arrondissement)
WHERE m.code_grandeur = 'TEMP' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
GROUP BY a.code_arrondissement
HAVING count(*) FILTER (WHERE m.instant > now()-interval '3 hours') > 0;

-- Moyenne par heure d'abord : un compteur qui émet plus souvent ne pèse pas plus.
CREATE VIEW vie.v_passages AS
WITH horaire AS (
    SELECT c.code_arrondissement, m.code_grandeur, extract(hour FROM m.instant AT TIME ZONE 'Africa/Tunis')::int AS heure, avg(m.valeur) AS debit
    FROM mesure m JOIN capteur c USING (uuid_capteur)
    WHERE m.code_grandeur IN ('DEBIT','PIETONS') AND m.instant > now()-interval '24 hours' AND m.instant <= now()
    GROUP BY 1, 2, 3
)
SELECT a.nom AS arrondissement, h.code_grandeur, avg(h.debit) AS par_heure,
       (array_agg(h.heure ORDER BY h.debit DESC, h.heure))[1] AS heure_pointe
FROM horaire h JOIN arrondissement a USING (code_arrondissement) GROUP BY a.code_arrondissement, h.code_grandeur;

CREATE VIEW vie.v_dechets AS
SELECT arrondissement, avg(valeur) AS remplissage_pct, count(*) AS bacs
FROM (SELECT DISTINCT ON (m.uuid_capteur) a.nom AS arrondissement, m.valeur
      FROM mesure m JOIN capteur c USING (uuid_capteur) JOIN arrondissement a USING (code_arrondissement)
      WHERE m.code_grandeur = 'REMPL' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
      ORDER BY m.uuid_capteur, m.instant DESC) AS dernier
GROUP BY arrondissement;

CREATE VIEW vie.v_electricite AS
SELECT a.nom AS arrondissement, avg(m.valeur) AS puissance
FROM mesure m JOIN capteur c USING (uuid_capteur) JOIN arrondissement a USING (code_arrondissement)
WHERE m.code_grandeur = 'PUISS' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
GROUP BY a.code_arrondissement;

CREATE VIEW vie.v_eclairage AS
SELECT a.nom AS arrondissement, avg(m.valeur) AS lux_nuit
FROM mesure m JOIN capteur c USING (uuid_capteur) JOIN arrondissement a USING (code_arrondissement)
WHERE m.code_grandeur = 'ECL' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
  AND extract(hour FROM m.instant AT TIME ZONE 'Africa/Tunis') NOT BETWEEN 5 AND 20
GROUP BY a.code_arrondissement;

-- Nombre de participants seulement : aucun nom ne sort d'ici.
CREATE VIEW vie.v_consultations AS
SELECT co.intitule, co.date_consultation, count(p.id_citoyen) AS participants
FROM consultation co LEFT JOIN participe_a p USING (id_consultation) GROUP BY co.id_consultation;

-- Durées constatées des véhicules qui prennent des passagers.
CREATE VIEW vie.v_durees AS
SELECT t.origine, t.destination, count(*) AS trajets, avg(t.duree_min) AS duree_min
FROM trajet t JOIN vehicule v USING (plaque)
WHERE t.date_depart <= now() AND v.type NOT LIKE 'Utilitaire%'
GROUP BY t.origine, t.destination;

-- Prochains départs prévus, les seuls « horaires » que la base connaisse.
CREATE VIEW vie.v_departs AS
SELECT t.origine, t.destination, t.date_depart, v.type
FROM trajet t JOIN vehicule v USING (plaque)
WHERE t.date_depart > now() AND v.type NOT LIKE 'Utilitaire%';

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'smartcity_lecture') THEN
        GRANT USAGE ON SCHEMA vie TO smartcity_lecture;
        GRANT SELECT ON ALL TABLES IN SCHEMA vie TO smartcity_lecture;
    END IF;
END;
$$;
COMMIT;
