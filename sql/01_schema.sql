-- PostgreSQL, base vide. Exécuter 01 à 05 dans l'ordre, puis tests.sql.
BEGIN;
CREATE TABLE arrondissement (
    code_arrondissement text PRIMARY KEY,
    nom text NOT NULL
);
CREATE TABLE proprietaire (
    id_proprietaire bigint PRIMARY KEY,
    nom text NOT NULL, type text NOT NULL,
    numero text NOT NULL, rue text NOT NULL, ville text NOT NULL, code_postal text NOT NULL,
    telephone text NOT NULL, courriel text NOT NULL
);
CREATE TABLE capteur (
    uuid_capteur uuid PRIMARY KEY, type text NOT NULL,
    latitude numeric NOT NULL, longitude numeric NOT NULL, statut text NOT NULL,
    date_installation date NOT NULL,
    id_proprietaire bigint NOT NULL REFERENCES proprietaire,
    code_arrondissement text NOT NULL REFERENCES arrondissement
);
CREATE TABLE grandeur (
    code_grandeur text PRIMARY KEY, libelle text NOT NULL, unite text NOT NULL
);
CREATE TABLE mesure (
    uuid_capteur uuid REFERENCES capteur, code_grandeur text REFERENCES grandeur,
    instant timestamptz NOT NULL, valeur numeric NOT NULL,
    PRIMARY KEY (uuid_capteur, code_grandeur, instant)
);
CREATE TABLE technicien (
    matricule text PRIMARY KEY, nom text NOT NULL, reference_certification text NOT NULL
);
CREATE TABLE intervention (
    id_intervention bigint PRIMARY KEY, uuid_capteur uuid NOT NULL REFERENCES capteur,
    matricule_validateur text NOT NULL REFERENCES technicien,
    date_intervention timestamptz NOT NULL, nature text NOT NULL, duree_min integer NOT NULL,
    cout_tnd numeric(14,3) NOT NULL, reduction_co2_kg numeric(12,3) NOT NULL,
    economie_estimee_tnd numeric(14,3), statut_ia text NOT NULL, date_decision_ia timestamptz
);
CREATE TABLE effectue (
    id_intervention bigint REFERENCES intervention, matricule text REFERENCES technicien,
    PRIMARY KEY (id_intervention, matricule)
);
CREATE TABLE citoyen (
    id_citoyen bigint PRIMARY KEY, nom text NOT NULL,
    numero text NOT NULL, rue text NOT NULL, ville text NOT NULL, code_postal text NOT NULL,
    telephone text NOT NULL, courriel text NOT NULL, score_engagement numeric NOT NULL
);
CREATE TABLE preference_mobilite (
    id_citoyen bigint REFERENCES citoyen, preference text NOT NULL,
    PRIMARY KEY (id_citoyen, preference)
);
CREATE TABLE consultation (
    id_consultation bigint PRIMARY KEY, intitule text NOT NULL, date_consultation date NOT NULL
);
CREATE TABLE participe_a (
    id_citoyen bigint REFERENCES citoyen, id_consultation bigint REFERENCES consultation,
    instant_participation timestamptz NOT NULL, PRIMARY KEY (id_citoyen, id_consultation)
);
CREATE TABLE vehicule (
    plaque text PRIMARY KEY, type text NOT NULL, energie text NOT NULL
);
CREATE TABLE trajet (
    id_trajet bigint PRIMARY KEY, plaque text NOT NULL REFERENCES vehicule,
    date_depart timestamptz NOT NULL, origine text NOT NULL, destination text NOT NULL,
    duree_min integer NOT NULL, economie_co2_kg numeric(12,3) NOT NULL
);
CREATE TABLE position (
    plaque text REFERENCES vehicule, instant timestamptz NOT NULL,
    latitude numeric NOT NULL, longitude numeric NOT NULL, PRIMARY KEY (plaque, instant)
);
COMMIT;
