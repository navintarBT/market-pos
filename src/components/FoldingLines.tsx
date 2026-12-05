import { Fragment, useState } from "react";
import { IonIcon } from "@ionic/react";
import { chevronDownOutline, chevronUpOutline } from "ionicons/icons";

interface Props {
  rows: { key: string; node: React.ReactNode }[];
  /** The row kept in view while folded — the one just added. Falls back to the last row. */
  latestKey?: string | null;
  /** Fold once there are more rows than this. */
  foldAfter?: number;
}

/**
 * The picked lines under a product grid. A few lines show in full; past
 * `foldAfter` they fold to the latest one plus "see all", so the list
 * doesn't keep pushing the grid up as the cart grows.
 */
const FoldingLines: React.FC<Props> = ({ rows, latestKey, foldAfter = 3 }) => {
  const [open, setOpen] = useState(false);
  const foldable = rows.length > foldAfter;
  const folded = foldable && !open;
  const latest = rows.find((r) => r.key === latestKey) ?? rows[rows.length - 1];
  const shown = folded && latest ? [latest] : rows;

  return (
    <div style={{ marginBottom: 8 }}>
      {foldable && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          style={{
            width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
            margin: "0 0 6px", padding: "4px 0", border: "none", background: "none", cursor: "pointer",
            fontFamily: "inherit", fontSize: "0.76rem", fontWeight: 700, color: "var(--ion-color-primary)",
          }}
        >
          <IonIcon icon={open ? chevronDownOutline : chevronUpOutline} style={{ fontSize: 14 }} />
          {open ? "ຍໍ່ລົງ" : `ເບິ່ງທັງໝົດ ${rows.length} ລາຍການ`}
        </button>
      )}
      <div style={{
        display: "flex", flexDirection: "column", gap: 8, overflowY: "auto",
        maxHeight: foldable && open ? "min(50vh, 420px)" : "min(30vh, 230px)",
      }}>
        {shown.map((r) => <Fragment key={r.key}>{r.node}</Fragment>)}
      </div>
    </div>
  );
};

export default FoldingLines;
