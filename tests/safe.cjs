// Developer-only regression checks (2026-12-17): plain-language error messages, the unexpected-error
// banner, version stamping (cache busting) and touch target sizes.
// Fictional data only. Local temporary HTTP origin and headless Chromium; not a real device.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const { chromium, launchOptions } = require("./helpers.cjs");
const versionTool = require("../tools/set-version.cjs");
const root = path.resolve(__dirname, "..");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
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
// 선생님이 읽을 안내에 남아 있으면 안 되는 개발자 용어.
const JARGON = /MiB|Worker|중앙 디렉터리|예산|schemaVersion|bodyOriginal|바이트/;

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch(launchOptions);
  const checks = [];
  const pass = (name) => {
    checks.push(name);
    console.log("PASS " + name);
  };
  try {
    const base = `http://127.0.0.1:${server.address().port}/repo/index.html`;

    // 1) 버전: 모든 앱 파일 주소가 같은 버전 꼬리표를 달고, 화면에도 같은 버전이 보인다.
    const version = versionTool.check();
    assert.deepEqual(version.bad, [], "every local asset URL must carry the same version");
    assert(version.count >= 20);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const requested = [];
    page.on("request", (r) => requested.push(r.url()));
    await page.goto(base);
    await page.waitForFunction(
      () => document.documentElement.dataset.appReady === "1",
    );
    assert.equal(
      await page.locator("#appVersion").textContent(),
      "버전 " + version.version,
    );
    const appFiles = requested.filter((u) =>
      /\/assets\/(js|css)\/[\w-]+\.(js|css)/.test(u),
    );
    assert(appFiles.length >= 8);
    for (const url of appFiles)
      assert(
        url.endsWith("?v=" + version.version),
        "unversioned app file requested: " + url,
      );
    pass(
      `version ${version.version} on ${version.count} references, footer text and every requested app file`,
    );

    // 2) 잘못된 파일을 올렸을 때의 안내: 무엇이 문제이고 무엇을 올려야 하는지 한글로 알려 준다.
    const expectImportError = async (file, pattern) => {
      await page.locator("#dataFile").setInputFiles(file);
      // ‘정리하고 있습니다’ 같은 진행 안내가 지나가고 결과 안내가 나올 때까지 기다린다.
      await page.waitForFunction(() => {
        const t = document.getElementById("importStatus").textContent;
        return (
          t.length > 0 &&
          !t.startsWith("⏳") &&
          !document.body.classList.contains("is-busy")
        );
      });
      const message = await page.locator("#importStatus").textContent();
      assert.match(message, pattern, file.name);
      assert(!JARGON.test(message), `jargon in message: ${message}`);
      assert(await page.locator("#startScreen").isVisible());
      return message;
    };
    await expectImportError(
      { name: "board.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 fictional") },
      /PDF·이미지로 내보낸 파일.*엑셀\(XLSX\)/,
    );
    await expectImportError(
      { name: "old.xls", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("fictional") },
      /옛 엑셀\(\.xls\).*\.xlsx/,
    );
    await expectImportError(
      { name: "files.zip", mimeType: "application/zip", buffer: Buffer.from(fflate.zipSync({ "a.txt": new Uint8Array(1) })) },
      /ZIP 파일은 아래.*첨부/,
    );
    await expectImportError(
      { name: "broken.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("this is not a spreadsheet") },
      /엑셀 파일을 열 수 없습니다.*다시 내려받아/,
    );
    await expectImportError(
      { name: "other.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') },
      /이 JSON 파일은 열 수 없습니다.*원문데이터\.json/,
    );
    await expectImportError(
      { name: "notjson.json", mimeType: "application/json", buffer: Buffer.from("{oops") },
      /이 JSON 파일은 열 수 없습니다/,
    );
    await expectImportError(
      { name: "cut.csv", mimeType: "text/csv", buffer: Buffer.from('제목,본문\n"가상 제목,가상 본문') },
      /따옴표 짝이 맞지 않아/,
    );
    pass("wrong or broken files get plain-language guidance (pdf, xls, zip, xlsx, json, csv)");

    // 3) 영어로 된 브라우저·라이브러리 오류는 쉬운 안내로 감싸고, 앱이 만든 한글 안내는 그대로 둔다.
    const unit = await page.evaluate(async () => {
      const s = await import("./assets/js/security.js");
      const l = await import("./assets/js/local-import.js");
      const big = { name: "big.csv", size: 200 * 1024 ** 2 };
      let tooBig = "";
      try {
        await l.readTable(big);
      } catch (e) {
        tooBig = e.message;
      }
      const zipErrors = [];
      for (const bytes of [
        new Uint8Array(30),
        fflate.zipSync({ "x.txt": new Uint8Array(10000) }),
      ]) {
        try {
          l.unzipChecked(bytes, { input: 1e6, file: 100, expanded: 100, entries: 10 });
        } catch (e) {
          zipErrors.push(e.message);
        }
      }
      return {
        wrapped: s.friendly(new TypeError("x is not a function"), "파일을 읽지 못했습니다."),
        kept: s.friendly(Error("암호가 걸린 ZIP 파일은 열 수 없습니다."), "다른 안내"),
        empty: s.friendly(undefined, "기본 안내"),
        tooBig,
        zipErrors,
      };
    });
    assert.equal(unit.wrapped, "파일을 읽지 못했습니다. (기술 정보: x is not a function)");
    assert.equal(unit.kept, "암호가 걸린 ZIP 파일은 열 수 없습니다.");
    assert.equal(unit.empty, "기본 안내");
    assert.match(unit.tooBig, /게시물 파일이 너무 큽니다\(100MB까지\)/);
    assert.equal(unit.zipErrors.length, 2);
    for (const message of [unit.tooBig, ...unit.zipErrors]) {
      assert(/[가-힣]/.test(message) && !JARGON.test(message), message);
      assert(/주세요\.$/.test(message), "message must end with what to do: " + message);
    }
    pass("size and ZIP limits explain the limit and the next step; raw errors are wrapped");

    // 4) 예상하지 못한 오류: 화면이 조용히 멈추지 않고 안내 띠가 뜬다. 닫을 수 있고 다시 뜰 수 있다.
    assert(await page.locator("#appError").isHidden());
    await page.evaluate(() =>
      setTimeout(() => {
        throw new Error("fictional boom");
      }, 0),
    );
    await page.locator("#appError").waitFor({ state: "visible" });
    assert.equal(
      await page.locator("#appErrorTitle").textContent(),
      "예상하지 못한 문제가 생겼습니다",
    );
    assert.match(await page.locator("#appErrorBody").textContent(), /다시 한 번 해 보세요/);
    assert.match(await page.locator("#appErrorDetail").textContent(), /fictional boom/);
    await page.locator("#appErrorClose").click();
    assert(await page.locator("#appError").isHidden());
    await page.evaluate(() => {
      const abort = new Error("user cancelled");
      abort.name = "AbortError";
      Promise.reject(abort);
    });
    await page.waitForTimeout(200);
    assert(await page.locator("#appError").isHidden(), "user cancellation is not an error");
    await page.evaluate(() => {
      Promise.reject(new Error("fictional rejection"));
    });
    await page.locator("#appError").waitFor({ state: "visible" });
    assert.match(await page.locator("#appErrorDetail").textContent(), /fictional rejection/);
    await page.locator("#appErrorClose").click();
    // 자료가 올라와 있을 때는 먼저 저장해 두라고 안내한다.
    await page.locator("#loadSampleBtn").click();
    await page.locator("#resultScreen").waitFor({ state: "visible" });
    await page.evaluate(() =>
      setTimeout(() => {
        throw new Error("fictional boom 2");
      }, 0),
    );
    await page.locator("#appError").waitFor({ state: "visible" });
    assert.match(await page.locator("#appErrorBody").textContent(), /ZIP 파일로 바로 다운로드/);
    await page.locator("#appErrorClose").click();
    pass("unexpected error and rejection show a dismissible banner; user cancellation does not");

    // 5) 앱 파일을 불러오지 못했을 때(배포 직후·연결 불안정): 빈 화면 대신 새로고침 안내가 뜬다.
    const broken = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await broken.route(/\/assets\/js\/app\.js/, (route) => route.abort());
    await broken.goto(base);
    await broken.locator("#appError").waitFor({ state: "visible" });
    assert.equal(
      await broken.locator("#appErrorTitle").textContent(),
      "앱 파일을 불러오지 못했습니다",
    );
    assert.match(await broken.locator("#appErrorBody").textContent(), /새로고침/);
    await broken.close();
    const linkFail = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await linkFail.route(/\/assets\/js\/export\.js/, (route) =>
      route.fulfill({ contentType: "text/javascript", body: "export const summary = 1;" }),
    );
    await linkFail.goto(base);
    await linkFail.locator("#appError").waitFor({ state: "visible" });
    assert.equal(
      await linkFail.locator("#appErrorTitle").textContent(),
      "앱을 시작하지 못했습니다",
    );
    await linkFail.close();
    pass("failed or mismatched app files show a reload notice instead of a dead screen");

    // 6) 손가락으로 누르는 화면: 결과 화면과 상세 화면의 누를 곳이 모두 44px 이상이다.
    const small = async (target) =>
      target.evaluate(() => {
        const visible = (n) => {
          const r = n.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(n).visibility !== "hidden";
        };
        return [
          ...document.querySelectorAll(
            'button, a, select, summary, input[type=search], input[type=text], label:has(input[type=checkbox])',
          ),
        ]
          .filter(visible)
          .map((n) => {
            const r = n.getBoundingClientRect();
            return `${n.id || n.className || n.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`;
          })
          .filter((x) => Math.min(...x.split(" ").pop().split("x").map(Number)) < 44);
      });
    for (const [label, viewport] of [
      ["390px phone", { width: 390, height: 844 }],
      ["820px tablet", { width: 820, height: 1180 }],
    ]) {
      const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
      const touch = await context.newPage();
      await touch.goto(base);
      await touch.waitForFunction(
        () => document.documentElement.dataset.appReady === "1",
      );
      assert.deepEqual(await small(touch), [], label + " start screen");
      await touch.locator("#loadSampleBtn").click();
      await touch.locator("#resultScreen").waitFor({ state: "visible" });
      assert.deepEqual(await small(touch), [], label + " result screen");
      await touch.locator("#posts .post button").first().click();
      const detailSmall = await small(touch);
      assert.deepEqual(detailSmall, [], label + " detail: " + detailSmall.join(" / "));
      assert.equal(
        await touch.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        0,
        label + " overflow",
      );
      await context.close();
    }
    pass("touch targets are at least 44px on phone and tablet (start, result, detail); no overflow");

    console.log(`\n${checks.length} checks passed (fictional data, local origin, emulated touch)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
