import type { SaleItem } from "../data/types";
import { fmtVariant } from "./format";

/** One ປະຫວັດການຕີກັບ entry, before its payment type / date / links are added. */
export interface ReturnLine {
  productId: string;
  productName: string;
  variantSize: string;
  variantColor: string;
  quantity: number;
  costPrice: number;
  sellingPrice: number;
}

/**
 * A sale's items as return entries (a parcel came back): one per line, a set
 * as one entry naming its pieces. Their selling prices add up to exactly
 * `total` — what the sale counted — so the returns cancel it to the kip,
 * in the summary and in the COD still to collect.
 */
export function returnLines(items: SaleItem[], total: number): ReturnLine[] {
  const lines: ReturnLine[] = items
    .filter((i) => i.quantity > 0)
    .map((i) => ({
      productId: i.productId,
      productName: i.isBundle ? `🎁 ${i.productName}` : i.productName,
      variantSize: i.isBundle
        ? (i.bundleItems ?? []).map((b) => {
            const v = fmtVariant(b.variantSize, b.variantColor);
            return `${b.productName}${v ? ` (${v})` : ""} ×${b.quantity}`;
          }).join(" + ")
        : i.variant.size,
      variantColor: i.isBundle ? "" : i.variant.color,
      quantity: Math.round(i.quantity),
      costPrice: Math.max(0, i.costPrice ?? 0),
      sellingPrice: Math.max(0, i.unitPrice),
    }));
  if (!lines.length) return lines;

  // rounding in the sale's prices: settle the difference on the dearest line
  // (not a free gift, where a cut couldn't go below 0)
  const sum = lines.reduce((s, l) => s + l.sellingPrice * l.quantity, 0);
  const diff = total - sum;
  if (diff === 0) return lines;
  const last = lines.reduce((best, l) => (l.sellingPrice >= best.sellingPrice ? l : best));
  if (last.quantity === 1) {
    last.sellingPrice = Math.max(0, last.sellingPrice + diff);
  } else {
    // keep whole kip per piece: one piece of the last line takes the difference
    lines.push({ ...last, quantity: 1, sellingPrice: Math.max(0, last.sellingPrice + diff) });
    last.quantity -= 1;
  }
  return lines;
}
