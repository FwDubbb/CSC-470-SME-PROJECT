import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { createApp } from "../server/index.js";
import { setupPasswordVisibility } from "../public/password-visibility.js";

const markup = readFileSync(
  new URL("../public/sections/auth.html", import.meta.url),
  "utf8",
);

test("sign-in and account creation provide password visibility buttons", () => {
  for (const id of ["password", "signup-confirm-password"]) {
    assert.match(markup, new RegExp(`data-password-toggle="${id}"`));
  }
});

test("visibility controls do not modify password values and can reset", () => {
  const fields = new Map();
  const buttons = [];
  for (const [id, label] of [
    ["password", "password"],
    ["signup-confirm-password", "confirmation password"],
  ]) {
    fields.set(id, { type: "password", value: "a-private-password" });
    const button = {
      dataset: { passwordToggle: id, passwordLabel: label },
      textContent: "Show",
      attrs: {},
      addEventListener(event, handler) { this.handler = handler; },
      setAttribute(name, value) { this.attrs[name] = value; },
    };
    buttons.push(button);
  }
  const reset = setupPasswordVisibility({
    querySelectorAll: () => buttons,
    getElementById: (id) => fields.get(id),
  });
  buttons[0].handler();
  buttons[1].handler();
  assert.equal(fields.get("password").type, "text");
  assert.equal(fields.get("signup-confirm-password").type, "text");
  assert.equal(buttons[0].attrs["aria-label"], "Hide password");
  assert.equal(buttons[1].textContent, "Hide");
  buttons[0].handler();
  assert.equal(fields.get("password").type, "password");
  reset();
  for (const field of fields.values()) {
    assert.equal(field.type, "password");
    assert.equal(field.value, "a-private-password");
  }
  assert.equal(buttons[1].attrs["aria-label"], "Show confirmation password");
});

test("browser can fetch password visibility script", async () => {
  const app = createApp(":memory:");
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  try {
    const response = await fetch(`http://127.0.0.1:${app.server.address().port}/password-visibility.js`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/javascript/);
    assert.match(await response.text(), /setupPasswordVisibility/);
  } finally {
    await new Promise(resolve => app.server.close(resolve));
    app.db.close();
  }
});
