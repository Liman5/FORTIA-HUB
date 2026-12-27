# Fortia Hub : tests avant mise en production

Les tests Node unitaires et les laboratoires PGlite utilisent des données fictives. Les anciens tests HTTP/SQL d'intégration peuvent créer des données et ne doivent jamais utiliser la base Vercel/Supabase réelle, même pendant une phase de test.

Les scripts exigent maintenant une base PostgreSQL locale au nom fortia_test ou fortia_test_*, et la variable explicite FORTIA_TEST_DB_CONFIRM=isolated-test. DATABASE_URL et, si présent, DATABASE_POOL_URL doivent tous deux pointer vers cette base de test. Ils ne chargent plus les fichiers d'environnement de production. Les tests HTTP vérifient de plus que le serveur local annonce sa propre isolation ; une URL externe, une redirection ou une réponse non conforme bloque immédiatement l'essai.

- npm test : tests unitaires, sans accès à la production.
- npm run check:boundaries : contrôle d'architecture.
- node --conditions=react-server --require tsx/cjs scripts/academy-lab/run.cjs : laboratoire pédagogique PGlite. Installer les dépendances du laboratoire local décrit dans son package.json avant l'exécution.
- node --conditions=react-server --require tsx/cjs scripts/academy-lab/professional.cjs : laboratoire comptable isolé.
- node --conditions=react-server --require tsx/cjs scripts/academy-lab/finance-review.cjs : contrôle administratif en lecture seule et isolation des transactions.

Pour les tests HTTP authentifiés à plusieurs connexions, provisionner une base PostgreSQL dédiée locale, y rejouer les migrations et démarrer un serveur local avec les variables de test uniquement. Utiliser des secrets et fournisseurs fictifs, jamais des clés de paiement live. Les résultats PGlite mono-connexion ne prouvent pas à eux seuls toutes les courses concurrentes PostgreSQL en production.
