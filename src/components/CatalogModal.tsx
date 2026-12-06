import { useMemo, useState } from "react";
import {
  IonAlert,
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonModal,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from "@ionic/react";
import { addOutline, checkmarkCircle, closeOutline, trashOutline } from "ionicons/icons";
import { addToShop, deleteEverywhere, getAllShopsCatalog } from "../data/catalogRepository";
import { isLive, liveIn, variantKey, type CatalogItem } from "../utils/catalog";
import { fmtK, fmtVariant } from "../utils/format";
import NumInput from "./NumInput";
import EmptyState from "./EmptyState";
import "./printUi.css";

interface Props {
  isOpen: boolean;
  shopId: string;
  shops: { id: string; name: string }[];
  canViewFinance: boolean;
  onDismiss: () => void;
  /** A product was added to / deleted from this shop — refresh the page's list. */
  onChanged: () => void;
}

type Filter = "all" | "missing" | "here";

const chip = (active: boolean): React.CSSProperties => ({
  flexShrink: 0, padding: "6px 14px", borderRadius: 24, cursor: "pointer", fontFamily: "inherit",
  fontWeight: 700, fontSize: "0.8rem",
  border: `1.5px solid ${active ? "var(--ion-color-primary)" : "var(--app-border)"}`,
  background: active ? "var(--ion-color-primary)" : "var(--app-surface-alt)",
  color: active ? "#fff" : "var(--ion-text-color)",
});

/** The category filter — lighter than the status chips above it. */
const subChip = (active: boolean): React.CSSProperties => ({
  flexShrink: 0, padding: "4px 12px", borderRadius: 20, cursor: "pointer", fontFamily: "inherit",
  fontWeight: 700, fontSize: "0.74rem",
  border: `1.5px solid ${active ? "var(--ion-color-primary)" : "var(--app-border)"}`,
  background: active ? "var(--app-accent-surface)" : "transparent",
  color: active ? "var(--ion-color-primary)" : "var(--app-text-secondary)",
});

const NO_CATEGORY = "__none__";

const numBox: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: 10,
  border: "1.5px solid var(--app-border)", background: "var(--app-surface)", color: "var(--ion-text-color)",
  fontFamily: "inherit", fontSize: "0.95rem", fontWeight: 700, outline: "none",
};

/**
 * "ຕັ້ງຄ່າສິນຄ້າ" — every product of every shop the owner has. A product
 * another shop has can be put on sale here (all but the stock is copied);
 * deleting here deletes it from every shop.
 */
