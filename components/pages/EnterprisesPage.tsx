"use client";

import { useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store/AppStore";
import { useMarketplace, useAuth, useUi } from "@/lib/store/domains/contexts";
import { EnterpriseDirectory } from "@/components/EnterpriseDirectory";

export function EnterprisesPage() {
  const router = useRouter();
  const { setKycModalOpen } = useUi();
  const { feeConfig, isUserLoggedIn, userProfile } = useAuth();
  const { enterprises } = useMarketplace();
  const { platformLoaded } = useAppStore();
  const hasVerifiedEnterprise = userProfile?.badge === "gold" ||
    (userProfile?.accountType === "enterprise" && userProfile.kycStatus === "approuve");

  return (
    <EnterpriseDirectory
      enterprises={enterprises}
      feeConfig={feeConfig}
      onOpenKycModal={() => {
        if (isUserLoggedIn) setKycModalOpen(true);
        else router.push("/login?next=%2Fenterprises");
      }}
      hideKycCta={hasVerifiedEnterprise}
      loading={!platformLoaded}
    />
  );
}
