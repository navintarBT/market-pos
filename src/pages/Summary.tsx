import { useState, useCallback, useEffect } from "react";
import {
  IonPage, IonHeader, IonToolbar, IonTitle, IonContent,
  IonRefresher, IonRefresherContent,
  IonSpinner, IonButtons, IonMenuButton, useIonViewWillEnter,
} from "@ionic/react";
import { useAuth } from "../context/AuthContext";
import { getSalesByDateRange } from "../data/saleRepository";
import { getExpensesByDateRange } from "../data/expenseRepository";
import { isShopScopedExpenseCategory } from "../data/expenseCategoryRepository";
import { getIncomesByDateRange } from "../data/incomeRepository";
import { getReturnsByDateRange } from "../data/returnRepository";
import { getProducts } from "../data/productRepository";
import { getWalletBalances } from "../data/walletRepository";
import type { Sale, Product, ReturnRecord, Income, Expense } from "../data/types";
import { fmtK } from "../utils/format";
import ShopHeaderTag from "../components/ShopHeaderTag";
import WalletCard from "../components/WalletCard";
import DateRangeFilter, { todayStr as getTodayStr, monthStartStr as getMonthStartStr } from "../components/DateRangeFilter";

function parseRange(from: string, to: string): [Date, Date] {
  const f = new Date(from); f.setHours(0, 0, 0, 0);
  const t = new Date(to);   t.setHours(23, 59, 59, 999);
  return [f, t];
}

type InnerTab = "today" | "monthly";
type SubSection = "sales" | "inventory" | "returns";

