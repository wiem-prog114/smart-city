-- Scénario fictif Neo-Sousse 2030 ; now() est stable pendant toute la transaction.
-- Les quatre zones sont fictives : leurs noms évoquent des quartiers de Sousse,
-- mais ni leurs limites ni leurs codes ne sont des découpages officiels.
BEGIN;
SET LOCAL TIME ZONE 'Africa/Tunis';

-- Générateur PM2.5 de démonstration, hors des 15 relations du modèle.
-- La valeur dépend seulement de la zone, du numéro de site et de l'instant
-- absolu : un même relevé a toujours la même valeur, quel que soit le jour
-- du chargement. md5 sert de bruit pseudo-aléatoire stable (pas de random()).
CREATE SCHEMA demo;
CREATE FUNCTION demo.pm25(zone text, site int, t timestamptz) RETURNS numeric
LANGUAGE sql IMMUTABLE STRICT AS $$
    WITH p AS (
        SELECT floor(extract(epoch FROM t)/900)::bigint AS q,
               extract(hour FROM t AT TIME ZONE 'Africa/Tunis')
               + extract(minute FROM t AT TIME ZONE 'Africa/Tunis')/60.0 AS h,
               extract(isodow FROM t AT TIME ZONE 'Africa/Tunis') AS jour,
               md5(site||':'||floor(extract(epoch FROM t)/900)::bigint) AS empreinte
    )
    SELECT round(greatest(0,
             CASE zone WHEN 'MED' THEN 30 WHEN 'RYD' THEN 16 ELSE 22 END  -- fond de la zone
           + (site%10-1)*1.5                                             -- écart propre au site
           + 9*exp(-power(h-8,2)/2) + 7*exp(-power(h-18,2)/2)            -- pointes de trafic
           - CASE WHEN h < 5 THEN 3 ELSE 0 END                           -- creux nocturne
           - CASE WHEN jour >= 6 THEN 2.5 ELSE 0 END                     -- week-end
           + CASE WHEN (q/8 + site*5) % 37 = 0 THEN 18 ELSE 0 END        -- épisode de 2 h
           + 8*(('x'||substr(empreinte,1,8))::bit(32)::bigint/4294967296.0
              + ('x'||substr(empreinte,9,8))::bit(32)::bigint/4294967296.0 - 1)  -- bruit ±8
           )::numeric, 1)
    FROM p
$$;

-- Débit de véhicules de démonstration, même principe : niveau propre à la zone,
-- trois pointes (8 h, 13 h, 18 h), nuit calme, week-end plus léger, bruit stable.
CREATE FUNCTION demo.debit(zone text, site int, t timestamptz) RETURNS numeric
LANGUAGE sql IMMUTABLE STRICT AS $$
    WITH p AS (
        SELECT extract(hour FROM t AT TIME ZONE 'Africa/Tunis')
               + extract(minute FROM t AT TIME ZONE 'Africa/Tunis')/60.0 AS h,
               extract(isodow FROM t AT TIME ZONE 'Africa/Tunis') AS jour,
               md5('debit:'||site||':'||floor(extract(epoch FROM t)/900)::bigint) AS e
    )
    SELECT round((CASE zone WHEN 'JWH' THEN 420 WHEN 'MED' THEN 330 WHEN 'SNO' THEN 240 ELSE 190 END
           * (0.12 + CASE WHEN h BETWEEN 6 AND 23 THEN 0.35 ELSE 0 END
              + 0.5*exp(-power(h-8,2)/2) + 0.3*exp(-power(h-13,2)/3) + 0.55*exp(-power(h-18,2)/3))
           * CASE WHEN jour >= 6 THEN 0.75 ELSE 1 END
           * (0.9 + 0.2*('x'||substr(e,1,8))::bit(32)::bigint/4294967296.0))::numeric)
    FROM p
$$;

INSERT INTO arrondissement VALUES
    ('MED','Sousse Médina'), ('RYD','Sousse Riadh'), ('JWH','Sousse Jawhara'), ('SNO','Sousse Nord');
