"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Library, MessagesSquare, ShoppingCart, User } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchUnreadSummary } from "@/lib/services/messagingClient";
import styles from "./layout/FortiaNavigation.module.css";

const navigation = [
  { href: "/", label: "Accueil", icon: Home, paths: ["/", "/home", "/academy", "/marketplace", "/decouvrir", "/gratuit", "/course", "/product", "/services", "/service", "/freelances"], auth: false },
  { href: "/library", label: "Bibliothèque", icon: Library, paths: ["/library", "/formation-accompagnee"], auth: true },
  { href: "/cart", label: "Panier", icon: ShoppingCart, paths: ["/cart", "/payments"], auth: false },
  { href: "/messages", label: "Messages", icon: MessagesSquare, paths: ["/messages", "/assistance"], auth: true },
  { href: "/member", label: "Compte", icon: User, paths: ["/member", "/settings", "/notifications", "/favorites", "/vendor", "/instructor", "/professional", "/professional/wallet"], auth: true },
] as const;

function MessageCount({ pathname }: { pathname: string }) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const result = await fetchUnreadSummary();
        if (active) setUnread(Number.isFinite(result.total) ? Math.max(0, Math.trunc(result.total)) : 0);
      } finally {
        pending = false;
      }
    };
    void refresh();
    const interval = window.setInterval(refresh, 90_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [pathname]);
  if (!unread) return null;
  return <span className={styles.messageBadge}><span aria-hidden="true">{unread > 99 ? "99+" : unread}</span><span className="sr-only">{unread} {unread === 1 ? "message non lu" : "messages non lus"}</span></span>;
}

export function BottomNavbar({ isUserLoggedIn, cartCount = 0 }: { isUserLoggedIn?: boolean; cartCount?: number }) {
  const current = usePathname();
  return (
    <nav className={styles.bottom} aria-label="Navigation principale">
      <div className={styles.bottomGrid}>
        {navigation.map(({ href, label, auth, icon: Icon, paths }) => {
          const active = paths.some((path) => current === path || (path !== "/" && current.startsWith(path + "/")));
          return (
            <Link
              key={href}
              href={auth && !isUserLoggedIn ? "/login?next=" + encodeURIComponent(href) : href}
              className={styles.navItem}
              aria-current={active ? "page" : undefined}
              prefetch={false}
            >
              <span className={styles.navIcon}>
                <Icon width={18} height={18} strokeWidth={1.85} aria-hidden="true" />
                {href === "/cart" && cartCount > 0 && (
                  <span className={styles.cartBadge} aria-label={cartCount + " dans le panier"}>{cartCount > 9 ? "9+" : cartCount}</span>
                )}
                {href === "/messages" && isUserLoggedIn && <MessageCount pathname={current} />}
              </span>
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
