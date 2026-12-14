import { ApiError } from '@/lib/api/client';

/**
 * Price guidance is advisory. All of it is feature-detected — when the backend sends no guidance,
 * the UI shows nothing extra. The only hard stop is a 400 PRICE_OUTSIDE_LIMITS from the backend.
 */
export interface PriceGuidance {
  min?: number;
  max?: number;
  recommended?: number;
  average?: number;
  perJob?: boolean;
  currency?: string;
  message?: string;
}

export interface PriceGuideResult extends PriceGuidance {
  position?: 'below' | 'within' | 'above' | string;
}

const naira = (value?: number): string => (typeof value === 'number' && Number.isFinite(value) ? `₦${value.toLocaleString()}` : '');

/** Pulls guidance off a populated category object, if present. */
export function categoryPriceGuidance(category: unknown): PriceGuidance | null {
  if (!category || typeof category !== 'object') return null;
  const g = (category as { priceGuidance?: PriceGuidance }).priceGuidance;
  return g && (g.min != null || g.max != null || g.recommended != null || g.average != null || g.message) ? g : null;
}

/** A one-line summary of the guidance, or '' when there's nothing useful to say. */
export function priceGuidanceSummary(g: PriceGuidance | null | undefined): string {
  if (!g) return '';
  if (g.message) return g.message;
  const range = g.min != null && g.max != null ? `${naira(g.min)}–${naira(g.max)}` : naira(g.max ?? g.min);
  if (!range && g.recommended == null) return '';
  const recommended = g.recommended != null ? ` (most pick ${naira(g.recommended)})` : '';
  return `Similar tasks usually pay ${range}${recommended}.`;
}

export interface PricePosition {
  tone: 'info' | 'warning';
  message: string;
}

/** Soft hint for a per-amount guide result. Null when in range or guidance is per-category only. */
export function pricePositionHint(result: PriceGuideResult | null | undefined): PricePosition | null {
  if (!result || result.perJob === false) return null;
  if (result.message && result.position && result.position !== 'within') {
    return { tone: 'warning', message: result.message };
  }
  switch (result.position) {
    case 'below':
      return { tone: 'warning', message: `That's below the usual range${result.min != null ? ` of ${naira(result.min)}+` : ''}. Taskers may pass on it.` };
    case 'above':
      return { tone: 'warning', message: `That's above the usual range${result.max != null ? ` of up to ${naira(result.max)}` : ''}.` };
    default:
      return null;
  }
}

/** Returns a message when an action was rejected with 400 PRICE_OUTSIDE_LIMITS, else null. */
export function priceOutsideLimits(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 400) return null;
  const data = error.body && typeof error.body === 'object' ? (error.body as Record<string, unknown>) : undefined;
  if (!data || data.code !== 'PRICE_OUTSIDE_LIMITS') return null;
  if (typeof data.message === 'string' && data.message) return data.message;
  const min = typeof data.min === 'number' ? data.min : undefined;
  const max = typeof data.max === 'number' ? data.max : undefined;
  if (min != null && max != null) return `Please enter an amount between ${naira(min)} and ${naira(max)}.`;
  return 'That amount is outside the allowed range for this category.';
}
