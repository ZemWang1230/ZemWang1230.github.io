import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { chromium, webkit } from "playwright";
import { assertFramedGlobe } from "./check-orbit-geometry.mjs";
import {
  inspectOpeningFrames,
  inspectCameraRotation,
  inspectFirstPaint,
  inspectLateComposition,
  inspectLateDetail,
  inspectControls,
  inspectReadingAndSearch,
  inspectSearchRetry,
  inspectStationHandoffs,
} from "./check-interactions.mjs";

const checks = [];
const engine = process.env.ORBIT_BROWSER === "webkit" ? webkit : chromium;

async function startPreview() {
  const proc = spawn(
    process.execPath,
    [
      join(process.cwd(), "node_modules/serve/build/main.js"),
      "out",
      "--listen",
      "tcp://127.0.0.1:0",
      "--no-request-logging",
      "--no-clipboard",
    ],
    { env: { ...process.env, NO_UPDATE_CHECK: "1" }, stdio: ["ignore", "pipe", "inherit"] },
  );
  const reader = createInterface({ input: proc.stdout });
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Static preview failed to start within 15s")),
        15000,
      );
      proc.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      proc.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error("Static preview exited: " + code));
      });
      reader.on("line", (line) => {
        const match = /Accepting connections.*?:(\d+)\b/.exec(line);
        if (match) {
          clearTimeout(timer);
          resolve("http://127.0.0.1:" + match[1]);
        }
      });
    });
    return { url, proc };
  } catch (error) {
    proc.kill();
    throw error;
  } finally {
    reader.close();
  }
}

