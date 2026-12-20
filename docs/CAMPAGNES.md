# Campagnes & Événements

Dans l’administration, ouvrir **Campagnes & événements**. Les trois espaces ont leurs propres réglages, aperçus et boutons d’enregistrement. Une création ou une copie est en brouillon jusqu’à l’activation et à l’enregistrement. Dans **Bandeau de l’en-tête**, vérifier le statut enregistré et les pages ciblées : un décor de Noël ciblé sur Accueil ne s’affiche pas dans les autres pages. La date de début vide permet une mise en ligne immédiate. La date de fin est exclusive. Les heures saisies sont locales et enregistrées en UTC.

## Diffusion

- L'écran de lancement apparaît à l’ouverture sur une route éligible. Le bouton Passer et la fin du compte à rebours révèlent la route initiale, paramètres compris. Seul le bouton principal change la destination. La première création est active par défaut pendant cinq secondes.
- La priorité la plus élevée gagne. À égalité, le premier élément de la galerie gagne. Pour remplacer le premier écran, désactiver celui-ci ou donner une priorité supérieure à sa relève. Le commutateur global coupe tous les lancements sans retirer les créations.
- Un pop-up ne peut apparaître que sur une page sélectionnée. Le délai après le lancement est au minimum de trois secondes. La limite initiale est d'un pop-up par session, toutes campagnes confondues.
- Une session correspond à une fenêtre ou un onglet, y compris en mode PWA. Le retour après 30 minutes en arrière-plan ouvre une nouvelle session. Ce seuil est réglable. Le rechargement ordinaire conserve les impressions. Jour, Unique et Intervalle utilisent le stockage local du navigateur, sans synchronisation entre appareils. Le jour change à minuit local. En cas de refus du stockage, la protection se limite à la mémoire de la page.
- Les audiences utilisent le profil et le catalogue chargés. Le ciblage est une règle de présentation. Il ne donne aucun droit d’accès aux ressources payantes.
- Le bandeau est superposé au fond de l’en-tête et ne change pas sa hauteur. Les décors personnalisés utilisent des images matricielles. Les SVG intégrés sont livrés avec le code. Les photos importées sont réencodées en WebP sans découpe et le recadrage reste modifiable. Les vidéos publiques MP4 nécessitent une image de secours. Limite par import de 4 Mo.

L’écran de lancement remplit la zone web disponible, y compris autour de l’encoche lorsque le navigateur l’autorise. Les commandes restent dans la zone sûre. La couleur système est assortie durant le lancement puis restaurée au thème choisi ; les icônes de la barre d’état restent sous le contrôle du système.

## Exploitation

Le client consulte la configuration toutes les 30 secondes en premier plan. Cache public de 10 secondes. Un échec au démarrage laisse entrer dans l’application. L’expiration est aussi contrôlée localement.

La table Supabase existante `platform_config` contient la configuration sous `campaigns:v2` à partir du premier enregistrement. Aucune migration SQL. La lecture initiale reprend les options explicites du CMS historique. La page /campagne reste administrable dans le CMS. Les éditions concurrentes sont rejetées si la version a changé.

Les compteurs `campaign-counts:<id>` cumulent impressions, clics et fermetures, expiration automatique comprise. La fenêtre de déduplication contient les 256 derniers événements anonymes de chaque campagne. Le CTR correspond aux clics divisés par les impressions. Les compteurs se rechargent à l’ouverture du panneau. Une requête perdue ou bloquée peut ne pas être comptée. Aucune conversion n'est inférée et aucun prix n'est modifié.
