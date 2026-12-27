# FORTIA HUB — Android / Capacitor

## Architecture
Application Android expérimentale, package `com.fortiahub.app`, version 1.0.1 (2), Android minimum API 24, cible API 36, Capacitor 8. Le moteur WebView charge exclusivement l'interface Next.js HTTPS de `www.fortiahub.com`. Les pages serveur, cookies d'authentification, API, base de données et commandes restent partagés avec le site, sans export statique ni deuxième base.

Le mode distant permet de recevoir les corrections web via Vercel sans reconstruire l'APK, mais **ce n'est pas un système OTA de bundles signés**, ni une application intégralement hors connexion. L'écran hors ligne embarqué ne contient que l'avis et le bouton de reconnexion. Cette approche est prévue pour les tests internes ; une architecture distribuable sur Google Play (interface embarquée/contrôle de conformité, achats numériques, stockage natif) doit être validée avant publication. Les changements natifs, plugins et permissions requièrent une nouvelle compilation. Aucun déploiement Play Store n'est effectué par ces commandes.

## Compiler sur Windows
Depuis la racine du dépôt, avec Node compatible, npm, JDK 21 et Android SDK 36 configurés (`JAVA_HOME`, `ANDROID_HOME`, ou l'installation locale documentée dans build.ps1) :

```powershell
.\mobile\build.ps1 sync     # régénérer les assets/config Capacitor
.\mobile\build.ps1 open     # ouvrir Android Studio (si installé)
.\mobile\build.ps1 test     # tests unitaires Java + APK debug installable
.\mobile\build.ps1 debug    # APK debug
.\mobile\build.ps1 release  # APK release signé (si clés fournies)
.\mobile\build.ps1 bundle   # AAB signé (si clés fournies)
.\mobile\build.ps1 install  # installer sur appareil choisi et connecté (action manuelle)
```

L'APK debug est généré sous `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Les builds signés nécessitent les variables `FORTIA_KEYSTORE`, `FORTIA_STORE_PASSWORD`, `FORTIA_KEY_ALIAS`, `FORTIA_KEY_PASSWORD`. Ne jamais ajouter les clés, mots de passe ni APK au dépôt.

Le workflow GitHub Actions vérifie le web et compile un APK debug lors d'un déclenchement manuel ou release, ainsi que pour les PR modifiant Android. Il peut générer un AAB signé sur la branche principale en déclenchement manuel ; il ne publie rien sur le Store. Les secrets de signature doivent être configurés séparément.

## Notifications et validation
Le runtime Android utilise les plugins Capacitor pour le retour système, la détection de reprise, les permissions et les liens de notification internes. Le Web Push navigateur est désactivé dans la WebView afin d'éviter les doubles enregistrements. La préférence de notification est conservée ; lors de la déconnexion le jeton est dissocié de l'utilisateur et le canal natif désactivé.

Pour activer FCM natif, enregistrer **l'application Android** `com.fortiahub.app` dans le projet Firebase utilisé par le serveur ; placer le fichier Android `google-services.json` dans `mobile/android/app/` (ignoré par Git), puis reconstruire avec `build.ps1`. Le build sans ce fichier reste utilisable, mais n'annonce pas la prise en charge des notifications natives. La permission Android, les notifications au premier plan/en arrière-plan, les ouvertures à froid, la rotation du jeton et la déconnexion nécessitent une recette sur appareil et une configuration FCM réelle avant validation.

Un test APK doit confirmer le logo et le splash, la connexion, le clavier, les zones de sécurité, les liens, le bouton retour, la lecture vidéo/PDF/audio et la reprise de réseau. Les téléchargements pédagogiques hors connexion avec stockage natif privatif/chiffrement, l'OTA de bundles et une version AAB réellement distribuable sont des étapes distinctes, pas des fonctionnalités validées par le build debug.

La version 1.0.1 réserve les insets système et clavier dans le conteneur natif (un seul gestionnaire), afin que les éléments web fixes ne recouvrent pas les barres Android.
