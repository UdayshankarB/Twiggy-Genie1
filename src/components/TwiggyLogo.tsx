"use client";

import {
  Soup,
  UtensilsCrossed,
  Flame,
  Salad,
  CakeSlice,
  Fish,
  Cookie,
  ChefHat,
} from "lucide-react";

/**
 * Original Twiggy brand mark: a fresh herb twig rising from a warm bowl dome
 * inside a rounded Deep Pine badge.
 */
export function TwiggyLogo({
  size = 34,
  showWordmark = true,
  inverted = false,
}: {
  size?: number;
  showWordmark?: boolean;
  inverted?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="40"
          height="40"
          rx="12"
          fill={inverted ? "#FFFFFF" : "#0F4C3A"}
        />
        {/* Serving bowl */}
        <path
          d="M9 22.5C9 28.299 13.701 32.5 20 32.5C26.299 32.5 31 28.299 31 22.5H9Z"
          fill={inverted ? "#0F4C3A" : "#FEF3C7"}
        />
        <rect
          x="13"
          y="31.5"
          width="14"
          height="2.2"
          rx="1.1"
          fill={inverted ? "#0F4C3A" : "#F59E0B"}
        />
        {/* Fresh botanical twig sprouting above the bowl */}
        <path
          d="M20 22V11"
          stroke={inverted ? "#0F4C3A" : "#F59E0B"}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M20 15.5C16.2 15.5 13.5 13.2 13.5 9.8C17.2 9.8 19.6 11.8 20 15.5Z"
          fill={inverted ? "#15803D" : "#34D399"}
        />
        <path
          d="M20 13.8C23.8 13.8 26.8 11.4 26.8 7.8C22.9 7.8 20.4 9.9 20 13.8Z"
          fill={inverted ? "#D97706" : "#FBBF24"}
        />
      </svg>
      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span
            className={`text-lg font-extrabold tracking-tight ${
              inverted ? "text-white" : "text-[#0F4C3A]"
            }`}
          >
            Twiggy
          </span>
          <span
            className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${
              inverted ? "text-emerald-200" : "text-[#D97706]"
            }`}
          >
            Safe Kitchen
          </span>
        </span>
      )}
    </span>
  );
}

const CUISINE_STYLES: Record<
  string,
  { bg: string; iconBg: string; accent: string; Icon: typeof ChefHat }
> = {
  "South Indian": {
    bg: "from-[#0F4C3A] via-[#17644D] to-[#237B5F]",
    iconBg: "bg-white/15 text-amber-200",
    accent: "text-emerald-50",
    Icon: ChefHat,
  },
  "North Indian": {
    bg: "from-[#7C2D12] via-[#9A3412] to-[#C2410C]",
    iconBg: "bg-white/15 text-amber-100",
    accent: "text-orange-50",
    Icon: Flame,
  },
  Chinese: {
    bg: "from-[#7F1D1D] via-[#991B1B] to-[#B45309]",
    iconBg: "bg-white/15 text-amber-200",
    accent: "text-amber-50",
    Icon: Soup,
  },
  Biryani: {
    bg: "from-[#713F12] via-[#92400E] to-[#B45309]",
    iconBg: "bg-white/15 text-yellow-200",
    accent: "text-yellow-50",
    Icon: UtensilsCrossed,
  },
  "Street Food": {
    bg: "from-[#1E3A5F] via-[#1D4E89] to-[#0F766E]",
    iconBg: "bg-white/15 text-amber-200",
    accent: "text-sky-50",
    Icon: Cookie,
  },
  Healthy: {
    bg: "from-[#14532D] via-[#166534] to-[#0F766E]",
    iconBg: "bg-white/15 text-lime-200",
    accent: "text-emerald-50",
    Icon: Salad,
  },
  Desserts: {
    bg: "from-[#581C87] via-[#7E22CE] to-[#BE185D]",
    iconBg: "bg-white/15 text-pink-100",
    accent: "text-purple-50",
    Icon: CakeSlice,
  },
  Seafood: {
    bg: "from-[#0C4A6E] via-[#0369A1] to-[#0F766E]",
    iconBg: "bg-white/15 text-cyan-100",
    accent: "text-cyan-50",
    Icon: Fish,
  },
};

const DEFAULT_CUISINE_STYLE = {
  bg: "from-[#0F4C3A] via-[#155E47] to-[#D97706]",
  iconBg: "bg-white/15 text-amber-100",
  accent: "text-white",
  Icon: UtensilsCrossed,
};

export function getCuisineStyle(cuisine: string) {
  return CUISINE_STYLES[cuisine] ?? DEFAULT_CUISINE_STYLE;
}

export function CuisineBanner({
  cuisine,
  priceBand,
  acceptingOrders,
  heightClass = "h-28",
  children,
}: {
  cuisine: string;
  priceBand?: number;
  acceptingOrders: boolean;
  heightClass?: string;
  children?: React.ReactNode;
}) {
  const style = getCuisineStyle(cuisine);
  const Icon = style.Icon;
  const priceLabel = "₹".repeat(Math.max(1, Math.min(4, priceBand ?? 2)));

  return (
    <div
      className={`relative ${heightClass} w-full overflow-hidden bg-gradient-to-br ${style.bg} ${
        !acceptingOrders ? "grayscale-[0.65] opacity-85" : ""
      }`}
    >
      {/* Subtle geometric pattern circles */}
      <div className="pointer-events-none absolute -right-6 -top-8 h-28 w-28 rounded-full bg-white/10" />
      <div className="pointer-events-none absolute -bottom-10 left-8 h-24 w-24 rounded-full bg-black/10" />

      <div className="relative flex h-full items-start justify-between p-3.5">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl backdrop-blur-sm ${style.iconBg}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="flex items-center gap-1.5">
          {priceBand !== undefined && (
            <span className="rounded-full bg-black/25 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
              {priceLabel}
            </span>
          )}
          {children}
        </div>
      </div>

      <div className={`pointer-events-none absolute bottom-2.5 left-3.5 text-[11px] font-semibold uppercase tracking-wider opacity-85 ${style.accent}`}>
        {cuisine}
      </div>
    </div>
  );
}
