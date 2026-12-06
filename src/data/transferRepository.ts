import {
  collection, getDocs, orderBy, query, Timestamp, where, runTransaction, doc, getDoc, limit,
  type DocumentData, type DocumentReference, type DocumentSnapshot,
} from "firebase/firestore";
import { db } from "../firebase";
import type { Product, ProductVariant } from "./types";

/** Stock only moves into the same product, already on sale at the other shop. */
export class NotInDestError extends Error {
  constructor() {
    super("ຮ້ານປາຍທາງຍັງບໍ່ມີສິນຄ້ານີ້ — ເພີ່ມສິນຄ້ານີ້ໃສ່ຮ້ານນັ້ນກ່ອນ ຈຶ່ງຍ້າຍໄດ້");
    this.name = "NotInDestError";
  }
}

export interface DestCopy {
  id: string;
  /** Taken off sale there — counts as not there until it's added back. */
  archived: boolean;
}

/**
 * The same product at `destShopId`: its link, or its copy under the shared
 * catalog id (utils/catalog.ts) — never a guess from the name. Read from the
 * source product as saved NOW: the page's copy may predate another shop
 * adding it. A copy on sale wins over one taken off sale; null: none at all.
 */
export async function findDestCopy(sourceShopId: string, productId: string, destShopId: string): Promise<DestCopy | null> {
  const saved = (await getDoc(doc(db, "shops", sourceShopId, "products", productId))).data() as Partial<Product> | undefined;
  if (!saved) throw new Error("Product not found");
  const catalogKey = saved.catalogId ?? productId;
  const destCol = collection(db, "shops", destShopId, "products");

  const found: DestCopy[] = [];
  const consider = (id: string, data: DocumentData | undefined) => {
    if (data && !found.some((f) => f.id === id)) found.push({ id, archived: !!data.archived });
  };
  const linked = saved.linkedProducts?.[destShopId];
  if (linked) consider(linked, (await getDoc(doc(destCol, linked))).data());
  if (!found.some((f) => !f.archived)) consider(catalogKey, (await getDoc(doc(destCol, catalogKey))).data());
  if (!found.some((f) => !f.archived)) {
    const copies = await getDocs(query(destCol, where("catalogId", "==", catalogKey), limit(5)));
    copies.docs.forEach((d) => consider(d.id, d.data()));
  }
  return found.find((f) => !f.archived) ?? found[0] ?? null;
}

export interface TransferRecord {
  id: string;
  productId: string;
  productName: string;
  variantSize: string;
  variantColor: string;
  quantity: number;
  costPrice: number;
  note?: string;
  createdAt: Date;
  /** Present only on cross-shop transfers (see processCrossShopTransfer); absent on same-shop-only logs. */
  direction?: "in" | "out";
  otherShopId?: string;
  otherShopName?: string;
  /** The counterpart log doc's id at `otherShopId` (cross-shop transfers only). Lets either
   *  half find and delete the other directly by id, no query needed. */
  pairTransferId?: string;
}

export async function getTransfersByDateRange(
  shopId: string,
  from: Date,
  to: Date,
): Promise<TransferRecord[]> {
  const start = new Date(from);
  start.setHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setHours(23, 59, 59, 999);
  const snap = await getDocs(
    query(
      collection(db, "shops", shopId, "transfers"),
      where("createdAt", ">=", Timestamp.fromDate(start)),
      where("createdAt", "<=", Timestamp.fromDate(end)),
      orderBy("createdAt", "desc"),
    ),
  );
  return snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<TransferRecord, "id" | "createdAt">),
    createdAt: (d.data().createdAt as Timestamp).toDate(),
  }));
}

/**
 * Deletes a transfer log and reverses the stock it recorded. A plain/"out" log recorded stock
 * being removed, so reversing it adds the stock back; an "in" log (the destination-side half of
 * a cross-shop transfer) recorded stock being added, so reversing it removes it instead.
 *
 * When the record carries pairing info (`otherShopId` + `pairTransferId`, written by
 * processCrossShopTransfer), the counterpart log at the other shop is reversed and deleted in
 * the SAME transaction, so a cross-shop pair can never be left half-deleted with stock wrong on
 * one side. A same-shop-only log (processAtomicTransfer), or a legacy cross-shop log written
 * before pairing existed, has no pairing info and takes the original single-shop path unchanged.
 */
