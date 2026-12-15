import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { MessagesPage } from "@/components/messaging/MessagesPage";

export const metadata = {
  title: "Messagerie pédagogique | FORTIA HUB",
  description: "Échangez en privé avec vos formateurs, formation par formation.",
};

export default function Page() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="min-h-[60vh] flex items-center justify-center">
            <span className="w-6 h-6 border-2 border-[#D69E25] border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <MessagesPage />
      </Suspense>
    </AppShell>
  );
}
