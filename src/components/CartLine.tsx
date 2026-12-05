import { useState } from "react";
import { IonIcon } from "@ionic/react";
import { addOutline, createOutline, removeOutline, trashOutline } from "ionicons/icons";
import type { SaleItem } from "../data/types";
import { fmtK } from "../utils/format";
import { itemLabel } from "../utils/shipment";
import "./printUi.css";

interface Props {
  item: SaleItem;
  canEditPrice: boolean;
  /** The most this line may hold (stock left) — no ceiling when left out. */
  maxQty?: number;
  /** A price may stay at 0; otherwise an emptied price goes back to the original. */
  allowZeroPrice?: boolean;
  onPrice: (price: number) => void;
  onQty: (qty: number) => void;
  onRemove: () => void;
}

/**
 * One picked line: price box (editable when allowed), −/typed quantity/+, delete.
 * Used by the Sell page's cart and the print page's product picker.
 */
const CartLine: React.FC<Props> = ({ item: it, canEditPrice, maxQty, allowZeroPrice = false, onPrice, onQty, onRemove }) => {
  const changed = it.unitPrice !== it.originalPrice;
  const belowCost = (it.costPrice ?? 0) > 0 && it.unitPrice < (it.costPrice ?? 0);
  const label = itemLabel(it);
  const atMax = maxQty != null && it.quantity >= maxQty;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.82rem" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {it.isBundle ? "🎁 " : ""}{label}
          {it.isGift && (
            <span style={{
              marginLeft: 6, fontSize: "0.65rem", fontWeight: 700, padding: "1px 6px", borderRadius: 20,
              background: "var(--app-accent-surface)", color: "var(--ion-color-primary)", border: "1px solid var(--app-accent-border)",
            }}>ຂອງແຖມ</span>
          )}
        </div>
        {canEditPrice ? (
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2, flexWrap: "wrap" }}>
            <label style={{
              display: "inline-flex", alignItems: "center", gap: 3, height: 28, padding: "0 8px", borderRadius: 8, cursor: "text",
              border: `1.5px solid ${belowCost ? "var(--app-danger)" : changed ? "var(--app-warning)" : "var(--ion-color-primary)"}`,
              background: changed ? "var(--app-warning-surface)" : "var(--app-accent-surface)",
            }}>
              <IonIcon icon={createOutline} style={{ fontSize: 13, color: "var(--app-text-secondary)", flexShrink: 0 }} />
              <input
                type="text"
                inputMode="numeric"
                aria-label={`ລາຄາ ${label}`}
                value={it.unitPrice > 0 ? fmtK(it.unitPrice) : ""}
                placeholder="0"
                onFocus={(e) => e.target.select()}
                onChange={(e) => onPrice(Math.max(0, parseInt(e.target.value.replace(/[^0-9]/g, ""), 10) || 0))}
                onBlur={() => { if (!allowZeroPrice && it.unitPrice <= 0) onPrice(it.originalPrice); }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                style={{
                  width: 84, border: "none", outline: "none", background: "transparent", textAlign: "right",
                  fontFamily: "inherit", fontSize: "0.82rem", fontWeight: 800,
                  color: belowCost ? "var(--app-danger)" : changed ? "var(--app-warning)" : "var(--ion-color-primary)",
                }}
              />
            </label>
            <span style={{ fontSize: "0.72rem", color: "var(--app-text-muted)" }}>
              × {it.quantity} = {fmtK(it.unitPrice * it.quantity)}
            </span>
            {changed && (
              <button
                type="button"
                onClick={() => onPrice(it.originalPrice)}
                style={{ background: "none", border: "none", padding: 0, fontFamily: "inherit", fontSize: "0.7rem", fontWeight: 700, color: "var(--ion-color-primary)", cursor: "pointer" }}
              >
                ຄືນ {fmtK(it.originalPrice)}
              </button>
            )}
            {belowCost && <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--app-danger)" }}>ຕ່ຳກວ່າຕົ້ນທຶນ</span>}
          </div>
        ) : (
          <div style={{ fontSize: "0.72rem", color: "var(--app-text-muted)" }}>
            {fmtK(it.unitPrice)} × {it.quantity} = {fmtK(it.unitPrice * it.quantity)}
          </div>
        )}
      </div>
      <button className="print-icon-btn" title="ລົດ" aria-label="ລົດຈຳນວນ" disabled={it.quantity <= 1} onClick={() => onQty(it.quantity - 1)}>
        <IonIcon icon={removeOutline} />
      </button>
      <QtyInput value={it.quantity} max={maxQty} label={`ຈຳນວນ ${label}`} onChange={onQty} />
      <button className="print-icon-btn" title="ເພີ່ມ" aria-label="ເພີ່ມຈຳນວນ" disabled={atMax} onClick={() => onQty(it.quantity + 1)}>
        <IonIcon icon={addOutline} />
      </button>
      <button className="print-icon-btn is-danger" title="ລຶບ" aria-label={`ລຶບ ${label}`} onClick={onRemove}>
        <IonIcon icon={trashOutline} />
      </button>
    </div>
  );
};

/** The quantity, typed straight in — kept within 1…max; an emptied box goes back on leaving it. */
function QtyInput({ value, max, label, onChange }: { value: number; max?: number; label: string; onChange: (n: number) => void }) {
  // What's being typed — the box may be empty for a moment while typing.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={draft ?? String(value)}
      onFocus={(e) => {
        setDraft(String(value));
        e.target.select();
      }}
      onChange={(e) => {
        let typed = e.target.value.replace(/[^0-9]/g, "").slice(0, 4);
        const n = parseInt(typed, 10);
        if (n > 0) {
          const kept = max != null ? Math.min(n, Math.max(1, max)) : n;
          if (kept !== n) typed = String(kept);
          onChange(kept);
        }
        setDraft(typed);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      style={{
        width: 42, height: 32, flexShrink: 0, boxSizing: "border-box", textAlign: "center",
        border: "1.5px solid var(--app-border)", borderRadius: 9, outline: "none",
        background: "var(--app-surface)", color: "var(--ion-text-color)",
        fontFamily: "inherit", fontSize: "0.9rem", fontWeight: 800,
      }}
    />
  );
}

export default CartLine;
