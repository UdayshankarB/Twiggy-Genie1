import { ORDER_LIFECYCLE_MINUTES, type OrderStatus } from "./constants";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns minutes since midnight (0..1439) in Indian Standard Time (UTC+05:30).
 * Using a fixed +05:30 offset works identically on every server timezone because
 * India does not observe daylight saving time.
 */
export function getIstMinutesSinceMidnight(now: Date = new Date()): number {
  const istDate = new Date(now.getTime() + IST_OFFSET_MS);
  return istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
}

export function getIstTimeString(now: Date = new Date()): string {
  const istDate = new Date(now.getTime() + IST_OFFSET_MS);
  const hh = String(istDate.getUTCHours()).padStart(2, "0");
  const mm = String(istDate.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} IST`;
}

function parseHHMM(token: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(token.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Checks whether `now` (evaluated in IST) falls inside `openHours`, supporting:
 * - Standard same-day ranges: "10:00-23:00"
 * - Overnight ranges past midnight: "18:00-02:00"
 * - 24-hour range: "00:00-00:00"
 */
export function isWithinIstOpenHours(
  openHours: string,
  now: Date = new Date()
): boolean {
  const parts = openHours.split("-");
  if (parts.length !== 2) return false;
  const start = parseHHMM(parts[0]);
  const end = parseHHMM(parts[1]);
  if (start === null || end === null) return false;

  if (start === end) return true; // 24-hour window

  const current = getIstMinutesSinceMidnight(now);
  if (start < end) {
    // Same-day window (e.g. 10:00-23:00)
    return current >= start && current < end;
  }
  // Overnight window past midnight (e.g. 18:00-02:00)
  return current >= start || current < end;
}

export function isRestaurantAcceptingOrders(
  restaurant: { isOpen: boolean; openHours: string },
  now: Date = new Date()
): { accepting: boolean; reason?: string } {
  if (!restaurant.isOpen) {
    return {
      accepting: false,
      reason: "Restaurant is currently marked closed (is_open = false).",
    };
  }
  if (!isWithinIstOpenHours(restaurant.openHours, now)) {
    return {
      accepting: false,
      reason: `Outside operating hours (${restaurant.openHours} IST). Current time is ${getIstTimeString(now)}.`,
    };
  }
  return { accepting: true };
}

/**
 * Derives live order status strictly from timestamps (no background cron/timers).
 */
export function deriveOrderStatus(
  placedAt: Date,
  cancelledAt: Date | null,
  now: Date = new Date()
): {
  status: OrderStatus;
  timestamps: {
    placed_at: string;
    accepted_at: string | null;
    preparing_at: string | null;
    out_for_delivery_at: string | null;
    delivered_at: string | null;
    cancelled_at: string | null;
  };
  can_cancel: boolean;
} {
  const placedMs = placedAt.getTime();
  const elapsedMin = Math.max(0, (now.getTime() - placedMs) / 60000);

  const isoAt = (min: number) =>
    elapsedMin >= min && !cancelledAt
      ? new Date(placedMs + min * 60000).toISOString()
      : null;

  if (cancelledAt) {
    return {
      status: "CANCELLED",
      timestamps: {
        placed_at: placedAt.toISOString(),
        accepted_at: null,
        preparing_at: null,
        out_for_delivery_at: null,
        delivered_at: null,
        cancelled_at: cancelledAt.toISOString(),
      },
      can_cancel: false,
    };
  }

  let status: OrderStatus = "PLACED";
  if (elapsedMin >= ORDER_LIFECYCLE_MINUTES.DELIVERED) {
    status = "DELIVERED";
  } else if (elapsedMin >= ORDER_LIFECYCLE_MINUTES.OUT_FOR_DELIVERY) {
    status = "OUT_FOR_DELIVERY";
  } else if (elapsedMin >= ORDER_LIFECYCLE_MINUTES.PREPARING) {
    status = "PREPARING";
  } else if (elapsedMin >= ORDER_LIFECYCLE_MINUTES.ACCEPTED) {
    status = "ACCEPTED";
  }

  return {
    status,
    timestamps: {
      placed_at: placedAt.toISOString(),
      accepted_at: isoAt(ORDER_LIFECYCLE_MINUTES.ACCEPTED),
      preparing_at: isoAt(ORDER_LIFECYCLE_MINUTES.PREPARING),
      out_for_delivery_at: isoAt(ORDER_LIFECYCLE_MINUTES.OUT_FOR_DELIVERY),
      delivered_at: isoAt(ORDER_LIFECYCLE_MINUTES.DELIVERED),
      cancelled_at: null,
    },
    can_cancel: status === "PLACED" || status === "ACCEPTED",
  };
}
