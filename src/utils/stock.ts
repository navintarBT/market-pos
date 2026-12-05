import type { Product, SaleItem } from "../data/types";

export function reservedKey(productId: string, size: string, color: string): string {
  return `${productId}|${size}|${color}`;
}

/**
 * Quantity already claimed by cart items, keyed by product+variant — includes
 * quantities hidden inside bundles' sub-items, not just plain cart lines.
 */
export function computeReserved(items: SaleItem[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) {
    if (item.isBundle && item.bundleItems) {
      for (const bi of item.bundleItems) {
        const key = reservedKey(bi.productId, bi.variantSize ?? "", bi.variantColor ?? "");
        map.set(key, (map.get(key) ?? 0) + bi.quantity * item.quantity);
      }
    } else {
      const key = reservedKey(item.productId, item.variant.size, item.variant.color);
      map.set(key, (map.get(key) ?? 0) + item.quantity);
    }
  }
  return map;
}

/**
 * How high a cart line's quantity may go: real stock minus what every OTHER
 * line already claims (bundles count their pieces). Without a ceiling the
 * cart let a seller go past what the sale would accept, and paying failed.
 */
export function maxCartQty(item: SaleItem, items: SaleItem[], products: Product[]): number {
  const reserved = computeReserved(items);
  if (item.isBundle && item.bundleItems) {
    let max = Infinity;
    for (const bi of item.bundleItems) {
      const p = products.find((x) => x.id === bi.productId);
      const v = p?.variants.find((vv) => vv.size === (bi.variantSize ?? "") && vv.color === (bi.variantColor ?? ""));
      const key = reservedKey(bi.productId, bi.variantSize ?? "", bi.variantColor ?? "");
      const byOthers = (reserved.get(key) ?? 0) - bi.quantity * item.quantity;
      max = Math.min(max, Math.floor(((v?.stock ?? 0) - byOthers) / bi.quantity));
    }
    return Number.isFinite(max) ? Math.max(0, max) : 0;
  }
  const p = products.find((x) => x.id === item.productId);
  const v = p?.variants.find((vv) => vv.size === item.variant.size && vv.color === item.variant.color);
  const key = reservedKey(item.productId, item.variant.size, item.variant.color);
  const byOthers = (reserved.get(key) ?? 0) - item.quantity;
  return Math.max(0, (v?.stock ?? 0) - byOthers);
}
