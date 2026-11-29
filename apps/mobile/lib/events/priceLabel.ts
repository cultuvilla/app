import type { EventPriceTier } from '@cultuvilla/shared/models/event/EventPricesModel';
import { formatPrice } from '@cultuvilla/shared/utils';

type Translate = (key: string, values?: Record<string, string>) => string;

/** An amount as the price lines show it: "gratis" for 0, else euros. */
export function priceAmountLabel(cents: number, t: Translate): string {
  return cents === 0 ? t('event.prices.free') : formatPrice(cents / 100);
}

/**
 * What one sign-up pays, as its row shows it ("Socio · gratis",
 * "Infantil · 8,00 €"). Null on a row that carries no price — an event
 * without prices, or a sign-up made before it had them.
 */
export function registrationPriceLabel(
  reg: { priceTier?: EventPriceTier | null; priceCents?: number | null },
  t: Translate,
): string | null {
  if (reg.priceTier == null || reg.priceCents == null) return null;
  return `${t(`event.prices.tier.${reg.priceTier}`)} · ${priceAmountLabel(reg.priceCents, t)}`;
}
