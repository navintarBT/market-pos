import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonGrid,
  IonRow,
  IonCol,
  IonFab,
  IonFabButton,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonAlert,
  IonSpinner,
  IonButtons,
  IonButton,
  IonBadge,
  IonMenuButton,
  useIonToast,
} from "@ionic/react";
import { addOutline, notificationsOutline, cubeOutline, settingsOutline } from "ionicons/icons";
import { useAuth } from "../context/AuthContext";
import { getProducts, addProduct, updateProduct, deleteProduct } from "../data/productRepository";
import { getCategories } from "../data/categoryRepository";
import { removeFromShop, syncProductEdit } from "../data/catalogRepository";
import CatalogModal from "../components/CatalogModal";
import { fmtVariant } from "../utils/format";
import ProductCard from "../components/ProductCard";
import ProductForm from "../components/ProductForm";
import StockAlertSheet from "../components/StockAlertSheet";
import InventoryReportSheet from "../components/InventoryReportSheet";
import ProductDetailSheet from "../components/ProductDetailSheet";
import BundleManager from "../components/BundleManager";
import RestockModal from "../components/RestockModal";
import ShopHeaderTag from "../components/ShopHeaderTag";
import EmptyState from "../components/EmptyState";
import type { Product, Category } from "../data/types";
import { useIonViewWillEnter } from "@ionic/react";

interface Props {
  onStockChanged?: () => void;
  // Bumped by MainTabs whenever a return/transfer is saved from the side-menu
  // ReturnForm. That modal is mounted app-wide now (not inside this page), so
  // if the user is already sitting on this tab when they use it via the menu,
  // no tab switch happens and useIonViewWillEnter never fires — this is the
  // fallback that keeps the grid's stock numbers in sync in that case.
  refreshKey?: number;
}

