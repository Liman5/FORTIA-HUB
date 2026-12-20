import { AppShell } from "@/components/layout/AppShell";
import { CartPage } from "@/components/pages/CartPage";

export const metadata = {
  title: "Mon Panier | FORTIA HUB",
  description:
    "Vérifiez vos articles et suivez votre commande Fortia Hub. Les accès sont débloqués après confirmation du paiement.",
};

export default function Page() {
  return (
    <AppShell>
      <CartPage />
    </AppShell>
  );
}
