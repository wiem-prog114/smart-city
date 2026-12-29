-- Contrôle de 11_vie_quotidienne.sql. N'écrit rien : tout est annulé.
BEGIN;
DO $$
BEGIN
    IF (SELECT count(*) FROM vie.v_quartiers) <> 4 THEN RAISE EXCEPTION 'Quatre quartiers attendus'; END IF;
    IF (SELECT count(*) FROM vie.v_chaleur) <> 3 OR EXISTS (SELECT FROM vie.v_chaleur WHERE arrondissement = 'Sousse Nord')
        THEN RAISE EXCEPTION 'Température : trois quartiers mesurés, Sousse Nord sans sonde'; END IF;
    IF EXISTS (SELECT FROM mesure WHERE code_grandeur = 'TEMP' AND valeur NOT BETWEEN 3 AND 40)
        THEN RAISE EXCEPTION 'Température hors du climat de Sousse'; END IF;
    IF EXISTS (SELECT FROM mesure m JOIN capteur c USING (uuid_capteur) WHERE m.code_grandeur = 'TEMP'
               AND m.valeur <> demo.temperature(c.code_arrondissement, right(m.uuid_capteur::text,2)::int, m.instant))
        THEN RAISE EXCEPTION 'Température non reproductible'; END IF;
    IF (SELECT count(DISTINCT round(par_heure)) FROM vie.v_passages WHERE code_grandeur = 'DEBIT') < 2
        THEN RAISE EXCEPTION 'Le trafic doit différer d''un quartier à l''autre'; END IF;
    IF (SELECT arrondissement FROM vie.v_passages WHERE code_grandeur = 'PIETONS' ORDER BY par_heure DESC LIMIT 1) <> 'Sousse Médina'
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
    RAISE NOTICE 'OK : température, voitures, piétons, départs, déchets, consultations et durées par quartier';
END;
$$;
ROLLBACK;
