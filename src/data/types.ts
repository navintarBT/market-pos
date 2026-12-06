export interface ShopFeatures {
  returnEnabled: boolean;
  returnSummaryEnabled: boolean;
  monthlySummaryEnabled: boolean;
  ledgerEnabled: boolean;
}

export interface ReturnRecord {
  id: string;
  productId: string;
  productName: string;
  variantSize: string;
  variantColor: string;
  quantity: number;
  costPrice: number;
  sellingPrice: number;
  paymentType?: "cash" | "transfer" | "cod";
  createdAt: Date;
  /** A parcel that came back (ScanBills): its bill, and the sale it cancels. */
  shipmentCode?: string;
  saleId?: string;
}

export interface ProductVariant {
  size: string;
  color: string;
  stock: number;
  minStock?: number;
}

export interface Product {
  id: string;
  name: string;
  category?: string;
  price: number;
  costPrice?: number;
  photoUrl?: string;
  variants: ProductVariant[];
  canBeGift?: boolean;
  /** otherShopId -> this same product's id at that shop: written when it's added there
   *  (catalogRepository.addToShop) or found by a transfer; older links were set by hand.
   *  Transfers follow it first (transferRepository.findDestCopy). */
  linkedProducts?: { [otherShopId: string]: string };
  /**
   * The same product in the owner's other shops shares this id (see
   * utils/catalog.ts). Absent on products never shared: their own id is it.
   */
  catalogId?: string;
  /** Added from another shop's copy (the all-shops list, or a transfer) — that shop's id. */
  importedFrom?: string;
  /** Removed from this shop, but kept in the all-shops list (it can be added back). */
  archived?: boolean;
}

export interface BundleItem {
  productId: string;
  productName: string;
  quantity: number;
  costPrice?: number;
  variantSize?: string;
  variantColor?: string;
}

export interface Bundle {
  id: string;
  name: string;
  price: number;
  items: BundleItem[];
  photoUrl?: string;
}

export interface SaleItem {
  productId: string;
  productName: string;
  variant: ProductVariant;
  quantity: number;
  originalPrice: number;
  unitPrice: number;
  costPrice?: number;
  isBundle?: boolean;
  bundleItems?: BundleItem[];
  isGift?: boolean;
  giftForKey?: string;
  splitId?: string;
}

export interface Category {
  id: string;
  name: string;
}

export interface ShopProfile {
  id: string;
  name: string;
  profileUrl?: string;
}

export interface StaffPermissions {
  canManageProducts: boolean;
  canEditCartPrice: boolean;
  canDeleteSales: boolean;
  canAddExpenses: boolean;
  canDeleteProducts: boolean;
  canViewFinance: boolean;
}

export interface ShopUser {
  id: string;
  email: string;
  role: "customer" | "staff";
  displayName?: string;
  profileUrl?: string;
  createdAt?: Date;
  permissions?: StaffPermissions;
}

export type PaymentType = "cash" | "qr" | "cod";

// Was a fixed 3-value union; widened to allow custom categories (see
// src/data/expenseCategoryRepository.ts). "shop"/"capital"/"general" are
// still the three built-in defaults and remain valid values.
export type ExpenseCategory = string;

export interface Expense {
  id: string;
  description: string;
  amount: number;
  category: ExpenseCategory;
  paymentType?: "cash" | "transfer";
  createdAt: Date;
  createdByUid?: string;
  createdByName?: string;
}

export interface Income {
  id: string;
  description: string;
  amount: number;
  paymentType: "cash" | "transfer" | "cod";
  createdAt: Date;
}

export interface Sale {
  id: string;
  items: SaleItem[];
  total: number;
  paymentType: PaymentType;
  createdAt: Date;
  sellerUid?: string;
  sellerName?: string;
  /** Sold through an agent (ຕົວແທນຝາກສົ່ງ): total is the agent's price; the COD collected was this much… */
  codAmount?: number;
  agentName?: string;
  /** …and this part of it is the agent's, owed back to them. */
  agentShare?: number;
  /** Sold by scanning a label (ScanBills): that label's code. */
  shipmentId?: string;
}

