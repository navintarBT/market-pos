/// <reference types="vitest/globals" />
import type { Product, ProductVariant } from "../data/types";
import { groupCatalog, liveIn, syncVariants } from "./catalog";

const v = (size: string, color: string, stock = 0): ProductVariant => ({ size, color, stock });
const prod = (id: string, extra: Partial<Product> = {}): Product => ({
  id, name: `P-${id}`, price: 100, variants: [v("M", "red", 1)], ...extra,
});

describe("groupCatalog", () => {
  it("keeps unrelated products apart — same name is not enough", () => {
    const items = groupCatalog([
      { shopId: "A", product: prod("a1", { name: "Shirt" }) },
      { shopId: "B", product: prod("b1", { name: "Shirt" }) },
    ]);
    expect(items).toHaveLength(2);
  });

  it("groups copies that share a catalog id and finds the creator", () => {
    const items = groupCatalog([
      { shopId: "A", product: prod("x", { price: 100 }) },
      { shopId: "B", product: prod("x", { catalogId: "x", importedFrom: "A", price: 150 }) },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].key).toBe("x");
    expect(items[0].origin.shopId).toBe("A");
    expect(items[0].members).toHaveLength(2);
  });

  it("treats older hand-made transfer links as the same product", () => {
    const items = groupCatalog([
      { shopId: "A", product: prod("a1", { linkedProducts: { B: "b9" } }) },
      { shopId: "B", product: prod("b9", { linkedProducts: { A: "a1" } }) },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].key).toBe("a1");
  });

  it("keeps a product every shop removed, and says where it's live", () => {
    const items = groupCatalog([
      { shopId: "A", product: prod("x", { archived: true }) },
      { shopId: "B", product: prod("x", { catalogId: "x", importedFrom: "A" }) },
    ]);
    expect(items).toHaveLength(1);
    expect(liveIn(items[0], "A")).toBeUndefined();
    expect(liveIn(items[0], "B")?.shopId).toBe("B");

    const gone = groupCatalog([{ shopId: "A", product: prod("y", { archived: true }) }]);
    expect(gone).toHaveLength(1);
  });

  it("lists every size/colour any shop has, with no stock", () => {
    const items = groupCatalog([
      { shopId: "A", product: prod("x", { variants: [v("M", "red", 3)] }) },
      { shopId: "B", product: prod("x", { catalogId: "x", importedFrom: "A", variants: [v("M", "red", 1), v("L", "red", 2)] }) },
    ]);
    expect(items[0].variants).toEqual([v("M", "red"), v("L", "red")]);
  });
});

describe("syncVariants", () => {
  it("adds new sizes with no stock and keeps the shop's own stock", () => {
    const r = syncVariants([v("M", "red")], [v("M", "red"), v("L", "red")], [v("M", "red", 4)]);
    expect(r.variants).toEqual([v("M", "red", 4), v("L", "red", 0)]);
    expect(r.kept).toEqual([]);
  });

  it("removes a size only where it's empty", () => {
    const empty = syncVariants([v("M", "red"), v("L", "red")], [v("M", "red")], [v("M", "red", 1), v("L", "red", 0)]);
    expect(empty.variants).toEqual([v("M", "red", 1)]);
    const stocked = syncVariants([v("M", "red"), v("L", "red")], [v("M", "red")], [v("M", "red", 1), v("L", "red", 2)]);
    expect(stocked.variants).toEqual([v("M", "red", 1), v("L", "red", 2)]);
    expect(stocked.kept).toEqual([v("L", "red", 2)]);
  });

  it("leaves sizes only that shop has alone", () => {
    const r = syncVariants([v("M", "red")], [v("M", "red")], [v("M", "red", 1), v("XL", "blue", 0)]);
    expect(r.variants).toEqual([v("M", "red", 1), v("XL", "blue", 0)]);
  });
});
