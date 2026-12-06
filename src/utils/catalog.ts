import type { Product, ProductVariant } from "../data/types";

/**
 * The all-shops product list ("ຕັ້ງຄ່າສິນຄ້າ"), for owners of 2+ shops.
 *
 * There's no separate catalog collection: the same product in several shops
 * is one doc per shop sharing a `catalogId` (an imported copy also takes the
 * same doc id). A product removed from a shop stays there `archived`, so the
 * all-shops list still has it after every shop removed it. Older products
 * linked by hand for transfers (`linkedProducts`) count as the same product.
 */

export interface ShopProduct {
  shopId: string;
  product: Product;
}

export interface CatalogItem {
  /** The id every shop's copy shares. */
  key: string;
  /** Every copy, archived ones included. */
  members: ShopProduct[];
  /** Name / photo / category / sizes+colours — the same in every shop. */
  canonical: Product;
  /** The shop that created it — new copies start at its prices. */
  origin: ShopProduct;
  /** Every size/colour any copy has, in the canonical order. */
  variants: ProductVariant[];
}

export const catalogKeyOf = (p: Product): string => p.catalogId ?? p.id;
export const variantKey = (v: Pick<ProductVariant, "size" | "color">): string => `${v.size}|${v.color}`;

/** Is it (still) on sale in this shop? */
export const isLive = (m: ShopProduct): boolean => !m.product.archived;

export function liveIn(item: CatalogItem, shopId: string): ShopProduct | undefined {
  return item.members.find((m) => m.shopId === shopId && isLive(m));
}

/** Groups every shop's products into catalog items. */
export function groupCatalog(entries: ShopProduct[]): CatalogItem[] {
  // union-find over "same product": a shared catalog key, or a transfer link
  const parent = entries.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byKey = new Map<string, number>();
  const byDoc = new Map<string, number>();
  entries.forEach((e, i) => {
    byDoc.set(`${e.shopId}/${e.product.id}`, i);
    const k = catalogKeyOf(e.product);
    const seen = byKey.get(k);
    if (seen === undefined) byKey.set(k, i);
    else join(seen, i);
  });
  entries.forEach((e, i) => {
    for (const [otherShop, otherId] of Object.entries(e.product.linkedProducts ?? {})) {
      const j = byDoc.get(`${otherShop}/${otherId}`);
      if (j !== undefined) join(i, j);
    }
  });

  const groups = new Map<number, ShopProduct[]>();
  entries.forEach((e, i) => {
    const r = find(i);
    const list = groups.get(r) ?? [];
    list.push(e);
    groups.set(r, list);
  });

  const items: CatalogItem[] = [];
  for (const members of groups.values()) {
    const ids = members.map((m) => m.product.catalogId).filter((x): x is string => !!x).sort();
    const key = ids[0] ?? members.map((m) => m.product.id).sort()[0];
    const live = members.filter(isLive);
    const created = members.filter((m) => !m.product.importedFrom);
    const origin = created.find(isLive) ?? created[0] ?? live[0] ?? members[0];
    const canonical = (isLive(origin) ? origin : live[0] ?? origin).product;
    items.push({ key, members, canonical, origin, variants: unionVariants(canonical, members) });
  }
  return items.sort((a, b) => a.canonical.name.localeCompare(b.canonical.name));
}

function unionVariants(canonical: Product, members: ShopProduct[]): ProductVariant[] {
  const out: ProductVariant[] = [];
  const seen = new Set<string>();
  const add = (v: ProductVariant) => {
    const k = variantKey(v);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ size: v.size, color: v.color, stock: 0, ...(v.minStock != null ? { minStock: v.minStock } : {}) });
  };
  canonical.variants.forEach(add);
  members.filter(isLive).forEach((m) => m.product.variants.forEach(add));
  return out;
}

export interface VariantSync {
  variants: ProductVariant[];
  /** Taken out of the edited shop but still holding stock here — so kept here. */
  kept: ProductVariant[];
}

/**
 * Another shop's sizes/colours after one shop edited its list `before` → `after`.
 * Its own stock and alert levels stay; new sizes/colours arrive with stock 0;
 * removed ones go only where they're empty. Sizes/colours only this shop has
 * (not in `before`) are left alone.
 */
export function syncVariants(before: ProductVariant[], after: ProductVariant[], member: ProductVariant[]): VariantSync {
  const mine = new Map(member.map((v) => [variantKey(v), v]));
  const inAfter = new Set(after.map(variantKey));
  const inBefore = new Set(before.map(variantKey));

  const variants: ProductVariant[] = after.map((v) => {
    const own = mine.get(variantKey(v));
    return own
      ? { ...own }
      : { size: v.size, color: v.color, stock: 0, ...(v.minStock != null ? { minStock: v.minStock } : {}) };
  });
  const kept: ProductVariant[] = [];
  for (const v of member) {
    const k = variantKey(v);
    if (inAfter.has(k)) continue;
    if (inBefore.has(k)) {
      if (v.stock > 0) {
        kept.push(v);
        variants.push({ ...v });
      }
    } else {
      variants.push({ ...v });
    }
  }
  return { variants, kept };
}
