/**
 * Firestore Security Rules tests.
 * Requires the Firebase Emulator to be running:
 *   firebase emulators:start --only firestore
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  collection,
  addDoc,
  Timestamp,
  writeBatch,
  deleteField,
} from "firebase/firestore";

const PROJECT_ID = "market-pos-test";
const RULES_PATH = resolve(__dirname, "../firestore.rules");

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

afterEach(async () => {
  await testEnv.clearFirestore();
});

// --- helpers ---

function shopAUser(role: "admin" | "staff" = "staff") {
  return testEnv.authenticatedContext("user-a", {
    shopId: "shop-a",
    role,
  });
}

function shopBUser() {
  return testEnv.authenticatedContext("user-b", { shopId: "shop-b", role: "staff" });
}

function unauthenticated() {
  return testEnv.unauthenticatedContext();
}

async function seedProduct(shopId: string, productId: string) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `shops/${shopId}/products/${productId}`), {
      name: "T-Shirt",
      price: 200,
      variants: [{ size: "M", color: "black", stock: 10 }],
    });
  });
}

// =============================================================================
// Unauthenticated access
// =============================================================================

describe("unauthenticated", () => {
  it("cannot read any shop product", async () => {
    await seedProduct("shop-a", "prod-1");
    const db = unauthenticated().firestore();
    await assertFails(getDoc(doc(db, "shops/shop-a/products/prod-1")));
  });

  it("cannot create a sale", async () => {
    const db = unauthenticated().firestore();
    await assertFails(
      addDoc(collection(db, "shops/shop-a/sales"), {
        items: [],
        total: 100,
        paymentType: "cash",
        createdAt: Timestamp.now(),
      })
    );
  });
});

// =============================================================================
// Cross-shop isolation
// =============================================================================

describe("cross-shop isolation", () => {
  it("shop-b user cannot read shop-a products", async () => {
    await seedProduct("shop-a", "prod-1");
    const db = shopBUser().firestore();
    await assertFails(getDoc(doc(db, "shops/shop-a/products/prod-1")));
  });

  it("shop-b user cannot create a sale in shop-a", async () => {
    const db = shopBUser().firestore();
    await assertFails(
      addDoc(collection(db, "shops/shop-a/sales"), {
        items: [],
        total: 100,
        paymentType: "cash",
        createdAt: Timestamp.now(),
      })
    );
  });

  it("shop-a user cannot read shop-b products", async () => {
    await seedProduct("shop-b", "prod-1");
    const db = shopAUser().firestore();
    await assertFails(getDoc(doc(db, "shops/shop-b/products/prod-1")));
  });
});

// =============================================================================
// Shop member (staff) — own shop
// =============================================================================

describe("shop member (staff)", () => {
  it("can read their own shop products", async () => {
    await seedProduct("shop-a", "prod-1");
    const db = shopAUser("staff").firestore();
    await assertSucceeds(getDoc(doc(db, "shops/shop-a/products/prod-1")));
  });

  it("can create a valid sale", async () => {
    const db = shopAUser("staff").firestore();
    await assertSucceeds(
      addDoc(collection(db, "shops/shop-a/sales"), {
        items: [
          {
            productId: "prod-1",
            productName: "T-Shirt",
            variant: { size: "M", color: "black", stock: 10 },
            quantity: 1,
            unitPrice: 200,
          },
        ],
        total: 200,
        paymentType: "cash",
        createdAt: Timestamp.now(),
      })
    );
  });

  it("cannot create a sale with invalid paymentType", async () => {
    const db = shopAUser("staff").firestore();
    await assertFails(
      addDoc(collection(db, "shops/shop-a/sales"), {
        items: [],
        total: 200,
        paymentType: "bitcoin",
        createdAt: Timestamp.now(),
      })
    );
  });

  it("cannot create a sale with total <= 0", async () => {
    const db = shopAUser("staff").firestore();
    await assertFails(
      addDoc(collection(db, "shops/shop-a/sales"), {
        items: [],
        total: 0,
        paymentType: "cash",
        createdAt: Timestamp.now(),
      })
    );
  });

  it("cannot write (create/update/delete) products", async () => {
    await seedProduct("shop-a", "prod-1");
    const db = shopAUser("staff").firestore();
    await assertFails(
      setDoc(doc(db, "shops/shop-a/products/prod-new"), {
        name: "Jeans",
        price: 500,
        variants: [],
      })
    );
  });
});

// =============================================================================
// Shop admin — own shop
// =============================================================================

describe("shop admin", () => {
  it("can create a product", async () => {
    const db = shopAUser("admin").firestore();
    await assertSucceeds(
      setDoc(doc(db, "shops/shop-a/products/prod-new"), {
        name: "Jeans",
        price: 500,
        variants: [{ size: "L", color: "blue", stock: 5 }],
      })
    );
  });

  it("can update a product", async () => {
    await seedProduct("shop-a", "prod-1");
    const db = shopAUser("admin").firestore();
    await assertSucceeds(
      setDoc(
        doc(db, "shops/shop-a/products/prod-1"),
        { price: 250 },
        { merge: true }
      )
    );
  });

  it("can delete a product", async () => {
    await seedProduct("shop-a", "prod-1");
    const db = shopAUser("admin").firestore();
    await assertSucceeds(deleteDoc(doc(db, "shops/shop-a/products/prod-1")));
  });

  it("cannot write products in another shop", async () => {
    const db = shopAUser("admin").firestore();
    await assertFails(
      setDoc(doc(db, "shops/shop-b/products/prod-new"), {
        name: "Jeans",
        price: 500,
        variants: [],
      })
    );
  });
});

// =============================================================================
// Print templates — every member prints with them, only the owner edits.
// Seeds users/{uid} docs, which is what the rules actually read roles from.
// =============================================================================

describe("print templates", () => {
  const TEMPLATE = { name: "ໃບປະໜ້າ", widthMm: 100, heightMm: 150, mode: "label", elements: [] };

  async function seedMembers() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "users/owner-a"), { role: "customer", shopId: "shop-a" });
      await setDoc(doc(db, "users/staff-a"), { role: "staff", shopId: "shop-a" });
      await setDoc(doc(db, "users/owner-b"), { role: "customer", shopId: "shop-b" });
      await setDoc(doc(db, "shops/shop-a/printTemplates/t1"), TEMPLATE);
    });
  }

  const as = (uid: string) => testEnv.authenticatedContext(uid).firestore();

  it("owner can create, update and delete", async () => {
    await seedMembers();
    const db = as("owner-a");
    await assertSucceeds(setDoc(doc(db, "shops/shop-a/printTemplates/t2"), TEMPLATE));
    await assertSucceeds(setDoc(doc(db, "shops/shop-a/printTemplates/t2"), { ...TEMPLATE, name: "ໃໝ່" }));
    await assertSucceeds(deleteDoc(doc(db, "shops/shop-a/printTemplates/t2")));
  });

  it("staff can read but not write", async () => {
    await seedMembers();
    const db = as("staff-a");
    await assertSucceeds(getDoc(doc(db, "shops/shop-a/printTemplates/t1")));
    await assertFails(setDoc(doc(db, "shops/shop-a/printTemplates/t2"), TEMPLATE));
    await assertFails(deleteDoc(doc(db, "shops/shop-a/printTemplates/t1")));
  });

  it("another shop's owner can neither read nor write", async () => {
    await seedMembers();
    const db = as("owner-b");
    await assertFails(getDoc(doc(db, "shops/shop-a/printTemplates/t1")));
    await assertFails(setDoc(doc(db, "shops/shop-a/printTemplates/t2"), TEMPLATE));
  });

  it("rejects a malformed template", async () => {
    await seedMembers();
    const db = as("owner-a");
    await assertFails(setDoc(doc(db, "shops/shop-a/printTemplates/t2"), { ...TEMPLATE, name: 5 }));
    await assertFails(setDoc(doc(db, "shops/shop-a/printTemplates/t2"), { ...TEMPLATE, elements: "x" }));
  });

  it("a suspended shop's owner cannot edit", async () => {
    await seedMembers();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "tenants/shop-a"), { status: "suspended" });
    });
    await assertFails(setDoc(doc(as("owner-a"), "shops/shop-a/printTemplates/t2"), TEMPLATE));
  });
});

describe("shipments", () => {
  const PENDING = {
    localId: "x1", templateId: "t1", fields: {}, customerName: "ຕ້າ", phone: "56945369", branch: "ພະລານໄຊ",
    cod: 1520000, items: [], status: "pending", createdByUid: "staff-a", createdByName: "Staff",
  };
  const PATH = "shops/shop-a/shipments/261112000001";

  async function seed(extra?: Record<string, unknown>) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "users/owner-a"), { role: "customer", shopId: "shop-a" });
      await setDoc(doc(db, "users/staff-a"), { role: "staff", shopId: "shop-a" });
      await setDoc(doc(db, "users/staff-a2"), { role: "staff", shopId: "shop-a" });
      await setDoc(doc(db, "users/owner-b"), { role: "customer", shopId: "shop-b" });
      if (extra) await setDoc(doc(db, PATH), extra);
    });
  }

  const as = (uid: string) => testEnv.authenticatedContext(uid).firestore();

  it("any member can register a pending label", async () => {
    await seed();
    await assertSucceeds(setDoc(doc(as("staff-a"), PATH), PENDING));
  });

  it("a new label must be pending with a COD amount", async () => {
    await seed();
    await assertFails(setDoc(doc(as("staff-a"), PATH), { ...PENDING, status: "sold" }));
    await assertFails(setDoc(doc(as("staff-a"), PATH), { ...PENDING, cod: "1520000" }));
    await assertFails(setDoc(doc(as("staff-a"), PATH), { ...PENDING, cod: -1 }));
  });

  it("a pending label can be edited, then sold once", async () => {
    await seed(PENDING);
    const db = as("staff-a2");
    await assertSucceeds(setDoc(doc(db, PATH), { ...PENDING, cod: 100000 }));
    await assertSucceeds(setDoc(doc(db, PATH), { ...PENDING, status: "sold", saleId: "s1" }));
  });

  it("selling needs the sale's id", async () => {
    await seed(PENDING);
    await assertFails(setDoc(doc(as("staff-a"), PATH), { ...PENDING, status: "sold" }));
  });

  it("a sold label can't be changed or deleted", async () => {
    await seed({ ...PENDING, status: "sold", saleId: "s1" });
    await assertFails(setDoc(doc(as("owner-a"), PATH), { ...PENDING, status: "pending" }));
    await assertFails(setDoc(doc(as("owner-a"), PATH), { ...PENDING, status: "sold", saleId: "s2" }));
    await assertFails(deleteDoc(doc(as("owner-a"), PATH)));
  });

  it("a pending label is deleted by the owner or whoever made it", async () => {
    await seed(PENDING);
    await assertFails(deleteDoc(doc(as("staff-a2"), PATH)));
    await assertSucceeds(deleteDoc(doc(as("staff-a"), PATH)));
    await seed(PENDING);
    await assertSucceeds(deleteDoc(doc(as("owner-a"), PATH)));
  });

  it("a different label can't take over a barcode", async () => {
    await seed(PENDING);
    await assertFails(setDoc(doc(as("staff-a"), PATH), { ...PENDING, localId: "other", customerName: "ຄົນອື່ນ" }));
  });

  it("a sold label can still be reprinted or taken off the print list — nothing else", async () => {
    await seed({ ...PENDING, status: "sold", saleId: "s1", listed: true, printCount: 1 });
    const db = as("staff-a2");
    await assertSucceeds(updateDoc(doc(db, PATH), { printCount: 2 }));
    await assertSucceeds(updateDoc(doc(db, PATH), { listed: false }));
    await assertFails(updateDoc(doc(db, PATH), { listed: true, cod: 1 }));
    await assertFails(updateDoc(doc(db, PATH), { status: "pending" }));
  });

  const SOLD = { ...PENDING, status: "sold", saleId: "s1" };
  const RETURNED = { status: "returned", returnedAt: Timestamp.now(), returnedByUid: "x", returnedByName: "X" };
  const UNDO = { status: "sold", returnedAt: deleteField(), returnedByUid: deleteField(), returnedByName: deleteField() };
  const grant = (permissions: Record<string, boolean>) => testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "shops/shop-a/users/staff-a2"), { permissions });
  });

  it("a sold label is taken back only by someone who may record returns", async () => {
    await seed(SOLD);
    await assertFails(updateDoc(doc(as("staff-a"), PATH), RETURNED));
    await assertSucceeds(updateDoc(doc(as("owner-a"), PATH), RETURNED));
    await assertFails(updateDoc(doc(as("owner-a"), PATH), { status: "pending" }));

    await seed(SOLD);
    await grant({ canDeleteSales: true });
    await assertFails(updateDoc(doc(as("staff-a2"), PATH), RETURNED));
    await grant({ canManageProducts: true });
    await assertSucceeds(updateDoc(doc(as("staff-a2"), PATH), RETURNED));
  });

  it("a return is undone back to sold by the same people — nothing else changes", async () => {
    await seed({ ...SOLD, ...RETURNED });
    await assertFails(updateDoc(doc(as("staff-a"), PATH), UNDO));
    await assertFails(updateDoc(doc(as("owner-a"), PATH), { ...UNDO, cod: 1 }));
    await assertFails(updateDoc(doc(as("owner-a"), PATH), { ...UNDO, status: "pending" }));
    await assertSucceeds(updateDoc(doc(as("owner-a"), PATH), UNDO));

    await seed({ ...SOLD, ...RETURNED });
    await grant({ canManageProducts: true });
    await assertSucceeds(updateDoc(doc(as("staff-a2"), PATH), UNDO));
  });

  it("taking back can't change anything else on the label", async () => {
    await seed({ ...PENDING, status: "sold", saleId: "s1" });
    await assertFails(updateDoc(doc(as("owner-a"), PATH), { status: "returned", returnedAt: Timestamp.now(), cod: 1 }));
  });

  it("a sold label takes the shipping company's barcode", async () => {
    await seed({ ...PENDING, status: "sold", saleId: "s1" });
    await assertSucceeds(updateDoc(doc(as("staff-a"), PATH), { carrierCode: "8263158209237" }));
    await assertFails(updateDoc(doc(as("staff-a"), PATH), { carrierCode: "1", cod: 5 }));
  });

  it("an agent is marked paid by the owner or finance staff only", async () => {
    const SOLD = { ...PENDING, status: "sold", saleId: "s1", agentName: "ນ້ອຍ", agentShare: 500, agentPaid: false };
    const PAID = { agentPaid: true, agentPaidAt: Timestamp.now(), agentPaidByName: "X" };
    await seed(SOLD);
    await assertFails(updateDoc(doc(as("staff-a"), PATH), PAID));
    await assertSucceeds(updateDoc(doc(as("owner-a"), PATH), PAID));
    await seed(SOLD);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "shops/shop-a/users/staff-a2"), { permissions: { canViewFinance: true } });
    });
    await assertSucceeds(updateDoc(doc(as("staff-a2"), PATH), PAID));
    // only those fields
    await assertFails(updateDoc(doc(as("owner-a"), PATH), { agentPaid: true, agentShare: 0 }));
  });

  it("another shop can't see or touch it", async () => {
    await seed(PENDING);
    const db = as("owner-b");
    await assertFails(getDoc(doc(db, PATH)));
    await assertFails(setDoc(doc(db, PATH), { ...PENDING, status: "sold", saleId: "s1" }));
  });
});

// =============================================================================
// All-shops product list (src/data/catalogRepository.ts) — an owner of two
// shops copies, hides and deletes products across them with the existing rules
// =============================================================================

describe("all-shops products", () => {
  const P = { name: "Shirt", price: 100, variants: [{ size: "M", color: "red", stock: 3 }] };

  async function seed() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "users/owner"), { role: "customer", shopIds: ["shop-a", "shop-b"] });
      await setDoc(doc(db, "users/owner-c"), { role: "customer", shopId: "shop-c" });
      await setDoc(doc(db, "shops/shop-a/products/x"), P);
    });
  }

  const as = (uid: string) => testEnv.authenticatedContext(uid).firestore();

  it("an owner of both shops adds a copy, linked both ways, in one batch", async () => {
    await seed();
    const db = as("owner");
    const batch = writeBatch(db);
    batch.set(doc(db, "shops/shop-b/products/x"), {
      ...P, variants: [{ size: "M", color: "red", stock: 0 }],
      catalogId: "x", importedFrom: "shop-a", linkedProducts: { "shop-a": "x" },
    });
    batch.update(doc(db, "shops/shop-a/products/x"), { catalogId: "x", "linkedProducts.shop-b": "x" });
    await assertSucceeds(batch.commit());
  });

  it("an owner hides a product from one shop, and deletes it from every shop", async () => {
    await seed();
    const db = as("owner");
    await assertSucceeds(updateDoc(doc(db, "shops/shop-a/products/x"), { archived: true, variants: [{ size: "M", color: "red", stock: 0 }] }));
    await assertSucceeds(updateDoc(doc(db, "shops/shop-a/products/x"), { archived: deleteField() }));
    const batch = writeBatch(db);
    batch.delete(doc(db, "shops/shop-a/products/x"));
    await assertSucceeds(batch.commit());
  });

  it("another owner can't copy into or out of these shops", async () => {
    await seed();
    const db = as("owner-c");
    await assertFails(getDoc(doc(db, "shops/shop-a/products/x")));
    await assertFails(setDoc(doc(db, "shops/shop-b/products/x"), P));
  });
});
