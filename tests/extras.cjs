// Developer-only regression checks (2026-12-15): author anonymising, per-author collections,
// sharing notice, the scope of the author display option, and folder saves (the main save and the
// rewrite bundle) with a MOCK directory picker, including simulated write failures.
// Fictional data only. The mock is a fake in-memory folder: not a real OS folder permission or disk write.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
// 다른 개발 환경에서는 PLAYWRIGHT_PATH로 Playwright 위치를 지정한다. 앱 실행 의존성이 아니다.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const { openDrawer, openSaveOptions } = require("./helpers.cjs");
const root = path.resolve(__dirname, "..");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
// 일부 헤드리스 환경은 한글 경로의 파일 선택을 조용히 무시하므로 ASCII 이름의 임시 사본을 쓴다.
const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "padlet-extras-"));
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
      acceptDownloads: true,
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
    // 메모리 안의 가짜 폴더. 실제 OS 폴더 선택·권한·디스크 쓰기를 대신하지 않는다.
    // window.__failWrite에 정규식을 넣으면 경로가 맞는 파일의 쓰기를 실패한 것처럼 흉내 낸다.
    await page.addInitScript(() => {
      const makeDir = (name, prefix = "") => {
        const dirs = new Map(),
          files = new Map();
        return {
          name,
          dirs,
          files,
          async getDirectoryHandle(child, options = {}) {
            if (!dirs.has(child)) {
              if (!options.create)
                throw new DOMException("missing", "NotFoundError");
              dirs.set(child, makeDir(child, prefix + child + "/"));
            }
            return dirs.get(child);
          },
          async getFileHandle(child) {
            return {
              async createWritable() {
                if (window.__failWrite?.test(prefix + child))
                  throw new DOMException("mock quota", "QuotaExceededError");
                let data = null;
                return {
                  async write(bytes) {
                    data = bytes;
                  },
                  async close() {
                    files.set(child, data);
                  },
                  async abort() {},
                };
              },
            };
          },
        };
      };
      window.__mockRoot = makeDir("가상폴더");
      window.__pickerMode = "ok";
      window.showDirectoryPicker = async () => {
        if (window.__pickerMode === "cancel")
          throw new DOMException("cancel", "AbortError");
        return window.__mockRoot;
      };
      window.__tree = () => {
        const walk = (dir, prefix) => [
          ...[...dir.files.keys()].map((f) => prefix + f),
          ...[...dir.dirs].flatMap(([n, d]) => walk(d, prefix + n + "/")),
        ];
        return walk(window.__mockRoot, "");
      };
      // 가짜 폴더에 ‘닫힌’ 파일의 내용을 글자로 읽는다.
      window.__read = (path) => {
        const parts = path.split("/");
        let dir = window.__mockRoot;
        for (const part of parts.slice(0, -1)) dir = dir.dirs.get(part);
        return new TextDecoder().decode(dir.files.get(parts.at(-1)));
      };
      // 같은 파일의 앞 세 바이트(엑셀이 한글을 바로 읽게 하는 BOM이 있는지 본다).
      window.__head = (path) => {
        const parts = path.split("/");
        let dir = window.__mockRoot;
        for (const part of parts.slice(0, -1)) dir = dir.dirs.get(part);
        return [...dir.files.get(parts.at(-1)).slice(0, 3)];
      };
    });
    await page.goto(base);
    await page.waitForFunction(
      () => !document.getElementById("dataFile").disabled,
    );
    await page.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 100,
    );
    await idle(page);
    const saveZip = async () => {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.locator("#saveZip").click(),
      ]);
      const zip = fflate.unzipSync(
        new Uint8Array(fs.readFileSync(await download.path())),
      );
      return {
        zip,
        names: Object.keys(zip),
        text: (name) => new TextDecoder().decode(zip[name]),
        all: () =>
          Object.keys(zip)
            .map((name) => name + "\n" + new TextDecoder().decode(zip[name]))
            .join("\n"),
      };
    };
    const REAL = "가상 작성자";

    // 작성자별 글모음: 파일명은 W-번호만, 이름은 파일 안에만.
    assert.match(
      await page.locator("#savePrivacyNote").textContent(),
      /작성자 이름이 그대로 들어갑니다/,
    );
    let out = await saveZip();
    const authorFiles = out.names
      .filter((n) => n.startsWith("02_줄글정리/작성자별_글모음/"))
      .sort();
    assert.deepEqual(authorFiles, [
      "02_줄글정리/작성자별_글모음/W-001.md",
      "02_줄글정리/작성자별_글모음/W-002.md",
      "02_줄글정리/작성자별_글모음/작성자_목록.md",
    ]);
    assert(!out.names.some((n) => n.includes(REAL)));
    const index = out.text("02_줄글정리/작성자별_글모음/작성자_목록.md");
    assert.match(index, /원본에 작성자 정보 없음 · 게시물 50개/);
    assert.match(index, /가상 작성자 · 게시물 50개/);
    assert.equal(
      JSON.parse(out.text("01_원문/원문데이터.json")).authorsAnonymized,
      false,
    );
    pass("per-author collections use W-numbers in file names; names only inside files");

    // 작성자 가리기: 모든 출력 파일에서 작성자 칸이 ‘작성자N’으로 바뀐다. 화면 목록은 원래 이름.
    await openSaveOptions(page);
    await page.locator("#anonymizeAuthors").check();
    assert.match(
      await page.locator("#savePrivacyNote").textContent(),
      /제목·본문·댓글·첨부 파일 안에 적힌 이름은 그대로/,
    );
    await openDrawer(page);
    const organized = await page.locator("#organized").textContent();
    assert(organized.includes("작성자: 작성자1") && !organized.includes(REAL));
    await page.locator(".post button").nth(1).click();
    assert.match(await page.locator("#detail pre").textContent(), /작성자: 작성자1/);
    assert.match(await page.locator(".post").nth(1).textContent(), /가상 작성자/);
    out = await saveZip();
    assert(!out.all().includes(REAL), "가린 작성자 이름이 출력물에 남음");
    const data = JSON.parse(out.text("01_원문/원문데이터.json"));
    assert.equal(data.authorsAnonymized, true);
    assert.equal(data.posts[1].authorOriginal, "작성자1");
    assert.equal(data.posts[0].authorOriginal, null);
    assert.match(out.text("00_안내와목록/읽어주세요.txt"), /이름 대응표는 저장하지 않았습니다/);
    assert.match(out.text("00_안내와목록/게시물목록.csv"), /작성자1/);
    await page.evaluate(() => {
      window.print = () => {};
    });
    await page.locator("#printDocBtn").click();
    const printed = await page.locator("#printDoc").textContent();
    assert(printed.includes("작성자: 작성자1") && !printed.includes(REAL));
    pass("anonymising replaces author fields in every export, copy and print; list still shows real names");

    // 작성자 표시를 끄면 작성자별 글모음을 만들지 않는다.
    await page.locator("#showAuthor").uncheck();
    assert.equal(
      await page.locator("#saveOptionsSummary").textContent(),
      "글모음 작성자 줄 숨김 · 이름 가림 · 작성일 표시",
    );
    out = await saveZip();
    assert(!out.names.some((n) => n.includes("작성자별_글모음")));
    assert(!out.text("02_줄글정리/전체_글모음.txt").includes("작성자:"));
    assert.match(
      out.text("00_안내와목록/읽어주세요.txt"),
      /작성자 표시 끔: 02_줄글정리의 글모음 문서에는 작성자 줄을 넣지 않았고[^\n]*게시물목록\.csv와 01_원문\/원문데이터\.json에는 작성자 칸이 ‘작성자N’으로 들어 있습니다/,
    );
    assert(!out.all().includes(REAL));
    pass("author display off omits per-author collections");

    // ‘작성자’ 표시 끔은 글모음 문서에만 해당한다: 이름 가리기를 켜지 않으면 목록과 원문 데이터에는
    // 작성자 이름이 남고(원문 추적), 화면 요약·안내문·읽어주세요.txt가 그 범위를 그대로 말한다.
    await page.locator("#anonymizeAuthors").uncheck();
    assert.equal(
      await page.locator("#saveOptionsSummary").textContent(),
      "글모음 작성자 줄 숨김 · 작성일 표시",
    );
    const scopeNote = await page.locator("#savePrivacyNote").textContent();
    assert.match(scopeNote, /글모음 문서\(저장·복사·인쇄\)에서는 작성자 줄이 빠집니다/);
    assert.match(scopeNote, /게시물목록\.csv와 원문데이터\.json에는 작성자 이름이 그대로/);
    assert.match(scopeNote, /‘작성자 이름 가리기’를 켜세요/);
    out = await saveZip();
    const withNames = out.names.filter((n) =>
      new TextDecoder().decode(out.zip[n]).includes(REAL),
    );
    assert.deepEqual(withNames.sort(), [
      "00_안내와목록/게시물목록.csv",
      "01_원문/원문데이터.json",
    ]);
    assert(!out.text("02_줄글정리/전체_글모음.txt").includes("작성자:"));
    const readme = out.text("00_안내와목록/읽어주세요.txt");
    assert.match(
      readme,
      /작성자 표시 끔: [^\n]*게시물목록\.csv와 01_원문\/원문데이터\.json에는 작성자 칸이 원래 이름 그대로 들어 있습니다\. 파일에서 이름을 빼려면 앱의 ‘작성자 이름 가리기’를 켜고 다시 저장하세요\./,
    );
    assert.equal(
      JSON.parse(out.text("01_원문/원문데이터.json")).posts[1].authorOriginal,
      REAL,
    );
    // 저장할 글에 작성자가 하나도 없으면(작성자 없는 글만 체크) 화면 안내도 ‘이름이 그대로 들어간다’고 하지 않는다.
    // 읽어주세요.txt와 같은 기준이며, 실제 파일에도 이름이 없다.
    await page.locator("#selectNone").click();
    await page.locator(".post input").first().check();
    const noAuthorNote = await page.locator("#savePrivacyNote").textContent();
    assert.match(noAuthorNote, /글모음 문서\(저장·복사·인쇄\)에서는 작성자 줄이 빠집니다/);
    assert.match(noAuthorNote, /저장할 글에는 작성자 정보가 없어 게시물목록\.csv와 원문데이터\.json의 작성자 칸도 비어 있습니다/);
    assert(!noAuthorNote.includes("작성자 이름이 그대로"), noAuthorNote);
    const noAuthorOut = await saveZip();
    assert.equal(JSON.parse(noAuthorOut.text("01_원문/원문데이터.json")).posts.length, 1);
    assert(!noAuthorOut.all().includes(REAL));
    const noAuthorReadme = noAuthorOut.text("00_안내와목록/읽어주세요.txt");
    assert.match(noAuthorReadme, /작성자 표시 끔: [^\n]*작성자별 글모음도 만들지 않았습니다\.(\n|$)/);
    assert(!noAuthorReadme.includes("원래 이름 그대로"));
    // 작성자가 있는 글을 다시 체크하면 원래 안내로 돌아온다.
    await page.locator("#selectAll").click();
    assert.match(
      await page.locator("#savePrivacyNote").textContent(),
      /게시물목록\.csv와 원문데이터\.json에는 작성자 이름이 그대로/,
    );
    await page.locator("#showAuthor").check();
    assert.equal(
      await page.locator("#saveOptionsSummary").textContent(),
      "작성자 표시 · 작성일 표시",
    );
    assert.match(
      await page.locator("#savePrivacyNote").textContent(),
      /작성자 이름이 그대로 들어갑니다/,
    );
    // ‘작성자’ 표시를 켜 둔 채로도, 저장할 글에 작성자가 하나도 없으면 ‘작성자 이름이 들어간다’고 하지 않는다.
    await page.locator("#selectNone").click();
    await page.locator(".post input").first().check();
    const shownNoAuthorNote = await page.locator("#savePrivacyNote").textContent();
    assert.match(shownNoAuthorNote, /^저장·복사·인쇄 문서에는 원문이 그대로 들어갑니다\. 저장할 글에는 작성자 정보가 없지만 제목·본문에 적힌 이름은 그대로이니, 다른 사람과 공유하기 전에 내용을 확인하세요\./);
    assert.match(shownNoAuthorNote, /표시·저장 옵션/);
    assert(!shownNoAuthorNote.includes("작성자 이름이 그대로"), shownNoAuthorNote);
    await page.locator("#selectAll").click();
    assert.match(await page.locator("#savePrivacyNote").textContent(), /원문과 작성자 이름이 그대로 들어갑니다/);
    out = await saveZip();
    assert(!out.text("00_안내와목록/읽어주세요.txt").includes("작성자 표시 끔"));
    pass("author display off is scoped to the collections: summary, notice and 읽어주세요 say the list CSV and JSON keep names unless anonymised");

    // 폴더에 직접 저장(가짜 폴더 · 쓰기 실패는 흉내): 전부 성공, 일부 실패, 목록 파일까지 실패, 전부 실패.
    // 실제 OS 폴더·권한·디스크에서 확인한 것이 아니다.
    const folderSave = async (failPattern) => {
      await page.evaluate((pattern) => {
        window.__failWrite = pattern ? new RegExp(pattern) : null;
        document.getElementById("saveResult").textContent = "";
      }, failPattern);
      await page.locator("#saveFolder").click();
      await page.waitForFunction(() =>
        /저장했습니다|못했습니다/.test(
          document.getElementById("saveResult").textContent,
        ),
      );
      await idle(page);
      const message = await page.locator("#saveResult").textContent();
      const folder = message.match(/'가상폴더\/([^']+_패들렛정리_\d+)'/)[1];
      const onDisk = (await page.evaluate(() => window.__tree()))
        .filter((f) => f.startsWith(folder + "/"))
        .map((f) => f.slice(folder.length + 1));
      const read = (name) =>
        page.evaluate((f) => window.__read(f), folder + "/" + name);
      const head = (name) =>
        page.evaluate((f) => window.__head(f), folder + "/" + name);
      await page.evaluate(() => (window.__failWrite = null));
      return { message, onDisk, read, head };
    };
    const savedCount = (message) =>
      Number(message.match(/파일 (\d+)개를 저장했/)[1]);
    const expectedFiles = out.names.length; // 같은 선택·옵션으로 방금 만든 ZIP의 파일 수

    // (1) 전부 성공: 초록 체크와 실제로 닫힌 파일 수.
    let saved = await folderSave(null);
    assert.match(
      saved.message,
      /^✅ '가상폴더\/virtual_패들렛정리_\d+' 폴더에 파일 \d+개를 저장했습니다!$/,
    );
    assert.equal(savedCount(saved.message), saved.onDisk.length);
    assert.equal(saved.onDisk.length, expectedFiles);
    let manifest = JSON.parse(await saved.read("00_안내와목록/manifest.json"));
    assert.equal(manifest.diskConfirmed, true);
    assert.equal(
      new Set(manifest.records.map((r) => r.path)).size,
      manifest.records.length,
    );
    // manifest는 자신을 뺀 모든 파일(수집결과.json 포함)을 저장으로 적는다.
    assert.equal(manifest.records.length, saved.onDisk.length - 1);
    assert(manifest.records.every((r) => r.status === "saved"));
    assert(manifest.records.some((r) => r.path === "00_안내와목록/수집결과.json"));
    pass("FAKE folder save, all writes ok: green check with the number of files actually closed");

    // (2) 일부 실패(파일 2개): 초록 체크 없이 몇 개를 썼고 몇 개를 못 썼는지, 어떤 파일인지, 목록이 어디 있는지.
    saved = await folderSave("게시물별/P-0002_");
    assert(!saved.message.includes("✅"), saved.message);
    assert.match(
      saved.message,
      new RegExp(
        `^⚠️ '가상폴더/virtual_패들렛정리_\\d+' 폴더에 파일 ${expectedFiles - 2}개를 저장했지만 2개는 저장하지 못했습니다\\.`,
      ),
    );
    assert.equal(savedCount(saved.message), saved.onDisk.length);
    assert.match(saved.message, /저장하지 못한 파일: 01_원문\/게시물별\/P-0002_[^,\n]+, 02_줄글정리\/게시물별\/P-0002_[^,\n]+\n/);
    assert.match(saved.message, /목록은 폴더 안 ‘00_안내와목록\/미확보자료\.csv’의 ‘쓰기 실패’ 줄에도 적어 두었습니다/);
    assert.match(saved.message, /\[📦 ZIP 파일로 받기\]/);
    const failureList = await saved.read("00_안내와목록/미확보자료.csv");
    const failureRows = failureList.split("\r\n").filter((line) => line.includes("쓰기 실패"));
    assert.equal(failureRows.length, 2);
    // 다시 쓴 목록도 처음 것처럼 BOM으로 시작하고, 실패 줄은 머리글(첨부ID·게시물ID·참조·상태·사유·다음 행동)의 칸에 맞는다.
    assert.deepEqual(await saved.head("00_안내와목록/미확보자료.csv"), [0xef, 0xbb, 0xbf]);
    assert.match(failureList.split("\r\n")[0], /^"첨부ID","게시물ID","참조","상태","사유","다음 행동"$/);
    assert.match(failureRows[0], /^"","","01_원문\/게시물별\/P-0002_[^"]+","쓰기 실패","[^"]+","[^"]+"$/);
    assert(failureRows[0].includes("01_원문/게시물별/P-0002_") && failureRows[1].includes("02_줄글정리/게시물별/P-0002_"));
    manifest = JSON.parse(await saved.read("00_안내와목록/manifest.json"));
    assert.equal(manifest.diskConfirmed, false);
    assert.equal(manifest.records.filter((r) => r.status === "failed").length, 2);
    assert.equal(
      new Set(manifest.records.map((r) => r.path)).size,
      manifest.records.length,
      "다시 쓴 미확보자료.csv를 두 번 적지 않는다",
    );
    const collected = JSON.parse(await saved.read("00_안내와목록/수집결과.json"));
    assert.equal(collected.writeFailures, 2);
    // 수집결과.json·manifest.json 자신은 이 숫자에 들어가지 않는다.
    assert.equal(collected.filesSaved, saved.onDisk.length - 2);
    pass("FAKE folder save, 2 simulated write failures: no green check; says saved/failed counts, the failed paths and where the list is; each path counted once");

    // (3) 실패가 많으면 앞의 세 개만 보여 주고 나머지는 개수로 말한다.
    saved = await folderSave("^[^/]+/02_줄글정리/게시물별/");
    assert.match(saved.message, /파일 \d+개를 저장했지만 100개는 저장하지 못했습니다\./);
    assert.match(saved.message, /저장하지 못한 파일: [^,\n]+, [^,\n]+, [^,\n]+ 외 97개\n/);
    assert.equal(savedCount(saved.message), saved.onDisk.length);
    pass("FAKE folder save, 100 simulated failures: first three paths shown, the rest as a count");

    // (4) 목록 파일(미확보자료.csv)을 다시 쓰지 못하면 목록이 있다고 말하지 않는다.
    saved = await folderSave("게시물별/P-0002_|미확보자료");
    assert(!saved.message.includes("✅"));
    assert.match(saved.message, /개를 저장했지만 3개는 저장하지 못했습니다/);
    assert.match(saved.message, /목록 파일\(00_안내와목록\/미확보자료\.csv\)에는 적지 못했습니다/);
    assert(!saved.message.includes("적어 두었습니다"));
    assert(!saved.onDisk.includes("00_안내와목록/미확보자료.csv"));
    assert.equal(savedCount(saved.message), saved.onDisk.length);
    pass("FAKE folder save, failure list itself not written: the message does not point to a list");

    // (4-2) 맨 끝에 쓰는 수집결과.json만 못 쓴 경우: 화면과 폴더에 남는 manifest.json이 같은 말을 한다.
    saved = await folderSave("수집결과");
    assert(!saved.message.includes("✅"));
    assert.match(saved.message, /개를 저장했지만 1개는 저장하지 못했습니다\.\n저장하지 못한 파일: 00_안내와목록\/수집결과\.json\n/);
    assert.equal(savedCount(saved.message), saved.onDisk.length);
    assert(!saved.onDisk.includes("00_안내와목록/수집결과.json"));
    manifest = JSON.parse(await saved.read("00_안내와목록/manifest.json"));
    assert.equal(manifest.diskConfirmed, false, "못 쓴 파일이 있으면 manifest도 저장 확인이라고 적지 않는다");
    assert.deepEqual(
      manifest.records.filter((r) => r.status === "failed").map((r) => r.path),
      ["00_안내와목록/수집결과.json"],
    );
    // manifest.json 자신의 결과는 그 안에 적을 수 없고, 그 사실을 파일이 밝힌다.
    assert(!manifest.records.some((r) => r.path === "00_안내와목록/manifest.json"));
    assert.match(manifest.recordsNote, /manifest\.json\) 자신의 쓰기 결과는 여기에 적을 수 없어 records에 없습니다/);
    assert.equal(manifest.records.length, saved.onDisk.length);
    pass("FAKE folder save, only 수집결과.json fails: the manifest left in the folder records the failure (diskConfirmed false), matching the screen");

    // (5) 전부 실패: 저장했다는 말도 초록 체크도 없다.
    saved = await folderSave(".");
    assert(!saved.message.includes("✅"));
    assert(!/저장했습니다/.test(saved.message), saved.message);
    assert.match(
      saved.message,
      new RegExp(
        `^⚠️ '가상폴더/virtual_패들렛정리_\\d+' 폴더는 만들었지만 파일을 하나도 저장하지 못했습니다\\(${expectedFiles}개 모두 쓰기 실패\\)\\.`,
      ),
    );
    assert.deepEqual(saved.onDisk, []);
    assert.equal(await page.locator(".post").count(), 100);
    pass("FAKE folder save, every write fails: says nothing was saved (no green check, no file count)");

    // 취소하면 아무것도 만들지 않고, 안내가 가리키는 버튼 이름이 실제 버튼과 같다.
    const treeBefore = await page.evaluate(() => window.__tree().length);
    await page.evaluate(() => (window.__pickerMode = "cancel"));
    await page.locator("#saveFolder").click();
    await page.waitForFunction(() =>
      /폴더 선택이 취소/.test(document.getElementById("saveResult").textContent),
    );
    assert(
      (await page.locator("#saveResult").textContent()).includes(
        `[${(await page.locator("#saveZip").textContent()).trim()}]`,
      ),
    );
    assert.equal(await page.evaluate(() => window.__tree().length), treeBefore);
    await page.evaluate(() => (window.__pickerMode = "ok"));
    await page.evaluate(() => window.__mockRoot.dirs.clear());
    pass("FAKE folder picker cancelled: nothing written; the message names the real ZIP button");

    // 재창작 묶음 폴더 저장(가짜 폴더): 새 하위 폴더에만 쓰고 닫힌 파일만 저장으로 센다.
    await page.evaluate(() => {
      window.__mockRoot.dirs.set("기존폴더", {
        name: "기존폴더",
        dirs: new Map(),
        files: new Map([["keep.txt", "old"]]),
      });
    });
    await page.locator("#selectNone").click();
    await page.locator(".post input").first().check();
    await page.locator("#rewritePrep > summary").click();
    await page.locator("#rewriteBuild").click();
    assert.equal(await page.locator(".rewrite-card").count(), 1);
    assert(await page.locator("#rewriteFolder").isDisabled());
    await page.locator(".rewrite-reviewed").check();
    await page.locator("#rewriteMaskConfirm").check();
    assert(await page.locator("#rewriteFolder").isEnabled());
    await page.evaluate(() => (window.__pickerMode = "cancel"));
    await page.locator("#rewriteFolder").click();
    await page.waitForFunction(() =>
      /폴더 선택이 취소/.test(
        document.getElementById("rewriteStatus").textContent,
      ),
    );
    assert.deepEqual(await page.evaluate(() => window.__tree()), [
      "기존폴더/keep.txt",
    ]);
    assert.equal(await page.locator(".rewrite-reviewed").isChecked(), true);
    await page.evaluate(() => (window.__pickerMode = "ok"));
    await page.locator("#rewriteFolder").click();
    await page.waitForFunction(() =>
      /파일 4개를 저장/.test(
        document.getElementById("rewriteStatus").textContent,
      ),
    );
    const tree = await page.evaluate(() => window.__tree());
    assert.equal(tree.length, 5);
    assert(tree.includes("기존폴더/keep.txt"));
    const written = tree.filter((p) => p !== "기존폴더/keep.txt");
    for (const p of written)
      assert.match(
        p,
        /^virtual_재창작준비_\d+\/05_재창작준비\/(CODEX_REWRITE_PROMPT\.txt|sources\.md|selected-posts\.json|review-checklist\.md)$/,
      );
    pass("MOCK folder save writes 4 bundle files into a new subfolder only; cancel keeps review state");

    // 재창작 묶음 폴더 저장(가짜 폴더)에서 쓰기가 실패하면 저장했다고만 말하지 않는다.
    const rewriteSave = async (failPattern) => {
      await page.evaluate((pattern) => {
        window.__failWrite = new RegExp(pattern);
        document.getElementById("rewriteStatus").textContent = "";
      }, failPattern);
      await page.locator("#rewriteFolder").click();
      await page.waitForFunction(() =>
        /저장했|못했습니다/.test(
          document.getElementById("rewriteStatus").textContent,
        ),
      );
      await page.evaluate(() => (window.__failWrite = null));
      return page.locator("#rewriteStatus").textContent();
    };
    let rewriteMessage = await rewriteSave("sources\\.md$");
    assert.match(
      rewriteMessage,
      /^⚠️ ‘가상폴더\/virtual_재창작준비_\d+’ 폴더에 파일 3개를 저장했지만 1개는 저장하지 못했습니다\(쓰기 실패: 05_재창작준비\/sources\.md\)\. 묶음이 온전하지 않습니다\./,
    );
    rewriteMessage = await rewriteSave(".");
    assert.match(
      rewriteMessage,
      /^⚠️ ‘가상폴더\/virtual_재창작준비_\d+’ 폴더는 만들었지만 파일을 하나도 저장하지 못했습니다\(4개 모두 쓰기 실패\)\./,
    );
    assert(!/저장했습니다/.test(rewriteMessage));
    assert.equal(await page.locator(".rewrite-reviewed").isChecked(), true);
    assert.equal(
      (await page.locator("#rewriteDownload").textContent()).trim(),
      "재창작 묶음 ZIP 받기",
    );
    pass("MOCK rewrite-bundle folder save with simulated failures: partial and total failure are said plainly; review state kept");

    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    pass("zero page errors and zero external requests");
    fs.mkdirSync(path.join(root, "test-results"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "test-results/extras-results.json"),
      JSON.stringify(
        {
          date: new Date().toISOString().slice(0, 10),
          url: base,
          status: "PASS",
          browser: await browser.version(),
          input: "fictional CSV fixture; directory picker is a mock",
          realFolderPicker: "NOT_RUN",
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
