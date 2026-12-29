-- Extension facultative, après 09 et 10 : ce qu'un habitant veut savoir de son
-- quartier. Elle montre que le modèle s'étend sans changer de schéma : la
-- température et les piétons sont deux grandeurs de plus, relevées par les sondes
-- d'air et les compteurs de trafic existants. Deux lignes dans grandeur, deux
-- dans compatibilite, et des mesures.
-- Une seule table ajoutée : secteur, les vrais quartiers du Grand Sousse. Contrôle : tests_vie_quotidienne.sql.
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
           + CASE zone WHEN 'MED' THEN 1.8 WHEN 'JWH' THEN 1.0 WHEN 'SAB' THEN 0.8
                       WHEN 'KSG' THEN 0.6 WHEN 'HSO' THEN 0.5 WHEN 'SNO' THEN 0.4 WHEN 'AKO' THEN 0.1 ELSE 0 END*(1.2-0.5*jour)
           + 0.25*(site%10)                                                        -- rue plus ou moins abritée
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
    SELECT round((CASE zone WHEN 'MED' THEN 900 WHEN 'JWH' THEN 420 WHEN 'HSO' THEN 380 WHEN 'SNO' THEN 300
                       WHEN 'KSG' THEN 240 WHEN 'AKO' THEN 120 ELSE 220 END
           * (1.25 - 0.1*(site%6))
           * (0.02 + CASE WHEN h BETWEEN 7 AND 22 THEN 0.15 ELSE 0 END
              + 0.55*exp(-power(h-11,2)/4) + 0.65*exp(-power(h-18,2)/4))
           * CASE WHEN jour >= 6 THEN 1.25 ELSE 1 END
           * (0.9 + 0.2*('x'||substr(e,1,8))::bit(32)::bigint/4294967296.0))::numeric)
    FROM p
$$;

-- Le Grand Sousse : Hammam Sousse, Akouda et Kalâa Sghira sont des communes à
-- part entière, Sidi Abdelhamid une délégation de Sousse.
INSERT INTO arrondissement VALUES
    ('SAB','Sidi Abdelhamid'), ('HSO','Hammam Sousse'), ('AKO','Akouda'), ('KSG','Kalâa Sghira');

-- Un secteur dépend de son code et de rien d'autre ; son nom est aussi une clé.
-- Le secteur d'un capteur n'est pas stocké : il se déduit (vie.v_capteurs).
CREATE TABLE secteur (
    code_secteur text PRIMARY KEY, nom text NOT NULL UNIQUE,
    code_arrondissement text NOT NULL REFERENCES arrondissement,
    latitude numeric(9,6) NOT NULL, longitude numeric(9,6) NOT NULL,
    CONSTRAINT secteur_grand_sousse CHECK (latitude BETWEEN 35.7 AND 36.0 AND longitude BETWEEN 10.5 AND 10.8)
);
INSERT INTO secteur VALUES
    ('BOU','Boujaafar, la Corniche','MED',35.8385,10.6310), ('VIE','Médina, vieille ville','MED',35.8251,10.6376),
    ('ALI','Ali Belhaouane','MED',35.8157,10.6435), ('CEN','Centre-ville, la gare','MED',35.8300,10.6385),
    ('ZOU','Ezzouhour','RYD',35.7938,10.5770), ('RIA','Cité Riadh','RYD',35.7996,10.5918),
    ('AHD','El Ahd El Jadid','RYD',35.8108,10.5955),
    ('SAH','Sahloul','JWH',35.8362,10.5960), ('JAW','Jawhara','JWH',35.8290,10.6180),
    ('BHS','Bouhsina','JWH',35.8207,10.6110), ('HED','Hédi Chaker','JWH',35.8131,10.6200),
    ('KHZ','Khezama','SNO',35.8525,10.6120), ('KHO','Khezama Ouest','SNO',35.8445,10.6065),
    ('SID','Sidi Abdelhamid','SAB',35.7951,10.6691), ('KSI','Ksibet Echatt','SAB',35.7930,10.6530),
    ('IBN','Ibn Khaldoun','SAB',35.8060,10.6405), ('TAI','Taïeb Mhiri','SAB',35.8110,10.6295),
    ('HAM','Hammam Sousse, le centre','HSO',35.8608,10.5894), ('PLA','Plage de Hammam Sousse','HSO',35.8665,10.6085),
    ('KAN','El Kantaoui','HSO',35.8915,10.5960),
    ('AKC','Akouda, le centre','AKO',35.8705,10.5705), ('TAN','Tantana','AKO',35.9110,10.5632),
    ('CHM','Chott Meriem','AKO',35.9340,10.5600), ('KAL','Kalâa Sghira','KSG',35.8230,10.5600);

