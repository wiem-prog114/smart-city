# Hypothèses et décisions

L'enseignant ne pouvant pas être consulté, ces choix sont **arrêtés** pour le projet. Chacun est justifié ci-dessous ; aucun ne contredit une exigence explicite du sujet. Une remise en cause ultérieure passe par une nouvelle version de ce document et du [contrat des vues](contrat_vues.md).

| Hypothèse | Raison |
|---|---|
| Une zone correspond à un arrondissement. Les zones du jeu de données sont **fictives** : leurs noms évoquent des quartiers de Sousse, sans limites ni codes officiels. | L'arrondissement est déjà l'échelle demandée pour la disponibilité ; le scénario Neo-Sousse 2030 est fictif. |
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
| L'économie de CO₂ d'un trajet du jeu de données vaut sa distance × un gain par km face au véhicule diesel remplacé : navette 0,16, utilitaire 0,12, bus hybride 0,36 kg/km, à ±10 %. | Ordres de grandeur **choisis pour le scénario, sans source officielle**. Un bus hybride évite plus de CO₂ par km qu'une navette parce qu'il remplace un véhicule bien plus gros. Une grille officielle les remplacerait dans `03_data.sql`. |
| Un capteur actif sans aucune mesure depuis 24 h est signalé comme « sans relevé récent ». | Même fenêtre que le tableau de bord ; elle couvre aussi les capteurs à émission horaire. |

## Décisions sur les points ambigus du sujet

- **Économie « générée » → économie estimée.** Le modèle ne contient aucune mesure d'économie réellement constatée, et le sujet ne dit pas comment la constater. On retient la somme des économies estimées des interventions prédictives, et l'interface l'affiche explicitement comme une **estimation** ([contrat](contrat_vues.md)). Le coût des mêmes interventions est mis en regard dans `sql/07_analyses.sql`.
- **Validateur : `1:1` côté intervention, `0:n` côté technicien.** « Exactement un validateur » porte sur chaque intervention ; rien n'interdit à un même technicien de valider plusieurs opérations, et l'imposer rendrait le parc ingérable avec peu de techniciens. Le validateur reste distinct de tous les intervenants (contrôle par déclencheur).
- **Date d'installation sur le capteur.** Un propriétaire qui possède deux capteurs peut les avoir installés à des dates différentes ; la placer sur le propriétaire créerait une DF fausse. Le sujet la cite près du propriétaire, mais elle ne peut décrire que le capteur.
- **PM2.5 sur 24 h.** C'est le polluant de référence le plus courant pour la qualité de l'air urbaine, et les capteurs d'air du parc le mesurent tous ; 24 h correspond à la durée de référence de ses valeurs guides journalières.
