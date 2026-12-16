# Hypothèses de travail

Ces choix sont provisoires et doivent être validés par l'enseignant ; ils ne remplacent pas les exigences du sujet.

| Hypothèse | Raison |
|---|---|
| Une zone correspond à un arrondissement. | L'arrondissement est déjà l'échelle demandée pour la disponibilité. |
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

## Points à confirmer

- Le sujet demande une économie « générée » : une économie estimée n'est pas nécessairement une économie réellement constatée. Confirmer si cette approximation est acceptée.
- « Exactement un validateur » s'applique à chaque intervention ; conformément au document de passation, un technicien peut valider plusieurs interventions. La mention « 1:1 » dans la demande désigne ici le rôle côté intervention, et non l'unicité globale du technicien ; à confirmer.
- Le sujet place la date d'installation dans la liste accompagnant le propriétaire ; son rattachement au capteur est une interprétation à faire valider.
