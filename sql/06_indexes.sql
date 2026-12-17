BEGIN;
-- La clé de mesure commence par le capteur. Les cartes et comparaisons
-- balayent au contraire une fenêtre temporelle pour tous les capteurs d'air.
CREATE INDEX mesure_pm25_instant_idx ON mesure (instant)
    INCLUDE (uuid_capteur, valeur) WHERE code_grandeur='PM2.5';
-- Même accès par période pour le bilan mensuel ; le planificateur peut
-- préférer un parcours séquentiel lorsque l'historique est encore petit.
CREATE INDEX intervention_predictive_date_idx ON intervention (date_intervention)
    INCLUDE (economie_estimee_tnd) WHERE nature='prédictive';
COMMIT;
