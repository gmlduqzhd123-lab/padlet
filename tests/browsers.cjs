// Developer-only smoke test (2026-12-18): the main paths of the app in another browser engine.
//   PADLET_BROWSER=firefox node tests/browsers.cjs     PADLET_BROWSER=webkit node tests/browsers.cjs
// Without PADLET_BROWSER it runs on Chromium (useful only to check this script itself).
// What is checked: start, CSV · EUC-KR CSV · XLSX import (worker and bundled reader), list and detail,
// ZIP download, pictures redrawn into a Word file (PNG, a sideways JPEG, GIF), print documents with pictures,
// the per-student bundle with Word files, the work file round trip, and that nothing is stored or sent.
// Fictional data only, local temporary HTTP origin, headless browser.
// Playwright's Firefox and WebKit builds are NOT the same as the Firefox and Safari on a real computer or phone
// (WebKit here runs on Linux, not iOS/macOS). Passing here does not replace a check on a real device.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  zlib = require("zlib"),
  assert = require("assert");
const { engine, engineName, asciiCopy } = require("./helpers.cjs");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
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
// 한 가지 색으로 채운 PNG(가상 그림). note를 주면 파일 속 정보(tEXt)로 넣는다.
function png(w, h, rgb, note) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes) => {
    let c = 0xffffffff;
    for (const x of bytes) c = table[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from(rgb)))]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    ...(note ? [chunk("tEXt", Buffer.from("Comment\0" + note, "latin1"))] : []),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const GIF = Buffer.from("47494638396101000100800000ffffff00000021f90401000000002c00000000010001000002024401003b", "hex");
const MARK_PNG = "SECRET-MARK-PNG",
  MARK_JPG = "SECRET-MARK-JPG";
