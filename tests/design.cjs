// Developer-only visual and navigation checks; fictional fixtures, no live API.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  zlib = require("zlib"),
  assert = require("assert");
const { chromium, launchOptions, asciiCopy } = require("./helpers.cjs");
const root = path.resolve(__dirname, "..");
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(
    /^\/repo\//,
    "",
  );
  const file = path.resolve(root, name || "index.html");
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  const mime = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
  };
  fs.readFile(file, (error, bytes) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
    });
    res.end(bytes);
  });
});
(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch(launchOptions);
  const checks = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1050 },
    });
    const base =
      process.env.PADLET_DESIGN_URL ||
      `http://127.0.0.1:${server.address().port}/repo/index.html`;
    const origin = new URL(base).origin;
    const errors = [],
      external = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (new URL(request.url()).origin !== origin)
        external.push(request.url());
    });
    const noOverflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const output = path.join(root, "test-results");
    fs.mkdirSync(output, { recursive: true });
    await page.goto(base);
    await page.waitForFunction(
      () => !document.getElementById("dataFile").disabled,
    );
    await page.screenshot({ path: path.join(output, "design-start.png") });

    await page.keyboard.press("Tab");
    assert.equal(
      await page
        .locator(".skip-link")
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.keyboard.press("Enter");
    // 주소의 # 부분은 키를 누른 바로 그 순간에는 아직 안 바뀌어 있을 수 있다(드물게 빈 값이 읽혔다). 바뀔 때까지 기다린 뒤 본다.
    await page.waitForFunction(() => location.hash === "#import");
    assert.equal(new URL(page.url()).hash, "#import");
    checks.push("keyboard skip link reaches the import card");

    await page.locator("#installApp").click();
    assert(await page.locator("#installDialog").isVisible());
    await page.locator("#installDialog .install-close").click();
    await page.locator("#qrApp").click();
    assert(await page.locator("#qrDialog").isVisible());
    await page.locator("#qrDialog .install-close").click();
    checks.push("install guidance and QR dialogs preserved");

    // 접이식 메뉴의 ‘펼치기’ 표시는 열렸을 때 글자가 뒤집히지 않고 ‘접기’로 바뀐다.
    const chevron = () =>
      page.locator("#importOptions .summary-chevron").evaluate((n) => ({
        label: getComputedStyle(n, "::after").content,
        transform: getComputedStyle(n).transform,
      }));
    assert.match((await chevron()).label, /펼치기/);
    await page.locator("#importOptions > summary").click();
    const opened = await chevron();
    assert.match(opened.label, /접기/);
    assert.equal(opened.transform, "none");
    await page.locator("#importOptions > summary").click();
    assert.match((await chevron()).label, /펼치기/);
    checks.push("fold indicator reads 펼치기/접기 upright, never rotated");

    // 링크/API 카드는 삭제되어 없고, 드롭 영역은 키보드로 닿을 수 있다.
    assert.equal(await page.locator("#collect, #apiKey").count(), 0);
    assert(await page.locator("#resultScreen").isHidden());
    assert.equal(await page.locator("#dropZone").getAttribute("tabindex"), "0");
    for (const width of [360, 390, 768, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      assert(await noOverflow(), `start screen overflow at ${width}px`);
    }
    await page.setViewportSize({ width: 1440, height: 1050 });
    checks.push("start screen shows the file route only; no overflow 360-1024px");

    await page
      .locator("#attachments")
      .setInputFiles(asciiCopy(path.join(__dirname, "fixtures/가상첨부.zip")));
    await page
      .locator("#dataFile")
      .setInputFiles(asciiCopy(path.join(__dirname, "fixtures/가상100.csv")));
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 100,
    );
    assert(await page.locator("#startScreen").isHidden());
    assert.match(
      await page.locator("#resultHeadline").textContent(),
      /총 100개의 게시물/,
    );
    await page.locator("#search").fill("가상 게시물 1");
    await page.waitForFunction(() =>
      /100개 중 11개/.test(document.getElementById("resultCount").textContent),
    );
    await page.locator(".post button").nth(1).click();
    assert.equal(await page.locator(".post.active").count(), 1);
    assert.match(await page.locator("#detail h3").textContent(), /가상 게시물 10/);
    checks.push("fictional import switches to result screen; filter and active record");
    await page
      .locator("#materials")
      .screenshot({ path: path.join(output, "design-materials.png") });

    // 저장 전에는 저장했다는 안내가 없어야 한다.
    assert.equal(await page.locator("#saveResult").textContent(), "");
    assert.match(
      await page.locator("#savePrivacyNote").textContent(),
      /공유하기 전에 내용을 확인/,
    );
    checks.push("no save claim before saving; sharing notice shown");

    // 숫자 카드: 지금 고른 필터를 색만으로 알리지 않는다. ‘눌림’ 상태(aria-pressed)가 함께 바뀐다.
    const pressed = () =>
      page.locator("#summaryCards .metric-card").evaluateAll((cards) =>
        cards.map((c) => `${c.dataset.quickFilter}:${c.getAttribute("aria-pressed")}:${c.classList.contains("active")}`),
      );
    assert.deepEqual(await pressed(), ["all:true:true", "selected:false:false", "assets:false:false", "unresolved:false:false"]);
    await page.locator('.metric-card[data-quick-filter="unresolved"]').click();
    assert.deepEqual(await pressed(), ["all:false:false", "selected:false:false", "assets:false:false", "unresolved:true:true"]);
    // 유형 필터로 같은 조건을 골라도 카드의 상태가 따라온다.
    await page.locator("#typeFilter").selectOption("");
    await page.locator('.metric-card[data-quick-filter="selected"]').click();
    assert.deepEqual(await pressed(), ["all:false:false", "selected:true:true", "assets:false:false", "unresolved:false:false"]);
    await page.locator("#typeFilter").selectOption("unresolved");
    assert.deepEqual(await pressed(), ["all:false:false", "selected:false:false", "assets:false:false", "unresolved:true:true"]);
    await page.locator("#typeFilter").selectOption("");
    await page.locator('.metric-card[data-quick-filter="all"]').click();
    assert.deepEqual(await pressed(), ["all:true:true", "selected:false:false", "assets:false:false", "unresolved:false:false"]);
    checks.push("number cards announce the chosen filter with aria-pressed, not colour alone");

    // 고대비(강제 색) 모드에서는 배경색·그림자가 사라진다. 고른 카드와 고른 보기 버튼에 안쪽 테두리(::after 틀)가 생긴다.
    // 이 틀은 outline을 쓰지 않는다: 고른 카드에 키보드 포커스가 가도 포커스 표시(바깥 outline)가 따로 보여야 한다.
    const rings = () =>
      page.evaluate(() => {
        document.activeElement?.blur();
        const look = (selector) => {
          const c = getComputedStyle(document.querySelector(selector), "::after");
          return c.content === "none" || c.borderTopStyle === "none" ? "none" : `${c.borderTopStyle} ${c.borderTopWidth}`;
        };
        return [
          look(".metric-card.active"),
          look(".metric-card:not(.active)"),
          look("#detail .view-pill.active"),
          look("#detail .view-pill:not(.active)"),
        ];
      });
    assert.deepEqual(await rings(), ["none", "none", "none", "none"]);
    await page.emulateMedia({ forcedColors: "active" });
    assert.equal(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), true);
    assert.deepEqual(await rings(), ["solid 3px", "none", "solid 2px", "none"]);
    // 키보드로 포커스를 옮겼을 때의 outline. 고른 것과 고르지 않은 것이 똑같은 포커스 표시를 받아야 한다
    // (전에는 고른 카드의 테두리가 outline이라 포커스 표시를 덮었다: 포커스가 있든 없든 ‘3px, 안쪽 -3px’).
    const focusRing = async (selector) => {
      await page.locator(selector).first().focus();
      // 키보드로 나갔다가 돌아와야 :focus-visible이 확실히 켜진다.
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      // 카드에는 전환 효과(0.16초)가 있어 outline 위치가 잠깐 중간값을 지난다. 다 바뀐 뒤에 본다.
      await page.waitForTimeout(500);
      return page.evaluate((s) => {
        const el = document.querySelector(s),
          c = getComputedStyle(el),
          after = getComputedStyle(el, "::after");
        return {
          focused: document.activeElement === el && el.matches(":focus-visible"),
          outline: `${c.outlineStyle} ${c.outlineWidth} offset ${c.outlineOffset}`,
          ring: after.content === "none" ? "none" : `${after.borderTopStyle} ${after.borderTopWidth}`,
        };
      }, selector);
    };
    const usual = { focused: true, outline: "solid 3px offset 2px" };
    assert.deepEqual(await focusRing(".metric-card.active"), { ...usual, ring: "solid 3px" }, "active card with keyboard focus");
    assert.deepEqual(await focusRing(".metric-card:not(.active)"), { ...usual, ring: "none" }, "other card with keyboard focus");
    assert.deepEqual(await focusRing("#detail .view-pill.active"), { ...usual, ring: "solid 2px" }, "active view button with keyboard focus");
    assert.deepEqual(await focusRing("#detail .view-pill:not(.active)"), { ...usual, ring: "none" }, "other view button with keyboard focus");
    // 포커스가 떠나면 outline은 없고 고른 표시만 남는다.
    assert.deepEqual(
      await page.evaluate(() => {
        document.activeElement?.blur();
        return [".metric-card.active", "#detail .view-pill.active"].map((s) => getComputedStyle(document.querySelector(s)).outlineStyle);
      }),
      ["none", "none"],
    );
    await page.emulateMedia({ forcedColors: "none" });
    await page.waitForTimeout(500);
    checks.push("forced-colors mode: the active number card and the active view button get an inner frame, and keyboard focus on them still shows the usual focus outline");

    // 하단 안내(버전·오프라인 보관 문구)는 실제 배경 위에서 대비 4.5:1 이상이다.
    // 배경은 화면을 찍어 글자 바로 옆의 화소를 읽고(바닥 쪽은 그라데이션으로 더 어둡다), 글자색은 계산된 색에 겹쳐진 투명도를 곱한다.
    await page.locator("#appVersion").scrollIntoViewIfNeeded();
    const footer = await page.evaluate(() => {
      const version = document.getElementById("appVersion");
      const r = version.getBoundingClientRect();
      const ink = (el) => {
        let opacity = 1;
        for (let n = el; n; n = n.parentElement) opacity *= parseFloat(getComputedStyle(n).opacity);
        return { rgb: getComputedStyle(el).color.match(/[\d.]+/g).slice(0, 3).map(Number), opacity, size: parseFloat(getComputedStyle(el).fontSize) };
      };
      return { x: r.left, y: r.top, h: r.height, version: ink(version), offline: ink(document.getElementById("offlineStatus")) };
    });
    // PNG 첫 화소 읽기(첫 줄 첫 화소는 어떤 필터든 값 그대로다).
    const firstPixel = (png) => {
      const parts = [];
      for (let at = 8; at < png.length; ) {
        const length = png.readUInt32BE(at);
        if (png.toString("ascii", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + length));
        at += 12 + length;
      }
      const raw = zlib.inflateSync(Buffer.concat(parts));
      return [raw[1], raw[2], raw[3]];
    };
    const background = firstPixel(
      await page.screenshot({ clip: { x: Math.max(0, footer.x - 6), y: footer.y + footer.h / 2, width: 2, height: 2 } }),
    );
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (ink) => {
      const shown = ink.rgb.map((v, i) => v * ink.opacity + background[i] * (1 - ink.opacity));
      const [hi, lo] = [luminance(shown), luminance(background)].sort((a, b) => b - a);
      return (hi + 0.05) / (lo + 0.05);
    };
    assert(luminance(background) > 0.5, "sampled the light page background: " + background);
    const ratios = [contrast(footer.version), contrast(footer.offline)].map((n) => Number(n.toFixed(2)));
    assert(ratios[0] >= 4.5, `version text contrast ${ratios[0]}:1 on rgb(${background})`);
    assert(ratios[1] >= 4.5, `offline note contrast ${ratios[1]}:1 on rgb(${background})`);
    checks.push(`footer notes reach 4.5:1 on the real background (version ${ratios[0]}:1, offline note ${ratios[1]}:1)`);
    await page.evaluate(() => scrollTo(0, 0));

    // 마우스를 올린 버튼의 글자가 바탕과 구별된다. 밑줄 글자 버튼(.link-btn)과 보기 전환 버튼(.view-pill)은 바탕이 없는데,
    // 보통 버튼의 hover 바탕(짙은 초록)이 그대로 걸려 같은 색 글자가 보이지 않던 적이 있다(1.3:1).
    await page.setViewportSize({ width: 1440, height: 1050 });
    const wasOpen = await page.evaluate(() =>
      [...document.querySelectorAll("#resultScreen details")].map((d) => {
        const open = d.open;
        d.open = true;
        return open;
      }),
    );
    await page.waitForFunction(() => document.querySelectorAll("#folioList .link-btn").length > 0);
    const hovered = [],
      kinds = new Set();
    for (const handle of await page.locator("button:visible").elementHandles()) {
      if (!(await handle.isVisible()) || (await handle.isDisabled())) continue;
      // 모양이 같은 버튼(같은 클래스, 같은 상자 안)은 하나만 본다.
      const kind = await handle.evaluate((el) => `${el.className}|${el.closest("[id]:not(button)")?.id}|${el.getAttribute("aria-pressed")}`);
      if (kinds.has(kind)) continue;
      kinds.add(kind);
      await handle.scrollIntoViewIfNeeded();
      await handle.hover({ force: true });
      const state = await handle.evaluate(async (el) => {
        if (!el.matches(":hover")) return null;
        // 색이 바뀌는 동안(0.15초)이 아니라 다 바뀐 뒤의 색을 잰다.
        await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {})));
        const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);
        let paper = [255, 255, 255];
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
          const c = parse(getComputedStyle(n).backgroundColor);
          if (c.length === 3 || c[3] >= 0.5) {
            paper = c.slice(0, 3);
            break;
          }
        }
        const style = getComputedStyle(el);
        return {
          what: `${el.id || el.className} ‘${el.textContent.trim().slice(0, 16)}’`,
          link: el.classList.contains("link-btn"),
          pill: el.classList.contains("view-pill"),
          inFolio: !!el.closest("#folioList"),
          ink: parse(style.color).slice(0, 3),
          paper,
        };
      });
      if (state) hovered.push(state);
    }
    await page.mouse.move(0, 0);
    const hoverRatio = (b) => {
      const [hi, lo] = [luminance(b.ink), luminance(b.paper)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const weak = hovered.filter((b) => hoverRatio(b) < 4.5).map((b) => `${b.what} ${hoverRatio(b).toFixed(2)}:1`);
    assert.deepEqual(weak, [], "buttons whose text is hard to read while the mouse is over them");
    assert(hovered.length >= 20, "kinds of buttons hovered: " + hovered.length);
    assert(hovered.filter((b) => b.link).length >= 4 && hovered.some((b) => b.link && b.inFolio), "underlined text buttons were hovered, also in the student list");
    assert(hovered.filter((b) => b.pill).length >= 2, "view buttons were hovered");
    // 학생 목록은 넘치는 부분을 잘라 낸다. 줄 끝 ‘워드 받기’에 키보드 포커스가 가도 테두리가 오른쪽에서 잘리지 않는다.
    await page.locator("#folioList li").first().locator(".link-btn").nth(2).focus();
    await page.keyboard.press("Tab");
    // 버튼의 모양 바뀜(0.15초)이 끝난 뒤의 테두리 자리를 잰다.
    await page.waitForTimeout(400);
    const ring = await page.evaluate(() => {
      const el = document.activeElement,
        list = document.getElementById("folioList"),
        style = getComputedStyle(el),
        box = el.getBoundingClientRect(),
        edge = list.getBoundingClientRect();
      return {
        text: el.textContent,
        shown: el.matches(":focus-visible") && style.outlineStyle !== "none",
        right: box.right + parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth),
        left: box.left - parseFloat(style.outlineOffset) - parseFloat(style.outlineWidth),
        clipRight: edge.left + list.clientLeft + list.clientWidth,
        clipLeft: edge.left + list.clientLeft,
      };
    });
    assert.equal(ring.text, "워드 받기");
    assert(ring.shown, "keyboard focus on the row button shows an outline");
    assert(ring.right <= ring.clipRight + 0.5 && ring.left >= ring.clipLeft - 0.5, "the focus outline of the last row button is inside the list box: " + JSON.stringify(ring));
    await page.evaluate((open) => [...document.querySelectorAll("#resultScreen details")].forEach((d, i) => (d.open = open[i])), wasOpen);
    await page.evaluate(() => scrollTo(0, 0));
    checks.push(`mouse over: all ${hovered.length} kinds of buttons on the result screen keep readable text (4.5:1 or more), including the underlined text buttons and the view buttons; the focus outline of the last button in a student row is not cut off`);

    for (const width of [360, 390, 768, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      assert(await noOverflow(), `result screen overflow at ${width}px`);
    }
    checks.push("result screen no horizontal overflow 360-1024px");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, "design-mobile.png") });

    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    checks.push("zero page errors and zero external requests");
    fs.writeFileSync(
      path.join(
        output,
        process.env.PADLET_DESIGN_URL
          ? "design-pages-results.json"
          : "design-results.json",
      ),
      JSON.stringify(
        {
          date: new Date().toISOString().slice(0, 10),
          url: base,
          status: "PASS",
          browser: await browser.version(),
          input: "fictional CSV and ZIP",
          checks,
        },
        null,
        2,
      ),
    );
    for (const check of checks) console.log("PASS " + check);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
