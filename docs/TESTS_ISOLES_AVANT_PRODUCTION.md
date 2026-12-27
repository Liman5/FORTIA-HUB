# Fortia Hub : tests avant mise en production

Les tests Node unitaires et les laboratoires PGlite utilisent des données fictives. Les anciens tests HTTP/SQL d'intégration peuvent créer des données et ne doivent jamais utiliser la base Vercel/Supabase réelle, même pendant une phase de test.

Les scripts exigent maintenant une base PostgreSQL locale au nom fortia_test ou fortia_test_*, et la variable explicite FORTIA_TEST_DB_CONFIRM=isolated-test. DATABASE_URL et, si présent, DATABASE_POOL_URL doivent tous deux pointer vers cette base de test. Ils ne chargent plus les fichiers d'environnement de production. Les tests HTTP vérifient de plus que le serveur local annonce sa propre isolation ; une URL externe, une redirection ou une réponse non conforme bloque immédiatement l'essai.

- npm test : tests unitaires, sans accès à la production.
- npm run check:boundaries : contrôle d'architecture.
- node --conditions=react-server --require tsx/cjs scripts/academy-lab/run.cjs : laboratoire pédagogique PGlite. Installer les dépendances du laboratoire local décrit dans son package.json avant l'exécution.
- node --conditions=react-server --require tsx/cjs scripts/academy-lab/professional.cjs : laboratoire comptable isolé.
- node --conditions=react-server --require tsx/cjs scripts/academy-lab/finance-review.cjs : contrôle administratif en lecture seule et isolation des transactions.

Pour les tests HTTP authentifiés à plusieurs connexions, provisionner une base PostgreSQL dédiée locale, y rejouer les migrations et démarrer un serveur local avec les variables de test uniquement. Utiliser des secrets et fournisseurs fictifs, jamais des clés de paiement live. Les résultats PGlite mono-connexion ne prouvent pas à eux seuls toutes les courses concurrentes PostgreSQL en production.

## Recette HTTP authentifiée vérifiée

La branche a passé les six suites de recette sur un serveur PostgreSQL 17.12 natif, une base dédiée locale et un Next.js local, en mode sandbox sans fournisseurs ni identifiants de production : 48 contrôles de sécurité, 63 paiements et remboursements, 26 formations et attestations, 26 administration, 21 services, 57 autorisations, soit 241/241.

1. Créer une base vide nommée fortia_test ou fortia_test_*, appliquer le schéma/migrations de test et isoler les paramètres du serveur et des scripts. Ne jamais utiliser de base partagée.
2. Démarrer Next avec DATABASE_URL et DATABASE_POOL_URL de la base locale, FORTIA_TEST_DB_CONFIRM=isolated-test, BASE_URL local, secrets JWT et webhook sandbox synthétiques, PAYMENTS_SANDBOX_ENABLED=true et PAYMENTS_LIVE_ENABLED=false. Lorsque Next est lancé en mode production local, le fournisseur de test interne demande son opt-in explicite. Ne jamais appliquer cet opt-in au site public. Un serveur de développement peut requérir TLS PostgreSQL : utiliser la configuration locale dédiée appropriée.
3. Exécuter node scripts/test-http-fixtures.mjs sur le serveur local prêt. Le helper fournit les tarifs de recette absents d'un schéma vierge et les sessions de test temporaires nécessaires aux vérifications des rôles. Capturer sa sortie JSON directement dans des variables d'environnement de test sans l'afficher ni la partager. Il ne modifie pas un tarif déjà existant.
4. Exécuter séquentiellement test-security-authz.mjs, test-payments-phase2.mjs, test-academy-certificates.mjs, test-admin-users.mjs, test-module-services.mjs et test-write-authorization.mjs, puis arrêter le serveur et supprimer la base jetable dédiée.

Les médias payants sont refusés aux personnes non autorisées ; pour un titulaire et sans configuration R2 réelle, le test attend une indisponibilité explicite plutôt que de renvoyer une URL brute. Le comportement R2 réel et les prestataires de paiement réellement configurés sur Vercel doivent encore être vérifiés dans l'environnement sandbox. La progression déclarée par le client ne constitue pas à elle seule une preuve anti-fraude absolue de visionnage.
