import {
  IonModal, IonHeader, IonToolbar, IonTitle, IonContent,
  IonButtons, IonButton, IonIcon,
} from "@ionic/react";
import { closeOutline, trashOutline } from "ionicons/icons";
import type { Product } from "../data/types";
import { fmtK } from "../utils/format";

interface Props {
  product: Product | null;
  canViewFinance: boolean;
  canDelete?: boolean;
  onDismiss: () => void;
  onDelete?: () => void;
}

const ProductDetailSheet: React.FC<Props> = ({ product, canViewFinance, canDelete, onDismiss, onDelete }) => {
  if (!product) return null;

  const totalStock = product.variants.reduce((s, v) => s + v.stock, 0);
  const hasCost = canViewFinance && product.costPrice != null && product.costPrice > 0;
  const profit = hasCost ? product.price - (product.costPrice ?? 0) : 0;

  return (
    <IonModal isOpen={!!product} onDidDismiss={onDismiss}>
      <IonHeader>
        <IonToolbar>
          <IonTitle style={{ fontWeight: 700 }}>{product.name}</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onDismiss}>
              <IonIcon slot="icon-only" icon={closeOutline} />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        {/* Fixed-height image area */}
        <div style={{ height: 200, overflow: "hidden", flexShrink: 0, background: "var(--app-surface-alt)" }}>
          {product.photoUrl ? (
            <img
              src={product.photoUrl}
              alt={product.name}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          ) : (
            <div style={{
              height: "100%",
              background: "linear-gradient(135deg, var(--app-accent-border), var(--app-accent-strong))",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 72,
            }}>
              👕
            </div>
          )}
        </div>

        <div style={{ padding: "20px 16px 32px" }}>
          {/* Name + category */}
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 14 }}>
            <p style={{ margin: 0, fontWeight: 800, fontSize: "1.2rem", color: "var(--ion-text-color)", flex: 1, lineHeight: 1.3 }}>
              {product.name}
            </p>
            {product.category && (
              <span style={{
                marginLeft: 10, flexShrink: 0,
                background: "var(--app-surface-alt)", color: "var(--app-text-secondary)",
                fontSize: "0.7rem", fontWeight: 700,
                padding: "3px 10px", borderRadius: 20,
              }}>
                {product.category}
              </span>
            )}
          </div>

          {/* Price info */}
          <div style={{
            display: "grid",
            gridTemplateColumns: hasCost ? "1fr 1fr 1fr" : "1fr",
            gap: 8, marginBottom: 20,
          }}>
            <div style={{ background: "var(--app-accent-surface)", borderRadius: 12, padding: "12px 14px" }}>
              <p style={{ margin: 0, fontSize: "0.65rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>ລາຄາຂາຍ</p>
              <p style={{ margin: "4px 0 0", fontSize: "1.15rem", fontWeight: 800, color: "var(--ion-color-primary)" }}>
                {fmtK(product.price)} ກີບ
              </p>
            </div>
            {hasCost && (
              <>
                <div style={{ background: "var(--app-cost-surface)", borderRadius: 12, padding: "12px 14px" }}>
                  <p style={{ margin: 0, fontSize: "0.65rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>ຕົ້ນທຶນ</p>
                  <p style={{ margin: "4px 0 0", fontSize: "1.15rem", fontWeight: 800, color: "var(--app-cost)" }}>
                    {fmtK(product.costPrice ?? 0)} ກີບ
                  </p>
                </div>
                <div style={{ background: "var(--app-success-surface)", borderRadius: 12, padding: "12px 14px" }}>
                  <p style={{ margin: 0, fontSize: "0.65rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>ກຳໄລ</p>
                  <p style={{ margin: "4px 0 0", fontSize: "1.15rem", fontWeight: 800, color: "var(--app-success)" }}>
                    {fmtK(profit)} ກີບ
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Variants table */}
          <p style={{ margin: "0 0 8px", fontSize: "0.78rem", fontWeight: 700, color: "var(--app-text-secondary)" }}>
            ລາຍການສີ/ໄຊສ໌
          </p>
          <div style={{ borderRadius: 12, overflow: "hidden", border: "1px solid var(--app-surface-alt)" }}>
            {/* Table header */}
            <div style={{
              display: "grid", gridTemplateColumns: "1fr 1fr 80px",
              background: "var(--app-surface-alt)", padding: "8px 14px",
            }}>
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--app-text-secondary)" }}>ໄຊສ໌</span>
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--app-text-secondary)" }}>ສີ</span>
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--app-text-secondary)", textAlign: "right" }}>ສະຕ໋ອກ</span>
            </div>

            {/* Variant rows */}
            {product.variants.map((v, i) => {
              const empty = v.stock === 0;
              const low = !empty && v.stock <= (v.minStock ?? 5);
              return (
                <div
                  key={i}
                  style={{
                    display: "grid", gridTemplateColumns: "1fr 1fr 80px",
                    padding: "10px 14px",
                    borderTop: i > 0 ? "1px solid var(--app-surface-alt)" : "none",
                    background: empty ? "var(--app-danger-surface)" : "var(--app-surface)",
                  }}
                >
                  <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--ion-text-color)" }}>{v.size}</span>
                  <span style={{ fontSize: "0.85rem", color: "var(--app-text-secondary)" }}>{v.color}</span>
                  <div style={{ textAlign: "right" }}>
                    <span style={{
                      fontSize: "0.8rem", fontWeight: 700,
                      color: empty ? "var(--app-danger)" : low ? "var(--app-warning)" : "var(--app-success)",
                    }}>
                      {empty ? "ໝົດ" : v.stock}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Total stock summary */}
          <div style={{
            marginTop: 14,
            background: totalStock === 0 ? "var(--app-danger-surface)" : "var(--app-success-surface)",
            borderRadius: 12, padding: "12px 16px",
            display: "flex", justifyContent: "space-between", alignItems: "center",
          }}>
            <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--app-text-secondary)" }}>ສະຕ໋ອກທັງໝົດ</span>
            <span style={{
              fontSize: "1.1rem", fontWeight: 800,
              color: totalStock === 0 ? "var(--app-danger)" : "var(--app-success)",
            }}>
              {totalStock === 0 ? "ໝົດສະຕ໋ອກ" : `${totalStock} ຊີ້ນ`}
            </span>
          </div>

          {canDelete && (
            <button
              onClick={onDelete}
              style={{
                width: "100%", marginTop: 24, padding: "13px 16px",
                borderRadius: 12, border: "1.5px solid var(--app-danger)",
                background: "var(--app-danger-surface)", color: "var(--app-danger)",
                fontSize: "0.9rem", fontWeight: 700, cursor: "pointer",
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              }}
            >
              <IonIcon icon={trashOutline} style={{ fontSize: 18 }} />
              ລຶບສິນຄ້ານີ້
            </button>
          )}
        </div>
      </IonContent>
    </IonModal>
  );
};

export default ProductDetailSheet;
