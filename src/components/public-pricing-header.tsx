import { PublicNavbar, usePublicAuthSession } from "@/components/landing/public-chrome";

export function PublicPricingHeader({ onUsePromo }: { onUsePromo?: (code: string) => void }) {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();

  return (
    <PublicNavbar
      signedInEmail={signedInEmail}
      openingWorkspace={openingWorkspace}
      onOpenWorkspace={handleOpenWorkspace}
      promoMode="pricing"
      onUsePromo={onUsePromo}
      activeNav="pricing"
    />
  );
}
