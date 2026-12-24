// Developer-only regression checks for the first UX defect batch (2026-12-15).
// Fictional fixtures only; no live API and no real user data.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
// 다른 개발 환경에서는 PLAYWRIGHT_PATH로 Playwright 위치를 지정한다. 앱 실행 의존성이 아니다.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const root = path.resolve(__dirname, "..");
// 일부 헤드리스 환경은 한글 경로의 파일 선택을 조용히 무시하므로 ASCII 이름의 임시 사본을 쓴다.
const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "padlet-fixes-"));
const fixture = (name) => {
  const copy = path.join(tmp, name.endsWith(".zip") ? "virtual.zip" : "virtual.csv");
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
      // 가상 XSS 본문의 인라인 핸들러를 CSP가 차단했다는 브라우저 보고는 기대 동작이다.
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
    let dialogAnswer = null;
    const dialogs = [];
    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.type());
      if (dialogAnswer === "accept") await dialog.accept();
      else await dialog.dismiss();
    });
    await page.goto(base);
    await page.waitForFunction(
      () => !document.getElementById("dataFile").disabled,
    );

    // 1·2: 게시물 파일만 먼저 올린 뒤 결과 화면에서 첨부를 추가하면 자동 연결된다.
    await page.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 100,
    );
    await idle(page);
    const before = await metric(page, "metricUnresolved");
    assert(before >= 3, "첨부 없이 가져오면 미연결 첨부가 남아야 한다");
    assert.equal(await metric(page, "metricAssets"), 0);
    assert(await page.locator("#addLocalAssets").isVisible());
    await page
      .locator("#supplementalFiles")
      .setInputFiles(fixture("가상첨부.zip"));
    await page.waitForFunction(() =>
      /자동 연결/.test(document.getElementById("attachAddStatus").textContent),
    );
    await idle(page);
    const status = await page.locator("#attachAddStatus").textContent();
    const linked = Number(status.match(/자동 연결 (\d+)개/)[1]);
    assert(linked >= 2, status);
    assert.equal(await metric(page, "metricUnresolved"), before - linked);
    assert.equal(await metric(page, "metricAssets"), linked);
    assert.match(status, /같은 이름이 여러 개/);
    pass(
      `late attachment add relinks by unique name (${linked} linked, ambiguous left manual)`,
    );

    // 3: 연결 해제 후 다른 파일로 다시 연결할 수 있다.
    await page.locator(".post button").first().click();
    const unlinkCount = await page.locator("#detail .unlink-btn").count();
    assert(unlinkCount >= 2);
    await page.locator("#detail .unlink-btn").first().click();
    assert.equal(await metric(page, "metricAssets"), linked - 1);
    assert.equal(
      await page.locator("#detail .unlink-btn").count(),
      unlinkCount - 1,
    );
    const select = page.locator("#detail select").first();
    assert(await select.isVisible());
    assert.doesNotMatch(await select.textContent(), /\d{4,} B\)/);
    await select.selectOption({ index: 1 });
    assert.equal(
      await page.locator("#detail .unlink-btn").count(),
      unlinkCount,
    );
    pass("linked attachment can be unlinked and relinked; sizes human-readable");

    // 6: 보기 전환 버튼과 체크박스의 키보드 조작·포커스 유지.
    await page.locator('.view-pill[data-view="original"]').focus();
    await page.keyboard.press("Enter");
    assert.equal(
      await page.evaluate(() => {
        const el = document.activeElement;
        return (
          el.tagName +
          ":" +
          el.dataset.view +
          ":" +
          el.getAttribute("aria-pressed")
        );
      }),
      "BUTTON:original:true",
    );
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await page.locator(".post input").first().focus();
    await page.keyboard.press("Space");
    assert.equal(await metric(page, "metricSelected"), 99);
    assert.equal(
      await page.evaluate(
        () =>
          document.activeElement.type +
          ":" +
          document.activeElement.closest(".post")?.dataset.postId,
      ),
      "checkbox:P-0001",
    );
    await page.keyboard.press("Space");
    assert.equal(await metric(page, "metricSelected"), 100);
    pass("view switch buttons and checkbox work by keyboard with focus kept");

    // 7: 필터 중 전체 선택/해제는 보이는 글에만 적용된다.
    await page.locator("#search").fill("가상 게시물 1");
    await page.waitForFunction(() =>
      /개 중/.test(document.getElementById("resultCount").textContent),
    );
    const visible = await page.locator(".post").count();
    assert(visible > 0 && visible < 100);
    assert.equal(
      await page.locator("#selectNone").textContent(),
      `보이는 ${visible}개 해제`,
    );
    await page.locator("#selectNone").click();
    assert.equal(await metric(page, "metricSelected"), 100 - visible);
    await page.locator("#selectAll").click();
    assert.equal(await metric(page, "metricSelected"), 100);
    await page.locator("#search").fill("");
    await page.waitForFunction(() =>
      /모두 표시/.test(document.getElementById("resultCount").textContent),
    );
    assert.equal(await page.locator("#selectAll").textContent(), "전체 선택");
    pass(`select all/none scoped to ${visible} visible posts while filtered`);

    // 4: 리셋은 확인을 거치고, 로고 클릭은 자료를 지우지 않는다.
    await page.locator("#brandHomeLink").click();
    assert.equal(await page.locator(".post").count(), 100);
    assert.equal(dialogs.length, 0);
    dialogAnswer = "dismiss";
    await page.locator(".reset-btn:visible").click();
    assert.deepEqual(dialogs, ["confirm"]);
    assert.equal(await page.locator(".post").count(), 100);
    assert(await page.locator("#resultScreen").isVisible());
    pass("brand click keeps data; reset asks first and cancel keeps data");

    // 5: 좁은 화면 결과 화면에서 가로 넘침이 없다.
    for (const width of [360, 390, 768, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      const wide = await page.evaluate(() =>
        document.documentElement.scrollWidth <= innerWidth
          ? ""
          : [...document.querySelectorAll("body *")]
              .filter(
                (el) =>
                  el.offsetParent &&
                  el.getBoundingClientRect().right > innerWidth + 0.5,
              )
              .map((el) => el.id || el.className || el.tagName)
              .slice(0, 8)
              .join(", ") || "unknown element",
      );
      assert.equal(wide, "", `overflow at ${width}px: ${wide}`);
    }
    // 리셋 버튼은 어느 너비에서든 하나만 보인다(넓으면 상단바, 좁으면 배너).
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.locator(".reset-btn:visible").count(), 1);
    }
    pass("no horizontal overflow on result screen at 360/390/768/1024px");
    await page.setViewportSize({ width: 1280, height: 900 });

    dialogAnswer = "accept";
    await page.locator("#resetProjectBtn").click();
    assert.equal(dialogs.length, 2);
    assert(await page.locator("#startScreen").isVisible());
    assert(await page.locator("#resultScreen").isHidden());
    pass("confirmed reset returns to start screen");

    // 예시 체험은 확인 없이 초기화되고, 첨부를 먼저 고르는 기존 흐름도 유지된다.
    await page.locator("#loadSampleBtn").click();
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 3,
    );
    await page.locator(".reset-btn:visible").click();
    assert.equal(dialogs.length, 2);
    assert(await page.locator("#startScreen").isVisible());
    await page.locator("#attachments").setInputFiles(fixture("가상첨부.zip"));
    await page.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 100,
    );
    await idle(page);
    assert.equal(await metric(page, "metricAssets"), linked);
    pass("sample reset skips confirm; attachments-first flow links the same files");

    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    pass("zero page errors and zero external requests");
    fs.mkdirSync(path.join(root, "test-results"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "test-results/fixes-results.json"),
      JSON.stringify(
        {
          date: new Date().toISOString().slice(0, 10),
          url: base,
          status: "PASS",
          browser: await browser.version(),
          input: "fictional CSV and ZIP fixtures",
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
