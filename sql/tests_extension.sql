-- Après 09 et 10, sur une base neuve. Tout est annulé à la fin.
BEGIN;
CREATE FUNCTION pg_temp.attendre_rejet(cas text, commande text, attendu text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE contrainte text;
BEGIN
    BEGIN
        EXECUTE commande;
        SET CONSTRAINTS ALL IMMEDIATE;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS contrainte = CONSTRAINT_NAME;
        IF contrainte IS DISTINCT FROM attendu THEN RAISE; END IF;
        RAISE NOTICE 'OK : % [%]', cas, contrainte;
        RETURN;
    END;
    RAISE EXCEPTION 'Échec du test : écriture acceptée (%)', cas;
END;
$$;
DO $$
BEGIN
    PERFORM pg_temp.attendre_rejet('PM2.5 émis par un compteur de trafic',
        $q$INSERT INTO mesure VALUES ('00000000-0000-4000-8000-000000000031','PM2.5',now(),500)$q$,'mesure_grandeur_compatible');
    PERFORM pg_temp.attendre_rejet('mesure transférée à un capteur d''un autre type',
        $q$UPDATE mesure SET uuid_capteur='00000000-0000-4000-8000-000000000031'
           WHERE uuid_capteur='00000000-0000-4000-8000-000000000001'$q$,'mesure_grandeur_compatible');
    PERFORM pg_temp.attendre_rejet('type d''un capteur déjà utilisé',
        $q$UPDATE capteur SET type='trafic' WHERE uuid_capteur='00000000-0000-4000-8000-000000000001'$q$,'capteur_type_fige');
    PERFORM pg_temp.attendre_rejet('bac rempli à plus de 100 %',
        $q$INSERT INTO mesure SELECT uuid_capteur,'REMPL',now(),101 FROM capteur WHERE type='déchets' LIMIT 1$q$,'mesure_remplissage_max');
    PERFORM pg_temp.attendre_rejet('intervention avant l''installation',
        $q$UPDATE intervention SET date_intervention='1990-01-01' WHERE id_intervention=3$q$,'intervention_apres_installation');
    PERFORM pg_temp.attendre_rejet('mesure avant l''installation',
        $q$INSERT INTO mesure VALUES ('00000000-0000-4000-8000-000000000001','PM2.5','1990-01-01',5)$q$,'mesure_apres_installation');
    PERFORM pg_temp.attendre_rejet('compatibilité retirée alors que des mesures existent',
        $q$DELETE FROM compatibilite WHERE code_grandeur='PM2.5'$q$,'compatibilite_utilisee');
    PERFORM pg_temp.attendre_rejet('intervenant ajouté à deux opérations simultanées',
        $q$WITH i AS (INSERT INTO intervention SELECT 903,uuid_capteur,'T05',date_intervention+interval '1 minute','corrective',10,5,0,NULL,'en attente',NULL
           FROM intervention WHERE id_intervention=1) INSERT INTO effectue VALUES (903,'T01')$q$,'intervenant_disponible');
    PERFORM pg_temp.attendre_rejet('opération déplacée sur un créneau occupé',
        $q$UPDATE intervention SET date_intervention=(SELECT date_intervention FROM intervention WHERE id_intervention=11)
           WHERE id_intervention=14 $q$,'intervenant_disponible');
    PERFORM pg_temp.attendre_rejet('deux trajets simultanés du même véhicule',
        $q$INSERT INTO trajet SELECT 5000,plaque,date_depart+interval '1 minute','A','B',5,1 FROM trajet WHERE id_trajet=1$q$,'trajet_sans_chevauchement');
    PERFORM pg_temp.attendre_rejet('deux statuts au même moment',
        $q$INSERT INTO historique_statut VALUES ('00000000-0000-4000-8000-000000000001',tstzrange(now()-interval '1 hour',now()),'hors service')$q$,'historique_statut_pkey');
END;
$$;
-- Un trajet peut partir à l'instant où le précédent arrive (borne exclue).
INSERT INTO trajet SELECT 5001,plaque,date_depart+make_interval(mins=>duree_min),'A','B',5,1 FROM trajet WHERE id_trajet=1;

-- Historique : deux changements dans une transaction, puis accord avec capteur.
UPDATE capteur SET statut='en maintenance' WHERE uuid_capteur='00000000-0000-4000-8000-000000000001';
UPDATE capteur SET statut='hors service' WHERE uuid_capteur='00000000-0000-4000-8000-000000000001';
INSERT INTO capteur VALUES ('bbbbbbbb-0000-4000-8000-000000000001','trafic',35.8,10.6,'actif',current_date,1,'MED');
DO $$
BEGIN
    IF (SELECT array_agg(statut ORDER BY periode) FROM historique_statut WHERE uuid_capteur='00000000-0000-4000-8000-000000000001')
       IS DISTINCT FROM ARRAY['actif','hors service'] THEN RAISE EXCEPTION 'Historique de statut incorrect'; END IF;
    IF EXISTS (SELECT FROM capteur c LEFT JOIN historique_statut h ON h.uuid_capteur=c.uuid_capteur AND h.periode @> now()
               WHERE h.statut IS DISTINCT FROM c.statut) THEN RAISE EXCEPTION 'Statut courant et période ouverte en désaccord'; END IF;
    RAISE NOTICE 'OK : historique des statuts, accord avec le statut courant';
END;
$$;
ROLLBACK;

-- Analyses : cas témoins calculables à la main.
BEGIN;
INSERT INTO arrondissement VALUES ('TST','Zone témoin');
INSERT INTO capteur SELECT ('cccccccc-0000-4000-8000-00000000000'||i)::uuid,'qualité de l’air',36.5,11.5,'actif',
       current_date-10,1,'TST' FROM generate_series(1,3) i;
-- Heures −6 à −1 : 30, 30, 30, 10, 40, 40 → deux épisodes, de 3 h et 2 h.
INSERT INTO mesure SELECT ('cccccccc-0000-4000-8000-00000000000'||i)::uuid,'PM2.5',date_trunc('hour',now())-h*interval '1 hour',
       CASE h WHEN 3 THEN 10 WHEN 2 THEN 40 WHEN 1 THEN 40 ELSE 30 END
FROM generate_series(1,6) h, generate_series(1,3) i;
DO $$
BEGIN
    IF (SELECT array_agg(duree_h ORDER BY debut) FROM pilotage.episodes_pollution(25,7) WHERE arrondissement='Zone témoin')
       IS DISTINCT FROM ARRAY[3,2]::bigint[] THEN RAISE EXCEPTION 'Épisodes de pollution incorrects'; END IF;
    -- Au point exact des sondes témoins, l'estimation redonne leur moyenne (30).
    IF abs(pilotage.estimer_pm25(36.5,11.5) - 30) > 0.1 THEN RAISE EXCEPTION 'Estimation IDW incorrecte'; END IF;
    IF (SELECT count(*) FROM pilotage.v_priorite_maintenance) <> 43
       OR EXISTS (SELECT FROM pilotage.v_priorite_maintenance WHERE score NOT BETWEEN 0 AND 100)
       OR (SELECT score FROM pilotage.v_priorite_maintenance WHERE uuid_capteur='00000000-0000-4000-8000-000000000025') < 40 THEN
        RAISE EXCEPTION 'Priorité de maintenance incorrecte'; END IF;
    IF (SELECT max(cumul_pct) FROM pilotage.v_pareto_co2) <> 100
       OR (SELECT economie_kg FROM pilotage.v_bilan_co2 WHERE energie='Total')
          <> (SELECT sum(economie_co2_kg) FROM trajet WHERE date_depart<=now()) THEN RAISE EXCEPTION 'Bilan CO₂ incorrect'; END IF;
    -- Division relationnelle : même résultat par comptage.
    IF (SELECT array_agg(id_citoyen ORDER BY id_citoyen) FROM pilotage.v_citoyens_assidus) IS DISTINCT FROM (
        SELECT array_agg(id_citoyen ORDER BY id_citoyen) FROM (
            SELECT p.id_citoyen FROM participe_a p JOIN participe_a r ON r.id_consultation=p.id_consultation AND r.id_citoyen=1
            WHERE p.id_citoyen<>1 GROUP BY p.id_citoyen
            HAVING count(*)=(SELECT count(*) FROM participe_a WHERE id_citoyen=1)) s)
       OR NOT EXISTS (SELECT FROM pilotage.v_citoyens_assidus) THEN RAISE EXCEPTION 'Division relationnelle incorrecte'; END IF;
    IF EXISTS (SELECT FROM pilotage.v_disponibilite_30j WHERE arrondissement LIKE 'Sousse %' AND taux_30j NOT BETWEEN 90 AND 100) THEN
        RAISE EXCEPTION 'Disponibilité sur 30 jours incorrecte'; END IF;
    IF (SELECT count(*) FROM pilotage.v_positions_actuelles) <> 4 OR EXISTS (
        SELECT FROM pilotage.v_positions_actuelles a JOIN position p USING (plaque) WHERE p.instant > a.instant AND p.instant <= now()) THEN
        RAISE EXCEPTION 'Positions actuelles incorrectes'; END IF;
    RAISE NOTICE 'OK : épisodes, estimation, priorités, CO₂, division, disponibilité vécue, positions';
END;
$$;
ROLLBACK;
