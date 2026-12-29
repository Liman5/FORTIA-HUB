import { z } from "zod";
import { emailSchema, moneyAmountSchema, phoneSchema, shortText, uuidSchema } from "./common";

import { CAMPAIGN_TITLE_LIMIT, CAMPAIGN_URL_LIMIT, SEASONAL_EVENTS, isCampaignImageUrl, isCampaignCtaHref } from "@/lib/data/seasonalCampaign";

import { mobileMoneyProviders } from "@/lib/data/walletPayout";

const writeObject = z.object({ action: z.string().trim().min(1).max(80), data: z.record(z.string(), z.unknown()) });
export const writeEnvelopeSchema = writeObject;
export const writeDataSchema = z.record(z.string(), z.unknown());

export const writeActionSchemas: Record<string, z.ZodTypeAny> = {
  "save-seasonal-campaign": z.object({
    enabled: z.boolean(),
    event: z.enum(SEASONAL_EVENTS),
    title: z.string().trim().max(CAMPAIGN_TITLE_LIMIT),
    imageUrl: z.string().trim().max(CAMPAIGN_URL_LIMIT).refine((value) => !value || isCampaignImageUrl(value), "Image : indiquez une URL HTTPS ou un chemin du site."),
    ctaHref: z.string().trim().max(CAMPAIGN_URL_LIMIT).refine((value) => !value || isCampaignCtaHref(value), "Lien : indiquez le catalogue ou la fiche d’un produit ou d’une formation."),
    decorateNavbar: z.boolean(),
    showHomeIntro: z.boolean(),
  }).strict(),
  /** Affichage des prix : taux FCFA (> 0) et activation de l'équivalent USD. */
  "save-currency-config": z
    .object({
      fcfaRate: z.coerce.number().int().min(1).max(100000),
      showUsdSecondary: z.boolean(),
    })
    .strict(),
  "issue-certificate": z
    .object({
      courseId: uuidSchema,
      userId: uuidSchema.optional(),
      force: z.boolean().optional(),
    })
    .passthrough(),

  "sync-user-learning": z
    .object({
      userId: uuidSchema.optional(),
      courseProgress: z.record(z.string(), z.number()).optional(),
      earnedCertificates: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
    })
    .passthrough(),

  "update-profile": z
    .object({
      id: uuidSchema.optional(),
      name: shortText(2, 120).optional(),
      phone: z.string().trim().max(30).optional(),
      avatar: z.string().trim().max(500).optional(),
    })
    .passthrough(),

  "update-freelance-profile": z.object({
    userId: uuidSchema.optional(),
    title: shortText(1, 160).optional(),
    bio: z.string().trim().max(3000).optional(),
    category: z.string().trim().max(120).optional(),
    location: z.string().trim().max(120).optional(),
    hourlyRate: z.number().finite().min(0).max(99_999_999.99).optional(),
    skills: z.array(shortText(1, 60)).max(30).optional(),
    services: z.array(z.object({
      id: uuidSchema.optional(),
      title: shortText(1, 160),
      category: z.string().trim().max(120).optional(),
      description: z.string().trim().max(2000).optional(),
      startingPrice: z.number().finite().min(0).max(99_999_999.99).optional(),
      deliveryDays: z.number().int().min(1).max(3650).optional(),
    })).max(50).optional(),
  }),

  "submit-quote": z
    .object({
      clientName: shortText(2, 120),
      clientEmail: emailSchema,
      phone: phoneSchema,
      serviceTitle: z.string().trim().max(200).optional(),
      details: z.string().trim().max(2000).optional(),
    })
    .passthrough(),

  "order-service": z
    .object({
      serviceId: uuidSchema.optional(),
      clientName: shortText(2, 120),
      clientEmail: emailSchema,
      clientPhone: phoneSchema,
      notes: z.string().trim().max(2000).optional(),
    })
    .passthrough(),

  "submit-support": z
    .object({
      orderNumber: z.string().trim().max(60).optional(),
      productTitle: z.string().trim().max(200).optional(),
      lastName: shortText(1, 80),
      firstName: shortText(1, 80),
      phoneContact: z.string().trim().min(3).max(30),
      email: emailSchema,
      notes: z.string().trim().max(2000).optional(),
    })
    .passthrough(),

  "submit-vendor-app": z
    .object({
      storeName: shortText(2, 120),
      applicantName: shortText(2, 120),
      email: emailSchema,
      phone: z.string().trim().min(3).max(30),
    })
    .passthrough(),

  "approve-payout": z.object({id:uuidSchema,transactionHashOrRef:z.string().trim().min(6).max(200)}).strict(),

  "configure-wallet-destination": z.object({storeId:uuidSchema, provider:z.enum(mobileMoneyProviders), accountName:shortText(2,100), accountNumber:shortText(8,40)}).strict(),

  "submit-payout": z
    .object({
      amountUsd: moneyAmountSchema.refine((value) => value > 0, "Montant requis."),
      payoutMethod: z.string().trim().max(60).optional(),
      accountDetails: z.string().trim().max(200).optional(),
      payoutRevision: z.string().max(40).optional(),
      phase: z.enum(["request-code","confirm"]).optional(),
      challengeId: uuidSchema.optional(),
      otpCode: z.string().regex(/^\d{6}$/).optional(),
    })
    .passthrough(),

  "create-course": z
    .object({
      title: shortText(3, 160),
      price: moneyAmountSchema.optional(),
      isPublished: z.boolean().optional(),
      categoryLabel: z.string().trim().max(80).optional(),
    })
    .passthrough(),

  "update-course": z
    .object({
      id: uuidSchema,
      title: shortText(3, 160).optional(),
      price: moneyAmountSchema.optional(),
      isPublished: z.boolean().optional(),
    })
    .passthrough(),

  "create-product": z
    .object({
      title: shortText(2, 160),
      price: moneyAmountSchema.optional(),
      typeLabel: z.string().trim().max(80).optional(),
    })
    .passthrough(),

  "update-product": z
    .object({
      id: uuidSchema,
      title: shortText(2, 160).optional(),
      price: moneyAmountSchema.optional(),
    })
    .passthrough(),

  "approve-kyc": z.object({ id: uuidSchema }).passthrough(),
  "approve-kyc-full": z
    .object({
      id: uuidSchema.optional(),
      email: emailSchema.optional(),
    })
    .passthrough()
    .refine((value) => !!value.id || !!value.email, {
      message: "id ou email requis.",
    }),
  "kyc-set-lock": z.object({ kycId: uuidSchema }).passthrough(),
  "kyc-unlock": z.object({ kycId: uuidSchema }).passthrough(),
  "kyc-remove-doc": z.object({ kycId: uuidSchema }).passthrough(),
};

export type WriteEnvelope = z.infer<typeof writeEnvelopeSchema>;
