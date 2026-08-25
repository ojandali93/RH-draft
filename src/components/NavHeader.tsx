"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_LINKS = [
  { href: "/queue", label: "Queue" },
  { href: "/submit", label: "Submit" },
  { href: "/outcomes", label: "Outcomes" },
];

/**
 * Hidden on /login — those nav links would just bounce an unauthenticated
 * visitor straight back to the login page, which is confusing chrome to
 * show on the login page itself.
 */
export function NavHeader() {
  const pathname = usePathname();
  if (pathname === "/login") return null;

  return (
    <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/80">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
        <Link href="/queue" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
          <span className="text-sm sm:text-base">Draft Queue</span>
        </Link>
        <nav className="flex gap-1 text-sm">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md px-2.5 py-1.5 font-medium text-ink-muted transition-colors hover:bg-surface-sunk hover:text-ink"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