INSERT INTO proprietaire VALUES
    (1,'Municipalité de Sousse','municipalité','1','Place de la Municipalité','Sousse','4000','+21673000001','ville@example.org'),
    (2,'Sahel Air Services','partenaire privé','12','Avenue des Orangers','Sousse','4054','+21673000002','air@example.org');
-- Points de démonstration groupés par zone. L'arrondissement est déclaré à
-- l'installation, il n'est pas déduit de ces coordonnées approchées.
-- Disponibilité différente par zone : à partir du site m, maintenance ;
-- à partir du site h, hors service. Les sondes d'air (sites 1 à 4) restent actives.
WITH quartiers(code,lot,lat,lon,m,h) AS (VALUES
    ('MED',0,35.8251,10.6372,10,10),  -- 9 actifs sur 10
    ('RYD',1,35.7958,10.5960, 8,10),  -- 7 actifs sur 10
    ('JWH',2,35.8273,10.6070, 9,10),  -- 8 actifs sur 10
    ('SNO',3,35.8576,10.6035, 6, 9)   -- 5 actifs sur 10
)
INSERT INTO capteur
SELECT ('00000000-0000-4000-8000-'||lpad((10*lot+i)::text,12,'0'))::uuid,
       CASE WHEN i<=4 AND code<>'SNO' THEN 'qualité de l’air'
            ELSE (ARRAY['trafic','énergie','déchets','éclairage'])[1+(i-1)%4] END,
       lat + ((i-1)/2-2)*0.0007, lon + ((i-1)%2*2-1)*0.0009 + (i-1)/2*0.0002,
       CASE WHEN i>=h THEN 'hors service' WHEN i>=m THEN 'en maintenance' ELSE 'actif' END,
       current_date-(390+10*lot+i), CASE WHEN i<=4 AND code<>'SNO' THEN 2 ELSE 1 END, code
FROM quartiers CROSS JOIN generate_series(1,10) AS site(i);
INSERT INTO grandeur VALUES
    ('PM2.5','Concentration massique de particules fines','µg/m³'),
    ('DEBIT','Débit de véhicules','véhicules/h'), ('PUISS','Puissance appelée','kW'),
    ('REMPL','Remplissage du bac','%'), ('ECL','Éclairement de la chaussée','lx');
-- 7 × 24 × 4 instants par sonde d'air, jusqu'au dernier quart d'heure révolu.
WITH quarts AS (
    SELECT date_bin('15 minutes',now(),timestamptz '2000-01-01 00:00+00') - n*interval '15 minutes' AS t
    FROM generate_series(0,671) AS g(n)
)
INSERT INTO mesure
SELECT uuid_capteur,'PM2.5',t,
       demo.pm25(code_arrondissement, right(uuid_capteur::text,2)::int, t)
FROM quarts CROSS JOIN capteur WHERE type='qualité de l’air';

-- Les autres dispositifs remontent une valeur horaire. Sousse Nord reste
-- sans télémétrie ; les appareils indisponibles ont cessé d'émettre hier.
-- Le compteur de trafic 25 (Jawhara) est déclaré actif mais muet depuis 48 h :
-- cas de panne silencieuse repéré par 07_analyses.sql.
WITH heures AS (
    SELECT date_trunc('hour',now())-n*interval '1 hour' AS t,n FROM generate_series(0,167) AS g(n)
)
INSERT INTO mesure
SELECT uuid_capteur, CASE type WHEN 'trafic' THEN 'DEBIT' WHEN 'énergie' THEN 'PUISS'
                            WHEN 'déchets' THEN 'REMPL' ELSE 'ECL' END, t,
       CASE type WHEN 'trafic' THEN demo.debit(code_arrondissement, right(uuid_capteur::text,2)::int, t)
                 WHEN 'énergie' THEN (12+(n%7)*0.6)*CASE code_arrondissement WHEN 'MED' THEN 1.4 WHEN 'JWH' THEN 1.2 ELSE 1 END
                 WHEN 'déchets' THEN 25+(167-n+9*right(uuid_capteur::text,2)::int)%48
                 ELSE CASE WHEN extract(hour FROM t) BETWEEN 7 AND 17 THEN 2100 ELSE 25 END END
