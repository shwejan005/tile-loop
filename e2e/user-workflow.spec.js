import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { calculatePlan, DEFAULT_FORM, minimumTilesByArea } from "../lib/planner.js";
import { createPilotBackup } from "../lib/pilot-data.js";

nextEnv.loadEnvConfig(process.cwd());

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;
async function localServicesAreReady() {
  if (!supabaseUrl || !supabaseSecretKey) return false;
  let host;
  try { host = new URL(supabaseUrl).hostname; } catch { return false; }
  if (!new Set(["localhost", "127.0.0.1", "::1"]).has(host)) return false;
  try {
    const [apiResponse, mailResponse] = await Promise.all([
      fetch(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/`, { headers: { apikey: supabaseSecretKey } }),
      fetch("http://127.0.0.1:54324/api/v1/messages"),
    ]);
    return apiResponse.ok && mailResponse.ok;
  } catch {
    return false;
  }
}
const canUseLocalSupabase = await localServicesAreReady();
const localSupabaseSkipReason = "Local Supabase and Mailpit are not reachable. Start and reset the local stack for authenticated E2E coverage.";
const password = "TileLoopE2E!Secure2026";

// The planner opens a first-run tour; tests start with it already seen.
async function skipTour(context) {
  await context.addInitScript(() => window.localStorage.setItem("tileloop.tour.planner.v1", "done"));
}
// The planner shows one group of inputs at a time.
async function goToStep(page, title) {
  await page.locator(".step-nav button", { hasText: title }).click();
}

test("the field planner keeps device plans with units, field errors and undo on a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await skipTour(context);
  const page = await context.newPage();
  try {
    await page.goto("/field");
    await page.getByRole("button", { name: "New device plan" }).click();
    await expect(page.getByRole("heading", { name: /Room in 2D/ })).toBeVisible();
    await page.getByRole("group", { name: /Units/ }).getByRole("button", { name: "ft" }).click();
    await page.locator("#roomWidth").fill(`16' 6"`);
    await goToStep(page, "Tile");
    await page.locator("#kerf").fill("15");
    await expect(page.locator("#kerf-error")).toContainText("between 0 mm and 10 mm");
    await expect(page.locator(".validation-error")).toContainText("Saw kerf");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator("#kerf-error")).toHaveCount(0);
    await goToStep(page, "Order");
    await expect(page.locator(".device-save-panel [role=status]")).toContainText("Saved automatically");
    // Autosave waits for typing to pause; reload only once the plan is stored.
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("tileloop:plan:") && localStorage.getItem(key).includes('"roomWidth":5029.2')))).toBe(true);
    await page.reload();
    await expect(page.locator("#roomWidth")).toHaveValue("16.5");
    await page.goto("/field");
    await expect(page.locator(".device-plan-row")).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("the landing page identifies TileLoop as B2B installer software with a read-only client role", async ({ browser }) => {
  const page = await browser.newPage();
  try {
    await page.goto("/");
    await expect(page.getByText("B2B / TILE INSTALLER SOFTWARE")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tile installers and contractors" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Homeowners and project clients" })).toBeVisible();
    await expect(page.getByText(/Pricing and packaging are not validated/)).toBeVisible();
    await expect(page.getByLabel("Calculated sample plan preview")).toBeVisible();
    await expect(page.getByRole("img", { name: /Sample L-shaped tile plan/ })).toBeVisible();
    await expect(page.getByText("SUGGESTED ORDER")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByText("B2B / TILE INSTALLER SOFTWARE")).toBeVisible();
    const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasHorizontalOverflow).toBe(false);
  } finally {
    await page.close();
  }
});