export async function deleteTransfer(shopId: string, record: TransferRecord): Promise<void> {
  const productRef = doc(db, "shops", shopId, "products", record.productId);
  const logRef = doc(db, "shops", shopId, "transfers", record.id);

  if (!record.otherShopId || !record.pairTransferId) {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(productRef);
      if (snap.exists()) {
        const variants: ProductVariant[] = [...(snap.data().variants ?? [])];
        const idx = variants.findIndex(
          (v) => v.size === record.variantSize && v.color === record.variantColor
        );
        if (idx !== -1) {
          const delta = record.direction === "in" ? -record.quantity : record.quantity;
          variants[idx] = { ...variants[idx], stock: Math.max(0, variants[idx].stock + delta) };
          tx.update(productRef, { variants });
        }
      }
      tx.delete(logRef);
    });
    return;
  }

  const otherShopId = record.otherShopId;
  const otherLogRef = doc(db, "shops", otherShopId, "transfers", record.pairTransferId);

  await runTransaction(db, async (tx) => {
    // Firestore transactions require ALL reads before any writes, so every tx.get() —
    // including the conditional other-shop product read — happens up front.
    const snap = await tx.get(productRef);
    const otherLogSnap = await tx.get(otherLogRef);

    let otherProductRef: DocumentReference<DocumentData> | null = null;
    let otherProductSnap: DocumentSnapshot<DocumentData> | null = null;
    let otherData: Omit<TransferRecord, "id" | "createdAt"> | null = null;
    if (otherLogSnap.exists()) {
      otherData = otherLogSnap.data() as Omit<TransferRecord, "id" | "createdAt">;
      otherProductRef = doc(db, "shops", otherShopId, "products", otherData.productId);
      otherProductSnap = await tx.get(otherProductRef);
    }

    if (snap.exists()) {
      const variants: ProductVariant[] = [...(snap.data().variants ?? [])];
      const idx = variants.findIndex(
        (v) => v.size === record.variantSize && v.color === record.variantColor
      );
      if (idx !== -1) {
        const delta = record.direction === "in" ? -record.quantity : record.quantity;
        variants[idx] = { ...variants[idx], stock: Math.max(0, variants[idx].stock + delta) };
        tx.update(productRef, { variants });
      }
    }
    tx.delete(logRef);

    // Paired log doc may already be gone (deleted some other way) — degrade gracefully and
    // keep just this side's reversal/delete above rather than failing the whole deletion.
    if (otherData && otherProductRef) {
      if (otherProductSnap!.exists()) {
        const otherVariants: ProductVariant[] = [...(otherProductSnap!.data()!.variants ?? [])];
        const oIdx = otherVariants.findIndex(
          (v) => v.size === otherData!.variantSize && v.color === otherData!.variantColor
        );
        if (oIdx !== -1) {
          const otherDelta = otherData.direction === "in" ? -otherData.quantity : otherData.quantity;
          otherVariants[oIdx] = {
            ...otherVariants[oIdx],
            stock: Math.max(0, otherVariants[oIdx].stock + otherDelta),
          };
          tx.update(otherProductRef, { variants: otherVariants });
        }
      }
      tx.delete(otherLogRef);
    }
  });
}

export async function processAtomicTransfer(
  shopId: string,
  product: Product,
  variantQtys: { size: string; color: string; qty: number; costPrice: number }[],
  note?: string,
): Promise<void> {
  const productRef = doc(db, "shops", shopId, "products", product.id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(productRef);
    if (!snap.exists()) throw new Error("Product not found");
    const variants: any[] = [...(snap.data().variants ?? [])];

    const logsToWrite: { ref: any; data: any }[] = [];

    for (const { size, color, qty, costPrice } of variantQtys) {
      if (qty <= 0) continue;
      const idx = variants.findIndex((v) => v.size === size && v.color === color);
      if (idx === -1) continue;
      const current: number = variants[idx].stock;
      if (qty > current) throw new Error(`INSUFFICIENT_STOCK:${current}`);
      variants[idx] = { ...variants[idx], stock: current - qty };

      const logRef = doc(collection(db, "shops", shopId, "transfers"));
      logsToWrite.push({
        ref: logRef,
        data: {
          productId: product.id,
          productName: product.name,
          variantSize: size,
          variantColor: color,
          quantity: qty,
          costPrice,
          ...(note ? { note } : {}),
          createdAt: Timestamp.now(),
        },
      });
    }

    tx.update(productRef, { variants });
    for (const { ref, data } of logsToWrite) {
      tx.set(ref, data);
    }
  });
}

/**
 * Moves stock from `product` at `sourceShopId` into the SAME product at `destShopId` (same
 * owner, different shop — see findDestCopy) in one transaction: decrement source, then at the
 * destination increment the matching size+color variant, or append it if that copy lacks it.
 * Nothing is ever created: if the other shop doesn't have the product on sale, NotInDestError —
 * it's added there first (ReturnForm offers that, as ຕັ້ງຄ່າສິນຄ້າ does).
 * Logs a tagged entry on both shops so the move is auditable via TransferHistory on either side.
 */
