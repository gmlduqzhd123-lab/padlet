// Developer-only visual and navigation checks; fictional fixtures, no live API.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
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