test("public demo lets visitors inspect a polygon plan without signing in", async ({ browser }) => {
  const page = await browser.newPage();
  try {
    await page.goto("/demo");
    await expect(page.getByText(/Sample L-shaped room/)).toBeVisible();
    await expect(page.getByText("B2B INSTALLER WORKFLOW · INTERACTIVE DEMO")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Demo walkthrough" }).getByRole("link", { name: "Layout and cuts" })).toHaveAttribute("href", "#plan-view");
    await expect(page.getByRole("heading", { name: /Room in 2D/ })).toBeVisible();
    await expect(page.locator(".geometry-editor")).not.toHaveAttribute("open", "");
    await expect(page.locator(".geometry-editor > summary")).toContainText("1 obstacle");
    await expect(page.locator(".geometry-editor > summary")).toContainText("1 opening");
    await expect(page.locator(".geometry-editor > summary")).toContainText("1 doorway");
    await page.locator(".geometry-editor > summary").click();
    await page.getByLabel(/Trace from floor-plan image/).setInputFiles({
      name: "floor-plan.png",
      mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY2kAAAAASUVORK5CYII=", "base64"),
    });
    const traceCanvas = page.locator(".geometry-trace-canvas");
    await expect(traceCanvas).toBeVisible();
    await page.getByRole("button", { name: "Trace room outline" }).click();
    const traceBox = await traceCanvas.boundingBox();
    for (const [x, y] of [[75, 5], [325, 5], [325, 90], [230, 90], [230, 255], [75, 255]]) {
      await traceCanvas.click({ position: { x: traceBox.width * x / 400, y: traceBox.height * y / 260 } });
    }
    await page.getByRole("button", { name: "Use traced outline" }).click();
    await expect(page.locator("#custom-room-boundary")).toHaveValue(/5200/);
    await goToStep(page, "Layout");
    await page.getByLabel("Installation pattern").selectOption("third-offset");
    await expect(page.locator(".validation-error")).toHaveCount(0);
    await page.getByLabel("Installation pattern").selectOption("herringbone");
    await expect(page.locator(".validation-error")).toHaveCount(0);
    await expect(page.locator(".layout-warning").filter({ hasText: "T-junctions" })).toHaveCount(1);
    const cutListDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "CSV cut list" }).click();
    expect((await cutListDownload).suggestedFilename()).toMatch(/cut-list\.csv$/);
    const printableCutList = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Plan page" }).click();
    const printPage = await printableCutList;
    await expect(printPage).toHaveTitle(/Installation plan/);
    await expect(printPage.locator("svg.plan")).toBeVisible();
    await expect(printPage.getByRole("columnheader", { name: "Source tile" })).toBeVisible();
    const pdfDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "PDF", exact: true }).click();
    expect((await pdfDownload).suggestedFilename()).toMatch(/installation-plan\.pdf$/);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.getByRole("img", { name: /Interactive two-dimensional tile cut plan/ })).toBeVisible();
    await expect(page.locator(".plan-2d-svg")).toHaveAttribute("viewBox", /^-\d+ -\d+ \d+ \d+$/);
    await page.locator(".plan-2d-piece").first().click();
    const selectedPiece = await page.locator(".selection-type").innerText();
    await expect(page.locator(".selection-overlay")).toContainText(selectedPiece);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Room in 3D/ })).toBeVisible();
    await expect(page.locator(".selection-overlay")).toContainText(selectedPiece);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.locator(".selection-overlay")).toContainText(selectedPiece);
    await goToStep(page, "Order");
    await expect(page.getByRole("link", { name: "Create an account" })).toBeVisible();
  } finally {
    await page.close();
  }
});

