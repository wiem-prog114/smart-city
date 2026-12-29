-- Contrôle de 11_vie_quotidienne.sql. N'écrit rien : tout est annulé.
BEGIN;
DO $$
BEGIN
    IF (SELECT count(*) FROM vie.v_secteurs) <> 24 THEN RAISE EXCEPTION '24 secteurs attendus'; END IF;
    IF (SELECT count(*) FROM vie.v_capteurs) <> (SELECT count(*) FROM capteur) THEN RAISE EXCEPTION 'Un capteur sans secteur, ou dans deux'; END IF;
    -- Aucun appareil à plus de 400 m du repère de son secteur : coordonnées cohérentes.
    IF EXISTS (SELECT FROM capteur c JOIN vie.v_capteurs USING (uuid_capteur) JOIN secteur s USING (code_secteur)
               WHERE pilotage.distance_km(c.latitude, c.longitude, s.latitude, s.longitude) > 0.4)
        THEN RAISE EXCEPTION 'Capteur loin de son secteur'; END IF;
    IF (SELECT array_agg(secteur ORDER BY secteur) FROM vie.v_air WHERE estime) <> ARRAY['Khezama','Khezama Ouest']
        THEN RAISE EXCEPTION 'Seul Khezama doit être estimé avant l''ETL'; END IF;
    IF (SELECT count(*) FROM vie.v_chaleur) <> 22 OR EXISTS (SELECT FROM vie.v_chaleur WHERE secteur LIKE 'Khezama%')
        THEN RAISE EXCEPTION 'Température : 22 secteurs mesurés, Khezama sans sonde'; END IF;
    IF EXISTS (SELECT FROM mesure WHERE code_grandeur = 'TEMP' AND valeur NOT BETWEEN 3 AND 40)
        THEN RAISE EXCEPTION 'Température hors du climat de Sousse'; END IF;
    IF EXISTS (SELECT FROM mesure m JOIN capteur c USING (uuid_capteur) WHERE m.code_grandeur = 'TEMP'
               AND m.valeur <> demo.temperature(c.code_arrondissement, right(m.uuid_capteur::text,2)::int, m.instant))
        THEN RAISE EXCEPTION 'Température non reproductible'; END IF;
    IF (SELECT count(DISTINCT round(par_heure)) FROM vie.v_passages WHERE code_grandeur = 'DEBIT') < 2
        THEN RAISE EXCEPTION 'Le trafic doit différer d''un quartier à l''autre'; END IF;
    IF (SELECT secteur FROM vie.v_passages WHERE code_grandeur = 'PIETONS' ORDER BY par_heure DESC LIMIT 1) <> 'Médina, vieille ville'
        THEN RAISE EXCEPTION 'La médina doit être la plus fréquentée'; END IF;
    IF EXISTS (SELECT FROM vie.v_departs WHERE date_depart <= now()) THEN RAISE EXCEPTION 'Un départ déjà passé est annoncé'; END IF;
    IF EXISTS (SELECT FROM vie.v_dechets WHERE remplissage_pct NOT BETWEEN 0 AND 100) THEN RAISE EXCEPTION 'Remplissage impossible'; END IF;
    IF (SELECT sum(trajets) FROM vie.v_durees) <> (SELECT count(*) FROM trajet t JOIN vehicule v USING (plaque)
        WHERE t.date_depart <= now() AND v.type <> 'Utilitaire autonome') THEN RAISE EXCEPTION 'Trajets perdus ou comptés deux fois'; END IF;
    BEGIN
        INSERT INTO mesure SELECT uuid_capteur, 'TEMP', now(), 20 FROM capteur WHERE type = 'trafic' LIMIT 1;
        RAISE EXCEPTION 'Un compteur de trafic a relevé une température';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RAISE NOTICE 'OK : 24 secteurs, température, voitures, piétons, départs, déchets, consultations et durées par quartier';
END;
$$;
ROLLBACK;
