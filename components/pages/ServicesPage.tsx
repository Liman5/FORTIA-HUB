"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { useMarketplace } from "@/lib/store/domains/contexts";
import { ServicesAgency } from "@/components/ServicesAgency";
import type { ServicePackage } from "@/lib/types";
import { fetchServices } from "@/lib/services/api/services";
import { clearCache } from "@/lib/services/api/http";

const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function ServicesPage() {
  const { services, setServices } = useMarketplace();
  const { platformLoaded } = useAppStore();
  const hydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot);

  // Lecture fraîche des services à l’ouverture : préserver les changements
  // de visuel ou de description effectués dans l’administration.
  useEffect(() => {
    let active = true;
    clearCache(["services"]);
    fetchServices({}, true)
      .then((data) => {
        if (active && data?.servicePackages?.length) {
          setServices(data.servicePackages as ServicePackage[]);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [setServices]);

  if (!hydrated || !platformLoaded) {
    return (
      <div className="ibx-ui grid min-h-[60vh] place-items-center px-4" role="status">
        <div className="text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin motion-reduce:animate-none text-[var(--ibx-accent-strong)]" aria-hidden="true" />
          <p className="ibx-small mt-2">Chargement des prestations…</p>
        </div>
      </div>
    );
  }

  return <ServicesAgency services={services} />;
}