test("a previous browser-local pilot backup can be imported into a private project", async ({ browser }) => {
  test.skip(!canUseLocalSupabase, localSupabaseSkipReason);

  const admin = createClient(supabaseUrl, supabaseSecretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const email = `tileloop-import-${Date.now()}@example.test`;
  const passwordForImport = "TileLoopE2E!Secure2026";
  let userId;
  let page;

  try {
    const created = await admin.auth.admin.createUser({ email, password: passwordForImport, email_confirm: true });
    expect(created.error).toBeNull();
    userId = created.data.user.id;

    page = await browser.newPage();
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(passwordForImport);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    const form = { ...DEFAULT_FORM, planId: "LEGACY-01", kerf: 0 };
    const plan = calculatePlan(form);
    const usual = plan.orderQuantity;
    const entry = {
      storageVersion: 3,
      id: form.planId,
      room: `${plan.roomWidth} × ${plan.roomLength} mm`,
      tile: `${form.tileWidth} × ${form.tileLength} mm`,
      roomWidth: plan.roomWidth,
      roomLength: plan.roomLength,
      tileWidth: form.tileWidth,
      tileLength: form.tileLength,
      orientation: form.orientation,
      grout: form.grout,
      kerf: 0,
      reserve: form.reserve,
      usual,
      createdAt: new Date().toISOString(),
      isDemo: false,
    };
    entry.minimumByArea = minimumTilesByArea(plan);
    const backup = createPilotBackup([entry]);
    await page.locator('input[aria-label="Choose an earlier TileLoop JSON backup"]').setInputFiles({
      name: "tileloop-pilot-backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(backup)),
    });
    await expect(page.getByText("1 backup records are ready to import.")).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Import to project" }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/);
    await page.getByText("SURFACE / LEGACY-01").click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+\/rooms\/[0-9a-f-]+$/);
    await expect(page.getByText("Installer usual")).toBeVisible();
    await expect(page.getByText(`${usual} tiles`)).toHaveCount(2);
  } finally {
    await page?.close();
    if (userId) await admin.auth.admin.deleteUser(userId);
  }
});

test("email registration confirms through Supabase and establishes an authenticated session", async ({ browser, request }) => {
  test.skip(!canUseLocalSupabase, localSupabaseSkipReason);

  const admin = createClient(supabaseUrl, supabaseSecretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const email = `tileloop-signup-${Date.now()}@example.test`;
  let createdUserId;
  let page;

  try {
    page = await browser.newPage();
    await page.goto("/signup");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("status")).toContainText("confirmation link");

    let matchingMessage;
    await expect.poll(async () => {
      const response = await request.get("http://127.0.0.1:54324/api/v1/messages");
      const payload = await response.json();
      matchingMessage = payload.messages.find((message) => message.To.some((recipient) => recipient.Address === email));
      return Boolean(matchingMessage);
    }).toBe(true);

    const messageResponse = await request.get(`http://127.0.0.1:54324/api/v1/message/${matchingMessage.ID}`);
    const message = await messageResponse.json();
    const confirmationLink = message.HTML.match(/href="([^"]*\/auth\/v1\/verify[^"]*)"/)?.[1]?.replaceAll("&amp;", "&");
    expect(confirmationLink).toBeTruthy();

    await page.goto(confirmationLink);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Your tile projects." })).toBeVisible();

    const userLookup = await admin.auth.admin.listUsers();
    createdUserId = userLookup.data.users.find((user) => user.email === email)?.id;
  } finally {
    await page?.close();
    if (!createdUserId) {
      const userLookup = await admin.auth.admin.listUsers();
      createdUserId = userLookup.data.users.find((user) => user.email === email)?.id;
    }
    if (createdUserId) await admin.auth.admin.deleteUser(createdUserId);
  }
});

