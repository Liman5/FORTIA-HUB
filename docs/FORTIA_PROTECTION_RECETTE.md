# Fortia Protection — formations accompagnées

## Périmètre du pilote
- Une fiche de formation existante garde l'achat classique (vidéos, documents et quiz) et peut proposer une formule accompagnée en direct et/ou hybride, chacune avec son tarif, son programme et des créneaux récurrents hebdomadaires. L'achat autonome existant ne change pas.
- Les jours/heures récurrents ne sont pas des dates d'expiration. Le serveur matérialise les dates après le premier financement, avec fuseau explicite (UTC / Africa/Lome au pilote). Prix, conditions, programme et règle de libération acceptés sont conservés dans un instantané non modifiable.
- Deux tranches entières en XOF, split exact même sur montant impair ; la première tranche réserve le montant, la deuxième ne se finance qu'après achèvement de la première partie. Libération à la tranche ou à la fin selon le contrat. Aucune écriture dans un solde retirable ou dans les paiements réels.
- Confirmation de chaque séance par formateur puis élève. La progression des séances est calculée par le serveur ; les validations mutuelles sont distinguées des validations automatiques. Après preuve examinée et notification durable à l'élève, 72 h sans contestation permettent une validation automatique dans la simulation. Absence de preuve, report en attente, suspension ou litige bloquent le traitement automatique.
- Report motivé : motif prédéfini ou autre, date proposée, maintien de la durée, accord explicite de l'élève. Historique journalisé. Les séances conservent leur ordre pédagogique : si un report dépasse une séance ultérieure, replanifier d'abord les créneaux ultérieurs.
- Baseline existante vidéo/PDF/quiz maintenue. Accès hybride en ligne après la première tranche simulée, progression et quiz isolés, pas d'attestation officielle ni d'accès hors connexion pour cet achat de test. Une acquisition classique séparée conserve ses droits.
- Lien de conférence réservé aux participants et aux tranches financées. Messagerie pédagogique existante ouverte pour le véritable couple élève/formateur après financement. Assistance distincte et preuves privées ; le personnel peut inviter le formateur uniquement dans la partie explicitement partagée.
- Si litige : montants réservés bloqués, décision motivée, approbation d'une autre identité administrative, proposition de remplacement par une personne qualifiée avec accord de l'élève et du remplaçant. Les remboursements sont bornés aux sommes encore réservées : les sommes déjà versées ne peuvent pas être remboursées automatiquement par ce pilote.

## Activation de test
Le module est **désactivé par défaut**. Dans un environnement local **isolé**, utiliser des variables d'environnement de processus (ne pas copier les secrets réels) :
```
FORTIA_PROTECTION_ENABLED=true
FORTIA_PROTECTION_SANDBOX_ENABLED=true
PAYMENTS_SANDBOX_ENABLED=true
FORTIA_PROTECTION_NOTIFICATIONS_ENABLED=false
FORTIA_PROTECTION_PUSH_ENABLED=false
```
Le mode sandbox de ce module refuse NODE_ENV=production même avec les flags. Les trois migrations SQL additives doivent être rejouées sur une base de test (ordre chronologique). Les tables sont privées, avec RLS et exclusion des rôles anonymes et authentifiés directs. Ne pas utiliser db push ou une migration destructive sur la base principale. Toute application sur Supabase réel exige sauvegarde et vérification séparées.

## Routes
- /course/[slug] : offres publiques et choix ; /instructor/protection : édition et dossiers du formateur ; /formation-accompagnee et /formation-accompagnee/[id] : bibliothèque et suivi.
- /assistance et /admin/assistance : assistance privée.
- /admin : module Fortia Protection, preuves, réserves simulées, litiges et décisions à double validation.
- /api/academy/protection/offers, /api/academy/protection/enrollments, /api/academy/protection/enrollments/[id], /api/admin/protection, /api/assistance/cases et routes filles, /api/cron/fortia-protection : APIs serveur authentifiées selon l'opération et droits de chaque rôle.
- Les parcours web et interface Android partagent les mêmes APIs. Aucun lien de téléchargement APK public.

