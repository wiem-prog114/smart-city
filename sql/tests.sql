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
    PERFORM pg_temp.attendre_rejet('mesure négative',
        $q$INSERT INTO mesure VALUES ('00000000-0000-4000-8000-000000000001','PM2.5',now()-interval '1 year',-0.1)$q$,
        '23514','mesure_valeur_positive');
    PERFORM pg_temp.attendre_rejet('mesure NaN (NaN >= 0 est vrai en PostgreSQL)',
        $q$INSERT INTO mesure VALUES ('00000000-0000-4000-8000-000000000001','PM2.5',now()-interval '1 year','NaN')$q$,
        '23514','mesure_finie');
    PERFORM pg_temp.attendre_rejet('score négatif',
        'UPDATE citoyen SET score_engagement=-1 WHERE id_citoyen=30','23514','score_positif');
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
    -- PM2.5 variable mais reproductible : chaque relevé égale le générateur
    -- déterministe ; dispersion, pointes horaires et valeurs distinctes suffisantes.
    IF EXISTS (SELECT FROM mesure m JOIN capteur c USING (uuid_capteur)
               WHERE m.code_grandeur='PM2.5'
                 AND m.valeur IS DISTINCT FROM demo.pm25(c.code_arrondissement, right(c.uuid_capteur::text,2)::int, m.instant))
       OR EXISTS (SELECT FROM mesure WHERE code_grandeur='PM2.5' GROUP BY uuid_capteur
                  HAVING stddev_samp(valeur) < 3 OR count(DISTINCT valeur) < 100)
       OR (SELECT max(moy)-min(moy) FROM (
              SELECT avg(valeur) AS moy FROM mesure WHERE code_grandeur='PM2.5'
              GROUP BY extract(hour FROM instant AT TIME ZONE 'Africa/Tunis')) h) < 5 THEN
        RAISE EXCEPTION 'Série PM2.5 trop régulière ou non reproductible';
    END IF;
    IF (SELECT count(DISTINCT taux_pct) FROM v_disponibilite) <> 4 THEN
        RAISE EXCEPTION 'Disponibilité identique entre zones';
    END IF;
    IF (SELECT count(*) FROM position) < 100 OR (SELECT count(*) FROM consultation) <> 8
       OR (SELECT count(*) FROM participe_a) <> 129 OR (SELECT count(*) FROM citoyen) <> 30
       OR (SELECT count(*) FROM trajet WHERE date_depart <= now()) <> 60
       OR (SELECT count(*) FROM trajet WHERE date_depart > now()) <> 4
       OR EXISTS (SELECT FROM participe_a p JOIN consultation c USING (id_consultation)
                  WHERE p.instant_participation > now()
                     OR (p.instant_participation AT TIME ZONE 'Africa/Tunis')::date <> c.date_consultation) THEN
        RAISE EXCEPTION 'Volumes citoyens, consultations, trajets ou positions incorrects';
    END IF;
    -- Cohérence du scénario : durée et économie suivent la distance ; à temps égal,
    -- un bus hybride et un utilitaire électrique n'évitent pas le même CO₂.
    IF (SELECT corr(duree_min, economie_co2_kg) FROM trajet JOIN vehicule USING (plaque)
        WHERE type='Bus municipal') < 0.8
       OR (SELECT max(r)/min(r) FROM (SELECT sum(economie_co2_kg)/sum(duree_min) AS r
           FROM trajet JOIN vehicule USING (plaque) GROUP BY type) x) < 1.5 THEN
        RAISE EXCEPTION 'Trajets incohérents : économie sans lien avec la distance ou le véhicule';
    END IF;
    -- Analyse 2 de 07_analyses.sql : les 5 actifs de Nord, jamais relevés, et
    -- le compteur 25 de Jawhara, muet depuis 48 h.
    IF (SELECT array_agg(c.uuid_capteur ORDER BY c.uuid_capteur) FROM capteur c
        WHERE c.statut='actif' AND NOT EXISTS (
            SELECT FROM mesure m WHERE m.uuid_capteur=c.uuid_capteur
              AND m.instant > now()-interval '24 hours' AND m.instant <= now()))
       IS DISTINCT FROM ARRAY['00000000-0000-4000-8000-000000000025','00000000-0000-4000-8000-000000000031',
            '00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000033',
            '00000000-0000-4000-8000-000000000034','00000000-0000-4000-8000-000000000035']::uuid[] THEN
        RAISE EXCEPTION 'Capteurs actifs sans relevé récent inattendus';
    END IF;
    RAISE NOTICE 'OK : parc de 40 capteurs, 12 séries PM2.5 variables et reproductibles, Nord sans relevé, six mois d''interventions';
    RAISE NOTICE 'OK : 4 taux de disponibilité, 30 citoyens, 8 consultations, 129 participations, 60 + 4 trajets, % positions',
        (SELECT count(*) FROM position);