-- Appareils ajoutés, pour que chaque secteur ait une sonde d'air, un compteur,
-- un bac suivi, et un lampadaire hors de la ville de Sousse. Le dernier chiffre
-- du numéro règle le niveau, comme dans sql/03. Khezama n'a pas de sonde d'air :
-- lancer.ps1 en installe deux, par l'ETL.
WITH ajouts(n,code_secteur,type) AS (VALUES
    (101,'KAN','qualité de l’air'),(102,'PLA','qualité de l’air'),(103,'HAM','qualité de l’air'),
    (111,'CHM','qualité de l’air'),(112,'TAN','qualité de l’air'),(113,'AKC','qualité de l’air'),
    (121,'SID','qualité de l’air'),(122,'IBN','qualité de l’air'),(123,'TAI','qualité de l’air'),(124,'KSI','qualité de l’air'),
    (131,'KAL','qualité de l’air'),
    (142,'VIE','trafic'),(144,'ALI','trafic'),(145,'AHD','trafic'),(146,'ZOU','trafic'),(149,'SAH','trafic'),
    (147,'BHS','trafic'),(148,'HED','trafic'),(151,'KHZ','trafic'),(152,'KHO','trafic'),(153,'SID','trafic'),
    (155,'KSI','trafic'),(154,'IBN','trafic'),(157,'TAI','trafic'),(158,'HAM','trafic'),(156,'PLA','trafic'),
    (150,'KAN','trafic'),(159,'AKC','trafic'),(160,'TAN','trafic'),(162,'CHM','trafic'),(161,'KAL','trafic'),
    (201,'BOU','déchets'),(202,'ALI','déchets'),(203,'CEN','déchets'),(204,'ZOU','déchets'),(205,'AHD','déchets'),
    (206,'JAW','déchets'),(207,'BHS','déchets'),(208,'HED','déchets'),(209,'KHZ','déchets'),(210,'KHO','déchets'),
    (211,'SID','déchets'),(212,'KSI','déchets'),(213,'IBN','déchets'),(214,'TAI','déchets'),(215,'HAM','déchets'),
    (216,'PLA','déchets'),(217,'KAN','déchets'),(218,'AKC','déchets'),(219,'TAN','déchets'),(220,'CHM','déchets'),
    (221,'KAL','déchets'),
    (231,'SID','éclairage'),(232,'TAI','éclairage'),(233,'HAM','éclairage'),(234,'KAN','éclairage'),
    (235,'AKC','éclairage'),(236,'CHM','éclairage'),(237,'KAL','éclairage'),(238,'RIA','éclairage'),
    (241,'KSI','énergie'),(242,'KAN','énergie'),(243,'AKC','énergie'),(244,'KAL','énergie')
)
INSERT INTO capteur
SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid, a.type,
       s.latitude + ((n%5)-2)*0.0004, s.longitude + ((n%3)-1)*0.0005,
       CASE WHEN n IN (148,207,232,235) THEN 'en maintenance' ELSE 'actif' END,
       current_date-(60+n%50), CASE a.type WHEN 'qualité de l’air' THEN 2 ELSE 1 END, s.code_arrondissement
FROM ajouts a JOIN secteur s USING (code_secteur);

INSERT INTO mesure
SELECT uuid_capteur, 'PM2.5', t, demo.pm25(code_arrondissement, right(uuid_capteur::text,2)::int, t)
FROM capteur CROSS JOIN LATERAL (
    SELECT date_bin('15 minutes', now(), '2026-01-01') - n*interval '15 minutes' AS t FROM generate_series(0,671) AS g(n)) AS quarts
WHERE type = 'qualité de l’air' AND right(uuid_capteur::text,3)::int > 100;
INSERT INTO mesure
SELECT uuid_capteur, CASE type WHEN 'trafic' THEN 'DEBIT' WHEN 'énergie' THEN 'PUISS' WHEN 'déchets' THEN 'REMPL' ELSE 'ECL' END, t,
       CASE type WHEN 'trafic' THEN demo.debit(code_arrondissement, right(uuid_capteur::text,2)::int, t)
                 WHEN 'énergie' THEN demo.puissance(code_arrondissement, right(uuid_capteur::text,2)::int, t)
                 WHEN 'déchets' THEN 25+(167-n+9*right(uuid_capteur::text,2)::int)%48
                 ELSE CASE WHEN extract(hour FROM t) BETWEEN 7 AND 17 THEN 2100 ELSE 25 END END
