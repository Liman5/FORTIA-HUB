# Fortia Hub — Contrôle avant production

## Corrections de cette branche

- Le studio conserve les contenus déjà acquis et isole les brouillons par compte. Lecteur vidéo centré avec largeur responsive.
- L'espace professionnel centralise les produits, les formations et leur consultation financière. Les vues de simulation sont distinctes des soldes enregistrés. L'administrateur peut initialiser le laboratoire fictif global ou le compte de test sélectionné, après confirmation textuelle et motif, avec journal immuable. Aucun historique financier n'est supprimé.
- La préférence d'affichage FCFA/USD utilise une source monétaire explicite ; l'administration calcule les volumes enregistrés à partir des commandes payées cohérentes, sans additionner les prix du catalogue ni les estimations. Les montants payés restent dans la devise de règlement.
- Les propriétaires identifiés par UUID priment sur les correspondances historiques par courriel. Les sessions requièrent une preuve de session active en base, les rôles administratifs limitent les projections sensibles. Les brouillons et ressources privées ne sont pas visibles par le compte voisin ; une création vendeur ne peut pas s'auto-approuver.
- Les liens signés sont liés à la ressource exacte ; les nouvelles pièces sont liées à leur namespace d'upload. Les attestations utilisent l'identifiant du titulaire, non le nom. Les fichiers protégés ne basculent pas vers un bucket public.
- Confirmation paiement : montant et devise, références, état fournisseur, idempotence et échecs tardifs. Les paiements sandbox n'alimentent pas de solde réellement retirable. Paiements et retraits réels restent désactivés par défaut, les approbations nécessitent une référence de virement.

## Conditions avant ouverture commerciale

1. Rapprochement historique et qualification explicite des écritures test/live. Ne pas considérer les soldes enregistrés comme des fonds certifiés ou réinitialiser l'historique sans preuve. Voir PROFESSIONAL_WALLET_RECONCILIATION.md.
2. Vérifier dans un environnement isolé la concurrence réelle sur PostgreSQL à plusieurs connexions, les règles de débit et les retours signés de tous les fournisseurs choisis. Activer le mode live uniquement après validation explicite. Aucune clé de paiement dans Git. Les renouvellements d'abonnement et les paiements arrivés après annulation nécessitent une recette et règle de rapprochement.
3. Vérifier la migration des comptes administrateurs historiques et les pièces KYC anciennement publiques ; ne pas changer les rôles sans vérifier que la direction conserve son accès. Remplacer les références historiques de fichiers non prouvées. Les jetons administratifs et les sessions doivent être audités avec les comptes de test dédiés.
4. Vérifier le bucket R2 privé, les droits Cloudflare, la configuration CORS et les vrais uploads/downloads avec un objet de test. Les téléchargements hors connexion ne peuvent pas révoquer à distance un appareil déconnecté ; la sécurité n'est pas un DRM absolu.
5. Application Android : APK de test debug généré. Configurer Firebase Android et vérifier l'appareil, les notifications, les permissions et les workflows de paiement avant une AAB signée pour le store. En mode site distant, les changements d'interface utilisent le site déployé ; ne pas assimiler un APK de test à une mise en production.
6. Faire les tests fonctionnels et les tests d'autorisation A/B sur l'environnement de recette. Review des journaux, effectifs et soldes avant/après ; pas de données de production. Voir TESTS_ISOLES_AVANT_PRODUCTION.md.

Cette branche est destinée à la revue. Les contrôles automatisés réduisent les risques mais ne constituent pas une garantie de sécurité absolue. Aucun paiement fournisseur, retrait, changement de soldes ou test de fichier sur la production n'a été déclenché par cette reprise.
