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
  useIonToast,
} from "@ionic/react";
import { addOutline, checkmarkCircle, closeOutline, ellipseOutline, trashOutline } from "ionicons/icons";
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

/** One product being added to this shop: its prices here and starting stock. */
interface Draft {
  item: CatalogItem;
  price: number;
  cost: number;
  stock: Record<string, number>;
}

/** Prices start as the shop that made it has them; stock starts at 0. */
const newDraft = (item: CatalogItem): Draft => ({
  item,
  price: item.origin.product.price ?? 0,
  cost: item.origin.product.costPrice ?? 0,
  stock: {},
});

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

const fieldLabel: React.CSSProperties = {
  display: "block", fontSize: "0.76rem", fontWeight: 700, color: "var(--app-text-secondary)", marginBottom: 4,
};

const Thumb: React.FC<{ url?: string; size: number }> = ({ url, size }) =>
  url
    ? <img src={url} alt="" loading="lazy" decoding="async" style={{ width: size, height: size, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} />
    : <div style={{ width: size, height: size, borderRadius: 10, background: "var(--app-accent-surface)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: size / 2, flexShrink: 0 }}>👕</div>;

/**
 * "ຕັ້ງຄ່າສິນຄ້າ" — every product of every shop the owner has. A product
 * another shop has can be put on sale here (all but the stock is copied),
 * one at a time or several picked at once; deleting here deletes it from
 * every shop.
 */
const CatalogModal: React.FC<Props> = ({ isOpen, shopId, shops, canViewFinance, onDismiss, onChanged }) => {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState("all");
  const [deleteFor, setDeleteFor] = useState<CatalogItem | null>(null);
  const [presentToast] = useIonToast();

  // picking several to add
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // adding to this shop
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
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

  function openAdd(list: CatalogItem[]) {
    if (!list.length) return;
    setDrafts(list.map(newDraft));
    setTried(false);
    setAddError(null);
  }

  function closeAdd() {
    if (busy) return;
    setDrafts([]);
  }

  const updateDraft = (key: string, patch: Partial<Draft>) =>
    setDrafts((prev) => prev.map((d) => (d.item.key === key ? { ...d, ...patch } : d)));

  function startSelecting() {
    setSelecting(true);
    setPicked(new Set());
    setFilter("missing");
  }

  function stopSelecting() {
    setSelecting(false);
    setPicked(new Set());
  }

  function togglePick(key: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /** One by one, so a category new to this shop is only made once. */
  async function confirmAdd() {
    if (!drafts.length || busy) return;
    setTried(true);
    const noPrice = drafts.filter((d) => d.price <= 0);
    if (noPrice.length) {
      setAddError(drafts.length > 1 ? `ໃສ່ລາຄາຂາຍ: ${noPrice.map((d) => d.item.canonical.name).join(", ")}` : "ໃສ່ລາຄາຂາຍ");
      return;
    }
    setBusy(true);
    setAddError(null);
    const failed: Draft[] = [];
    let reason = "";
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      setProgress(i + 1);
      try {
        await addToShop(shopId, d.item, { price: d.price, costPrice: d.cost > 0 ? d.cost : undefined, stock: d.stock });
      } catch (err) {
        failed.push(d);
        reason ||= err instanceof Error ? err.message : "ເພີ່ມບໍ່ສຳເລັດ";
      }
    }
    setBusy(false);
    setProgress(0);
    const added = drafts.length - failed.length;
    if (failed.length) {
      // keep only what didn't go in, to try again
      setDrafts(failed);
      setAddError(added ? `ເພີ່ມແລ້ວ ${added} ລາຍການ · ບໍ່ສຳເລັດ ${failed.length}: ${reason}` : reason);
      const left = new Set(failed.map((d) => d.item.key));
      setPicked((prev) => new Set([...prev].filter((k) => left.has(k))));
    } else {
      setDrafts([]);
      stopSelecting();
      presentToast({
        message: added > 1 ? `ເພີ່ມ ${added} ລາຍການໃສ່ ${hereName} ແລ້ວ` : `ເພີ່ມໃສ່ ${hereName} ແລ້ວ`,
        duration: 2000, position: "top", color: "success",
      });
    }
    if (added) {
      onChanged();
      await load();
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

  // picks stay across searches; only what this shop still lacks counts
  const pickedItems = items.filter((i) => picked.has(i.key) && !liveIn(i, shopId));
  const shownAddable = shown.filter((i) => !liveIn(i, shopId));
  const allShownPicked = shownAddable.length > 0 && shownAddable.every((i) => picked.has(i.key));
  function toggleAllShown() {
    setPicked((prev) => {
      const next = new Set(prev);
      for (const i of shownAddable) {
        if (allShownPicked) next.delete(i.key);
        else next.add(i.key);
      }
      return next;
    });
  }

  const stockLeft = (item: CatalogItem) =>
    item.members
      .filter(isLive)
      .map((m) => ({ shop: shopName(m.shopId), n: m.product.variants.reduce((s, v) => s + v.stock, 0) }))
      .filter((x) => x.n > 0);

  const many = drafts.length > 1;

  return (
    <IonModal isOpen={isOpen} onWillPresent={load} onDidDismiss={() => { stopSelecting(); onDismiss(); }}>
      <IonHeader>
        <IonToolbar>
          <IonTitle style={{ fontWeight: 700 }}>ຕັ້ງຄ່າສິນຄ້າ</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onDismiss}>ປິດ</IonButton>
          </IonButtons>
        </IonToolbar>
        <div style={{ padding: "8px 12px 10px", background: "var(--ion-background-color)" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <input
                className="print-bill-input"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ຄົ້ນຫາຊື່ສິນຄ້າ"
                aria-label="ຄົ້ນຫາຊື່ສິນຄ້າ"
              />
            </div>
            <IonButton
              size="small"
              fill={selecting ? "solid" : "outline"}
              color={selecting ? "medium" : "primary"}
              onClick={selecting ? stopSelecting : startSelecting}
              style={{ margin: 0, flexShrink: 0, "--border-radius": "10px", fontWeight: 700 }}
            >
              {selecting ? "ຍົກເລີກ" : "ເລືອກຫຼາຍ"}
            </IonButton>
          </div>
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
          {selecting && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8 }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--ion-color-primary)" }}>
                ເລືອກແລ້ວ {pickedItems.length} ລາຍການ
              </span>
              {shownAddable.length > 0 && (
                <button onClick={toggleAllShown} style={subChip(allShownPicked)}>
                  {allShownPicked ? "ເອົາອອກທັງໝົດ" : `ເລືອກທັງໝົດທີ່ເຫັນ (${shownAddable.length})`}
                </button>
              )}
            </div>
          )}
        </div>
      </IonHeader>

      <IonContent>
        <div style={{ padding: "10px 12px 0", fontSize: "0.74rem", color: "var(--app-text-muted)", lineHeight: 1.5 }}>
          {selecting
            ? <>ແຕະສິນຄ້າເພື່ອເລືອກ — ຄົ້ນຫາ ຫຼື ປ່ຽນໝວດ ແລ້ວເລືອກຕໍ່ໄດ້ ລາຍການທີ່ເລືອກແລ້ວຍັງຢູ່</>
            : <>ສິນຄ້າຂອງທຸກຮ້ານ · ກົດ <b>+ ເພີ່ມ</b> ເພື່ອເອົາມາຂາຍຢູ່ <b>{hereName}</b> — ທຸກຢ່າງຈະຕາມມາ ຍົກເວັ້ນຈຳນວນ (ຕັ້ງເອງ) · ເພີ່ມຫຼາຍລາຍການເທື່ອດຽວ: ກົດ <b>ເລືອກຫຼາຍ</b></>}
        </div>
        {error && <div style={{ color: "var(--app-danger)", fontSize: "0.85rem", fontWeight: 600, padding: 12 }}>{error}</div>}
        {loading && !items.length ? (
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
              const pickable = selecting && !here;
              const isPicked = pickable && picked.has(item.key);
              return (
                <div
                  key={item.key}
                  role={pickable ? "checkbox" : undefined}
                  aria-checked={pickable ? isPicked : undefined}
                  tabIndex={pickable ? 0 : undefined}
                  onClick={pickable ? () => togglePick(item.key) : undefined}
                  onKeyDown={pickable ? (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); togglePick(item.key); } } : undefined}
                  style={{
                    display: "flex", alignItems: "center", gap: 10, padding: 10, borderRadius: 14,
                    background: isPicked ? "var(--app-accent-surface)" : "var(--ion-item-background, #fff)",
                    border: isPicked ? "1.5px solid var(--ion-color-primary)" : "1px solid var(--app-border)",
                    cursor: pickable ? "pointer" : undefined,
                    opacity: selecting && here ? 0.5 : 1,
                  }}
                >
                  {pickable && (
                    <IonIcon
                      icon={isPicked ? checkmarkCircle : ellipseOutline}
                      style={{ fontSize: 24, flexShrink: 0, color: isPicked ? "var(--ion-color-primary)" : "var(--app-text-muted)" }}
                    />
                  )}
                  <Thumb url={c.photoUrl} size={46} />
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
                  ) : !selecting && (
                    <IonButton size="small" onClick={() => openAdd([item])} style={{ margin: 0, "--border-radius": "10px", fontWeight: 700, flexShrink: 0 }}>
                      <IonIcon slot="start" icon={addOutline} /> ເພີ່ມ
                    </IonButton>
                  )}
                  {!selecting && (
                    <button className="print-icon-btn is-danger" title="ລຶບອອກຈາກທຸກຮ້ານ" aria-label={`ລຶບ ${c.name} ອອກຈາກທຸກຮ້ານ`} onClick={() => setDeleteFor(item)}>
                      <IonIcon icon={trashOutline} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </IonContent>

      {selecting && (
        <IonFooter>
          <div style={{ padding: "10px 16px max(env(safe-area-inset-bottom), 12px)", background: "var(--ion-item-background, #fff)", borderTop: "1px solid var(--app-border)" }}>
            <IonButton
              expand="block"
              disabled={!pickedItems.length}
              onClick={() => openAdd(pickedItems)}
              style={{ minHeight: 50, margin: 0, "--border-radius": "14px", fontWeight: 700 }}
            >
              <IonIcon slot="start" icon={addOutline} />
              {pickedItems.length ? `ເພີ່ມ ${pickedItems.length} ລາຍການໃສ່ ${hereName}` : "ເລືອກສິນຄ້າທີ່ຈະເພີ່ມ"}
            </IonButton>
          </div>
        </IonFooter>
      )}

      {/* ── Add to this shop: everything but the stock comes along ── */}
      <IonModal isOpen={drafts.length > 0} canDismiss={!busy} onDidDismiss={closeAdd}>
        <IonHeader>
          <IonToolbar>
            <IonTitle style={{ fontSize: "1rem", fontWeight: 700 }}>
              ເພີ່ມໃສ່ {hereName}{many ? ` · ${drafts.length} ລາຍການ` : ""}
            </IonTitle>
            <IonButtons slot="end">
              <IonButton disabled={busy} onClick={closeAdd}><IonIcon slot="icon-only" icon={closeOutline} /></IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          <div style={{ padding: many ? "12px 12px 16px" : 16, display: "flex", flexDirection: "column", gap: 12 }}>
            {many && (
              <div style={{ fontSize: "0.74rem", color: "var(--app-text-muted)", lineHeight: 1.5 }}>
                ລາຄາເລີ່ມຕົ້ນຕາມຮ້ານທີ່ສ້າງ — ແກ້ໄດ້ ບໍ່ກະທົບຮ້ານອື່ນ · ຈຳນວນເລີ່ມ 0 ຖ້າບໍ່ໃສ່
              </div>
            )}
            {drafts.map((d) => {
              const c = d.item.canonical;
              const from = d.item.origin;
              const bad = tried && d.price <= 0;
              return (
                <div
                  key={d.item.key}
                  style={many ? {
                    padding: 12, borderRadius: 14, display: "flex", flexDirection: "column", gap: 12,
                    background: "var(--ion-item-background, #fff)",
                    border: bad ? "1.5px solid var(--app-danger)" : "1px solid var(--app-border)",
                  } : { display: "flex", flexDirection: "column", gap: 14 }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <Thumb url={c.photoUrl} size={many ? 44 : 56} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: many ? "0.92rem" : "1rem" }}>{c.name}</div>
                      <div style={{ fontSize: "0.76rem", color: "var(--app-text-secondary)" }}>
                        {c.category ?? "ບໍ່ມີໝວດ"} · ຈາກ {shopName(from.shopId)}
                      </div>
                    </div>
                    {many && (
                      <button
                        className="print-icon-btn"
                        title="ເອົາອອກຈາກລາຍການ"
                        aria-label={`ເອົາ ${c.name} ອອກຈາກລາຍການ`}
                        disabled={busy}
                        onClick={() => setDrafts((prev) => prev.filter((x) => x.item.key !== d.item.key))}
                      >
                        <IonIcon icon={closeOutline} />
                      </button>
                    )}
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: canViewFinance ? "1fr 1fr" : "1fr", gap: 10 }}>
                    <label>
                      <span style={{ ...fieldLabel, color: bad ? "var(--app-danger)" : fieldLabel.color }}>ລາຄາຂາຍ (ກີບ)</span>
                      <NumInput
                        value={d.price}
                        onChange={(n) => updateDraft(d.item.key, { price: n })}
                        placeholder="0"
                        style={{ ...numBox, ...(bad ? { borderColor: "var(--app-danger)" } : {}) }}
                      />
                    </label>
                    {canViewFinance && (
                      <label>
                        <span style={fieldLabel}>ລາຄາຕົ້ນທຶນ (ກີບ)</span>
                        <NumInput value={d.cost} onChange={(n) => updateDraft(d.item.key, { cost: n })} placeholder="0" style={numBox} />
                      </label>
                    )}
                  </div>
                  {!many && (
                    <div style={{ fontSize: "0.72rem", color: "var(--app-text-muted)", marginTop: -8 }}>
                      ຄ່າເລີ່ມຕົ້ນຕາມ {shopName(from.shopId)} ({fmtK(from.product.price)} ກີບ) — ແກ້ໄດ້ ບໍ່ກະທົບຮ້ານອື່ນ
                    </div>
                  )}

                  <div>
                    <div style={{ fontSize: "0.8rem", fontWeight: 800, marginBottom: 6 }}>ຈຳນວນເລີ່ມຕົ້ນ</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 8 }}>
                      {d.item.variants.map((v) => {
                        const k = variantKey(v);
                        return (
                          <div key={k} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: "0.85rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {fmtVariant(v.size, v.color) || "ທົ່ວໄປ"}
                            </span>
                            <div style={{ width: 76, flexShrink: 0 }}>
                              <NumInput
                                value={d.stock[k] ?? 0}
                                onChange={(n) => updateDraft(d.item.key, { stock: { ...d.stock, [k]: n } })}
                                placeholder="0"
                                style={{ ...numBox, textAlign: "right" }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
            {addError && <div style={{ color: "var(--app-danger)", fontSize: "0.85rem", fontWeight: 700 }}>{addError}</div>}
          </div>
        </IonContent>
        <IonFooter>
          <div style={{ padding: "10px 16px max(env(safe-area-inset-bottom), 12px)", background: "var(--ion-item-background, #fff)", borderTop: "1px solid var(--app-border)" }}>
            <IonButton expand="block" disabled={busy || !drafts.length} onClick={confirmAdd} style={{ minHeight: 50, margin: 0, "--border-radius": "14px", fontWeight: 700 }}>
              {busy
                ? <><IonSpinner name="crescent" />{many && <span style={{ marginLeft: 8 }}>{progress}/{drafts.length}</span>}</>
                : many ? `ເພີ່ມ ${drafts.length} ລາຍການໃສ່ ${hereName}` : `ເພີ່ມໃສ່ ${hereName}`}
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
