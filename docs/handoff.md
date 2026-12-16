# Passation

## État

Phase 0 : structure et documentation préparées ; hypothèses et contrat des vues à relire par les deux membres et à valider avec l'enseignant. Aucun diagramme E/A, SQL, jeu de données ou code applicatif n'a été créé dans cette phase. Le document joint contient une proposition de schéma antérieure : elle n'est pas considérée comme validée.

Wiem : modélisation, base de données, back-end. Amal : front-end et relecture du contrat des vues.

## Prochaine étape

Après accord des deux membres sur la phase 0, commencer la phase 1 : Wiem prépare le diagramme E/A et justifie les cardinalités ; Amal le relit. Ne pas commencer l'implémentation avant les décisions nécessaires.

## Questions ouvertes

- L'enseignant accepte-t-il les hypothèses, notamment l'économie estimée à la place de l'économie générée, le rattachement de la date d'installation au capteur et le choix du PM2.5 ?
- Confirmer que chaque intervention a exactement un validateur distinct des intervenants, mais qu'un technicien peut valider plusieurs interventions : `1:1` côté intervention, `0:n` côté technicien dans le document de passation.
- Quel SGBD est attendu ? PostgreSQL, Python, Streamlit et Folium ne sont que des propositions ; quels outils sont autorisés ou imposés ?
- Quelle est la date limite ?
- Arrêter les limites des fenêtres, valeurs absentes et ex æquo listés dans [contrat_vues.md](contrat_vues.md).

## Note de séance — modèle à recopier

```text
Date :
Auteur ou autrice :
Terminé :
Blocages :
Décisions et validations :
Questions ouvertes :
Prochaine action et responsable :
```
