# FORTIA Wallet — rapprochement comptable préalable à l’unification des retraits

Audit du 27 décembre 2026 (lecture seule, aucun mouvement, aucune identité exposée).

## Risque comptable à évaluer (exemple fictif)

- L’ancien système créditait le revenu boutique au brut, alors que le nouveau calcule les crédits futurs au net. Additionner les deux systèmes ou les convertir rétrospectivement créerait un risque majeur de surpaiement.
- Par exemple, une boutique fictive possède 100 USD enregistrés avant la migration et a reçu 20 USD d’un crédit net adossé à une retenue vérifiée. Sans rapprochement de son historique, il est interdit de traiter les 100 USD comme du net déjà réconcilié.
- Le plafond proposé préserve intégralement les valeurs enregistrées mais exclut le montant historique non rapproché de la capacité de retrait prouvée. Il ne constitue pas une décision de bloquer définitivement ces fonds. Avant publication, examiner les impacts sur les comptes concernés et faire valider la politique de reprise.

## Avant tout déploiement financier

1. Sauvegarde chiffrée de la base et inventaire daté, puis rapprochement en lecture seule. Vérifier chaque ancien paiement validé, ligne de vente, commission facturée et devise originale, preuve de remboursement, retrait payé et statut. Les montants existants restent intacts.
2. Ventiler séparément : brut des ventes, commission réellement prélevée à l’époque, net crédité, montant effectivement retiré, montant remboursé et solde constaté. Ne pas appliquer un taux courant aux ventes historiques.
3. Rapprocher la part boutique par identifiant des lignes et la part formation par commande/formation/formateur. Toute ligne sans justificatif, contradictoire ou dupliquée reste à contrôler. Ne pas déduire deux fois un retrait déjà porté au solde.
4. Comparer par propriétaire les données sources et les soldes post-rapprochement, consigner les écarts et faire approuver la politique de reprise. Aucun crédit automatique.
5. Une fois la preuve disponible, migration additive : étendre la structure des demandes de retrait existante (propriétaire et origine ; compatibilité avec les retraits boutique) et ajouter une allocation immuable par écriture source avec référence unique. Prévoir contraintes d'unicité, contrôle de devise, verrou utilisateur/boutique/écriture, plafonds transactionnels et audit des validations/refus. Test sur copie isolée, migration idempotente et réversible avant toute application.
6. Autoriser la vue unifiée des commissions et revenus, mais n'ouvrir un retrait formation qu’après réconciliation et validation du circuit réel. Les retraits boutique existants ne doivent jamais pouvoir accéder au montant formation par simple modification du client.

## Vérifications réalisées

- Cas unitaires professionnelle/formation : retenues valides, incohérences de boutique/montant, blocage pour remboursements et double compte, plafond historique et relecture d'une commande révoquée.
- Laboratoire PGlite isolé, fournisseur simulé : deux réservations concurrentes, une acceptée et l’autre refusée ; contrôle commun avec le retrait boutique ; statut fournisseur incertain conserve la réserve ; multi-paiement et remboursement total rejouables ; rejeu historique de stockage sans quota supplémentaire ni droit réactivé. PGlite est monoconnection : cela ne remplace pas une recette multi-connexions sur PostgreSQL de test.
- Aucun paiement réel, remboursement réel, retrait, migration de production ou changement des soldes n’a été exécuté.

## Limites à conserver dans le rapport

Le Wallet centralise la consultation, les données de ventes et l'accès aux retraits boutique. Le retrait des revenus de formation est explicitement non ouvert. La présentation n'invente aucun solde formation retirable. Les devis/transactions dont la devise native n'est pas USD nécessitent une preuve de conversion et de commission ; les remboursements partiels restent à rapprocher plutôt que d'être imputés fictivement dans les totaux. Ce rapport prépare une décision, pas une autorisation à publier.