const Products: React.FC<Props> = ({ onStockChanged, refreshKey }) => {
  const { shopId, role, permissions, availableShops } = useAuth();
  const [presentToast] = useIonToast();
  // 2+ shops: products can be shared between them (the all-shops list)
  const multiShop = availableShops.length >= 2;
  const [catalogOpen, setCatalogOpen] = useState(false);
  const shopName = (id: string) => availableShops.find((s) => s.id === id)?.name ?? id;
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [restockTarget, setRestockTarget] = useState<Product | null>(null);
  const [activeCategory, setActiveCategory] = useState("all");
  const [productTab, setProductTab] = useState<"retail" | "bundle">("retail");

  const isAdmin = permissions.canManageProducts;
  const isOwner = role === "customer";
  const canViewFinance = isOwner || permissions.canViewFinance;

  const alertCount = useMemo(() =>
    products.filter((p) => p.variants.some((v) => v.stock <= (v.minStock ?? 5))).length,
    [products]
  );

  const load = useCallback(async () => {
    if (!shopId) return;
    setLoading(true);
    try {
      const [data, cats] = await Promise.all([getProducts(shopId), getCategories(shopId)]);
      setProducts(data);
      setCategories(cats);
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useIonViewWillEnter(() => { load(); }, [load]);
  useEffect(() => { load(); }, [load]);

  // Skip the very first run (the mount-time load above already covers it) —
  // only reload when refreshKey actually changes after that.
  const didMountRefreshRef = useRef(false);
  useEffect(() => {
    if (!didMountRefreshRef.current) { didMountRefreshRef.current = true; return; }
    load();
  }, [refreshKey]);

  async function handleRefresh(e: CustomEvent) {
    await load();
    (e.target as HTMLIonRefresherElement).complete();
  }

  async function handleSave(data: Omit<Product, "id">) {
    if (!shopId) return;
    if (editing) {
      const before = editing;
      await updateProduct(shopId, editing.id, data);
      setProducts((prev) =>
        prev.map((p) => (p.id === before.id ? { ...before, ...data } : p))
      );
      if (multiShop) syncToOtherShops(before, data);
    } else {
      const id = await addProduct(shopId, data);
      setProducts((prev) =>
        [...prev, { id, ...data }].sort((a, b) => a.name.localeCompare(b.name))
      );
    }
    onStockChanged?.();
  }

  /** Name, category, photo and sizes/colours follow in the other shops' copies (prices, stock don't). */
  function syncToOtherShops(before: Product, data: Omit<Product, "id">) {
    const others = availableShops.filter((s) => s.id !== shopId).map((s) => s.id);
    if (!shopId) return;
    syncProductEdit(shopId, before, data, others)
      .then((r) => {
        const notes: string[] = [];
        if (r.updated.length) notes.push(`ອັບເດດໃນ ${r.updated.map(shopName).join(", ")} ແລ້ວ`);
        for (const k of r.kept) {
          notes.push(`${k.variants.map((v) => fmtVariant(v.size, v.color)).join(", ")} ຍັງມີສະຕັອກຢູ່ ${shopName(k.shopId)} — ບໍ່ໄດ້ລຶບຢູ່ຮ້ານນັ້ນ`);
        }
        if (r.failed.length) notes.push(`ອັບເດດ ${r.failed.map(shopName).join(", ")} ບໍ່ສຳເລັດ`);
        if (notes.length) {
          presentToast({
            message: notes.join(" · "),
            duration: r.kept.length || r.failed.length ? 6000 : 2500,
            position: "top",
            color: r.failed.length ? "danger" : r.kept.length ? "warning" : undefined,
          });
        }
      })
      .catch(() => presentToast({ message: "ອັບເດດຮ້ານອື່ນບໍ່ສຳເລັດ", duration: 4000, position: "top", color: "danger" }));
  }

  async function handleDelete() {
    if (!shopId || !deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      // 2+ shops: off this shop only — it stays in the all-shops list
      if (multiShop) await removeFromShop(shopId, target.id);
      else await deleteProduct(shopId, target.id);
      setProducts((prev) => prev.filter((p) => p.id !== target.id));
      onStockChanged?.();
    } catch {
      setDeleteError("ລຶບບໍ່ສຳເລັດ, ກະລຸນາລອງໃໝ່");
    }
  }

  function openAdd() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(product: Product) {
    setEditing(product);
    setFormOpen(true);
  }

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="has-shop-tag">
          <div slot="start"><ShopHeaderTag /></div>
          <IonTitle>ສິນຄ້າ</IonTitle>
          <IonButtons slot="end">
            {multiShop && isOwner && (
              <IonButton onClick={() => setCatalogOpen(true)} aria-label="ຕັ້ງຄ່າສິນຄ້າ" title="ຕັ້ງຄ່າສິນຄ້າ">
                <IonIcon slot="icon-only" icon={settingsOutline} />
              </IonButton>
            )}
            <IonButton onClick={() => setInventoryOpen(true)}>
              <IonIcon slot="icon-only" icon={cubeOutline} />
            </IonButton>

            <IonButton onClick={() => setAlertOpen(true)} style={{ position: "relative" }}>
              <IonIcon slot="icon-only" icon={notificationsOutline} />
              {alertCount > 0 && (
                <IonBadge
                  style={{
                    position: "absolute", top: 4, right: 2,
                    fontSize: "0.6rem", minWidth: 16, height: 16,
                    borderRadius: 8, padding: "0 3px",
                    background: "var(--app-danger)", color: "#ffffff", fontWeight: 700,
                  }}
                >
                  {alertCount}
                </IonBadge>
              )}
            </IonButton>

            <IonMenuButton autoHide={false} />
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <IonRefresher slot="fixed" onIonRefresh={handleRefresh}>
          <IonRefresherContent />
        </IonRefresher>

        {isAdmin && (
          <div style={{ display: "flex", gap: 0, margin: "12px 16px 0", borderRadius: 12, background: "var(--ion-color-step-50, var(--app-surface-alt))", padding: 4 }}>
            {([
              { v: "retail" as const, label: "ສິນຄ້າລາຍຍ່ອຍ" },
              { v: "bundle" as const, label: "ສິນຄ້າເປັນຊຸດ" },
            ]).map(({ v, label }) => (
              <button
                key={v}
                onClick={() => setProductTab(v)}
                style={{
                  flex: 1, padding: "9px 0", borderRadius: 9, border: "none",
                  background: productTab === v ? "var(--ion-item-background, #ffffff)" : "transparent",
                  color: productTab === v ? "var(--ion-text-color)" : "var(--ion-color-medium, var(--app-text-secondary))",
                  fontWeight: productTab === v ? 700 : 600, fontSize: "0.88rem", cursor: "pointer",
                  boxShadow: productTab === v ? "0 1px 4px rgba(0,0,0,0.10)" : "none",
                  transition: "all 0.15s",
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {productTab === "bundle" ? (
          shopId && <BundleManager products={products} shopId={shopId} isOwner={isOwner} />
        ) : (
        <>
        {loading && (
          <div style={{ display: "flex", justifyContent: "center", padding: 32 }}>
            <IonSpinner name="crescent" />
          </div>
        )}

        {!loading && products.length > 0 && (() => {
          const cats = [...new Set(products.map((p) => p.category).filter(Boolean) as string[])];
          const filtered = activeCategory === "all" ? products : products.filter((p) => p.category === activeCategory);
          return (
            <>
              {cats.length > 0 && (
                <div style={{
                  display: "flex", gap: 8, overflowX: "auto", padding: "10px 12px 6px", scrollbarWidth: "none",
                  position: "sticky", top: 0, zIndex: 5,
                  background: "var(--ion-background-color)",
                }}>
                  {["all", ...cats].map((cat) => {
                    const isActive = activeCategory === cat;
                    return (
                      <button
                        key={cat}
                        onClick={() => setActiveCategory(cat)}
                        style={{
                          flexShrink: 0, padding: "7px 18px", borderRadius: 24,
                          border: `1.5px solid ${isActive ? "var(--ion-color-primary)" : "var(--ion-color-step-150, var(--app-border))"}`,
                          background: isActive ? "var(--ion-color-primary)" : "var(--ion-color-step-50, var(--app-surface-alt))",
                          color: isActive ? "#ffffff" : "var(--ion-text-color, var(--app-text-secondary))",
                          fontSize: "0.85rem", fontWeight: 700, cursor: "pointer",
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
              <IonGrid>
                <IonRow>
                  {filtered.map((p) => (
                    <IonCol key={p.id} size="6" sizeMd="4" sizeLg="3">
                      <ProductCard product={p} isAdmin={isAdmin} canDelete={isOwner || permissions.canDeleteProducts} canViewFinance={canViewFinance} onEdit={openEdit} onDelete={setDeleteTarget} onDetail={setDetailProduct} onRestock={setRestockTarget} />
                    </IonCol>
                  ))}
                </IonRow>
              </IonGrid>
            </>
          );
        })()}

        {!loading && products.length === 0 && (
          <EmptyState icon="🛍️" title={isAdmin ? "ກົດ + ເພື່ອເພີ່ມສິນຄ້າທຳອິດ" : "ຍັງບໍ່ມີສິນຄ້າໃນລະບົບ"} />
        )}

        {isAdmin && (
          <IonFab vertical="bottom" horizontal="end" slot="fixed">
            <IonFabButton onClick={openAdd}>
              <IonIcon icon={addOutline} />
            </IonFabButton>
          </IonFab>
        )}
        </>
        )}
      </IonContent>

      <ProductDetailSheet
        product={detailProduct}
        canViewFinance={canViewFinance}
        canDelete={isOwner}
        onDismiss={() => setDetailProduct(null)}
        onDelete={() => {
          setDeleteTarget(detailProduct);
          setDetailProduct(null);
        }}
      />

      {shopId && (
        <RestockModal
          product={restockTarget}
          shopId={shopId}
          onDismiss={() => setRestockTarget(null)}
          onSaved={(updated) => {
            setProducts((prev) => prev.map((p) => p.id === updated.id ? updated : p));
            setRestockTarget(null);
            onStockChanged?.();
          }}
        />
      )}

      <InventoryReportSheet
        isOpen={inventoryOpen}
        products={products}
        canViewFinance={canViewFinance}
        onDismiss={() => setInventoryOpen(false)}
      />

      <StockAlertSheet
        isOpen={alertOpen}
        products={products}
        onDismiss={() => setAlertOpen(false)}
      />

      <ProductForm
        isOpen={formOpen}
        product={editing}
        categories={categories}
        shopId={shopId ?? undefined}
        isOwner={isOwner}
        onSave={handleSave}
        onDismiss={() => setFormOpen(false)}
        onCategoryChanged={(cats) => setCategories(cats)}
        onCategoryRenamed={(oldName, newName) =>
          setProducts((prev) => prev.map((p) => p.category === oldName ? { ...p, category: newName } : p))
        }
      />

      {multiShop && isOwner && shopId && (
        <CatalogModal
          isOpen={catalogOpen}
          shopId={shopId}
          shops={availableShops}
          canViewFinance={canViewFinance}
          onDismiss={() => setCatalogOpen(false)}
          onChanged={() => { load(); onStockChanged?.(); }}
        />
      )}

      <IonAlert
        isOpen={!!deleteError}
        header="ຂໍ້ຜິດພາດ"
        message={deleteError ?? ""}
        buttons={["ຕົກລົງ"]}
        onDidDismiss={() => setDeleteError(null)}
      />

      <IonAlert
        isOpen={!!deleteTarget}
        header="ລຶບສິນຄ້າ"
        message={multiShop
          ? `ລຶບ "${deleteTarget?.name}" ອອກຈາກຮ້ານນີ້? ຮ້ານອື່ນບໍ່ກະທົບ — ສິນຄ້າຍັງຢູ່ໃນ "ຕັ້ງຄ່າສິນຄ້າ" ເພີ່ມຄືນໄດ້`
          : `ຕ້ອງການລຶບ "${deleteTarget?.name}" ແມ່ນບໍ່?`}
        buttons={[
          { text: "ຍົກເລີກ", role: "cancel", handler: () => setDeleteTarget(null) },
          { text: "ລຶບ", role: "destructive", handler: handleDelete },
        ]}
        onDidDismiss={() => setDeleteTarget(null)}
      />
    </IonPage>
  );
};

export default Products;
