"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Briefcase, Home, Library, ShoppingCart, User } from "lucide-react";
import styles from "./layout/FortiaNavigation.module.css";

const navigation = [
  { href: "/", label: "Accueil", icon: Home, paths: ["/", "/home", "/academy", "/marketplace", "/decouvrir", "/gratuit", "/course", "/product"], auth: false },
  { href: "/library", label: "Bibliothèque", icon: Library, paths: ["/library"], auth: true },
  { href: "/cart", label: "Panier", icon: ShoppingCart, paths: ["/cart", "/payments"], auth: false },
  { href: "/services", label: "Services", icon: Briefcase, paths: ["/services", "/service", "/freelances"], auth: false },
  { href: "/member", label: "Compte", icon: User, paths: ["/member", "/settings", "/notifications", "/favorites", "/vendor", "/instructor"], auth: true },
] as const;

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
              href={auth && !isUserLoggedIn ? "/login" : href}
              className={styles.navItem}
              aria-current={active ? "page" : undefined}
              prefetch={false}
            >
              <span className={styles.navIcon}>
                <Icon width={18} height={18} strokeWidth={1.85} aria-hidden="true" />
                {href === "/cart" && cartCount > 0 && (
                  <span className={styles.cartBadge} aria-label={cartCount + " dans le panier"}>{cartCount > 9 ? "9+" : cartCount}</span>
                )}
              </span>
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