test("room plans can select a product from the shared supplier catalog", async ({ browser }) => {
  test.setTimeout(60_000);
  test.skip(!canUseLocalSupabase, localSupabaseSkipReason);

  const admin = createClient(supabaseUrl, supabaseSecretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const runId = Date.now();
  const email = `tileloop-catalog-${runId}@example.test`;
  const catalogCode = `E2E-${runId}`;
  const users = [];
  let page;
  let catalogItemId;

  try {
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    expect(created.error).toBeNull();
    users.push(created.data.user.id);

    const catalogRow = await admin.from("catalog_items").insert({
      supplier_key: "e2e-fixture",
      market_code: "AE",
      supplier_code: catalogCode,
      brand: "TileLoop Test Supplier",
      collection_name: "Test Series",
      product_name: "Verified Test Tile",
      color: "White",
      format_label: "600x600mm",
      width_mm: 600,
      height_mm: 600,
      thickness_mm: 9,
      tile_group: "Base",
      body_type: "Porcelain",
      surface_finish: "Matt",
      edge: "Rectified",
      sales_unit: "M2",
      source_captured_at: new Date().toISOString(),
      quality_flags: [],
      catalog_status: "published",
    }).select("id").single();
    expect(catalogRow.error, "catalog fixture setup").toBeNull();
    catalogItemId = catalogRow.data.id;

    page = await browser.newPage();
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.getByLabel("Project name").fill(`Catalog ${runId}`);
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/);
    const projectId = new URL(page.url()).pathname.split("/").at(-1);
    await page.getByRole("link", { name: "Add surface plan" }).click();
    await goToStep(page, "Tile");
    await page.getByLabel("Search supplier catalog").fill(catalogCode);
    await page.getByRole("option", { name: new RegExp(catalogCode) }).click();
    await expect(page.getByLabel("Tile width in millimeters")).toHaveValue("600");
    await goToStep(page, "Room");
    await page.locator(".geometry-editor > summary").click();
    await page.getByLabel("Room outline").selectOption("l-shape");
    await page.getByRole("button", { name: "Apply L-shape" }).click();
    await page.getByLabel("Feature X position mm").fill("600");
    await page.getByLabel("Feature Y position mm").fill("600");
    await page.getByRole("button", { name: "Add column / obstacle" }).click();
    await goToStep(page, "Layout");
    await page.getByLabel("Installation pattern").selectOption("half-offset");
    await goToStep(page, "Order");
    await page.getByLabel("Tiles per carton").fill("8");
    await page.getByRole("button", { name: "Save surface plan" }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+\/rooms\/[0-9a-f-]+$/);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.getByRole("img", { name: /Interactive two-dimensional tile cut plan/ })).toBeVisible();
    await page.locator(".plan-2d-piece").first().click();
    await expect(page.locator(".selection-overlay")).toContainText("P-");
    await page.getByLabel("Tiles consumed including breakage").fill("64");
    await page.getByLabel("Breakage tiles").fill("2");
    await page.getByLabel("Tiles installed excluding breakage").fill("62");
    await page.getByLabel("Installer / crew label").fill("Crew A");
    await page.getByRole("button", { name: "Add reusable offcuts" }).click();
    await page.getByLabel("Reusable offcuts 1 width in millimeters").fill("300");
    await page.getByLabel("Reusable offcuts 1 length in millimeters").fill("150");
    await page.getByLabel("Reusable offcuts 1 quantity").fill("2");
    await page.getByRole("button", { name: "Add discarded material" }).click();
    await page.getByLabel("Discarded material 1 width in millimeters").fill("80");
    await page.getByLabel("Discarded material 1 length in millimeters").fill("70");
    await page.getByLabel("Discarded material 1 quantity").fill("1");
    await page.getByLabel("Installation time minutes").fill("390");
    await page.getByLabel(/Plan practicality/).selectOption("4");
    await page.getByRole("button", { name: "Save installation outcome" }).click();
    await expect(page.getByRole("status")).toContainText("Actual installation outcome saved");
    const exportResponse = await page.context().request.get(`${new URL(page.url()).origin}/api/export`);
    expect(exportResponse.status()).toBe(200);
    const exportData = await exportResponse.json();
    const savedSnapshot = exportData.projects[0].room_plans[0].plan_snapshots[0];
    expect(savedSnapshot.inputs.roomGeometry.schema).toBe("tileloop-room-geometry/v2");
    expect(savedSnapshot.inputs.roomGeometry.zones[0].boundary).toHaveLength(6);
    expect(savedSnapshot.inputs.roomGeometry.zones[0].obstacles).toHaveLength(1);
    expect(savedSnapshot.inputs.layout.pattern).toBe("half-offset");
    expect(savedSnapshot.result_summary.pieces.some((piece) => piece.shape === "polygon")).toBe(true);
    expect(savedSnapshot.result_summary.cartonsToOrder).toBeGreaterThan(0);
    const outcome = Array.isArray(savedSnapshot.installation_outcomes) ? savedSnapshot.installation_outcomes[0] : savedSnapshot.installation_outcomes;
    expect(outcome.actual_tiles_used).toBe(64);
    expect(outcome.actual_tiles_installed).toBe(62);
    expect(outcome.installer_label).toBe("Crew A");
    expect(outcome.reusable_offcuts).toEqual([{ widthMm: 300, lengthMm: 150, quantity: 2 }]);
    expect(outcome.discarded_offcuts).toEqual([{ widthMm: 80, lengthMm: 70, quantity: 1 }]);
    expect(outcome.consumption_basis).toBe("consumed-including-breakage-v1");
    expect(outcome.breakage_tiles).toBe(2);
    await page.getByRole("link", { name: "Evaluation" }).click();
    await expect(page.getByRole("heading", { name: "Pilot evaluation." })).toBeVisible();
    await expect(page.getByText(/Catalog .* · ROOM-01/)).toBeVisible();
    await page.getByLabel("Group outcomes by").selectOption("installer");
    await page.getByRole("button", { name: "Update comparison" }).click();
    await expect(page.locator(".cohort-table")).toContainText("Crew A");
    await page.goto(`/projects/${projectId}`);
    await expect(page.getByText(new RegExp(`TileLoop Test Supplier · Test Series · ${catalogCode}`))).toBeVisible();
  } finally {
    try { await page?.close(); } catch { /* The runner may already have disposed the page after a timeout. */ }
    if (users.length) await admin.auth.admin.deleteUser(users[0]);
    if (catalogItemId) await admin.from("catalog_items").delete().eq("id", catalogItemId);
  }
});

