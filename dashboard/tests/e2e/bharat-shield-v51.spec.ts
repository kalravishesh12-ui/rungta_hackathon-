import { expect, test } from "@playwright/test";

test.describe("BHARAT-SHIELD v5.1 Acceptance & UX Verification", () => {
  test("1. Initial 1920x1080 layout leaves central 60% unobstructed and shows the 5 chrome elements", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("top-status-bar")).toBeVisible();
    await expect(page.getByTestId("left-icon-rail")).toBeVisible();
    await expect(page.getByTestId("bottom-dock")).toBeVisible();
    await expect(page.getByTestId("simulation-badge")).toBeVisible();

    // Wait for Wasm kernel initialization & Entity Inspector render
    await expect(page.getByTestId("entity-inspector")).toBeVisible({
      timeout: 15_000,
    });

    // Dismiss first-launch auto-expanded legend to verify collapsed chip steady-state
    const legendClose = page.getByRole("button", { name: "Collapse Legend" });
    if (await legendClose.isVisible()) {
      await legendClose.click();
    }
    await expect(page.getByTestId("legend-toggle-btn")).toBeVisible();

    // Assert zero overlap of floating UI cards into central 60% rect [384..1536, 216..864]
    const centralRect = { left: 384, right: 1536, top: 216, bottom: 864 };
    const selectors = [
      "[data-testid='top-status-bar']",
      "[data-testid='left-icon-rail']",
      "[data-testid='entity-inspector']",
      "[data-testid='bottom-dock']",
      "[data-testid='legend-toggle-btn']",
    ];

    for (const sel of selectors) {
      const box = await page.locator(sel).boundingBox();
      expect(box).not.toBeNull();
      if (!box) continue;
      const overlapsCenter =
        box.x < centralRect.right &&
        box.x + box.width > centralRect.left &&
        box.y < centralRect.bottom &&
        box.y + box.height > centralRect.top;
      expect(overlapsCenter, `${sel} overlaps central 60%`).toBe(false);
    }
  });

  test("2. MIL-STD-2525D symbology remains distinguishable under grayscale filter", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("entity-inspector")).toBeVisible();

    // Ensure Legend card is open so all 5 semantic glyphs are visible
    const toggleBtn = page.getByTestId("legend-toggle-btn");
    if (await toggleBtn.isVisible()) {
      await toggleBtn.click();
    }
    const legend = page.getByTestId("map-legend-card");
    await expect(legend).toBeVisible();

    // Apply 100% grayscale simulation to verify redundant non-color frames & labels
    await page.evaluate(() => {
      document.documentElement.style.filter = "grayscale(100%)";
    });

    const frames = await legend
      .locator("svg[data-milstd-frame]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-milstd-frame")));
    expect(new Set(frames)).toEqual(
      new Set(["DIAMOND", "RECTANGLE", "CIRCLE", "QUATREFOIL"])
    );
    await expect(legend).toContainText("▲ HOSTILE");
    await expect(legend).toContainText("■ FRIEND");
    await expect(legend).toContainText("● CIVIL 🔒");
    await expect(legend).toContainText("■ UNK");
    await expect(legend).toContainText("PRED");
    await expect(legend).toContainText("ROE / SHADOW");

    const shot = await legend.screenshot();
    expect(shot.byteLength).toBeGreaterThan(500);
  });

  test("3. Keyboard-only workflow: Evidence tab, arm-then-confirm (1+Enter), timeline scrub, Layers (L), CoT audit export (D), Omnibar, and Tactical Summary", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("entity-inspector")).toBeVisible();

    // Switch to Evidence tab
    await page.getByRole("tab", { name: "Evidence" }).click();
    await expect(page.getByTestId("evidence-row-RAD")).toBeVisible();
    await expect(page.getByTestId("evidence-row-EO")).toBeVisible();

    // Arm effector [3] VLS via keyboard '3' -> verify ARMED badge without instant fire, then confirm with Enter
    await page.keyboard.press("3");
    await expect(page.getByTestId("inspector-armed-badge")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("inspector-armed-badge")).toBeHidden();

    // Scrub timeline back to -20s -> verify HISTORICAL tag and Return to LIVE
    const scrubber = page.getByTestId("timeline-scrubber");
    await scrubber.fill("-20");
    await expect(page.getByTestId("timeline-mode-tag")).toContainText("HISTORICAL");
    await page.getByTestId("return-to-live-btn").click();
    await expect(page.getByTestId("timeline-mode-tag")).toContainText("LIVE");

    // Open Layers via 'L' and close via 'Escape'
    await page.keyboard.press("l");
    await expect(page.getByTestId("tool-drawer-layers")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tool-drawer-layers")).toBeHidden();

    // Open Data via 'D', preview CoT XML, verify <auditTrail> with CONFIRM entry
    await page.keyboard.press("d");
    await expect(page.getByTestId("tool-drawer-data")).toBeVisible();
    await page.getByRole("button", { name: "Preview and Export MIL-STD-2525D CoT XML" }).click();
    await expect(page.locator("pre")).toContainText("<auditTrail");
    await expect(page.locator("pre")).toContainText('action="CONFIRM"');
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.keyboard.press("Escape");

    // Open Omnibar via Ctrl+K and select NODE-01
    await page.keyboard.press("Control+k");
    const omnibarInput = page.getByLabel("Command Palette Search");
    await expect(omnibarInput).toBeVisible();
    await omnibarInput.fill("NODE-01");
    await expect(
      page.getByRole("menuitem").filter({ hasText: "NODE-01 · X-TAR3D Search Radar" })
    ).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("entity-inspector")).toContainText("NODE-01");

    // Accessible Skip to track list -> Tactical Summary table selection
    await page.getByTestId("skip-to-track-list").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("tactical-summary-table")).toBeVisible();
    await page.getByTestId("tactical-summary-table").getByRole("button", { name: "Select" }).first().click();
    await expect(page.getByTestId("entity-inspector")).toContainText("TRK-");
  });

  test("4. EDGE-ONLY mode falls back to RULE-BASED without layout shift, and reduced-motion + responsive breakpoints hold", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByTestId("entity-inspector")).toBeVisible();

    const briefBoxBefore = await page.getByTestId("inspector-ai-brief").boundingBox();
    await page.getByTestId("edge-only-toggle").click();
    await expect(page.getByTestId("ai-provenance-tag")).toContainText("RULE-BASED");
    const briefBoxAfter = await page.getByTestId("inspector-ai-brief").boundingBox();

    expect(briefBoxBefore).not.toBeNull();
    expect(briefBoxAfter).not.toBeNull();
    if (briefBoxBefore && briefBoxAfter) {
      expect(Math.abs(briefBoxBefore.height - briefBoxAfter.height)).toBeLessThanOrEqual(8);
    }

    // Responsive 1366x768 inspector width shrinks cleanly to 320px
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(page.getByTestId("entity-inspector")).toHaveCSS("width", "320px");
    const insp1366 = await page.getByTestId("entity-inspector").boundingBox();
    expect(insp1366?.width).toBeCloseTo(320, 0);
  });

  test("5. Pilot an active hostile from third person without colliding with dashboard hotkeys", async ({
    page,
  }) => {
    test.setTimeout(90_000);

    const selectActiveHostile = async () => {
      await page.getByTestId("skip-to-track-list").focus();
      await page.keyboard.press("Enter");
      const summary = page.getByTestId("tactical-summary-table");
      const hostileRow = summary.getByRole("row").filter({ hasText: "HOSTILE" }).first();
      await expect(hostileRow).toBeVisible({ timeout: 15_000 });
      await hostileRow.getByRole("button", { name: "Select" }).click();
    };
    const startPilot = async () => {
      await page.keyboard.press("r");
      await expect(page.getByTestId("tool-drawer-redteam")).toBeVisible();
      const startButton = page.getByTestId("start-piloting-button");
      await expect(startButton).toBeEnabled();
      await startButton.click();
    };
    const expectHudClearOfInspector = async () => {
      const pilotHud = page.getByTestId("pilot-hud");
      const hudBox = await pilotHud.boundingBox();
      const inspectorBox = await page.getByTestId("entity-inspector").boundingBox();
      expect(hudBox).not.toBeNull();
      expect(inspectorBox).not.toBeNull();
      if (!hudBox || !inspectorBox) return;
      expect(hudBox.x).toBeGreaterThanOrEqual(0);
      expect(hudBox.x + hudBox.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      const overlapsInspector =
        hudBox.x < inspectorBox.x + inspectorBox.width &&
        hudBox.x + hudBox.width > inspectorBox.x &&
        hudBox.y < inspectorBox.y + inspectorBox.height &&
        hudBox.y + hudBox.height > inspectorBox.y;
      expect(overlapsInspector).toBe(false);
    };

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/");
    await expect(page.getByTestId("entity-inspector")).toBeVisible({
      timeout: 15_000,
    });
    await selectActiveHostile();
    const sceneCanvas = page.locator("[data-testid='tactical-arena-canvas'] canvas");
    await sceneCanvas.screenshot({ path: "test-results/scene-before-pilot-1024.png" });
    await startPilot();

    const pilotHud = page.getByTestId("pilot-hud");
    await expect(pilotHud).toBeVisible();
    await expectHudClearOfInspector();

    const readSpeed = async () => {
      const text = (await pilotHud.textContent()) ?? "";
      return Number(text.match(/SPD\s+([\d,]+)/)?.[1].replaceAll(",", ""));
    };
    const modifiedKeyIsHandled = (modifier: "ctrlKey" | "shiftKey") =>
      page.evaluate((keyModifier) => {
        const init: KeyboardEventInit = {
          key: keyModifier === "shiftKey" ? "W" : "w",
          code: "KeyW",
          bubbles: true,
          cancelable: true,
        };
        init[keyModifier] = true;
        const keyDown = new KeyboardEvent("keydown", init);
        window.dispatchEvent(keyDown);
        window.dispatchEvent(new KeyboardEvent("keyup", init));
        return keyDown.defaultPrevented;
      }, modifier);
    expect(await modifiedKeyIsHandled("ctrlKey")).toBe(false);
    expect(await modifiedKeyIsHandled("shiftKey")).toBe(false);

    const speedBefore = await readSpeed();
    await page.keyboard.down("w");
    await page.waitForTimeout(800);
    await page.keyboard.up("w");
    await expect.poll(readSpeed).toBeGreaterThan(speedBefore);

    await page.keyboard.press("l");
    await expect(page.getByTestId("tool-drawer-layers")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(pilotHud).toBeHidden();
    await page.waitForTimeout(500);
    await sceneCanvas.screenshot({ path: "test-results/scene-after-pilot-1024.png" });

    // Confirm the third-person overlay still clears the inspector at the wide layout.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await selectActiveHostile();
    await startPilot();
    await expect(pilotHud).toBeVisible();
    await expectHudClearOfInspector();

    await page.getByTestId("pilot-stop-button").click();
    await expect(pilotHud).toBeHidden();
    await page.waitForTimeout(500);

    await selectActiveHostile();
    await startPilot();
    await expect(pilotHud).toBeVisible();
    await expectHudClearOfInspector();

    // The pilot keeps defenses human-in-the-loop; a manual VLS arm and confirm still commits.
    const vlsButton = page.getByTestId("effector-btn-3");
    await vlsButton.click();
    await expect(vlsButton).toHaveAttribute("aria-pressed", "true");
    await vlsButton.click();
    await expect(page.getByText("Effector Committed")).toBeVisible({ timeout: 5_000 });
    const overlapsCriticalAlert = await page.evaluate(() => {
      const hud = document.querySelector('[data-testid="pilot-hud"]');
      const alert = document.querySelector('[data-testid="critical-alert-banner"]');
      if (!hud || !alert) return false;
      const hudBox = hud.getBoundingClientRect();
      const alertBox = alert.getBoundingClientRect();
      return (
        hudBox.left < alertBox.right &&
        hudBox.right > alertBox.left &&
        hudBox.top < alertBox.bottom &&
        hudBox.bottom > alertBox.top
      );
    });
    expect(overlapsCriticalAlert).toBe(false);
    const pilotStopButton = page.getByTestId("pilot-stop-button");
    if (await pilotStopButton.isVisible()) await pilotStopButton.click();
    await expect(pilotHud).toBeHidden({ timeout: 15_000 });
  });
});
