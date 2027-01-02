import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Needs the API on :5180 (Vite on :5175 is started by playwright.config.ts).
const FIXTURE = join(import.meta.dirname, "../../api/tests/Composa.Api.Tests/Fixtures/workify");

async function buildZip(): Promise<Buffer> {
  const zip = new JSZip();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else zip.file(relative(FIXTURE, p).split("\\").join("/"), readFileSync(p));
    }
  };
  walk(FIXTURE);
  return zip.generateAsync({ type: "nodebuffer" });
}

async function register(page: Page, name: string, email: string) {
  await page.goto("/register");
  await page.getByLabel("Display name", { exact: true }).fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Passw0rd!123");
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();
}

// Content-Security-Policy violations and uncaught errors fail the test (the preview run uses production headers).
function watchErrors(page: Page, errors: string[]) {
  page.on("console", (m) => { if (m.type() === "error" && /content security policy|refused to/i.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
}

test("import, edit, publish, share, read-only view", async ({ browser }) => {
  const errors: string[] = [];
  const stamp = Date.now();
  const nameB = `Viewer B ${stamp}`;
  const ctxB = await browser.newContext();
  const pageB = await ctxB.newPage();
  watchErrors(pageB, errors);
  await register(pageB, nameB, `b-${stamp}@example.com`);

  const ctxA = await browser.newContext();
  const page = await ctxA.newPage();
  watchErrors(page, errors);
  await register(page, `Owner A ${stamp}`, `a-${stamp}@example.com`);

  // Import the fixture zip
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByLabel("Choose a zip", { exact: true }).setInputFiles({ name: "workify.zip", mimeType: "application/zip", buffer: await buildZip() });
  await expect(page.getByRole("region", { name: "Import preview" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Create design system", exact: true }).click();
  await expect(page).toHaveURL(/\/ds\/[0-9a-f-]+\/tokens/);
  const dsName = ((await page.getByRole("heading", { level: 1 }).first().textContent()) ?? "").trim();
  expect(dsName).not.toBe("");

  // Components render as previews
  await page.getByRole("link", { name: "Components", exact: true }).click();
  await expect(page.locator('iframe[title^="Preview of"]').first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Actions", exact: true })).toBeVisible();

  // A new empty token stays quiet until Save, then names the row in plain words
  await page.getByRole("link", { name: "Tokens", exact: true }).click();
  await page.getByRole("button", { name: "Add token", exact: true }).click();
  await expect(page.getByRole("alert", { name: "Validation errors" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert", { name: "Validation errors" })).toContainText("– Name: Name is required");
  await page.getByRole("button", { name: "Remove token", exact: true }).click();
  await expect(page.getByRole("alert", { name: "Validation errors" })).toHaveCount(0);

  // Typography template adds styles
  await page.getByRole("tab", { name: "Typography", exact: true }).click();
  await page.getByLabel("Typography template", { exact: true }).selectOption("material3");
  await page.getByRole("button", { name: "Add from template", exact: true }).click();
  await expect(page.getByLabel("Name of style display-large", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Colors", exact: true }).click();

  // Edit a token and save
  const value = page.getByLabel("Value of color-primary", { exact: true });
  await value.fill("#7b1114");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Unsaved changes")).toBeHidden();

  // Dark mode: System → Light → Dark
  await page.getByRole("button", { name: /^Theme: System/ }).click();
  await page.getByRole("button", { name: /^Theme: Light/ }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  // The code editor (bundled Monaco, web workers) loads under the CSP, in its dark theme
  await page.getByRole("tab", { name: "Raw JSON", exact: true }).click();
  await expect(page.locator(".monaco-editor.vs-dark").first()).toBeVisible();
  await page.getByRole("button", { name: /^Theme: Dark/ }).click();

  // Publish v1
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByLabel("Release notes", { exact: true }).fill("First release");
  await page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published v1").first()).toBeVisible();

  // Share with B as viewer
  await page.getByRole("link", { name: "Sharing", exact: true }).click();
  await page.getByLabel("Search by name or full email", { exact: true }).fill(nameB);
  await page.getByRole("button", { name: `Add ${nameB}` }).click();
  await expect(page.getByRole("button", { name: `Remove ${nameB}` })).toBeVisible();

  // B sees it under "Shared with me" and has no edit controls
  await pageB.goto("/");
  const shared = pageB.getByRole("region", { name: "Shared with me" });
  await expect(shared.getByText(dsName, { exact: true }).first()).toBeVisible();
  await shared.getByRole("link", { name: dsName }).click();
  await expect(pageB).toHaveURL(/\/v\/1\/tokens/);
  await expect(pageB.getByText("v1 (read-only)")).toBeVisible();
  await expect(pageB.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(pageB.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await expect(pageB.getByLabel("Value of color-primary", { exact: true })).toHaveAttribute("readonly", "");

  // B, a viewer, can see who else is in it
  await pageB.getByRole("navigation", { name: "Release sections" }).getByRole("link", { name: "People", exact: true }).click();
  const people = pageB.getByRole("list", { name: "People in this design system" });
  await expect(people.getByRole("listitem")).toHaveCount(2);
  await expect(people.getByRole("listitem").filter({ hasText: `${nameB} (you)` })).toContainText("Viewer");
  expect(errors).toEqual([]);
});

test("API keys: create, connect over MCP, rotate, revoke", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  await register(page, `Agent owner ${stamp}`, `k-${stamp}@example.com`);

  await page.getByRole("link", { name: "API keys", exact: true }).click();
  await page.getByLabel("Key name", { exact: true }).fill("Claude Code");
  await page.getByLabel("Your password", { exact: true }).fill("Passw0rd!123"); // a key outlives the session, so it takes the password
  await page.getByRole("button", { name: "Create key", exact: true }).click();
  const token = await page.getByLabel("API key", { exact: true }).inputValue();
  expect(token).toMatch(/^cmp_[0-9A-Za-z]{49}$/);
  await expect(page.getByLabel("Claude Code command", { exact: true })).toHaveValue(new RegExp(`/mcp --header "Authorization: Bearer ${token}"$`));
  await page.getByRole("button", { name: "I've saved it", exact: true }).click();
  await expect(page.getByText(`cmp_…${token.slice(-4)}`)).toBeVisible();

  // An MCP client with the key sees Composa's tools (through the same /mcp proxy the app uses).
  const mcp = (t: string) => page.request.post("/mcp", {
    headers: { Authorization: `Bearer ${t}`, Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  });
  const listed = await mcp(token);
  expect(listed.status()).toBe(200);
  expect(await listed.text()).toContain("list_design_systems");

  // Rotate with no grace period: a new key is shown and the old one stops working.
  await page.getByRole("button", { name: "Rotate Claude Code", exact: true }).first().click();
  await page.getByLabel("Old key stops working", { exact: true }).selectOption("0");
  await page.getByRole("dialog").getByLabel("Your password", { exact: true }).fill("Passw0rd!123");
  await page.getByRole("button", { name: "Rotate key", exact: true }).click();
  const rotated = await page.getByLabel("API key", { exact: true }).inputValue();
  expect(rotated).not.toBe(token);
  expect((await mcp(token)).status()).toBe(401);
  expect((await mcp(rotated)).status()).toBe(200);
  await page.getByRole("button", { name: "I've saved it", exact: true }).click();

  // Revoke the new key.
  const row = page.getByRole("row").filter({ hasText: `cmp_…${rotated.slice(-4)}` });
  await row.getByRole("button", { name: "Revoke Claude Code", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke key", exact: true }).click();
  await expect(page.getByText(`cmp_…${rotated.slice(-4)}`)).toHaveCount(0);
  expect((await mcp(rotated)).status()).toBe(401);
  expect(errors).toEqual([]);
});

test("phone layout: menu, section tabs, no sideways scrolling", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  await register(page, `Phone ${stamp}`, `p-${stamp}@example.com`);
  const noOverflow = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // Account actions live behind the menu button below 768px.
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "API keys" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("navigation", { name: "Account" })).toBeHidden();
  await noOverflow();

  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByLabel("Choose a zip", { exact: true }).setInputFiles({ name: "workify.zip", mimeType: "application/zip", buffer: await buildZip() });
  await expect(page.getByRole("region", { name: "Import preview" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Create design system", exact: true }).click();
  await expect(page).toHaveURL(/\/ds\/[0-9a-f-]+\/tokens/);
  await noOverflow();

  const sections = page.getByRole("navigation", { name: "Design system sections" });
  for (const s of ["Components", "Docs", "Assets", "Releases", "Sharing", "Settings"]) {
    await sections.getByRole("link", { name: s, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${s.toLowerCase()}$`));
    await noOverflow();
  }
  expect(errors).toEqual([]);
  await ctx.close();
});

test("transfer ownership to a member", async ({ browser }) => {
  const errors: string[] = [];
  const stamp = Date.now();
  const nameB = `Heir ${stamp}`;
  const ctxB = await browser.newContext();
  const pageB = await ctxB.newPage();
  await register(pageB, nameB, `h-${stamp}@example.com`);
  const page = await (await browser.newContext()).newPage();
  watchErrors(page, errors);
  await register(page, `Founder ${stamp}`, `f-${stamp}@example.com`);

  await page.getByRole("button", { name: "New design system", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill(`Handover ${stamp}`);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/ds\/[0-9a-f-]+/);
  await page.getByRole("link", { name: "Sharing", exact: true }).click();
  await page.getByLabel("Search by name or full email", { exact: true }).fill(nameB);
  await expect(page.getByRole("option").filter({ hasText: nameB })).toContainText("Unverified email");
  await expect(page.getByRole("option").filter({ hasText: nameB })).not.toContainText("@example.com"); // a name search shows no emails
  await page.getByRole("button", { name: `Add ${nameB}` }).click();
  await page.getByRole("button", { name: `Make ${nameB} the owner` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Transfer ownership", exact: true }).click();
  // (With Google sign-in set up, this needs a verified email; the API tests cover that. The test server has no Google.)
  await expect(page.getByText(`Only the owner (${nameB}) can change who has access.`)).toBeVisible();

  await pageB.goto(page.url());
  await expect(pageB.getByRole("heading", { name: "Members" })).toBeVisible();
  await expect(pageB.getByLabel(`Role of Founder ${stamp}`)).toHaveValue("editor");
  expect(errors).toEqual([]);
  await ctxB.close();
});

async function createDesignSystem(page: Page, name: string) {
  await page.getByRole("button", { name: "New design system", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/ds\/[0-9a-f-]+\/tokens$/);
  return page.url().replace(/\/tokens$/, "");
}

test("publish lists the changes and refuses an unchanged draft", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  await register(page, `Publisher ${stamp}`, `pub-${stamp}@example.com`);
  await createDesignSystem(page, `Changes ${stamp}`);

  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByText("This is the first release")).toBeVisible();
  await dialog.getByLabel("Release notes", { exact: true }).fill("v1");
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published v1").first()).toBeVisible();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByText("No changes since v1.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill(`Changes ${stamp} renamed`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Changes ${stamp} renamed` })).toBeVisible();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByText("1 change since v1:")).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Changes since the last release" })).toContainText("Name");
  await expect(dialog.getByLabel("Release notes", { exact: true })).toHaveValue("- Details: changed Name");
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published v2").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("people with the same design system open see each other", async ({ browser }) => {
  const stamp = Date.now();
  const ctxA = await browser.newContext(), ctxB = await browser.newContext();
  const a = await ctxA.newPage(), b = await ctxB.newPage();
  await register(b, `Bea ${stamp}`, `bea-${stamp}@example.com`);
  await register(a, `Al ${stamp}`, `al-${stamp}@example.com`);
  const url = await createDesignSystem(a, `Together ${stamp}`);
  await a.getByRole("link", { name: "Sharing", exact: true }).click();
  await a.getByLabel("Role for new person", { exact: true }).selectOption("editor"); // viewers only see published versions
  await a.getByLabel("Search by name or full email", { exact: true }).fill(`Bea ${stamp}`);
  await a.getByRole("button", { name: `Add Bea ${stamp}` }).click();
  await expect(a.getByLabel(`Role of Bea ${stamp}`)).toHaveValue("editor");
  await a.getByRole("link", { name: "Tokens", exact: true }).click();

  await b.goto(`${url}/components`);
  await expect(b.getByRole("group", { name: `Also here: Al ${stamp} (Tokens)` })).toBeVisible();
  await a.reload(); // pings at once instead of waiting for the next 15 s beat
  await expect(a.getByRole("group", { name: `Also here: Bea ${stamp} (Components)` })).toBeVisible();

  await b.getByRole("link", { name: "People", exact: true }).click();
  const people = b.getByRole("list", { name: "People in this design system" });
  await expect(people.getByRole("listitem")).toHaveCount(2);
  await expect(people.getByRole("listitem").filter({ hasText: `Al ${stamp}` })).toContainText("Owner");
  await expect(people.getByRole("listitem").filter({ hasText: `Bea ${stamp} (you)` })).toContainText("Editor");

  await b.close(); // leaving says goodbye right away
  await a.reload();
  await expect(a.getByRole("group", { name: /^Also here/ })).toHaveCount(0);
  await ctxA.close(); await ctxB.close();
});

// 8×8 orange PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP46seAFWEXHbQSAMrZUMH4iwsFAAAAAElFTkSuQmCC", "base64");

test("account settings: picture, name, motion, sign out everywhere", async ({ browser }) => {
  const errors: string[] = [];
  const stamp = Date.now();
  const email = `me-${stamp}@example.com`;
  const page = await (await browser.newContext()).newPage();
  watchErrors(page, errors);
  await register(page, `Sam ${stamp}`, email);
  const other = await (await browser.newContext()).newPage();
  await other.goto("/login");
  await other.getByLabel("Email", { exact: true }).fill(email);
  await other.getByLabel("Password", { exact: true }).fill("Passw0rd!123");
  await other.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(other.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Account settings" }).click();
  const profile = page.getByRole("region", { name: "Profile" });
  await profile.locator('input[type="file"]').setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Profile picture updated", { exact: true })).toBeVisible();
  await expect(page.getByRole("banner").locator('img[src*="/avatar?v="]')).toBeVisible();

  await profile.getByLabel("Display name", { exact: true }).fill(`Samantha ${stamp}`);
  await profile.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(page.getByRole("banner")).toContainText(`Samantha ${stamp}`);

  // The switch flips straight away (before the save returns) and stays flipped.
  await profile.getByRole("checkbox", { name: /Show me to others/ }).uncheck();
  await expect(profile.getByRole("checkbox", { name: /Show me to others/ })).not.toBeChecked();
  await profile.getByRole("checkbox", { name: /Show me to others/ }).check();

  await page.getByRole("region", { name: "Appearance" }).getByLabel(/Reduce motion/).check();
  await expect(page.locator("html")).toHaveClass(/reduce-motion/);

  const pw = page.getByRole("region", { name: "Password" });
  await pw.getByLabel("Current password", { exact: true }).fill("wrong-password");
  await pw.getByLabel("New password", { exact: true }).fill("Another-pass-42");
  await pw.getByLabel("Confirm new password", { exact: true }).fill("Another-pass-42");
  await pw.getByRole("button", { name: "Change password", exact: true }).click();
  await expect(pw.getByRole("alert")).toHaveText("Your current password is incorrect.");

  await page.getByRole("button", { name: "Sign out everywhere else" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out others", exact: true }).click();
  await expect(page.getByText("Signed out everywhere else", { exact: true })).toBeVisible();
  await other.reload();
  await expect(other).toHaveURL(/\/login/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Account settings" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("home page: drag to reorder, keyboard reorder, sorting", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  await register(page, `Sorter ${stamp}`, `sort-${stamp}@example.com`);
  for (const n of ["Alpha", "Bravo", "Charlie"]) {
    await createDesignSystem(page, `${n} ${stamp}`);
    await page.goto("/");
  }
  const mine = page.getByRole("region", { name: "My design systems" });
  const order = async () => (await mine.getByRole("heading", { level: 3 }).allTextContents()).map((t) => t.split(" ")[0]);
  await expect.poll(order).toEqual(["Charlie", "Bravo", "Alpha"]); // newest first until arranged

  // Keyboard: pick up Alpha, move it two places to the front, drop.
  const saved = () => page.waitForResponse((r) => r.url().endsWith("/api/design-systems/order") && r.status() === 204);
  await mine.getByRole("button", { name: `Reorder Alpha ${stamp}` }).focus();
  let done = saved();
  const said = (text: string | RegExp) => expect(page.getByRole("status").filter({ hasText: text })).toHaveCount(1);
  await page.keyboard.press("Space");
  await said(new RegExp(`Alpha ${stamp}.*position 3 of 3`)); // wait for each step, as a screen-reader user would
  // The first arrow can land before the drag is ready on a slow machine: repeat it until the move is announced.
  // (An extra press only moves Alpha one step further, which the next step needs anyway.)
  await expect(async () => {
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("status").filter({ hasText: new RegExp(`Alpha ${stamp} moved to position [12] of 3`) })).toHaveCount(1, { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect(async () => {
    await page.keyboard.press("ArrowLeft");
    await said(`Alpha ${stamp} moved to position 1 of 3.`);
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press("Space");
  await done;
  await expect.poll(order).toEqual(["Alpha", "Charlie", "Bravo"]);

  // Mouse: drag Bravo onto the first card.
  const from = (await mine.getByRole("button", { name: `Reorder Bravo ${stamp}` }).boundingBox())!;
  const to = (await mine.getByRole("listitem").first().boundingBox())!;
  done = saved();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x - 10, from.y + 10, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
  await done;
  await expect.poll(order).toEqual(["Bravo", "Alpha", "Charlie"]);

  await page.reload();
  await expect.poll(order).toEqual(["Bravo", "Alpha", "Charlie"]); // saved to the account

  await mine.getByLabel("Sort My design systems").selectOption("name-desc");
  await expect.poll(order).toEqual(["Charlie", "Bravo", "Alpha"]);
  await expect(mine.getByRole("button", { name: /^Reorder/ })).toHaveCount(0);
  await page.reload();
  await expect.poll(order).toEqual(["Charlie", "Bravo", "Alpha"]); // sort choice remembered
  await mine.getByLabel("Sort My design systems").selectOption("custom");
  await expect.poll(order).toEqual(["Bravo", "Alpha", "Charlie"]);
  expect(errors).toEqual([]);
});

/** Drops a file on a drop zone the way a browser does, with a DataTransfer. */
async function dropFile(page: Page, target: ReturnType<Page["getByText"]>, name: string, type: string, data: Buffer) {
  const dt = await page.evaluateHandle(({ name, type, b64 }) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const t = new DataTransfer(); t.items.add(new File([bytes], name, { type })); return t;
  }, { name, type, b64: data.toString("base64") });
  await target.dispatchEvent("dragover", { dataTransfer: dt });
  await target.dispatchEvent("drop", { dataTransfer: dt });
}

test("import with preview, replace a draft from zip, public feed, copy a release", async ({ browser }) => {
  const errors: string[] = [];
  const stamp = Date.now();
  const a = await (await browser.newContext()).newPage(), b = await (await browser.newContext()).newPage();
  watchErrors(a, errors); watchErrors(b, errors);
  await register(b, `Reader ${stamp}`, `reader-${stamp}@example.com`);
  await register(a, `Maker ${stamp}`, `maker-${stamp}@example.com`);
  const zip = await buildZip();

  // Drop a zip: preview first, nothing created until Create.
  await a.getByRole("button", { name: "Import", exact: true }).click();
  const dialog = a.getByRole("dialog");
  await dropFile(a, dialog.getByText("Choose a zip"), "workify.zip", "application/zip", zip);
  const preview = dialog.getByRole("region", { name: "Import preview" });
  await expect(preview).toContainText("components");
  await expect(preview).toContainText("Files that will be left out (1)"); // the fixture's assets/Logos/README.md
  await dialog.getByLabel("Name", { exact: true }).fill(`Dropped ${stamp}`);
  await dialog.getByRole("button", { name: "Create design system", exact: true }).click();
  await expect(a.getByRole("heading", { level: 1, name: `Dropped ${stamp}` })).toBeVisible();

  // Replace an empty design system's draft from the zip, after seeing the changes.
  await a.goto("/");
  const target = await createDesignSystem(a, `Target ${stamp}`);
  await a.goto(`${target}/settings`);
  const replace = a.getByRole("region", { name: "Replace draft from zip" });
  await replace.getByLabel("Choose a zip", { exact: true }).setInputFiles({ name: "workify.zip", mimeType: "application/zip", buffer: zip });
  await expect(replace.getByRole("region", { name: "Changes the import would make" })).toContainText("Button");
  await replace.getByRole("button", { name: "Replace draft…" }).click();
  await a.getByRole("dialog").getByRole("button", { name: "Replace draft", exact: true }).click();
  await expect(a.getByText("Draft replaced from zip", { exact: true })).toBeVisible();
  await expect(a.getByRole("heading", { level: 1, name: `Target ${stamp}` })).toBeVisible(); // the name stays
  await a.getByRole("link", { name: "Components", exact: true }).click();
  await expect(a.getByRole("link", { name: /Button/ }).first()).toBeVisible();

  // Publish and open it to everyone: it shows in other people's public feed, not "Shared with me".
  await a.getByRole("button", { name: "Publish", exact: true }).click();
  await a.getByRole("dialog").getByLabel("Release notes", { exact: true }).fill("v1");
  await a.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
  await expect(a.getByText("Published v1").first()).toBeVisible();
  await a.goto(`${target}/sharing`);
  await a.getByLabel(/All signed-in users/).click(); // the radio follows the server, so it checks once the save lands
  await expect(a.getByLabel(/All signed-in users/)).toBeChecked();
  const publicFeed = b.getByRole("region", { name: "Public design systems" });
  await expect(async () => { // the visibility switch saves in the background
    await b.goto("/");
    await expect(publicFeed.getByRole("heading", { name: `Target ${stamp}` })).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(b.getByRole("region", { name: "Shared with me" }).getByRole("heading", { name: `Target ${stamp}` })).toHaveCount(0);

  // A reader copies the published version into a design system of their own.
  await publicFeed.getByRole("link", { name: new RegExp(`Target ${stamp}`) }).click();
  await expect(b).toHaveURL(/\/v\/1\/tokens/);
  // Like a public repository's contributors, the people behind it are visible to readers.
  await b.getByRole("navigation", { name: "Release sections" }).getByRole("link", { name: "People", exact: true }).click();
  await expect(b.getByRole("list", { name: "People in this design system" }).getByRole("listitem")).toContainText([`Maker ${stamp}Owner`]);
  await b.getByRole("link", { name: "Tokens", exact: true }).click();
  await b.getByRole("button", { name: "Make a copy" }).click();
  await b.getByRole("dialog").getByLabel("Name of the copy", { exact: true }).fill(`Fork ${stamp}`);
  await b.getByRole("dialog").getByRole("button", { name: "Make a copy", exact: true }).click();
  await expect(b.getByRole("heading", { level: 1, name: `Fork ${stamp}` })).toBeVisible();
  await expect(b).toHaveURL(/\/tokens$/);
  await b.getByRole("link", { name: "Components", exact: true }).click();
  await expect(b.getByRole("link", { name: /Button/ }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("token files from other tools: new design system from CSS, merge Tokens Studio into tokens", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  await register(page, `Tokens ${stamp}`, `tok-${stamp}@example.com`);

  await page.getByRole("button", { name: "Import", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Token file", { exact: true }).click();
  await dialog.getByLabel("Choose a token file", { exact: true }).setInputFiles({ name: "brand-theme.css", mimeType: "text/css",
    buffer: Buffer.from(":root {\n  --brand: #7b1113;\n  --space-4: 16px;\n  --radius-md: 8px;\n  --font-size-lg: 18px;\n}") });
  await expect(dialog.getByRole("region", { name: "Import preview" })).toContainText("CSS variables: 3 tokens");
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("brand theme");
  await dialog.getByRole("button", { name: "Create design system", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "brand theme" })).toBeVisible();
  await expect(page.getByLabel("Value of brand", { exact: true })).toHaveValue("#7b1113");

  await page.getByRole("button", { name: "Import tokens" }).click();
  await dialog.getByLabel("Choose a token file", { exact: true }).setInputFiles({ name: "tokens.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
    global: { brand: { value: "#123456", type: "color" }, accent: { value: "{brand}", type: "color" } },
    $themes: [], $metadata: { tokenSetOrder: ["global"] },
  })) });
  await expect(dialog.getByRole("region", { name: "Import preview" })).toContainText("Tokens Studio for Figma: 2 tokens");
  const changes = dialog.getByRole("region", { name: "Changes the import would make" });
  await expect(changes).toContainText("brand");
  await expect(changes).toContainText("accent");
  await dialog.getByRole("button", { name: "Import tokens", exact: true }).click();
  await expect(page.getByText("Imported 2 token changes", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Value of brand", { exact: true })).toHaveValue("#123456");
  await expect(page.getByLabel("Value of accent", { exact: true })).toHaveValue("#123456");
  await expect(page.getByLabel("Value of space-4", { exact: true })).toHaveCount(0); // other categories are on their own tabs; merge kept them
  expect(errors).toEqual([]);
});
