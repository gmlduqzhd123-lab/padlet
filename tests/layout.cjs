// Developer-only regression checks (2026-12-18): phone and tablet layout of the result screen.
// One collapsed "표시·저장 옵션" menu, one-row number cards, phone filter toggle,
// tablet list+detail side by side, readable font sizes.
// Fictional data only. Local temporary HTTP origin and headless Chromium with emulated touch;
// this is NOT a real phone or tablet.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const { chromium, launchOptions, asciiCopy } = require("./helpers.cjs");
const root = path.resolve(__dirname, "..");
const fixture = (name) => asciiCopy(path.join(__dirname, "fixtures", name));
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(
    /^\/repo\//,
    "",
  );
  const file = path.resolve(root, name || "index.html");
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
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
  const pass = (name) => {
    checks.push(name);
    console.log("PASS " + name);
  };
  const base = `http://127.0.0.1:${server.address().port}/repo/index.html`;
  const pageErrors = [];
  const external = [];
  const open = async (viewport, touch = true) => {
    const context = await browser.newContext({
      viewport,
      hasTouch: touch,
      isMobile: touch,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    page.on("request", (r) => {
      if (!r.url().startsWith(base.replace(/index\.html$/, "")) && !/^(blob|data):/.test(r.url()))
        external.push(r.url());
    });
    await page.goto(base);
    await page.waitForFunction(
      () => document.documentElement.dataset.appReady === "1",
    );
    return page;
  };
  const sample = async (page) => {
    await page.locator("#loadSampleBtn").click();
    await page.locator("#resultScreen").waitFor({ state: "visible" });
    await page.waitForFunction(
      () => document.querySelectorAll("#posts .post").length === 3,
    );
  };
  const top = (page, selector) =>
    page.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return Math.round(r.top + scrollY);
    }, selector);
  const overflow = (page) =>
    page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const text = (page, id) => page.locator("#" + id).textContent();
  try {
    // 1) 휴대폰: 옵션은 접혀 있고 공유 안내는 보이며, 글 목록이 예전(1,296px)보다 훨씬 위에 온다.
    const phone = await open({ width: 390, height: 844 });
    await sample(phone);
    assert.equal(await phone.evaluate(() => document.getElementById("saveOptions").open), false);
    assert(await phone.locator("#savePrivacyNote").isVisible());
    assert.match(await text(phone, "savePrivacyNote"), /공유하기 전에 내용을 확인.*표시·저장 옵션/);
    assert.equal(await text(phone, "saveOptionsSummary"), "작성자 표시 · 작성일 표시");
    assert(!(await phone.locator("#showAuthor").isVisible()));
    const firstPost = await top(phone, "#posts .post");
    assert(firstPost <= 1000, "first post too low on a 390px phone: " + firstPost);
    const cardTops = await phone.evaluate(() =>
      [...document.querySelectorAll("#summaryCards .metric-card")].map((n) =>
        Math.round(n.getBoundingClientRect().top),
      ),
    );
    assert.equal(new Set(cardTops).size, 1, "number cards must sit on one row: " + cardTops);
    assert.deepEqual(
      await phone.locator("#summaryCards .label-narrow").evaluateAll((nodes) =>
        nodes.map((n) => (n.getClientRects().length ? n.textContent : "")),
      ),
      ["전체", "저장할 글", "첨부 연결", "미연결"],
    );
    // 짧은 이름은 눈으로만 보고(aria-hidden), 화면 낭독기는 감춰 둔 긴 이름을 읽는다.
    assert.deepEqual(
      await phone.locator("#summaryCards .metric-card").evaluateAll((nodes) =>
        nodes.map((n) => {
          const wide = n.querySelector(".label-wide");
          const box = wide.getBoundingClientRect();
          return [
            n.querySelector(".label-narrow").getAttribute("aria-hidden"),
            getComputedStyle(wide).display !== "none" && box.width <= 1 && box.height <= 1,
            wide.textContent,
          ].join("|");
        }),
      ),
      ["true|true|전체 게시물", "true|true|저장할 게시물", "true|true|연결된 첨부파일", "true|true|미연결 첨부"],
    );
    assert.equal(await overflow(phone), 0);
    pass(`phone: options collapsed with live summary, sharing notice visible, cards on one row, first post at ${firstPost}px (was 1296px)`);

    // 2) 휴대폰 상단바: 결과 화면에서는 ‘처음으로’ 하나만 보이고 설치·QR은 첫 화면에만 있다.
    assert.equal(await phone.locator(".reset-btn:visible").count(), 1);
    assert(await phone.locator("#resetProjectBtn").isVisible());
    assert(!(await phone.locator("#installApp").isVisible()));
    assert(!(await phone.locator("#qrApp").isVisible()));
    pass("phone: exactly one reset button (top bar) on the result screen; install and QR stay on the start screen");

    // 3) 옵션을 펼치면 고를 수 있고, 접힌 제목 줄이 지금 설정을 그대로 알려 준다.
    await phone.locator("#saveOptions > summary").click();
    await phone.locator("#showAuthor").uncheck();
    assert.equal(await text(phone, "saveOptionsSummary"), "글모음 작성자 줄 숨김 · 작성일 표시");
    await phone.locator("#showAuthor").check();
    await phone.locator("#showDate").uncheck();
    await phone.locator("#anonymizeAuthors").check();
    assert.equal(await text(phone, "saveOptionsSummary"), "작성자 이름 가림 · 작성일 숨김");
    assert.match(await text(phone, "savePrivacyNote"), /작성자N/);
    assert(await phone.locator("#saveFolder").isVisible());
    assert(await phone.locator("#zipPreview > summary").isVisible());
    await phone.locator("#saveOptions > summary").click();
    assert(!(await phone.locator("#anonymizeAuthors").isVisible()));
    assert.equal(await text(phone, "saveOptionsSummary"), "작성자 이름 가림 · 작성일 숨김");
    assert.equal(await overflow(phone), 0);
    pass("options menu: choices inside, summary line follows them, still shown while collapsed");

    // 4) 휴대폰 필터: 검색은 늘 보이고 섹션·유형·순서는 버튼으로 연다. 적용 개수를 버튼에 적는다.
    assert(await phone.locator("#search").isVisible());
    assert(!(await phone.locator("#sectionFilter").isVisible()));
    assert.equal(await phone.locator("#filterToggle").getAttribute("aria-expanded"), "false");
    assert.equal(await text(phone, "filterToggle"), "필터·정렬 ▾");
    await phone.locator("#filterToggle").click();
    assert.equal(await phone.locator("#filterToggle").getAttribute("aria-expanded"), "true");
    for (const id of ["sectionFilter", "typeFilter", "sortOrder"])
      assert(await phone.locator("#" + id).isVisible(), id);
    await phone.locator("#typeFilter").selectOption("image");
    await phone.waitForFunction(
      () => document.querySelectorAll("#posts .post").length < 3,
    );
    await phone.locator("#sortOrder").selectOption("title");
    assert.equal(await text(phone, "filterToggle"), "필터·정렬 (2개 적용) ▴");
    await phone.locator("#filterToggle").click();
    assert(!(await phone.locator("#typeFilter").isVisible()));
    // 접어도 적용 중인 필터가 있다는 것은 계속 보인다.
    assert.equal(await text(phone, "filterToggle"), "필터·정렬 (2개 적용) ▾");
    assert.equal(await overflow(phone), 0);
    pass("phone filter toggle: search always visible, selects behind the button, applied count stays visible");

    // 5) 처음으로 돌아갔다가 다시 열면 옵션·필터가 접힌 처음 상태다.
    await phone.locator("#resetProjectBtn").click();
    await phone.locator("#startScreen").waitFor({ state: "visible" });
    assert(await phone.locator("#installApp").isVisible());
    await sample(phone);
    assert.equal(await phone.evaluate(() => document.getElementById("saveOptions").open), false);
    assert.equal(await text(phone, "saveOptionsSummary"), "작성자 표시 · 작성일 표시");
    assert.equal(await text(phone, "filterToggle"), "필터·정렬 ▾");
    assert(!(await phone.locator("#sectionFilter").isVisible()));
    assert.equal(await phone.locator("#posts .post").count(), 3);
    pass("reset returns the options menu, summary and filter toggle to their first state");

    // 6) 가져오기 안내(열 연결·인코딩)가 있으면 그 버튼이 든 옵션이 저절로 펼쳐진다.
    await phone.locator("#resetProjectBtn").click();
    await phone.locator("#startScreen").waitFor({ state: "visible" });
    await phone.locator("#dataFile").setInputFiles(fixture("가상_euckr.csv"));
    await phone.locator("#resultScreen").waitFor({ state: "visible" });
    await phone.waitForFunction(
      () => document.getElementById("importNote").textContent.length > 0,
    );
    assert.equal(await phone.evaluate(() => document.getElementById("saveOptions").open), true);
    assert(await phone.locator("#openMapping").isVisible());
    pass("an import note opens the options menu so ‘열 연결·인코딩 고치기’ is reachable");

    // 7) 휴대폰에서 글을 누르면 전체 화면 상세가 열린다(예전과 같음).
    await phone.locator("#posts .post button").first().click();
    assert(await phone.evaluate(() => document.body.classList.contains("detail-open")));
    assert(await phone.locator("#detail .detail-back").isVisible());
    await phone.locator("#detail .detail-back").click();
    assert(!(await phone.evaluate(() => document.body.classList.contains("detail-open"))));
    pass("phone: tapping a post still opens the full-screen detail with a back button");
    await phone.context().close();

    // 8) 태블릿(세로 768·820, 가로 1024): 목록과 상세가 나란히 보이고 전체 화면 상세를 쓰지 않는다.
    for (const viewport of [
      { width: 768, height: 1024 },
      { width: 820, height: 1180 },
      { width: 1024, height: 768 },
    ]) {
      const tablet = await open(viewport);
      await sample(tablet);
      const box = await tablet.evaluate(() => {
        const r = (id) => document.getElementById(id).getBoundingClientRect();
        return { posts: r("posts"), detail: r("detail") };
      });
      const label = viewport.width + "px";
      assert(box.detail.width > 300, label + " detail pane width " + box.detail.width);
      assert(box.posts.width > 230, label + " list pane width " + box.posts.width);
      assert(box.detail.left >= box.posts.right, label + " detail must sit beside the list");
      assert.equal(Math.round(box.detail.top), Math.round(box.posts.top), label + " same row");
      await tablet.locator("#posts .post button").nth(1).click();
      assert.deepEqual(
        await tablet.evaluate(() => [
          getComputedStyle(document.getElementById("detail")).position,
          getComputedStyle(document.body).overflowY !== "hidden",
        ]),
        ["static", true],
        label + " detail must not cover the screen",
      );
      assert(!(await tablet.locator("#detail .detail-back").isVisible()), label);
      assert.match(await text(tablet, "detail"), /교실 일회용품 줄이기 실천 기록/);
      // 넓은 화면에서는 필터가 펼쳐진 채이고 버튼은 없다. 숫자 카드는 긴 이름으로 한 줄.
      assert(!(await tablet.locator("#filterToggle").isVisible()), label);
      assert(await tablet.locator("#sectionFilter").isVisible(), label);
      const tops = await tablet.evaluate(() =>
        [...document.querySelectorAll("#summaryCards .metric-card")].map((n) =>
          Math.round(n.getBoundingClientRect().top),
        ),
      );
      assert.equal(new Set(tops).size, 1, label + " cards on one row");
      assert.match(
        await tablet.locator("#summaryCards .metric-label").first().innerText(),
        /전체 게시물/,
      );
      assert.equal(await overflow(tablet), 0, label + " overflow");
      await tablet.locator("#saveOptions > summary").click();
      assert.equal(await overflow(tablet), 0, label + " overflow with options open");
      await tablet.context().close();
    }
    pass("tablet 768/820/1024px: list and detail side by side, no full-screen detail, no overflow");

    // 9) 글자 크기: 결과 화면에 12.5px보다 작은 글자가 없고, 손가락 화면의 입력 칸은 16px 이상이다
    //    (아이폰 사파리의 입력 칸 자동 확대를 피하는 크기. 실제 기기 확인은 아님).
    const sizes = async (page) =>
      page.evaluate(() => {
        const small = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent.trim()) continue;
          const el = n.parentElement;
          if (!el.getClientRects().length || el.closest(".sr-only")) continue;
          const size = parseFloat(getComputedStyle(el).fontSize);
          if (size < 12.5) small.push(`${el.id || el.className || el.tagName} ${size}px`);
        }
        const inputs = [...document.querySelectorAll("input:not([type=checkbox]):not(.sr-only), select, textarea")]
          .filter((n) => n.getClientRects().length)
          .map((n) => parseFloat(getComputedStyle(n).fontSize));
        return { small: [...new Set(small)], minInput: Math.min(...inputs) };
      });
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 820, height: 1180 },
    ]) {
      const page = await open(viewport);
      await sample(page);
      await page.locator("#saveOptions > summary").click();
      if (viewport.width > 760) await page.locator("#posts .post button").first().click();
      const found = await sizes(page);
      assert.deepEqual(found.small, [], viewport.width + "px small text: " + found.small.join(" / "));
      assert(found.minInput >= 16, viewport.width + "px input font " + found.minInput);
      await page.context().close();
    }
    const desktop = await open({ width: 1280, height: 900 }, false);
    await sample(desktop);
    assert.deepEqual((await sizes(desktop)).small, []);
    assert(!(await desktop.locator("#filterToggle").isVisible()));
    assert(await desktop.locator("#sortOrder").isVisible());
    // 2026-12-18: 저장 버튼이 다섯 개(워드 추가)가 되어 버튼 줄이 제목 아래로 내려간다(첫 글 712px → 784px). 첫 화면 안에는 그대로 보인다.
    assert((await top(desktop, "#posts .post")) < 800);
    assert(await desktop.locator("#installApp").isVisible());
    assert.equal(await desktop.locator(".reset-btn:visible").count(), 1);
    await desktop.context().close();
    pass("font sizes: nothing under 12.5px on the result screen; touch inputs are 16px or larger; desktop layout unchanged");

    // 10) 휴대폰에서 글이 100개면 ‘수업 도구’가 목록 저 아래에 있다. 떠 있는 버튼 한 번으로 간다.
    const long = await open({ width: 390, height: 844 });
    const jump = long.locator("#toolsJump");
    assert(!(await jump.isVisible()), "no jump button on the start screen");
    await long.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await long.locator("#resultScreen").waitFor({ state: "visible" });
    await long.waitForFunction(() => document.querySelectorAll("#posts .post").length === 100);
    await jump.waitFor({ state: "visible" });
    const toolsTop = () =>
      long.evaluate(() => Math.round(document.getElementById("tools").getBoundingClientRect().top));
    const far = await toolsTop();
    assert(far > 844 * 10, "the tools are far below the list on a phone: " + far);
    const pill = await jump.boundingBox();
    assert(pill.height >= 48 && pill.x >= 0 && pill.x + pill.width <= 390 && pill.y + pill.height <= 844, JSON.stringify(pill));
    assert.equal(await overflow(long), 0);
    await jump.click();
    await long.waitForFunction(() => {
      const y = document.getElementById("tools").getBoundingClientRect().top;
      return y > 40 && y < 200;
    });
    assert.equal(await long.evaluate(() => document.activeElement.id), "tools");
    await jump.waitFor({ state: "hidden" });
    assert(await long.locator("#boardsDrawer > summary").isVisible());
    // 도구 안쪽(묶음 제목이 화면 위로 지나간 곳)에서도, 맨 위에서 한 번에 건너뛰어 와도 버튼은 나오지 않는다.
    await long.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await jump.waitFor({ state: "visible" });
    await long.evaluate(() => {
      document.getElementById("folioDrawer").open = true;
    });
    await long.waitForFunction(() => document.getElementById("folioList").children.length > 0);
    await long.evaluate(() => document.getElementById("folioList").scrollIntoView({ block: "start", behavior: "instant" }));
    await jump.waitFor({ state: "hidden" });
    assert((await toolsTop()) < 0);
    await long.evaluate(() => {
      document.getElementById("folioDrawer").open = false;
    });
    await jump.click({ trial: true, timeout: 500 }).then(
      () => assert.fail("the button must stay away inside the tools"),
      () => {},
    );
    await long.evaluate(() => document.getElementById("tools").scrollIntoView({ block: "start", behavior: "instant" }));
    // 제목 단계는 건너뛰지 않는다(H1 → H2 → H3). 화면 낭독기가 제목으로 훑을 때 길을 잃지 않게.
    const levels = await long.evaluate(() =>
      [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")]
        .filter((n) => n.getClientRects().length)
        .map((n) => Number(n.tagName[1])),
    );
    assert.equal(levels[0], 1);
    assert(levels.includes(2) && levels.includes(3), levels.join(""));
    levels.forEach((level, i) => assert(i === 0 || level - levels[i - 1] <= 1, "heading level skipped: " + levels.join("")));
    const back = await long.locator("#toolsBack").boundingBox();
    assert(back.height >= 44, "back link touch height " + back.height);
    await long.locator("#toolsBack").click();
    await long.waitForFunction(() => {
      const y = document.getElementById("materials").getBoundingClientRect().top;
      return y > 40 && y < 200;
    });
    assert.equal(await long.evaluate(() => document.activeElement.id), "materialsTitle");
    await jump.waitFor({ state: "visible" });
    // 글 상세가 화면을 덮는 동안에는 버튼을 치우고, 닫으면 돌아온다.
    await long.locator("#posts .post button").first().click();
    assert(!(await jump.isVisible()));
    await long.locator("#detail .detail-back").click();
    assert(await jump.isVisible());
    // 인쇄물에는 나오지 않는다.
    await long.emulateMedia({ media: "print" });
    assert(!(await jump.isVisible()));
    await long.emulateMedia({ media: "screen" });
    long.once("dialog", (dialog) => dialog.accept());
    await long.locator("#resetProjectBtn").click();
    await long.locator("#startScreen").waitFor({ state: "visible" });
    assert(!(await jump.isVisible()), "the button leaves with the board");
    await long.context().close();
    // PC에서는 글을 골라도(상세가 옆에 열림) 버튼이 남아 있다.
    const wide = await open({ width: 1280, height: 900 }, false);
    await sample(wide);
    await wide.locator("#toolsJump").waitFor({ state: "visible" });
    await wide.locator("#posts .post button").nth(1).click();
    await wide.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    assert(await wide.evaluate(() => document.body.classList.contains("detail-open")));
    await wide.locator("#toolsJump").waitFor({ state: "visible" });
    await wide.locator("#tools").scrollIntoViewIfNeeded();
    await wide.locator("#toolsJump").waitFor({ state: "hidden" });
    await wide.context().close();
    pass(`phone with 100 posts: one tap on the floating button reaches the tools (heading was ${far}px down), back link returns, hidden over the detail and in print; heading levels are not skipped`);

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
    pass("zero page errors and zero external requests");

    console.log(`\n${checks.length} checks passed (fictional data, local origin, emulated touch)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