test("a private user creates, versions, exports, and deletes a project", async ({ browser }) => {
  test.skip(!canUseLocalSupabase, localSupabaseSkipReason);

  const admin = createClient(supabaseUrl, supabaseSecretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const runId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const ownerEmail = `tileloop-owner-${runId}@example.test`;
  const strangerEmail = `tileloop-stranger-${runId}@example.test`;
  const users = [];
  let projectId;
  let owner;
  let stranger;
  let viewer;

  try {
    for (const email of [ownerEmail, strangerEmail]) {
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      expect(error, "test user setup").toBeNull();
      users.push(data.user.id);
    }

    owner = await browser.newPage();
    await owner.goto("/login");
    await owner.getByLabel("Email address").fill(ownerEmail);
    await owner.getByLabel("Password", { exact: true }).fill(password);
    await owner.getByRole("button", { name: "Sign in" }).click();
    await expect(owner).toHaveURL(/\/dashboard$/);

    await owner.getByLabel("Project name").fill(`Acceptance ${runId}`);
    await owner.getByRole("button", { name: "Create project" }).click();
    await expect(owner).toHaveURL(/\/projects\/[0-9a-f-]+$/);
    projectId = new URL(owner.url()).pathname.split("/").at(-1);

    await owner.getByRole("link", { name: "Add surface plan" }).click();
    await goToStep(owner, "Order");
    await owner.getByLabel(/Installer estimate/).fill("72");
    await owner.getByLabel(/Comparison note/).fill("Matched site dimensions and tile stock.");
    await expect(owner.getByLabel(/Installer estimate/)).toHaveValue("72");
    await owner.getByRole("button", { name: "Save surface plan" }).click();
    await expect(owner).toHaveURL(new RegExp(`/projects/${projectId}/rooms/[0-9a-f-]+$`), { timeout: 15000 });
    await expect(owner.getByText("tileloop-plan-4")).toBeVisible();

    const firstExportResponse = await owner.context().request.get(`${new URL(owner.url()).origin}/api/export`);
    expect(firstExportResponse.status()).toBe(200);
    const firstExport = await firstExportResponse.json();
    const firstSnapshot = firstExport.projects[0].room_plans[0].plan_snapshots[0];
    expect(firstSnapshot.installer_comparisons.installer_estimate_tiles).toBe(72);
    expect(firstSnapshot.inputs.roomGeometry.schema).toBe("tileloop-room-geometry/v2");
    expect(firstSnapshot.inputs.layout).toMatchObject({ pattern: "straight", alignment: "centered", orientation: "standard" });
    await expect(owner.getByText(/Installer usual/)).toBeVisible();

    await goToStep(owner, "Tile");
    await owner.getByLabel(/Saw kerf/).fill("4");
    await goToStep(owner, "Order");
    await expect(owner.getByLabel(/Installer estimate/)).toHaveValue("");
    await owner.getByRole("button", { name: "Save new calculation version" }).click();
    await expect(owner.getByText("2 saved versions")).toBeVisible();

    const exportResponse = await owner.context().request.get(`${new URL(owner.url()).origin}/api/export`);
    expect(exportResponse.status()).toBe(200);
    const exportData = await exportResponse.json();
    expect(exportData.schema).toBe("tileloop-account-export/v1");
    expect(exportData.projects).toHaveLength(1);
    const exportedSnapshots = exportData.projects[0].room_plans[0].plan_snapshots;
    expect(exportedSnapshots).toHaveLength(2);
    const installerSnapshot = exportedSnapshots.find((snapshot) => snapshot.installer_comparisons);
    expect(installerSnapshot.installer_comparisons.installer_estimate_tiles).toBe(72);

    const restoreResponse = await owner.context().request.post(`${new URL(owner.url()).origin}/api/export`, { data: exportData });
    expect(restoreResponse.status()).toBe(200);
    expect(await restoreResponse.json()).toMatchObject({ restoredProjects: 1, restoredRoomPlans: 1, restoredSnapshots: 2, restoredComparisons: 1 });

    await owner.goto(`/projects/${projectId}`);
    await owner.getByRole("button", { name: "Create read-only link" }).click();
    await expect(owner.getByRole("status")).toContainText("New read-only link created");
    const shareUrl = await owner.getByLabel("Read-only share URL").inputValue();
    viewer = await browser.newPage();
    const sharedResponse = await viewer.goto(shareUrl);
    expect(sharedResponse.status()).toBe(200);
    await expect(viewer.getByText("READ-ONLY PROJECT")).toBeVisible();
    await expect(viewer.getByText("SURFACE / ROOM-01")).toBeVisible();
    await owner.getByRole("button", { name: "Revoke link" }).click();
    await expect(owner.getByRole("status")).toContainText("Share link revoked");
    expect((await viewer.request.get(shareUrl)).status()).toBe(404);

    stranger = await browser.newPage();
    await stranger.goto("/login");
    await stranger.getByLabel("Email address").fill(strangerEmail);
    await stranger.getByLabel("Password", { exact: true }).fill(password);
    await stranger.getByRole("button", { name: "Sign in" }).click();
    await expect(stranger).toHaveURL(/\/dashboard$/);
    await stranger.goto(`/projects/${projectId}`);
    await expect(stranger.getByText("Page not found.")).toBeVisible();

    await owner.goto(`/projects/${projectId}`);
    owner.once("dialog", (dialog) => dialog.accept());
    await owner.getByRole("button", { name: "Delete project" }).click();
    await expect(owner).toHaveURL(/\/dashboard$/);
    await owner.goto(`/projects/${projectId}`);
    await expect(owner.getByText("Page not found.")).toBeVisible();
    await owner.goto("/dashboard");
    await expect(owner.getByText(`Acceptance ${runId}`)).toHaveCount(1);

    await owner.goto("/account");
    await owner.getByLabel("Type DELETE to confirm").fill("DELETE");
    await owner.getByLabel("Current password").fill(password);
    await owner.getByRole("button", { name: "Delete account and all project data" }).click();
    await expect(owner).toHaveURL(/\/account\/deleted$/);
    await expect(owner.getByRole("heading", { name: "Account deleted." })).toBeVisible();
  } finally {
    await owner?.close();
    await stranger?.close();
    await viewer?.close();
    for (const userId of users) await admin.auth.admin.deleteUser(userId);
  }
});
