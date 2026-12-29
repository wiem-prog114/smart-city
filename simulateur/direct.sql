-- Mode direct : prévient le tableau de bord à chaque écriture validée.
-- Chargé seulement dans la base smart_city_direct, par simulateur/direct.py.
-- NOTIFY n'est délivré qu'au COMMIT : la page ne montre jamais une ligne annulée.
BEGIN;
CREATE SCHEMA direct;
CREATE TABLE direct.source (
    libelle text PRIMARY KEY,
    demarre_le timestamptz NOT NULL DEFAULT now()
);
INSERT INTO direct.source VALUES ('Capteurs et véhicules simulés');

-- Un message par instruction, quel que soit le nombre de lignes. La charge utile
-- d'un NOTIFY est limitée à 8000 octets : au-delà de 20 lignes, le nombre suffit
-- et la page relit la base.
CREATE FUNCTION direct.signaler() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lignes jsonb;
BEGIN
    IF TG_TABLE_NAME = 'mesure' THEN
        SELECT jsonb_agg(jsonb_build_object('capteur', n.uuid_capteur, 'zone', a.nom, 'type', c.type,
                   'grandeur', n.code_grandeur, 'unite', g.unite, 'valeur', n.valeur, 'instant', n.instant,
                   'latitude', c.latitude, 'longitude', c.longitude) ORDER BY n.instant)
        INTO lignes FROM nouvelles n JOIN capteur c USING (uuid_capteur)
        JOIN arrondissement a USING (code_arrondissement) JOIN grandeur g USING (code_grandeur);
    ELSIF TG_TABLE_NAME IN ('position', 'trajet') THEN
        SELECT jsonb_agg(to_jsonb(n)) INTO lignes FROM nouvelles n;
    ELSIF TG_TABLE_NAME = 'capteur' THEN
        SELECT jsonb_agg(jsonb_build_object('capteur', n.uuid_capteur, 'zone', a.nom, 'type', n.type,
                   'statut', n.statut, 'latitude', n.latitude, 'longitude', n.longitude))
        INTO lignes FROM nouvelles n JOIN arrondissement a USING (code_arrondissement);
    ELSE
        SELECT jsonb_agg(jsonb_build_object('capteur', n.uuid_capteur, 'zone', a.nom, 'nature', n.nature,
                   'duree_min', n.duree_min, 'economie', n.economie_estimee_tnd, 'statut_ia', n.statut_ia,
                   'latitude', c.latitude, 'longitude', c.longitude))
        INTO lignes FROM nouvelles n JOIN capteur c USING (uuid_capteur)
        JOIN arrondissement a USING (code_arrondissement);
    END IF;
    IF lignes IS NULL THEN RETURN NULL; END IF;
    PERFORM pg_notify('direct', jsonb_build_object(
        'table', TG_TABLE_NAME, 'operation', lower(TG_OP), 'nombre', jsonb_array_length(lignes),
        'lignes', CASE WHEN jsonb_array_length(lignes) <= 20 THEN lignes ELSE '[]' END)::text);
    RETURN NULL;
END;
$$;
CREATE TRIGGER direct_mesure AFTER INSERT ON mesure
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION direct.signaler();
CREATE TRIGGER direct_position AFTER INSERT ON position
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION direct.signaler();
CREATE TRIGGER direct_trajet AFTER INSERT ON trajet
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION direct.signaler();
CREATE TRIGGER direct_capteur_ajout AFTER INSERT ON capteur
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION direct.signaler();
CREATE TRIGGER direct_capteur AFTER UPDATE ON capteur
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION direct.signaler();
CREATE TRIGGER direct_intervention AFTER INSERT ON intervention
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION direct.signaler();
CREATE TRIGGER direct_decision AFTER UPDATE ON intervention
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION direct.signaler();

-- Ce qu'une page ouverte en cours de route doit rattraper.
CREATE VIEW direct.v_releves_recents AS
SELECT m.uuid_capteur AS capteur, a.nom AS zone, m.instant, m.valeur
FROM mesure m JOIN capteur USING (uuid_capteur) JOIN arrondissement a USING (code_arrondissement)
WHERE m.code_grandeur = 'PM2.5' AND m.instant > now()-interval '6 minutes'
  AND m.instant >= (SELECT demarre_le FROM direct.source);
CREATE VIEW direct.v_traces_recentes AS
SELECT plaque, instant, latitude, longitude FROM position
WHERE instant > now()-interval '5 minutes' AND instant >= (SELECT demarre_le FROM direct.source);

GRANT USAGE ON SCHEMA direct TO smartcity_lecture;
GRANT SELECT ON direct.source, direct.v_releves_recents, direct.v_traces_recentes TO smartcity_lecture;
COMMIT;
