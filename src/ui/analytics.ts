import { inject, pageview } from "@vercel/analytics";
import type { Theme } from "./themes.ts";

export interface PlayContext {
  isDaily: boolean;
  hasRandom: boolean;
  fromShare: boolean;
  theme: Theme;
}

export function isAnalyticsEnabled(): boolean {
  return (
    import.meta.env.PROD &&
    typeof location !== "undefined" &&
    location.hostname !== "localhost" &&
    location.hostname !== "127.0.0.1"
  );
}

export function withoutDealNumber<E extends { url: string }>(event: E): E {
  return { ...event, url: event.url.split("#")[0]! };
}

export function initAnalytics(): void {
  if (isAnalyticsEnabled()) inject({ beforeSend: withoutDealNumber });
}

export function playPathFor(ctx: PlayContext): string {
  if (ctx.isDaily) return "/play/daily";
  if (!ctx.hasRandom) return "/play/custom";
  if (ctx.fromShare) return "/play/shared";
  if (ctx.theme !== "all") return `/play/${ctx.theme}`;
  return "/play/random";
}

export function trackPage(path: string): void {
  if (!isAnalyticsEnabled()) return;
  pageview({ path, route: path });
}
