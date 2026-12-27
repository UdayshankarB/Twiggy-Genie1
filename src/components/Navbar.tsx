"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ShoppingBag, LogOut, MapPin, ClipboardList, User } from "lucide-react";
import { TwiggyLogo } from "./TwiggyLogo";
import { useCart } from "./CartProvider";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, totalCartItems, clearLocalAuth } = useCart();

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    clearLocalAuth();
    router.push("/login");
    router.refresh();
  }

  const isHome = pathname === "/";
  const linkCls = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-medium transition sm:px-3 ${
      active
        ? "bg-[#E6F2ED] text-[#0F4C3A]"
        : "text-[#58665F] hover:bg-[#F0EDE5] hover:text-[#15211C]"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-[#E4DFD3] bg-[#FFFFFF]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/" className="shrink-0">
            <TwiggyLogo size={34} />
          </Link>
          {user && (
            <span className="hidden items-center gap-1 rounded-full bg-[#F0EDE5] px-2.5 py-1 text-xs font-medium text-[#58665F] lg:inline-flex">
              <MapPin className="h-3.5 w-3.5 text-[#0F4C3A]" />
              {user.city} · {user.diet}
            </span>
          )}
        </div>

        <nav className="flex items-center gap-1 sm:gap-1.5">
          <Link href="/" className={linkCls(isHome)}>
            <span className="hidden sm:inline">Explore</span>
            <span className="sm:hidden">Home</span>
          </Link>

          <Link href="/orders" className={linkCls(pathname.startsWith("/orders"))}>
            <ClipboardList className="h-4 w-4 sm:hidden" />
            <span className="hidden sm:inline">My orders</span>
          </Link>

          <Link href="/profile" className={linkCls(pathname.startsWith("/profile"))}>
            <User className="h-4 w-4 sm:hidden" />
            <span className="hidden sm:inline">Profile</span>
          </Link>

          <Link
            href="/cart"
            className={`relative inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-semibold transition sm:px-3 ${
              pathname.startsWith("/cart")
                ? "bg-[#0F4C3A] text-white"
                : "bg-[#E6F2ED] text-[#0F4C3A] hover:bg-[#d5eae1]"
            }`}
            aria-label={`Cart (${totalCartItems} items)`}
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="hidden sm:inline">Cart</span>
            {totalCartItems > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D97706] px-1 text-[11px] font-bold text-white">
                {totalCartItems}
              </span>
            )}
          </Link>

          {user ? (
            <button
              onClick={handleLogout}
              className="inline-flex items-center rounded-xl p-2 text-[#58665F] transition hover:bg-[#F0EDE5] hover:text-[#15211C]"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          ) : (
            <Link
              href="/login"
              className="ml-0.5 rounded-xl bg-[#0F4C3A] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0A3629] sm:text-sm"
            >
              Log in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
