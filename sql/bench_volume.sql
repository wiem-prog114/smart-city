-- Performance à l'échelle : un an de relevés pour 150 sondes au pas de 15 min.
-- À lancer dans une base VIDE dédiée (environ 2 Go, une à deux minutes) :
--   psql -d postgres -c "CREATE DATABASE smart_city_bench"
--   psql -X -v ON_ERROR_STOP=1 -d smart_city_bench -f sql/bench_volume.sql
-- Même forme que mesure ; seul le volume change. Médiane de 7 passages, cache chaud.
\set QUIET on
\pset pager off
SET client_min_messages = warning;
SET max_parallel_workers_per_gather = 0;  -- compare les accès, pas le nombre de cœurs
CREATE TABLE capteur AS SELECT ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid AS uuid_capteur,
       'Z'||(i%4) AS zone FROM generate_series(1,150) i;
ALTER TABLE capteur ADD PRIMARY KEY (uuid_capteur);
CREATE TABLE mesure (uuid_capteur uuid NOT NULL, code_grandeur text NOT NULL, instant timestamptz NOT NULL, valeur numeric NOT NULL);
INSERT INTO mesure SELECT uuid_capteur,'PM2.5',t, round((20+10*random())::numeric,1)
FROM generate_series(date_trunc('hour',now())-interval '365 days', now(), interval '15 minutes') t CROSS JOIN capteur;
VACUUM (ANALYZE) mesure; ANALYZE capteur;
CREATE TABLE resultat (n serial, question text, acces text, ms numeric, taille text);
CREATE FUNCTION chrono(sql text) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE d timestamptz; r float8[] := '{}';
BEGIN
    FOR i IN 1..8 LOOP
        d := clock_timestamp(); EXECUTE 'SELECT count(*) FROM ('||sql||') q';
        IF i > 1 THEN r := r || extract(epoch FROM clock_timestamp()-d)::float8*1000; END IF;
    END LOOP;
    RETURN round((SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY x) FROM unnest(r) x)::numeric, 1);
END;
$$;
\set jour 'SELECT zone, avg(valeur) a FROM mesure JOIN capteur USING (uuid_capteur) WHERE code_grandeur=''PM2.5'' AND instant > now()-interval ''24 hours'' AND instant <= now() GROUP BY zone OFFSET 0'
\set an 'SELECT zone, date_trunc(''month'',instant) m, avg(valeur) a FROM mesure JOIN capteur USING (uuid_capteur) WHERE code_grandeur=''PM2.5'' GROUP BY 1,2 OFFSET 0'
INSERT INTO resultat(question,acces,ms,taille) VALUES ('24 h par zone','lecture complète, aucun index',chrono(:'jour'),pg_size_pretty(pg_relation_size('mesure')));
-- BRIN mesuré avant de créer la clé : sinon le planificateur préfère la clé.
CREATE INDEX b ON mesure USING brin (instant); ANALYZE mesure;
INSERT INTO resultat(question,acces,ms,taille) VALUES ('24 h par zone','index BRIN sur instant',chrono(:'jour'),pg_size_pretty(pg_relation_size('b')));
\echo Plan avec BRIN
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) :jour;
DROP INDEX b;
ALTER TABLE mesure ADD PRIMARY KEY (uuid_capteur, code_grandeur, instant); ANALYZE mesure;
INSERT INTO resultat(question,acces,ms,taille) VALUES ('24 h par zone','clé primaire (capteur en tête)',chrono(:'jour'),pg_size_pretty(pg_relation_size('mesure_pkey')));
\echo Plan avec la clé primaire
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) :jour;
CREATE INDEX c ON mesure (instant) INCLUDE (uuid_capteur, valeur) WHERE code_grandeur='PM2.5'; VACUUM (ANALYZE) mesure;
INSERT INTO resultat(question,acces,ms,taille) VALUES ('24 h par zone','index partiel couvrant (06_indexes.sql)',chrono(:'jour'),pg_size_pretty(pg_relation_size('c')));
\echo Plan avec index partiel couvrant
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) :jour;
INSERT INTO resultat(question,acces,ms,taille) VALUES ('moyenne par mois, un an','relevés bruts',chrono(:'an'),NULL);
-- Somme et effectif, pas la moyenne : une moyenne de moyennes serait fausse
-- dès que les heures n'ont pas le même nombre de relevés.
CREATE MATERIALIZED VIEW mesure_horaire AS
SELECT uuid_capteur, date_trunc('hour',instant) AS heure, sum(valeur) AS somme, count(*) AS nb
FROM mesure WHERE code_grandeur='PM2.5' GROUP BY 1,2;
ANALYZE mesure_horaire;
\set pre 'SELECT zone, date_trunc(''month'',heure) m, sum(somme)/sum(nb) a FROM mesure_horaire JOIN capteur USING (uuid_capteur) GROUP BY 1,2 OFFSET 0'
INSERT INTO resultat(question,acces,ms,taille) VALUES ('moyenne par mois, un an','agrégat horaire matérialisé',chrono(:'pre'),pg_size_pretty(pg_relation_size('mesure_horaire')));
\echo Écart entre brut et agrégat (0 attendu)
SELECT count(*) AS ecarts FROM (:an) x FULL JOIN (:pre) y USING (zone,m) WHERE abs(x.a-y.a) > 1e-9 OR x.a IS NULL OR y.a IS NULL;
SELECT count(*) AS lignes FROM mesure;
SELECT question, acces, ms AS mediane_ms, taille FROM resultat ORDER BY n;
