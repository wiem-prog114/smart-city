-- 1. Zones les plus polluées : moyenne des relevés PM2.5 (µg/m³), dernières 24 h.
SELECT arrondissement, round(pm25_moyen,2) AS pm25_moyen
FROM v_zones_polluees ORDER BY pm25_moyen DESC, arrondissement;

-- 2. Disponibilité actuelle par arrondissement ; non définie sans capteur.
SELECT arrondissement, actifs, total, taux_pct FROM v_disponibilite ORDER BY arrondissement;

-- 3. Citoyens les plus engagés.
SELECT id_citoyen, nom, score_engagement FROM v_citoyens_engages ORDER BY score_engagement DESC, id_citoyen;

-- 4. Maintenance prédictive du mois : nombre et économie estimée en TND.
SELECT nb_interventions, economie_tnd FROM v_predictif_mois;

-- 5. Trajets présentant la plus grande économie de CO₂, en kg.
SELECT id_trajet, plaque, origine, destination, economie_co2_kg
FROM v_trajets_co2 ORDER BY economie_co2_kg DESC, id_trajet;
