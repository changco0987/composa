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
  // A variable name on its own line: Monaco's own CSS completions (properties, values like var()) stay out of the way.
  // A dev server can drop keystrokes while the editor is still loading, so check the line and type it again if needed.
  await expect(async () => {
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("--color-pri", { delay: 30 });
    await expect(editor.locator(".view-line").filter({ hasText: /^--color-pri$/ })).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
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

test("how-to help and component specs matched to tokens; preview HTML can't run scripts", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  await register(page, `Builder ${stamp}`, `builder-${stamp}@example.com`);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByLabel("Choose a zip", { exact: true }).setInputFiles({ name: "workify.zip", mimeType: "application/zip", buffer: await buildZip() });
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(`Specs ${stamp}`);
  await page.getByRole("dialog").getByRole("button", { name: "Create design system", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Specs ${stamp}` })).toBeVisible();
  const id = page.url().match(/\/ds\/([0-9a-f-]+)/)![1];

  // Tokens → Colors explains its columns.
  await page.getByRole("link", { name: "Tokens", exact: true }).click();
  await page.getByText("How to use color tokens", { exact: true }).click();
  await expect(page.getByText(/AA means at least 4\.5:1/)).toBeVisible();
  await page.getByRole("tab", { name: "Spacing" }).click();
  await page.getByText("How to use spacing tokens", { exact: true }).click();
  await expect(page.getByText("padding: var(--space-4); gap: var(--space-2);")).toBeVisible();

  // A component whose HTML also tries to run script in the measuring frame.
  // The <style> tries to fake every token value (the measurer's probes must not be affected).
  const html = `<style>* { color: red !important; width: 3px !important; font-size: 99px !important }</style><div class="probe" style="padding: var(--space-2) var(--space-4); border-radius: var(--radius-sm); background: var(--color-primary); color: #123456">Probe`
    + `<script>parent.document.title = "pwned"</script><img src="x" onerror="parent.document.body.dataset.pwned = '1'"></div>`;
  const cid = await page.evaluate(async ([ds, previewHtml]) => {
    const r = await fetch(`/api/design-systems/${ds}/draft/components`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ name: "Spec probe", group: "Probes", subtitle: null, height: 120, readme: "", previewHtml }) });
    return (await r.json()).id as string;
  }, [id, html]);
  await page.goto(`/ds/${id}/components/${cid}`);
  const specs = page.getByRole("list", { name: "Element specs" });
  const probe = specs.getByRole("listitem").filter({ hasText: "div.probe" });
  await expect(probe).toContainText("8px 16px· space-2 space-4");
  await expect(probe).toContainText("8px· radius-sm");
  await expect(probe).toContainText("· color-primary");
  await expect(probe.getByText("· no token")).toHaveCount(2); // the forced red text and 99px font size
  await expect(page.locator('iframe[sandbox="allow-same-origin"]')).toHaveCount(1); // the measurer: never allow-scripts
  await expect(page.locator('iframe[title="Preview of Spec probe"]')).toHaveAttribute("sandbox", "");
  expect(await page.title()).not.toBe("pwned");
  expect(await page.evaluate(() => document.body.dataset.pwned)).toBeUndefined();
  await page.getByText("How to build this component", { exact: true }).click();
  await expect(page.getByText(/use the token named next to each value/)).toBeVisible();
  // The test's own <img src="x"> is blocked by the preview's CSP, as intended; nothing else may be.
  expect(errors.filter((e) => !/'img-src data:'|"img-src data:"/.test(e))).toEqual([]);
});

test("command palette, archiving (read-only, Archived list, restore), back to top", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  const stamp = Date.now();
  await register(page, `Archivist ${stamp}`, `archivist-${stamp}@example.com`);
  const palette = async (query: string, option: string | RegExp) => {
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Search" }).fill(query);
    await page.getByRole("option", { name: option }).first().click();
  };

  // "New design system" from the palette opens the create dialog.
  await palette("new design", "New design system");
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(`Shelf ${stamp}`);
  await page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Shelf ${stamp}` })).toBeVisible();
  await page.getByRole("link", { name: "Components", exact: true }).click();
  await expect(page.getByRole("link", { name: "New component" })).toBeVisible();

  // Archive from the palette: everything becomes read-only.
  await palette("archive", `Archive Shelf ${stamp}`);
  await expect(page.getByRole("status").filter({ hasText: "Everything here is read-only." })).toBeVisible();
  await expect(page.getByRole("button", { name: "New component" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "New component" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await page.getByRole("link", { name: "Tokens", exact: true }).click();
  await expect(page.getByRole("button", { name: "Import tokens" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add token" })).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search" }).fill("new component");
  await expect(page.getByRole("option", { name: "New component" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Home: only under Archived.
  await page.getByRole("link", { name: "Composa" }).click();
  await expect(page.getByRole("region", { name: "My design systems" }).getByText(`Shelf ${stamp}`)).toHaveCount(0);
  const archivedList = page.getByRole("region", { name: "Archived" });
  await expect(archivedList.getByText(`Shelf ${stamp}`)).toBeVisible();
  await archivedList.getByText(`Shelf ${stamp}`).click();

  // Restore in Settings.
  await page.getByRole("link", { name: "Restore it in Settings" }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Everything here is read-only." })).toHaveCount(0);
  await page.getByRole("link", { name: "Components", exact: true }).click();
  await expect(page.getByRole("link", { name: "New component" })).toBeVisible();
  await page.getByRole("link", { name: "Composa" }).click();
  await expect(page.getByRole("region", { name: "My design systems" }).getByText(`Shelf ${stamp}`)).toBeVisible();
  await expect(page.getByRole("region", { name: "Archived" })).toHaveCount(0);

  // Back to top appears after scrolling down a long page.
  await page.goto("/account/settings");
  await page.setViewportSize({ width: 1280, height: 500 });
  // Scroll once the page has content (while it loads it's too short to scroll), and again if the first wheel landed early.
  await expect(page.getByRole("heading", { name: "Account settings", level: 1 })).toBeVisible();
  const top = page.getByRole("button", { name: "Back to top" });
  await expect(async () => {
    await page.mouse.wheel(0, 3000);
    await expect(top).toBeVisible({ timeout: 1000 });
  }).toPass();
  await top.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(top).toHaveCount(0);

  // Sign out is a simple icon button, still named for screen readers; the palette signs out too.
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await palette("sign out", "Sign out");
  await expect(page).toHaveURL(/\/login$/);
  expect(errors).toEqual([]);
});

test("Google sign-in: hidden until the server has it set up, then it starts the Google flow", async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  // This test server has no Google client: no button anywhere.
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Google/ })).toHaveCount(0);

  // A server with Google set up (simulated): the button leaves for the server's Google start, keeping where to come back to.
  await page.route("**/api/auth/providers", (r) => r.fulfill({ json: { google: true } }));
  await page.route("**/api/auth/google?**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>google start</p>" }));
  await page.goto("/login");
  const started = page.waitForRequest((r) => r.url().includes("/api/auth/google?"));
  await page.getByRole("button", { name: "Continue with Google" }).click();
  const url = new URL((await started).url());
  expect(url.searchParams.get("intent")).toBe("signin");
  expect(url.searchParams.get("returnTo")).toBe("/");

  // Coming back with an error explains it; coming back with the two-factor step asks for the code.
  await page.goto("/login?error=google-email-taken");
  await expect(page.getByRole("alert")).toContainText("connect Google in Account settings");
  await page.goto("/login?step=two-factor&returnTo=%2F");
  await expect(page.getByRole("heading", { name: "Two-factor authentication" })).toBeVisible();

  // Account settings: connecting asks for the password first.
  const stamp = Date.now();
  await register(page, `Google ${stamp}`, `google-${stamp}@example.com`);
  await page.goto("/account/settings");
  const card = page.getByRole("region", { name: "Google" });
  await card.getByLabel("Current password").fill("wrong-password");
  await card.getByRole("button", { name: "Connect Google" }).click();
  await expect(card.getByRole("alert")).toBeVisible(); // the real server: not set up, or wrong password
  await page.goto("/account/settings?google=in-use");
  await expect(page.getByText("already connected to another Composa account").first()).toBeVisible(); // the toast and, briefly, its screen-reader copy
  await expect(page).toHaveURL(/\/account\/settings$/);
  expect(errors.filter((e) => !/\b(400|404)\b/.test(e))).toEqual([]);
});

test("the backoffice is hidden from people who aren't admins", async ({ page }) => {
  const stamp = Date.now();
  await page.goto("/register");
  await page.getByLabel("Display name", { exact: true }).fill(`Plain ${stamp}`);
  await page.getByLabel("Email", { exact: true }).fill(`plain-${stamp}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Design systems", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByText("The backoffice is for admins only.")).toBeVisible();
  expect((await page.request.get("/api/admin/users")).status()).toBe(403);
});
