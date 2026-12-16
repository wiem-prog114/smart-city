# Conventions de notation et normalisation

Références : **EA** = `BDA02a_EA (1).pdf`, numéros imprimés sur les diapositives ; **Norm** = `BDA04_Normalisation (1).pdf`, numéros imprimés `BDA 7.xx`. Les références ci-dessous désignent les diapositives, pas nécessairement les pages du PDF.

## Entité-association

- **Cardinalités** : inscrire `min:max` près de chaque rôle ; elles indiquent pour une occurrence du type d'entité le minimum et le maximum de participations à l'association. `0:n` autorise aucune à plusieurs participations ; `1:1` impose exactement une participation pour ce rôle. **EA 13–14, 17.**
- **Rôles** : nommer les rôles lorsqu'ils sont nécessaires pour lever une ambiguïté, notamment dans une association cyclique. **EA 6, 9.**
- **Attributs composites** : un attribut complexe se décompose en composants ; seules les feuilles simples portent des valeurs. Le cours présente un arbre d'attributs. **EA 18–20, 24.**
- **Attributs multivalués** : indiquer leurs cardinalités, par exemple `1:n liste` ou `0:n` ; préciser liste ou multiensemble quand ce n'est pas un ensemble. Un maximum supérieur à 1 permet plusieurs valeurs par occurrence. **EA 21–24.**
- **Identifiants** : ensemble minimal d'attributs qui distingue chaque occurrence d'un type d'entité ou d'association ; un identifiant peut être composé. Une association peut être identifiée par les entités liées et éventuellement un attribut propre ; un rôle monovalué induit un identifiant de l'association. **EA 25–30.**
- **Entité faible** : elle ne peut être identifiée par ses seuls attributs propres ; son identifiant combine ceux-ci avec l'identifiant d'une entité liée. **EA 32.**
- **`is-a`** : un sous-type est un sur-type ; il hérite de sa description et ne décrit que ses informations additionnelles. Préciser si nécessaire disjonction, couverture, partition et caractère statique. **EA 36–38, 41.**
- **Contraintes supplémentaires** : expliciter les règles d'intégrité qui ne s'expriment pas directement par les concepts du modèle. **EA 52.**

## Notation relationnelle

- Souligner les attributs composant l'identifiant ; préfixer une clé étrangère par `#`, conformément à la convention du tableau en classe, mentionnée dans le document de passation. L'identifiant est un ensemble minimal déterminant les autres attributs. **Norm 7.20–7.21** pour l'identifiant ; les deux supports fournis n'attestent pas la convention `#`. Le soulignement est la convention demandée ici ; le document de passation emploie plutôt le gras.
- Si un attribut est à la fois identifiant et clé étrangère, conserver les deux marques. Cette combinaison découle des conventions de présentation ci-dessus.

## Étapes de normalisation

1. Repérer les redondances et anomalies de mise à jour, puis relever les dépendances fonctionnelles (DF). **Norm 7.15, 7.22.**
2. Établir un graphe minimal : supprimer les DF non élémentaires et déduites ; en déduire les identifiants minimaux. **Norm 7.15–7.16, 7.20.**
3. Vérifier la **1FN** : chaque valeur est simple et monovaluée. **Norm 7.30.**
4. Vérifier la **2FN** : en 1FN, chaque attribut hors identifiant dépend d'un identifiant entier, pas d'une partie seulement. **Norm 7.31–7.32.**
5. Vérifier la **3FN** : en 1FN, chaque attribut qui ne fait partie d'aucun identifiant dépend directement d'un identifiant entier ; éliminer les dépendances transitives concernées. Le cours demande au moins la 3FN. **Norm 7.34–7.36.**
6. Examiner la **FNBC** : en 1FN, toute source complète de DF est un identifiant entier selon la formulation du cours. Une décomposition FNBC peut perdre des DF. **Norm 7.37–7.38.**
7. Si nécessaire, décomposer suivant les DF ; contrôler la jointure sans perte d'information et la conservation des DF. Le théorème de Heath donne une condition de décomposition sans perte ; une bonne décomposition doit aussi améliorer la normalisation. **Norm 7.22–7.24, 7.28, 7.33.**