FROM heures CROSS JOIN capteur
WHERE type<>'qualité de l’air' AND code_arrondissement<>'SNO'
  AND CASE WHEN uuid_capteur='00000000-0000-4000-8000-000000000025' THEN n>=48
           WHEN statut='actif' THEN true ELSE n>=24 END;
INSERT INTO technicien VALUES
    ('T01','Rim Amri','AIR-24-016'), ('T02','Sami Khelifi','IOT-25-034'), ('T03','Noura Mabrouk','MAINT-24-019'),
    ('T04','Hichem Bouzid','AIR-25-041'), ('T05','Leïla Ferjani','MAINT-25-007'), ('T06','Mourad Gabsi','IOT-24-022');
-- GREATEST conserve les deux opérations dans le mois tunisien même le 1er.
INSERT INTO intervention VALUES
    (1,'00000000-0000-4000-8000-000000000001','T03',greatest(date_trunc('month',now()),now()-interval '2 days'),
     'prédictive',45,80,1.4,260,'acceptée',now()),
    (2,'00000000-0000-4000-8000-000000000003','T02',greatest(date_trunc('month',now()),now()-interval '1 day'),
     'prédictive',30,60,0.8,140,'en attente',NULL),
    (3,'00000000-0000-4000-8000-000000000002','T03',now()-interval '6 hours',
     'corrective',40,95,0.3,NULL,'acceptée',now()-interval '4 hours'),
    (4,'00000000-0000-4000-8000-000000000004','T01',date_trunc('month',now())-interval '1 day',
     'prédictive',50,100,1.2,350,'refusée',date_trunc('month',now()));
-- Équipes disjointes : le 1er du mois, ces fiches peuvent se chevaucher.
INSERT INTO effectue VALUES (1,'T01'),(1,'T02'),(2,'T06'),(3,'T04'),(4,'T03');

-- Six opérations par mois civil antérieur, sur cinq mois, plus les fiches
-- ci-dessus. Une estimation n'est présente que pour les prédictives.
WITH historique AS (
    SELECT 10*m+j AS id, 1+(7*m+j)%40 AS site,
           date_trunc('month',now())-make_interval(months=>m)+make_interval(days=>3*j,hours=>9) AS debut,
           (ARRAY['prédictive','corrective','curative'])[1+(j-1)%3] AS nature, j
    FROM generate_series(1,5) AS mois(m) CROSS JOIN generate_series(1,6) AS op(j)
)
INSERT INTO intervention
SELECT id, ('00000000-0000-4000-8000-'||lpad(site::text,12,'0'))::uuid,
       (ARRAY['T03','T04','T05'])[1+(id/10+id)%3],debut,nature,20+5*j,35+10*j,0.2*j,
       CASE WHEN nature='prédictive' THEN 80+12*j END,
       CASE WHEN id%11=0 THEN 'refusée' ELSE 'acceptée' END,debut+interval '2 hours'
FROM historique;
INSERT INTO effectue
SELECT id_intervention, (ARRAY['T01','T02','T06'])[1+id_intervention%3]
FROM intervention WHERE id_intervention>=10
UNION ALL -- les opérations longues (45 min et plus) mobilisent un second intervenant
SELECT id_intervention, (ARRAY['T02','T06','T01'])[1+id_intervention%3]
FROM intervention WHERE id_intervention>=10 AND duree_min>=45;

-- 30 profils fictifs. Les 12 premiers fixent le haut du classement (ex æquo
-- à 74 au dixième rang) ; les suivants descendent jusqu'au score minimal 0.
INSERT INTO citoyen
SELECT i, nom, (4+i)::text, rue, 'Sousse', cp, '+2167301'||lpad(i::text,4,'0'),
       'profil'||i||'@example.org', score
