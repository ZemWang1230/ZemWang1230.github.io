import assert from "node:assert/strict";
import { assertFramedGlobe, checkMovingOcclusion } from "./check-orbit-geometry.mjs";

const idleFrame = (page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

export async function inspectReadingAndSearch(page) {
  // The actual scroll owner is .content-shell. The browser's window can still be at zero.
  for (const [route, selector] of [
    ["/articles/", "a.article-item"],
    ["/archives/", ".archive-year a"],
    ["/tags/", ".taxonomy-list a"],
    ["/series/", ".taxonomy-list a"],
    ["/tags/Solidity/", "a.article-item"],
    ["/series/" + encodeURIComponent("学习笔记") + "/", "a.article-item"],
  ]) {
    await page.goto(route, { waitUntil: "networkidle" });
    const link = page.locator(selector).last();
    await link.scrollIntoViewIfNeeded();
    const href = await link.evaluate((a) => a.href),
      before = await page.locator(".content-shell").evaluate((s) => s.scrollTop);
    await link.click();
    await page.waitForURL((u) => u.pathname === new URL(href).pathname);
    await page.goBack();
    await page.waitForURL((u) => u.pathname === new URL(route, page.url()).pathname);
    await page.waitForFunction(
      ({ before, href }) => {
        const s = document.querySelector(".content-shell");
        return s && Math.abs(s.scrollTop - before) < 4 && document.activeElement?.href === href;
      },
      { before, href },
    );
  }
  await page.goto("/articles/", { waitUntil: "networkidle" });
  const wordmark = page.getByRole("link", { name: "Zem Wang, home" });
  await wordmark.focus();
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox");
  await input.fill("a result that does not exist 6723");
  await page.getByText("Nothing matches", { exact: true }).waitFor();
  await input.fill("Solidity");
  const options = page.locator(".search-group a");
  await options.first().waitFor();
  await input.press("ArrowDown");
  const chosen = await input.getAttribute("aria-activedescendant"),
    href = await page.locator("#" + chosen).getAttribute("href");
  await input.press("Enter");
  await page.waitForURL(
    (u) =>
      decodeURI(u.pathname).replace(/\/$/, "") ===
      decodeURI(new URL(href, page.url()).pathname).replace(/\/$/, ""),
  );
  await page.goBack();
  await input.waitFor();
  assert.equal(await input.inputValue(), "Solidity", "Browser Back must restore the result set");
  await options.first().waitFor();
  assert.equal(
    await input.getAttribute("aria-activedescendant"),
    chosen,
    "Back must restore the selected search result",
  );
  await input.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#site-search-dialog")?.open);
  await page.keyboard.press("Control+k");
  await input.waitFor();
  assert.equal(await input.inputValue(), "", "A new search starts empty after Escape");
  await input.press("Escape");
  await wordmark.focus();
  await page.keyboard.press("Control+k");
  await input.press("Escape");
  assert.equal(
    await wordmark.evaluate((a) => document.activeElement === a),
    true,
    "Shortcut lost its keyboard origin",
  );

  await page.goto("/articles/solidity-data-layout/", { waitUntil: "networkidle" });
  const sync = await page.evaluate(async () => {
    const shell = document.querySelector(".content-shell"),
      links = [...document.querySelectorAll(".article-toc a")],
      heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
    let mismatches = 0;
    for (const ratio of [0.78, 0.12, 0.43, 0.91, 0.31, 0.05, 0.62, 0.22]) {
      shell.scrollTop = (shell.scrollHeight - shell.clientHeight) * ratio;
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
      const line = document.querySelector(".site-mast").getBoundingClientRect().bottom + 25;
      const expected =
        heads.filter((el) => el && el.getBoundingClientRect().top <= line).at(-1)?.id ?? heads[0].id;
      if (
        decodeURIComponent(
          links.find((a) => a.getAttribute("aria-current") === "location")?.hash.slice(1) ?? "",
        ) !== expected
      )
        mismatches++;
    }
    return {
      mismatches,
      images: [...document.querySelectorAll('.article-body img[src^="/articles/"]')].every(
        (i) => Number(i.getAttribute("width")) > 0 && Number(i.getAttribute("height")) > 0,
      ),
    };
  });
  assert.equal(sync.mismatches, 0, "Section indicator fell behind fast or reverse reading");
  assert.ok(sync.images, "Diagrams need dimensions before loading");
  await page.getByRole("button", { name: "Scroll to top" }).click();
  await page.waitForFunction(() => document.querySelector(".content-shell").scrollTop < 2);
}

export async function inspectStationHandoffs(page) {
  await page.goto("/", { waitUntil: "networkidle" });
  const landing = page.locator("#project-luxrwa"),
    picture = landing.locator(".station-image-entry");
  await picture.scrollIntoViewIfNeeded();
  await picture.evaluate((a) => (a.referrerPolicy = "no-referrer"));
  const before = await page.evaluate(() => scrollY);
  await picture.click();
  await page.locator(".interior-ready .room-front img").waitFor();
  const mapOrigin = page.getByRole("link", { name: /Back to LUXRWA on the homepage/i });
  await mapOrigin.waitFor();

  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route("**/tradego-room-*.webp*", async (route) => {
    await gate;
    await route.continue().catch(() => {});
  });
  const rail = page.getByRole("navigation", { name: "Switch station" }),
    where = await rail.boundingBox();
  try {
    await rail.locator('[href="#tradego"]').click();
    await page.getByRole("heading", { name: "TradeGo", exact: true }).waitFor();
    assert.ok(
      await page
        .locator('.room-front[data-room="luxrwa"] img')
        .evaluate((i) => i.complete && i.naturalWidth > 0),
      "Old room disappeared before the next image decoded",
    );
    await rail.locator('[href="#htp"]').click();
    await page.waitForFunction(() =>
      document.querySelector(".interior-ready .room-front img")?.currentSrc.includes("htp-room"),
    );
  } finally {
    release();
    await page.unroute("**/tradego-room-*.webp*");
  }
  await idleFrame(page);
  assert.ok(page.url().endsWith("#htp"));
  assert.ok(
    Math.abs((await rail.boundingBox()).y - where.y) < 2,
    "Station controls moved under the pointer",
  );
  await rail.locator('[href="#htp"]').focus();
  await page.keyboard.press("ArrowRight");
  await page.getByRole("heading", { name: "TradeGo", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Choose a station" }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.station), "tradego");
  await mapOrigin.click();
  await page.waitForURL(/\/#project-luxrwa$/);
  await page.waitForFunction((y) => Math.abs(scrollY - y) < 12, before);

  const writing = page.locator(".home-articles .article-item").last();
  await writing.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  await writing.click();
  await page.locator(".article-body").waitFor();
  await page.goBack();
  await writing.waitFor();
  await page.waitForFunction((top) => Math.abs(scrollY - top) < 12, y);
  await page.getByRole("link", { name: "Zem Wang, home" }).click();
  await page.waitForFunction(() => scrollY < 2);
  await page.reload({ waitUntil: "networkidle" });
  assert.ok(await page.evaluate(() => scrollY < 2), "Reload reused a completed homepage return");
}

export async function inspectSearchRetry(context, baseURL) {
  const page = await context.newPage();
  try {
    await page.goto(new URL("/archives/", baseURL).href, { waitUntil: "networkidle" });
    await page.route("**/search-index.json", (route) => route.abort());
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const retry = page.getByRole("button", { name: "Retry search", exact: true });
    await retry.waitFor();
    await page.unroute("**/search-index.json");
    await retry.click();
    await page.getByRole("combobox").fill("EVM");
    await page.locator(".search-group a").first().waitFor();
    await page.keyboard.press("Escape");
  } finally {
    await page.close();
  }
}

export async function inspectOpeningFrames(browser, baseURL) {
  for (const [width, height, dpr] of [
    [1440, 900, 2],
    [390, 844, 3],
  ]) {
    const phone = width < 700;
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height },
      deviceScaleFactor: dpr,
      hasTouch: phone,
      isMobile: phone,
    });
    const page = await context.newPage();
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    try {
      await page.route("**/opening/**", async (route) => {
        const file = new URL(route.request().url()).pathname.split("/").pop();
        if (route.request().resourceType() === "image" && /^(?:approach|orbit|phone-orbit)-/.test(file))
          await gate;
        await route.continue().catch(() => {});
      });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.locator(".opening-near img").evaluate((i) => i.decode());
      await page.evaluate(() => document.fonts.ready);
      if (phone) {
        const cue = page.locator(".scroll-cue");
        await cue.click();
        await page.waitForFunction(() => document.querySelector(".scroll-cue").hash === "#current-role");
        await cue.click();
        await page.waitForFunction(
          () =>
            Math.abs(
              document.getElementById("current-role").getBoundingClientRect().top -
                document.querySelector(".site-mast").getBoundingClientRect().height,
            ) < 4,
        );
      }
      await page.evaluate(() => {
        const s = document.querySelector(".orbit-opening"),
          frame = document.querySelector(".opening-frame");
        scrollTo(0, (s.offsetHeight - frame.offsetHeight) * 0.74);
      });
      await page.locator(".opening-wide img").waitFor({ state: "attached" });
      assert.equal(
        await page.locator(".opening-near").evaluate((el) => Number(getComputedStyle(el).opacity)),
        1,
        "A late plate displaced the only decoded scene",
      );
      await page.evaluate(() => {
        window.cameraSamples = [];
        window.cameraSampling = true;
        function sample() {
          window.cameraSamples.push(
            Number(getComputedStyle(document.querySelector(".opening-near")).opacity),
          );
          if (window.cameraSampling && window.cameraSamples.length < 800) requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      });
      release();
      await page.waitForFunction(
        () =>
          document.querySelector(".opening-wide img")?.naturalWidth > 0 &&
          window.cameraSamples?.length >= 45,
      );
      await page.waitForFunction(
        () =>
          Math.abs(
            new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a -
              0.74,
          ) < 0.004,
      );
      await idleFrame(page);
      await page.evaluate(() => {
        window.cameraSampling = false;
      });
      const jump = await page.evaluate(() =>
        Math.max(...window.cameraSamples.slice(1).map((v, i) => Math.abs(v - window.cameraSamples[i]))),
      );
      assert.ok(jump < 0.23, "A decoded image caused a single-frame visual jump: " + jump);
      await page.unroute("**/opening/**");
      const seek = async (progress) => {
        await page.evaluate((t) => {
          const s = document.querySelector(".orbit-opening"),
            f = document.querySelector(".opening-frame");
          scrollTo(0, t * (s.offsetHeight - f.offsetHeight));
        }, progress);
        // Wait for this exact input to settle, not for a fixed animation delay.
        await page.waitForFunction((t) => {
          const el = document.querySelector(".opening-progress"),
            m = new DOMMatrix(getComputedStyle(el).transform);
          return Math.abs(m.a - t) < 0.004;
        }, progress);
      };
      for (const [progress, selector] of [
        [0, ".opening-near img"],
        [1, ".opening-wide img"],
      ]) {
        await seek(progress);
        const ratio = await page.locator(selector).evaluate(async (img) => {
          const data = await fetch("/opening/plates.json").then((r) => r.json());
          const file = new URL(img.currentSrc).pathname.split("/").pop(),
            key = file.match(/^(phone-window|phone-orbit|window|orbit)-/)[1];
          const token = file.slice(key.length + 1).split(".")[0],
            width = token === "full" ? data[key].width : Number(token);
          return width / (img.getBoundingClientRect().width * devicePixelRatio);
        });
        assert.ok(ratio >= 0.89, "Insufficient source detail at a camera endpoint: " + ratio);
        await page.waitForFunction(
          (sel) => getComputedStyle(document.querySelector(sel).parentElement).maskImage === "none",
          selector,
        );
      }
      const t = phone ? 0.49 : 0.72;
      await seek(t);
      const registered = await page.locator(".opening-frame").evaluate((frame, phone) => {
        const ids = phone ? ["near", "wide"] : ["mid", "wide"];
        const pins = phone
          ? [
              [0.3169, 0.4865],
              [0.6432, 0.5493],
            ]
          : [
              [0.6248, 0.5867],
              [0.6608, 0.6099],
            ];
        const points = ids.map((id, i) => {
          const plate = frame.querySelector(".opening-" + id),
            box = plate.getBoundingClientRect();
          return {
            x: box.x + box.width * pins[i][0],
            y: box.y + box.height * pins[i][1],
            foreground:
              plate.classList.contains("camera-cutout") &&
              getComputedStyle(plate).maskImage.includes("/masks/"),
          };
        });
        return {
          distance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y),
          separated: points.every((p) => p.foreground),
          sky: frame.querySelector(".opening-environment img")?.naturalWidth > 0,
        };
      }, phone);
      assert.ok(
        registered.distance < 2 && registered.separated && registered.sky,
        "Unregistered hull or duplicated planetary background: " + JSON.stringify(registered),
      );
      if (phone) {
        for (const t of [0.12, 0.28]) {
          await seek(t);
          await page.waitForFunction(
            () =>
              Number(getComputedStyle(document.querySelector(".opening-front-detail")).opacity) > 0.84,
          );
          const coverage = await page.locator(".opening-front-detail").evaluate((el) => {
            const img = el.querySelector("img"),
              box = el.getBoundingClientRect();
            const file = new URL(img.currentSrc).pathname,
              w = Number(file.match(/-(\d+)\.webp$/)?.[1]);
            return {
              left: box.left,
              right: box.right,
              w: innerWidth,
              density: w / (box.width * devicePixelRatio),
              painted: el.style.backgroundImage.includes(img.currentSrc),
            };
          });
          assert.ok(
            coverage.painted &&
              coverage.left < 1 &&
              coverage.right >= coverage.w - 1 &&
              coverage.density > 0.74,
            "The stationary phone viewport exposed blurry station shoulders: " +
              JSON.stringify(coverage),
          );
        }
      }
      await checkMovingOcclusion(page, seek);
      await seek(0.9);
      const disk = await page.locator(".opening-planet").boundingBox();
      assert.ok(
        disk && Math.abs(disk.width - disk.height) < 1,
        "The camera stretched the photographic disk",
      );
      await seek(0.26);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.waitForFunction(() => {
        const picture = document.querySelector(".opening-near");
        return (
          picture.querySelector("img").currentSrc.includes("orbit-") &&
          getComputedStyle(picture).clipPath === "none"
        );
      });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await seek(0);
    } finally {
      release();
      await context.close();
    }
  }
}

export async function inspectFirstPaint(browser, baseURL) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  let release;
  const hydration = new Promise((resolve) => (release = resolve));
  try {
    await context.addInitScript(() =>
      Object.defineProperty(navigator, "connection", { value: undefined }),
    );
    const page = await context.newPage();
    const finished = [];
    page.on("requestfinished", (r) => {
      if (r.resourceType() === "image") finished.push(new URL(r.url()).pathname);
    });
    await page.route("**/_next/static/chunks/*.js", async (r) => {
      await hydration;
      await r.continue();
    });
    await page.route("**/opening/phone-window-*.avif*", (r) => r.fulfill({ status: 404, body: "" }));
    await page.goto("/", { waitUntil: "commit" });
    await page.waitForFunction(() => {
      const i = document.querySelector(".opening-near img");
      return i?.complete && !i.naturalWidth && i.currentSrc.split("?", 1)[0].endsWith(".avif");
    });
    release();
    await page.waitForFunction(() => {
      const i = document.querySelector(".opening-near img");
      return i.naturalWidth > 0 && i.currentSrc.split("?", 1)[0].endsWith(".webp");
    });
    await page.waitForLoadState("networkidle");
    assert.ok(
      !finished.some((p) => /(?:earth-|sky-|rear-|front-phone-detail-|orbit-|approach-)/.test(p)),
      "Idle mobile loaded later scenes on an unknown connection",
    );
    await page.locator(".scroll-cue").click();
    await page.waitForFunction(() => {
      const orbit = document.querySelector(".opening-wide img"),
        earth = document.querySelector(".opening-planet img");
      return (
        orbit?.complete &&
        orbit.naturalWidth &&
        orbit.currentSrc.includes("phone-orbit-") &&
        earth?.complete &&
        earth.naturalWidth &&
        earth.currentSrc.includes("/earth-")
      );
    });
    await page.waitForLoadState("networkidle");
    assert.ok(
      !finished.some((p) => /(?:sky|rear)-wide|\/orbit-fallback/.test(p)),
      "Portrait fetched the desktop fallback",
    );
    const tab = await context.newPage();
    await tab.goto("/experience/#htp", { referer: baseURL + "/" });
    await tab.locator(".home-return").waitFor();
    await tab.goto("/articles/");
    await tab.goBack();
    await tab.locator(".home-return").click();
    await tab.waitForURL(/\/#project-htp$/);
  } finally {
    release();
    await context.close();
  }
}

export async function inspectLateComposition(browser, baseURL) {
  for (const skyLast of [false, true]) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    let releaseSky, releasePlate;
    const sky = new Promise((resolve) => (releaseSky = resolve));
    const plate = new Promise((resolve) => (releasePlate = resolve));
    try {
      await page.route("**/opening/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.includes("/masks/") || path.includes("/earth-")) await sky;
        else if (path.includes("/phone-orbit-") && !skyLast) await plate;
        await route.continue().catch(() => {});
      });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.querySelector(".scroll-cue").hash === "#ring-reveal");
      await page.evaluate(() => {
        const section = document.querySelector(".orbit-opening"),
          frame = document.querySelector(".opening-frame");
        scrollTo(0, (section.offsetHeight - frame.clientHeight) * 0.76);
      });
      await page.locator(".opening-wide img").waitFor({ state: "attached" });
      const progress = () =>
        new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a;
      if (skyLast) {
        // A decoded flat plate must still be usable if its optional layers stall.
        await page.waitForFunction(
          () =>
            new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a >
            0.74,
        );
      } else {
        // Reproduce the public mobile waterfall: all scene files arrive after the fallback deadline.
        await page.waitForTimeout(2050);
        assert.equal(await page.evaluate(progress), 0);
      }
      if (skyLast) {
        await page.evaluate(() => {
          window.sawRecoveryBlend = false;
          const frame = document.querySelector(".opening-frame");
          const observer = new MutationObserver(() => {
            if (frame.classList.contains("recovering-composition")) {
              window.sawRecoveryBlend = true;
              observer.disconnect();
            }
          });
          observer.observe(frame, { attributes: true, attributeFilter: ["class"] });
        });
      }
      releaseSky();
      await page.waitForFunction(
        () => document.querySelector(".opening-environment img")?.naturalWidth > 0,
      );
      releasePlate();
      await page.waitForFunction(
        () =>
          document.querySelector(".opening-wide")?.classList.contains("camera-cutout") &&
          !document.querySelector(".recovering-composition") &&
          new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a >
            0.74,
      );
      if (skyLast)
        assert.ok(
          await page.evaluate(() => window.sawRecoveryBlend),
          "Late masks must blend into the stationary scene",
        );
    } finally {
      releaseSky();
      releasePlate();
      await context.close();
    }
  }
}

