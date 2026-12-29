-- Extension facultative, après 01–04 et 06. PostgreSQL 18 (clé temporelle).
-- Elle ajoute 2 relations et des contraintes ; aucune table, vue ou colonne
-- existante n'est modifiée. sql/tests.sql se lance AVANT ce fichier : ses
-- trajets témoins se chevauchent volontairement. Contrôle : tests_extension.sql.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- égalité sur text/uuid dans un index GiST

-- 1. Une grandeur n'est relevée que par un type de capteur compatible ---------
-- Sans cette règle, un compteur de trafic peut enregistrer du PM2.5 et faire
-- passer sa zone en tête du classement. L'ETL la vérifiait seul ; toute autre
-- écriture y échappait. Attribut multivalué de Grandeur, traduit comme
-- preference_mobilite : une ligne par couple, relation « toute clé », FNBC.
CREATE TABLE compatibilite (
    code_grandeur text REFERENCES grandeur,
    type_capteur text CONSTRAINT compatibilite_type CHECK
        (type_capteur IN ('qualité de l’air','trafic','énergie','déchets','éclairage')),
    PRIMARY KEY (code_grandeur, type_capteur)
);
INSERT INTO compatibilite VALUES
    ('PM2.5','qualité de l’air'), ('DEBIT','trafic'), ('PUISS','énergie'),
    ('REMPL','déchets'), ('ECL','éclairage');

-- Contrôle par instruction, et non par ligne : une seule jointure pour tout un
-- lot de l'ETL, grâce à la table de transition.
CREATE FUNCTION verifier_mesures() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fautif record;
BEGIN
    SELECT n.code_grandeur, c.type INTO fautif
    FROM nouvelles n JOIN capteur c USING (uuid_capteur)
    WHERE NOT EXISTS (SELECT FROM compatibilite k
                      WHERE k.code_grandeur = n.code_grandeur AND k.type_capteur = c.type)
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Grandeur % incompatible avec un capteur de type %', fautif.code_grandeur, fautif.type
            USING ERRCODE = '23514', CONSTRAINT = 'mesure_grandeur_compatible';
    END IF;
    IF EXISTS (SELECT FROM nouvelles n JOIN capteur c USING (uuid_capteur)
               WHERE (n.instant AT TIME ZONE 'Africa/Tunis')::date < c.date_installation) THEN
        RAISE EXCEPTION 'Mesure antérieure à l''installation du capteur'
            USING ERRCODE = '23514', CONSTRAINT = 'mesure_apres_installation';
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER compatibilite_insertion AFTER INSERT ON mesure
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION verifier_mesures();
CREATE TRIGGER compatibilite_modification AFTER UPDATE ON mesure
    REFERENCING NEW TABLE AS nouvelles FOR EACH STATEMENT EXECUTE FUNCTION verifier_mesures();

-- Le type d'un capteur qui a déjà des mesures est figé : le changer rendrait
-- son historique incohérent.
CREATE FUNCTION figer_type_capteur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT FROM mesure WHERE uuid_capteur = OLD.uuid_capteur) THEN
        RAISE EXCEPTION 'Capteur % : type figé, des mesures existent', OLD.uuid_capteur
            USING ERRCODE = '23514', CONSTRAINT = 'capteur_type_fige';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER type_fige BEFORE UPDATE OF type ON capteur
    FOR EACH ROW WHEN (NEW.type <> OLD.type) EXECUTE FUNCTION figer_type_capteur();

-- Retirer un couple encore utilisé rendrait des mesures enregistrées invalides.
CREATE FUNCTION proteger_compatibilite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT FROM mesure m JOIN capteur c USING (uuid_capteur)
               WHERE m.code_grandeur = OLD.code_grandeur AND c.type = OLD.type_capteur) THEN
        RAISE EXCEPTION 'Compatibilité % / % : des mesures en dépendent', OLD.code_grandeur, OLD.type_capteur
            USING ERRCODE = '23514', CONSTRAINT = 'compatibilite_utilisee';
    END IF;
    RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER compatibilite_protegee BEFORE DELETE OR UPDATE ON compatibilite
    FOR EACH ROW EXECUTE FUNCTION proteger_compatibilite();

-- 2. Bornes et chronologie ----------------------------------------------------
ALTER TABLE mesure ADD CONSTRAINT mesure_remplissage_max
    CHECK (code_grandeur <> 'REMPL' OR valeur <= 100);

CREATE FUNCTION verifier_date_intervention() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.date_intervention AT TIME ZONE 'Africa/Tunis')::date
       < (SELECT date_installation FROM capteur WHERE uuid_capteur = NEW.uuid_capteur) THEN
        RAISE EXCEPTION 'Intervention % antérieure à l''installation du capteur', NEW.id_intervention
            USING ERRCODE = '23514', CONSTRAINT = 'intervention_apres_installation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER date_intervention_valide BEFORE INSERT OR UPDATE OF date_intervention, uuid_capteur
    ON intervention FOR EACH ROW EXECUTE FUNCTION verifier_date_intervention();