FROM (VALUES
    (1,'Inès Saïdi','Rue de la Kasbah','4000',96),(2,'Yassine Trabelsi','Avenue Taïeb Mehiri','4000',92),
    (3,'Amira Mansour','Rue des Palmiers','4023',90),(4,'Omar Jlassi','Rue de la Gare','4000',88),
    (5,'Salma Ayari','Avenue de la Liberté','4054',86),(6,'Aziz Ben Salem','Rue de la Plage','4011',85),
    (7,'Nour Hamdi','Rue du Ribat','4000',82),(8,'Hatem Chérif','Rue des Jasmins','4023',79),
    (9,'Meriem Dridi','Rue du Marché','4000',76),(10,'Ala Rekik','Rue du Stade','4054',74),
    (11,'Sarrah Gharbi','Rue Ibn Khaldoun','4023',74),(12,'Ali Mejri','Rue de la Poste','4000',69)
) AS profils(i,nom,rue,cp,score)
UNION ALL
SELECT i,
       (ARRAY['Rania','Karim','Lina','Farès','Hiba','Mehdi','Yasmine','Bilel','Emna',
              'Walid','Asma','Nizar','Chaïma','Anis','Olfa','Skander','Mariem','Tarek'])[i-12]||' '||
       (ARRAY['Hammami','Zouari','Kefi','Baccouche','Gharsalli','Ayadi','Belhadj','Chaabane','Maalej',
              'Sfar','Turki','Khemiri','Bouslama','Guesmi','Nasri','Jaziri','Ouni','Ferchichi'])[i-12],
       (4+i)::text,
       (ARRAY['Rue des Oliviers','Avenue de la République','Rue de Monastir','Rue des Orangers','Rue de Kairouan'])[1+i%5],
       'Sousse', (ARRAY['4000','4011','4023','4051','4054'])[1+i%5],
       '+2167301'||lpad(i::text,4,'0'), 'profil'||i||'@example.org',
       CASE WHEN i=30 THEN 0 ELSE 70-(i-13)*3.5 END
FROM generate_series(13,30) AS g(i);
INSERT INTO preference_mobilite VALUES (1,'marche'),(1,'vélo'),(2,'bus'),(3,'vélo'),(7,'marche');
INSERT INTO preference_mobilite
SELECT i, (ARRAY['marche','vélo','bus','covoiturage'])[1+i%4] FROM generate_series(13,30) AS g(i)
UNION ALL
SELECT i, 'navette autonome' FROM generate_series(13,30) AS g(i) WHERE i%3=0;

-- Huit consultations passées. Participation le jour annoncé, entre 9 h et 19 h.
-- Plus le score est élevé, plus la présence est probable, sans être certaine :
-- le score reste une donnée fournie, il ne se déduit pas des participations.
-- md5 remplace random() : mêmes couples à chaque chargement.
INSERT INTO consultation VALUES
    (1,'Pistes cyclables à Sousse',current_date-170), (2,'Piétonnisation de la médina',current_date-150),
    (3,'Horaires des navettes autonomes',current_date-120), (4,'Tri sélectif dans les quartiers',current_date-95),
    (5,'Éclairage public intelligent',current_date-70), (6,'Stationnement près de la gare',current_date-45),
    (7,'Qualité de l’air aux abords des écoles',current_date-20), (8,'Budget participatif 2027',current_date-5);
INSERT INTO participe_a
SELECT i, c, date_consultation + time '09:00' + ((37*i+11*c)%600)*interval '1 minute'
FROM citoyen ci(i) CROSS JOIN consultation co(c, intitule, date_consultation)
WHERE ('x'||substr(md5('presence:'||i||':'||c),1,8))::bit(32)::bigint/4294967296.0
      < 0.08 + 0.72*ci.score_engagement/100;

