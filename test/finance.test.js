import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createApp } from "../server/index.js";
import { setOwner } from "../server/auth.js";

async function start(file) {
  const app = createApp(file);
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  app.url = `http://127.0.0.1:${app.server.address().port}`;
  app.close = async () => {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
  };
  if (!app.db.prepare("SELECT id FROM users").get())
    await setOwner(app.db, "owner", "test-only-long-passphrase");
  const login = await fetch(app.url + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "owner",
      password: "test-only-long-passphrase",
    }),
  });
  app.cookie = login.headers.get("set-cookie").split(";")[0];
  app.csrf = (await login.json()).csrfToken;
  app.request = async (path, method = "GET", body) => {
    const response = await fetch(app.url + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Cookie: app.cookie,
        "X-CSRF-Token": app.csrf,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  return app;
}
const income = {
  type: "income",
  amount: "100.10",
  date: "2026-10-26",
  category_id: 1,
  description: "Services payment",
};
const expense = {
  type: "expense",
  amount: "25.05",
  date: "2026-10-25",
  category_id: 4,
  description: "Rent",
};

test("reports aggregate all monthly records, isolate accounts, and include current stock", async () => {
  const dir = mkdtempSync(join(tmpdir(), "reports-test-"));
  const app = await start(join(dir, "test.sqlite"));
  try {
    assert.equal((await fetch(app.url + "/api/reports?year=2026")).status, 401);
    for (const query of [
      "",
      "?year=0",
      "?year=2026junk",
      "?year=10000",
      "?year=-1",
    ]) {
      assert.equal((await app.request("/api/reports" + query)).status, 400);
    }
    const empty = (await app.request("/api/reports?year=2026")).body;
    assert.equal(empty.months.length, 12);
    assert.ok(
      empty.months.every((row) => row.balance === 0 && row.count === 0),
    );
    assert.deepEqual(empty.categories, []);
    assert.equal(empty.stock.items, 0);
    const userId = app.db
      .prepare("SELECT id FROM users WHERE username=?")
      .get("owner").id;
    const otherId = Number(
      app.db
        .prepare("INSERT INTO users(username,password_hash) VALUES (?,?)")
        .run("other", "!unclaimed").lastInsertRowid,
    );
    const insert = app.db.prepare(
      "INSERT INTO transactions(user_id,type,amount_cents,date,category_id,description) VALUES (?,?,?,?,?,?)",
    );
    for (let index = 0; index < 125; index++)
      insert.run(userId, "income", 101, "2026-01-15", 1, "Sale");
    insert.run(userId, "expense", 505, "2026-01-31", 4, "Rent");
    insert.run(userId, "expense", 700, "2026-02-01", 4, "Rent");
    insert.run(userId, "income", 900, "2025-12-31", 1, "Earlier year");
    insert.run(userId, "income", 1000, "2026-12-31", 1, "Future entry");
    insert.run(otherId, "income", 999999, "2026-01-15", 1, "Private");
    insert.run(otherId, "expense", 999999, "2026-01-15", 4, "Private");
    const addStock = app.db.prepare(
      "INSERT INTO inventory(user_id,name,quantity,unit_price_cents) VALUES (?,?,?,?)",
    );
    addStock.run(userId, "Healthy", 10, 123);
    addStock.run(userId, "Low", 5, 200);
    addStock.run(userId, "Empty", 0, 999);
    addStock.run(otherId, "Private stock", 100, 9999);
    const result = await app.request("/api/reports?year=2026");
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.months[0], {
      month: 1,
      income: 12625,
      expenses: 505,
      balance: 12120,
      count: 126,
    });
    assert.equal(result.body.months[1].balance, -700);
    assert.equal(result.body.months[11].income, 1000);
    assert.deepEqual(result.body.years, [2026, 2025]);
    assert.deepEqual(result.body.stock, {
      items: 3,
      units: 15,
      value: 2230,
      outOfStock: 1,
      lowStock: 1,
    });
    assert.deepEqual(
      result.body.categories.find((category) => category.month === 1),
      { month: 1, name: "Rent", amount: 505 },
    );
    app.db
      .prepare("DELETE FROM transactions WHERE user_id=? AND date=?")
      .run(userId, "2026-01-15");
    assert.equal(
      (await app.request("/api/reports?year=2026")).body.months[0].balance,
      -505,
    );
    assert.equal(
      (await app.request("/api/reports?year=2025")).body.months[11].income,
      900,
    );
    assert.equal((await fetch(app.url + "/reports.js")).status, 200);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("CRUD, filtering, exact-cent totals, HTML serving, and restart persistence", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-test-"));
  const filename = join(dir, "test.sqlite");
  let app;
  try {
    app = await start(filename);
    const page = await fetch(app.url);
    assert.equal(page.status, 200);
    const markup = await page.text();
    assert.match(markup, /id="navigation-root"/);
    assert.ok(
      markup.indexOf('id="overview-root"') <
        markup.indexOf('id="reports-root"'),
    );
    for (const file of ["/app.js", "/styles.css"])
      assert.equal((await fetch(app.url + file)).status, 200);
    const partials = [
      "navigation",
      "topbar",
      "auth",
      "reports",
      "overview",
      "transaction-form",
      "transaction-history",
      "inventory",
      "dialogs",
    ];
    for (const partial of partials)
      assert.equal(
        (await fetch(`${app.url}/partials/${partial}.html`)).status,
        200,
      );
    const navigation = await fetch(app.url + "/partials/navigation.html");
    const navigationMarkup = await navigation.text();
    assert.ok(
      navigationMarkup.indexOf('href="#finance-section"') <
        navigationMarkup.indexOf('href="#reports-section"'),
    );
    const overview = await fetch(app.url + "/partials/overview.html");
    const overviewMarkup = await overview.text();
    assert.equal((overviewMarkup.match(/<article(?:\s|>)/g) || []).length, 3);
    assert.match(overviewMarkup, /<h2[^>]*>Overview<\/h2>/);
    assert.match(overviewMarkup, /<tbody id="recent-transactions"><\/tbody>/);
    for (const id of ["balance", "income", "expenses"])
      assert.match(overviewMarkup, new RegExp(`id="${id}"`));
    assert.equal((await app.request("/api/categories")).body.length, 8);
    assert.deepEqual((await app.request("/api/summary")).body.allTime, {
      income: 0,
      expenses: 0,
      balance: 0,
    });
    const a = await app.request("/api/transactions", "POST", income);
    assert.equal(a.status, 201);
    const b = await app.request("/api/transactions", "POST", expense);
    assert.equal(b.status, 201);
    assert.deepEqual((await app.request("/api/summary")).body.allTime, {
      income: 10010,
      expenses: 2505,
      balance: 7505,
    });
    const rows = (await app.request("/api/transactions")).body.items;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].id, a.body.id);
    assert.equal(
      (await app.request("/api/transactions?type=expense")).body.items[0].id,
      b.body.id,
    );
    assert.equal(
      (await app.request("/api/transactions?category=1")).body.items.length,
      1,
    );
    assert.equal(
      (await app.request("/api/transactions?type=expense&category=1")).body
        .items.length,
      0,
    );
    assert.equal(
      (
        await app.request("/api/transactions/" + a.body.id, "PUT", {
          ...expense,
          amount: "0.10",
          description: "",
        })
      ).status,
      200,
    );
    assert.deepEqual((await app.request("/api/summary")).body.allTime, {
      income: 0,
      expenses: 2515,
      balance: -2515,
    });
    await app.close();
    app = null;
    app = await start(filename);
    assert.equal((await app.request("/api/transactions")).body.items.length, 2);
    assert.equal(
      app.db
        .prepare(
          "SELECT count(*) count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
        )
        .get().count,
      6,
    );
    assert.equal(
      (await app.request("/api/transactions/" + a.body.id, "DELETE")).status,
      200,
    );
    assert.deepEqual((await app.request("/api/summary")).body.allTime, {
      income: 0,
      expenses: 2505,
      balance: -2505,
    });
    assert.equal(
      (await app.request("/api/transactions/" + b.body.id, "DELETE")).status,
      200,
    );
    assert.deepEqual((await app.request("/api/summary")).body.allTime, {
      income: 0,
      expenses: 0,
      balance: 0,
    });
    assert.equal(
      (await app.request("/api/transactions/999", "DELETE")).status,
      404,
    );
    assert.equal(
      (await app.request("/api/transactions/999", "PUT", income)).status,
      404,
    );
  } finally {
    if (app) await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("rejects invalid input without inserting records", async () => {
  const app = await start(":memory:");
  try {
    for (const invalid of [
      null,
      [],
      {},
      ...["0", "-1", "1.001", "1e3", "NaN", "10000000", "00.10"].map(
        (amount) => ({ ...income, amount }),
      ),
      { ...income, amount: 1 },
      { ...income, date: "2026-02-30" },
      { ...income, date: "0000-01-01" },
      { ...income, type: "other" },
      { ...income, category_id: 4 },
      { ...income, category_id: "1" },
      { ...income, category_id: 99 },
      { ...income, description: "a".repeat(251) },
    ]) {
      assert.equal(
        (await app.request("/api/transactions", "POST", invalid)).status,
        400,
        JSON.stringify(invalid),
      );
    }
    for (const query of ["type=other", "category=abc", "category=1%20OR%201=1"])
      assert.equal(
        (await app.request("/api/transactions?" + query)).status,
        400,
      );
    assert.equal(
      (
        await fetch(app.url + "/api/transactions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: app.cookie,
            "X-CSRF-Token": app.csrf,
          },
          body: "{bad",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(app.url + "/api/transactions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: app.cookie,
            "X-CSRF-Token": app.csrf,
          },
          body: "x".repeat(9000),
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(app.url + "/api/transactions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://evil.example",
          },
          body: JSON.stringify(income),
        })
      ).status,
      403,
    );
    assert.equal((await app.request("/api/transactions")).body.items.length, 0);
    assert.equal(
      (
        await app.request("/api/transactions", "POST", {
          ...income,
          date: "2024-02-29",
          description: "<script>alert(1)</script>",
        })
      ).status,
      201,
    );
    assert.throws(() =>
      app.db
        .prepare(
          "INSERT INTO transactions(type,amount_cents,date,category_id) VALUES ('expense',1,'2026-10-26',1)",
        )
        .run(),
    );
  } finally {
    await app.close();
  }
});
