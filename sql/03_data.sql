-- Scénario fictif à Sousse ; now() est stable pendant toute la transaction.
BEGIN;
SET LOCAL TIME ZONE 'Africa/Tunis';
INSERT INTO arrondissement VALUES
    ('MED','Sousse Médina'), ('RYD','Sousse Riadh'), ('JWH','Sousse Jawhara'), ('SNO','Sousse Nord');
INSERT INTO proprietaire VALUES
    (1,'Municipalité de Sousse','municipalité','1','Place de la Municipalité','Sousse','4000','+21673000001','ville@example.org'),
    (2,'Sahel Air Services','partenaire privé','12','Avenue des Orangers','Sousse','4054','+21673000002','air@example.org');
-- Points de démonstration groupés autour de la médina, de Riadh, de Jawhara
-- et de Khézama au nord ; ce ne sont pas des bornes officielles.
WITH quartiers(code,lot,lat,lon) AS (VALUES
    ('MED',0,35.8251,10.6372), ('RYD',1,35.7958,10.5960),
    ('JWH',2,35.8273,10.6070), ('SNO',3,35.8576,10.6035)
)
INSERT INTO capteur
SELECT ('00000000-0000-4000-8000-'||lpad((10*lot+i)::text,12,'0'))::uuid,
       CASE WHEN i<=4 AND code<>'SNO' THEN 'qualité de l’air'
            ELSE (ARRAY['trafic','énergie','déchets','éclairage'])[1+(i-1)%4] END,
       lat + ((i-1)/2-2)*0.0007, lon + ((i-1)%2*2-1)*0.0009 + (i-1)/2*0.0002,
       CASE i WHEN 9 THEN 'en maintenance' WHEN 10 THEN 'hors service' ELSE 'actif' END,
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
       (CASE code_arrondissement WHEN 'MED' THEN 32 WHEN 'RYD' THEN 17 ELSE 23 END)
       + (right(uuid_capteur::text,1)::int-1)*1.5
       + CASE WHEN extract(hour FROM t) IN (7,8,17,18) THEN 6 ELSE 0 END
       + CASE WHEN extract(isodow FROM t)>=6 THEN -2 ELSE 0 END
FROM quarts CROSS JOIN capteur WHERE type='qualité de l’air';

-- Les autres dispositifs remontent une valeur horaire. Sousse Nord reste
-- sans télémétrie ; les appareils indisponibles ont cessé d'émettre hier.
WITH heures AS (
    SELECT date_trunc('hour',now())-n*interval '1 hour' AS t,n FROM generate_series(0,167) AS g(n)
)
INSERT INTO mesure
SELECT uuid_capteur, CASE type WHEN 'trafic' THEN 'DEBIT' WHEN 'énergie' THEN 'PUISS'
                            WHEN 'déchets' THEN 'REMPL' ELSE 'ECL' END, t,
       CASE type WHEN 'trafic' THEN 50+10*extract(hour FROM t)
                 WHEN 'énergie' THEN 12+(n%7)*0.6 WHEN 'déchets' THEN 25+(167-n)%48
                 ELSE CASE WHEN extract(hour FROM t) BETWEEN 7 AND 17 THEN 2100 ELSE 25 END END
FROM heures CROSS JOIN capteur
WHERE type<>'qualité de l’air' AND code_arrondissement<>'SNO' AND (statut='actif' OR n>=24);
INSERT INTO technicien VALUES
    ('T01','Rim Amri','AIR-24-016'), ('T02','Sami Khelifi','IOT-25-034'), ('T03','Noura Mabrouk','MAINT-24-019');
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
INSERT INTO effectue VALUES (1,'T01'),(1,'T02'),(2,'T01'),(3,'T02'),(4,'T03');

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
       'T03',debut,nature,20+5*j,35+10*j,0.2*j,
       CASE WHEN nature='prédictive' THEN 80+12*j END,'acceptée',debut+interval '2 hours'
FROM historique;
INSERT INTO effectue
SELECT id_intervention, CASE WHEN id_intervention%2=0 THEN 'T01' ELSE 'T02' END
FROM intervention WHERE id_intervention>=10;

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
) AS profils(i,nom,rue,cp,score);
INSERT INTO preference_mobilite VALUES (1,'marche'),(1,'vélo'),(2,'bus'),(3,'vélo'),(7,'marche');
INSERT INTO consultation VALUES (1,'Pistes cyclables à Sousse',current_date-10),(2,'Piétonnisation de la médina',current_date-5);
INSERT INTO participe_a VALUES (1,1,now()-interval '10 days'),(1,2,now()-interval '5 days'),(3,2,now()-interval '5 days');
INSERT INTO vehicule VALUES
    ('241 TU 3100','Navette autonome','électricité'),('241 TU 3101','Utilitaire autonome','électricité');
INSERT INTO trajet
SELECT i, CASE WHEN i%2=1 THEN '241 TU 3100' ELSE '241 TU 3101' END,
       now()-i*interval '2 hours', origine, destination, minutes, kg
FROM (VALUES
    (1,'Gare de Sousse','Port de Sousse',18,2.4),(2,'Riadh','Zone industrielle',31,4.8),
    (3,'Bab Bhar','Boujaafar',17,2.6),(4,'Jawhara','Hôpital Sahloul',22,3.2),
    (5,'Boujaafar','Gare de Sousse',15,2.1),(6,'Port de Sousse','Riadh',34,5.6),
    (7,'Sahloul','Bab Bhar',26,3.9),(8,'Jawhara','Riadh',24,3.5),
    (9,'Médina','Boujaafar',13,1.8),(10,'Port de Sousse','Jawhara',29,4.1),
    (11,'Gare de Sousse','Médina',10,1.2),(12,'Riadh','Sahloul',27,4.0)
) AS courses(i,origine,destination,minutes,kg);
INSERT INTO position VALUES
    ('241 TU 3100',now()-interval '5 minutes',35.8300,10.6381),
    ('241 TU 3100',now()-interval '1 minute',35.8311,10.6390),
    ('241 TU 3101',now()-interval '1 minute',35.8001,10.5991);
COMMIT;
