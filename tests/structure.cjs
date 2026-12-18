// Developer-only regression checks (2026-12-18): how the app's files are organised.
// What is checked: the eight area stylesheets load in the documented order, every script under assets/js
// is actually loaded by something, the recorded hashes of the bundled libraries and fonts match the files,
// the two bundled font weights cover every weight the styles ask for, and the split screen modules start
// without errors and still drive a full import → detail → ZIP flow.
// Fictional data only. Local temporary HTTP origin and headless Chromium. NOT a real device.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  crypto = require("crypto"),
  assert = require("assert");
const { chromium, launchOptions, asciiCopy } = require("./helpers.cjs");
const root = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const fixture = (name) => asciiCopy(path.join(__dirname, "fixtures", name));
// index.html과 README가 약속한 순서. 뒤 파일이 앞 파일을 덮어쓰므로 순서가 곧 동작이다.
const CSS_ORDER = ["base", "start", "result", "list-detail", "drawers", "dialogs", "print", "overrides"];
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(/^\/repo\//, "");
  const file = path.resolve(root, name || "index.html");
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (error, bytes) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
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
  try {
    const html = read("index.html");

    // 1) 스타일 파일: index.html이 8개를 약속한 순서로 부르고, 폴더에 다른 스타일 파일이 없다.
    const linked = [...html.matchAll(/<link rel="stylesheet" href="\.\/assets\/css\/([\w-]+)\.css\?v=[\w.-]+"/g)].map((m) => m[1]);
    assert.deepEqual(linked, CSS_ORDER);
    assert.deepEqual(fs.readdirSync(path.join(root, "assets/css")).sort(), CSS_ORDER.map((n) => n + ".css").sort());
    for (const n of CSS_ORDER) assert(read("README.md").includes("`" + n + ".css`"), "README lists " + n + ".css");
    pass(`index.html loads the ${CSS_ORDER.length} area stylesheets in the documented order and README lists each`);

    // 2) 스크립트: assets/js의 모든 파일이 index.html, 다른 모듈, Worker 가운데 어딘가에서 불린다.
    const jsFiles = fs.readdirSync(path.join(root, "assets/js")).filter((f) => f.endsWith(".js"));
    const loaded = new Set([...html.matchAll(/src="\.\/assets\/js\/([\w-]+\.js)\?v=/g)].map((m) => m[1]));
    const queue = [...loaded];
    while (queue.length) {
      const src = read("assets/js/" + queue.pop());
      for (const m of src.matchAll(/["'`]\.\/([\w-]+\.js)(?:\?v=[\w.-]+)?["'`]/g))
        // 같은 폴더의 스크립트만 따라간다("./sw.js"처럼 다른 곳을 가리키는 글자는 건너뛴다). 없는 모듈은 아래 브라우저 단계가 잡는다.
        if (jsFiles.includes(m[1]) && !loaded.has(m[1])) {
          loaded.add(m[1]);
          queue.push(m[1]);
        }
    }
    assert.deepEqual([...loaded].sort(), [...jsFiles].sort());
    // 화면 모듈은 공유 상태를 ui-state.js에서만 가져온다(모듈마다 따로 만든 project·busy 같은 전역이 없다).
    for (const f of jsFiles.filter((f) => /^ui-/.test(f) && f !== "ui-state.js"))
      assert(!/^(let|var) (project|assets|busy|table|active)\b/m.test(read("assets/js/" + f)), f + " keeps shared state of its own");
    pass(`all ${jsFiles.length} scripts under assets/js are reachable from index.html; screen modules share state only through ui-state.js`);

    // 3) 포함한 라이브러리·글꼴: 기록한 해시가 실제 파일과 같고, 기록에 없는 파일이 없다.
    const hashes = JSON.parse(read("docs/vendor-hashes.json"));
    for (const e of hashes)
      assert.equal(crypto.createHash("sha256").update(fs.readFileSync(path.join(root, e.file))).digest("hex"), e.sha256, e.file);
    const bundled = ["assets/vendor", "assets/fonts"].flatMap((d) => fs.readdirSync(path.join(root, d)).map((f) => d + "/" + f));
    assert.deepEqual(hashes.map((e) => e.file).sort(), bundled.sort());
    const notices = read("THIRD_PARTY_NOTICES.md");
    for (const word of ["SheetJS", "fflate", "Pretendard", "SIL Open Font License 1.1"]) assert(notices.includes(word), word);
    pass(`recorded SHA-256 matches all ${hashes.length} bundled library and font files; licences are listed`);

    // 4) 글꼴: 선언이 가리키는 파일이 모두 있고, 스타일이 쓰는 모든 굵기에 선언이 있다.
    const css = CSS_ORDER.map((n) => read(`assets/css/${n}.css`)).join("\n");
    const faces = [...css.matchAll(/@font-face\s*{[^}]*}/g)].map((m) => ({
      weight: Number(/font-weight:\s*(\d+)/.exec(m[0])[1]),
      file: /url\("\.\.\/fonts\/([^"]+)"\)/.exec(m[0])[1],
    }));
    const fontFiles = fs.readdirSync(path.join(root, "assets/fonts")).filter((f) => f.endsWith(".woff2"));
    assert.deepEqual([...new Set(faces.map((f) => f.file))].sort(), fontFiles.sort());
    assert.equal(fontFiles.length, 2);
    const used = new Set([...css.replace(/@font-face\s*{[^}]*}/g, "").matchAll(/font-weight:\s*(\d+)/g)].map((m) => Number(m[1])));
    for (const w of new Set([400, ...used])) assert(faces.some((f) => f.weight === w), "no @font-face for weight " + w);
    pass(`two bundled font files cover every weight the styles use (${[...used].sort().join(", ")})`);

    // 5) 브라우저에서: 스타일이 같은 순서로 적용되고, 나눈 모듈이 오류 없이 시작해 끝까지 동작한다.
    const site = `http://127.0.0.1:${server.address().port}/repo/`;
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const pageErrors = [],
      external = [],
      failed = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    context.on("request", (r) => {
      if (!r.url().startsWith(site) && !/^(blob|data):/.test(r.url())) external.push(r.url());
    });
    context.on("response", (r) => r.status() >= 400 && failed.push(r.status() + " " + r.url()));
    await page.goto(site + "index.html");
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    const sheets = await page.evaluate(() =>
      [...document.styleSheets].map((s) => ({ name: /\/([\w-]+)\.css/.exec(s.href || "")?.[1], rules: s.cssRules.length })),
    );
    assert.deepEqual(sheets.map((s) => s.name), CSS_ORDER);
    for (const s of sheets) assert(s.rules > 0, s.name + ".css is empty");
    pass("the browser applies the stylesheets in the same order and none is empty");

    await page.evaluate(() => document.fonts.ready);
    const fonts = await page.evaluate(async () => {
      await Promise.all(["500", "700", "800"].map((w) => document.fonts.load(w + " 16px Pretendard", "가A1")));
      return [...document.fonts]
        .filter((f) => f.status === "loaded")
        .map((f) => f.weight)
        .sort();
    });
    for (const w of ["500", "700", "800"]) assert(fonts.includes(w), "weight " + w + " did not load: " + fonts);
    const fontRequests = await page.evaluate(() =>
      [...new Set(performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /\.woff2/.test(n)).map((n) => n.split("/").pop()))].sort(),
    );
    assert.deepEqual(fontRequests, fontFiles.sort());
    pass("regular, bold and heaviest text all render from the two bundled font files (no third download)");

    // 가져오기(ui-import) → 목록(ui-list) → 상세(ui-detail) → 모아보기(ui-docs) → ZIP(ui-save) → 처음으로(ui-project)
    await page.setInputFiles("#dataFile", fixture("가상100.csv"));
    await page.waitForFunction(() => document.querySelectorAll("#posts .post").length > 0);
    const count = await page.locator("#posts .post").count();
    await page.locator("#posts .post").first().click();
    await page.waitForFunction(() => document.querySelector("#detail .detail-head-bar") !== null);
    await page.evaluate(() => (document.getElementById("organizeDrawer").open = true));
    await page.waitForFunction(() => document.getElementById("organized").textContent.length > 0);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#saveZip")]);
    assert((await fs.promises.stat(await download.path())).size > 1000);
    page.once("dialog", (d) => d.accept());
    await page.click("#resetProjectBtn");
    await page.waitForFunction(() => !document.body.classList.contains("has-project"));
    assert.deepEqual(
      await page.evaluate(() => [document.getElementById("startScreen").hidden, document.getElementById("resultScreen").hidden]),
      [false, true],
    );
    // 처음으로 돌아간 뒤 다시 올려도 된다(모듈들이 상태를 함께 비웠다).
    await page.setInputFiles("#dataFile", fixture("가상100.csv"));
    await page.waitForFunction(() => document.body.classList.contains("has-project"));
    assert.equal(await page.locator("#posts .post").count(), count);
    pass(`split screen modules work together: import (${count} posts) → detail → collected view → ZIP download started → back to start → import again`);

    // 시험 자료에는 가상의 공격 글(<img onerror>, <script>)이 들어 있다. 실행되지 않았어야 한다.
    assert.equal(await page.evaluate(() => window.bad), undefined);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
    assert.deepEqual(failed, []);
    pass("zero page errors, zero failed file loads and zero external requests");

    console.log(`\n${checks.length} checks passed (fictional data, local origin, headless Chromium)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
