import type {OnboardingSource} from "@/lib/data/registrationOnboarding";

export type PhoneCountryStats = {
  total: number;
  identified: number;
  unknown: number;
  countries: Array<{country:string; name:string; count:number}>;
};

export type DiscoveryStats={answered:number;unanswered:number;sources:Array<{source:OnboardingSource;name:string;count:number}>};
export type PlatformUserCountryStats=PhoneCountryStats & {discovery:DiscoveryStats};
