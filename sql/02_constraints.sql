BEGIN;
ALTER TABLE proprietaire ADD CONSTRAINT proprietaire_type
    CHECK (type IN ('municipalité', 'partenaire privé'));
ALTER TABLE capteur
    ADD CONSTRAINT capteur_type CHECK (type IN ('qualité de l’air','trafic','énergie','déchets','éclairage')),
    ADD CONSTRAINT capteur_statut CHECK (statut IN ('actif','en maintenance','hors service')),
    ADD CONSTRAINT capteur_coordonnees CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180);
ALTER TABLE position ADD CONSTRAINT position_coordonnees
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180);
ALTER TABLE grandeur ADD CONSTRAINT grandeur_unite_pm25
    CHECK (code_grandeur <> 'PM2.5' OR unite = 'µg/m³');
ALTER TABLE intervention
    ADD CONSTRAINT intervention_nature CHECK (nature IN ('prédictive','corrective','curative')),
    ADD CONSTRAINT intervention_quantites CHECK
        (duree_min > 0 AND cout_tnd >= 0 AND reduction_co2_kg >= 0 AND economie_estimee_tnd >= 0
         AND cout_tnd <> 'NaN' AND reduction_co2_kg <> 'NaN' AND economie_estimee_tnd IS DISTINCT FROM 'NaN'::numeric),
    ADD CONSTRAINT intervention_estimation CHECK
        ((nature = 'prédictive') = (economie_estimee_tnd IS NOT NULL)),
    ADD CONSTRAINT intervention_decision_ia CHECK (
        (statut_ia = 'en attente' AND date_decision_ia IS NULL) OR
        (statut_ia IN ('acceptée','refusée') AND date_decision_ia IS NOT NULL
         AND date_decision_ia >= date_intervention)
    );
ALTER TABLE trajet ADD CONSTRAINT trajet_quantites
    CHECK (duree_min > 0 AND economie_co2_kg >= 0 AND economie_co2_kg <> 'NaN');
-- Toutes les grandeurs du parc (concentration, débit, puissance, remplissage,
-- éclairement) sont des quantités physiques non négatives. NaN est rejeté à
-- part : PostgreSQL le classe au-dessus de tout nombre, donc NaN >= 0.
ALTER TABLE mesure
    ADD CONSTRAINT mesure_finie CHECK (valeur NOT IN ('NaN','Infinity','-Infinity')),
    ADD CONSTRAINT mesure_valeur_positive CHECK (valeur >= 0);
-- Le score fourni est une note d'engagement : 0 signifie « aucun engagement ».
ALTER TABLE citoyen
    ADD CONSTRAINT score_fini CHECK (score_engagement NOT IN ('NaN','Infinity','-Infinity')),
    ADD CONSTRAINT score_positif CHECK (score_engagement >= 0);

-- Une modification d'équipe écrit la ligne parente. Ainsi deux transactions
-- retirant chacune un intervenant ne peuvent pas toutes deux valider sur un
-- ancien état de l'équipe. Cette écriture programme aussi le contrôle différé.
CREATE FUNCTION signaler_changement_equipe() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN
        UPDATE intervention SET matricule_validateur = matricule_validateur
        WHERE id_intervention = OLD.id_intervention;
    END IF;
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.id_intervention <> OLD.id_intervention) THEN
        UPDATE intervention SET matricule_validateur = matricule_validateur
        WHERE id_intervention = NEW.id_intervention;
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER changement_equipe AFTER INSERT OR UPDATE OR DELETE ON effectue
    FOR EACH ROW EXECUTE FUNCTION signaler_changement_equipe();

CREATE FUNCTION verifier_equipe() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE validateur text;
BEGIN
    SELECT matricule_validateur INTO validateur FROM intervention WHERE id_intervention = NEW.id_intervention;
    IF NOT FOUND THEN RETURN NULL; END IF; -- Fiche supprimée entre-temps.
    IF NOT EXISTS (SELECT FROM effectue WHERE id_intervention = NEW.id_intervention) THEN
        RAISE EXCEPTION 'Intervention % : aucun intervenant', NEW.id_intervention
            USING ERRCODE = '23514', CONSTRAINT = 'intervention_equipe_non_vide';
    END IF;
    IF EXISTS (SELECT FROM effectue WHERE id_intervention = NEW.id_intervention AND matricule = validateur) THEN
        RAISE EXCEPTION 'Intervention % : le validateur fait partie des intervenants', NEW.id_intervention
            USING ERRCODE = '23514', CONSTRAINT = 'intervention_roles_distincts';
    END IF;
    RETURN NULL;
END;
$$;
-- La fiche et son premier intervenant peuvent être insérés dans la même transaction.
CREATE CONSTRAINT TRIGGER equipe_valide AFTER INSERT OR UPDATE ON intervention
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verifier_equipe();

-- TRUNCATE ne déclenche pas le contrôle ligne par ligne.
CREATE FUNCTION verifier_vidage_equipe() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT FROM intervention) THEN
        RAISE EXCEPTION 'Des interventions resteraient sans intervenant'
            USING ERRCODE = '23514', CONSTRAINT = 'intervention_equipe_non_vide';
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER vidage_equipe AFTER TRUNCATE ON effectue
    FOR EACH STATEMENT EXECUTE FUNCTION verifier_vidage_equipe();
COMMIT;
