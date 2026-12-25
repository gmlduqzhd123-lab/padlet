// Developer-only smoke test of the deployed static app. Fictional local data only.
// 기본 대상은 공개 Pages다. PADLET_PAGES_URL로 다른 출처(예: 로컬 임시 서버)를 지정하면
// 스크립트 자체만 점검할 수 있으며, 그 결과는 공개 배포 검수가 아니다.
// 대상에 떠 있는 버전이 이 저장소(지금 체크아웃)의 APP_VERSION과 같아야 통과한다.
// 배포가 아직 끝나지 않았거나 실패해 옛 판이 나오는 동안에는 실패한다.
// 결과 파일(test-results/pages-results.json)에는 통과·실패와 함께 실제로 떠 있던 버전을 적는다.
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
// 이 저장소가 배포하려는 버전(화면 하단·meta·저장 묶음에 같은 값이 들어간다).
const expectedVersion = /APP_VERSION = "([^"]+)"/.exec(
  fs.readFileSync(path.join(__dirname, "../assets/js/config.js"), "utf8"),
)[1];
const output = path.resolve(__dirname, "../test-results");
const errors = [],
  failed = [],
  requests = [],
  results = [];
// 결과 기록. 실패했을 때도 남긴다(앞선 통과 기록이 그대로 남아 이번 결과처럼 보이지 않게).
// 확인하지 못한 버전 칸은 null로 둔다.
const report = {
  date: new Date().toISOString().slice(0, 10),
  status: "FAIL",
  url: target,
  livePages: !process.env.PADLET_PAGES_URL,
  expectedVersion,
  deployedVersion: null,
  metaVersion: null,
  zipManifestVersion: null,
};
const writeReport = (extra) => {
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(
    path.join(output, "pages-results.json"),
    JSON.stringify(
      {
        ...report,
        ...extra,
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
};
(async () => {
  const browser = await chromium.launch(launchOptions);
  try {
    report.browser = await browser.version();
    const page = await browser.newPage({ acceptDownloads: true });
    page.setDefaultTimeout(20000);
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
    report.url = page.url();
    assert.equal(response.status(), 200);
    assert.equal(await page.title(), "엽쌤의 패들렛 정리함");
    await page.waitForFunction(
      () => !document.getElementById("dataFile").disabled,
    );
    // 떠 있는 판이 이 저장소의 버전과 같은지 먼저 본다(화면 하단 표시와 meta 둘 다).
    // 아래 요소 검사는 옛 판에도 있는 것들이라 버전을 증명하지 못한다.
    const deployedVersion = (await page.locator("#appVersion").textContent()).replace(/^버전 /, "");
    const metaVersion = await page.locator('meta[name="app-version"]').getAttribute("content");
    Object.assign(report, { deployedVersion, metaVersion });
    const stale = (where, found) =>
      `${where} 버전이 '${found}'입니다. 이 저장소는 '${expectedVersion}'입니다(배포가 아직 안 끝났거나 실패했을 수 있음).`;
    assert.equal(deployedVersion, expectedVersion, stale("화면 하단(#appVersion)", deployedVersion));
    assert.equal(metaVersion, expectedVersion, stale("meta app-version", metaVersion));
    assert.equal(await page.locator("#rewritePrep").count(), 1);
    assert.equal(await page.locator("#encoding").inputValue(), "auto");
    assert.equal(await page.locator("#collect, #apiKey").count(), 0);
    assert.equal(await page.locator("#appError").count(), 1);
    pass(`HTTP 200, page shows version ${deployedVersion} (same as this checkout's APP_VERSION) and Worker ready`);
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
    fs.mkdirSync(output, { recursive: true });
    const zipPath = path.join(output, "pages-result.zip");
    await (await pendingDownload).saveAs(zipPath);
    const zip = fflate.unzipSync(fs.readFileSync(zipPath));
    assert(zip["01_원문/원문데이터.json"]);
    assert(zip["02_줄글정리/글_읽기.html"]);
    // 저장 묶음에 적힌 버전은 스크립트(config.js)에서 나온다. 화면뿐 아니라 스크립트도 같은 판인지 본다.
    const manifestName = Object.keys(zip).find((name) => name.endsWith("/manifest.json"));
    assert(manifestName, "manifest.json in the ZIP");
    const scriptVersion = JSON.parse(fflate.strFromU8(zip[manifestName])).appVersion;
    report.zipManifestVersion = scriptVersion;
    assert.equal(scriptVersion, expectedVersion, stale("저장 묶음(manifest.json)의", scriptVersion));
    assert.match(
      await page.locator("#saveResult").textContent(),
      /다운로드 시작만 확인/,
    );
    assert.equal(requests.length, initialRequests);
    assert.deepEqual(errors, []);
    assert.deepEqual(failed, []);
    pass(
      "ZIP downloaded and independently decompressed (same version inside); no disk-saved claim, page errors or data requests",
    );
    await page.screenshot({
      path: path.join(output, "pages-desktop.png"),
      fullPage: true,
    });
    report.url = page.url();
    writeReport({ status: "PASS" });
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
  try {
    writeReport({ status: "FAIL", error: e.message });
  } catch (writeError) {
    console.error("결과 파일을 쓰지 못했습니다: " + writeError.message);
  }
});
