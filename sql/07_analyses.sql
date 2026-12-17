-- Analyses complémentaires, en lecture seule, après 01–04. Fuseau de
-- référence Africa/Tunis ; fenêtres sur instants absolus, bornées à now().

-- 1. Profil horaire de la pollution : PM2.5 (µg/m³) par heure locale de la
--    journée, sur les 7 derniers jours, tous capteurs d'air confondus.
--    Chaque relevé pèse une fois, comme dans v_zones_polluees.
SELECT extract(hour FROM m.instant AT TIME ZONE 'Africa/Tunis')::int AS heure,
       count(*)                                                    AS nb_releves,
       round(avg(m.valeur),2)                                      AS pm25_moyen,
       min(m.valeur)                                               AS pm25_min,
       round(percentile_cont(0.95) WITHIN GROUP (ORDER BY m.valeur)::numeric,1) AS pm25_p95,
       max(m.valeur)                                               AS pm25_max
FROM mesure m
WHERE m.code_grandeur = 'PM2.5'
  AND m.instant > now()-interval '7 days' AND m.instant <= now()
GROUP BY 1
ORDER BY 1;

-- 2. Capteurs déclarés actifs sans relevé récent : aucune mesure, toutes
--    grandeurs confondues, dans (now() − 24 h, now()]. Même seuil que les vues
--    du tableau de bord. dernier_releve est NULL si le capteur n'a jamais émis.
SELECT c.uuid_capteur, a.nom AS arrondissement, c.type,
       d.dernier_releve,
       date_trunc('minute', now()-d.dernier_releve) AS silence
FROM capteur c
JOIN arrondissement a USING (code_arrondissement)
CROSS JOIN LATERAL (
    SELECT max(m.instant) FILTER (WHERE m.instant <= now()) AS dernier_releve
    FROM mesure m WHERE m.uuid_capteur = c.uuid_capteur
) d
WHERE c.statut = 'actif'
  AND (d.dernier_releve IS NULL OR d.dernier_releve <= now()-interval '24 hours')
ORDER BY d.dernier_releve NULLS FIRST, a.nom, c.uuid_capteur;

-- 3. Coût contre économie estimée, par mois civil de Tunis, depuis la plus
--    ancienne intervention jusqu'au mois courant (mois vides inclus).
--    Le solde compare les deux montants sur le même périmètre : les
--    interventions prédictives, seules à porter une économie estimée.
--    Le coût de toutes les natures est donné pour situer cet effort.
WITH bornes AS (
    SELECT date_trunc('month', min(date_intervention), 'Africa/Tunis') AS debut,
           date_trunc('month', now(), 'Africa/Tunis') AS fin
    FROM intervention WHERE date_intervention <= now()
), mois AS (
    SELECT generate_series(debut, fin, interval '1 month', 'Africa/Tunis') AS mois FROM bornes
)
SELECT to_char(mo.mois AT TIME ZONE 'Africa/Tunis', 'YYYY-MM')       AS mois,
       count(*) FILTER (WHERE i.nature='prédictive')                  AS nb_predictives,
       coalesce(sum(i.cout_tnd) FILTER (WHERE i.nature='prédictive'),0) AS cout_predictif_tnd,
       coalesce(sum(i.economie_estimee_tnd),0)                        AS economie_estimee_tnd,
       coalesce(sum(i.economie_estimee_tnd),0)
         - coalesce(sum(i.cout_tnd) FILTER (WHERE i.nature='prédictive'),0) AS solde_tnd,
       coalesce(sum(i.cout_tnd),0)                                    AS cout_toutes_natures_tnd
FROM mois mo
LEFT JOIN intervention i
  ON i.date_intervention >= mo.mois
 AND i.date_intervention <  date_add(mo.mois, interval '1 month', 'Africa/Tunis')
 AND i.date_intervention <= now()
GROUP BY mo.mois
ORDER BY mo.mois;
