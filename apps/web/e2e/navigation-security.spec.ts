import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const FIXTURE = join(import.meta.dirname, "../../api/tests/Composa.Api.Tests/Fixtures/workify");
const PASSWORD = "Passw0rd!123";

async function buildZip(): Promise<Buffer> {
  const zip = new JSZip();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p); else zip.file(relative(FIXTURE, p).split("\\").join("/"), readFileSync(p));
    }
  };
  walk(FIXTURE);
  return zip.generateAsync({ type: "nodebuffer" });
}

async function register(page: Page, name: string, email: string) {
  await page.goto("/register");
  await page.getByLabel("Display name", { exact: true }).fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function signOut(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
}

function watchErrors(page: Page, errors: string[]) {
  page.on("console", (m) => { if (m.type() === "error" && /content security policy|refused to/i.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
}

/** RFC 6238 code for a base32 secret, `offset` 30-second steps from now. */
function totp(base32: string, offset = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/\s/g, "")) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30) + offset));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, "0");
}

test("search, back links and design-system suggestions in the code editors", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  await register(page, `Finder ${stamp}`, `finder-${stamp}@example.com`);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByLabel("Choose a zip", { exact: true }).setInputFiles({ name: "workify.zip", mimeType: "application/zip", buffer: await buildZip() });
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(`Findable ${stamp}`);
  await page.getByRole("dialog").getByRole("button", { name: "Create design system", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Findable ${stamp}` })).toBeVisible();

  // Ctrl+K: a component of the open design system.
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Search" });
  await search.fill("butt");
  await expect(page.getByRole("option", { name: /^Button/ }).first()).toBeVisible();
  await search.press("Enter");
  await expect(page).toHaveURL(/\/components\/[0-9a-f-]+$/);
  await page.getByRole("link", { name: "Components", exact: true }).first().click();
  await expect(page).toHaveURL(/\/components$/);

  // Shared styles has a way back, and suggests the design system's CSS variables.
  await page.getByRole("button", { name: "Shared styles" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Shared styles" })).toBeVisible();
  const editor = page.getByRole("group", { name: "Shared styles CSS" }).locator(".monaco-editor").first();
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  // A variable name on its own line: Monaco's own CSS completions (properties, values like var()) stay out of the way.
  await page.keyboard.type("--color-pri", { delay: 30 });
  await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();
  // The list opens by itself as you type; if a slow machine left it closed or stale, reopen it (Ctrl+Space) until it shows.
  await expect(async () => {
    if (!(await page.locator(".suggest-widget.visible").filter({ hasText: "--color-primary" }).isVisible())) {
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+Space");
    }
    await expect(page.locator(".suggest-widget.visible")).toContainText("--color-primary", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  // The back link respects the unsaved-changes guard.
  page.once("dialog", (d) => { expect(d.message()).toContain("unsaved changes"); void d.accept(); });
  await page.getByRole("link", { name: "Components", exact: true }).first().click();
  await expect(page).toHaveURL(/\/components$/);

  // Raw token JSON is checked against the token format as you type.
  await page.getByRole("link", { name: "Tokens", exact: true }).click();
  await page.getByRole("tab", { name: "Raw JSON" }).click();
  const raw = page.getByRole("group", { name: "Raw token JSON" }).locator(".monaco-editor").first();
  await expect(raw).toBeVisible({ timeout: 15_000 });
  await raw.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type('{"spacing": {"tokens": 5}}');
  await expect(raw.locator(".squiggly-error, .squiggly-warning").first()).toBeVisible({ timeout: 10_000 });
  page.once("dialog", (d) => void d.accept());

  // Pages and design systems are searchable too.
  await page.getByRole("button", { name: "Search" }).first().click();
  await page.getByRole("combobox", { name: "Search" }).fill("account");
  await page.getByRole("option", { name: /^Account settings/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Account settings" })).toBeVisible();
  await page.getByRole("link", { name: "Design systems", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("two-factor authentication: set up, sign in with a code and a recovery code, turn off", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  const email = `twofa-${stamp}@example.com`;
  await register(page, `Two Factor ${stamp}`, email);
  await page.goto("/account/settings");
  const security = page.getByRole("region", { name: "Sign-in security" });
  await security.getByRole("button", { name: "Set up" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Current password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  const secret = (await dialog.getByLabel("Setup key").textContent())!;
  await dialog.getByLabel("6-digit code", { exact: true }).fill(totp(secret));
  await dialog.getByRole("button", { name: "Turn on" }).click();
  const codeItems = dialog.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
  await expect(codeItems).toHaveCount(10);
  const codes = await codeItems.allTextContents();
  await dialog.getByRole("button", { name: "I've saved them" }).click();
  await expect(security.getByText("On", { exact: true })).toBeVisible();

  await signOut(page);
  await signIn(page, email);
  await expect(page.getByRole("heading", { name: "Two-factor authentication" })).toBeVisible();
  await page.getByLabel("Authentication code", { exact: true }).fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toContainText("didn't work");
  await page.getByLabel("Authentication code", { exact: true }).fill(totp(secret, 1)); // the setup code can't be reused
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();

  await signOut(page);
  await signIn(page, email);
  await page.getByRole("button", { name: "Use a recovery code" }).click();
  await page.getByLabel("Recovery code", { exact: true }).fill(codes[0]);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();

  await page.goto("/account/settings");
  await security.getByRole("button", { name: "Turn off" }).click();
  await dialog.getByLabel("Current password", { exact: true }).fill(PASSWORD);
  await dialog.getByLabel("Code from your app, or a recovery code", { exact: true }).fill(codes[1]);
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Two-factor authentication turned off", { exact: true })).toBeVisible();
  await signOut(page);
  await signIn(page, email);
  await expect(page.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("passkeys: add one, sign in with it, remove it", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "uses Chrome's virtual authenticator");
  const errors: string[] = [];
  watchErrors(page, errors);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const stamp = Date.now();
  await register(page, `Passkey ${stamp}`, `passkey-${stamp}@example.com`);
  await page.goto("/account/settings");
  const security = page.getByRole("region", { name: "Sign-in security" });
  await security.getByRole("button", { name: "Add a passkey" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Test laptop");
  await dialog.getByLabel("Current password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Passkey added", { exact: true })).toBeVisible();
  await expect(security.getByRole("list", { name: "Your passkeys" })).toContainText("Test laptop");

  await signOut(page);
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();

  await page.goto("/account/settings");
  await expect(security.getByRole("list", { name: "Your passkeys" })).toContainText("last used");
  await security.getByRole("button", { name: "Remove passkey Test laptop" }).click();
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(security.getByText("No passkeys yet.")).toBeVisible();

  // The authenticator still holds the key, but the server no longer accepts it.
  await signOut(page);
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByRole("alert")).toContainText("couldn't sign you in");
  expect(errors).toEqual([]);
});
