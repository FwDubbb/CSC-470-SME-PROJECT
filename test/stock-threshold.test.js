import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createApp } from "../server/index.js";
import { setOwner } from "../server/auth.js";
import { openDatabase } from "../server/db.js";
import { validateInventory } from "../server/inventory.js";
import { inventoryStockStatus } from "../public/inventory.js";

async function start(filename) {
  const app = createApp(filename);
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  app.call = async (path, method = "GET", data, auth) => {
    const response = await fetch(origin + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(auth ? { Cookie: auth.cookie, "X-CSRF-Token": auth.csrf } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return { status: response.status, body: await response.json() };
  };
  app.login = async () => {
    const response = await fetch(origin + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "owner", password: "test-only-long-password" }),
    });
    assert.equal(response.status, 200);
    return {
      cookie: response.headers.get("set-cookie").split(";")[0],
      csrf: (await response.json()).csrfToken,
    };
  };
  app.close = async () => {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
  };
  return app;
}

const item = { name: "Keyboard", quantity: 8, unit_price: "25.00" };

test("per-item thresholds persist, validate, and drive inventory/report status", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tallyroom-threshold-"));
  const file = join(dir, "tracker.sqlite");
  let app;
  try {
    app = await start(file);
    await setOwner(app.db, "owner", "test-only-long-password");
    const auth = await app.login();
    const keyboard = await app.call("/api/inventory", "POST", {
      ...item,
      low_stock_threshold: 10,
    }, auth);
    assert.equal(keyboard.status, 201);
    assert.equal(keyboard.body.low_stock_threshold, 10);
    assert.equal(inventoryStockStatus(keyboard.body), "Low stock");
    const workstation = await app.call("/api/inventory", "POST", {
      ...item,
      name: "Workstation",
      quantity: 2,
      low_stock_threshold: 1,
    }, auth);
    assert.equal(workstation.status, 201);
    assert.equal(inventoryStockStatus(workstation.body), "In stock");
    const defaultItem = await app.call("/api/inventory", "POST", {
      ...item,
      name: "Mouse",
      quantity: 5,
    }, auth);
    assert.equal(defaultItem.body.low_stock_threshold, 5);
    const emptyItem = await app.call("/api/inventory", "POST", {
      ...item,
      name: "Monitor",
      quantity: 0,
      low_stock_threshold: 0,
    }, auth);
    assert.equal(emptyItem.status, 201);
    assert.equal(inventoryStockStatus(emptyItem.body), "Out of stock");

    for (const invalid of [-1, 1.5, 1000001, "10", null]) {
      assert.equal(
        (await app.call("/api/inventory", "POST", {
          ...item,
          name: "Invalid",
          low_stock_threshold: invalid,
        }, auth)).status,
        400,
      );
    }

    const firstReport = await app.call("/api/reports?year=2026", "GET", undefined, auth);
    assert.equal(firstReport.status, 200);
    assert.equal(firstReport.body.stock.lowStock, 2);
    assert.equal(firstReport.body.stock.outOfStock, 1);

    // Editing via an older client must preserve the item's custom threshold.
    const update = await app.call("/api/inventory/" + keyboard.body.id, "PUT", {
      ...item,
      quantity: 11,
    }, auth);
    assert.equal(update.status, 200);
    assert.equal(update.body.low_stock_threshold, 10);
    assert.equal(inventoryStockStatus(update.body), "In stock");
    assert.equal((await app.call("/api/reports?year=2026", "GET", undefined, auth)).body.stock.lowStock, 1);

    const disabled = await app.call("/api/inventory/" + defaultItem.body.id, "PUT", {
      ...item,
      name: "Mouse",
      quantity: 1,
      low_stock_threshold: 0,
    }, auth);
    assert.equal(disabled.status, 200);
    assert.equal(inventoryStockStatus(disabled.body), "In stock");
    assert.equal((await app.call("/api/reports?year=2026", "GET", undefined, auth)).body.stock.lowStock, 0);
    await app.close();
    app = null;

    app = await start(file);
    const afterRestart = await app.login();
    const records = (await app.call("/api/inventory", "GET", undefined, afterRestart)).body;
    assert.equal(records.find((record) => record.name === "Keyboard").low_stock_threshold, 10);
    assert.equal(records.find((record) => record.name === "Mouse").low_stock_threshold, 0);
    assert.equal(records.find((record) => record.name === "Workstation").low_stock_threshold, 1);
  } finally {
    if (app) await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("previous databases migrate safely and preserve items with default thresholds", () => {
  const dir = mkdtempSync(join(tmpdir(), "tallyroom-threshold-migration-"));
  const file = join(dir, "old.sqlite");
  try {
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL);
      INSERT INTO users(id, username, password_hash) VALUES(1,'legacy','placeholder');
      CREATE TABLE inventory(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),
        name TEXT NOT NULL,quantity INTEGER NOT NULL,unit_price_cents INTEGER NOT NULL,
        UNIQUE(user_id,name));
      INSERT INTO inventory(id,user_id,name,quantity,unit_price_cents) VALUES(17,1,'Old item',3,250);
      PRAGMA user_version=3;`);
    old.close();
    const migrated = openDatabase(file);
    assert.deepEqual({ ...migrated.prepare("SELECT id,name,quantity,unit_price_cents,low_stock_threshold FROM inventory").get() }, {
      id: 17, name: "Old item", quantity: 3, unit_price_cents: 250,
      low_stock_threshold: 5,
    });
    assert.equal(migrated.prepare("PRAGMA user_version").get().user_version, 4);
    assert.deepEqual(migrated.prepare("PRAGMA foreign_key_check").all(), []);
    migrated.close();
    assert.ok(readdirSync(join(dir, "backups")).some((name) => name.startsWith("before-linked-sales-")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("inventory status respects individually configured limits", () => {
  assert.equal(inventoryStockStatus({ quantity: 8, low_stock_threshold: 10 }), "Low stock");
  assert.equal(inventoryStockStatus({ quantity: 2, low_stock_threshold: 1 }), "In stock");
  assert.equal(inventoryStockStatus({ quantity: 0, low_stock_threshold: 0 }), "Out of stock");
  assert.equal(inventoryStockStatus({ quantity: 1, low_stock_threshold: 0 }), "In stock");
  assert.equal(inventoryStockStatus({ quantity: 5 }), "Low stock");
  assert.equal(inventoryStockStatus({ quantity: 6 }), "In stock");
  assert.equal(validateInventory({ ...item, low_stock_threshold: 0 }).low_stock_threshold, 0);
});


test("served inventory page includes the customizable low-stock field", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tallyroom-threshold-page-"));
  const file = join(dir, "tracker.sqlite");
  const app = await start(file);
  try {
    const port = app.server.address().port;
    const response = await fetch(`http://127.0.0.1:${port}/partials/inventory.html`);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<label for="item-threshold">Low stock threshold \(units\)<\/label>/);
    assert.match(html, /id="item-threshold"\s+type="number"\s+min="0"\s+max="1000000"\s+step="1"\s+value="5"/);
    assert.match(html, /id="item-threshold-help"/);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
