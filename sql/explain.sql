-- Exécuter tel quel avant et après 06_indexes.sql sur le même chargement.
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM v_carte_pollution;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM v_zones_polluees ORDER BY pm25_moyen DESC, arrondissement;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM v_predictif_mois;
