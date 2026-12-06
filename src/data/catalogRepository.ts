import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase";
import type { Product, ProductVariant } from "./types";
import { ensureCategory } from "./categoryRepository";
import { catalogKeyOf, groupCatalog, isLive, syncVariants, variantKey, type CatalogItem } from "../utils/catalog";

// The all-shops product list — see utils/catalog.ts for how it's kept.

const productRef = (shopId: string, id: string) => doc(db, "shops", shopId, "products", id);

/** Every product of these shops, removed ones included, grouped as the same product. */
export async function getAllShopsCatalog(shopIds: string[]): Promise<CatalogItem[]> {
  const lists = await Promise.all(
    shopIds.map(async (shopId) => {
      const snap = await getDocs(query(collection(db, "shops", shopId, "products"), orderBy("name")));
      return snap.docs.map((d) => ({ shopId, product: { id: d.id, ...d.data() } as Product }));
    }),
  );
  return groupCatalog(lists.flat());
}

export interface AddToShopInput {
  price: number;
  costPrice?: number;
  /** Starting stock per size/colour (variantKey) — everything else is copied. */
  stock: Record<string, number>;
}

/**
 * Puts a product from the all-shops list on sale in `shopId`: name, photo,
 * category and sizes/colours copied, prices as given (they start at the
 * creating shop's), stock as typed. A copy this shop removed earlier comes
 * back; otherwise a new one is made under the shared id, linked both ways so
 * transfers between the shops go straight to it.
 */
export async function addToShop(shopId: string, item: CatalogItem, input: AddToShopInput): Promise<Product> {
  const c = item.canonical;
  await ensureCategory(shopId, c.category).catch(() => { /* the product still works without it */ });

  const here = item.members.find((m) => m.shopId === shopId);
  // other shops' copies, live first — the link goes to the one on sale
  const others = item.members
    .filter((m) => m.shopId !== shopId)
    .sort((a, b) => Number(isLive(b)) - Number(isLive(a)));
  const links: Record<string, string> = {};
  for (const m of others) if (!links[m.shopId]) links[m.shopId] = m.product.id;

  const id = here?.product.id ?? item.key;
  const variants: ProductVariant[] = item.variants.map((v) => {
    const own = here?.product.variants.find((x) => variantKey(x) === variantKey(v));
    const minStock = own?.minStock ?? v.minStock;
    return {
      size: v.size,
      color: v.color,
      stock: Math.max(0, Math.floor(input.stock[variantKey(v)] ?? 0)),
      ...(minStock != null ? { minStock } : {}),
    };
  });
  const linkedProducts = { ...(here?.product.linkedProducts ?? {}), ...links };

  const batch = writeBatch(db);
  if (here) {
    batch.update(productRef(shopId, id), {
      name: c.name,
      category: c.category ?? deleteField(),
      photoUrl: c.photoUrl ?? deleteField(),
      price: input.price,
      costPrice: input.costPrice ?? deleteField(),
      variants,
      catalogId: item.key,
      linkedProducts,
      archived: deleteField(),
    });
  } else {
    batch.set(productRef(shopId, id), {
      name: c.name,
      ...(c.category ? { category: c.category } : {}),
      ...(c.photoUrl ? { photoUrl: c.photoUrl } : {}),
      price: input.price,
      ...(input.costPrice != null ? { costPrice: input.costPrice } : {}),
      variants,
      ...(c.canBeGift ? { canBeGift: true } : {}),
      catalogId: item.key,
      importedFrom: item.origin.shopId,
      linkedProducts,
    });
  }
  for (const m of others) {
    batch.update(productRef(m.shopId, m.product.id), { catalogId: item.key, [`linkedProducts.${shopId}`]: id });
  }
  await batch.commit();

  const base = here?.product ?? ({ id } as Product);
  return {
    ...base,
    id,
    name: c.name,
    category: c.category,
    photoUrl: c.photoUrl,
    price: input.price,
    costPrice: input.costPrice,
    variants,
    canBeGift: here ? base.canBeGift : c.canBeGift,
    catalogId: item.key,
    importedFrom: here ? base.importedFrom : item.origin.shopId,
    linkedProducts,
    archived: undefined,
  };
}

/**
 * Takes a product off this shop only: its stock goes to 0 and it's hidden,
 * but it stays in the all-shops list (other shops keep theirs).
 */
export async function removeFromShop(shopId: string, productId: string): Promise<void> {
  const ref = productRef(shopId, productId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const variants = ((snap.data().variants ?? []) as ProductVariant[]).map((v) => ({ ...v, stock: 0 }));
    tx.update(ref, { archived: true, variants });
  });
}

/** Deletes the product from every shop (and so from the all-shops list). */
export async function deleteEverywhere(item: CatalogItem): Promise<void> {
  const batch = writeBatch(db);
  for (const m of item.members) batch.delete(productRef(m.shopId, m.product.id));
  await batch.commit();
}

/** This product's copy in another shop, if it has one. */
async function findCopy(shopId: string, product: Product): Promise<string | null> {
  const linked = product.linkedProducts?.[shopId];
  if (linked) return linked;
  const key = catalogKeyOf(product);
  if ((await getDoc(productRef(shopId, key))).exists()) return key;
  const q = await getDocs(query(collection(db, "shops", shopId, "products"), where("catalogId", "==", key), limit(1)));
  return q.empty ? null : q.docs[0].id;
}

export interface SyncResult {
  /** Shops whose copy was updated. */
  updated: string[];
  /** Shops that couldn't be updated (no access there, offline…). */
  failed: string[];
  /** Sizes/colours taken out here but still holding stock in another shop — kept there. */
  kept: { shopId: string; variants: ProductVariant[] }[];
}

/**
 * After a product was edited in one shop: its name, category, photo and
 * sizes/colours follow in the other shops' copies. Prices and stock stay
 * each shop's own.
 */
export async function syncProductEdit(
  shopId: string,
  edited: Product,
  after: Pick<Product, "name" | "category" | "photoUrl" | "variants">,
  otherShopIds: string[],
): Promise<SyncResult> {
  const result: SyncResult = { updated: [], failed: [], kept: [] };
  // its sharing as saved now — another shop may have added it since this page loaded
  const fresh = (await getDoc(productRef(shopId, edited.id))).data() as Partial<Product> | undefined;
  const before: Product = { ...edited, catalogId: fresh?.catalogId ?? edited.catalogId, linkedProducts: fresh?.linkedProducts ?? edited.linkedProducts };
  // never shared: no copy anywhere to update
  if (!before.catalogId && !Object.keys(before.linkedProducts ?? {}).length) return result;

  await Promise.all(
    otherShopIds.map(async (shopId) => {
      try {
        const id = await findCopy(shopId, before);
        if (!id) return;
        await ensureCategory(shopId, after.category).catch(() => { /* not fatal */ });
        const ref = productRef(shopId, id);
        const kept = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return null;
          const sync = syncVariants(before.variants, after.variants, (snap.data().variants ?? []) as ProductVariant[]);
          tx.update(ref, {
            name: after.name,
            category: after.category || deleteField(),
            photoUrl: after.photoUrl || deleteField(),
            variants: sync.variants,
          });
          return sync.kept;
        });
        if (kept === null) return;
        result.updated.push(shopId);
        if (kept.length) result.kept.push({ shopId, variants: kept });
      } catch {
        result.failed.push(shopId);
      }
    }),
  );
  return result;
}