export async function inspectControls(browser, baseURL, chromiumEngine) {
  const ctx = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const p = await ctx.newPage();
  try {
    await p.goto("/", { waitUntil: "networkidle" });
    const cue = p.locator(".scroll-cue");
    await cue.click();
    await p.waitForFunction(
      () =>
        Math.abs(
          new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a - 1,
        ) < 0.01,
    );
    await cue.click();
    await p.waitForFunction(
      () =>
        Math.abs(
          document.querySelector("#current-role").getBoundingClientRect().top -
            document.querySelector(".site-mast").getBoundingClientRect().height,
        ) < 4,
    );
    assert.equal(await p.evaluate(() => document.activeElement?.id), "experience-title");
    await p.goto("/experience/#luxrwa", { waitUntil: "networkidle" });
    await p.locator(".interior-ready .room-front img").waitFor();
    assert.ok(
      await p.locator(".room-front img").evaluate((i) => i.currentSrc.includes("room-phone-")),
      "Portrait interior must use its own painting",
    );
    await p.keyboard.press("Escape");
    await p.getByRole("navigation", { name: "Choose a station" }).waitFor();
    await p.locator('[data-station="luxrwa"]').click();
    const opened = await p.evaluate(() => performance.timeOrigin);
    const menu = p.getByRole("button", { name: "Open navigation" });
    await menu.click();
    const drawer = p.getByRole("dialog", { name: "Site navigation" });
    await drawer.waitFor();
    await drawer.getByRole("link", { name: "Experience", exact: true }).click();
    await p.getByRole("navigation", { name: "Choose a station" }).waitFor();
    assert.equal(
      await p.evaluate(() => performance.timeOrigin),
      opened,
      "Same-page navigation reloaded the document",
    );
    await menu.click();
    await p.keyboard.press("Escape");
    assert.ok(await menu.evaluate((b) => document.activeElement === b));
    await p.goto("/articles/solidity-data-layout/", { waitUntil: "networkidle" });
    const copy = p.locator(".code-block-copy").first();
    await p.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error("Permission denied in test");
          },
        },
      }),
    );
    await copy.click();
    await p.waitForFunction(() =>
      document.querySelector(".code-block-copy")?.textContent.includes("已选中"),
    );
    assert.ok(
      (await p.evaluate(() => getSelection().toString())).includes("function"),
      "Denied clipboard should select the original code",
    );
    if (chromiumEngine) {
      await p.goto("/", { waitUntil: "networkidle" });
      const c = await ctx.newCDPSession(p),
        x = 180,
        baseY = 640;
      const touch = (type, y) =>
        c.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
        });
      await touch("touchStart", baseY);
      for (let i = 1; i <= 12; i++) {
        await touch("touchMove", baseY - i * 22);
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
      }
      await touch("touchEnd", 0);
      await p.waitForFunction(() => scrollY > 100);
      await p.goto("/experience/", { waitUntil: "networkidle" });
      await p.locator('[data-station="luxrwa"]').tap();
      await p.locator(".interior-ready .room-front img").waitFor();
      await p.locator('.station-switcher [href="#tradego"]').tap();
      await p.getByRole("heading", { name: "TradeGo", exact: true }).waitFor();
    }
  } finally {
    await ctx.close();
  }
  const plain = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const page = await plain.newPage();
    const closeShots = [];
    page.on("request", (req) => {
      if (/\/opening\/(phone-)?window-/.test(new URL(req.url()).pathname)) closeShots.push(req.url());
    });
    await page.goto("/");
    await assertFramedGlobe(page, ".opening-near img");
    assert.deepEqual(closeShots, [], "Static readers fetched an unused close-up");
    await page.goto("/experience/#luxrwa");
    assert.ok((await page.locator('noscript li[id="luxrwa"]').textContent()).includes("LuxRWA"));
    await page.goto("/articles/erc-4626/");
    await page.locator(".article-body").waitFor();
  } finally {
    await plain.close();
  }
}

