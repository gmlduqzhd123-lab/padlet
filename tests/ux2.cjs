// Developer-only regression checks for the second UX batch (2026-12-15):
// encoding auto-detect, search/sort, narrow-screen detail view, print document.
// Fictional fixtures only; no live API and no real user data.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
// 다른 개발 환경에서는 PLAYWRIGHT_PATH로 Playwright 위치를 지정한다. 앱 실행 의존성이 아니다.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const { openDrawer } = require("./helpers.cjs");
const root = path.resolve(__dirname, "..");
// 일부 헤드리스 환경은 한글 경로의 파일 선택을 조용히 무시하므로 ASCII 이름의 임시 사본을 쓴다.
const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "padlet-ux2-"));
const fixture = (name) => {
  const copy = path.join(
    tmp,
    name.endsWith(".zip")
      ? "virtual.zip"
      : name.includes("euckr")
        ? "virtual-euckr.csv"
        : "virtual.csv",
  );
  if (!fs.existsSync(copy))
    fs.copyFileSync(path.join(__dirname, "fixtures", name), copy);
  return copy;
};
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
const idle = (page) =>
  page.waitForFunction(() => !document.body.classList.contains("is-busy"));
const metric = async (page, id) =>
  Number(await page.locator("#" + id).textContent());

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch(require("./helpers.cjs").launchOptions);
  const checks = [];
  const pass = (name) => {
    checks.push(name);
    console.log("PASS " + name);
  };
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    });
    const base = `http://127.0.0.1:${server.address().port}/repo/index.html`;
    const origin = new URL(base).origin;
    const errors = [],
      external = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        !/inline event handler violates[\s\S]*has been blocked/.test(
          message.text(),
        )
      )
        errors.push(message.text());
    });
    page.on("request", (request) => {
      if (new URL(request.url()).origin !== origin)
        external.push(request.url());
    });
    page.on("dialog", (dialog) => dialog.accept());
    // 헤드리스에서는 인쇄 창이 뜨지 않으므로 호출 여부와 인쇄 전 이벤트만 확인한다.
    await page.addInitScript(() => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls++;
      };
    });
    await page.goto(base);
    await page.waitForFunction(
      () => !document.getElementById("dataFile").disabled,
    );
    const titles = () =>
      page.locator(".post button").evaluateAll((els) =>
        els.map((el) => el.textContent),
      );
    const count = (pattern) =>
      page.waitForFunction(
        (source) =>
          new RegExp(source).test(
            document.getElementById("resultCount").textContent,
          ),
        pattern,
      );

    // 인코딩 자동 감지: EUC-KR/CP949 CSV를 설정 없이 읽는다.
    assert.equal(await page.locator("#encoding").inputValue(), "auto");
    await page.locator("#dataFile").setInputFiles(fixture("가상_euckr.csv"));
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 3,
    );
    await idle(page);
    assert.deepEqual(await titles(), [
      "가상 관찰 기록",
      "가상 독서 감상",
      "가상 토론 정리",
    ]);
    assert.match(
      await page.locator("#importNote").textContent(),
      /EUC-KR\/CP949.*자동 판별/,
    );
    assert.match(await page.locator("#detail").textContent(), /둘째 줄/);
    pass("EUC-KR CSV decoded automatically and the user is told");

    // 정렬: 목록 표시 순서만 바뀌고, 해석 못 하는 날짜·빈 작성자는 뒤로 간다.
    await page.locator("#sortOrder").selectOption("date");
    assert.deepEqual(await titles(), [
      "가상 독서 감상",
      "가상 관찰 기록",
      "가상 토론 정리",
    ]);
    await page.locator("#sortOrder").selectOption("author");
    assert.deepEqual(await titles(), [
      "가상 독서 감상",
      "가상 관찰 기록",
      "가상 토론 정리",
    ]);
    await page.locator("#sortOrder").selectOption("section");
    assert.deepEqual(
      await page.locator(".post-group").allTextContents(),
      ["가상 2모둠", "가상 1모둠"],
    );
    assert.deepEqual(await titles(), [
      "가상 관찰 기록",
      "가상 토론 정리",
      "가상 독서 감상",
    ]);
    // 2026-12-16: 고른 순서는 전체 글모음(복사·저장·인쇄)에도 반영된다.
    await openDrawer(page);
    const organized = await page.locator("#organized").textContent();
    assert(
      organized.indexOf("가상 관찰 기록") <
        organized.indexOf("가상 토론 정리") &&
        organized.indexOf("가상 토론 정리") <
          organized.indexOf("가상 독서 감상"),
      "전체 글모음은 고른 순서를 따라야 한다",
    );
    assert.match(
      await page.locator("#resultCount").textContent(),
      /전체 글모음·복사·인쇄도 이 순서/,
    );
    await page.locator("#sortOrder").selectOption("");
    await page.waitForFunction(() => {
      const t = document.getElementById("organized").textContent;
      return t.indexOf("가상 독서 감상") < t.indexOf("가상 토론 정리");
    });
    pass("sort by date/author and group by section reorder the list and the combined document");

    // 검색: 작성자·섹션명도 찾고 결과 수를 알려 준다.
    await page.locator("#search").fill("가학생");
    await count("3개 중 1개 표시");
    assert.deepEqual(await titles(), ["가상 독서 감상"]);
    await page.locator("#search").fill("2모둠");
    await count("3개 중 2개 표시");
    await page.locator("#search").fill("");
    await count("3개 모두 표시");
    pass("search matches author and section and shows result count");

    // 인쇄 · PDF 문서: 체크한 글만, 인쇄 매체에서 이 문서만 보인다.
    await page.locator(".post input").nth(2).uncheck();
    await page.locator("#showAuthor").evaluate((el) => {
      el.checked = false;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.locator("#printDocBtn").click();
    assert.equal(await page.evaluate(() => window.__printCalls), 1);
    assert.deepEqual(
      await page.locator("#printDoc h2").allTextContents(),
      ["가상 관찰 기록", "가상 독서 감상"],
    );
    const printed = await page.locator("#printDoc").textContent();
    assert.match(printed, /내보내기 파일 기준 · 게시물 2개/);
    assert.match(printed, /작성일: 2026-03-05/);
    assert.doesNotMatch(printed, /작성자:/);
    assert.match(
      await page.locator("#saveResult").textContent(),
      /확인하지 못합니다/,
    );
    assert(await page.locator("#printDoc").isHidden());
    await page.emulateMedia({ media: "print" });
    assert(await page.locator("#printDoc").isVisible());
    assert(await page.locator("#materials").isHidden());
    assert(await page.locator(".topbar").isHidden());
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    assert.equal(await page.locator("#printDoc *").count(), 0);
    pass("print document holds selected posts only and is the sole print content");

    // 좁은 화면: 목록만 보이다가 글을 누르면 상세가 전체 화면으로 열리고 닫힌다.
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.locator("#detail").isHidden());
    assert.equal(
      await page.locator("#posts").evaluate((el) => getComputedStyle(el).maxHeight),
      "none",
    );
    await page.locator(".post button").nth(1).click();
    assert(await page.locator("#detail").isVisible());
    const box = await page.locator("#detail").boundingBox();
    assert.deepEqual(
      [box.x, box.y, box.width, box.height],
      [0, 0, 390, 844],
    );
    assert.equal(
      await page.evaluate(() => document.activeElement.className),
      "secondary sm-btn detail-back",
    );
    assert.match(await page.locator("#detail h3").textContent(), /독서 감상/);
    await page.keyboard.press("Enter");
    assert(await page.locator("#detail").isHidden());
    assert.equal(
      await page.evaluate(() => document.activeElement.textContent),
      "가상 독서 감상",
    );
    await page.keyboard.press("Enter");
    assert(await page.locator("#detail").isVisible());
    await page.keyboard.press("Escape");
    assert(await page.locator("#detail").isHidden());
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    assert(await page.locator("#detail").isVisible());
    assert(await page.locator(".detail-back").isHidden());
    pass("narrow layout opens detail full-screen; back and Escape restore focus");

    // 기존 UTF-8 CSV는 안내 없이 그대로 읽힌다.
    await page.locator(".reset-btn:visible").click();
    await page.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 100,
    );
    await idle(page);
    assert.equal(await page.locator("#importNote").textContent(), "");
    assert.match(await page.locator(".post button").first().textContent(), /가상 게시물 0/);
    pass("UTF-8 CSV still imports with no encoding notice");

    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    pass("zero page errors and zero external requests");
    fs.mkdirSync(path.join(root, "test-results"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "test-results/ux2-results.json"),
      JSON.stringify(
        {
          date: new Date().toISOString().slice(0, 10),
          url: base,
          status: "PASS",
          browser: await browser.version(),
          input: "fictional UTF-8 and EUC-KR CSV fixtures",
          checks,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