INSERT INTO vehicule VALUES
    ('241 TU 3100','Navette autonome','électricité'), ('241 TU 3101','Utilitaire autonome','électricité'),
    ('242 TU 1520','Bus municipal','hybride'), ('243 TU 0877','Navette autonome','électricité');
-- 60 trajets effectués sur environ 7 jours et 4 trajets planifiés. Distance :
-- vol d'oiseau entre deux points approchés × 1,3 (détour par la route). Durée :
-- 20 km/h, plus 3 min d'arrêt et 0 à 5 min d'aléa. Économie : distance × gain
-- par km face au véhicule diesel remplacé (docs/hypotheses.md), à ±10 %.
-- Les planifiés, vers l'aéroport, sont les plus longs : sans le filtre de
-- v_trajets_co2, tous les quatre entreraient dans les dix premiers.
WITH lieux(n,lieu,lat,lon) AS (VALUES
    (0,'Gare de Sousse',35.8290,10.6365), (1,'Port de Sousse',35.8230,10.6430), (2,'Bab Bhar',35.8275,10.6395),
    (3,'Boujaafar',35.8350,10.6385), (4,'Jawhara',35.8270,10.6070), (5,'Hôpital Sahloul',35.8370,10.5900),
    (6,'Riadh',35.7958,10.5960), (7,'Zone industrielle',35.7900,10.6550), (8,'Médina',35.8251,10.6372),
    (9,'Sahloul',35.8360,10.5950), (10,'Aéroport de Monastir',35.7580,10.7550)
), gain(type,kg_km) AS (VALUES
    ('Navette autonome',0.17), ('Utilitaire autonome',0.09), ('Bus municipal',0.32)
), courses AS (
    SELECT i, (ARRAY['241 TU 3100','241 TU 3101','242 TU 1520','243 TU 0877'])[1+i%4] AS plaque,
           now()-i*interval '3 hours'-((11*i)%60)*interval '1 minute' AS depart,
           (3*i)%10 AS de, (7*i+4+CASE WHEN (i+1)%5=0 THEN 1 ELSE 0 END)%10 AS vers
    FROM generate_series(1,60) AS g(i)
    UNION ALL
    SELECT 60+k, (ARRAY['241 TU 3100','241 TU 3101','242 TU 1520','243 TU 0877'])[k],
           now()+k*interval '6 hours', 6+k%4, 10
    FROM generate_series(1,4) AS p(k)
), etapes AS (
    SELECT c.*, o.lieu AS origine, d.lieu AS destination, g.kg_km,
           ('x'||substr(md5('trajet:'||i),1,8))::bit(32)::bigint/4294967296.0 AS alea,
           1.3*111.2*sqrt(power(o.lat-d.lat,2)+power((o.lon-d.lon)*cos(radians(35.82)),2)) AS km
    FROM courses c JOIN lieux o ON o.n=c.de JOIN lieux d ON d.n=c.vers
    JOIN vehicule v USING (plaque) JOIN gain g USING (type)
)
INSERT INTO trajet
SELECT i, plaque, depart, origine, destination,
       round(km/20*60 + 3 + 5*alea)::int, round((km*kg_km*(0.9+0.2*alea))::numeric,2)
FROM etapes;

-- 30 positions par véhicule, une toutes les 2 minutes sur la dernière heure.
WITH depart(plaque,lat,lon,dlat,dlon) AS (VALUES
    ('241 TU 3100',35.8300,10.6381, 0.00030, 0.00012), ('241 TU 3101',35.8001,10.5991, 0.00018,-0.00025),
    ('242 TU 1520',35.8250,10.6080,-0.00022, 0.00020), ('243 TU 0877',35.8560,10.6030,-0.00028,-0.00010)
)
INSERT INTO position
SELECT plaque, date_trunc('minute',now())-n*interval '2 minutes',
       round(lat+(29-n)*dlat,6), round(lon+(29-n)*dlon+0.0002*sin(n/3.0)::numeric,6)
FROM depart CROSS JOIN generate_series(0,29) AS g(n);
COMMIT;
