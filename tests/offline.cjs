// Developer-only regression checks (2026-12-18): offline keeping of the APP FILES (service worker).
// What is checked: the kept list matches the real app files, nothing the user loads is kept,
// the app reopens and works with the network cut, the page itself is fetched fresh when online,
// old kept versions are cleaned up, and a new version does not replace files under an open page.
// Fictional data only. Local temporary HTTP origin (localhost counts as a secure context) and headless
// Chromium; "offline" is the browser's emulated offline mode. NOT a real phone, tablet or installed app.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const { chromium, launchOptions, asciiCopy } = require("./helpers.cjs");
const versionTool = require("../tools/set-version.cjs");
const root = path.resolve(__dirname, "..");
const fixture = (name) => asciiCopy(path.join(__dirname, "fixtures", name));
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};
// 시험 서버가 흉내 내는 상황: 화면 파일에 표시를 덧붙이기, 다음 버전의 sw.js 내보내기.
const state = { marker: "", nextVersion: false };
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(
    /^\/repo\//,
    "",
  );
  const file = path.resolve(root, name || "index.html");
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (error, bytes) => {
    if (error) return res.writeHead(404).end();
    if (name === "index.html" || name === "")
      bytes = Buffer.from(
        bytes.toString("utf8").replace("</body>", state.marker + "</body>"),
      );
    if (name === "sw.js" && state.nextVersion)
      bytes = Buffer.from(
        bytes
          .toString("utf8")
          .replace(/const VERSION = "([\w.-]+)";/, 'const VERSION = "$1-next";'),
      );
    res.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
    });
    res.end(bytes);
  });
});
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch(launchOptions);
  const checks = [];
  const pass = (name) => {
    checks.push(name);
    console.log("PASS " + name);
  };
  try {
    const site = `http://127.0.0.1:${server.address().port}/repo/`;
    const base = site + "index.html";
    const { version } = versionTool.check();
    const CACHE = "padlet-app-" + version;

    // 1) 보관 목록이 실제 앱 파일과 같다(새 파일을 만들고 목록에 빠뜨리면 여기서 걸린다).
    const shell = versionTool.shell();
    const bare = shell.map((p) => p.split("?")[0]);
    const expected = [
      "index.html",
      "manifest.webmanifest",
      "qr.svg",
      ...walk(path.join(root, "assets"))
        .map((f) => path.relative(root, f).split(path.sep).join("/"))
        .filter((f) => !/LICENSE\.txt$/.test(f)),
    ];
    assert.deepEqual([...bare].sort(), [...expected].sort());
    for (const p of bare) assert(fs.existsSync(path.join(root, p)), p);
    // 앱이 직접 만든 스크립트·스타일은 버전 꼬리표를 붙인 주소로 보관한다.
    const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
    for (const p of bare.filter((p) => /^assets\/(js|css)\//.test(p)))
      assert(sw.includes(`v("${p}")`), "versioned entry expected: " + p);
    assert(!/skipWaiting/.test(sw.replace(/\/\/.*$/gm, "")), "no skipWaiting: open pages keep their version");
    pass(`kept list (${shell.length} app files) matches the files on disk; app scripts and styles are versioned`);

    // 2) 옛 버전 보관함은 지우고 다른 이름의 보관함은 건드리지 않는다.
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const pageErrors = [],
      external = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    context.on("request", (r) => {
      if (!r.url().startsWith(site) && !/^(blob|data):/.test(r.url())) external.push(r.url());
    });
    await page.goto(site + "qr.svg");
    await page.evaluate(async () => {
      await (await caches.open("padlet-app-0000.00.00")).put("old.txt", new Response("old"));
      await (await caches.open("someone-else")).put("keep.txt", new Response("keep"));
    });
    const ready = async (p = page) => {
      await p.waitForFunction(
        () => document.documentElement.dataset.appReady === "1",
      );
    };
    const kept = (p = page) =>
      p.evaluate(async () => {
        const out = {};
        for (const name of await caches.keys())
          out[name] = (await (await caches.open(name)).keys()).map((r) => r.url);
        return out;
      });
    await page.goto(base);
    await ready();
    await page.waitForFunction(
      () => document.getElementById("offlineStatus").textContent.length > 0,
    );
    assert.match(
      await page.locator("#offlineStatus").textContent(),
      /앱 파일을 이 기기에 보관.*올린 자료는 보관하지 않습니다/,
    );
    let caches = await kept();
    assert.deepEqual(Object.keys(caches).sort(), [CACHE, "someone-else"].sort());
    const keptPaths = caches[CACHE].map((u) => u.slice(site.length));
    assert.deepEqual(keptPaths.map((p) => p.split("?")[0]).sort(), [...bare].sort());
    // 앱이 직접 만든 스크립트·스타일은 화면이 요청하는 것과 같은 버전 꼬리표 주소로 들어 있다.
    for (const p of keptPaths.filter((p) => /^assets\/(js|css)\//.test(p)))
      assert(p.endsWith("?v=" + version), "kept without version: " + p);
    pass("service worker keeps exactly the listed app files; old app caches removed, unrelated cache untouched");

    // 3) 사용자가 올린 자료는 어디에도 보관하지 않는다.
    await page.locator("#attachments").setInputFiles(fixture("가상첨부.zip"));
    await page.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await page.waitForFunction(
      () => document.getElementById("metricTotal").textContent === "100",
    );
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#saveZip").click(),
    ]);
    await download.path();
    const storage = await page.evaluate(async () => {
      let hit = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          const body = await (await cache.match(request)).text();
          if (/가상 게시물 \d|가상 본문|source-\d/.test(body)) hit.push(request.url);
        }
      }
      return {
        hit,
        local: localStorage.length + sessionStorage.length,
        databases: indexedDB.databases ? (await indexedDB.databases()).length : 0,
      };
    });
    assert.deepEqual(storage, { hit: [], local: 0, databases: 0 });
    assert.deepEqual(Object.keys(await kept()).sort(), [CACHE, "someone-else"].sort());
    assert.equal((await kept())[CACHE].length, shell.length);
    pass("after importing and saving fictional data: no post text in any cache, no local/session storage, no IndexedDB");

    // 4) 인터넷이 되면 화면은 항상 새로 받는다(보관본을 먼저 쓰지 않는다).
    state.marker = "<!-- fresh-from-network -->";
    await page.reload();
    await ready();
    assert.match(await page.content(), /fresh-from-network/);
    pass("online: the page itself is fetched from the network, not from the kept copy");

    // 5) 인터넷을 끊어도 다시 열리고, 가져오기와 ZIP 만들기까지 된다.
    await context.setOffline(true);
    await page.reload();
    await ready();
    // 끊긴 상태에서는 설치할 때 보관한 화면이 나온다(방금의 표시는 없다).
    assert(!/fresh-from-network/.test(await page.content()));
    assert.equal(await page.locator("#appVersion").textContent(), "버전 " + version);
    assert.equal(await page.evaluate(() => document.fonts.check("700 16px Pretendard")), true);
    await page.locator("#dataFile").setInputFiles(fixture("가상100.xlsx"));
    await page.waitForFunction(
      () => document.getElementById("metricTotal").textContent === "100",
    );
    const [offlineZip] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#saveZip").click(),
    ]);
    assert((await fs.promises.stat(await offlineZip.path())).size > 1000);
    assert.match(await page.locator("#saveResult").textContent(), /다운로드가 시작되었습니다/);
    await page.locator("#qrApp").click();
    assert.equal(
      await page.locator("#qrDialog img").evaluate((img) => img.complete && img.naturalWidth > 0),
      true,
    );
    pass("offline (emulated): app reopens from kept files, fonts and QR load, XLSX import and ZIP creation work");
    await context.setOffline(false);
    state.marker = "";

    // 6) 새 버전이 올라와도 열려 있는 화면의 파일을 바꾸지 않고, 화면을 모두 닫은 뒤에 넘겨받는다.
    await page.reload();
    await ready();
    state.nextVersion = true;
    const waiting = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration.update();
      const next = registration.installing || registration.waiting;
      if (next && next.state !== "installed")
        await new Promise((resolve) =>
          next.addEventListener("statechange", () => next.state === "installed" && resolve()),
        );
      return { waiting: !!registration.waiting, active: registration.active?.state };
    });
    assert.deepEqual(waiting, { waiting: true, active: "activated" });
    caches = await kept();
    // 옛 보관함은 그대로 있고(열린 화면이 쓰는 중), 새 버전 보관함이 옆에 생겼다.
    assert.equal(caches[CACHE].length, shell.length);
    assert.equal(caches[CACHE + "-next"].length, shell.length);
    await page.close();
    const reopened = await context.newPage();
    reopened.on("pageerror", (e) => pageErrors.push(String(e)));
    await reopened.goto(base);
    await ready(reopened);
    // 열린 화면이 없어지면 새 버전이 넘겨받고 옛 보관함을 지운다.
    await reopened.waitForFunction(
      async (old) => !(await caches.keys()).includes(old),
      CACHE,
    );
    assert.deepEqual(Object.keys(await kept(reopened)).sort(), [CACHE + "-next", "someone-else"].sort());
    pass("a new version waits while a page is open (both kept side by side) and takes over after the pages close");

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
    pass("zero page errors and zero external requests");

    console.log(`\n${checks.length} checks passed (fictional data, local origin, emulated offline)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