const Summary: React.FC = () => {
  const { shopId, features } = useAuth();
  const todayStr      = getTodayStr();
  const monthStartStr = getMonthStartStr();

  const showToday   = features.returnSummaryEnabled;
  const showMonthly = features.monthlySummaryEnabled;
  // The "ສະຫຼຸບການເງິນ" tab specifically also needs the ledger feature — unlike
  // showMonthly (used by ຍອດຕີກັບ and the monthly data loader), which is unrelated.
  const showFinanceSummary = showMonthly && features.ledgerEnabled;

  const [activeTab, setActiveTab] = useState<InnerTab>(showToday ? "today" : "monthly");

  // ── Today section state ──────────────────────────────────────────────
  const [tFrom, setTFrom] = useState(monthStartStr);
  const [tTo,   setTTo]   = useState(todayStr);
  const [todaySales,    setTodaySales]    = useState<Sale[]>([]);
  const [todayExpenses, setTodayExpenses] = useState(0);
  const [todayReturns,  setTodayReturns]  = useState<ReturnRecord[]>([]);
  const [products,      setProducts]      = useState<Product[]>([]);
  const [todayLoading,  setTodayLoading]  = useState(false);
  const [activeSub,     setActiveSub]     = useState<SubSection>("sales");

  // ── Monthly section state ────────────────────────────────────────────
  const [mFrom, setMFrom] = useState(monthStartStr);
  const [mTo,   setMTo]   = useState(todayStr);
  const [monthSales,    setMonthSales]    = useState<Sale[]>([]);
  const [monthExpenses, setMonthExpenses] = useState(0);
  const [monthReturns,  setMonthReturns]  = useState<ReturnRecord[]>([]);
  const [monthLoading,  setMonthLoading]  = useState(false);

  // ── Wallet state — all-time balances ─────────────────────────────────
  const [walletLoading, setWalletLoading] = useState(true);
  const [cashBalance, setCashBalance] = useState(0);
  const [transferBalance, setTransferBalance] = useState(0);
  const [codOutstanding, setCodOutstanding] = useState(0);

  const loadWallet = useCallback(async () => {
    if (!shopId) return;
    setWalletLoading(true);
    try {
      const balances = await getWalletBalances(shopId);
      setCashBalance(balances.cashBalance);
      setTransferBalance(balances.transferBalance);
      setCodOutstanding(balances.codOutstanding);
    } finally {
      setWalletLoading(false);
    }
  }, [shopId]);

  // ── Finance section state (income/expense for "ສະຫຼຸບການເງິນ" tab) ────
  const [finFrom, setFinFrom] = useState(monthStartStr);
  const [finTo,   setFinTo]   = useState(todayStr);
  const [finIncomes,  setFinIncomes]  = useState<Income[]>([]);
  const [finExpenses, setFinExpenses] = useState<Expense[]>([]);
  const [finLoading,  setFinLoading]  = useState(false);

  const loadFinance = useCallback(async () => {
    if (!shopId) return;
    setFinLoading(true);
    try {
      const [from, to] = parseRange(finFrom, finTo);
      const [incs, exps] = await Promise.all([
        getIncomesByDateRange(shopId, from, to),
        getExpensesByDateRange(shopId, from, to),
      ]);
      setFinIncomes(incs);
      setFinExpenses(exps);
    } finally {
      setFinLoading(false);
    }
  }, [shopId, finFrom, finTo]);

  // ── Loaders ──────────────────────────────────────────────────────────
  const loadToday = useCallback(async () => {
    if (!shopId) return;
    setTodayLoading(true);
    try {
      const [from, to] = parseRange(tFrom, tTo);
      const [s, exps, rets, prods] = await Promise.all([
        getSalesByDateRange(shopId, from, to),
        getExpensesByDateRange(shopId, from, to),
        getReturnsByDateRange(shopId, from, to),
        getProducts(shopId),
      ]);
      setTodaySales(s);
      setTodayExpenses(exps.filter((e) => isShopScopedExpenseCategory(e.category)).reduce((sum, e) => sum + e.amount, 0));
      setTodayReturns(rets);
      setProducts(prods);
    } finally {
      setTodayLoading(false);
    }
  }, [shopId, tFrom, tTo]);

  const loadMonthly = useCallback(async () => {
    if (!shopId) return;
    setMonthLoading(true);
    try {
      const [from, to] = parseRange(mFrom, mTo);
      const [s, exps, rets] = await Promise.all([
        getSalesByDateRange(shopId, from, to),
        getExpensesByDateRange(shopId, from, to),
        getReturnsByDateRange(shopId, from, to),
      ]);
      setMonthSales(s);
      setMonthExpenses(exps.filter((e) => isShopScopedExpenseCategory(e.category)).reduce((sum, e) => sum + e.amount, 0));
      setMonthReturns(rets);
    } finally {
      setMonthLoading(false);
    }
  }, [shopId, mFrom, mTo]);

  useEffect(() => { if (showToday)   loadToday();   }, [loadToday]);
  useEffect(() => { if (showMonthly) loadMonthly(); }, [loadMonthly]);
  useEffect(() => { if (showFinanceSummary) loadFinance();  }, [loadFinance]);
  useEffect(() => { loadWallet(); }, [loadWallet]);

  useIonViewWillEnter(() => {
    if (showToday)   loadToday();
    if (showMonthly) loadMonthly();
    if (showFinanceSummary) loadFinance();
    loadWallet();
  }, [showToday, showMonthly, showFinanceSummary, loadToday, loadMonthly, loadFinance, loadWallet]);

  async function handleRefresh(e: CustomEvent) {
    await Promise.all([
      showToday   ? loadToday()   : Promise.resolve(),
      showMonthly ? loadMonthly() : Promise.resolve(),
      showFinanceSummary ? loadFinance() : Promise.resolve(),
      loadWallet(),
    ]);
    (e.target as HTMLIonRefresherElement).complete();
  }

  // ── Today calculations ───────────────────────────────────────────────
  const tRevenue    = todaySales.reduce((s, t) => s + t.total, 0);
  const tCash       = todaySales.filter(s => s.paymentType === "cash").reduce((s, t) => s + t.total, 0);
  const tQR         = todaySales.filter(s => s.paymentType === "qr").reduce((s, t) => s + t.total, 0);
  const tCod        = todaySales.filter(s => s.paymentType === "cod").reduce((s, t) => s + t.total, 0);
  const tDiscount   = todaySales.reduce((s, sale) =>
    s + sale.items.reduce((is, item) => {
      if (item.isGift) return is;
      return is + ((item.originalPrice ?? item.unitPrice) - item.unitPrice) * item.quantity;
    }, 0), 0);
  const tCost       = todaySales.reduce((s, sale) =>
    s + sale.items.reduce((is, item) => is + ((item.costPrice ?? 0) * item.quantity), 0), 0);
  const tGross      = tRevenue - tCost;
  // Net profit must account for same-day returns (mirrors mNetProfit below) —
  // otherwise a return processed today doesn't reduce "today's" profit until
  // it shows up in the monthly tab.
  const tRetRevenue = todayReturns.reduce((s, r) => s + (r.sellingPrice ?? 0) * r.quantity, 0);
  const tRetCost    = todayReturns.reduce((s, r) => s + r.costPrice * r.quantity, 0);
  const tNet        = (tRevenue - tRetRevenue) - (tCost - tRetCost) - todayExpenses;
  const tHasCost    = todaySales.some(sale => sale.items.some(item => item.costPrice));
  const tLoss       = todaySales.reduce((s, sale) =>
    s + sale.items.reduce((is, item) => {
      if (!item.isGift && item.costPrice != null && item.unitPrice < item.costPrice)
        return is + (item.costPrice - item.unitPrice) * item.quantity;
      return is;
    }, 0), 0);

  const invProducts   = products.filter(p => p.costPrice != null && p.costPrice > 0);
  const hasInvCost    = invProducts.length > 0;
  const invUnits      = products.reduce((s, p) => s + p.variants.reduce((vs, v) => vs + v.stock, 0), 0);
  const invSellTotal  = products.reduce((s, p) => {
    const stock = p.variants.reduce((vs, v) => vs + v.stock, 0);
    return s + p.price * stock;
  }, 0);
  const invCostTotal  = invProducts.reduce((s, p) => {
    const stock = p.variants.reduce((vs, v) => vs + v.stock, 0);
    return s + (p.costPrice ?? 0) * stock;
  }, 0);
  const invProfTotal  = invProducts.reduce((s, p) => {
    const stock = p.variants.reduce((vs, v) => vs + v.stock, 0);
    return s + (p.price - (p.costPrice ?? 0)) * stock;
  }, 0);
  const costPct   = invSellTotal > 0 ? Math.round((invCostTotal / invSellTotal) * 100) : 0;
  const profitPct = 100 - costPct;

  // ── Monthly calculations ─────────────────────────────────────────────
  const mRevenue    = monthSales.reduce((s, t) => s + t.total, 0);
  const mCost       = monthSales.reduce((s, sale) =>
    s + sale.items.reduce((is, item) => is + ((item.costPrice ?? 0) * item.quantity), 0), 0);
  const mDiscount   = monthSales.reduce((s, sale) =>
    s + sale.items.reduce((is, item) => {
      if (item.isGift) return is;
      return is + ((item.originalPrice ?? item.unitPrice) - item.unitPrice) * item.quantity;
    }, 0), 0);
  const mHasCost    = monthSales.some(sale => sale.items.some(item => item.costPrice));
  const mRetRevenue = monthReturns.reduce((s, r) => s + (r.sellingPrice ?? 0) * r.quantity, 0);
  const mRetCost    = monthReturns.reduce((s, r) => s + r.costPrice * r.quantity, 0);
  const mRetProfit  = mRetRevenue - mRetCost;
  const hasReturns  = monthReturns.length > 0;
  const mNetRevenue = mRevenue - mRetRevenue;
  const mNetCost    = mCost - mRetCost;
  const mGross      = mRevenue - mCost;
  const mNetProfit  = mNetRevenue - mNetCost - monthExpenses;

  // ── Finance section calculations ────────────────────────────────────
  const finIncomeTotal    = finIncomes.reduce((s, i) => s + i.amount, 0);
  const finIncomeCash     = finIncomes.filter(i => i.paymentType === "cash").reduce((s, i) => s + i.amount, 0);
  const finIncomeTransfer = finIncomes.filter(i => i.paymentType === "transfer").reduce((s, i) => s + i.amount, 0);
  const finIncomeCod      = finIncomes.filter(i => i.paymentType === "cod").reduce((s, i) => s + i.amount, 0);

  const finExpenseTotal    = finExpenses.reduce((s, e) => s + e.amount, 0);
  const finExpenseShop     = finExpenses.filter(e => isShopScopedExpenseCategory(e.category)).reduce((s, e) => s + e.amount, 0);
  const finExpenseBusiness = finExpenses.filter(e => e.category === "capital").reduce((s, e) => s + e.amount, 0);
  const finExpensePersonal = finExpenses.filter(e => e.category === "general").reduce((s, e) => s + e.amount, 0);

  const finNet = finIncomeTotal - finExpenseTotal;

  // ── Shared sub-components ────────────────────────────────────────────
  function Row({ label, value, bg, color, bold }: {
    label: string; value: string; bg: string; color: string; bold?: boolean;
  }) {
    return (
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "center",
        background: bg, borderRadius: 9, padding: "7px 11px",
      }}>
        <span style={{ fontSize: "0.76rem", fontWeight: bold ? 700 : 600, color }}>{label}</span>
        <span style={{ fontSize: bold ? "0.9rem" : "0.84rem", fontWeight: 800, color }}>{value}</span>
      </div>
    );
  }

  // ── Today section render ─────────────────────────────────────────────
  function renderToday() {
    if (todayLoading) return (
      <div style={{ display: "flex", justifyContent: "center", padding: 40 }}>
        <IonSpinner name="crescent" color="primary" />
      </div>
    );

    const navCards = [
      { id: "sales" as SubSection, icon: "💰", label: "ຍອດຂາຍ", color: "var(--ion-color-primary)", bg: "var(--app-accent-surface)" },
      { id: "inventory" as SubSection, icon: "📦", label: "ຍອດເງິນຄ້າງ", color: "var(--app-warning)", bg: "var(--app-cost-surface)" },
      ...(showMonthly ? [{
        id: "returns" as SubSection, icon: "📊", label: "ສະຫຼຸບລວມ", color: "var(--app-danger)", bg: "var(--app-danger-surface)",
      }] : []),
    ];

    return (
      <>
        {activeSub === "returns"
          ? <DateRangeFilter from={mFrom} to={mTo} setFrom={setMFrom} setTo={setMTo} />
          : <DateRangeFilter from={tFrom} to={tTo} setFrom={setTFrom} setTo={setTTo} />}

        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          {navCards.map(card => {
            const isActive = activeSub === card.id;
            return (
              <button key={card.id} onClick={() => setActiveSub(card.id)} style={{
                flex: 1,
                display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
                background: isActive ? card.bg : "var(--app-surface)",
                border: `2px solid ${isActive ? card.color : "var(--app-surface-alt)"}`,
                borderRadius: 12, padding: "10px 6px",
                cursor: "pointer", transition: "all 0.15s",
                boxShadow: isActive ? `0 4px 14px ${card.color}30` : "0 1px 4px rgba(0,0,0,0.06)",
              }}>
                <span style={{ fontSize: 20 }}>{card.icon}</span>
                <span style={{ fontSize: "0.74rem", fontWeight: 700, color: isActive ? card.color : "var(--ion-text-color)" }}>
                  {card.label}
                </span>
              </button>
            );
          })}
        </div>

        <div style={{ background: "var(--app-surface)", borderRadius: 16, padding: "14px 14px", boxShadow: "0 2px 12px rgba(0,0,0,0.07)" }}>
          {activeSub === "sales" ? (
            <>
              <div style={{
                display: "flex", justifyContent: "space-between", alignItems: "center",
                background: "linear-gradient(135deg, var(--ion-color-primary), #c25e1e)",
                borderRadius: 12, padding: "11px 14px", marginBottom: 8, color: "#fff",
              }}>
                <div>
                  <p style={{ margin: 0, fontSize: "0.73rem", opacity: 0.85 }}>ຍອດຂາຍທັງໝົດ</p>
                  <p style={{ margin: "2px 0 0", fontSize: "1.4rem", fontWeight: 800, letterSpacing: "-0.5px" }}>
                    {fmtK(tRevenue)} ກີບ
                  </p>
                </div>
                <span style={{ fontSize: "0.73rem", opacity: 0.8 }}>{todaySales.length} ລາຍການ</span>
              </div>

              {todaySales.length > 0 && (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginBottom: tDiscount > 0 ? 6 : 8 }}>
                    <div style={{ background: "var(--app-success-surface)", borderRadius: 9, padding: "7px 8px" }}>
                      <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>💵 ສົດ</p>
                      <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-success)" }}>{fmtK(tCash)} ກີບ</p>
                    </div>
                    <div style={{ background: "var(--app-info-surface)", borderRadius: 9, padding: "7px 8px" }}>
                      <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>📱 ໂອນ</p>
                      <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-info)" }}>{fmtK(tQR)} ກີບ</p>
                    </div>
                    <div style={{ background: "var(--app-warning-surface)", borderRadius: 9, padding: "7px 8px" }}>
                      <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>📦 COD</p>
                      <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-warning)" }}>{fmtK(tCod)} ກີບ</p>
                    </div>
                  </div>
                  {tDiscount > 0 && (
                    <div style={{
                      display: "flex", justifyContent: "space-between", alignItems: "center",
                      background: "var(--app-discount-surface)", borderRadius: 9, padding: "7px 10px", marginBottom: 8,
                    }}>
                      <span style={{ fontSize: "0.73rem", fontWeight: 600, color: "var(--app-discount)" }}>🏷️ ສ່ວນຫຼຸດທີ່ໃຫ້</span>
                      <span style={{ fontSize: "0.84rem", fontWeight: 800, color: "var(--app-discount)" }}>−{fmtK(tDiscount)} ກີບ</span>
                    </div>
                  )}
                </>
              )}

              {tHasCost && (
                <>
                  <div style={{ height: 1, background: "var(--app-surface-alt)", margin: "2px 0 8px" }} />
                  <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--app-cost-surface)", borderRadius: 9, padding: "7px 10px" }}>
                      <span style={{ fontSize: "0.73rem", fontWeight: 600, color: "var(--app-cost)" }}>🏷️ ຕົ້ນທຶນສິນຄ້າ</span>
                      <span style={{ fontSize: "0.84rem", fontWeight: 800, color: "var(--app-cost)" }}>{fmtK(tCost)} ກີບ</span>
                    </div>
                    {tLoss > 0 ? (
                      <>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--app-success-surface)", borderRadius: 9, padding: "7px 10px" }}>
                          <span style={{ fontSize: "0.73rem", fontWeight: 600, color: "var(--app-success)" }}>📊 ກຳໄລ (ກ່ອນຫັກຂາດທຶນ)</span>
                          <span style={{ fontSize: "0.84rem", fontWeight: 800, color: "var(--app-success)" }}>{fmtK(tGross + tLoss)} ກີບ</span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--app-danger-surface)", borderRadius: 9, padding: "7px 10px" }}>
                          <span style={{ fontSize: "0.73rem", fontWeight: 600, color: "var(--app-danger)" }}>📉 ຂາດທຶນຈາກການຂາຍ</span>
                          <span style={{ fontSize: "0.84rem", fontWeight: 800, color: "var(--app-danger)" }}>−{fmtK(tLoss)} ກີບ</span>
                        </div>
                      </>
                    ) : (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: tGross >= 0 ? "var(--app-success-surface)" : "var(--app-danger-surface)", borderRadius: 9, padding: "7px 10px" }}>
                        <span style={{ fontSize: "0.73rem", fontWeight: 600, color: tGross >= 0 ? "var(--app-success)" : "var(--app-danger)" }}>📊 ກຳໄລຂັ້ນຕົ້ນ</span>
                        <span style={{ fontSize: "0.84rem", fontWeight: 800, color: tGross >= 0 ? "var(--app-success)" : "var(--app-danger)" }}>{fmtK(tGross)} ກີບ</span>
                      </div>
                    )}
                    {todayExpenses > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--app-neutral-surface)", borderRadius: 9, padding: "7px 10px" }}>
                        <span style={{ fontSize: "0.73rem", fontWeight: 600, color: "var(--app-text-secondary)" }}>📋 ລາຍຈ່າຍຮ້ານ</span>
                        <span style={{ fontSize: "0.84rem", fontWeight: 800, color: "var(--app-text-secondary)" }}>−{fmtK(todayExpenses)} ກີບ</span>
                      </div>
                    )}
                    <div style={{
                      background: tNet >= 0 ? "linear-gradient(135deg, var(--app-success), #15803d)" : "linear-gradient(135deg, var(--app-danger), #b91c1c)",
                      borderRadius: 11, padding: "10px 14px", color: "#fff",
                      display: "flex", justifyContent: "space-between", alignItems: "center",
                    }}>
                      <div>
                        <p style={{ margin: 0, fontSize: "0.73rem", opacity: 0.85 }}>ກຳໄລສຸດທິ</p>
                        <p style={{ margin: "2px 0 0", fontSize: "1.15rem", fontWeight: 800 }}>{fmtK(tNet)} ກີບ</p>
                      </div>
                      <span style={{ fontSize: 24 }}>{tNet >= 0 ? "📈" : "📉"}</span>
                    </div>
                  </div>
                </>
              )}

              {todaySales.length === 0 && (
                <p style={{ textAlign: "center", color: "var(--app-text-muted)", paddingTop: 6 }}>💰 ຍັງບໍ່ມີລາຍການຂາຍ</p>
              )}
            </>
          ) : activeSub === "inventory" ? (
            <>
              {!hasInvCost ? (
                <p style={{ textAlign: "center", color: "var(--app-text-muted)", padding: "12px 0" }}>
                  ຍັງບໍ່ມີຂໍ້ມູນສິນຄ້າ (ຍັງບໍ່ໄດ້ໃສ່ລາຄາຕົ້ນທຶນ)
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{
                    background: "linear-gradient(135deg, #f59e0b, var(--app-warning))",
                    borderRadius: 12, padding: "11px 14px", color: "#fff",
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                  }}>
                    <div>
                      <p style={{ margin: 0, fontSize: "0.7rem", opacity: 0.85 }}>ລາຄາຂາຍລວມທີ່ຄ້າງ</p>
                      <p style={{ margin: "2px 0 0", fontSize: "1.35rem", fontWeight: 800, letterSpacing: "-0.5px" }}>{fmtK(invSellTotal)} ກີບ</p>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: "1.35rem" }}>📦</div>
                      <div style={{ fontSize: "0.63rem", opacity: 0.8, marginTop: 2 }}>{invUnits} ຊິ້ນ · {products.length} ລາຍການ</div>
                    </div>
                  </div>

                  <div style={{ background: "var(--app-surface-alt)", borderRadius: 10, padding: "10px 12px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <span style={{ fontSize: "0.66rem", fontWeight: 700, color: "var(--app-cost)" }}>🏷️ ຕົ້ນທຶນ {costPct}%</span>
                      <span style={{ fontSize: "0.66rem", fontWeight: 700, color: "var(--app-success)" }}>{profitPct}% ກຳໄລ 💰</span>
                    </div>
                    <div style={{ height: 8, borderRadius: 8, background: "var(--app-border)", overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${costPct}%`, background: "linear-gradient(90deg, #f59e0b, var(--app-warning))", borderRadius: "8px 0 0 8px", display: "inline-block", verticalAlign: "top" }} />
                      <div style={{ height: "100%", width: `${profitPct}%`, background: "linear-gradient(90deg, #34d399, var(--app-success))", borderRadius: "0 8px 8px 0", display: "inline-block", verticalAlign: "top" }} />
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                    <div style={{ background: "var(--app-cost-surface)", borderRadius: 10, padding: "9px 11px" }}>
                      <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-cost)", fontWeight: 700 }}>🏷️ ຕົ້ນທຶນຄ້າງ</p>
                      <p style={{ margin: "3px 0 0", fontSize: "0.92rem", fontWeight: 800, color: "var(--app-cost)" }}>{fmtK(invCostTotal)} ກີບ</p>
                    </div>
                    <div style={{ background: "var(--app-success-surface)", borderRadius: 10, padding: "9px 11px" }}>
                      <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-success)", fontWeight: 700 }}>💰 ກຳໄລທີ່ຄາດ</p>
                      <p style={{ margin: "3px 0 0", fontSize: "0.92rem", fontWeight: 800, color: "var(--app-success)" }}>{fmtK(invProfTotal)} ກີບ</p>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {monthLoading ? (
                <div style={{ display: "flex", justifyContent: "center", padding: 40 }}>
                  <IonSpinner name="crescent" color="primary" />
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{
                    background: "linear-gradient(135deg, var(--ion-color-primary), #c25e1e)",
                    borderRadius: 16, padding: "14px 16px", color: "#fff",
                    boxShadow: "0 6px 20px rgba(224,123,57,0.3)",
                  }}>
                    <p style={{ margin: 0, fontSize: "0.75rem", opacity: 0.85 }}>ຍອດຂາຍ (ກ່ອນຫັກຕີກັບ)</p>
                    <p style={{ margin: "3px 0 0", fontSize: "1.6rem", fontWeight: 800, letterSpacing: "-1px" }}>{fmtK(mRevenue)} ກີບ</p>
                    <p style={{ margin: "3px 0 0", fontSize: "0.73rem", opacity: 0.8 }}>
                      {monthSales.length} ລາຍການ · {mDiscount > 0 ? `ສ່ວນຫຼຸດ −${fmtK(mDiscount)} ກີບ` : "ບໍ່ມີສ່ວນຫຼຸດ"}
                    </p>
                  </div>

                  {mHasCost && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      <Row label="🏷️ ຕົ້ນທຶນຂາຍ" value={`${fmtK(mCost)} ກີບ`} bg="var(--app-cost-surface)" color="var(--app-cost)" />
                      <Row label="📊 ກຳໄລຂາຍ"  value={`${fmtK(mGross)} ກີບ`} bg="var(--app-success-surface)" color="var(--app-success)" />
                    </div>
                  )}

                  {hasReturns && (
                    <div style={{
                      background: "var(--app-surface)", borderRadius: 14, padding: "12px",
                      border: "1.5px solid #fcd34d", boxShadow: "0 2px 10px rgba(0,0,0,0.06)",
                    }}>
                      <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: "0.8rem", color: "var(--app-cost)" }}>
                        📦 ສິນຄ້າຕີກັບ ({monthReturns.length} ລາຍການ)
                      </p>
                      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                        <Row label="💸 ຍອດຄືນລູກຄ້າ"  value={`−${fmtK(mRetRevenue)} ກີບ`} bg="var(--app-danger-surface)" color="var(--app-danger)" />
                        {mHasCost && (
                          <>
                            <Row label="🏷️ ຕົ້ນທຶນທີ່ໄດ້ຄືນ" value={`+${fmtK(mRetCost)} ກີບ`} bg="var(--app-success-surface)" color="var(--app-success)" />
                            <Row
                              label={mRetProfit >= 0 ? "📉 ກຳໄລທີ່ເສຍ" : "📈 ກຳໄລທີ່ໄດ້ຄືນ"}
                              value={`${mRetProfit >= 0 ? "−" : "+"}${fmtK(Math.abs(mRetProfit))} ກີບ`}
                              bg={mRetProfit >= 0 ? "var(--app-danger-surface)" : "var(--app-success-surface)"}
                              color={mRetProfit >= 0 ? "var(--app-danger)" : "var(--app-success)"}
                            />
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {hasReturns && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ flex: 1, height: 1, background: "var(--app-border)" }} />
                      <span style={{ fontSize: "0.7rem", color: "var(--app-text-muted)", fontWeight: 600 }}>ຍອດສຸດທິຫຼັງຫັກຕີກັບ</span>
                      <div style={{ flex: 1, height: 1, background: "var(--app-border)" }} />
                    </div>
                  )}

                  <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <Row label="💰 ຍອດຂາຍສຸດທິ" value={`${fmtK(mNetRevenue)} ກີບ`} bg="var(--app-accent-surface)" color="var(--app-accent-text)" bold />
                    {mHasCost && (
                      <Row label="🏷️ ຕົ້ນທຶນສຸດທິ" value={`${fmtK(mNetCost)} ກີບ`} bg="var(--app-cost-surface)" color="var(--app-cost)" />
                    )}
                    {monthExpenses > 0 && (
                      <Row label="📋 ລາຍຈ່າຍຮ້ານ" value={`−${fmtK(monthExpenses)} ກີບ`} bg="var(--app-neutral-surface)" color="var(--app-text-secondary)" />
                    )}
                    {mHasCost && (
                      <div style={{
                        background: mNetProfit >= 0
                          ? "linear-gradient(135deg, var(--app-success), #15803d)"
                          : "linear-gradient(135deg, var(--app-danger), #b91c1c)",
                        borderRadius: 12, padding: "11px 14px", color: "#fff",
                        display: "flex", justifyContent: "space-between", alignItems: "center",
                        boxShadow: "0 4px 14px rgba(0,0,0,0.15)",
                      }}>
                        <div>
                          <p style={{ margin: 0, fontSize: "0.73rem", opacity: 0.85 }}>ກຳໄລສຸດທິ</p>
                          <p style={{ margin: "2px 0 0", fontSize: "1.25rem", fontWeight: 800 }}>{fmtK(mNetProfit)} ກີບ</p>
                        </div>
                        <span style={{ fontSize: 26 }}>{mNetProfit >= 0 ? "📈" : "📉"}</span>
                      </div>
                    )}
                  </div>

                  {monthSales.length === 0 && (
                    <p style={{ textAlign: "center", color: "var(--app-text-muted)", padding: "20px 0" }}>💰 ຍັງບໍ່ມີລາຍການຂາຍ</p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </>
    );
  }

  // ── Render ───────────────────────────────────────────────────────────
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="has-shop-tag">
          <div slot="start"><ShopHeaderTag /></div>
          <IonTitle style={{ fontWeight: 700 }}>ສະຫຼຸບ</IonTitle>
          <IonButtons slot="end"><IonMenuButton autoHide={false} /></IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <IonRefresher slot="fixed" onIonRefresh={handleRefresh}>
          <IonRefresherContent />
        </IonRefresher>

        <div style={{ padding: "12px 14px 24px" }}>
          {/* Inner tab switcher — only when both sections are enabled */}
          {showToday && showFinanceSummary && (
            <div style={{
              display: "flex", background: "var(--app-surface-alt)", borderRadius: 11,
              padding: 4, marginBottom: 10,
            }}>
              {([
                { id: "today" as InnerTab, label: "ສະຫຼຸບຍອດ" },
                { id: "monthly" as InnerTab, label: "ສະຫຼຸບການເງິນ" },
              ] as const).map(tab => (
                <button key={tab.id} onClick={() => setActiveTab(tab.id)} style={{
                  flex: 1, padding: "7px 0", border: "none", borderRadius: 8,
                  background: activeTab === tab.id ? "var(--app-surface)" : "transparent",
                  color: activeTab === tab.id ? "var(--ion-color-primary)" : "var(--app-text-secondary)",
                  fontWeight: activeTab === tab.id ? 700 : 500,
                  fontSize: "0.83rem", cursor: "pointer",
                  boxShadow: activeTab === tab.id ? "0 1px 4px rgba(0,0,0,0.1)" : "none",
                  transition: "all 0.15s",
                }}>
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {activeTab === "today" && showToday && renderToday()}
          {activeTab === "monthly" && showFinanceSummary && (
            <>
              <WalletCard
                loading={walletLoading}
                cashBalance={cashBalance}
                transferBalance={transferBalance}
                codOutstanding={codOutstanding}
              />

              <div style={{ marginTop: 10 }}>
                <DateRangeFilter from={finFrom} to={finTo} setFrom={setFinFrom} setTo={setFinTo} />
              </div>

              {finLoading ? (
                <div style={{ display: "flex", justifyContent: "center", padding: 40 }}>
                  <IonSpinner name="crescent" color="primary" />
                </div>
              ) : (
                <div style={{ background: "var(--app-surface)", borderRadius: 16, padding: "14px 14px", boxShadow: "0 2px 12px rgba(0,0,0,0.07)" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 10 }}>
                    <Row label="💰 ລາຍຮັບລວມ" value={`${fmtK(finIncomeTotal)} ກີບ`} bg="var(--app-success-surface)" color="var(--app-success)" bold />
                    <Row label="💸 ລາຍຈ່າຍລວມ" value={`−${fmtK(finExpenseTotal)} ກີບ`} bg="var(--app-danger-surface)" color="var(--app-danger)" bold />
                  </div>

                  {finIncomeTotal > 0 && (
                    <>
                      <p style={{ margin: "0 0 6px", fontSize: "0.73rem", fontWeight: 700, color: "var(--app-text-secondary)" }}>
                        ລາຍຮັບແຍກຕາມປະເພດ
                      </p>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginBottom: 10 }}>
                        <div style={{ background: "var(--app-success-surface)", borderRadius: 9, padding: "7px 8px" }}>
                          <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>💵 ສົດ</p>
                          <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-success)" }}>{fmtK(finIncomeCash)} ກີບ</p>
                        </div>
                        <div style={{ background: "var(--app-info-surface)", borderRadius: 9, padding: "7px 8px" }}>
                          <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>📱 ໂອນ</p>
                          <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-info)" }}>{fmtK(finIncomeTransfer)} ກີບ</p>
                        </div>
                        <div style={{ background: "var(--app-warning-surface)", borderRadius: 9, padding: "7px 8px" }}>
                          <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>📦 COD</p>
                          <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-warning)" }}>{fmtK(finIncomeCod)} ກີບ</p>
                        </div>
                      </div>
                    </>
                  )}

                  {finExpenseTotal > 0 && (
                    <>
                      <p style={{ margin: "0 0 6px", fontSize: "0.73rem", fontWeight: 700, color: "var(--app-text-secondary)" }}>
                        ລາຍຈ່າຍແຍກຕາມປະເພດ
                      </p>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginBottom: 10 }}>
                        <div style={{ background: "var(--app-cost-surface)", borderRadius: 9, padding: "7px 8px" }}>
                          <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>🏪 ລາຍຈ່າຍຮ້ານ</p>
                          <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-cost)" }}>{fmtK(finExpenseShop)} ກີບ</p>
                        </div>
                        <div style={{ background: "var(--app-info-surface)", borderRadius: 9, padding: "7px 8px" }}>
                          <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>💼 ທຶນທຸລະກິດ</p>
                          <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-info)" }}>{fmtK(finExpenseBusiness)} ກີບ</p>
                        </div>
                        <div style={{ background: "var(--app-accent-surface)", borderRadius: 9, padding: "7px 8px" }}>
                          <p style={{ margin: 0, fontSize: "0.63rem", color: "var(--app-text-secondary)", fontWeight: 600 }}>👤 ສ່ວນຕົວ</p>
                          <p style={{ margin: "2px 0 0", fontSize: "0.84rem", fontWeight: 800, color: "var(--app-accent-text)" }}>{fmtK(finExpensePersonal)} ກີບ</p>
                        </div>
                      </div>
                    </>
                  )}

                  <div style={{
                    background: finNet >= 0
                      ? "linear-gradient(135deg, var(--app-success), #15803d)"
                      : "linear-gradient(135deg, var(--app-danger), #b91c1c)",
                    borderRadius: 12, padding: "11px 14px", color: "#fff",
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                  }}>
                    <div>
                      <p style={{ margin: 0, fontSize: "0.73rem", opacity: 0.85 }}>ສຸດທິ (ລາຍຮັບ − ລາຍຈ່າຍ)</p>
                      <p style={{ margin: "2px 0 0", fontSize: "1.2rem", fontWeight: 800 }}>{fmtK(finNet)} ກີບ</p>
                    </div>
                    <span style={{ fontSize: 24 }}>{finNet >= 0 ? "📈" : "📉"}</span>
                  </div>

                  {finIncomeTotal === 0 && finExpenseTotal === 0 && (
                    <p style={{ textAlign: "center", color: "var(--app-text-muted)", padding: "6px 0 0" }}>
                      ຍັງບໍ່ມີລາຍຮັບ-ລາຍຈ່າຍໃນຊ່ວງນີ້
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </IonContent>
    </IonPage>
  );
};

export default Summary;
