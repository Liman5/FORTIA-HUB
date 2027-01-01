# Protection native des lecteurs Fortia Hub

- Android : FLAG_SECURE est activé avant le premier rendu d'un document protégé. Le lecteur de formation dédié (/course/[slug]/learn) et les fichiers/vidéos/audio de la bibliothèque locale sont concernés.
- Le navigateur Web/PWA ne dispose pas de FLAG_SECURE. Les aperçus publics du catalogue et les écrans ordinaires de l'APK ne sont pas bloqués.
- Une navigation client depuis un cours ne peut pas demander directement la levée du drapeau. Android recharge réellement la destination et attend onPageCommitVisible. Dans le shell empaqueté, la libération de la protection exige le jeton actif, le retrait du contenu et un callback de rendu natif.
- Un APK ancien ou un Android System WebView dépourvu de la passerelle native reçoit une invitation de mise à jour, pas le lecteur protégé. La version Android doit donc être reconstruite et distribuée.
- Android:allowAudioPlaybackCapture est désactivé pour toute l'application, puisque le WebView ne propose pas de réglage fin fiable par media player. Les notifications et l'accès microphone ne changent pas.
- Limites : ni FLAG_SECURE ni cette configuration audio ne constituent un DRM inviolable. Une caméra externe, un appareil compromis/rooté, certains anciens systèmes/constructeurs et un service de visioconférence externe ne sont pas contrôlés par Fortia.

## Recette physique à effectuer après installation de l'APK

1. Accueil, fiche publique, compte et messages : essayer une capture, elle doit être autorisée.
2. Ouvrir un cours authentifié avec vidéo et PDF. Essayer la capture système et l'enregistrement d'écran avant et pendant la lecture (enregistrement lancé depuis l'accueil inclus), portrait puis plein écran/paysage. Les pixels protégés doivent être invisibles et la capture audio système interdite lorsque la plateforme applique cette politique.
3. Ouvrir les applications récentes, puis revenir au cours : la miniature et le lecteur doivent rester protégés, sans rechargement forcé de cours.
4. Quitter le lecteur vers la bibliothèque : après le chargement réel de la destination, une capture ordinaire doit être possible.
5. Télécharger un support autorisé, couper la connexion, fermer et rouvrir Fortia. Vérifier l'accueil local, ouvrir le support téléchargé, tester capture/enregistrement; fermer le support et vérifier que la capture redevient possible (shell APK).
6. Vérifier le retour en ligne, les notifications natives et les liens courants.

Les tests automatisés Java couvrent la machine à états, et Chromium avec passerelle simulée couvre l'absence de contenu avant confirmation et la clôture. Ils ne remplacent pas la recette manuelle de la capture d'écran du système Android.