-- 3. Un véhicule ne fait pas deux trajets en même temps -----------------------
-- timestamptz + interval est STABLE en général (jours et mois dépendent du
-- fuseau). Une durée en minutes n'en dépend pas : IMMUTABLE est donc exact ici.
CREATE FUNCTION periode_trajet(depart timestamptz, duree_min integer) RETURNS tstzrange
LANGUAGE sql IMMUTABLE STRICT AS
$$ SELECT tstzrange(depart, depart + make_interval(mins => duree_min), '[)') $$;
ALTER TABLE trajet ADD CONSTRAINT trajet_sans_chevauchement
    EXCLUDE USING gist (plaque WITH =, periode_trajet(date_depart, duree_min) WITH &&);

-- Un intervenant ne travaille pas sur deux opérations en même temps. La règle
-- traverse effectue et intervention : EXCLUDE ne suffit pas. Le verrou sur le
-- technicien empêche deux transactions simultanées de se croiser. Le validateur
-- n'est pas concerné : il contrôle, il n'est pas sur place.
CREATE FUNCTION verifier_disponibilite_intervenant() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE conflit record;
BEGIN
    PERFORM FROM technicien WHERE matricule IN
        (SELECT matricule FROM effectue WHERE id_intervention = NEW.id_intervention)
        ORDER BY matricule FOR NO KEY UPDATE;
    SELECT e.matricule, b.id_intervention INTO conflit
    FROM effectue e JOIN intervention a USING (id_intervention)
    JOIN effectue f ON f.matricule = e.matricule AND f.id_intervention <> e.id_intervention
    JOIN intervention b ON b.id_intervention = f.id_intervention
    WHERE e.id_intervention = NEW.id_intervention
      AND a.date_intervention < b.date_intervention + make_interval(mins => b.duree_min)
      AND b.date_intervention < a.date_intervention + make_interval(mins => a.duree_min)
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Technicien % déjà occupé par l''intervention %', conflit.matricule, conflit.id_intervention
            USING ERRCODE = '23514', CONSTRAINT = 'intervenant_disponible';
    END IF;
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER intervenant_disponible_equipe AFTER INSERT OR UPDATE ON effectue
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verifier_disponibilite_intervenant();
CREATE CONSTRAINT TRIGGER intervenant_disponible_horaire AFTER UPDATE OF date_intervention, duree_min ON intervention
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verifier_disponibilite_intervenant();

-- 4. Historique des statuts : clé temporelle -----------------------------------
-- capteur.statut ne connaît que l'instant présent. Cette relation garde les
-- périodes. WITHOUT OVERLAPS (PostgreSQL 18) interdit deux statuts simultanés.
-- DF : (uuid_capteur, periode) → statut ; FNBC. Le statut courant est aussi
-- celui de la période ouverte : redondance assumée (il est lu par
-- v_disponibilite) et tenue par déclencheur.
CREATE TABLE historique_statut (
    uuid_capteur uuid REFERENCES capteur ON DELETE CASCADE,
    periode tstzrange NOT NULL CONSTRAINT periode_non_vide CHECK (NOT isempty(periode)),
    statut text NOT NULL CONSTRAINT historique_statut_valeur
        CHECK (statut IN ('actif','en maintenance','hors service')),
    CONSTRAINT historique_statut_pkey PRIMARY KEY (uuid_capteur, periode WITHOUT OVERLAPS)
);
-- Reprise du parc de démonstration, d'après la règle écrite dans 03_data.sql :
-- « les appareils indisponibles ont cessé d'émettre hier ».
INSERT INTO historique_statut
SELECT uuid_capteur, tstzrange(date_installation::timestamp AT TIME ZONE 'Africa/Tunis',
       CASE WHEN statut <> 'actif' THEN now()-interval '24 hours' END), 'actif'
FROM capteur
UNION ALL
SELECT uuid_capteur, tstzrange(now()-interval '24 hours', NULL), statut
FROM capteur WHERE statut <> 'actif';

CREATE FUNCTION historiser_statut() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        -- Second changement dans la même transaction : la période commence à
        -- peine, on la corrige au lieu de créer une période vide.
        UPDATE historique_statut SET statut = NEW.statut
        WHERE uuid_capteur = NEW.uuid_capteur AND upper_inf(periode) AND lower(periode) >= now();
        IF FOUND THEN RETURN NULL; END IF;
        UPDATE historique_statut SET periode = tstzrange(lower(periode), now())
        WHERE uuid_capteur = NEW.uuid_capteur AND upper_inf(periode);
    END IF;
    INSERT INTO historique_statut VALUES (NEW.uuid_capteur, tstzrange(now(), NULL), NEW.statut);
    RETURN NULL;
END;
$$;
CREATE TRIGGER statut_historise_ajout AFTER INSERT ON capteur
    FOR EACH ROW EXECUTE FUNCTION historiser_statut();
CREATE TRIGGER statut_historise AFTER UPDATE OF statut ON capteur
    FOR EACH ROW WHEN (NEW.statut <> OLD.statut) EXECUTE FUNCTION historiser_statut();

-- 5. Index des clés étrangères ------------------------------------------------
-- PostgreSQL n'en crée pas. Aucun gain sur 40 capteurs ; ils comptent quand
-- l'historique grandit et à chaque suppression d'un parent. trajet(plaque) est
-- déjà servi par trajet_sans_chevauchement.
CREATE INDEX intervention_capteur_date_idx ON intervention (uuid_capteur, date_intervention DESC);
CREATE INDEX intervention_validateur_idx ON intervention (matricule_validateur);
CREATE INDEX effectue_matricule_idx ON effectue (matricule);
CREATE INDEX participe_a_consultation_idx ON participe_a (id_consultation);
COMMIT;