/**
 * A shipping label printed with products picked. Its barcode (the id) is
 * scanned when the parcel goes out — that's when it becomes a sale and the
 * stock comes off.
 */
export interface Shipment {
  /** 12 digits, printed as the label's barcode. */
  id: string;
  /** The print-list entry it came from — tells a reprint apart from a code clash. */
  localId: string;
  templateId: string;
  /** Everything typed on the label, for showing it in the scan list. */
  fields: Record<string, string>;
  customerName: string;
  phone: string;
  branch: string;
  /** Amount collected on delivery — the sale's total. 0 = paid already. */
  cod: number;
  items: SaleItem[];
  /** returned: sold, then the parcel came back — stock restored, sale cancelled. */
  status: "pending" | "sold" | "returned";
  createdAt: Date;
  createdByUid: string;
  createdByName: string;
  saleId?: string;
  soldAt?: Date;
  soldByName?: string;
  returnedAt?: Date;
  returnedByName?: string;
  /** The shipping company's own barcode on the parcel — digits only. Scans for a return too. */
  carrierCode?: string;
  /**
   * Shipped for an agent: the items carry the agent's price (the shop's sale),
   * the COD is what their customer pays, and the difference is the agent's.
   */
  agentName?: string;
  /** Set when sold: COD − agent price — owed to the agent until paid. */
  agentShare?: number;
  agentPaid?: boolean;
  agentPaidAt?: Date;
  agentPaidByName?: string;
  /** In the print list (on every device). */
  listed: boolean;
  /** Times printed; 0 = saved but not printed yet. */
  printCount: number;
  printedAt?: Date;
  /** The sale a sale-based template printed from. */
  sale: Sale | null;
}

// ── Print templates ─────────────────────────────────────────────────────────
// A free-form layout for the bill printer, designed by the shop owner.
// All positions/sizes are millimetres from the paper's top-left corner.

interface TemplateElementBase {
  id: string;
  x: number;
  y: number;
  w: number;
  /** Ignored for text (height follows the content). */
  h: number;
}

export interface TemplateTextElement extends TemplateElementBase {
  type: "text";
  /** May contain {{field}} placeholders — see utils/printer/templateRender. */
  text: string;
  /** Printer dots (8 per mm). */
  fontSize: number;
  bold: boolean;
  align: "left" | "center" | "right";
}

export interface TemplateLineElement extends TemplateElementBase {
  type: "line";
  /** Horizontal when w >= h, vertical otherwise. Dots. */
  thickness: number;
  dashed: boolean;
}

export interface TemplateRectElement extends TemplateElementBase {
  type: "rect";
  thickness: number;
  filled: boolean;
}

export interface TemplateImageElement extends TemplateElementBase {
  type: "image";
  /** PNG data URL, downscaled on upload so the template doc stays small. */
  src: string;
}

export interface TemplateQrElement extends TemplateElementBase {
  type: "qr";
  value: string;
}

export interface TemplateBarcodeElement extends TemplateElementBase {
  type: "barcode";
  value: string;
  showText: boolean;
}

/** The sale's item lines; grows the paper on a continuous roll. */
export interface TemplateItemsElement extends TemplateElementBase {
  type: "items";
  fontSize: number;
}

export type TemplateElement =
  | TemplateTextElement
  | TemplateLineElement
  | TemplateRectElement
  | TemplateImageElement
  | TemplateQrElement
  | TemplateBarcodeElement
  | TemplateItemsElement;

export interface PrintTemplate {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  mode: "label" | "continuous";
  elements: TemplateElement[];
  /**
   * shop: the shop's own label. agent: an agent's label — the sender is the
   * agent, and every label printed with it ships for them (Shipment.agentName):
   * items at the agent's price, the rest of the COD theirs.
   */
  kind?: "shop" | "agent";
  /** The agent (the label's sender) — agent templates only. */
  agentName?: string;
}
