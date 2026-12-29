# Hypothèses et décisions

L'enseignant ne pouvant pas être consulté, ces choix sont **arrêtés** pour le projet. Chacun est justifié ci-dessous ; aucun ne contredit une exigence explicite du sujet. Une remise en cause ultérieure passe par une nouvelle version de ce document et du [contrat des vues](contrat_vues.md).

| Hypothèse | Raison |
|---|---|
| Une zone correspond à un arrondissement. Les zones et leurs quartiers existent, mais les appareils et leurs valeurs sont **fictifs** ([détail](#vrais-quartiers-valeurs-inventées)). Nos codes ne sont pas des codes officiels. | L'arrondissement est déjà l'échelle demandée pour la disponibilité ; le scénario Neo-Sousse 2030 est fictif. |
| L'arrondissement d'un capteur est un **rattachement administratif déclaré à l'installation**, et non un calcul à partir de ses coordonnées GPS. | Les coordonnées sont approximatives ; un capteur en limite de zone pourrait être classé dans la mauvaise zone. Le rattachement déclaré est la donnée de référence, d'où `uuid_capteur → code_arrondissement` sans DF `(latitude, longitude) → code_arrondissement`. |
| La pollution correspond à la moyenne des mesures de PM2.5 des dernières 24 heures. | Il faut un indicateur et une fenêtre communs pour comparer les zones. |
| La disponibilité est le nombre de capteurs actifs divisé par le nombre total de capteurs, selon leur statut actuel. | Le statut courant permet de calculer un indicateur immédiatement interprétable. |
| Le propriétaire est une seule entité munie d'un type : municipalité ou partenaire privé. | Les deux catégories ont les mêmes informations décrites dans le sujet. |
| La date d'installation appartient au capteur. | Elle décrit l'installation d'un capteur particulier. |
| Une intervention a un ou plusieurs intervenants et exactement un validateur distinct de tous les intervenants ; la validation IA est décrite par un statut et une date. | Cela garantit au moins deux techniciens distincts et distingue la validation humaine de celle de l'IA. |
| L'économie prédictive est la somme des économies estimées des interventions prédictives du mois civil courant. | Une estimation permet un indicateur mensuel même sans économie réelle mesurée. |
| Une intervention corrective corrige un défaut alors que le capteur fonctionne encore ; une curative répare une panne. | Cette distinction rend les deux catégories utilisables sans ambiguïté. |
| Les citoyens les plus engagés sont les 10 premiers selon le score d'engagement stocké. | Le score fourni par le profil donne un critère de classement disponible. |
| Les meilleurs trajets sont les 10 premiers selon l'économie de CO2. | L'économie de CO2 répond directement à la question métier. |
| Le suivi des véhicules utilise des positions horodatées. | L'horodatage permet de retrouver l'évolution de leur position. |
| Les durées sont en minutes, les montants en TND et le CO2 en kg. | Des unités communes facilitent les comparaisons et les affichages. |
| Toute valeur de mesure est positive ou nulle ; le score d'engagement aussi. | Les cinq grandeurs du parc sont des quantités physiques non négatives ; un score nul signifie « aucun engagement ». Une valeur négative est une erreur de saisie ou de capteur. |
| Un trajet dont le départ est postérieur à maintenant est planifié : il n'entre pas dans le classement CO2. Un trajet parti, même en cours, y entre. | Un déplacement qui n'a pas commencé n'a rien économisé ; le sujet demande les trajets à plus forte économie, donc des trajets réalisés. |
| L'économie de CO₂ d'un trajet du jeu de données vaut sa distance × un gain par km face au véhicule diesel remplacé : navette 0,17, utilitaire 0,09, bus hybride 0,32 kg/km, à ±10 %. | Calcul et sources [ci-dessous](#gain-de-co₂-par-kilomètre). Un bus hybride évite plus de CO₂ par km qu'une navette parce qu'il remplace un véhicule bien plus gros. |
| Un capteur actif sans aucune mesure depuis 24 h est signalé comme « sans relevé récent ». | Même fenêtre que le tableau de bord ; elle couvre aussi les capteurs à émission horaire. |

## Décisions sur les points ambigus du sujet

- **Économie « générée » → économie estimée.** Le modèle ne contient aucune mesure d'économie réellement constatée, et le sujet ne dit pas comment la constater. On retient la somme des économies estimées des interventions prédictives, et l'interface l'affiche explicitement comme une **estimation** ([contrat](contrat_vues.md)). Le coût des mêmes interventions est mis en regard dans `sql/07_analyses.sql`.
- **Validateur : `1:1` côté intervention, `0:n` côté technicien.** « Exactement un validateur » porte sur chaque intervention ; rien n'interdit à un même technicien de valider plusieurs opérations, et l'imposer rendrait le parc ingérable avec peu de techniciens. Le validateur reste distinct de tous les intervenants (contrôle par déclencheur).
- **Date d'installation sur le capteur.** Un propriétaire qui possède deux capteurs peut les avoir installés à des dates différentes ; la placer sur le propriétaire créerait une DF fausse. Le sujet la cite près du propriétaire, mais elle ne peut décrire que le capteur.
- **PM2.5 sur 24 h.** C'est le polluant de référence le plus courant pour la qualité de l'air urbaine, et les capteurs d'air du parc le mesurent tous ; 24 h correspond à la durée de référence de ses valeurs guides journalières.

## Vrais quartiers, valeurs inventées

- **24 quartiers réels**, de Chott Meriem à Sidi Abdelhamid. Noms et limites : OpenStreetMap, par [Overture Maps](https://overturemaps.org) (version 2026-12-16.0). Chaque point a été vérifié à l'intérieur de son quartier.
- **Huit zones.** Médina, Riadh et Nord sont des arrondissements de la [commune de Sousse](https://plans-climat.aimf.asso.fr/wp-content/uploads/2024/05/TUN_Sousse_1.pdf). Jawhara et Sidi Abdelhamid sont des [délégations](https://citypopulation.de/en/tunisia/admin/31__sousse). Hammam Sousse, Akouda et Kalâa Sghira sont des communes voisines. La table `arrondissement` les range au même niveau : c'est une simplification.
- **Khezama est rattaché à Sousse Nord** : c'est notre choix. Côté délégations, Khezama dépend de Sousse Médina et Khezama Ouest (Oued Blibane) de Sousse Jawhara.
- **Aucun de ces appareils n'existe.** Les valeurs suivent des niveaux choisis par zone : plus de poussières au centre et près de la zone industrielle, moins à Chott Meriem ; des pointes de voitures vers 8 h et 18 h ; une pointe d'électricité le soir.
- **Véhicules** : positions et trajets sur les vraies rues d'OpenStreetMap, mais les lignes de bus sont inventées.

## Page des habitants

- **Quatre mots pour l'air**, d'après la moyenne de PM2.5 sur 24 h : bon jusqu'à 15 µg/m³, moyen jusqu'à 25, mauvais jusqu'à 50, très mauvais au-delà. 15 est la valeur guide journalière de l'OMS (2021) ; 25 et 50 sont ses cibles intermédiaires 4 et 2 ([résumé](https://www.airclim.org/who-air-quality-guidelines)). Les mots sont notre choix.
- **Conseils par personne** : enfants, personnes âgées, femmes enceintes et asthmatiques réduisent leurs efforts avant les autres, comme dans le [guide AirNow](https://www.airnow.gov/sites/default/files/2023-03/air-quality-guide-for-particle-pollution_0.pdf) de l'agence américaine de l'environnement. Ses seuils diffèrent des nôtres. Ces conseils ne remplacent pas un médecin.
- **Chaleur** : à partir de 30 °C (notre choix, l'OMS ne donne pas de seuil), la page conseille de boire et de rester au frais aux heures les plus chaudes ([OMS Europe](https://www.who.int/europe/fr/news/item/23-06-2025-how-summer-heat-impacts-health-and-how-to--keepcool)).
- **Températures de démonstration** : minimum et maximum moyens de Sousse par mois, 1991-2020 ([climat de Sousse](https://www.climatsetvoyages.com/climat/tunisie/sousse)). L'écart entre quartiers (jusqu'à 1,8 °C la nuit) est inventé. `mesure.valeur` refuse les valeurs négatives : sans conséquence à Sousse, à revoir pour une ville où il gèle.
- **Voitures et piétons de démonstration** : niveaux inventés, plus élevés au centre qu'à Akouda ou à Riadh, avec des pointes. Les bornes « peu, assez, beaucoup » sont notre choix.
- **Numéros d'urgence** : 190, 197 et 198 ([ministère français des Affaires étrangères](https://www.diplomatie.gouv.fr/fr/information-par-pays/tunisie/conseils-aux-voyageurs-contacts-utiles)).

## Gain de CO₂ par kilomètre

Gain = émissions du véhicule diesel remplacé − émissions du véhicule municipal, à l'usage. Sources consultées le 29/12/2026.

| Véhicule | Diesel remplacé | Véhicule municipal | Gain retenu |
|---|---|---|---:|
| Navette autonome | grand fourgon (classe III) : 0,279 kg/km [1] | 0,2266 kWh/km [2] × 0,467 kg/kWh [3] = 0,106 | 0,17 kg/km |
| Utilitaire autonome | fourgon moyen (classe II) : 0,193 kg/km [1] | idem : 0,106 | 0,09 kg/km |
| Bus municipal hybride | bus de 12 m Euro VI : 0,973 à 1,203, milieu 1,088 kg/km [4] | hybride complet : 0,766 kg/km [4] | 0,32 kg/km |

1. Facteurs britanniques DESNZ/DEFRA 2025, [repris ici](https://greencalculus.com/data/business-travel-freight-logistics-emission-factors/) (source secondaire).
2. Fourgon électrique moyen, [Energy Saving Trust](https://fleetdecarbonisationtoolkit.energysavingtrust.org.uk/t/decarbonisation-strategy/emissions-calculated/car-van-ghg-kwh-calculations-2/).
3. Électricité tunisienne, 2024, [Low-Carbon Power](https://lowcarbonpower.org/fr/region/Tunisie).
4. [Étude comparative des motorisations de bus](https://medias.amf.asso.fr/upload/files/Motorisation_bus.pdf), émissions en sortie de véhicule.

**Limites.** Les facteurs des véhicules sont européens : ni le trafic, ni la climatisation, ni l'âge du parc de Sousse n'y figurent. La valeur du réseau tunisien inclut le cycle de vie, celles du diesel non, ce qui sous-estime plutôt le gain électrique. Une [autre étude](https://www.connaissancedesenergies.org/sites/default/files/pdf-pt-vue/panorama_autobus_urbain_2018.pdf) ne donne que 10 à 20 % d'économie à un bus hybride, contre environ 30 % ici.