export async function inspectCameraRotation(browser, baseURL) {
  const ctx = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  let release, releaseEarth;
  const gate = new Promise((resolve) => (release = resolve));
  const earthGate = new Promise((resolve) => (releaseEarth = resolve));
  try {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => {
      const s = document.querySelector(".orbit-opening"),
        f = document.querySelector(".opening-frame");
      scrollTo(0, (s.offsetHeight - f.offsetHeight) * 0.74);
    });
    await page.waitForFunction(
      () =>
        document.querySelector(".opening-wide")?.classList.contains("camera-cutout") &&
        new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a > 0.735,
    );
    const previousEarth = await page.locator(".opening-planet img").evaluate((img) => img.currentSrc);
    await page.route(/\/opening\/earth-/, async (route) => {
      if (route.request().url() !== previousEarth) await earthGate;
      await route.continue().catch(() => {});
    });
    await page.route(/\/opening\/(window|orbit)-/, async (route) => {
      await gate;
      await route.continue().catch(() => {});
    });
    await page.setViewportSize({ width: 844, height: 390 });
    const frame = page.locator(".opening-frame");
    await page.waitForFunction(
      () =>
        document.querySelector(".opening-frame").classList.contains("holding-layout") &&
        document.querySelector(".opening-rear img")?.currentSrc.includes("rear-wide") &&
        document.querySelector(".opening-rear img").naturalWidth > 0,
    );
    const poster = await frame.evaluate((s) => {
      const cover = getComputedStyle(s.querySelector(".opening-layout-poster"));
      return {
        opacity: cover.opacity,
        size: cover.backgroundSize,
        url: cover.backgroundImage,
        wide: getComputedStyle(s.querySelector(".opening-wide")).opacity,
      };
    });
    assert.ok(
      poster.opacity === "1" &&
        poster.size === "contain" &&
        poster.url.includes("/phone-") &&
        poster.wide === "0",
      "Rotation mixed pictures belonging to different cameras",
    );
    release();
    await page.waitForFunction(() => {
      const s = document.querySelector(".opening-frame"),
        i = s.querySelector(".opening-wide img");
      return (
        !s.classList.contains("holding-layout") &&
        i.complete &&
        i.naturalWidth &&
        i.currentSrc.includes("/opening/orbit-") &&
        s.querySelector(".opening-wide").dataset.matte === "front-orbit"
      );
    });
    const heldEarth = await page.locator(".opening-planet").evaluate((el) => el.style.backgroundImage);
    assert.ok(heldEarth.includes(previousEarth), "A pending density upgrade removed the decoded globe");
    releaseEarth();
    assert.ok(
      await frame.evaluate(
        (s) =>
          Math.abs(
            new DOMMatrix(getComputedStyle(s.querySelector(".opening-progress")).transform).a - 0.74,
          ) < 0.015,
      ),
      "Rotation lost the reader's place",
    );
  } finally {
    releaseEarth();
    release();
    await ctx.close();
  }
}