export async function processCrossShopTransfer(
  sourceShopId: string,
  destShopId: string,
  destShopName: string,
  sourceShopName: string,
  product: Product,
  variantQtys: { size: string; color: string; qty: number; costPrice: number }[],
  note?: string,
): Promise<void> {
  const sourceProductRef = doc(db, "shops", sourceShopId, "products", product.id);
  const copy = await findDestCopy(sourceShopId, product.id, destShopId);
  if (!copy || copy.archived) throw new NotInDestError();
  const destProductId = copy.id;
  const destProductRef = doc(db, "shops", destShopId, "products", destProductId);

  await runTransaction(db, async (tx) => {
    const sourceSnap = await tx.get(sourceProductRef);
    if (!sourceSnap.exists()) throw new Error("Product not found");
    const sourceVariants: any[] = [...(sourceSnap.data().variants ?? [])];
    const savedLinks = (sourceSnap.data().linkedProducts ?? {}) as Record<string, string>;

    // still there, still on sale (it may have been deleted from that shop meanwhile)
    const destSnap = await tx.get(destProductRef);
    if (!destSnap.exists() || destSnap.data().archived) throw new NotInDestError();
    const destVariants: any[] = [...(destSnap.data().variants ?? [])];

    // Only variants that actually exist (and were decremented) in the source product's
    // CURRENT server-side data go on to touch the destination or get logged — otherwise a
    // variant that was renamed/removed server-side between page load and confirm (stale
    // `variantQtys` from the caller) would silently create phantom stock at the destination
    // with an "out" log at the source that never actually happened.
    const appliedQtys: typeof variantQtys = [];
    for (const entry of variantQtys) {
      const { size, color, qty } = entry;
      if (qty <= 0) continue;
      const idx = sourceVariants.findIndex((v) => v.size === size && v.color === color);
      if (idx === -1) continue;
      const current: number = sourceVariants[idx].stock;
      if (qty > current) throw new Error(`INSUFFICIENT_STOCK:${current}`);
      sourceVariants[idx] = { ...sourceVariants[idx], stock: current - qty };
      appliedQtys.push(entry);
    }

    const sourceLogsToWrite: { ref: any; data: any }[] = [];
    const destLogsToWrite: { ref: any; data: any }[] = [];

    for (const { size, color, qty, costPrice } of appliedQtys) {
      if (qty <= 0) continue;

      const dIdx = destVariants.findIndex((v) => v.size === size && v.color === color);
      if (dIdx === -1) {
        destVariants.push({ size, color, stock: qty });
      } else {
        destVariants[dIdx] = { ...destVariants[dIdx], stock: destVariants[dIdx].stock + qty };
      }

      const sourceLogRef = doc(collection(db, "shops", sourceShopId, "transfers"));
      const destLogRef = doc(collection(db, "shops", destShopId, "transfers"));

      sourceLogsToWrite.push({
        ref: sourceLogRef,
        data: {
          productId: product.id,
          productName: product.name,
          variantSize: size,
          variantColor: color,
          quantity: qty,
          costPrice,
          ...(note ? { note } : {}),
          createdAt: Timestamp.now(),
          direction: "out",
          otherShopId: destShopId,
          otherShopName: destShopName,
          pairTransferId: destLogRef.id,
        },
      });

      destLogsToWrite.push({
        ref: destLogRef,
        data: {
          productId: destProductId,
          productName: product.name,
          variantSize: size,
          variantColor: color,
          quantity: qty,
          costPrice,
          ...(note ? { note } : {}),
          createdAt: Timestamp.now(),
          direction: "in",
          otherShopId: sourceShopId,
          otherShopName: sourceShopName,
          pairTransferId: sourceLogRef.id,
        },
      });
    }

    const sourceUpdate: Record<string, unknown> = { variants: sourceVariants };
    if (savedLinks[destShopId] !== destProductId) {
      // found through the shared catalog id: link it so the next transfer goes straight there
      sourceUpdate[`linkedProducts.${destShopId}`] = destProductId;
    }
    tx.update(sourceProductRef, sourceUpdate);
    if (appliedQtys.length > 0) tx.update(destProductRef, { variants: destVariants });

    for (const { ref, data } of sourceLogsToWrite) tx.set(ref, data);
    for (const { ref, data } of destLogsToWrite) tx.set(ref, data);
  });
}
