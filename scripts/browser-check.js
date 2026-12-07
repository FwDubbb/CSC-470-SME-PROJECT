import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  existsSync,
  rmSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createApp } from "../server/index.js";
const executable =
  process.env.BROWSER_PATH ||
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  ].find(existsSync);
if (!executable)
  throw new Error(
    "Set BROWSER_PATH to a Chrome or Edge executable to run browser checks.",
  );
const folder = mkdtempSync(join(tmpdir(), "ledger-browser-"));
let browser, socket, app, closeBrowser;
try {
  app = createApp(join(folder, "test.sqlite"));
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const url = `http://127.0.0.1:${app.server.address().port}`;
  browser = spawn(
    executable,
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      "--user-data-dir=" + join(folder, "profile"),
      "about:blank",
    ],
    { stdio: "ignore", windowsHide: true },
  );
  const portFile = join(folder, "profile", "DevToolsActivePort");
  for (let n = 0; n < 100 && !existsSync(portFile); n++)
    await new Promise((r) => setTimeout(r, 100));
  if (!existsSync(portFile))
    throw new Error("Browser debugging endpoint did not start.");
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const target = await (
    await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: "PUT",
    })
  ).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, "open");
  let id = 0;
  const pending = new Map(),
    errors = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown")
      errors.push(
        message.params.exceptionDetails.exception?.description ||
          message.params.exceptionDetails.text,
      );
    const request = pending.get(message.id);
    if (request) {
      pending.delete(message.id);
      clearTimeout(request.timer);
      message.error
        ? request.reject(new Error(message.error.message))
        : request.resolve(message.result);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const requestId = ++id;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error("Browser command timeout: " + method));
      }, 12000);
      pending.set(requestId, { resolve, reject, timer });
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  closeBrowser = () => send("Browser.close");
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails)
      throw new Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text,
      );
    return result.result.value;
  };
  const wait = async (expression) => {
    for (let i = 0; i < 80; i++) {
      if (await evaluate(expression)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(
      "UI condition timed out: " +
        expression +
        "; details: " +
        JSON.stringify(
          await evaluate(
            "({login:document.getElementById('login-message')?.textContent,message:document.getElementById('message')?.textContent,location:location.href})",
          ),
        ) +
        "; errors: " +
        JSON.stringify(errors),
    );
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1365,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url });
  await wait(
    "!!document.getElementById('login-button') && !document.getElementById('login-button').disabled",
  );
  await evaluate(
    "document.getElementById('username').value='browser-owner';document.getElementById('password').value='browser-only-long-passphrase';document.getElementById('signup-confirm-password').value='browser-only-long-passphrase';document.getElementById('login-form').requestSubmit()",
  );
  await wait(
    "!document.getElementById('finance-view').hidden && !document.getElementById('entry-fields').disabled",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('#transactions-section > .section-head h2')?.textContent.trim()==='Transaction History' && !document.querySelector('#transactions-section > .panel.history').contains(document.querySelector('#transactions-section > .section-head'))",
    ),
    true,
    "Transaction History heading should sit above its white card",
  );
  await evaluate("document.getElementById('filter-type').value='income'");
  assert.equal(
    await evaluate("!document.querySelector('.history-filter-panel').open"),
    true,
    "Filter panel should start collapsed",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.history-filter-panel > summary').innerText.trim()",
    ),
    "Show filters",
  );
  await evaluate(
    "document.querySelector('.history-filter-panel > summary').click()",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.history-filter-panel').open && document.getElementById('filter-type').value==='income'",
    ),
    true,
    "Show filters should restore controls without clearing selections",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.history-filter-panel > summary').innerText.trim()",
    ),
    "Hide filters",
  );
  await evaluate(
    "document.querySelector('.history-filter-panel > summary').click()",
  );
  assert.equal(
    await evaluate(
      "!document.querySelector('.history-filter-panel').open && document.querySelector('.history-filter-panel > summary').innerText.trim()==='Show filters'",
    ),
    true,
    "Hide filters should collapse the filter panel",
  );
  await evaluate("document.getElementById('filter-type').value=''");
  assert.equal(
    await evaluate(
      "getComputedStyle(document.getElementById('recent-transactions-title')).fontSize",
    ),
    await evaluate(
      "getComputedStyle(document.getElementById('form-title')).fontSize",
    ),
    "Recent transactions heading should match the New entry heading size",
  );
  await evaluate("document.getElementById('logout').click()");
  await wait("!document.getElementById('login-view').hidden");
  assert.equal(
    await evaluate("document.getElementById('login-button').textContent"),
    "Sign in",
  );
  await evaluate(
    "document.getElementById('username').value='browser-owner';document.getElementById('password').value='browser-only-long-passphrase';document.getElementById('login-form').requestSubmit()",
  );
  await wait(
    "!document.getElementById('finance-view').hidden && !document.getElementById('entry-fields').disabled",
  );
  await evaluate(
    "document.getElementById('amount').value='150.25';document.getElementById('description').value='Browser test income';document.getElementById('transaction-form').requestSubmit()",
  );
  await wait("document.getElementById('count').textContent==='1 record'");
  await wait("document.querySelectorAll('#recent-transactions tr').length===1");
  assert.equal(
    await evaluate("document.getElementById('balance').textContent"),
    "$150.25",
  );
  await evaluate(
    "document.querySelector('input[value=expense]').click();document.getElementById('amount').value='25.10';document.getElementById('description').value='Browser rent';document.getElementById('transaction-form').requestSubmit()",
  );
  await wait("document.getElementById('count').textContent==='2 records'");
  await wait("document.querySelectorAll('#recent-transactions tr').length===2");
  assert.equal(
    await evaluate(
      "document.querySelectorAll('#recent-transactions .actions').length",
    ),
    0,
    "Overview recent transactions should not have row actions",
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#transactions .actions').length"),
    2,
    "Transaction history should retain row actions",
  );
  assert.equal(
    await evaluate("document.getElementById('balance').textContent"),
    "$125.15",
  );
  await evaluate(
    "[...document.querySelectorAll('.actions button')].find(b=>b.textContent==='Duplicate').click()",
  );
  assert.equal(
    await evaluate("document.getElementById('save').textContent"),
    "Add duplicate",
  );
  await evaluate("document.getElementById('cancel').click()");
  await evaluate(
    "[...document.querySelectorAll('.actions button')].find(b=>b.textContent==='Edit').click();document.getElementById('amount').value='20.00';document.getElementById('transaction-form').requestSubmit()",
  );
  await wait("document.getElementById('balance').textContent==='$130.25'");
  await evaluate(
    "document.getElementById('filter-search').value='rent';document.getElementById('filter-search').dispatchEvent(new Event('input'))",
  );
  await wait("document.getElementById('count').textContent==='1 record'");
  assert.equal(
    await evaluate(
      "document.querySelectorAll('#recent-transactions tr').length",
    ),
    2,
    "Overview recent transactions should ignore history filters",
  );
  assert.equal(
    await evaluate("document.getElementById('filtered-expenses').textContent"),
    "$20.00",
  );
  await evaluate("document.querySelector('.actions .delete').click()");
  await wait("document.getElementById('delete-dialog').open");
  await evaluate(
    "document.querySelector('#delete-dialog button[value=cancel]').click()",
  );
  await wait(
    "!document.getElementById('delete-dialog').open && !document.querySelector('.actions .delete').disabled",
  );
  assert.equal(
    await evaluate("document.getElementById('count').textContent"),
    "1 record",
  );
  await evaluate("document.querySelector('.actions .delete').click()");
  await wait("document.getElementById('delete-dialog').open");
  await evaluate(
    "document.querySelector('#delete-dialog button[value=delete]').click()",
  );
  await wait("document.getElementById('count').textContent==='0 records'");
  await evaluate("document.getElementById('clear-filters').click()");
  await wait("document.getElementById('count').textContent==='1 record'");
  await evaluate(
    "document.getElementById('item-name').value='Notebook';document.getElementById('item-quantity').value='10';document.getElementById('item-price').value='3.25';document.getElementById('inventory-form').requestSubmit()",
  );
  await wait(
    "document.querySelectorAll('#inventory-items tr').length===1 && !document.getElementById('inventory-fields').disabled",
  );
  assert.equal(
    await evaluate(
      "document.querySelectorAll('#inventory-items td')[1].textContent",
    ),
    "10",
  );
  await evaluate(
    "[...document.querySelectorAll('#inventory-items .actions button')].find(button=>button.textContent==='Edit').click();document.getElementById('item-quantity').value='0';document.getElementById('inventory-form').requestSubmit()",
  );
  await wait(
    "document.querySelector('#inventory-items .badge').textContent==='Out of stock' && !document.getElementById('inventory-fields').disabled",
  );
  await evaluate(
    "document.getElementById('inventory-search').value='missing';document.getElementById('inventory-search').dispatchEvent(new Event('input'))",
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#inventory-items tr').length"),
    0,
  );
  await evaluate(
    "document.getElementById('inventory-search').value='';document.getElementById('inventory-search').dispatchEvent(new Event('input'))",
  );
  await send("Page.reload");
  await wait(
    "!!document.querySelector('#inventory-items .badge') && document.querySelector('#inventory-items .badge').textContent==='Out of stock'",
  );
  assert.equal(
    await evaluate("document.getElementById('balance').textContent"),
    "$150.25",
  );
  assert.equal(
    await evaluate(
      "document.getElementById('inventory-message').classList.contains('error')",
    ),
    false,
  );
  assert.equal(
    await evaluate(
      "document.getElementById('message').classList.contains('error')",
    ),
    false,
    "UI shows an unexpected error",
  );
  const artifacts = resolve("artifacts");
  await wait(
    "!document.getElementById('report-content').hidden && document.querySelectorAll('#report-table tr').length===12",
  );
  await evaluate(
    "document.getElementById('report-month').value=new Date().getMonth();document.getElementById('report-month').dispatchEvent(new Event('change'))",
  );
  assert.equal(
    await evaluate("document.getElementById('report-net').textContent"),
    "$150.25",
  );
  assert.equal(
    await evaluate(
      "document.querySelectorAll('#report-bars .report-month-target').length",
    ),
    12,
  );
  await evaluate(
    "document.querySelectorAll('#report-bars .report-month-target')[(new Date().getMonth()+1)%12].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))",
  );
  assert.equal(
    await evaluate("document.getElementById('report-month').value"),
    String((new Date().getMonth() + 1) % 12),
  );
  assert.ok(
    (
      await evaluate("document.getElementById('report-status').textContent")
    ).includes("No transactions"),
  );
  await evaluate(
    "document.getElementById('report-month').value=new Date().getMonth();document.getElementById('report-month').dispatchEvent(new Event('change'));document.getElementById('reports-section').scrollIntoView()",
  );
  mkdirSync(artifacts, { recursive: true });
  const desktop = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  writeFileSync(
    join(artifacts, "desktop.png"),
    Buffer.from(desktop.data, "base64"),
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  assert.ok(
    await evaluate("document.documentElement.scrollWidth<=window.innerWidth"),
    "Mobile viewport has horizontal page overflow",
  );
  const mobile = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  writeFileSync(
    join(artifacts, "mobile.png"),
    Buffer.from(mobile.data, "base64"),
  );
  await evaluate("document.getElementById('logout').click()");
  await wait(
    "!document.getElementById('login-view').hidden && document.getElementById('finance-view').hidden",
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#report-table tr').length"),
    0,
    "Signing out clears report data",
  );
  assert.equal(
    await evaluate(
      "document.querySelectorAll('#recent-transactions tr').length",
    ),
    0,
    "Signing out clears recent transaction data",
  );
  const loginMobile = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  writeFileSync(
    join(artifacts, "login-mobile.png"),
    Buffer.from(loginMobile.data, "base64"),
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1365,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const loginDesktop = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  writeFileSync(
    join(artifacts, "login-desktop.png"),
    Buffer.from(loginDesktop.data, "base64"),
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#transactions tr').length"),
    0,
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#inventory-items tr').length"),
    0,
  );
  await evaluate(
    "document.getElementById('username').value='browser-owner';document.getElementById('password').value='browser-only-long-passphrase';document.getElementById('login-form').requestSubmit()",
  );
  await wait(
    "document.querySelectorAll('#inventory-items tr').length===1 && !document.getElementById('finance-view').hidden",
  );
  await evaluate("document.querySelector('#inventory-items .delete').click()");
  await wait("document.getElementById('inventory-delete-dialog').open");
  await evaluate(
    "document.querySelector('#inventory-delete-dialog button[value=cancel]').click()",
  );
  await wait(
    "!document.getElementById('inventory-delete-dialog').open && !document.querySelector('#inventory-items .delete').disabled",
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#inventory-items tr').length"),
    1,
  );
  await evaluate("document.querySelector('#inventory-items .delete').click()");
  await wait("document.getElementById('inventory-delete-dialog').open");
  await evaluate(
    "document.querySelector('#inventory-delete-dialog button[value=delete]').click()",
  );
  await wait("document.querySelectorAll('#inventory-items tr').length===0");
  assert.equal(
    await evaluate(
      "document.getElementById('inventory-message').classList.contains('error')",
    ),
    false,
  );
  await evaluate("document.getElementById('logout').click()");
  await wait("!document.getElementById('login-view').hidden");
  await evaluate(
    "document.getElementById('auth-signup').click();document.getElementById('username').value='second-person';document.getElementById('password').value='second-person-long-passphrase';document.getElementById('signup-confirm-password').value='second-person-long-passphrase';document.getElementById('login-form').requestSubmit()",
  );
  await wait(
    "!document.getElementById('finance-view').hidden && !document.getElementById('entry-fields').disabled && document.getElementById('owner-name').textContent==='second-person'",
  );
  assert.equal(
    await evaluate("document.getElementById('balance').textContent"),
    "$0.00",
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#transactions tr').length"),
    0,
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#inventory-items tr').length"),
    0,
  );
  await evaluate(
    "document.getElementById('amount').value='75.00';document.getElementById('description').value='Second person private income';document.getElementById('transaction-form').requestSubmit()",
  );
  await wait("document.getElementById('balance').textContent==='$75.00'");
  await evaluate(
    "document.getElementById('item-name').value='Second person stock';document.getElementById('item-quantity').value='4';document.getElementById('item-price').value='5.00';document.getElementById('inventory-form').requestSubmit()",
  );
  await wait(
    "document.querySelectorAll('#inventory-items tr').length===1 && !document.getElementById('inventory-fields').disabled",
  );
  await evaluate("document.getElementById('logout').click()");
  await wait("!document.getElementById('login-view').hidden");
  await evaluate(
    "document.getElementById('username').value='browser-owner';document.getElementById('password').value='browser-only-long-passphrase';document.getElementById('login-form').requestSubmit()",
  );
  await wait(
    "!document.getElementById('finance-view').hidden && !document.getElementById('entry-fields').disabled && document.getElementById('owner-name').textContent==='browser-owner'",
  );
  assert.equal(
    await evaluate("document.getElementById('balance').textContent"),
    "$150.25",
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#transactions tr').length"),
    1,
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#inventory-items tr').length"),
    0,
  );
  assert.ok(
    !(
      await evaluate("document.getElementById('transactions').textContent")
    ).includes("Second person"),
  );
  await evaluate(
    "document.getElementById('item-name').value='Notebook for sales';document.getElementById('item-quantity').value='3';document.getElementById('item-price').value='5.00';document.getElementById('inventory-form').requestSubmit()",
  );
  await wait(
    "document.querySelectorAll('#inventory-items tr').length===1 && !document.getElementById('inventory-fields').disabled",
  );
  await evaluate(
    "[...document.querySelectorAll('#inventory-items button')].find(button=>button.textContent==='Sell').click()",
  );
  assert.equal(
    await evaluate("document.getElementById('entry-mode').value"),
    "sale",
  );
  assert.equal(
    await evaluate("document.getElementById('amount').value"),
    "5.00",
  );
  const saleScreen = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  writeFileSync(
    join(artifacts, "record-sale.png"),
    Buffer.from(saleScreen.data, "base64"),
  );
  await evaluate("document.getElementById('transaction-form').requestSubmit()");
  await wait(
    "document.getElementById('balance').textContent==='$155.25' && document.querySelectorAll('#inventory-items td')[1].textContent==='2' && !document.getElementById('entry-fields').disabled",
  );
  assert.ok(
    (
      await evaluate(
        "document.querySelector('#transactions .sale-detail').textContent",
      )
    ).includes("1 x Notebook for sales"),
  );
  await evaluate(
    "[...document.querySelectorAll('#transactions tr:first-child .actions button')].find(button=>button.textContent==='Edit').click();document.getElementById('sale-quantity').value='2';document.getElementById('sale-quantity').dispatchEvent(new Event('input'));document.getElementById('transaction-form').requestSubmit()",
  );
  await wait(
    "document.getElementById('balance').textContent==='$160.25' && document.querySelectorAll('#inventory-items td')[1].textContent==='1' && !document.getElementById('entry-fields').disabled",
  );
  await evaluate(
    "[...document.querySelectorAll('#transactions tr:first-child .actions button')].find(button=>button.textContent==='Edit').click();document.getElementById('sale-quantity').value='9';document.getElementById('sale-quantity').dispatchEvent(new Event('input'));document.getElementById('transaction-form').requestSubmit()",
  );
  await wait(
    "document.getElementById('message').textContent.includes('Not enough stock') && !document.getElementById('entry-fields').disabled",
  );
  assert.equal(
    await evaluate("document.getElementById('balance').textContent"),
    "$160.25",
  );
  assert.equal(
    await evaluate(
      "document.querySelectorAll('#inventory-items td')[1].textContent",
    ),
    "1",
  );
  await evaluate(
    "document.getElementById('cancel').click();document.querySelector('#transactions tr:first-child .delete').click()",
  );
  await wait("document.getElementById('delete-dialog').open");
  assert.ok(
    (
      await evaluate(
        "document.getElementById('delete-transaction-note').textContent",
      )
    ).includes("restores 2"),
  );
  await evaluate(
    "document.querySelector('#delete-dialog button[value=delete]').click()",
  );
  await wait(
    "document.getElementById('balance').textContent==='$150.25' && document.querySelectorAll('#inventory-items td')[1].textContent==='3' && !document.getElementById('entry-fields').disabled",
  );
  assert.equal(
    await evaluate(
      "document.getElementById('message').classList.contains('error')",
    ),
    false,
  );
  // Populate a separate historical year in the disposable test database so every
  // chart is exercised without adding example data to the user's real account.
  const reportUser = app.db
    .prepare("SELECT id FROM users WHERE username=?")
    .get("browser-owner").id;
  const reportEntry = app.db.prepare(
    "INSERT INTO transactions(user_id,type,amount_cents,date,category_id,description) VALUES (?,?,?,?,?,?)",
  );
  for (let month = 1; month <= 12; month++) {
    const date = `2024-${String(month).padStart(2, "0")}-15`;
    reportEntry.run(
      reportUser,
      "income",
      180000 + month * 17000,
      date,
      1,
      "Report fixture sales",
    );
    reportEntry.run(
      reportUser,
      "expense",
      75000 + month * 9000,
      date,
      4,
      "Report fixture rent",
    );
    reportEntry.run(
      reportUser,
      "expense",
      22000 + month * 3000,
      date,
      6,
      "Report fixture supplies",
    );
  }
  await evaluate("document.getElementById('report-retry').click()");
  await wait(
    "[...document.getElementById('report-year').options].some(option=>option.value==='2024')",
  );
  await evaluate(
    "document.getElementById('report-year').value='2024';document.getElementById('report-year').dispatchEvent(new Event('change'))",
  );
  await wait(
    "!document.getElementById('report-content').hidden && document.getElementById('report-table-caption').textContent.includes('2024')",
  );
  await evaluate(
    "document.getElementById('report-month').value='0';document.getElementById('report-month').dispatchEvent(new Event('change'))",
  );
  assert.equal(
    await evaluate("document.getElementById('report-net').textContent"),
    "$880.00",
  );
  assert.equal(
    await evaluate(
      "document.querySelectorAll('#report-category-list li').length",
    ),
    2,
  );
  assert.equal(
    await evaluate("document.querySelectorAll('#report-donut circle').length"),
    3,
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1365,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate("document.getElementById('reports-section').scrollIntoView()");
  const reportDesktop = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(
    join(artifacts, "reports-desktop.png"),
    Buffer.from(reportDesktop.data, "base64"),
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  assert.ok(
    await evaluate("document.documentElement.scrollWidth<=window.innerWidth"),
    "Reports overflow the mobile page",
  );
  const reportMobile = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(
    join(artifacts, "reports-mobile.png"),
    Buffer.from(reportMobile.data, "base64"),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Browser checks passed: first-run signup, automatic login, subsequent sign-in, income/expense entry, edit, duplicate review, filtering, totals, delete confirmation, mobile layout, inventory CRUD/search/reload, logout, and separate-account data isolation, linked sales, stock adjustments, and overselling protection. Screenshots: artifacts/desktop.png and artifacts/mobile.png",
  );
} finally {
  try {
    await closeBrowser?.();
    await new Promise((r) => setTimeout(r, 500));
  } catch {}
  socket?.close();
  if (browser && browser.exitCode === null) {
    try {
      if (process.platform === "win32")
        execFileSync("taskkill", ["/PID", String(browser.pid), "/T", "/F"], {
          stdio: "ignore",
          windowsHide: true,
        });
      else browser.kill();
    } catch {}
  }
  if (app) {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
  }
  try {
    rmSync(folder, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  } catch {
    console.warn("Browser temporary profile cleanup was blocked by Windows.");
  }
}
