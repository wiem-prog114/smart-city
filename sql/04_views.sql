BEGIN;
-- Fenêtre (maintenant - 24 h, maintenant] sur des instants absolus.
-- Sans mesure récente, pas de point ni de moyenne. Le statut courant ne
-- disqualifie pas un relevé historique. Chaque mesure pèse une fois.
CREATE VIEW v_carte_pollution AS
SELECT c.uuid_capteur, c.latitude, c.longitude, a.nom AS arrondissement, avg(m.valeur) AS pm25_moyen
FROM mesure m JOIN capteur c USING (uuid_capteur) JOIN arrondissement a USING (code_arrondissement)
WHERE m.code_grandeur = 'PM2.5' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
GROUP BY c.uuid_capteur, a.code_arrondissement;

CREATE VIEW v_zones_polluees AS
SELECT a.nom AS arrondissement, avg(m.valeur) AS pm25_moyen
FROM mesure m JOIN capteur c USING (uuid_capteur) JOIN arrondissement a USING (code_arrondissement)
WHERE m.code_grandeur = 'PM2.5' AND m.instant > now()-interval '24 hours' AND m.instant <= now()
GROUP BY a.code_arrondissement;

CREATE VIEW v_disponibilite AS
SELECT a.nom AS arrondissement, count(*) FILTER (WHERE c.statut='actif') AS actifs,
       count(c.uuid_capteur) AS total,
       round(100.0*count(*) FILTER (WHERE c.statut='actif')/nullif(count(c.uuid_capteur),0),2) AS taux_pct
FROM arrondissement a LEFT JOIN capteur c USING (code_arrondissement)
GROUP BY a.code_arrondissement;

-- Mois civil de Tunis, jusqu'au présent ; sans prédictive : une ligne (0,0).
-- Pas de jointure aux intervenants : une opération ne compte qu'une fois.
CREATE VIEW v_predictif_mois AS
SELECT count(*) AS nb_interventions, coalesce(sum(economie_estimee_tnd),0) AS economie_tnd
FROM intervention
WHERE nature='prédictive' AND date_intervention >= date_trunc('month',now(),'Africa/Tunis')
  AND date_intervention <= now();

-- Départage stable par identifiant.
CREATE VIEW v_citoyens_engages AS
SELECT id_citoyen, nom, score_engagement FROM citoyen
ORDER BY score_engagement DESC, id_citoyen LIMIT 10;
-- Un trajet planifié (départ après maintenant) n'a encore rien économisé :
-- il est exclu. Un trajet parti à l'instant même ou en cours est retenu.
CREATE VIEW v_trajets_co2 AS
SELECT id_trajet, plaque, origine, destination, economie_co2_kg FROM trajet
WHERE date_depart <= now()
ORDER BY economie_co2_kg DESC, id_trajet LIMIT 10;
COMMIT;
