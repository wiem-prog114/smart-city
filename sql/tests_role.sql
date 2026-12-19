-- Tests du rôle smartcity_lecture, après 01–04 et 08_role_lecture.sql.
-- À exécuter par un superutilisateur, depuis la racine du dépôt, avec
-- psql -v ON_ERROR_STOP=1 : une analyse refusée arrête le script.
-- Les commandes s'exécutent sous SET ROLE smartcity_lecture ; chaque refus
-- attendu est isolé dans une sous-transaction ; tout est annulé à la fin.
BEGIN;
CREATE FUNCTION pg_temp.attendre_refus(cas text, commande text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE commande;
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'OK : % [%]', cas, SQLSTATE;
        RETURN;
    END;
    RAISE EXCEPTION 'Échec du test : commande acceptée (%)', cas;
END;
$$;

-- Attributs du rôle et privilèges exacts, vus du superutilisateur.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'smartcity_lecture'
                   AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
                   AND 'default_transaction_read_only=on' = ANY (rolconfig)) THEN
        RAISE EXCEPTION 'Attributs du rôle smartcity_lecture incorrects';
    END IF;
    IF NOT has_database_privilege('smartcity_lecture', current_database(), 'CONNECT')
       OR NOT has_schema_privilege('smartcity_lecture', 'public', 'USAGE')
       OR has_schema_privilege('smartcity_lecture', 'public', 'CREATE') THEN
        RAISE EXCEPTION 'Droits sur la base ou le schéma incorrects';
    END IF;
    -- Lecture : exactement les 6 vues et les 4 tables des analyses.
    IF (SELECT array_agg(c.relname::text ORDER BY c.relname)
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND has_any_column_privilege('smartcity_lecture', c.oid, 'SELECT'))
       IS DISTINCT FROM ARRAY['arrondissement', 'capteur', 'intervention', 'mesure',
            'v_carte_pollution', 'v_citoyens_engages', 'v_disponibilite',
            'v_predictif_mois', 'v_trajets_co2', 'v_zones_polluees'] THEN
        RAISE EXCEPTION 'Relations lisibles par smartcity_lecture inattendues';
    END IF;
    -- Aucune écriture, nulle part ; aucun privilège par défaut.
    IF EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
                 AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
                 AND (has_table_privilege('smartcity_lecture', c.oid,
                          'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                      OR has_any_column_privilege('smartcity_lecture', c.oid, 'INSERT, UPDATE, REFERENCES')))
       OR EXISTS (SELECT FROM pg_default_acl d, aclexplode(d.defaclacl) a
                  WHERE a.grantee = 'smartcity_lecture'::regrole) THEN
        RAISE EXCEPTION 'Privilège d''écriture ou par défaut inattendu';
    END IF;
    RAISE NOTICE 'OK : rôle LOGIN sans super-droits, lecture seule par défaut, SELECT sur 6 vues et 4 tables, rien d''autre';
END;
$$;

SET ROLE smartcity_lecture;

DO $$
BEGIN
    IF current_user <> 'smartcity_lecture' THEN
        RAISE EXCEPTION 'SET ROLE sans effet';
    END IF;
    PERFORM count(*) FROM v_carte_pollution;
    PERFORM count(*) FROM v_zones_polluees;
    PERFORM count(*) FROM v_disponibilite;
    PERFORM count(*) FROM v_predictif_mois;
    PERFORM count(*) FROM v_citoyens_engages;
    PERFORM count(*) FROM v_trajets_co2;
    RAISE NOTICE 'OK : les six vues du contrat sont lisibles par smartcity_lecture';
END;
$$;

-- Les trois analyses, lues dans le fichier lui-même pour ne pas en diverger
-- (leurs résultats s'affichent ; un refus arrête le script).
\ir 07_analyses.sql
DO $$ BEGIN RAISE NOTICE 'OK : les trois analyses de 07_analyses.sql s''exécutent sous smartcity_lecture'; END; $$;

DO $$
BEGIN
    PERFORM pg_temp.attendre_refus('lecture de citoyen', 'SELECT * FROM citoyen');
    PERFORM pg_temp.attendre_refus('lecture de trajet', 'SELECT * FROM trajet');
    PERFORM pg_temp.attendre_refus('lecture de technicien', 'SELECT * FROM technicien');
    PERFORM pg_temp.attendre_refus('écriture dans mesure',
        $q$INSERT INTO mesure VALUES ('00000000-0000-4000-8000-000000000001','PM2.5',now()-interval '1 year',1)$q$);
END;
$$;

RESET ROLE;
ROLLBACK;
