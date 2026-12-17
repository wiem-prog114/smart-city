-- À exécuter après 01–04. Chaque échec attendu est isolé dans une
-- sous-transaction. Une autre erreur, ou une écriture acceptée, fait échouer le test.
BEGIN;
CREATE FUNCTION pg_temp.attendre_rejet(cas text, commande text, etat text, attendu text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE contrainte text;
BEGIN
    BEGIN
        EXECUTE commande;
        SET CONSTRAINTS ALL IMMEDIATE; -- vérifie aussi l'état de fin de transaction
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS contrainte = CONSTRAINT_NAME;
        IF SQLSTATE <> etat OR contrainte IS DISTINCT FROM attendu THEN RAISE; END IF;
        RAISE NOTICE 'OK : % [% / %]', cas, SQLSTATE, contrainte;
        RETURN;
    END;
    RAISE EXCEPTION 'Échec du test : écriture acceptée (%)', cas;
END;
$$;

DO $$
BEGIN
    PERFORM pg_temp.attendre_rejet('fiche sans intervenant',
        $q$INSERT INTO intervention SELECT 901,uuid_capteur,matricule_validateur,date_intervention,nature,duree_min,
        cout_tnd,reduction_co2_kg,economie_estimee_tnd,statut_ia,date_decision_ia FROM intervention WHERE id_intervention=1$q$,
        '23514','intervention_equipe_non_vide');
    PERFORM pg_temp.attendre_rejet('validateur ajouté aux intervenants',
        $q$INSERT INTO effectue VALUES (1,'T03')$q$,'23514','intervention_roles_distincts');
    PERFORM pg_temp.attendre_rejet('intervenant désigné comme validateur',
        $q$UPDATE intervention SET matricule_validateur='T01' WHERE id_intervention=1$q$,'23514','intervention_roles_distincts');
    PERFORM pg_temp.attendre_rejet('suppression du dernier intervenant',
        'DELETE FROM effectue WHERE id_intervention=2','23514','intervention_equipe_non_vide');
    PERFORM pg_temp.attendre_rejet('dernier intervenant déplacé vers une autre fiche',
        'UPDATE effectue SET id_intervention=3 WHERE id_intervention=2','23514','intervention_equipe_non_vide');
    PERFORM pg_temp.attendre_rejet('vidage de toutes les équipes',
        'TRUNCATE effectue','23514','intervention_equipe_non_vide');
    PERFORM pg_temp.attendre_rejet('estimation sur une corrective',
        $q$INSERT INTO intervention SELECT 902,uuid_capteur,'T02',now(),'corrective',10,5,0,20,'en attente',NULL FROM intervention WHERE id_intervention=1$q$,
        '23514','intervention_estimation');
    PERFORM pg_temp.attendre_rejet('prédictive sans estimation',
        'UPDATE intervention SET economie_estimee_tnd=NULL WHERE id_intervention=1','23514','intervention_estimation');
    PERFORM pg_temp.attendre_rejet('IA en attente avec une date',
        'UPDATE intervention SET date_decision_ia=now() WHERE id_intervention=2','23514','intervention_decision_ia');
    PERFORM pg_temp.attendre_rejet('IA acceptée sans date',
        'UPDATE intervention SET date_decision_ia=NULL WHERE id_intervention=1','23514','intervention_decision_ia');
    PERFORM pg_temp.attendre_rejet('IA refusée avant intervention',
        $q$UPDATE intervention SET date_decision_ia=date_intervention-interval '1 second' WHERE id_intervention=4$q$,
        '23514','intervention_decision_ia');
    PERFORM pg_temp.attendre_rejet('statut IA inconnu',
        $q$UPDATE intervention SET statut_ia='autre' WHERE id_intervention=1$q$,'23514','intervention_decision_ia');
    PERFORM pg_temp.attendre_rejet('position hors du globe',
        $q$INSERT INTO position VALUES ('241 TU 3100',now(),91,10.6)$q$,'23514','position_coordonnees');
    PERFORM pg_temp.attendre_rejet('mesure en double',
        'INSERT INTO mesure SELECT * FROM mesure LIMIT 1','23505','mesure_pkey');
    PERFORM pg_temp.attendre_rejet('véhicule inconnu',
        $q$INSERT INTO position VALUES ('inconnu',now(),35.82,10.63)$q$,'23503','position_plaque_fkey');
END;
$$;

-- Cas valide : remplacer le seul intervenant dans la même transaction.
DELETE FROM effectue WHERE id_intervention=2;
INSERT INTO effectue VALUES (2,'T03');
SET CONSTRAINTS ALL IMMEDIATE;

-- Vérifier la couverture du jeu avant d'ajouter les cas limites du test.
DO $$
BEGIN
    IF (SELECT count(*) FROM capteur) <> 40 OR (SELECT count(DISTINCT type) FROM capteur) <> 5
       OR (SELECT count(DISTINCT statut) FROM capteur) <> 3 OR EXISTS (
           SELECT a.code_arrondissement FROM arrondissement a LEFT JOIN capteur c USING (code_arrondissement)
           GROUP BY a.code_arrondissement HAVING count(c.uuid_capteur) <> 10
       ) THEN RAISE EXCEPTION 'Parc de démonstration incomplet'; END IF;
    IF (SELECT count(*) FROM capteur WHERE type='qualité de l’air') <> 12 OR EXISTS (
        SELECT c.uuid_capteur FROM capteur c LEFT JOIN mesure m
          ON m.uuid_capteur=c.uuid_capteur AND m.code_grandeur='PM2.5'
        WHERE c.type='qualité de l’air' GROUP BY c.uuid_capteur
        HAVING count(m.instant)<>672 OR max(m.instant)-min(m.instant)<>671*interval '15 minutes'
           OR max(m.instant)>now()
           OR bool_or(m.instant<>date_bin('15 minutes',m.instant,timestamptz '2000-01-01 00:00+00'))
    ) THEN RAISE EXCEPTION 'Série PM2.5 incomplète ou horodatage incorrect'; END IF;
    IF EXISTS (SELECT FROM mesure JOIN capteur USING (uuid_capteur) WHERE code_arrondissement='SNO')
       OR (SELECT count(*) FROM v_carte_pollution)<>12 OR (SELECT count(*) FROM v_zones_polluees)<>3 THEN
        RAISE EXCEPTION 'Couverture géographique incorrecte';
    END IF;
    IF (SELECT count(DISTINCT date_trunc('month',date_intervention,'Africa/Tunis')) FROM intervention)<>6 THEN
        RAISE EXCEPTION 'Historique attendu sur six mois civils';
    END IF;
    RAISE NOTICE 'OK : parc de 40 capteurs, 12 séries de 672 quarts d''heure, Nord sans relevé, six mois d''interventions';
END;
$$;

-- Zone témoin : deux sondes avec des effectifs inégaux ; zone vide pour
-- distinguer absence de télémétrie et absence d'équipement. Annulées à la fin.
INSERT INTO arrondissement VALUES ('TEST','Zone témoin'),('VIDE','Zone vide');
INSERT INTO capteur
SELECT ('aaaaaaaa-0000-4000-8000-00000000000'||i)::uuid,'qualité de l’air',35.8,10.6,
       'actif',current_date,1,'TEST' FROM generate_series(1,2) AS g(i);
INSERT INTO mesure VALUES
    ('aaaaaaaa-0000-4000-8000-000000000001','PM2.5',now()-interval '24 hours',1000),
    ('aaaaaaaa-0000-4000-8000-000000000001','PM2.5',now()+interval '1 second',1000),
    ('aaaaaaaa-0000-4000-8000-000000000001','PM2.5',now()-interval '23 hours',10),
    ('aaaaaaaa-0000-4000-8000-000000000001','PM2.5',now()-interval '2 hours',14),
    ('aaaaaaaa-0000-4000-8000-000000000002','PM2.5',now(),30);
DO $$
BEGIN
    IF (SELECT pm25_moyen FROM v_carte_pollution WHERE uuid_capteur='aaaaaaaa-0000-4000-8000-000000000001') IS DISTINCT FROM 12 THEN
        RAISE EXCEPTION 'Carte PM2.5 incorrecte';
    END IF;
    IF (SELECT pm25_moyen FROM v_zones_polluees WHERE arrondissement='Zone témoin') IS DISTINCT FROM 18 THEN
        RAISE EXCEPTION 'Moyenne par mesure incorrecte';
    END IF;
    IF NOT EXISTS (SELECT FROM v_disponibilite WHERE arrondissement='Zone vide' AND total=0 AND actifs=0 AND taux_pct IS NULL)
       OR NOT EXISTS (SELECT FROM v_disponibilite WHERE arrondissement='Sousse Nord' AND total=10 AND actifs=8 AND taux_pct=80) THEN
        RAISE EXCEPTION 'Disponibilité incorrecte';
    END IF;
    IF NOT EXISTS (SELECT FROM v_predictif_mois WHERE nb_interventions=2 AND economie_tnd=400) THEN
        RAISE EXCEPTION 'Bilan prédictif incorrect';
    END IF;
    IF (SELECT count(*) FROM v_citoyens_engages) <> 10 OR NOT EXISTS (SELECT FROM v_citoyens_engages WHERE id_citoyen=10)
       OR EXISTS (SELECT FROM v_citoyens_engages WHERE id_citoyen=11) THEN
        RAISE EXCEPTION 'Classement des citoyens incorrect';
    END IF;
    IF (SELECT count(*) FROM v_trajets_co2) <> 10 OR (SELECT min(economie_co2_kg) FROM v_trajets_co2) <> 2.1 THEN
        RAISE EXCEPTION 'Classement des trajets incorrect';
    END IF;
    RAISE NOTICE 'OK : remplacement du dernier intervenant et résultats des six vues';
END;
$$;
ROLLBACK;