const CatalogModal: React.FC<Props> = ({ isOpen, shopId, shops, canViewFinance, onDismiss, onChanged }) => {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState("all");
  const [deleteFor, setDeleteFor] = useState<CatalogItem | null>(null);

  // adding to this shop
  const [addFor, setAddFor] = useState<CatalogItem | null>(null);
  const [price, setPrice] = useState(0);
  const [cost, setCost] = useState(0);
  const [stock, setStock] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const shopName = (id: string) => shops.find((s) => s.id === id)?.name ?? id;
  const hereName = shopName(shopId);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setItems(await getAllShopsCatalog(shops.map((s) => s.id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "ໂຫຼດບໍ່ສຳເລັດ");
    } finally {
      setLoading(false);
    }
  }

  function openAdd(item: CatalogItem) {
    const from = item.origin.product;
    setPrice(from.price ?? 0);
    setCost(from.costPrice ?? 0);
    setStock({});
    setAddError(null);
    setAddFor(item);
  }

  async function confirmAdd() {
    if (!addFor) return;
    if (price <= 0) {
      setAddError("ໃສ່ລາຄາຂາຍ");
      return;
    }
    setBusy(true);
    setAddError(null);
    try {
      await addToShop(shopId, addFor, { price, costPrice: cost > 0 ? cost : undefined, stock });
      setAddFor(null);
      onChanged();
      await load();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "ເພີ່ມບໍ່ສຳເລັດ");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete(item: CatalogItem) {
    setDeleteFor(null);
    try {
      await deleteEverywhere(item);
      onChanged();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ລຶບບໍ່ສຳເລັດ");
    }
  }

  const categories = useMemo(
    () => [...new Set(items.map((i) => i.canonical.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b)),
    [items],
  );
  const hasUncategorised = items.some((i) => !i.canonical.category);

  // search and category first — the status chips count what's left
  const q = search.trim().toLowerCase();
  const narrowed = items.filter((i) => {
    if (q && !i.canonical.name.toLowerCase().includes(q)) return false;
    if (category === NO_CATEGORY ? !!i.canonical.category : category !== "all" && i.canonical.category !== category) return false;
    return true;
  });
  const hereCount = narrowed.filter((i) => liveIn(i, shopId)).length;
  const counts = { all: narrowed.length, here: hereCount, missing: narrowed.length - hereCount };
  const shown = narrowed.filter((i) => {
    const here = !!liveIn(i, shopId);
    return filter === "all" || (filter === "here" ? here : !here);
  });
  const filtering = category !== "all" || !!q;

  const stockLeft = (item: CatalogItem) =>
    item.members
      .filter(isLive)
      .map((m) => ({ shop: shopName(m.shopId), n: m.product.variants.reduce((s, v) => s + v.stock, 0) }))
      .filter((x) => x.n > 0);

  return (
    <IonModal isOpen={isOpen} onWillPresent={load} onDidDismiss={onDismiss}>
      <IonHeader>
        <IonToolbar>
          <IonTitle style={{ fontWeight: 700 }}>ຕັ້ງຄ່າສິນຄ້າ</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onDismiss}>ປິດ</IonButton>
          </IonButtons>
        </IonToolbar>
        <div style={{ padding: "8px 12px 10px", background: "var(--ion-background-color)" }}>
          <input
            className="print-bill-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ຄົ້ນຫາຊື່ສິນຄ້າ"
            aria-label="ຄົ້ນຫາຊື່ສິນຄ້າ"
          />
          <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 8, scrollbarWidth: "none" }}>
            <button onClick={() => setFilter("all")} style={chip(filter === "all")}>ທັງໝົດ ({counts.all})</button>
            <button onClick={() => setFilter("missing")} style={chip(filter === "missing")}>ຍັງບໍ່ມີໃນຮ້ານນີ້ ({counts.missing})</button>
            <button onClick={() => setFilter("here")} style={chip(filter === "here")}>ມີແລ້ວ ({counts.here})</button>
          </div>
          {(categories.length > 0 || hasUncategorised) && (
            <div style={{ display: "flex", gap: 6, overflowX: "auto", marginTop: 8, scrollbarWidth: "none", alignItems: "center" }}>
              <span style={{ flexShrink: 0, fontSize: "0.72rem", fontWeight: 700, color: "var(--app-text-muted)" }}>ໝວດ</span>
              <button onClick={() => setCategory("all")} style={subChip(category === "all")}>ທັງໝົດ</button>
              {categories.map((c) => (
                <button key={c} onClick={() => setCategory(c)} style={subChip(category === c)}>{c}</button>
              ))}
              {hasUncategorised && (
                <button onClick={() => setCategory(NO_CATEGORY)} style={subChip(category === NO_CATEGORY)}>ບໍ່ມີໝວດ</button>
              )}
            </div>
          )}

        </div>
      </IonHeader>

      <IonContent>
        <div style={{ padding: "10px 12px 0", fontSize: "0.74rem", color: "var(--app-text-muted)", lineHeight: 1.5 }}>
          ສິນຄ້າຂອງທຸກຮ້ານ · ກົດ <b>+ ເພີ່ມ</b> ເພື່ອເອົາມາຂາຍຢູ່ <b>{hereName}</b> — ທຸກຢ່າງຈະຕາມມາ ຍົກເວັ້ນຈຳນວນ (ຕັ້ງເອງ)
        </div>
        {error && <div style={{ color: "var(--app-danger)", fontSize: "0.85rem", fontWeight: 600, padding: 12 }}>{error}</div>}
        {loading ? (
          <div style={{ display: "flex", justifyContent: "center", padding: 40 }}>
            <IonSpinner name="crescent" color="primary" />
          </div>
        ) : !shown.length ? (
          <>
            <EmptyState icon="🔍" title={items.length ? "ບໍ່ພົບສິນຄ້າ" : "ຍັງບໍ່ມີສິນຄ້າ"} />
            {filtering && (
              <div style={{ display: "flex", justifyContent: "center" }}>
                <IonButton
                  fill="outline"
                  size="small"
                  onClick={() => { setSearch(""); setCategory("all"); setFilter("all"); }}
                  style={{ "--border-radius": "10px" }}
                >
                  ລ້າງຕົວກອງ
                </IonButton>
              </div>
            )}
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px 24px" }}>
            {shown.map((item) => {
              const c = item.canonical;
              const here = !!liveIn(item, shopId);
              const liveShops = [...new Set(item.members.filter(isLive).map((m) => m.shopId))];
              return (
                <div
                  key={item.key}
                  style={{
                    display: "flex", alignItems: "center", gap: 10, padding: 10, borderRadius: 14,
                    background: "var(--ion-item-background, #fff)", border: "1px solid var(--app-border)",
                  }}
                >
                  {c.photoUrl
                    ? <img src={c.photoUrl} alt="" loading="lazy" decoding="async" style={{ width: 46, height: 46, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} />
                    : <div style={{ width: 46, height: 46, borderRadius: 10, background: "var(--app-accent-surface)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>👕</div>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: "0.9rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</div>
                    <div style={{ fontSize: "0.72rem", color: "var(--app-text-secondary)" }}>
                      {c.category ? `${c.category} · ` : ""}{item.variants.length} ໄຊສ໌/ສີ
                    </div>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                      {liveShops.length ? liveShops.map((id) => (
                        <span key={id} style={{
                          fontSize: "0.66rem", fontWeight: 700, padding: "1px 7px", borderRadius: 20,
                          background: id === shopId ? "var(--app-accent-surface)" : "var(--app-surface-alt)",
                          color: id === shopId ? "var(--ion-color-primary)" : "var(--app-text-secondary)",
                          border: "1px solid var(--app-border)",
                        }}>🏬 {shopName(id)}</span>
                      )) : (
                        <span style={{ fontSize: "0.66rem", color: "var(--app-text-muted)" }}>ບໍ່ມີຂາຍຢູ່ຮ້ານໃດ</span>
                      )}
                    </div>
                  </div>
                  {here ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: "0.74rem", fontWeight: 800, color: "var(--app-success)", flexShrink: 0 }}>
                      <IonIcon icon={checkmarkCircle} style={{ fontSize: 16 }} /> ມີແລ້ວ
                    </span>
                  ) : (
                    <IonButton size="small" onClick={() => openAdd(item)} style={{ margin: 0, "--border-radius": "10px", fontWeight: 700, flexShrink: 0 }}>
                      <IonIcon slot="start" icon={addOutline} /> ເພີ່ມ
                    </IonButton>
                  )}
                  <button className="print-icon-btn is-danger" title="ລຶບອອກຈາກທຸກຮ້ານ" aria-label={`ລຶບ ${c.name} ອອກຈາກທຸກຮ້ານ`} onClick={() => setDeleteFor(item)}>
                    <IonIcon icon={trashOutline} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </IonContent>

      {/* ── Add to this shop: everything but the stock comes along ── */}
      <IonModal isOpen={!!addFor} onDidDismiss={() => setAddFor(null)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle style={{ fontSize: "1rem", fontWeight: 700 }}>ເພີ່ມໃສ່ {hereName}</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => setAddFor(null)}><IonIcon slot="icon-only" icon={closeOutline} /></IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          {addFor && (
            <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {addFor.canonical.photoUrl
                  ? <img src={addFor.canonical.photoUrl} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 12 }} />
                  : <div style={{ width: 56, height: 56, borderRadius: 12, background: "var(--app-accent-surface)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26 }}>👕</div>}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: "1rem" }}>{addFor.canonical.name}</div>
                  <div style={{ fontSize: "0.76rem", color: "var(--app-text-secondary)" }}>
                    {addFor.canonical.category ?? "ບໍ່ມີໝວດ"} · ຈາກ {shopName(addFor.origin.shopId)}
                  </div>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: canViewFinance ? "1fr 1fr" : "1fr", gap: 10 }}>
                <label>
                  <span style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, color: "var(--app-text-secondary)", marginBottom: 4 }}>ລາຄາຂາຍ (ກີບ)</span>
                  <NumInput value={price} onChange={setPrice} placeholder="0" style={numBox} />
                </label>
                {canViewFinance && (
                  <label>
                    <span style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, color: "var(--app-text-secondary)", marginBottom: 4 }}>ລາຄາຕົ້ນທຶນ (ກີບ)</span>
                    <NumInput value={cost} onChange={setCost} placeholder="0" style={numBox} />
                  </label>
                )}
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--app-text-muted)", marginTop: -8 }}>
                ຄ່າເລີ່ມຕົ້ນຕາມ {shopName(addFor.origin.shopId)} ({fmtK(addFor.origin.product.price)} ກີບ) — ແກ້ໄດ້ ບໍ່ກະທົບຮ້ານອື່ນ
              </div>

              <div>
                <div style={{ fontSize: "0.8rem", fontWeight: 800, marginBottom: 6 }}>ຈຳນວນເລີ່ມຕົ້ນ</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {addFor.variants.map((v) => {
                    const k = variantKey(v);
                    return (
                      <div key={k} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{ flex: 1, fontWeight: 700, fontSize: "0.88rem" }}>{fmtVariant(v.size, v.color) || "ທົ່ວໄປ"}</span>
                        <div style={{ width: 110 }}>
                          <NumInput
                            value={stock[k] ?? 0}
                            onChange={(n) => setStock((prev) => ({ ...prev, [k]: n }))}
                            placeholder="0"
                            style={{ ...numBox, textAlign: "right" }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              {addError && <div style={{ color: "var(--app-danger)", fontSize: "0.85rem", fontWeight: 700 }}>{addError}</div>}
            </div>
          )}
        </IonContent>
        <IonFooter>
          <div style={{ padding: "10px 16px max(env(safe-area-inset-bottom), 12px)", background: "var(--ion-item-background, #fff)", borderTop: "1px solid var(--app-border)" }}>
            <IonButton expand="block" disabled={busy} onClick={confirmAdd} style={{ minHeight: 50, margin: 0, "--border-radius": "14px", fontWeight: 700 }}>
              {busy ? <IonSpinner name="crescent" /> : `ເພີ່ມໃສ່ ${hereName}`}
            </IonButton>
          </div>
        </IonFooter>
      </IonModal>

      <IonAlert
        isOpen={!!deleteFor}
        header="ລຶບອອກຈາກທຸກຮ້ານ"
        message={deleteFor ? [
          `"${deleteFor.canonical.name}" ຈະຖືກລຶບອອກຈາກທຸກຮ້ານ ແລະ ຈາກລາຍການນີ້ — ກູ້ຄືນບໍ່ໄດ້.`,
          ...(stockLeft(deleteFor).length
            ? [`ສະຕັອກທີ່ຍັງເຫຼືອ: ${stockLeft(deleteFor).map((x) => `${x.shop} ${x.n} ຊິ້ນ`).join(", ")}`]
            : []),
        ].join(" ") : ""}
        buttons={[
          { text: "ຍົກເລີກ", role: "cancel" },
          { text: "ລຶບທຸກຮ້ານ", role: "destructive", handler: () => { if (deleteFor) confirmDelete(deleteFor); } },
        ]}
        onDidDismiss={() => setDeleteFor(null)}
      />
    </IonModal>
  );
};

export default CatalogModal;
