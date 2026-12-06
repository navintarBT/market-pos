/// <reference types="vitest/globals" />
import type { SaleItem } from "../data/types";
import { returnLines } from "./returnLines";

const item = (extra: Partial<SaleItem>): SaleItem => ({
  productId: "p1", productName: "Shirt", variant: { size: "M", color: "red", stock: 0 },
  quantity: 1, originalPrice: 100, unitPrice: 100, costPrice: 60, ...extra,
});
const sum = (ls: ReturnType<typeof returnLines>) => ls.reduce((s, l) => s + l.sellingPrice * l.quantity, 0);

describe("returnLines", () => {
  it("one entry per line, at the sale's prices", () => {
    const ls = returnLines([item({}), item({ productId: "p2", quantity: 2, unitPrice: 50, costPrice: undefined })], 200);
    expect(ls).toEqual([
      { productId: "p1", productName: "Shirt", variantSize: "M", variantColor: "red", quantity: 1, costPrice: 60, sellingPrice: 100 },
      { productId: "p2", productName: "Shirt", variantSize: "M", variantColor: "red", quantity: 2, costPrice: 0, sellingPrice: 50 },
    ]);
  });

  it("adds up to the sale total even when its prices were rounded", () => {
    const one = returnLines([item({ unitPrice: 333 }), item({ unitPrice: 333 })], 1000);
    expect(sum(one)).toBe(1000);
    const many = returnLines([item({ quantity: 3, unitPrice: 333 })], 1000);
    expect(sum(many)).toBe(1000);
    expect(many.every((l) => Number.isInteger(l.sellingPrice))).toBe(true);
    expect(many.reduce((n, l) => n + l.quantity, 0)).toBe(3);
  });

  it("never puts the difference on a free gift", () => {
    const ls = returnLines([item({ unitPrice: 333 }), item({ productId: "g", isGift: true, unitPrice: 0 })], 330);
    expect(sum(ls)).toBe(330);
    expect(ls.find((l) => l.productId === "g")?.sellingPrice).toBe(0);
  });

  it("names a set's pieces", () => {
    const ls = returnLines([item({
      productId: "b1", productName: "Set", isBundle: true, unitPrice: 300,
      variant: { size: "__bundle__", color: "x", stock: 99 },
      bundleItems: [
        { productId: "p1", productName: "Shirt", quantity: 1, variantSize: "M", variantColor: "red" },
        { productId: "p2", productName: "Cap", quantity: 2, variantSize: "", variantColor: "" },
      ],
    })], 300);
    expect(ls[0].productName).toBe("🎁 Set");
    expect(ls[0].variantSize).toContain("Shirt");
    expect(ls[0].variantSize).toContain("Cap ×2");
    expect(ls[0].variantColor).toBe("");
  });
});
