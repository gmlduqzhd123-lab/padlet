// Developer-only regression checks (2026-12-18): phone and tablet layout of the result screen.
// One collapsed "표시·저장 옵션" menu, one-row number cards, phone filter toggle,
// tablet list+detail side by side, readable font sizes.
// 2026-12-24: the floating tools button on phones (what it covers, where the way back lands), reduced motion,
// keyboard focus in the wide layout, Escape with the picture viewer, the roster table on phones, tablet filter boxes,
// how often the combined documents are rebuilt, and what a busy lock and a reset leave behind.
// Fictional data only. Local temporary HTTP origin and headless Chromium with emulated touch;
// this is NOT a real phone or tablet.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const { chromium, launchOptions, asciiCopy, tmp } = require("./helpers.cjs");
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
  // 가상 게시물 100편을 올리고 목록이 다 그려질 때까지 기다린다.
  const load100 = async (page) => {
    await page.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await page.locator("#resultScreen").waitFor({ state: "visible" });
    await page.waitForFunction(
      () => document.querySelectorAll("#posts .post").length === 100 && !document.body.classList.contains("is-busy"),
    );
  };
  const scrollNow = (page, y) =>
    page.evaluate(async (top) => {
      scrollTo({ top, behavior: "instant" });
      // 떠 있는 버튼은 그리기 한 번 뒤에 다시 정해진다.
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, y);
  // 손가락이 닿는지 보는 방법: 요소 위에 점을 촘촘히 찍고 그 자리의 맨 위 요소가 무엇인지 묻는다(elementFromPoint).
  // from~to는 요소 너비 가운데 볼 구간(0~1). 요소나 그 안쪽이 아닌 것이 잡힌 점을 ‘무엇이 가렸는지’와 함께 돌려준다.
  // 둥근 모서리 바깥의 점은 요소를 감싼 부모(검색 칸의 label 등)가 잡히는데, 그것은 가린 것이 아니다.
  const hitTest = `(el, from = 0, to = 1) => {
    const r = el.getBoundingClientRect();
    const blocked = [];
    for (let i = 0; i <= 8; i++)
      for (let j = 0; j <= 4; j++) {
        const x = r.left + 2 + (r.width - 4) * (from + ((to - from) * i) / 8);
        const y = r.top + 2 + ((r.height - 4) * j) / 4;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        const top = document.elementFromPoint(x, y);
        if (top !== el && !el.contains(top) && !(top && top.contains(el))) blocked.push((top && (top.id || top.className || top.tagName)) + "@" + Math.round(x) + "," + Math.round(y));
      }
    return blocked;
  }`;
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
    // 2026-12-24: 올린 직후에는 버튼 자리에 검색·‘전체 선택/해제’가 있으므로 버튼을 띄우지 않는다(아래 11번).
    // 글 목록이 그 자리까지 올라오면 나타난다.
    const toolsTop = () =>
      long.evaluate(() => Math.round(document.getElementById("tools").getBoundingClientRect().top));
    const far = await toolsTop();
    await scrollNow(long, 600);
    await jump.waitFor({ state: "visible" });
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
    await long.evaluate(() => scrollTo({ top: 600, behavior: "instant" }));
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

    // 11) 시작 화면: 카드 제목만 큰 글씨다. 설명 문단 안의 강조(‘여러 보드’, ‘작업 이어하기 파일’)는 문장 속에 그대로 있다.
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1366, height: 900 },
    ]) {
      const start = await open(viewport, viewport.width < 1000);
      await start.evaluate(() => document.fonts.ready);
      const found = await start.evaluate(() => {
        const p = document.querySelector("#dropZone .upload-step-body p");
        const size = getComputedStyle(p).fontSize;
        // 강조 글이 몇 줄에 걸치는지는 보지 않는다. 문장 속 글자라 글꼴 폭에 따라 줄 끝에서 자연스럽게 넘어갈 수 있다
        // (390px에서 글꼴만 고정폭으로 바꿔도 두 줄에 걸친다). 문단이 조각나지 않았는지는 아래 innerText 검사가 본다.
        return {
          inline: [...p.querySelectorAll("strong")].map((n) => [
            n.textContent,
            getComputedStyle(n).display,
            getComputedStyle(n).fontSize === size,
          ]),
          paragraph: p.innerText,
          titles: [...document.querySelectorAll(".upload-step-body > strong")].map((n) => [
            getComputedStyle(n).display,
            parseFloat(getComputedStyle(n).fontSize) > parseFloat(size),
          ]),
          hero: document.querySelector(".start-hero-body p").innerText,
        };
      });
      const label = viewport.width + "px";
      assert.deepEqual(
        found.inline,
        [
          ["여러 보드", "inline", true],
          ["작업 이어하기 파일", "inline", true],
        ],
        label + " " + JSON.stringify(found.inline),
      );
      assert(!found.paragraph.includes("\n"), label + " paragraph is broken into pieces: " + JSON.stringify(found.paragraph));
      assert.match(found.paragraph, /여러 보드를 한 번에 합치려면.*작업 이어하기 파일\(\.json\)을 올리면/, label);
      assert(found.titles.length >= 2, label);
      for (const title of found.titles) assert.deepEqual(title, ["block", true], label + " card title");
      // 줄바꿈(br)이 숨는 좁은 화면에서도 낱말 사이가 붙지 않는다.
      assert(!found.hero.includes("문서와정리된"), label + " " + found.hero);
      assert.match(found.hero, /읽기 좋은 문서와\s+정리된 폴더/, label);
      await start.context().close();
    }
    pass("start screen 390/1366px: emphasis inside the upload paragraph stays inline at body size; only card titles are large; ‘문서와 정리된’ keeps its space");

    // 12) 휴대폰의 떠 있는 ‘수업 도구’ 버튼은 목록 위 조작부와 글 제목·체크 칸을 가리지 않는다.
    const tap = await open({ width: 390, height: 844 });
    await load100(tap);
    const pillState = () =>
      tap.evaluate(() => {
        const j = document.getElementById("toolsJump");
        const r = j.getBoundingClientRect();
        return { hidden: j.hidden, left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
      });
    // (가) 올린 직후(scrollY 0): 검색·전체 선택·전체 해제가 화면 아래쪽에 있다. 셋 다 어디를 눌러도 눌린다.
    assert.equal(await tap.evaluate(() => scrollY), 0);
    const topControls = await tap.evaluate((source) => {
      const hit = eval(source);
      return ["search", "selectAll", "selectNone"].map((id) => {
        const el = document.getElementById(id);
        const r = el.getBoundingClientRect();
        return { id, inView: r.top >= 0 && r.bottom <= innerHeight && r.width > 40, blocked: hit(el) };
      });
    }, hitTest);
    for (const c of topControls) {
      assert(c.inView, c.id + " should be on the first screen of a 390x844 phone");
      assert.deepEqual(c.blocked, [], c.id + " is covered right after import: " + c.blocked.join(" "));
    }
    // (나) 목록 중간: 버튼은 오른쪽 아래 구석에 작게 있고, 화면에 보이는 모든 글의 체크 칸과 제목 버튼 왼쪽 60%가 눌린다.
    let rowsSeen = 0,
      rowsBesidePill = 0;
    for (let y = 1500; y < 1500 + 37 * 12; y += 37) {
      await scrollNow(tap, y);
      const pill = await pillState();
      assert.equal(pill.hidden, false, "the button is shown in the middle of the list (scrollY " + y + ")");
      assert(pill.height >= 48, "touch height " + pill.height);
      assert(pill.left >= 390 / 2 && pill.right <= 390 && pill.bottom <= 844, "bottom-right corner: " + JSON.stringify(pill));
      const rows = await tap.evaluate(
        ([source, band]) => {
          const hit = eval(source);
          const out = [];
          for (const post of document.querySelectorAll("#posts .post")) {
            const box = post.querySelector("input[type=checkbox]"),
              title = post.querySelector(":scope > button");
            const t = title.getBoundingClientRect(),
              b = box.getBoundingClientRect();
            if (Math.max(t.bottom, b.bottom) <= 0 || Math.min(t.top, b.top) >= innerHeight) continue;
            // 맨 위 고정 막대 밑에 들어간 부분은 원래 스크롤로 꺼내 누르는 곳이다. 여기서는 떠 있는 버튼이 가린 점만 센다.
            const byPill = (list) => list.filter((x) => x.startsWith("toolsJump@"));
            out.push({
              title: title.textContent,
              beside: t.bottom > band.top && t.top < band.bottom,
              blocked: [...byPill(hit(box)), ...byPill(hit(title, 0, 0.6))],
            });
          }
          return out;
        },
        [hitTest, { top: pill.top, bottom: pill.bottom }],
      );
      assert(rows.length >= 3, "posts on screen: " + rows.length);
      for (const row of rows)
        assert.deepEqual(row.blocked, [], `‘${row.title}’ is covered by the floating button at scrollY ${y}: ${row.blocked.join(" ")}`);
      rowsSeen += rows.length;
      rowsBesidePill += rows.filter((r) => r.beside).length;
    }
    assert(rowsBesidePill >= 6, "the check must include title buttons level with the floating button: " + rowsBesidePill);
    // (다) 목록 끝: 마지막 글도 가려지지 않고, ‘수업 도구’가 화면에 들어오면 버튼이 사라져 그 아래는 아무것도 덮지 않는다.
    const lastTop = await tap.evaluate(() => {
      const last = [...document.querySelectorAll("#posts .post")].pop();
      return Math.round(last.getBoundingClientRect().bottom + scrollY - innerHeight);
    });
    for (const y of [lastTop - 40, lastTop, lastTop + 30, lastTop + 60, lastTop + 120]) {
      await scrollNow(tap, y);
      const end = await tap.evaluate((source) => {
        const hit = eval(source);
        const last = [...document.querySelectorAll("#posts .post")].pop();
        const byPill = (list) => list.filter((x) => x.startsWith("toolsJump@"));
        return {
          blocked: [...byPill(hit(last.querySelector("input"))), ...byPill(hit(last.querySelector(":scope > button"), 0, 0.6))],
          toolsOnScreen: document.getElementById("tools").getBoundingClientRect().top < innerHeight,
          hidden: document.getElementById("toolsJump").hidden,
        };
      }, hitTest);
      assert.deepEqual(end.blocked, [], "last post covered at scrollY " + y);
      if (end.toolsOnScreen) assert.equal(end.hidden, true, "the button leaves once the tools are on screen (scrollY " + y + ")");
    }
    pass(`phone: right after import the search box and ‘전체 선택/전체 해제’ are fully tappable; mid-list the bottom-right button (48px high) covers no checkbox and no left 60% of a title (${rowsSeen} rows probed, ${rowsBesidePill} level with it); the last post stays reachable`);

    // 12-2) 글이 200편을 넘으면 목록 끝에 ‘다음 N개 더 보기’ 버튼이 있다. 그 버튼이 화면 아래에 걸리는 동안
    //       떠 있는 ‘수업 도구’ 버튼이 그 오른쪽(‘남은 글 N개’)을 덮지 않고, 어디를 눌러도 글이 더 보인다.
    const manyRows = ["제목,본문,작성자", ...Array.from({ length: 260 }, (_, i) => `가상 글 ${i + 1},가상 본문 ${i + 1},가상학생${(i % 20) + 1}`)];
    for (const width of [390, 320]) {
      const many = await open({ width, height: width === 390 ? 844 : 640 });
      await many.locator("#dataFile").setInputFiles({ name: "many.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + manyRows.join("\n")) });
      await many.locator("#resultScreen").waitFor({ state: "visible" });
      await many.waitForFunction(() => document.querySelectorAll("#posts .post").length === 200);
      const moreAt = await many.evaluate(() => {
        const r = document.querySelector("#posts .list-more").getBoundingClientRect();
        return { top: Math.round(r.top + scrollY), height: Math.round(r.height), text: document.querySelector("#posts .list-more").textContent };
      });
      assert.equal(moreAt.text, "다음 60개 더 보기 (남은 글 60개)");
      const view = many.viewportSize().height;
      let overlapped = 0,
        shownNear = 0;
      // ‘더 보기’ 버튼이 화면 맨 아래에서 올라오기 시작할 때부터 화면 가운데쯤 올 때까지 12px씩.
      for (let y = moreAt.top - view - 60; y <= moreAt.top - view + 260; y += 12) {
        await scrollNow(many, y);
        const at = await many.evaluate((source) => {
          const hit = eval(source);
          const more = document.querySelector("#posts .list-more"),
            jump = document.getElementById("toolsJump");
          const m = more.getBoundingClientRect();
          // 버튼이 떠 있었다면 차지했을 자리(숨겨져 있으면 잠깐 꺼내 잰다).
          const was = jump.hidden;
          jump.hidden = false;
          const j = jump.getBoundingClientRect();
          jump.hidden = was;
          const onScreen = m.top < innerHeight && m.bottom > 0;
          return {
            hidden: was,
            onScreen,
            wouldCover: onScreen && m.bottom > j.top && m.top < j.bottom && m.right > j.left && m.left < j.right,
            blocked: onScreen && m.bottom <= innerHeight ? hit(more, 0, 1).filter((x) => x.startsWith("toolsJump@")) : [],
            toolsOnScreen: document.getElementById("tools").getBoundingClientRect().top < innerHeight,
          };
        }, hitTest);
        assert.deepEqual(at.blocked, [], `${width}px ‘더 보기’ is covered by the floating button at scrollY ${y}`);
        if (at.wouldCover) {
          overlapped++;
          assert.equal(at.hidden, true, `${width}px the floating button must step aside while it would cover ‘더 보기’ (scrollY ${y})`);
        } else if (!at.toolsOnScreen) {
          shownNear++;
          assert.equal(at.hidden, false, `${width}px the floating button is shown when it covers nothing (scrollY ${y})`);
        }
      }
      assert(overlapped >= 3 && shownNear >= 2, `${width}px probed positions: ${overlapped} overlapping, ${shownNear} clear`);
      // 가려지던 오른쪽 끝을 눌러도 글이 더 보인다.
      await scrollNow(many, moreAt.top - view + 30);
      const moreBox = await many.locator("#posts .list-more").boundingBox();
      await many.mouse.click(moreBox.x + moreBox.width - 8, moreBox.y + moreBox.height / 2);
      await many.waitForFunction(() => document.querySelectorAll("#posts .post").length === 260);
      assert.equal(await many.locator("#posts .list-more").count(), 0);
      await many.context().close();
    }
    pass("phone 390/320px with 260 posts: the floating ‘수업 도구’ button steps aside while it would cover ‘다음 60개 더 보기 (남은 글 60개)’; tapping the right end of that button shows the remaining posts");

    // 13) 건너뛰기는 기다리지 않고 바로 가고, ‘↑ 글 목록으로’는 건너뛰기 전에 보던 자리로 돌아온다.
    await scrollNow(tap, 2222);
    const jumped = await tap.evaluate(() => {
      document.getElementById("toolsJump").click();
      // 누른 바로 그 순간(같은 작업 안)에 이미 도착해 있어야 한다. 부드러운 스크롤이면 아직 출발점 근처다.
      return {
        tools: Math.round(document.getElementById("tools").getBoundingClientRect().top),
        y: Math.round(scrollY),
        focus: document.activeElement.id,
      };
    });
    assert(jumped.tools > 40 && jumped.tools < 200, "the jump must be instant: tools heading at " + jumped.tools);
    assert(jumped.y > 844 * 10, "far below: " + jumped.y);
    assert.equal(jumped.focus, "tools");
    const returned = await tap.evaluate(() => {
      document.getElementById("toolsBack").click();
      const a = document.activeElement,
        r = a.getBoundingClientRect();
      return {
        y: Math.round(scrollY),
        inList: !!a.closest("#posts .post") && a.tagName === "BUTTON",
        visible: r.top >= 0 && r.bottom <= innerHeight,
        focus: a.textContent,
      };
    });
    assert(Math.abs(returned.y - 2222) <= 2, "back to where the user was (2222), not the list top: " + returned.y);
    assert(returned.inList && returned.visible, "focus lands on a post title that is on screen: " + JSON.stringify(returned));
    // 버튼으로 건너온 것이 아니면(직접 내려왔으면) 예전처럼 목록 맨 위로 간다.
    await tap.evaluate(() => document.getElementById("tools").scrollIntoView({ block: "start", behavior: "instant" }));
    const plain = await tap.evaluate(() => {
      document.getElementById("toolsBack").click();
      return [Math.round(document.getElementById("materials").getBoundingClientRect().top), document.activeElement.id];
    });
    assert(plain[0] > 40 && plain[0] < 200, "list top: " + plain[0]);
    assert.equal(plain[1], "materialsTitle");
    // 멀리(화면 두 장 넘게) 내려가 있을 때 로고로 맨 위에 가는 것도 기다리지 않는다.
    // 맨 위(0, 0)로 가는 길은 크롬이 스타일을 다시 계산하지 않아, 잠깐 끈 부드러운 스크롤이 그대로 쓰이던 자리다.
    await scrollNow(tap, 5000);
    const logo = await tap.evaluate(() => {
      const from = Math.round(scrollY);
      document.getElementById("brandHomeLink").click();
      return [from, Math.round(scrollY)];
    });
    assert.deepEqual(logo, [5000, 0], "the logo goes to the top at once from far away");
    await tap.context().close();
    // 기억한 자리는 목록이 그대로일 때만 쓴다. 가상 학생 100명이 한 편씩 쓴 보드로 본다.
    const syllables = "가나다라마바사아자차";
    const writers = Array.from({ length: 100 }, (_, i) => "김" + syllables[Math.floor(i / 10)] + syllables[i % 10]);
    const oneEach = path.join(tmp, "layout-one-post-each.csv");
    fs.writeFileSync(
      oneEach,
      "\ufeff" + ['"제목","본문","섹션","작성자","작성일"', ...writers.map((w, i) => `"가상 글 ${i}","가상 본문 ${i}","${(i % 4) + 1}모둠","${w}","2026-11-0${(i % 9) + 1}"`)].join("\n") + "\n",
    );
    const away = await open({ width: 390, height: 844 });
    await away.locator("#dataFile").setInputFiles(oneEach);
    await away.locator("#resultScreen").waitFor({ state: "visible" });
    await away.waitForFunction(() => document.querySelectorAll("#posts .post").length === 100 && !document.body.classList.contains("is-busy"));
    // (가) 목록은 그대로인데 목록 위쪽의 높이만 달라진 경우(옵션 메뉴가 펼쳐지거나 접힘): 화면 좌표가 아니라 보던 글이 같은 자리로 돌아온다.
    await scrollNow(away, 2222);
    const firstSeen = () =>
      away.evaluate(() => {
        for (const b of document.querySelectorAll("#posts .post > button")) {
          const r = b.getBoundingClientRect();
          if (r.top >= 100) return { title: b.textContent, top: Math.round(r.top), y: Math.round(scrollY) };
        }
        return null;
      });
    const left = await firstSeen();
    await away.evaluate(() => {
      document.getElementById("toolsJump").click();
      // 이 파일은 연결하지 못한 열이 있어 옵션 메뉴가 펼쳐진 채 시작할 수 있다. 어느 쪽이든 반대로 뒤집는다.
      const options = document.getElementById("saveOptions");
      options.open = !options.open;
    });
    const shifted = await away.evaluate(async (title) => {
      document.getElementById("toolsBack").click();
      const b = [...document.querySelectorAll("#posts .post > button")].find((x) => x.textContent === title);
      return { top: Math.round(b.getBoundingClientRect().top), y: Math.round(scrollY), focusInList: !!document.activeElement.closest("#posts .post") };
    }, left.title);
    assert(Math.abs(shifted.y - left.y) > 40, "the options menu moved the list: " + JSON.stringify([left, shifted]));
    assert(Math.abs(shifted.top - left.top) <= 2, `‘${left.title}’ comes back to where it was (${left.top}px), not to the old scrollY: ` + shifted.top);
    assert(shifted.focusInList);
    // (나) 건너뛴 뒤 ‘글 보기’로 글이 한 편만 남은 경우: 목록이 달라졌으니 옛 자리로 가지 않고 목록 맨 위로 간다.
    // 글이 한 편이면 목록 맨 위에 서도 ‘수업 도구’ 제목이 화면 안에 있어, 스스로 목록으로 돌아왔다는 판단(버튼이 다시 뜸)이 서지 않는다.
    await scrollNow(away, 2222);
    await away.evaluate(() => document.getElementById("toolsJump").click());
    await away.locator("#rosterDrawer > summary").click();
    await away.locator("#rosterNames").fill(writers.join("\n"));
    await away.locator("#rosterCheck").click();
    await away.locator("#rosterRows .roster-view").first().click();
    await away.waitForFunction(() => document.querySelectorAll("#posts .post").length === 1);
    const short = await away.evaluate(async () => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return {
        toolsOnScreen: document.getElementById("tools").getBoundingClientRect().top < innerHeight,
        listTop: Math.round(document.getElementById("materials").getBoundingClientRect().top),
      };
    });
    assert(short.toolsOnScreen, "with one post the tools heading shares the screen with the list top");
    // 손으로 ‘수업 도구’까지 내려가 ‘↑ 글 목록으로’를 누른다.
    await away.evaluate(async () => {
      scrollTo({ top: scrollY + document.getElementById("toolsBack").getBoundingClientRect().top - 200, behavior: "instant" });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
    const afterFilter = await away.evaluate(() => {
      const before = Math.round(scrollY);
      document.getElementById("toolsBack").click();
      const list = document.getElementById("posts").getBoundingClientRect();
      return {
        moved: Math.round(scrollY) - before,
        listTop: Math.round(document.getElementById("materials").getBoundingClientRect().top),
        postOnScreen: list.top < innerHeight && list.bottom > 0,
        focus: document.activeElement.id,
      };
    });
    assert(afterFilter.moved < 0, "it goes up to the list, not down to the old place: " + JSON.stringify(afterFilter));
    assert.equal(afterFilter.listTop, short.listTop, "list top, as right after ‘글 보기’: " + JSON.stringify(afterFilter));
    assert(afterFilter.postOnScreen, "the one post is on screen");
    assert.equal(afterFilter.focus, "materialsTitle");
    await away.context().close();
    pass(`tools jump is instant (no smooth scroll over ${jumped.y}px; the logo from far away too) and ‘↑ 글 목록으로’ returns to the place left (scrollY 2222, focus on ‘${returned.focus}’), follows the post when the page above the list changed height, and goes to the list top without a jump or when the list changed meanwhile (‘글 보기’ left one post)`);

    // 14) 태블릿·PC의 세로로 긴 화면: 올린 직후(스크롤 전)에도 버튼이 바로 보인다. 목록이 그려진 뒤의 위치로 정하기 때문이다.
    for (const viewport of [
      { width: 820, height: 1180 },
      { width: 1366, height: 1200 },
    ]) {
      const tall = await open(viewport, viewport.width < 1000);
      await load100(tall);
      const now = await tall.evaluate(() => ({
        hidden: document.getElementById("toolsJump").hidden,
        y: scrollY,
        toolsBelow: document.getElementById("tools").getBoundingClientRect().top >= innerHeight,
      }));
      assert.deepEqual(now, { hidden: false, y: 0, toolsBelow: true }, viewport.width + "x" + viewport.height);
      assert(await tall.locator("#toolsJump").isVisible());
      // 여기서 건너갔다 돌아오면 맨 위(scrollY 0)로 온다. 이 길도 흘러가지 않고 바로 도착한다.
      const round = await tall.evaluate(() => {
        document.getElementById("toolsJump").click();
        const there = Math.round(scrollY);
        document.getElementById("toolsBack").click();
        return { there, back: Math.round(scrollY) };
      });
      assert(round.there > 100, viewport.width + "px the jump went down: " + round.there);
      assert.equal(round.back, 0, viewport.width + "px back at the very top at once");
      await tall.context().close();
    }
    pass("tall tablet (820x1180) and desktop (1366x1200): the tools button is there right after import, before any scrolling; the way back to the very top is instant");

    // 15) ‘동작 줄이기’를 켠 기기: 부드러운 스크롤과 전환 효과를 쓰지 않는다.
    const calm = await open({ width: 1366, height: 900 }, false);
    await calm.emulateMedia({ reducedMotion: "reduce" });
    await sample(calm);
    const motion = await calm.evaluate(async () => {
      const seconds = (v) => Math.max(...v.split(",").map((x) => parseFloat(x) * (x.trim().endsWith("ms") ? 0.001 : 1)));
      const out = {
        reduce: matchMedia("(prefers-reduced-motion: reduce)").matches,
        scroll: getComputedStyle(document.documentElement).scrollBehavior,
        transition: seconds(getComputedStyle(document.querySelector("#posts .post")).transitionDuration),
      };
      scrollTo({ top: 300, behavior: "instant" });
      out.from = Math.round(scrollY);
      // 가까운 거리도 흘려 보내지 않고 바로 맨 위로 간다(로고를 누르면 맨 위로).
      document.getElementById("brandHomeLink").click();
      out.afterLogo = Math.round(scrollY);
      return out;
    });
    assert.equal(motion.reduce, true);
    assert.equal(motion.scroll, "auto");
    assert(motion.transition <= 0.001, "transitions are effectively off: " + motion.transition + "s");
    assert.equal(motion.from, 300);
    assert.equal(motion.afterLogo, 0, "no smooth scrolling with reduced motion");
    await calm.context().close();
    pass("prefers-reduced-motion: scroll-behavior auto, transitions off, going to the top is immediate");

    // 16) 넓은 화면에서 키보드로 글을 열면 포커스가 상세로 간다(뒤의 글 97편을 Tab으로 지나지 않는다).
    //     Escape나 ‘← 목록으로’는 열었던 글의 제목 버튼으로 되돌린다. 마우스로 누르면 화면이 움직이지 않는다.
    for (const viewport of [
      { width: 1366, height: 900 },
      { width: 820, height: 1180 },
    ]) {
      const keys = await open(viewport, false);
      const asked = [];
      keys.on("dialog", (dialog) => {
        asked.push(dialog.message());
        dialog.dismiss();
      });
      await load100(keys);
      const label = viewport.width + "px";
      const focus = () =>
        keys.evaluate(() => {
          const a = document.activeElement;
          return { id: a.id, cls: a.className, text: a.textContent.slice(0, 30), label: a.getAttribute("aria-label"), inDetail: !!a.closest("#detail"), inPosts: !!a.closest("#posts") };
        });
      await keys.locator("#posts .post > button").nth(2).focus();
      await keys.keyboard.press("Enter");
      let at = await focus();
      assert.deepEqual([at.id, at.label], ["detail", "글 상세: 가상 게시물 2"], label + " focus moves to the detail");
      assert.match(await text(keys, "detail"), /가상 본문 2/);
      // 상세의 첫 조작부까지 Tab 한 번. 그 자리에 열었던 글로 돌아가는 버튼이 보인다.
      await keys.keyboard.press("Tab");
      at = await focus();
      assert(at.inDetail && /detail-back/.test(at.cls), label + " first Tab: " + JSON.stringify(at));
      const backBox = await keys.locator("#detail .detail-back").boundingBox();
      // 마우스 화면의 작은 버튼 높이(36px)다. 손가락 화면에서는 44px 규칙이 따로 적용된다(tests/safe.cjs).
      assert(backBox && backBox.height >= 36 && backBox.width > 60, label + " back control is visible for keyboard use: " + JSON.stringify(backBox));
      await keys.keyboard.press("Enter");
      at = await focus();
      assert(at.inPosts && at.text === "가상 게시물 2", label + " back control returns to the post: " + JSON.stringify(at));
      assert.match(await text(keys, "detail"), /가상 본문 2/, label + " the detail stays beside the list");
      // Escape도 같은 곳으로 돌아간다.
      await keys.keyboard.press("Enter");
      await keys.keyboard.press("Tab");
      await keys.keyboard.press("Tab");
      at = await focus();
      assert(at.inDetail && /view-pill/.test(at.cls), label + " second Tab reaches the view buttons: " + JSON.stringify(at));
      await keys.keyboard.press("Escape");
      at = await focus();
      assert(at.inPosts && at.text === "가상 게시물 2", label + " Escape returns to the post: " + JSON.stringify(at));
      // 고치던 글이 있어도 Escape는 포커스만 옮긴다. 묻지도 지우지도 않는다.
      await keys.keyboard.press("Enter");
      await keys.locator("#detail .edit-pill").focus();
      await keys.keyboard.press("Enter");
      await keys.keyboard.type(" 가상으로 고친 줄");
      await keys.keyboard.press("Escape");
      at = await focus();
      assert(at.inPosts && at.text === "가상 게시물 2", label + " Escape while editing: " + JSON.stringify(at));
      assert.match(await keys.locator("#detail .organized-editor textarea").inputValue(), /가상으로 고친 줄/, label);
      assert.deepEqual(asked, [], label + " no question asked");
      await keys.locator("#detail .organized-editor .secondary").first().click();
      // 마우스: 포커스는 상세로 가지만 창과 목록은 그 자리에 있고, 돌아가기 버튼은 보이지 않는다.
      const fifth = keys.locator("#posts .post > button").nth(4);
      await fifth.scrollIntoViewIfNeeded();
      const where = () => keys.evaluate(() => [Math.round(scrollY), Math.round(document.getElementById("posts").scrollTop)]);
      const before = await where();
      await fifth.click();
      assert.deepEqual(await where(), before, label + " a mouse click must not scroll the page or the list");
      at = await focus();
      assert.equal(at.id, "detail", label);
      assert.match(await text(keys, "detail"), /가상 본문 4/);
      assert(!(await keys.locator("#detail .detail-back").isVisible()), label + " no back button after a mouse click");
      await keys.context().close();
    }
    pass("wide layout 1366/820px: Enter on a post moves focus to the detail (1 Tab to its first control, was 195); the back control and Escape return to the post title, also while editing; a mouse click scrolls nothing");

    // 17) 휴대폰: 그림 크게 보기가 열려 있을 때 Escape는 그 창만 닫는다. 글 상세는 그대로이고 포커스는 썸네일로 돌아온다.
    const viewer = await open({ width: 390, height: 844 });
    await sample(viewer);
    const withPicture = await viewer.evaluate(() =>
      [...document.querySelectorAll("#posts .post")].findIndex((n) => /첨부 \d+개/.test(n.textContent)),
    );
    await viewer.locator("#posts .post > button").nth(withPicture).click();
    await viewer.locator("#detail .attach-thumb-btn").first().focus();
    await viewer.keyboard.press("Enter");
    assert.equal(await viewer.evaluate(() => document.getElementById("imageDialog").open), true);
    await viewer.keyboard.press("Escape");
    await viewer.waitForFunction(() => !document.getElementById("imageDialog").open);
    assert.deepEqual(
      await viewer.evaluate(() => [
        document.body.classList.contains("detail-open"),
        document.activeElement.className,
        document.querySelector("#detail .detail-back").getClientRects().length > 0,
      ]),
      [true, "attach-thumb-btn", true],
      "Escape must close only the picture viewer",
    );
    // 한 번 더 누르면 예전처럼 상세가 닫히고 열었던 글로 돌아간다.
    await viewer.keyboard.press("Escape");
    assert.deepEqual(
      await viewer.evaluate(() => [document.body.classList.contains("detail-open"), !!document.activeElement.closest("#posts .post")]),
      [false, true],
    );
    await viewer.context().close();
    pass("phone: Escape with the picture viewer open closes only the viewer (detail stays, focus back on the thumbnail); the next Escape closes the detail");

    // 18) 휴대폰 제출 현황 표: 네 글자 넘는 이름도 이름 중간에서 끊기지 않고 ‘글 보기’는 한 줄이다.
    // 320px는 가장 좁은 휴대폰이다. 다섯 자까지는 어느 너비에서도 한 줄이고, 표가 옆으로 넘치지 않는다.
    const names = ["김하늘", "이바다", "박산", "남궁하늘빛", "최별", "선우은별", "박서준"];
    for (const width of [320, 360, 390]) {
      const roster = await open({ width, height: 844 });
      await roster.locator("#dataFile").setInputFiles(fixture("가상명단대조.csv"));
      await roster.locator("#resultScreen").waitFor({ state: "visible" });
      await roster.locator("#rosterDrawer > summary").click();
      await roster.locator("#rosterNames").fill(names.join("\n"));
      await roster.locator("#rosterCheck").click();
      await roster.waitForFunction((n) => document.querySelectorAll("#rosterRows tr").length === n, names.length);
      const table = await roster.evaluate(() => {
        const lines = (n) => {
          const range = document.createRange();
          range.selectNodeContents(n);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        };
        const wrap = document.querySelector(".roster-table-wrap");
        return {
          names: [...document.querySelectorAll("#rosterRows th")].map((n) => [n.textContent, lines(n)]),
          views: [...document.querySelectorAll("#rosterRows .roster-view")].map((n) => [n.textContent, lines(n), Math.round(n.getBoundingClientRect().height)]),
          sideways: wrap.scrollWidth - wrap.clientWidth,
          page: document.documentElement.scrollWidth - innerWidth,
        };
      });
      assert.deepEqual(table.names, names.map((n) => [n, 1]), width + "px names on one line each");
      assert(table.views.length >= 2, width + "px rows with a view button");
      for (const view of table.views) {
        assert.deepEqual(view.slice(0, 2), ["글 보기", 1], width + "px");
        assert(view[2] >= 44, width + "px view button touch height " + view[2]);
      }
      assert.equal(table.sideways, 0, width + "px the table fits without sideways scrolling");
      assert.equal(table.page, 0, width + "px overflow");
      // 더 긴 이름(여섯 자 이상, 번호 있는 명단)이 섞여도 이름 칸이 끝없이 넓어지지 않는다:
      // 긴 이름만 줄을 바꾸고, 다섯 자 이름은 그대로 한 줄이며, ‘글 보기’는 화면 안에 다 보인다.
      // 번호가 학번(다섯·여섯 자리)이어도 같다. 번호 칸이 넓어진 만큼 표가 감싼 상자 밖으로 밀리지 않는다.
      const numbered = (numbers) => ["김하늘", "이바다", "박산", "남궁하늘빛", "제갈공명한솔", "제갈공명한솔빛나", "김 하늘 바다"].map((name, i) => `${numbers[i]} ${name}`);
      for (const long of [numbered([1, 2, 3, 14, 25, 26, 27]), numbered([10301, 10302, 10303, 10314, 10325, 10326, 10327]), numbered([203011, 203012, 203013, 203014, 203025, 203026, 203027])]) {
      await roster.locator("#rosterNames").fill(long.join("\n"));
      await roster.locator("#rosterCheck").click();
      await roster.waitForFunction((first) => document.querySelectorAll("#rosterRows tr").length === 7 && document.querySelector("#rosterRows td").textContent === first, long[0].split(" ")[0]);
      const tight = await roster.evaluate(() => {
        const lines = (n) => {
          const range = document.createRange();
          range.selectNodeContents(n);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        };
        const wrap = document.querySelector(".roster-table-wrap"),
          edge = wrap.getBoundingClientRect();
        const row = (name) => [...document.querySelectorAll("#rosterRows tr")].find((tr) => tr.querySelector("th").textContent === name);
        return {
          numbers: [...document.querySelectorAll("#rosterRows tr > td:first-child")].map((n) => [n.textContent, lines(n)]),
          names: Object.fromEntries([...document.querySelectorAll("#rosterRows th")].map((n) => [n.textContent, lines(n)])),
          views: [...document.querySelectorAll("#rosterRows .roster-view")].map((n) => {
            const r = n.getBoundingClientRect();
            return { lines: lines(n), inside: r.left >= edge.left && r.right <= edge.right + 0.5, width: Math.round(r.width), height: Math.round(r.height) };
          }),
          sideways: wrap.scrollWidth - wrap.clientWidth,
          page: document.documentElement.scrollWidth - innerWidth,
          // ‘이바다’ 줄의 상태 칸에는 덧붙인 설명이 있다. 이름 칸에 밀려 여섯 줄(152px)로 눌리지 않아야 한다.
          noteRow: Math.round(row("이바다").getBoundingClientRect().height),
        };
      });
      const at = `${width}px (${long[0]} …)`;
      assert.deepEqual(tight.numbers, long.map((line) => [line.split(" ")[0], 1]), at + " numbers are read and stay on one line");
      for (const short of ["김하늘", "이바다", "박산", "남궁하늘빛"]) assert.equal(tight.names[short], 1, `${at} ‘${short}’ on one line beside longer names`);
      for (const longer of ["제갈공명한솔", "제갈공명한솔빛나", "김 하늘 바다"])
        assert(tight.names[longer] >= 1 && tight.names[longer] <= 2, `${at} ‘${longer}’ takes at most two lines: ` + tight.names[longer]);
      assert(tight.views.length >= 2, at + " rows with a view button");
      for (const view of tight.views) {
        assert.equal(view.lines, 1, at + " ‘글 보기’ on one line");
        assert(view.inside, at + " ‘글 보기’ fully inside the table box: " + JSON.stringify(view));
        assert(view.width >= 44 && view.height >= 44, at + " ‘글 보기’ touch size " + JSON.stringify(view));
      }
      assert.equal(tight.sideways, 0, at + " long names and numbers must not push the table sideways");
      assert.equal(tight.page, 0, at + " overflow with long names");
      // 번호가 한두 자리일 때는 설명이 붙은 줄이 넉 줄 안쪽이다. 학번이면 번호 칸만큼 상태 칸이 좁아져 한 줄쯤 더 길어질 수 있다.
      if (width >= 360) assert(tight.noteRow <= (long[0].startsWith("1 ") ? 110 : 135), at + " the status note is not squeezed into six lines: row " + tight.noteRow + "px");
      }
      await roster.context().close();
    }
    pass("phone 320/360/390px roster table: 4- and 5-letter names stay on one line (was ‘남궁하/늘빛’), longer names wrap instead of pushing ‘글 보기’ off the table, ‘글 보기’ stays on one line, no overflow — also with 5- and 6-digit student numbers");

    // 19) 태블릿: 섹션·유형·순서 선택 상자의 글자(‘📂 모든 섹션(모둠)’)가 잘리지 않는다.
    for (const viewport of [
      { width: 768, height: 1024 },
      { width: 820, height: 1180 },
      { width: 1024, height: 768 },
      { width: 1080, height: 810 },
    ]) {
      const tablet = await open(viewport);
      await sample(tablet);
      const boxes = await tablet.evaluate(() =>
        ["sectionFilter", "typeFilter", "sortOrder"].map((id) => {
          const s = document.getElementById(id),
            c = getComputedStyle(s);
          const probe = document.createElement("span");
          probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${c.font}`;
          probe.textContent = s.selectedOptions[0].textContent;
          document.body.append(probe);
          const need = probe.getBoundingClientRect().width;
          probe.remove();
          return { id, shown: s.selectedOptions[0].textContent, need: Math.ceil(need), room: Math.floor(s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)) };
        }),
      );
      assert.equal(boxes[0].shown, "📂 모든 섹션(모둠)");
      // 화살표 자리(약 20px)를 빼고도 글자가 다 들어가야 한다.
      for (const box of boxes)
        assert(box.need + 20 <= box.room, `${viewport.width}px ${box.id}: ‘${box.shown}’ needs ${box.need}px + arrow, has ${box.room}px`);
      assert.equal(await overflow(tablet), 0, viewport.width + "px overflow");
      await tablet.context().close();
    }
    pass("tablet 768/820/1024/1080px: the section, type and order boxes show their whole label (was clipped to ‘📂 모든 섹션(모’)");

    // 20) ‘모아보기’와 파일 미리 보기를 펼쳐 둔 동안: 검색·필터로는 문서를 다시 만들지 않고,
    //     체크를 잇달아 바꾸면 한 번만 다시 만든다. 복사하거나 문서를 누르는 순간에는 기다리지 않고 맞춘다.
    const docs = await open({ width: 1280, height: 900 }, false);
    await docs.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await load100(docs);
    await docs.locator("#organizeDrawer > summary").click();
    await docs.waitForFunction(() => document.getElementById("organized").textContent.length > 0);
    await docs.locator("#saveOptions > summary").click();
    await docs.locator("#zipPreview > summary").click();
    await docs.waitForFunction(() => document.getElementById("zipPreviewList").textContent.length > 0);
    await docs.evaluate(() => {
      window.__built = { organized: 0, original: 0, zip: 0 };
      for (const [key, id] of [
        ["organized", "organized"],
        ["original", "original"],
        ["zip", "zipPreviewList"],
      ])
        new MutationObserver(() => window.__built[key]++).observe(document.getElementById(id), { childList: true, characterData: true, subtree: true });
    });
    const built = () => docs.evaluate(() => ({ ...window.__built }));
    const settle = () => docs.waitForTimeout(600);
    // 모아보기(원문)에 든 글 수: 글마다 한 번 나오는 글 번호 줄([P-0001])로 센다.
    const postsIn = (id) => docs.evaluate((x) => (document.getElementById(x).textContent.match(/^\[P-\d+\]$/gm) || []).length, id);
    assert.equal(await postsIn("original"), 100);
    await docs.locator("#search").fill("가상 게시물 1");
    await docs.waitForFunction(() => /100개 중 11개/.test(document.getElementById("resultCount").textContent));
    await settle();
    await docs.locator("#sectionFilter").selectOption({ index: 1 });
    await docs.locator("#typeFilter").selectOption("body");
    await docs.locator('.metric-card[data-quick-filter="selected"]').click();
    await docs.locator('.metric-card[data-quick-filter="all"]').click();
    await docs.locator("#search").fill("");
    await docs.locator("#sectionFilter").selectOption("");
    await docs.locator("#typeFilter").selectOption("");
    await docs.waitForFunction(() => /100개 모두/.test(document.getElementById("resultCount").textContent));
    await settle();
    assert.deepEqual(await built(), { organized: 0, original: 0, zip: 0 }, "search and filters must not rebuild the documents");
    // 체크 다섯 개를 잇달아 끈다. 그 자리에서는 만들지 않고, 잠깐 뒤 한 번만 만든다.
    const sync = await docs.evaluate(() => {
      const before = document.getElementById("original").textContent;
      const boxes = [...document.querySelectorAll("#posts .post input")].slice(0, 5);
      for (const box of boxes) box.click();
      return { same: document.getElementById("original").textContent === before, selected: document.getElementById("metricSelected").textContent };
    });
    assert.deepEqual(sync, { same: true, selected: "95" }, "counts follow at once, the documents wait");
    await docs.waitForFunction(() => window.__built.original >= 1 && window.__built.zip >= 1);
    await settle();
    assert.deepEqual(await built(), { organized: 1, original: 1, zip: 1 }, "five ticks, one rebuild");
    assert.equal(await postsIn("original"), 95);
    assert(!/^\[P-0001\]$/m.test(await text(docs, "original")), "the first post was unticked");
    assert(!/^\[P-0001\] /m.test(await text(docs, "organized")));
    // 체크를 바꾼 바로 뒤에 복사해도 복사되는 글은 지금 선택과 같다.
    await docs.evaluate(() => document.querySelectorAll("#posts .post input")[5].click());
    await docs.evaluate(() => document.getElementById("copyAllOriginal").click());
    assert.equal(await postsIn("original"), 94, "copy rebuilds first");
    await docs.waitForFunction(() => /복사 완료/.test(document.getElementById("copyAllOriginal").textContent));
    const copied = await docs.evaluate(() => navigator.clipboard.readText());
    assert.equal((copied.match(/^\[P-\d+\]$/gm) || []).length, 94, "clipboard holds the current selection");
    await docs.evaluate(() => document.querySelectorAll("#posts .post input")[6].click());
    await docs.evaluate(() => document.getElementById("quickCopyAll").click());
    assert.equal(await postsIn("original"), 93, "the top copy button rebuilds first too");
    // 문서를 직접 긁으려고 누르는 순간에도 바로 맞춘다.
    await settle();
    await docs.locator("#original").scrollIntoViewIfNeeded();
    await docs.evaluate(() => document.querySelectorAll("#posts .post input")[7].click());
    const spot = await docs.locator("#original").boundingBox();
    await docs.mouse.move(spot.x + 30, spot.y + 30);
    await docs.mouse.down();
    assert.equal(await postsIn("original"), 92, "pressing on the document brings it up to date");
    await docs.mouse.up();
    await docs.context().close();
    pass("with ‘모아보기’ and the file preview open: search, filters and number cards rebuild nothing; five quick ticks rebuild once; copying or pressing on the text updates it first");

    // 21) 처리 중(저장·가져오기)에는 숫자 카드를 눌러도 목록이 풀린 채 다시 그려지지 않는다.
    const busy = await open({ width: 1280, height: 900 }, false);
    await sample(busy);
    await busy.locator("#posts .post > button").first().click();
    const locked = await busy.evaluate(async () => {
      const version = new URL(document.querySelector('script[type="module"][src*="app.js"]').src).search;
      const { setBusy } = await import("./assets/js/ui-project.js" + version);
      const { render } = await import("./assets/js/ui-list.js" + version);
      const controls = () => [...document.querySelectorAll("#posts input, #posts button, #detail button, #detail select")];
      const count = document.getElementById("resultCount").textContent,
        selected = document.getElementById("metricSelected").textContent;
      const out = {};
      setBusy(true);
      const card = document.querySelector('.metric-card[data-quick-filter="selected"]');
      out.cardsLocked = [...document.querySelectorAll(".metric-card")].every((c) => c.disabled);
      card.click();
      // 잠금이 풀린 카드가 있더라도(다른 경로) 처리 중에는 다시 그리지 않는다.
      card.disabled = false;
      card.click();
      card.disabled = true;
      out.afterCard = controls().every((c) => c.disabled) && controls().length > 5;
      out.filterKept = document.getElementById("resultCount").textContent === count && !card.classList.contains("active");
      document.querySelector("#posts input").click();
      out.tickKept = document.getElementById("metricSelected").textContent === selected;
      // 처리 중에 목록·상세가 다시 그려져도(가져오기 끝 등) 새 조작부는 잠긴 채 나온다.
      render();
      out.afterRender = controls().every((c) => c.disabled) && controls().length > 5;
      setBusy(false);
      out.unlocked = controls().every((c) => !c.disabled) && [...document.querySelectorAll(".metric-card")].every((c) => !c.disabled);
      return out;
    });
    assert.deepEqual(locked, { cardsLocked: true, afterCard: true, filterKept: true, tickKept: true, afterRender: true, unlocked: true });
    await busy.locator('.metric-card[data-quick-filter="selected"]').click();
    assert.equal(await busy.locator('.metric-card[data-quick-filter="selected"]').getAttribute("aria-pressed"), "true");
    await busy.context().close();
    pass("while busy: number cards are locked, a card click redraws nothing, a redraw keeps list and detail controls locked, everything unlocks afterwards");

    // 22) 처음으로 돌아가면 숨겨진 화면에도 이전 학급의 이름과 글이 남지 않는다.
    const wipe = await open({ width: 1280, height: 900 }, false);
    wipe.on("dialog", (dialog) => dialog.accept());
    await wipe.locator("#dataFile").setInputFiles(fixture("가상명단대조.csv"));
    await wipe.locator("#resultScreen").waitFor({ state: "visible" });
    await wipe.locator("#rosterDrawer > summary").click();
    await wipe.locator("#rosterNames").fill(names.join("\n"));
    await wipe.locator("#rosterCheck").click();
    await wipe.waitForFunction((n) => document.querySelectorAll("#rosterRows tr").length === n, names.length);
    await wipe.locator("#rosterRows .roster-view").first().click();
    await wipe.locator("#posts .post > button").first().click();
    await wipe.locator("#saveOptions > summary").click();
    await wipe.locator("#zipPreview > summary").click();
    await wipe.locator("#organizeDrawer > summary").click();
    await wipe.waitForFunction(() => document.getElementById("organized").textContent.length > 0);
    const kept = (page) =>
      page.evaluate(() => {
        const words = ["김하늘", "이바다", "남궁하늘빛", "선우은별", "하늘이", "독서 감상문", "우리 동네 지도", "가상 본문"];
        const out = {};
        for (const id of ["posts", "detail", "rosterRows", "rosterMissing", "rosterReview", "rosterCounts", "onlyPostsLabel", "zipPreviewList", "zipPreviewFolders", "original", "organized", "imageDialogName"]) {
          const t = document.getElementById(id).textContent;
          const found = words.filter((w) => t.includes(w));
          if (found.length) out[id] = found;
        }
        return out;
      });
    const beforeReset = await kept(wipe);
    for (const id of ["posts", "detail", "rosterRows", "rosterMissing", "onlyPostsLabel", "original"])
      assert(beforeReset[id], "the fixture should fill #" + id + " before the reset: " + JSON.stringify(beforeReset));
    await wipe.locator("#resetProjectBtn").click();
    await wipe.locator("#startScreen").waitFor({ state: "visible" });
    assert.deepEqual(await kept(wipe), {}, "names or text left behind after reset");
    // 그 밖의 어느 곳(숨겨진 메뉴·대화상자·입력 칸)에도 이 자료에만 있던 이름과 글이 없다.
    assert.deepEqual(
      await wipe.evaluate(() => {
        const words = ["남궁하늘빛", "선우은별", "하늘이", "우리 동네 지도", "별명으로 올린 글", "가상 본문"];
        const hits = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode())
          if (words.some((w) => n.textContent.includes(w))) hits.push((n.parentElement.closest("[id]")?.id || "?") + ": " + n.textContent.slice(0, 40));
        for (const field of document.querySelectorAll("input, textarea"))
          if (words.some((w) => String(field.value).includes(w))) hits.push("value of #" + field.id);
        return hits;
      }),
      [],
      "left somewhere in the page after reset",
    );
    assert.deepEqual(
      await wipe.evaluate(() => [
        document.querySelector("#posts .empty-state")?.textContent,
        !!document.querySelector("#detail .empty-detail"),
        document.getElementById("detail").getAttribute("aria-label"),
        document.getElementById("rosterRows").children.length,
        document.getElementById("onlyPostsBar").hidden,
        [...document.querySelectorAll(".metric-card")].map((c) => c.getAttribute("aria-pressed")).join(),
      ]),
      ["게시물이 없습니다.", true, "글 상세", 0, true, "true,false,false,false"],
    );
    // 다시 올리면 평소처럼 채워진다.
    await sample(wipe);
    assert.equal(await wipe.locator("#posts .post").count(), 3);
    await wipe.context().close();
    pass("reset empties the hidden list, detail, roster table and missing list, ‘이 글만 보기’ label, combined documents and file preview");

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