// JPEG 맨 앞에 ‘오른쪽으로 눕혀 찍음(방향 6)’ 정보와 메모를 끼워 넣는다.
function tagJpeg(bytes) {
  const exif = Buffer.concat([
    Buffer.from("Exif\0\0", "latin1"),
    Buffer.from("4d4d002a00000008", "hex"),
    Buffer.from("0001", "hex"),
    Buffer.from("011200030000000100060000", "hex"),
    Buffer.from("00000000", "hex"),
  ]);
  const seg = (marker, data) => {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(data.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), len, data]);
  };
  return Buffer.concat([bytes.subarray(0, 2), seg(0xe1, exif), seg(0xfe, Buffer.from(MARK_JPG)), bytes.subarray(2)]);
}
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];
function jpegSize(b) {
  for (let i = 2; i < b.length - 8; ) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await engine.launch({ headless: true });
  const checks = [];
  const pass = (name) => {
    checks.push(name);
    console.log("PASS " + name);
  };
  try {
    const site = `http://127.0.0.1:${server.address().port}/repo/`;
    const { version } = versionTool.check();
    console.log(`engine: ${engineName} ${browser.version()}`);
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const pageErrors = [],
      external = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    page.on("dialog", (d) => d.accept());
    context.on("request", (r) => {
      if (!r.url().startsWith(site) && !/^(blob|data):/.test(r.url())) external.push(r.url());
    });
    await page.addInitScript(() => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls++;
      };
    });
    await page.goto(site + "index.html");
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    const text = (id) => page.locator("#" + id).textContent();
    const grab = async (target) => {
      const locator = typeof target === "string" ? page.locator(target) : target;
      const [download] = await Promise.all([page.waitForEvent("download"), locator.click()]);
      return fs.readFileSync(await download.path());
    };
    const unzip = (bytes) => Object.fromEntries(Object.entries(fflate.unzipSync(new Uint8Array(bytes))).map(([n, b]) => [n, Buffer.from(b)]));
    const home = async () => {
      await page.locator(".reset-btn:visible").first().click();
      await page.locator("#startScreen").waitFor({ state: "visible" });
    };
    const total = (n) => page.waitForFunction((n) => document.getElementById("metricTotal").textContent === String(n), n);
    const print = async (selector) => {
      const before = await page.evaluate(() => window.__printCalls);
      await page.locator(selector).click();
      await page.waitForFunction((n) => window.__printCalls > n, before);
    };
    const afterPrint = () => page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    // 한 군데가 실패해도 다음 확인을 이어 가서, 한 번 돌려 이 엔진에서 안 되는 곳을 모두 본다.
    const failed = [];
    const step = async (run) => {
      try {
        await run();
      } catch (error) {
        failed.push(error);
        console.log("FAIL " + String(error.message || error).split("\n")[0]);
        console.error(error);
      }
    };

    // 1) 앱이 이 엔진에서 뜬다.
    await step(async () => {
      assert.equal(await page.locator('meta[name="app-version"]').getAttribute("content"), version);
      assert(await page.locator("#startScreen").isVisible());
      assert(await page.locator("#loadSampleBtn").isVisible());
      pass(`${engineName}: the app starts (version ${version}) and the start screen is shown`);
    });

    // 2) CSV · EUC-KR CSV · XLSX 가져오기(작업 스레드와 포함한 엑셀 읽기 라이브러리).
    await step(async () => {
      await page.setInputFiles("#dataFile", fixture("가상100.csv"));
      await page.locator("#resultScreen").waitFor({ state: "visible" });
      await total(100);
      assert.equal(await page.locator("#posts .post").count(), 100);
      await home();
      await page.setInputFiles("#dataFile", fixture("가상_euckr.csv"));
      await page.locator("#resultScreen").waitFor({ state: "visible" });
      await page.locator("#posts .post").first().waitFor();
      const euckr = await page.locator("#posts").textContent();
      assert(/[가-힣]{2,}/.test(euckr) && !euckr.includes("\uFFFD"), "EUC-KR text is read as Korean: " + euckr.slice(0, 80));
      await home();
      await page.setInputFiles("#dataFile", fixture("가상100.xlsx"));
      await page.locator("#resultScreen").waitFor({ state: "visible" });
      await total(100);
      pass("import: CSV (100 posts), EUC-KR CSV (Korean text intact) and XLSX (100 posts)");
    });

    // 3) 목록과 상세, 검색.
    await step(async () => {
      const picked = await page.locator("#posts .post button").nth(2).textContent();
      await page.locator("#posts .post button").nth(2).click();
      await page.waitForFunction((t) => document.getElementById("detail").textContent.includes(t), picked);
      await page.locator("#search").fill(picked);
      await page.waitForFunction(() => document.querySelectorAll("#posts .post").length < 100);
      assert((await page.locator("#posts .post").count()) >= 1);
      await page.locator("#search").fill("");
      await page.waitForFunction(() => document.querySelectorAll("#posts .post").length === 100);
      pass("list, detail and search work");
    });

    // 4) ZIP 다운로드: 받아서 풀어 본다.
    await step(async () => {
      const zip = unzip(await grab("#saveZip"));
      const zipNames = Object.keys(zip);
      assert(zipNames.length > 5 && zipNames.some((n) => n.startsWith("00_안내와목록/")), zipNames.slice(0, 6).join(" | "));
      const listing = zipNames.find((n) => n.endsWith(".csv"));
      assert(listing && zip[listing].subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), "the CSV list carries a BOM");
      assert.match(await text("saveResult"), /다운로드가 시작되었습니다/);
      assert.doesNotMatch(await text("saveResult"), /저장했습니다|저장 완료/);
      await home();
      pass(`ZIP download: ${zipNames.length} files with Korean folder names, reported as started only`);
    });

    // 5) 그림을 워드 문서에 넣기: 다시 그려서 넣는다(이 엔진의 그림 해석·그리기·내보내기).
    await step(async () => {
      const jpeg = await page.evaluate(async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 300;
        canvas.height = 100;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#3a7";
        ctx.fillRect(0, 0, 300, 100);
        ctx.fillStyle = "#fd4";
        ctx.fillRect(0, 0, 100, 50);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
        return [blob.type, [...new Uint8Array(await blob.arrayBuffer())]];
      });
      assert.equal(jpeg[0], "image/jpeg");
      const source = {
        "메모.png": png(600, 360, [120, 180, 110], MARK_PNG),
        "큰그림.png": png(2400, 1200, [200, 120, 90]),
        "눕힌사진.jpg": tagJpeg(Buffer.from(jpeg[1])),
        "움직임.gif": GIF,
        "가짜.png": Buffer.from("fictional bytes, not a picture"),
      };
      const picRows = ["제목,본문,작성자,첨부", ...Object.keys(source).map((n, i) => `그림 글 ${i + 1},가상 본문,${i % 2 ? "나래" : "가온"},${n}`)];
      await page.setInputFiles("#attachments", Object.entries(source).map(([n, buffer]) => ({ name: n, mimeType: "application/octet-stream", buffer })));
      await page.setInputFiles("#dataFile", { name: "pictures.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + picRows.join("\n")) });
      await total(5);
      await page.locator("#bookDrawer > summary").click();
      await page.locator("#bookOutline li").first().waitFor();
      const book = unzip(await grab("#bookDocx"));
      const bookStatus = await text("bookStatus");
      const main = book["word/document.xml"].toString("utf8");
      const rels = Object.fromEntries([...book["word/_rels/document.xml.rels"].toString("utf8").matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
      const media = Object.fromEntries(
        [...main.matchAll(/descr="([^"]*)"\/><pic:cNvPicPr\/>.*?r:embed="([^"]+)"/g)].map((m) => [m[1], book["word/" + rels[m[2]]]]),
      );
      assert.deepEqual(Object.keys(media), ["메모.png", "큰그림.png", "눕힌사진.jpg", "움직임.gif"], bookStatus);
      assert.deepEqual(pngSize(media["메모.png"]), [600, 360]);
      assert(!media["메모.png"].includes(MARK_PNG), "file comments are not carried over");
      assert.deepEqual(pngSize(media["큰그림.png"]), [1600, 800], "long side capped at 1600px");
      assert.equal(media["눕힌사진.jpg"].subarray(0, 3).toString("hex"), "ffd8ff");
      assert.deepEqual(jpegSize(media["눕힌사진.jpg"]), [100, 300], "a sideways photo stands upright");
      assert(!media["눕힌사진.jpg"].includes(MARK_JPG) && !media["눕힌사진.jpg"].includes("Exif"));
      assert(media["움직임.gif"].equals(GIF));
      assert.match(bookStatus, /_문집\.docx' 다운로드가 시작되었습니다\. \(글 5편, 그림 4장\).*그림 1장은 열 수 없어 뺐습니다\(가짜\.png\)\./);
      assert(!/<w:hyperlink|w:instrText|<script/i.test(main));
      pass("Word file with pictures: PNG redrawn without its comment, 2400px picture capped at 1600px, sideways JPEG upright without EXIF, GIF kept, unreadable file left out and named");
    });

    // 6) 인쇄 전용 문서: 글모음과, 그림이 든 문집(그림은 blob 주소로만 그린다).
    await step(async () => {
      await print("#printDocBtn");
      assert.equal(await page.locator("#printDoc > article").count(), 5);
      await afterPrint();
      await print("#bookPrint");
      await page.waitForFunction(() => document.querySelectorAll("#printDoc img").length >= 4);
      const drawn = await page.evaluate(() => [...document.querySelectorAll("#printDoc img")].map((i) => [i.naturalWidth > 0, i.src.startsWith("blob:")]));
      assert(drawn.length >= 4 && drawn.every(([ok, blob]) => ok && blob), JSON.stringify(drawn));
      assert((await page.locator("#printDoc .book-cover").count()) === 1);
      await afterPrint();
      pass(`print documents: 5 pieces in the plain one; the book has a cover and ${drawn.length} pictures that this engine drew`);
    });

    // 7) 학생별 묶음(ZIP)과 학생 한 명의 워드 문서.
    await step(async () => {
      await page.locator("#folioDrawer > summary").click();
      await page.locator("#folioList li").first().waitFor();
      const folio = unzip(await grab("#folioZip"));
      assert.deepEqual(
        Object.keys(folio).filter((n) => /_글모음\.(docx|html|txt)$/.test(n)),
        ["01_가온/가온_글모음.docx", "01_가온/가온_글모음.html", "01_가온/가온_글모음.txt", "02_나래/나래_글모음.docx", "02_나래/나래_글모음.html", "02_나래/나래_글모음.txt"],
      );
      assert(folio["01_가온/가온_글모음.html"].toString("utf8").includes("data:image/png;base64,"));
      const one = await grab(page.locator("#folioList li").first().getByRole("button", { name: "가온: 워드 받기" }));
      assert(one.equals(folio["01_가온/가온_글모음.docx"]), "the single Word file equals the one in the bundle");
      const oneParts = unzip(one);
      assert(Object.keys(oneParts).filter((n) => n.startsWith("word/media/")).length >= 2);
      assert(oneParts["word/document.xml"].toString("utf8").includes(">가온<") && !oneParts["word/document.xml"].toString("utf8").includes(">나래<"));
      pass("per-student bundle: HTML, TXT and Word for each student; one student's Word file alone is the same file");
    });

    // 8) 이어하기 파일로 저장했다가 다시 연다.
    await step(async () => {
      await page.locator("#exportName").fill("가상 다른브라우저");
      const work = await grab("#saveWork");
      assert.equal(JSON.parse(work.toString("utf8").replace(/^\uFEFF/, "")).exportName, "가상 다른브라우저");
      await home();
      await page.setInputFiles("#dataFile", { name: "work.json", mimeType: "application/json", buffer: work });
      await page.locator("#resultScreen").waitFor({ state: "visible" });
      await total(5);
      assert.equal(await page.locator("#exportName").inputValue(), "가상 다른브라우저");
      pass("work file: saved, reopened, the 5 posts and the save name come back");
    });

    // 9) 브라우저에 남기거나 다른 곳에 보낸 것이 없다.
    await step(async () => {
      const stored = await page.evaluate(async () => ({
        local: localStorage.length,
        session: sessionStorage.length,
        cookies: document.cookie,
        caches: (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat().filter((u) => /가온|나래|pictures|work\.json/.test(decodeURIComponent(u))),
      }));
      assert.deepEqual(stored, { local: 0, session: 0, cookies: "", caches: [] });
      assert.deepEqual(external, []);
      assert.deepEqual(pageErrors, []);
      pass("nothing in localStorage, sessionStorage, cookies or the app-file cache about the data; zero outside requests; zero page errors");
    });

    if (failed.length) throw Error(`${failed.length} of ${checks.length + failed.length} checks failed on ${engineName}`);
    console.log(`\n${checks.length} checks passed on ${engineName} (fictional data, local origin, headless; not a real Firefox/Safari device)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
