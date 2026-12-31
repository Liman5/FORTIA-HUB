# Planification et notifications Fortia Protection
Le point d'entrée GET/POST `/api/cron/fortia-protection` exige `Authorization: Bearer <CRON_SECRET>` (ou `x-cron-secret`), refuse toute requête non authentifiée et ne prend aucune instruction de paiement ou d'identité via HTTP. Pour préserver Vercel Hobby, le cron quotidien existant (03:00 UTC) reste inchangé : c'est un filet de sécurité, **pas une garantie de notification à l'heure**.

Avant activation publique, configurer un planificateur autorisé qui appelle le point d'entrée toutes les 5 minutes (un plan Vercel compatible ou une infrastructure dédiée). Ne pas mettre le secret dans l'URL. Les heures proviennent du calendrier matérialisé de l'inscription, au format ISO UTC, converties dans l'interface selon le fuseau convenu.

- `FORTIA_PROTECTION_ENABLED=true` ouvre les traitements ; absent = aucun traitement.
- `FORTIA_PROTECTION_NOTIFICATIONS_ENABLED=true` autorise spécifiquement FCM, Web Push et Resend ; absent = boîte privée uniquement, sans envois externes.
- Paiements réels non autorisés par le planificateur ; le module métier contrôle les règles.
- Destinataires vérifiés à partir de l'inscription, puis compte/participation à nouveau contrôlés avant livraison. Aucun envoi externe pour compte de démonstration. Les préférences des appareils retirent les abonnements existants.
- Outbox sans e-mail, montant, contenu de preuve ni URL de réunion ; les messages restent génériques. Les liens ouvrent une route interne protégée.
- Dédoublonnage (inscription, clé stable, utilisateur), insertion de la notification privée et horodatage `inbox_created_at` dans la même transaction. Le délai de validation part de la notification durable, jamais d'un envoi théorique.
- Une tentative externe par événement ; une interruption peut empêcher la livraison mais ne duplique pas les messages. États attempted/accepted/failed/skipped. Accepted n'est pas une preuve de lecture.
- Rappels 24h, 1h, début, séance écoulée non confirmée (sans prétendre constater une absence), tranche due, confirmation à 48h après notification durable. Les états et les dates effectives sont contrôlés avant envoi; aucune relance pour date proposée non acceptée, séance impayée, litige ou ancien destinataire.
- Sur web, PWA et Android, liens profonds privés. Aucun téléchargement APK ni URL Play Store publique.
- Recherche avec curseur transactionnel, lots bornés et FOR UPDATE SKIP LOCKED. Les compteurs scanPending et claimed permettent de dimensionner la fréquence.

