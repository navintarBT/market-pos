/// <reference types="vitest/globals" />
import type { SaleItem } from "../data/types";
import { agentSplit, carrierCodeFromInput, itemsSummary, newScanCode, priceItemsToTotal, scanCodeFromInput } from "./shipment";

const item = (name: string, price: number, quantity: number, size = "", color = ""): SaleItem => ({
  productId: name, productName: name, variant: { size, color, stock: 9 }, quantity, originalPrice: price, unitPrice: price,
});

describe("newScanCode", () => {
  it("is 12 digits starting with the date", () => {
    const code = newScanCode(new Date(2026, 10, 12));
    expect(code).toMatch(/^261112\d{6}$/);
  });
});

describe("scanCodeFromInput", () => {
  it("keeps plain digits", () => {
    expect(scanCodeFromInput(" 261112004521\n")).toBe("261112004521");
  });
  it("maps a gun typing on the Lao layout back to digits", () => {
    // 2 6 1 1 1 2 0 0 4 5 2 1
    expect(scanCodeFromInput("ຟູຢຢຢຟຂຂຖຸຟຢ")).toBe("261112004521");
  });
  it("maps the Thai layout too", () => {
    expect(scanCodeFromInput("/ุๅๅๅ/จจภถ/ๅ")).toBe("261112004521");
  });
});

describe("carrierCodeFromInput", () => {
  it("drops letters in front of and after the number", () => {
    expect(carrierCodeFromInput("LA123456789TH")).toBe("123456789");
    expect(carrierCodeFromInput("AN8263158209237")).toBe("8263158209237");
    expect(carrierCodeFromInput("8263158209237X")).toBe("8263158209237");
    expect(carrierCodeFromInput(" 8263158209237\n")).toBe("8263158209237");
  });
  it("reads a gun typing on the Lao layout (letters become Lao, digits map back)", () => {
    // "AN" on the Lao layout types ັ ື, then 8 2 6 3 1 5 8 2 0 9 2 3 7
    expect(carrierCodeFromInput("ັືຕຟູໂຢຸຕຟຂຈຟໂຄ")).toBe("8263158209237");
  });
  it("isn't a parcel number when too short", () => {
    expect(carrierCodeFromInput("AB12")).toBeNull();
    expect(carrierCodeFromInput("")).toBeNull();
  });
});

describe("priceItemsToTotal", () => {
  it("leaves prices alone when they already add up", () => {
    const items = [item("a", 100000, 2)];
    expect(priceItemsToTotal(items, 200000)).toBe(items);
  });
  it("spreads the COD by price", () => {
    const out = priceItemsToTotal([item("a", 100000, 1), item("b", 300000, 1)], 1520000);
    expect(out.map((i) => i.unitPrice)).toEqual([380000, 1140000]);
    expect(out.map((i) => i.originalPrice)).toEqual([100000, 300000]);
  });
  it("puts the rounding on the last line", () => {
    const out = priceItemsToTotal([item("a", 1000, 1), item("b", 1000, 1), item("c", 1000, 1)], 10000);
    expect(out.reduce((s, i) => s + i.unitPrice * i.quantity, 0)).toBe(10000);
  });
});

describe("agentSplit", () => {
  it("is your example: cost 1.000, agent price 1.500, COD 2.000", () => {
    const a = { ...item("A", 1500, 1), costPrice: 1000, originalPrice: 1800 };
    expect(agentSplit([a], 2000)).toEqual({ shop: 1500, agent: 500, cost: 1000 });
  });
  it("goes negative when the COD is below the agent's price (the agent owes the shop)", () => {
    expect(agentSplit([item("A", 1500, 1)], 1200).agent).toBe(-300);
  });
  it("doesn't guess a cost it doesn't know", () => {
    expect(agentSplit([item("A", 1500, 2)], 4000)).toEqual({ shop: 3000, agent: 1000, cost: null });
  });
});

describe("itemsSummary", () => {
  it("lists names, variants and quantities", () => {
    expect(itemsSummary([item("ເສື້ອ", 1, 2, "M", "ແດງ"), item("ໝວກ", 1, 1)])).toBe("ເສື້ອ (M/ແດງ) x2, ໝວກ");
  });
});
