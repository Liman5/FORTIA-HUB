export const onboardingIntents = ["client", "seller"] as const;
export const onboardingSources = ["facebook", "instagram", "tiktok", "whatsapp", "youtube", "linkedin", "search", "recommendation", "other"] as const;

export type OnboardingIntent = typeof onboardingIntents[number];
export type OnboardingSource = typeof onboardingSources[number];
export type OnboardingAnswers = { intent?: OnboardingIntent; source?: OnboardingSource };

export const PRIVATE_ONBOARDING_PREFIX = "private:onboarding:";
export const onboardingKey = (userId: string) => PRIVATE_ONBOARDING_PREFIX + userId;