const server = process.env.ORBIT_TEST_URL ? null : await startPreview();
const baseURL = process.env.ORBIT_TEST_URL || server.url;
let browser;
try {
  browser = await engine.launch(engine === chromium ? { channel: "chromium" } : {});
  for (const width of [1440, 390, 320]) {
    const phone = width < 701;
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height: phone ? 844 : 900 },
      isMobile: phone,
      hasTouch: phone,
      colorScheme: "light",
      reducedMotion: "no-preference",
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const requests = [],
        errors = [];
      page.on("request", (r) => requests.push(r.url()));
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/", { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Zem Wang", exact: true }).waitFor();
      assert.equal(await page.locator(".station-stop").count(), 4);
      assert.equal(
        await page.locator(".opening-near img").evaluate((i) => i.complete && i.naturalWidth > 0),
        true,
      );
      assert.equal(
        await page.locator(".opening-near img").evaluate((i) => i.currentSrc.includes("/phone-window-")),
        phone,
      );
      assert.ok(
        !requests.some((url) =>
          /-room-(?:phone-)?(720|1280|full|fallback)\.(?:webp|jpg|avif)/.test(url),
        ),
        "Homepage requested an interior",
      );

      await page.evaluate(() => {
        const opening = document.querySelector(".orbit-opening");
        scrollTo(
          0,
          0.8 * (opening.offsetHeight - document.querySelector(".opening-frame").clientHeight),
        );
      });
      await page.waitForFunction(() => {
        const frame = document.querySelector(".opening-frame");
        return (
          Number(getComputedStyle(frame.querySelector(".opening-near")).opacity) < 0.35 &&
          document.querySelector(".opening-wide img")?.naturalWidth > 0
        );
      });
      await page.evaluate(() => scrollTo(0, 0));
      if (phone) {
        assert.equal(
          await page.locator(".opening-wide img").evaluate((img) => getComputedStyle(img).objectFit),
          "contain",
          "The whole orbital ring must fit in the portrait reveal",
        );
      }
      await page.waitForFunction(
        () => Number(getComputedStyle(document.querySelector(".opening-near")).opacity) > 0.999,
      );

      const entry = page.getByRole("link", { name: "Enter LuxRWA station", exact: true });
      await entry.scrollIntoViewIfNeeded();
      const originalY = await page.evaluate(() => scrollY);
      await entry.click();
      await page.locator(".interior-ready .room-front img").waitFor();
      assert.ok(page.url().endsWith("/experience/#luxrwa"));
      await page.getByRole("heading", { name: "LuxRWA", exact: true }).waitFor();
      if (phone) {
        const margin = await page.locator(".room-front img").evaluate((img) => {
          const box = img.getBoundingClientRect();
          const width = Math.max(box.width, box.height * img.naturalWidth / img.naturalHeight);
          const anchor = parseFloat(getComputedStyle(img).objectPosition) / 100;
          // The leftmost point of the horizon ring is at x=87 in the 1344px portrait.
          return (box.width - width) * anchor + width * 87 / 1344;
        });
        assert.ok(margin > 5, "The portrait crop clipped the armillary's horizon ring");
      }
      assert.ok(
        !requests.some((url) => /(?:htp|tradego|timelock)-room-/.test(url)),
        "Unselected station loaded",
      );

      const switches = page.getByRole("navigation", { name: "Switch station" });
      await switches.getByRole("link", { name: /TRADEGO/i }).click();
      await page.getByRole("heading", { name: "TradeGo", exact: true }).waitFor();
      await page.reload({ waitUntil: "networkidle" });
      await page.locator(".interior-ready .room-front img").waitFor();
      assert.ok(
        await page
          .locator(".interior-ready .room-front img")
          .evaluate((i) => i.currentSrc.includes("tradego-room")),
      );
      await page.goBack();
      await page.waitForURL(/\/#project-luxrwa$/);
      await page.waitForFunction((y) => Math.abs(scrollY - y) < 12, originalY);
      assert.equal(
        await page
          .locator("#project-luxrwa .station-entry")
          .evaluate((a) => document.activeElement === a),
        true,
      );

      await page.goto("/experience/#unrecognised");
      await page.waitForURL(/\/experience\/$/);
      const map = page.getByRole("navigation", { name: "Choose a station" });
      await map.getByRole("link", { name: "Enter TradeGo", exact: true }).click();
      await page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Experience", exact: true })
        .click();
      await map.waitFor();
      assert.ok(page.url().endsWith("/experience/"));
      await map.getByRole("link", { name: "Enter Timelock Dapp", exact: true }).click();
      await page.getByRole("button", { name: "Open navigation" }).click();
      await page
        .getByRole("dialog", { name: "Site navigation" })
        .getByRole("link", { name: "Experience", exact: true })
        .click();
      await map.waitFor();
      await page.getByRole("heading", { name: "Experience", exact: true }).waitFor();
      const shape = await page.locator(".map-art img").evaluate((img) => {
        const box = img.getBoundingClientRect(),
          dot = getComputedStyle(document.querySelector(".beacon"), "::before");
        return {
          stretch: box.width / box.height / (img.naturalWidth / img.naturalHeight),
          roundDot: dot.width === dot.height,
        };
      });
      assert.ok(
        Math.abs(shape.stretch - 1) < 0.01 && shape.roundDot,
        "Map art or station dots stretched at " + width,
      );
      const markers = await map.locator("a").evaluateAll((anchors) =>
        anchors.map((a) => {
          const r = a.getBoundingClientRect();
          return [r.left, r.top, r.right, r.bottom];
        }),
      );
      assert.equal(markers.length, 4);
      for (let i = 0; i < markers.length; i++) {
        const a = markers[i];
        assert.ok(
          a[0] >= 0 && a[2] <= width + 1 && a[3] - a[1] >= 44,
          "Clipped or small station target",
        );
        for (const b of markers.slice(i + 1)) {
          assert.ok(
            a[0] >= b[2] || b[0] >= a[2] || a[1] >= b[3] || b[1] >= a[3],
            "Overlapping station targets",
          );
        }
      }
      const lux = map.getByRole("link", { name: "Enter LuxRWA", exact: true });
      await page.route("**/luxrwa-room-*.webp*", (r) => r.abort());
      await lux.focus();
      await lux.press("Enter");
      await page.getByText("Station image unavailable.").waitFor();
      await page.unroute("**/luxrwa-room-*.webp*");
      await page.getByRole("button", { name: "Retry image" }).click();
      await page.locator(".interior-ready .room-front img").waitFor();
      await switches.getByRole("link", { name: /TRADEGO/i }).click();
      await switches.getByRole("link", { name: /TIMELOCK/i }).click();
      await page.waitForFunction(() =>
        document.querySelector(".interior-ready .room-front img")?.currentSrc.includes("timelock-room"),
      );
      await page.getByRole("link", { name: "Star map", exact: true }).click();
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.station), "timelock");

      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/", { waitUntil: "networkidle" });
      assert.equal(
        await page.locator(".opening-frame").evaluate((el) => getComputedStyle(el).position),
        "relative",
      );
      assert.ok(
        await page
          .locator(".opening-near img")
          .evaluate((i) => /\/opening\/(phone-)?orbit-/.test(new URL(i.currentSrc).pathname)),
      );
      await assertFramedGlobe(page, ".opening-near img");
      requests.length = 0;
      await page.goto("/articles/erc-4626/#" + encodeURIComponent("滑点问题"), {
        waitUntil: "networkidle",
      });
      const anchor = page.locator('[id="滑点问题"]');
      const box = await anchor.boundingBox();
      assert.ok(box && box.y >= 0 && box.y < 240, "Article deep link missed heading");
      assert.ok(
        !requests.some((url) => /\/(orbit|opening)\//.test(url)),
        "Reading route requested scene art",
      );
      const colors = () =>
        page
          .locator(".article-body")
          .evaluate((el) => [
            getComputedStyle(el).color,
            getComputedStyle(el).getPropertyValue("--shiki-token-keyword"),
          ]);
      const light = await colors();
      await page.emulateMedia({ colorScheme: "dark" });
      const paletteMatches = ([initial, restored]) => {
        const style = getComputedStyle(document.querySelector(".article-body"));
        return (
          (style.color === initial[0]) === restored &&
          (style.getPropertyValue("--shiki-token-keyword") === initial[1]) === restored
        );
      };
      await page.waitForFunction(paletteMatches, [light, false]);
      await page.emulateMedia({ colorScheme: "light" });
      await page.waitForFunction(paletteMatches, [light, true]);
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await page.getByRole("combobox").fill("Solidity");
      await page.locator(".search-group a").first().waitFor();
      await page.getByRole("combobox").press("Escape");
      assert.deepEqual(errors, [], "Browser runtime error");
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        "Horizontal overflow",
      );
      if (phone) {
        for (const slug of ["erc-3643-t-rex", "solidity-data-layout"]) {
          await page.goto("/articles/" + slug + "/", { waitUntil: "networkidle" });
          assert.ok(
            await page.locator(".content-shell").evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            "Long identifiers overflowed the reading viewport: " + slug,
          );
        }
      }
      checks.push(width + "px");
    } finally {
      await context.close();
    }
  }
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 667, height: 375 },
    { width: 568, height: 320 },
    { width: 320, height: 568 },
  ]) {
    const context = await browser.newContext({ baseURL, viewport, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      await page.goto("/", { waitUntil: "networkidle" });
      assert.equal(
        await page.locator(".opening-frame").evaluate((frame) => frame.clientHeight),
        viewport.height,
        "The pinned opening must fit the viewport",
      );
      await page.evaluate(() =>
        scrollTo(0, document.querySelector(".orbit-opening").offsetHeight * 0.42),
      );
      await page.locator(".opening-wide img").waitFor();
      assert.equal(
        await page.locator(".opening-mid").count(),
        0,
        "Handsets keep the two-beat opening when rotated",
      );
      await page.locator("#ring-reveal").evaluate((el) => el.scrollIntoView());
      await page.waitForFunction(
        () => new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a > 0.999,
      );
      await assertFramedGlobe(page, ".opening-wide img");
      const shot = await page.locator(".opening-wide img").evaluate((img) => img.currentSrc);
      assert.equal(shot.includes("/phone-orbit-"), viewport.height >= viewport.width);
      await page.goto("/experience/", { waitUntil: "networkidle" });
      const pointsFit = await page.locator(".atlas-stage").evaluate((el) => {
        const stage = el.getBoundingClientRect();
        return [...el.querySelectorAll(".beacon")].every((a) => {
          const point = a.getBoundingClientRect();
          return (
            point.top >= stage.top - 1 &&
            point.bottom <= stage.bottom + 1 &&
            point.left >= stage.left - 1 &&
            point.right <= stage.right + 1
          );
        });
      });
      assert.ok(pointsFit, "Short viewport clipped a station label");
      checks.push(viewport.width + "×" + viewport.height);
    } finally {
      await context.close();
    }
  }
  await inspectOpeningFrames(browser, baseURL);
  await inspectCameraRotation(browser, baseURL);
  await inspectFirstPaint(browser, baseURL);
  await inspectLateComposition(browser, baseURL);
  await inspectLateDetail(browser, baseURL);
  await inspectControls(browser, baseURL, engine === chromium);
  const detailed = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  try {
    const page = await detailed.newPage();
    await inspectStationHandoffs(page);
    await inspectReadingAndSearch(page);
    await inspectSearchRetry(detailed, baseURL);
  } finally {
    await detailed.close();
  }
  console.log(
    engine.name() +
      " passed at " +
      checks.join(", ") +
      ": opening, station history, changes, errors, focus, reduced motion, search and reading.",
  );
} finally {
  await browser?.close();
  if (server && server.proc.exitCode === null) {
    const stopped = once(server.proc, "exit");
    server.proc.kill();
    await stopped;
  }
}