FROM capteur CROSS JOIN LATERAL (
    SELECT n, date_trunc('hour',now()) - n*interval '1 hour' AS t FROM generate_series(0,167) AS g(n)) AS heures
WHERE type <> 'qualité de l’air' AND right(uuid_capteur::text,3)::int > 100 AND statut = 'actif';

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
-- Secteur d'un capteur : le plus proche dans son arrondissement. Déduit, donc
-- jamais contradictoire, y compris pour un appareil installé plus tard.
CREATE VIEW vie.v_capteurs AS
SELECT c.uuid_capteur, s.code_secteur, s.nom AS secteur
FROM capteur c CROSS JOIN LATERAL (
    SELECT code_secteur, nom FROM secteur WHERE code_arrondissement = c.code_arrondissement
    ORDER BY pilotage.distance_km(c.latitude, c.longitude, latitude, longitude) LIMIT 1) AS s;

CREATE VIEW vie.v_secteurs AS
SELECT s.nom AS secteur, a.nom AS arrondissement, s.latitude, s.longitude
FROM secteur s JOIN arrondissement a USING (code_arrondissement);

-- Un secteur sans sonde reçoit une estimation, signalée comme telle.
CREATE VIEW vie.v_air AS
WITH mesures AS (
    SELECT code_secteur, avg(m.valeur) AS pm25
    FROM mesure m JOIN vie.v_capteurs USING (uuid_capteur)
    WHERE m.code_grandeur = 'PM2.5' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
    GROUP BY code_secteur
)
SELECT s.nom AS secteur, coalesce(m.pm25, pilotage.estimer_pm25(s.latitude, s.longitude)) AS pm25, m.pm25 IS NULL AS estime
FROM secteur s LEFT JOIN mesures m USING (code_secteur);

-- Un secteur sans relevé récent n'a pas de ligne : l'application dit « pas mesuré ».
CREATE VIEW vie.v_chaleur AS
SELECT secteur, avg(m.valeur) FILTER (WHERE m.instant > now()-interval '3 hours') AS temperature,
       max(m.valeur) AS maximum_24h
FROM mesure m JOIN vie.v_capteurs USING (uuid_capteur)
WHERE m.code_grandeur = 'TEMP' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
GROUP BY secteur
HAVING count(*) FILTER (WHERE m.instant > now()-interval '3 hours') > 0;

-- Moyenne par heure d'abord : un compteur qui émet plus souvent ne pèse pas plus.
CREATE VIEW vie.v_passages AS
WITH horaire AS (
    SELECT secteur, m.code_grandeur, extract(hour FROM m.instant AT TIME ZONE 'Africa/Tunis')::int AS heure, avg(m.valeur) AS debit
    FROM mesure m JOIN vie.v_capteurs USING (uuid_capteur)
    WHERE m.code_grandeur IN ('DEBIT','PIETONS') AND m.instant > now()-interval '24 hours' AND m.instant <= now()
    GROUP BY 1, 2, 3
)
SELECT secteur, code_grandeur, avg(debit) AS par_heure, (array_agg(heure ORDER BY debit DESC, heure))[1] AS heure_pointe
FROM horaire GROUP BY secteur, code_grandeur;

CREATE VIEW vie.v_dechets AS
SELECT secteur, avg(valeur) AS remplissage_pct, count(*) AS bacs
FROM (SELECT DISTINCT ON (m.uuid_capteur) secteur, m.valeur
      FROM mesure m JOIN vie.v_capteurs USING (uuid_capteur)
      WHERE m.code_grandeur = 'REMPL' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
      ORDER BY m.uuid_capteur, m.instant DESC) AS dernier
GROUP BY secteur;

CREATE VIEW vie.v_electricite AS
SELECT secteur, avg(m.valeur) AS puissance
FROM mesure m JOIN vie.v_capteurs USING (uuid_capteur)
WHERE m.code_grandeur = 'PUISS' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
GROUP BY secteur;

CREATE VIEW vie.v_eclairage AS
SELECT secteur, avg(m.valeur) AS lux_nuit
FROM mesure m JOIN vie.v_capteurs USING (uuid_capteur)
WHERE m.code_grandeur = 'ECL' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
  AND extract(hour FROM m.instant AT TIME ZONE 'Africa/Tunis') NOT BETWEEN 5 AND 20
GROUP BY secteur;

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
