# Fortia Hub — préproduction intégrée

## Parcours de recette depuis l’application et le web

1. Connecter un membre préalablement vérifié, ouvrir son espace professionnel, créer une formation.
2. Choisir les modalités utiles. À son rythme : vidéos/PDF/exercices/quiz au prix fixé par le formateur. En direct : un ou plusieurs programmes hebdomadaires avec leurs propres prix. Hybride : supports et séances accompagnées. Un parcours en direct seul ne demande aucune fausse leçon enregistrée.
3. Pour chaque programme accompagné, choisir les jours, l’heure UTC/Lomé, la durée, le nombre de séances, le canal et le tarif. Les liens de réunion ne sont pas publics. Les alternatives du même type ont chacune leur identité et leur version.
4. Depuis un autre compte actif, consulter la fiche, choisir la formule/les créneaux affichés, accepter le prix et les conditions puis réserver la première tranche de test. Suivre l’état et le calendrier dans bibliothèque/espace formateur.
5. Confirmer une séance après sa réalisation des deux côtés, tester report motivé et accepté, ouvrir un litige dans Assistance puis vérifier les réserves test. Ne pas avancer l’heure du serveur : le calendrier est daté et contrôlé par le serveur.
6. Tester aussi la commande numérique normale avec le fournisseur **Sandbox** (aucun débit ni prestataire externe). Dans Portefeuille, utiliser le solde de test justifié et le retrait simulé. Aucun montant ancien n’est une preuve d’argent reçu.
7. Depuis Administration, Fortia Protection permet de couper les opérations de test. Assistance conserve sa messagerie et ses droits séparés. Le portefeuille de test ne constitue jamais un solde réel retirable.

## Activation contrôlée

Variables serveur (pas de NEXT_PUBLIC, pas de valeurs sensibles dans le dépôt) :
- `FORTIA_PROTECTION_ENABLED=true` : fonctions pédagogiques et configuration des offres.
- `FORTIA_PROTECTION_SANDBOX_ENABLED=true` : possibilité de parcours de paiement protégé de test.
- `FORTIA_PROTECTION_PREPROD_ENABLED=true`, `PAYMENTS_SANDBOX_ENABLED=true`, `FORTIA_PROTECTION_TEST_ALL_USERS=true` : opt-in explicite préproduction pour les comptes actifs authentifiés. Une liste d’UUID (`FORTIA_PROTECTION_TEST_USER_IDS`) reste possible en désactivant l’option tous comptes.
- `PAYMENTS_SANDBOX_ALLOW_PROD=true` : fournisseur de simulation interne, signé par une clé HMAC dédiée si configurée ou dérivée par séparation de domaine depuis le secret serveur de session robuste. Aucun webhook sandbox HTTP externe en production.
- `PAYMENTS_LIVE_ENABLED=false` (ou absent). Ne pas activer le vrai paiement pendant le pilote.

Le superadministrateur utilise Administration → Fortia Protection → Mode test de la plateforme. Le contrôle `payments:internalSandbox` est fermé par défaut en production tant que cette action explicite n'est pas réalisée. En interrompant les essais, les nouveaux achats/retraits, droits et dispositions financières de test sont refusés et leur journal est conservé. La progression pédagogique de test reste séparée ; les anciens fichiers déjà téléchargés ne peuvent pas être rappelés à distance. Aucun fonctionnement de vrai paiement ne dépend de cet interrupteur.

Les anciens paiements sans preuve de mode conservent leur provenance originale. Leur rapprochement éventuel en TEST est une action explicite du superadministrateur, uniquement sur des transactions et commandes correspondantes, avec motif et preuve de source. Aucun solde réel n'est crédité et aucun dépôt arbitraire n'est possible.

## Passage commercial

1. Arrêter le mode test depuis l'administration et désactiver les variables de simulation.
2. Vérifier les soldes réels, contrats du prestataire et rapprochements légaux/comptables, traiter les dossiers de test ouverts comme historiques sans les convertir.
3. Ne configurer le paiement live qu'après recette dédiée, contrôle des notifications, et validation juridique. Une valeur `PAYMENTS_LIVE_ENABLED=true` ferme le pilote même si une autre configuration est encore active.
4. Les essais automatisés utilisent uniquement des comptes et une base isolés. La recette physique Android reste à réaliser par l'utilisateur.
