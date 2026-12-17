// Developer-only smoke test of the deployed static app. Fictional local data only.
// 기본 대상은 공개 Pages다. PADLET_PAGES_URL로 다른 출처(예: 로컬 임시 서버)를 지정하면
// 스크립트 자체만 점검할 수 있으며, 그 결과는 공개 배포 검수가 아니다.
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const {
  chromium,
  launchOptions,
  asciiCopy,
  openDrawer,
} = require("./helpers.cjs");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
const target =
  process.env.PADLET_PAGES_URL || "https://gmlduqzhd123-lab.github.io/padlet/";
(async () => {
  const browser = await chromium.launch(launchOptions);
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    page.setDefaultTimeout(20000);
    const errors = [],
      failed = [],
      requests = [],
      results = [];
    const pass = (name) => {
      results.push({ name, status: "PASS" });
      console.log("PASS", name);
    };
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("requestfailed", (r) => failed.push(r.url()));
    // 파일 읽기 Worker는 처음 파일을 읽을 때 같은 출처의 자기 스크립트(assets/js, assets/vendor)를 GET으로 불러온다.
    // 이것은 앱 자산이지 자료 요청이 아니므로 세지 않는다. 그 밖의 요청은 모두 센다.
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (
        r.method() === "GET" &&
        u.origin === new URL(page.url()).origin &&
        /\/assets\/(js|vendor)\//.test(u.pathname)
      )
        return;
      requests.push(r.url());
    });
    page.on("dialog", (dialog) => dialog.accept());
    const response = await page.goto(target);
    assert.equal(response.status(), 200);
    assert.equal(await page.title(), "엽쌤의 패들렛 정리함");
    await page.waitForFunction(
      () => !document.getElementById("dataFile").disabled,
    );
    // 이번 판에만 있는 요소로 새 버전이 배포되었는지 확인한다.
    assert.equal(await page.locator("#rewritePrep").count(), 1);
    assert.equal(await page.locator("#encoding").inputValue(), "auto");
    assert.equal(await page.locator("#collect, #apiKey").count(), 0);
    assert.match(await page.locator("#appVersion").textContent(), /^버전 \d{4}\.\d{2}\.\d{2}/);
    assert.equal(await page.locator("#appError").count(), 1);
    pass("HTTP 200, current version markers and Worker ready");
    const initialRequests = requests.length;
    for (const name of ["가상100.csv", "가상100.xlsx"]) {
      if (await page.locator("#resultScreen").isVisible())
        await page.locator(".reset-btn:visible").click();
      await page
        .locator("#attachments")
        .setInputFiles(
          asciiCopy(path.join(__dirname, "fixtures", "가상첨부.zip")),
        );
      await page
        .locator("#dataFile")
        .setInputFiles(asciiCopy(path.join(__dirname, "fixtures", name)));
      await page.waitForFunction(
        () =>
          !document.getElementById("resultScreen").hidden &&
          document.getElementById("stats").textContent.includes("가져옴 100") &&
          !document.body.classList.contains("is-busy"),
      );
      assert.equal(await page.locator(".post").count(), 100);
      await openDrawer(page);
      assert.match(
        await page.locator("#original").textContent(),
        /숫자 123 유지/,
      );
      assert.match(await page.locator("#stats").textContent(), /미확보 2/);
      pass("fictional " + name + " import with attachment/missing ledger");
    }
    const pendingDownload = page.waitForEvent("download");
    await page.locator("#saveZip").click();
    const output = path.resolve(__dirname, "../test-results");
    fs.mkdirSync(output, { recursive: true });
    const zipPath = path.join(output, "pages-result.zip");
    await (await pendingDownload).saveAs(zipPath);
    const zip = fflate.unzipSync(fs.readFileSync(zipPath));
    assert(zip["01_원문/원문데이터.json"]);
    assert(zip["02_줄글정리/글_읽기.html"]);
    assert.match(
      await page.locator("#saveResult").textContent(),
      /다운로드 시작만 확인/,
    );
    assert.equal(requests.length, initialRequests);
    assert.deepEqual(errors, []);
    assert.deepEqual(failed, []);
    pass(
      "ZIP downloaded and independently decompressed; no disk-saved claim, page errors or data requests",
    );
    await page.screenshot({
      path: path.join(output, "pages-desktop.png"),
      fullPage: true,
    });
    fs.writeFileSync(
      path.join(output, "pages-results.json"),
      JSON.stringify(
        {
          date: new Date().toISOString().slice(0, 10),
          url: page.url(),
          livePages: !process.env.PADLET_PAGES_URL,
          browser: await browser.version(),
          results,
          pageErrors: errors,
          failedRequests: failed,
          realPadletApi: "NOT_RUN",
          realFolderPicker: "NOT_RUN",
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
