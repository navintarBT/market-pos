import { useState, useCallback, useEffect, useRef } from "react";
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonGrid,
  IonRow,
  IonCol,
  IonRefresher,
  IonRefresherContent,
  IonBadge,
  IonButton,
  IonIcon,
  IonSpinner,
  IonModal,
  IonFooter,
  IonButtons,
  useIonViewWillEnter,
} from "@ionic/react";
import { cartOutline, checkmarkOutline, addOutline, removeOutline } from "ionicons/icons";
import { IonMenuButton } from "@ionic/react";
import { fmtK } from "../utils/format";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { getProducts } from "../data/productRepository";
import { getBundles } from "../data/bundleRepository";
import VariantPicker from "../components/VariantPicker";
import RestockModal from "../components/RestockModal";
import CartSheet from "../components/CartSheet";
import CartLine from "../components/CartLine";
import FoldingLines from "../components/FoldingLines";
import CheckoutModal from "../components/CheckoutModal";
import ShopHeaderTag from "../components/ShopHeaderTag";
import EmptyState from "../components/EmptyState";
import { reservedKey, computeReserved, maxCartQty } from "../utils/stock";
import type { Bundle, BundleItem, Product, ProductVariant, SaleItem } from "../data/types";

const Sell: React.FC = () => {
  const { shopId, permissions } = useAuth();
  // Restock from right here (sold out mid-sale) — for whoever may manage products.
  const canRestock = permissions.canManageProducts;
  const [restockFor, setRestockFor] = useState<Product | null>(null);
  /** After restocking, carry on with that product's size/colour picker. */
  const pickAfterRestock = useRef(false);
  const { items, count, total, addItem: addCartItem, setQty, setPrice, removeItem, itemKey } = useCart();
  /** The cart line added last — the one kept in view when the cart's list folds. */
  const [lastKey, setLastKey] = useState<string | null>(null);
  function addItem(item: SaleItem) {
    addCartItem(item);
    setLastKey(itemKey(item));
  }
  const [products, setProducts] = useState<Product[]>([]);
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"products" | "bundles">("products");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [pickerProduct, setPickerProduct] = useState<Product | null>(null);
  const [bundlePickerTarget, setBundlePickerTarget] = useState<Bundle | null>(null);
  const [chosenVariants, setChosenVariants] = useState<Record<number, ProductVariant>>({});
  const [bundleQty, setBundleQty] = useState(1);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  /** The tile just tapped into the cart — a brief press so the tap is felt. */
  const [bumped, setBumped] = useState<string | null>(null);
  const bumpTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const load = useCallback(async () => {
    if (!shopId) return;
    setLoading(true);
    try {
      const [prods, bunds] = await Promise.all([
        getProducts(shopId),
        getBundles(shopId).catch(() => [] as Bundle[]),
      ]);
      setProducts(prods);
      setBundles(bunds);
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useIonViewWillEnter(() => { load(); }, [load]);
  useEffect(() => { load(); }, [load]);

  async function handleRefresh(e: CustomEvent) {
    await load();
    (e.target as HTMLIonRefresherElement).complete();
  }

  // Stock already sitting in the cart (as a plain item or inside a bundle)
  // isn't sold yet, but it's spoken for — subtract it from what's shown as
  // available so selling several bundles/products in one visit doesn't let
  // the seller add more than what's actually left.
  const reserved = computeReserved(items);
  const effectiveOf = (p: Product): Product => ({
    ...p,
    variants: p.variants.map((v) => {
      const inCart = reserved.get(reservedKey(p.id, v.size, v.color)) ?? 0;
      return inCart > 0 ? { ...v, stock: Math.max(0, v.stock - inCart) } : v;
    }),
  });
  const productsEffective = products.map(effectiveOf);

  /** The restock window gets the real stock (not minus the cart) — it sets actual counts. */
  function openRestock(productId: string, thenPick: boolean) {
    const real = products.find((x) => x.id === productId);
    if (!real) return;
    pickAfterRestock.current = thenPick;
    setRestockFor(real);
  }

  function onRestocked(updated: Product) {
    setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    const shown = effectiveOf(updated);
    if (pickerProduct?.id === updated.id) setPickerProduct(shown);
    else if (pickAfterRestock.current) {
      if (shown.variants.length === 1) {
        // one size/colour: restocked from its tile -> straight into the cart
        if (shown.variants[0].stock > 0) addSingle(shown);
      } else {
        // let the restock sheet finish closing first
        setTimeout(() => setPickerProduct(shown), 350);
      }
    }
    pickAfterRestock.current = false;
  }

  const categories = [...new Set(products.map((p) => p.category).filter(Boolean) as string[])];
  const filtered = activeCategory === "all"
    ? productsEffective
    : productsEffective.filter((p) => p.category === activeCategory);

  function handleAddToCart(items: { variant: ProductVariant; quantity: number; unitPrice: number }[]) {
    if (!pickerProduct) return;
    items.forEach(({ variant, quantity, unitPrice }) => {
      addItem({
        productId: pickerProduct.id,
        productName: pickerProduct.name,
        variant,
        quantity,
        originalPrice: pickerProduct.price,
        unitPrice,
        costPrice: pickerProduct.costPrice,
      });
    });
  }

  /**
   * A product with a single size/colour: one tap = one more in the cart, no
   * picker (the cart line has +/− and the price for anything else).
   */
  function addSingle(p: Product) {
    const variant = p.variants[0];
    if (!variant || variant.stock <= 0) return;
    addItem({
      productId: p.id,
      productName: p.name,
      variant,
      quantity: 1,
      originalPrice: p.price,
      unitPrice: p.price,
      costPrice: p.costPrice,
    });
    navigator.vibrate?.(15);
    setBumped(p.id);
    clearTimeout(bumpTimer.current);
    bumpTimer.current = setTimeout(() => setBumped(null), 180);
  }

  function openBundlePicker(bundle: Bundle) {
    setBundlePickerTarget(bundle);
    setChosenVariants({});
    setBundleQty(1);
  }

  function confirmBundleToCart() {
    if (!bundlePickerTarget) return;
    const bundleItemsWithVariants: BundleItem[] = bundlePickerTarget.items.map((item, idx) => {
      const p = productsEffective.find((x) => x.id === item.productId);
      const auto = p?.variants.length === 1 ? p.variants[0] : null;
      const chosen = auto ?? chosenVariants[idx];
      return { ...item, variantSize: chosen?.size ?? "", variantColor: chosen?.color ?? "" };
    });
    const costPrice = bundleItemsWithVariants.reduce((s, i) => s + (i.costPrice ?? 0) * i.quantity, 0);
    // Fingerprint the chosen sub-variants into the cart's itemKey so two adds of the
    // same bundle with DIFFERENT variant picks (e.g. size S then size L) get separate
    // cart lines instead of merging into one quantity and silently dropping a pick.
    const variantFingerprint = bundleItemsWithVariants
      .map((bi) => `${bi.productId}:${bi.variantSize ?? ""}:${bi.variantColor ?? ""}`)
      .join("|");
    addItem({
      productId: bundlePickerTarget.id,
      productName: bundlePickerTarget.name,
      variant: { size: "__bundle__", color: variantFingerprint, stock: 99 },
      quantity: bundleQty,
      originalPrice: bundlePickerTarget.price,
      unitPrice: bundlePickerTarget.price,
      costPrice: costPrice > 0 ? costPrice : undefined,
      isBundle: true,
      bundleItems: bundleItemsWithVariants,
    });
    setBundlePickerTarget(null);
  }

  function isBundleAvailable(bundle: Bundle): boolean {
    for (const bi of bundle.items) {
      const p = productsEffective.find((x) => x.id === bi.productId);
      if (!p) return false;
      const hasStock = p.variants.some((v) => v.stock >= bi.quantity);
      if (!hasStock) return false;
    }
    return true;
  }

  const allVariantsChosen = bundlePickerTarget !== null &&
    bundlePickerTarget.items.every((item, idx) => {
      const p = productsEffective.find((x) => x.id === item.productId);
      if (!p) return false;
      if (p.variants.length === 1) return true;
      return !!chosenVariants[idx];
    });

  // Most units of this bundle configuration buildable from what's left in
  // stock right now (after subtracting what's already reserved in the cart).
  function computeMaxBundleQty(): number {
    if (!bundlePickerTarget) return 0;
    let max = Infinity;
    bundlePickerTarget.items.forEach((item, idx) => {
      const p = productsEffective.find((x) => x.id === item.productId);
      const autoVariant = p?.variants.length === 1 ? p.variants[0] : null;
      const chosen = autoVariant ?? chosenVariants[idx] ?? null;
      const stock = chosen?.stock ?? 0;
      max = Math.min(max, Math.floor(stock / item.quantity));
    });
    return Number.isFinite(max) ? Math.max(0, max) : 0;
  }
  const maxBundleQty = computeMaxBundleQty();

  useEffect(() => {
    setBundleQty((q) => Math.min(Math.max(q, 1), Math.max(maxBundleQty, 1)));
  }, [maxBundleQty]);

  /** Removing a line takes its gifts with it — else they'd linger unseen in the total. */
  function removeLine(key: string) {
    for (const it of items) if (it.giftForKey === key) removeItem(itemKey(it));
    removeItem(key);
  }

  function openCheckout() {
    setCartOpen(false);
    setTimeout(() => setCheckoutOpen(true), 300);
  }

  // The bundle picker's "ເພີ່ມໃສ່ກະຕ່າ" confirm button sits in the modal's
  // footer, right at the bottom of the screen — the same screen position the
  // cart footer (and its pay button) appears in the instant the item lands (count 0→1).
  // If the tap that confirms the add is followed by any stray/duplicate
  // touch event while the modal is still mid-close-animation, it can land on
  // the bar underneath and pop the cart open before its own re-render has
  // settled, which looked like "an empty cart flashes up". Give the bar a
  // brief grace period after it first appears before it's actually tappable.
  const [cartBarReady, setCartBarReady] = useState(true);
  const prevCountRef = useRef(count);
  useEffect(() => {
    if (count > 0 && prevCountRef.current === 0) {
      setCartBarReady(false);
      const t = setTimeout(() => setCartBarReady(true), 400);
      prevCountRef.current = count;
      return () => clearTimeout(t);
    }
    prevCountRef.current = count;
  }, [count]);

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="has-shop-tag">
          <div slot="start"><ShopHeaderTag /></div>
          <IonTitle style={{ fontWeight: 700 }}>ຂາຍ</IonTitle>
          <div slot="end" style={{ paddingRight: 8, display: "flex", alignItems: "center", gap: 4 }}>
            <IonButton fill="clear" onClick={() => setCartOpen(true)}
              style={{ minHeight: 44, minWidth: 44, "--color": "#ffffff", position: "relative" }}>
              <IonIcon slot="icon-only" icon={cartOutline} style={{ fontSize: 26 }} />
              {count > 0 && (
                <IonBadge color="danger" style={{
                  position: "absolute", top: 4, right: 2,
                  fontSize: "0.65rem", minWidth: 18, height: 18,
                  borderRadius: 9, padding: "0 4px",
                }}>
                  {count}
                </IonBadge>
              )}
            </IonButton>
            <IonMenuButton autoHide={false} style={{ "--color": "#ffffff" }} />
          </div>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <IonRefresher slot="fixed" onIonRefresh={handleRefresh}>
          <IonRefresherContent />
        </IonRefresher>

        {/* Tabs + categories stay pinned to the top while the grid scrolls under them. */}
        <div style={{
          position: "sticky", top: 0, zIndex: 5,
          background: "var(--ion-background-color)",
          boxShadow: "0 6px 8px -8px rgba(0,0,0,0.25)",
        }}>
        {/* Tab: ສິນຄ້າ / ຊຸດ */}
        <div style={{ display: "flex", padding: "10px 12px 4px", gap: 8 }}>
          {(["products", "bundles"] as const).map((tab) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                style={{
                  padding: "7px 22px", borderRadius: 24, fontWeight: 700, fontSize: "0.85rem",
                  cursor: "pointer", transition: "all 0.15s",
                  border: `1.5px solid ${active ? "var(--ion-color-primary)" : "var(--ion-color-step-150, var(--app-border))"}`,
                  background: active ? "var(--ion-color-primary)" : "var(--ion-item-background, #ffffff)",
                  color: active ? "#ffffff" : "var(--ion-text-color, var(--app-text-secondary))",
                  boxShadow: active ? "0 2px 8px rgba(224,123,57,0.3)" : "none",
                }}
              >
                {tab === "products" ? "ສິນຄ້າ" : "🎁 ຊຸດ"}
              </button>
            );
          })}
        </div>

        {/* Category filter — products tab only */}
        {activeTab === "products" && !loading && categories.length > 0 && (
          <div style={{
            display: "flex", gap: 8, overflowX: "auto", padding: "4px 12px 6px",
            scrollbarWidth: "none",
          }}>
            {["all", ...categories].map((cat) => {
              const isActive = activeCategory === cat;
              return (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  style={{
                    flexShrink: 0,
                    padding: "7px 18px", borderRadius: 24,
                    border: `1.5px solid ${isActive ? "var(--ion-color-primary)" : "var(--ion-color-step-150, var(--app-border))"}`,
                    background: isActive ? "var(--ion-color-primary)" : "var(--ion-item-background, #ffffff)",
                    color: isActive ? "#ffffff" : "var(--ion-text-color, var(--app-text-secondary))",
                    fontSize: "0.85rem", fontWeight: 700,
                    cursor: "pointer",
                    boxShadow: isActive ? "0 2px 8px rgba(224,123,57,0.3)" : "none",
                    transition: "all 0.15s",
                  }}
                >
                  {cat === "all" ? "ທັງໝົດ" : cat}
                </button>
              );
            })}
          </div>
        )}
        </div>

        {loading && (
          <div style={{ display: "flex", justifyContent: "center", padding: 48 }}>
            <IonSpinner name="crescent" color="primary" />
          </div>
        )}

        {/* ── Products tab ── */}
        {activeTab === "products" && (
          <>
            {!loading && products.length === 0 && (
              <EmptyState icon="🛍️" title="ຍັງບໍ່ມີສິນຄ້າ" />
            )}
            {!loading && products.length > 0 && filtered.length === 0 && (
              <EmptyState icon="🔍" title="ບໍ່ມີສິນຄ້າໃນໝວດນີ້" />
            )}
            {!loading && filtered.length > 0 && (
              <IonGrid style={{ padding: "12px 8px" }}>
                <IonRow>
                  {filtered.map((p) => {
                    const totalStock = p.variants.reduce((s, v) => s + v.stock, 0);
                    const outOfStock = totalStock === 0;
                    const inCart = items.reduce((n, i) => (!i.isBundle && i.productId === p.id ? n + i.quantity : n), 0);
                    return (
                      <IonCol key={p.id} size="6" sizeMd="4" sizeLg="3" style={{ padding: 6 }}>
                        <button
                          disabled={outOfStock && !canRestock}
                          onClick={() => {
                            if (outOfStock) openRestock(p.id, true);
                            else if (p.variants.length === 1) addSingle(p);
                            else setPickerProduct(p);
                          }}
                          style={{
                            position: "relative",
                            transform: bumped === p.id ? "scale(0.95)" : undefined,
                            width: "100%", minHeight: 140, borderRadius: 16, border: "none",
                            background: outOfStock ? "var(--ion-color-step-50, #f5f5f4)" : "var(--ion-item-background, #ffffff)",
                            boxShadow: outOfStock ? "none" : "0 3px 14px rgba(224,123,57,0.14)",
                            padding: "14px 12px",
                            cursor: outOfStock ? "not-allowed" : "pointer",
                            opacity: outOfStock ? 0.55 : 1, textAlign: "left",
                            transition: "transform 0.1s, box-shadow 0.1s",
                          }}
                        >
                          {inCart > 0 && (
                            <span
                              aria-label={`ໃນກະຕ່າ ${inCart}`}
                              style={{
                                position: "absolute", top: 8, right: 8, minWidth: 26, height: 26, padding: "0 7px",
                                borderRadius: 13, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 3,
                                background: "var(--ion-color-primary)", color: "#fff", fontSize: "0.78rem", fontWeight: 800,
                                boxShadow: "0 2px 6px rgba(0,0,0,0.18)",
                              }}
                            >
                              <IonIcon icon={cartOutline} style={{ fontSize: 13 }} />{inCart}
                            </span>
                          )}
                          <div style={{ fontSize: 38, marginBottom: 6, lineHeight: 1 }}>
                            {p.photoUrl
                              ? <img src={p.photoUrl} alt={p.name} loading="lazy" decoding="async" style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 8 }} />
                              : "👕"
                            }
                          </div>
                          <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--ion-text-color, var(--ion-text-color))", marginBottom: 3, lineHeight: 1.3 }}>
                            {p.name}
                          </div>
                          <div style={{ fontWeight: 800, fontSize: "1rem", color: "var(--ion-color-primary)", marginBottom: 4 }}>
                            {fmtK(p.price)} ກີບ
                          </div>
                          <div style={{
                            display: "inline-block", fontSize: "0.72rem", fontWeight: 600,
                            padding: "2px 8px", borderRadius: 20,
                            background: outOfStock ? "rgba(220,38,38,0.12)" : totalStock <= 3 ? "rgba(217,119,6,0.12)" : "rgba(22,163,74,0.12)",
                            color: outOfStock ? "var(--app-danger)" : totalStock <= 3 ? "var(--app-warning)" : "var(--app-success)",
                          }}>
                            {outOfStock ? (canRestock ? "ໝົດ · ແຕະເພື່ອເພີ່ມສະຕັອກ" : "ໝົດ") : `${totalStock} ຊິ້ນ`}
                          </div>
                        </button>
                      </IonCol>
                    );
                  })}
                </IonRow>
              </IonGrid>
            )}
          </>
        )}

        {/* ── Bundles tab ── */}
        {activeTab === "bundles" && (
          <>
            {!loading && bundles.length === 0 && (
              <EmptyState icon="🎁" title="ຍັງບໍ່ມີຊຸດ — ສ້າງໄດ້ທີ່ໜ້າສິນຄ້າ" />
            )}
            {!loading && bundles.length > 0 && (
              <IonGrid style={{ padding: "12px 8px" }}>
                <IonRow>
                  {bundles.map((b) => {
                    const available = isBundleAvailable(b);
                    return (
                      <IonCol key={b.id} size="6" sizeMd="4" sizeLg="3" style={{ padding: 6 }}>
                        <button
                          disabled={!available}
                          onClick={() => openBundlePicker(b)}
                          style={{
                            width: "100%", minHeight: 140, borderRadius: 16, border: "none",
                            background: !available ? "var(--ion-color-step-50, #f5f5f4)" : "var(--ion-item-background, #ffffff)",
                            boxShadow: !available ? "none" : "0 3px 14px rgba(224,123,57,0.14)",
                            padding: "14px 12px",
                            cursor: !available ? "not-allowed" : "pointer",
                            opacity: !available ? 0.55 : 1, textAlign: "left",
                            transition: "box-shadow 0.1s",
                          }}
                        >
                          <div style={{ fontSize: 34, marginBottom: 6, lineHeight: 1 }}>
                            {b.photoUrl
                              ? <img src={b.photoUrl} alt={b.name} loading="lazy" decoding="async" style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 8 }} />
                              : "🎁"
                            }
                          </div>
                          <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--ion-text-color, var(--ion-text-color))", marginBottom: 3, lineHeight: 1.3 }}>
                            {b.name}
                          </div>
                          <div style={{ fontWeight: 800, fontSize: "1rem", color: "var(--ion-color-primary)", marginBottom: 4 }}>
                            {fmtK(b.price)} ກີບ
                          </div>
                          <div style={{ fontSize: "0.68rem", color: "var(--app-text-secondary)", lineHeight: 1.4 }}>
                            {b.items.map((i) => `${i.productName} ×${i.quantity}`).join(" + ")}
                          </div>
                          {!available && (
                            <div style={{
                              display: "inline-block", marginTop: 4,
                              fontSize: "0.68rem", fontWeight: 700,
                              padding: "2px 8px", borderRadius: 20,
                              background: "var(--app-danger-surface)", color: "var(--app-danger)",
                            }}>
                              ສິນຄ້າໝົດ
                            </div>
                          )}
                        </button>
                      </IonCol>
                    );
                  })}
                </IonRow>
              </IonGrid>
            )}
          </>
        )}
      </IonContent>

      {/* The cart, right here: price, typed quantity, delete — then pay. */}
      {count > 0 && (
        <IonFooter>
          <div style={{
            padding: "8px 12px 10px",
            background: "var(--ion-item-background, #fff)",
            borderTop: "1px solid var(--app-border)",
            boxShadow: "0 -6px 16px rgba(0,0,0,0.06)",
            pointerEvents: cartBarReady ? "auto" : "none",
          }}>
            <FoldingLines
              latestKey={lastKey}
              rows={items.map((it) => {
                const key = itemKey(it);
                return {
                  key,
                  node: (
                    <CartLine
                      item={it}
                      canEditPrice={permissions.canEditCartPrice && !it.isGift}
                      maxQty={maxCartQty(it, items, products)}
                      onPrice={(price) => setPrice(key, price)}
                      onQty={(q) => setQty(key, q)}
                      onRemove={() => removeLine(key)}
                    />
                  ),
                };
              })}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <IonButton
                fill="outline"
                onClick={() => setCartOpen(true)}
                aria-label="ເປີດກະຕ່າ — ຂອງແຖມ, ແຍກລາຄາ"
                style={{ minHeight: 48, margin: 0, "--border-radius": "14px", fontWeight: 700 }}
              >
                <IonIcon slot="start" icon={cartOutline} />
                ກະຕ່າ
              </IonButton>
              <IonButton
                expand="block"
                onClick={() => setCheckoutOpen(true)}
                style={{ flex: 1, minHeight: 48, margin: 0, "--border-radius": "14px", fontWeight: 700 }}
              >
                ຊຳລະເງິນ · {count} ລາຍການ · {fmtK(total)} ກີບ
              </IonButton>
            </div>
          </div>
        </IonFooter>
      )}

      <VariantPicker product={pickerProduct} isOpen={!!pickerProduct}
        onAdd={handleAddToCart} onDismiss={() => setPickerProduct(null)}
        onRestock={canRestock && pickerProduct ? () => openRestock(pickerProduct.id, false) : undefined} />
      {shopId && (
        <RestockModal
          product={restockFor}
          shopId={shopId}
          onDismiss={() => setRestockFor(null)}
          onSaved={onRestocked}
        />
      )}
      <CartSheet isOpen={cartOpen} products={products} onCheckout={openCheckout} onDismiss={() => setCartOpen(false)} />
      <CheckoutModal isOpen={checkoutOpen} onDismiss={() => setCheckoutOpen(false)}
        onSuccess={(soldItems) => {
          setCheckoutOpen(false);
          setProducts((prev) => prev.map((p) => {
            const soldQty: Record<string, number> = {};
            for (const item of soldItems) {
              if (item.isBundle && item.bundleItems) {
                for (const bi of item.bundleItems) {
                  if (bi.productId !== p.id) continue;
                  const key = `${bi.variantSize ?? ""}|${bi.variantColor ?? ""}`;
                  soldQty[key] = (soldQty[key] ?? 0) + bi.quantity * item.quantity;
                }
              } else if (item.productId === p.id) {
                const key = `${item.variant.size}|${item.variant.color}`;
                soldQty[key] = (soldQty[key] ?? 0) + item.quantity;
              }
            }
            if (!Object.keys(soldQty).length) return p;
            return {
              ...p,
              variants: p.variants.map((v) => {
                const qty = soldQty[`${v.size}|${v.color}`] ?? 0;
                return qty > 0 ? { ...v, stock: Math.max(0, v.stock - qty) } : v;
              }),
            };
          }));
        }} />

      {/* ── Bundle variant picker ── */}
      <IonModal
        isOpen={!!bundlePickerTarget}
        onDidDismiss={() => setBundlePickerTarget(null)}
        initialBreakpoint={1}
        breakpoints={[0, 1]}
      >
        <IonHeader>
          <IonToolbar>
            <IonTitle style={{ fontSize: "1rem" }}>🎁 {bundlePickerTarget?.name}</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => setBundlePickerTarget(null)}>ປິດ</IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>

        <IonContent>
          <div style={{ padding: "8px 16px 24px" }}>
            <p style={{ margin: "0 0 16px", fontSize: "0.78rem", color: "var(--app-text-secondary)" }}>
              ເລືອກ variant ໃຫ້ແຕ່ລະສິນຄ້າໃນຊຸດ
            </p>
            {bundlePickerTarget?.items.map((item, idx) => {
              const p = productsEffective.find((x) => x.id === item.productId);
              const autoVariant = p?.variants.length === 1 ? p.variants[0] : null;
              const chosen = autoVariant ?? chosenVariants[idx] ?? null;
              return (
                <div key={idx} style={{ marginBottom: 20 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--ion-text-color)" }}>
                      {item.productName} ×{item.quantity}
                    </span>
                    {chosen && (
                      <span style={{ fontSize: "0.78rem", color: "var(--ion-color-primary)", fontWeight: 700 }}>
                        {chosen.size}{chosen.color ? ` / ${chosen.color}` : ""}
                      </span>
                    )}
                  </div>
                  {autoVariant ? (
                    <div style={{
                      fontSize: "0.78rem", color: "var(--app-text-secondary)", padding: "8px 12px",
                      background: "var(--app-success-surface)", borderRadius: 8, border: "1px solid #bbf7d0",
                    }}>
                      ✓ {autoVariant.size}{autoVariant.color ? ` / ${autoVariant.color}` : ""} (ອັດຕະໂນມັດ)
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {p?.variants.map((v, vi) => {
                        const isChosen = chosenVariants[idx]?.size === v.size && chosenVariants[idx]?.color === v.color;
                        const outOfStock = v.stock < item.quantity * bundleQty;
                        return (
                          <button
                            key={vi}
                            disabled={outOfStock}
                            onClick={() => setChosenVariants((prev) => ({ ...prev, [idx]: v }))}
                            style={{
                              padding: "7px 14px", borderRadius: 20,
                              cursor: outOfStock ? "not-allowed" : "pointer",
                              border: `1.5px solid ${isChosen ? "var(--ion-color-primary)" : "var(--ion-color-step-150, var(--app-border))"}`,
                              background: isChosen ? "var(--ion-color-primary)" : outOfStock ? "var(--ion-color-step-50, #f5f5f4)" : "var(--ion-item-background, #fff)",
                              color: isChosen ? "#fff" : outOfStock ? "var(--ion-color-medium, var(--app-text-muted))" : "var(--ion-text-color, var(--ion-text-color))",
                              fontWeight: 600, fontSize: "0.85rem",
                              display: "flex", alignItems: "center", gap: 4,
                            }}
                          >
                            {isChosen && <IonIcon icon={checkmarkOutline} style={{ fontSize: 14 }} />}
                            {v.size}{v.color ? `/${v.color}` : ""}
                            <span style={{ fontSize: "0.7rem", opacity: 0.7 }}>
                              {outOfStock ? " ໝົດ" : ` (${v.stock})`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </IonContent>

        <IonFooter>
          <div style={{ padding: "12px 16px 28px", background: "var(--ion-item-background, #fff)", borderTop: "1px solid var(--ion-color-step-150, var(--app-border))" }}>
            {allVariantsChosen && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--ion-text-color)" }}>
                  ຈຳນວນຊຸດ {maxBundleQty > 0 && <span style={{ color: "var(--app-text-secondary)", fontWeight: 400 }}>(ເຫຼືອເຮັດໄດ້ {maxBundleQty} ຊຸດ)</span>}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button
                    onClick={() => setBundleQty((q) => Math.max(1, q - 1))}
                    disabled={bundleQty <= 1}
                    style={{
                      width: 36, height: 36, borderRadius: 10,
                      border: "1.5px solid var(--ion-color-step-150, var(--app-border))",
                      background: bundleQty <= 1 ? "var(--ion-color-step-50, #f5f5f4)" : "var(--ion-item-background, #fff)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      cursor: bundleQty <= 1 ? "not-allowed" : "pointer",
                      color: bundleQty <= 1 ? "var(--ion-color-step-300, #d4d4d0)" : "var(--ion-text-color)",
                    }}
                  >
                    <IonIcon icon={removeOutline} style={{ fontSize: 18 }} />
                  </button>
                  <span style={{ minWidth: 28, textAlign: "center", fontSize: "1.1rem", fontWeight: 700, color: "var(--ion-color-primary)" }}>
                    {bundleQty}
                  </span>
                  <button
                    onClick={() => setBundleQty((q) => Math.min(maxBundleQty, q + 1))}
                    disabled={bundleQty >= maxBundleQty}
                    style={{
                      width: 36, height: 36, borderRadius: 10,
                      border: `1.5px solid ${bundleQty >= maxBundleQty ? "var(--ion-color-step-150, var(--app-border))" : "var(--ion-color-primary)"}`,
                      background: bundleQty >= maxBundleQty ? "var(--ion-color-step-50, #f5f5f4)" : "var(--ion-color-primary)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      cursor: bundleQty >= maxBundleQty ? "not-allowed" : "pointer",
                      color: bundleQty >= maxBundleQty ? "#d4d4d0" : "#fff",
                    }}
                  >
                    <IonIcon icon={addOutline} style={{ fontSize: 18 }} />
                  </button>
                </div>
              </div>
            )}
            <IonButton
              expand="block"
              disabled={!allVariantsChosen || bundleQty < 1}
              onClick={confirmBundleToCart}
              style={{ minHeight: 52, "--border-radius": "14px" }}
            >
              ເພີ່ມໃສ່ກະຕ່າ {bundleQty > 1 ? `${bundleQty} ຊຸດ · ` : "· "}{fmtK((bundlePickerTarget?.price ?? 0) * bundleQty)} ກີບ
            </IonButton>
          </div>
        </IonFooter>
      </IonModal>
    </IonPage>
  );
};

export default Sell;