// A reader can enter at the complete ring and travel back toward a finer level
// before its photo arrives. Resolution must never drive the physical camera.
export async function inspectLateDetail(browser, baseURL) {
  for (const phone of [true, false]) {
    const context = await browser.newContext({
      baseURL,
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: phone,
      hasTouch: phone,
      deviceScaleFactor: 2,
    });
    const p = await context.newPage();
    let release;
    const gate = new Promise((r) => (release = r));
    try {
      await p.route(
        phone ? "**/opening/front-phone-detail-*" : "**/opening/approach-*",
        async (route) => {
          await gate;
          await route.continue().catch(() => {});
        },
      );
      await p.goto("/#ring-reveal", { waitUntil: "domcontentloaded" });
      await p.waitForFunction(
        () =>
          document.querySelector(".opening-wide img")?.naturalWidth > 0 &&
          new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a >
            0.999,
      );
      const stop = phone ? 0.45 : 0.65,
        selector = phone ? ".opening-front-detail" : ".opening-mid";
      await p.evaluate((t) => {
        const s = document.querySelector(".orbit-opening"),
          frame = document.querySelector(".opening-frame");
        scrollTo(0, (s.offsetHeight - frame.clientHeight) * t);
      }, stop);
      await p.waitForFunction(
        (t) =>
          Math.abs(
            new DOMMatrix(getComputedStyle(document.querySelector(".opening-progress")).transform).a - t,
          ) < 0.002,
        stop,
      );
      await p.waitForFunction(
        () =>
          document.querySelector(".opening-planet img")?.naturalWidth > 0 &&
          document.querySelector(".opening-rear img")?.naturalWidth > 0,
      );
      assert.equal(
        await p.locator(".opening-planet").evaluate((el) => getComputedStyle(el).opacity),
        "1",
        "Pending detail turned off the ready planetary composition",
      );
      const before = await p.locator(".opening-planet").boundingBox();
      await p.evaluate((selector) => {
        window.observedResolutionRamp = false;
        const el = document.querySelector(selector);
        const observer = new MutationObserver(() => {
          const opacity = Number(getComputedStyle(el).opacity);
          if (opacity > 0.005 && opacity < 0.22) {
            window.observedResolutionRamp = true;
            observer.disconnect();
          }
        });
        observer.observe(el, { attributes: true, attributeFilter: ["style"] });
      }, selector);
      release();
      await p.waitForFunction(
        (selector) => Number(getComputedStyle(document.querySelector(selector)).opacity) > 0.25,
        selector,
      );
      assert.ok(
        await p.evaluate(() => window.observedResolutionRamp),
        "The arriving photo switched in one frame",
      );
      const after = await p.locator(".opening-planet").boundingBox();
      assert.ok(
        before &&
          after &&
          ["x", "y", "width", "height"].every((k) => Math.abs(before[k] - after[k]) < 0.6),
        "A stationary detail handoff changed the planetary camera",
      );
    } finally {
      release();
      await context.close();
    }
  }
}
