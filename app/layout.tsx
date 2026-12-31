import type { Metadata, Viewport } from "next";
import { AppStoreProvider } from "@/lib/store/AppStore";
import { ActiveSectionProvider } from "@/lib/store/useActiveSection";
import { ThemeProvider } from "@/lib/store/ThemeProvider";
import "./globals.css";
import "./atelier.css";
import "./android-appearance.css";
import { CampaignRuntime } from "@/components/campaign/Runtime";
import { AndroidRuntime } from "@/components/AndroidRuntime";
import { nativeLaunchBootstrap, nativeLaunchStyle } from "@/lib/services/nativeCampaignLaunch";

export const metadata: Metadata = {
  title: "FORTIA HUB | Formation, Boutique Digitale & Services Experts",
  description:
    "FORTIA HUB est la plateforme de référence pour l'apprentissage et les services professionnels d'élite. Formations certifiantes, boutique numérique, marketplace freelance et services d'agence.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.png", type: "image/png", sizes: "32x32" },
      { url: "/pwa-192x192.png", type: "image/png", sizes: "192x192" },
      { url: "/pwa-512x512.png", type: "image/png", sizes: "512x512" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
  openGraph: {
    title: "FORTIA HUB | LEARN. BUILD. SUCCEED.",
    description:
      "Formations certifiantes en Crypto, IA, Canva, CapCut, Marketing Digital & Entrepreneuriat. Boutique numérique et prestations de services sur-mesure.",
    type: "website",
    siteName: "FORTIA HUB",
  },
};

export const viewport: Viewport = {
  // ⚠️ `themeColor` n'est VOLONTAIREMENT plus déclaré ici : Next.js réinjecte
  // ses métadonnées à chaque navigation, ce qui écrasait la couleur choisie
  // par l'utilisateur (la barre d'état du téléphone redevenait navy).
  // La balise <meta name="theme-color"> est désormais gérée exclusivement par
  // `ThemeProvider` (mode clair #E8EDF3 / mode nuit #021231).
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className="dark" suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: nativeLaunchStyle }} />
        <script dangerouslySetInnerHTML={{ __html: nativeLaunchBootstrap }} />
      </head>
      <body className="min-h-screen bg-[#021231] font-sans antialiased text-slate-100">
        <ThemeProvider>
          <AppStoreProvider>
            <ActiveSectionProvider><CampaignRuntime>{children}</CampaignRuntime><AndroidRuntime /></ActiveSectionProvider>
          </AppStoreProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}