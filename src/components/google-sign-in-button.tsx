import { GoogleLogoSvg } from "@/components/google-logo-svg";
import { PrimaryButton } from "@/components/shop-ui";

export function GoogleSignInButton({
  loading,
  disabled,
  onClick,
  label = "Continue with Google",
  loadingLabel = "Opening shop...",
}: {
  loading: boolean;
  disabled?: boolean;
  onClick: () => void;
  label?: string;
  loadingLabel?: string;
}) {
  return (
    <PrimaryButton variant="white" disabled={disabled || loading} onClick={onClick}>
      <GoogleLogoSvg className="size-5 shrink-0" />
      {loading ? loadingLabel : label}
    </PrimaryButton>
  );
}