## Recette reproductible (aucun service réel)
```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run test:protection
```
Les scripts de recette PGlite démarrent des bases embarquées en mémoire et utilisent exclusivement des accès locaux fictifs. Les tests frontaux Chromium utilisent les composants réels mais interceptent toutes les requêtes. Utiliser `FORTIA_CHROME_EXECUTABLE` et/ou `FORTIA_PLAYWRIGHT_CORE` avec un navigateur local et exécuter `node scripts/test-protection-learner-ui.cjs`, `node scripts/test-protection-instructor-ui.cjs`, `node scripts/test-protection-admin-ui.cjs`, `node scripts/test-fortia-assistance-ui.cjs`, `node scripts/test-protection-notification-ui.cjs`. Aucun test d'appareil physique n'est affirmé.

## Avant mise en production publique
1. Valider juridiquement la gestion de fonds tiers et connecter un prestataire agréé qui supporte réellement la retenue, le déblocage et le remboursement ; contrôler les webhooks signés, la réconciliation et les retours de fonds. Le code actuel ne prend pas d'argent réel.
2. Valider l'identité des formateurs, la politique de remboursement adaptée aux formations accompagnées et les conditions affichées avant achat.
3. Planificateur autorisé toutes les 5 minutes pour la ponctualité des rappels ; le cron quotidien existant seul ne suffit pas (voir FORTIA_PROTECTION_NOTIFICATIONS.md). Le fournisseur peut refuser une notification ou l'utilisateur peut désactiver les notifications de son appareil.
4. Vérifier que Cloudflare R2 dispose d'un bucket effectivement privé pour les justificatifs. Ne jamais exposer les preuves via une URL publique.
5. Recette manuelle sur Android et web utilisant une base de test distincte ; vérifier les sessions, les notifications, les liens de réunion et le parcours de support. Le Play Store n'est pas une destination disponible tant que l'application reste privée.

## Bilan de la recette du 31/12/2026
- 264 tests unitaires réussis, contrôle des frontières (69 modules, zéro violation/cycle).
- 22 migrations rejouées en mémoire et 3 migrations Fortia Protection/Assistance/notifications rejouables. Les dix tables nouvelles sont protégées par RLS et droits directs refusés ; aucune ligne de paiement réel.
- Moteur : 117 assertions réussies, avec appels aux routes authentifiées, prix impair, idempotence, contrôle de propriétaire, réservation/confirmation, rejet de proposition périmée, réaffectation, remboursement borné, délai de 72 h, progression hybride.
- Assistance : 132 contrôles d'intégration réels des routes Prisma / PostgreSQL et stockage objet local fictif, y compris isolation des dossiers et rejet de justificatif altéré.
- Notifications : 8 tests unitaires inclus ci-dessus, recette intégrée de l'outbox, contrôle des destinataires, cron et fournisseurs simulés. Les notifications durables ne sont pas une preuve de lecture effective.
- Interface : 6 variantes élève, 6 formateur, 6 administration, 6 assistance et 12 notifications, modes clair/sombre, largeurs mobiles et web, apparence Android simulée (pas un appareil physique). Aucun appel aux pages de visioconférence.
- Le panneau admin indique le total et le nombre affiché, priorise les litiges et offre une recherche par identifiant de dossier. Le pilote borne les listes volumineuses.
- Compilation de production (variables fictives, pilote inactif) et TypeScript réussis ; ESLint : 0 erreur, 596 avertissements existants. Aucun nouvel APK ni déploiement.
- Les preuves peuvent être consultées dans l'application (image et rendu PDF.js page par page, canvas borné, sans plugin/iframe), testées avec une image et un PDF de 2 pages ; le téléchargement natif reste dépendant du dispositif.
- Les 21 icônes 3D Android déjà publiées sont conservées ; les six derniers fichiers WebP ont répondu HTTP 200 avec empreinte exacte identique à Git.
