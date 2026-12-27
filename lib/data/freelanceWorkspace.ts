type FreelanceAccount = {
  isActive: boolean;
  accountType: string;
  kycStatus: string;
  badge: string;
};

export function canManageFreelance(account: FreelanceAccount | null, ownsProfile: boolean): boolean {
  return !!account?.isActive && account.kycStatus === "approuve" &&
    (ownsProfile || account.accountType === "freelance" || (account.accountType === "buyer" && account.badge === "green"));
}

export type FreelanceServiceDraft = {
  key: string;
  id?: string;
  title: string;
  category: string;
  description: string;
  startingPrice: number;
  deliveryDays: number;
  isActive?: boolean;
};

export type FreelanceWorkspaceData = {
  id?: string;
  name: string;
  title: string;
  bio: string;
  avatar: string;
  category: string;
  hourlyRate: number;
  skills: string[];
  location: string;
  publicProfile: boolean;
  rating?:number;
  completedJobs: number | null;
  services: FreelanceServiceDraft[];
  portfolio: { id: string; title: string }[];
};

export const publicFreelanceScope = {
  isVisible: true,
  OR: [{ kycVerified: true }, { canSellServices: true }],
};

export function isPublicFreelance(profile: { isVisible?: boolean; kycVerified?: boolean; canSellServices?: boolean }): boolean {
  return profile.isVisible === true && (profile.kycVerified === true || profile.canSellServices === true);
}
