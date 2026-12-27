# Recette mobile FORTIA HUB

Les captures [avant](avant) et [après](apres) comparent les composants React dans Chrome avec des comptes et des opérations fictifs injectés uniquement dans le navigateur de recette. Largeurs de 360 et 1280 px en clair, 768 px en sombre. Elles excluent le cadre Next, les styles globaux Tailwind et les barres système. Les panneaux Produits et Formations montrent les en-têtes et les indicateurs, sans les éditeurs chargés dynamiquement. La vignette du profil professionnel a été ajoutée après les retours sur les doublons.

- [Profil personnel](apres/profil360.png) et [profil professionnel](apres/membrePro360.png). Les raccourcis de bibliothèque, les offres professionnelles et les promotions ont été retirés du profil. La bibliothèque conserve son mode hors connexion. Le thème et la devise sont réglables, l’interface reste francophone.
- [Portefeuille](apres/wallet360.png). Consultation réservée aux activités professionnelles côté serveur, masquage des montants, filtre par activité et graphique mensuel sélectionnable. Le filtre temporel porte sur les opérations. Détails des frais par transaction. Les règles de retrait et de rapprochement restent inchangées.
- [Tableau professionnel](apres/home360.png). Navigation repliable, choix de l’activité, publications et commandes. Le net par produit ne figure que pour les lignes réelles attribuables par identifiant. Les historiques non ventilés et les opérations de test sont exclus de ce chiffre.
- [Fiche freelance](apres/freelance360.png). Accès depuis l’annuaire, recherche par ville et sans accents, formulaires de prestations, portfolio et accès aux messages. Le portfolio reste consultatif. Aucun suivi fictif des missions, revenus ou disponibilités.
- [Illustrations](atelier.png). 25 SVG natifs, 31 633 octets au total avant compression. Aucun effet de particules ni éclat décoratif sur ces dessins. Les notes des utilisateurs conservent leurs étoiles.

Les simulations ont contrôlé la largeur du document, le menu mobile, le changement d’activité et le masquage des montants. Les résultats de compilation ne mesurent ni la fluidité ni les performances sur un téléphone. Pas de mesure FPS ou Lighthouse. La recette ne couvre pas l’ensemble des parcours connectés des catalogues, de la messagerie, du paiement ou des écrans secondaires. Aucun mouvement financier réel.

La version Android de test 1.0.1 charge les pages de www.fortiahub.com. Les modifications concernent les ressources web. Aucun changement natif ni nouvelle publication Play ou GitHub Releases. Tester sur appareil physique la barre d’état, le clavier, le retour Android, les téléchargements et la reprise après déconnexion.

## Version mobile inspirée des quatre écrans

Les dernières maquettes intégrées sont visibles dans [mobile](mobile). Les dossiers avant et après correspondent à la première passe. Les images des comptes de test sont simulées et ne constituent pas des relevés de ventes.

[Compte](mobile/membrePro360.png) · [Portefeuille](mobile/wallet360.png) · [Espace unifié](mobile/home360.png) · [Freelance](mobile/freelance360.png)

Le bandeau courbe du profil est vectoriel. Les trois scènes en relief sont regroupées dans un fichier WebP de 180 430 octets. Le portefeuille conserve les montants et conditions du serveur, sans dépôt fictif. Le filtre temporel du tableau de bord concerne les ventes, les commandes et les clients. Les publications et inscriptions représentent le stock actuel. Le graphique historique conserve la fenêtre de six mois. La date d’inscription et le nombre d’avis n’étant pas fournis par ces vues, ils sont omis.
