// Developer-only regression checks (2026-12-15): author anonymising, per-author collections,
// sharing notice, and rewrite-bundle folder save with a MOCK directory picker.
// Fictional data only. The mock is not a real OS folder permission or disk write.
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
    await page.addInitScript(() => {
      const makeDir = (name) => {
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
              dirs.set(child, makeDir(child));
            }
            return dirs.get(child);
          },
          async getFileHandle(child) {
            return {
              async createWritable() {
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
    out = await saveZip();
    assert(!out.names.some((n) => n.includes("작성자별_글모음")));
    assert(!out.text("02_줄글정리/전체_글모음.txt").includes("작성자:"));
    await page.locator("#showAuthor").check();
    pass("author display off omits per-author collections");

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