END;
$$;

-- Zone témoin : deux sondes avec des effectifs inégaux ; zone vide pour
-- distinguer absence de télémétrie et absence d'équipement. Annulées à la fin.
INSERT INTO arrondissement VALUES ('TEST','Zone témoin'),('VIDE','Zone vide');
INSERT INTO capteur
SELECT ('aaaaaaaa-0000-4000-8000-00000000000'||i)::uuid,'qualité de l’air',35.8,10.6,
       'actif',current_date,1,'TEST' FROM generate_series(1,2) AS g(i);
-- Trajets témoins : un départ dans une seconde (exclu), un départ à l'instant (retenu).
INSERT INTO trajet VALUES
    (9001,'241 TU 3100',now()+interval '1 second','Témoin','Futur',10,99),
    (9002,'241 TU 3100',now(),'Témoin','Présent',10,98);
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
       OR (SELECT string_agg(arrondissement||'='||actifs||'/'||total||'='||taux_pct,', ' ORDER BY arrondissement)
           FROM v_disponibilite WHERE arrondissement LIKE 'Sousse %')
          IS DISTINCT FROM 'Sousse Jawhara=8/10=80.00, Sousse Médina=9/10=90.00, Sousse Nord=5/10=50.00, Sousse Riadh=7/10=70.00' THEN
        RAISE EXCEPTION 'Disponibilité incorrecte';
    END IF;
    IF NOT EXISTS (SELECT FROM v_predictif_mois WHERE nb_interventions=2 AND economie_tnd=400) THEN
        RAISE EXCEPTION 'Bilan prédictif incorrect';
    END IF;
    IF (SELECT count(*) FROM v_citoyens_engages) <> 10 OR NOT EXISTS (SELECT FROM v_citoyens_engages WHERE id_citoyen=10)
       OR EXISTS (SELECT FROM v_citoyens_engages WHERE id_citoyen=11) THEN
        RAISE EXCEPTION 'Classement des citoyens incorrect';
    END IF;
    -- Départ futur exclu, départ à l'instant retenu ; les 4 trajets planifiés
    -- (économies annoncées dignes du classement) n'apparaissent pas.
    IF (SELECT count(*) FROM v_trajets_co2) <> 10
       OR (SELECT id_trajet FROM v_trajets_co2 ORDER BY economie_co2_kg DESC, id_trajet LIMIT 1) <> 9002
       OR EXISTS (SELECT FROM v_trajets_co2 v JOIN trajet t USING (id_trajet) WHERE t.date_depart > now())
       OR EXISTS (SELECT FROM v_trajets_co2 WHERE id_trajet IN (9001,61,62,63,64))
       OR (SELECT array_agg(id_trajet ORDER BY economie_co2_kg DESC, id_trajet) FROM v_trajets_co2) IS DISTINCT FROM (
           SELECT array_agg(id_trajet ORDER BY economie_co2_kg DESC, id_trajet) FROM (SELECT id_trajet, economie_co2_kg FROM trajet WHERE date_depart <= now()
                                              ORDER BY economie_co2_kg DESC, id_trajet LIMIT 10) s) THEN
        RAISE EXCEPTION 'Classement des trajets incorrect';
    END IF;
    RAISE NOTICE 'OK : remplacement du dernier intervenant, départs futurs exclus et résultats des six vues';
END;
$$;
ROLLBACK;
