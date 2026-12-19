-- Rôle de connexion du tableau de bord, en lecture seule. À exécuter par un
-- superutilisateur, dans la base du tableau de bord, après 01–04. Rejouable.
--
-- Aucun mot de passe ici : le définir à part (psql : \password smartcity_lecture)
-- et le placer dans %APPDATA%\postgresql\pgpass.conf côté client.
--
-- Privilèges accordés, et rien d'autre (aucun privilège par défaut) :
--   * SELECT sur les six vues du contrat (docs/contrat_vues.md). Une vue lit
--     ses tables avec les droits de son propriétaire : la vue suffit.
--   * SELECT sur les seules tables lues par sql/07_analyses.sql : mesure,
--     capteur, arrondissement, intervention. Les trois analyses sont des
--     requêtes exécutées par le tableau de bord, pas des vues : elles lisent
--     les tables avec les droits du rôle connecté.
-- citoyen, trajet, technicien et les autres tables restent inaccessibles.
BEGIN;

-- Un rôle est global au serveur : on ne le crée que s'il n'existe pas encore.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'smartcity_lecture') THEN
        CREATE ROLE smartcity_lecture LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
    END IF;
END;
$$;
-- Attributs réaffirmés si le rôle existait déjà avec d'autres valeurs.
ALTER ROLE smartcity_lecture LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
-- Toute session du rôle démarre en lecture seule, quel que soit le client.
ALTER ROLE smartcity_lecture SET default_transaction_read_only = on;

DO $$
BEGIN
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO smartcity_lecture', current_database());
END;
$$;
GRANT USAGE ON SCHEMA public TO smartcity_lecture;

-- Les six vues du contrat.
GRANT SELECT ON v_carte_pollution, v_zones_polluees, v_disponibilite,
                v_predictif_mois, v_citoyens_engages, v_trajets_co2
    TO smartcity_lecture;
-- Les tables lues par les trois analyses de 07_analyses.sql.
GRANT SELECT ON mesure, capteur, arrondissement, intervention TO smartcity_lecture;

COMMIT;
