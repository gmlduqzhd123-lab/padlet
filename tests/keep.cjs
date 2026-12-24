// Developer-only regression checks (2026-12-18): "작업을 잃지 않기".
//  - 작업 이어하기 파일: save the working state to a file, reopen it, attachment links come back
//  - 큰 자료 나눠 받기: data over the single-ZIP limit is offered as several ZIPs
// Fictional data only (the large files are generated filler bytes). Local temporary HTTP origin and
// headless Chromium. Download file NAMES are checked through the on-screen message only: this headless
// browser reports non-ASCII download names as "download", so the saved name itself is NOT verified.
const fs = require("fs"),
  os = require("os"),
  path = require("path"),
  http = require("http"),
  crypto = require("crypto"),
  assert = require("assert");
const {
  chromium,
  launchOptions,
  asciiCopy,
  openSaveOptions,
} = require("./helpers.cjs");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
const root = path.resolve(__dirname, "..");
const fixture = (name) => asciiCopy(path.join(__dirname, "fixtures", name));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "padlet-keep-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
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
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      acceptDownloads: true,
    });
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const pageErrors = [],
      external = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    page.on("request", (r) => {
      if (!r.url().startsWith(base.replace(/index\.html$/, "")) && !/^(blob|data):/.test(r.url()))
        external.push(r.url());
    });
    page.on("dialog", (d) => d.accept());
    await page.goto(base);
    await page.waitForFunction(
      () => document.documentElement.dataset.appReady === "1",
    );
    const idle = () =>
      page.waitForFunction(() => !document.body.classList.contains("is-busy"));
    const metrics = () =>
      page.evaluate(() =>
        ["metricTotal", "metricSelected", "metricAssets", "metricUnresolved"].map(
          (id) => Number(document.getElementById(id).textContent),
        ),
      );
    const text = (id) => page.locator("#" + id).textContent();
    const grab = async (selector) => {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.locator(selector).click(),
      ]);
      return fs.readFileSync(await download.path());
    };
    const zipOf = async (selector = "#saveZip") => {
      const zip = fflate.unzipSync(new Uint8Array(await grab(selector)));
      return {
        names: Object.keys(zip).sort(),
        text: (name) => fflate.strFromU8(zip[name]),
        bytes: (name) => zip[name],
      };
    };
    const reset = async () => {
      await page.locator(".reset-btn:visible").click();
      await page.locator("#startScreen").waitFor({ state: "visible" });
    };
    const openFile = async (file, posts) => {
      await page.locator("#dataFile").setInputFiles(file);
      await page.locator("#resultScreen").waitFor({ state: "visible" });
      await page.waitForFunction(
        (n) => document.getElementById("metricTotal").textContent === String(n),
        posts,
      );
      await idle();
    };
    // 나중에 추가한 첨부는 파일 번호가 F-0001이 아니라 F-local-…로 붙는다(기존 동작). 비교할 때는 번호를 지운다.
    const plain = (s) => s.replace(/F-(?:\d{4}|local-[0-9a-f-]{36})_/g, "F_");
    // 대조표에서 화면에 따라 달라지는 ‘근거’ 칸만 빼고 비교한다.
    const ledger = (out) =>
      out
        .text("00_안내와목록/첨부파일대조표.csv")
        .replace(/^\uFEFF/, "")
        .trim()
        .split("\r\n")
        .map((line) => {
          const cells = line.split('","').map((c) => c.replace(/^"|"$/g, ""));
          return plain([cells[0], cells[1], cells[2], cells[3], cells[5], cells[6], cells[7]].join("|"));
        });

    // ───────────── 1) 작업을 하고 이어하기 파일로 저장한다 ─────────────
    await page.locator("#attachments").setInputFiles(fixture("가상첨부.zip"));
    await openFile(fixture("가상100.csv"), 100);
    // 같은 이름이 둘이라 고르지 못한 첨부를 손으로 b/동일.txt에 연결한다.
    await page.locator(".post button").nth(1).click();
    await page.locator("#detail select").selectOption("F-0004");
    // 첫 글의 둘째 첨부(둘째.txt)는 연결을 푼다.
    await page.locator(".post button").nth(0).click();
    await page.locator("#detail .unlink-btn").nth(1).click();
    // 글 두 개는 저장에서 빼고, 한 글은 정리본을 고친다.
    await page.locator("#posts .post input[type=checkbox]").nth(4).uncheck();
    await page.locator("#posts .post input[type=checkbox]").nth(5).uncheck();
    await page.locator(".post button").nth(3).click();
    await page.locator("#detail .edit-pill").click();
    await page.locator("#detail .organized-editor textarea").fill("고친 가상 정리본\n둘째 줄");
    await page.locator("#detail .organized-editor .primary-btn").click();
    await openSaveOptions(page);
    await page.locator("#showDate").uncheck();
    await page.locator("#anonymizeAuthors").check();
    await page.locator("#sortOrder").selectOption("title");
    await page.locator("#exportName").fill("가상 이어하기");
    assert.deepEqual(await metrics(), [100, 98, 2, 2]);
    const before = await zipOf();

    const workBytes = await grab("#saveWork");
    const workPath = path.join(tmp, "work.json");
    fs.writeFileSync(workPath, workBytes);
    const work = JSON.parse(workBytes.toString("utf8"));
    assert.equal(work.kind, "padlet-organizer-work");
    assert.equal(work.workVersion, 1);
    assert.match(work.appVersion, /^\d{4}\.\d{2}\.\d{2}/);
    assert.equal(work.exportName, "가상 이어하기");
    assert.deepEqual(work.options, {
      author: true,
      date: false,
      comments: false,
      anonymize: true,
      sort: "title",
    });
    // 체크하지 않은 글까지 전부 들어 있고, 이름 가리기를 켰어도 원래 이름이 남는다(파일 안내에 밝힘).
    assert.equal(work.project.posts.length, 100);
    assert.equal(work.project.posts.filter((p) => !p.selected).length, 2);
    assert(work.project.posts.some((p) => p.authorOriginal === "가상 작성자"));
    assert.match(work.notice, /작성자 이름이 그대로/);
    // 첨부파일 자체는 없고 이름과 크기만 있다.
    assert.deepEqual(
      work.assets.map((a) => Object.keys(a).sort().join()),
      Array(5).fill("path,size"),
    );
    assert(workBytes.length < 400 * 1024, "work file should hold no attachment bytes");
    assert(!/"bytes":\s*\{/.test(workBytes.toString("utf8")));
    assert.deepEqual(
      work.links.filter((l) => l.asset).map((l) => `${l.match}:${l.asset.path}:${l.asset.size}`),
      ["exact:첫째.txt:15", "user_confirmed:b/동일.txt:1"],
    );
    assert.equal(work.links.find((l) => l.match === "user_unlinked").asset, null);
    const saved = await text("saveResult");
    assert.match(saved, /가상_이어하기_작업이어하기\.json|가상 이어하기_작업이어하기\.json/);
    assert.match(saved, /첨부파일 5개는 이 파일에 들어 있지 않으니/);
    assert.match(saved, /이름 가리기를 켰어도.*공유하지 마세요/);
    assert.match(saved, /다운로드 시작만 확인/);
    assert.equal(
      await page.evaluate(() => localStorage.length + sessionStorage.length),
      0,
    );
    pass("work file holds all posts, choices, options and link records; no attachment bytes; nothing kept in browser storage");

    // ───────────── 2) 이어하기 파일만 다시 연다 ─────────────
    await reset();
    await openFile(workPath, 100);
    // 첨부파일이 없으므로 연결은 모두 비어 있다(첫째·둘째·없음·동일).
    assert.deepEqual(await metrics(), [100, 98, 0, 4]);
    assert.equal(await page.locator("#exportName").inputValue(), "가상 이어하기");
    assert.equal(await page.locator("#sortOrder").inputValue(), "title");
    assert.equal(await page.locator("#showDate").isChecked(), false);
    assert.equal(await page.locator("#showAuthor").isChecked(), true);
    assert.equal(await page.locator("#anonymizeAuthors").isChecked(), true);
    assert.equal(await text("saveOptionsSummary"), "작성자 이름 가림 · 작성일 숨김");
    const note = await text("importNote");
    assert.match(note, /작업 이어하기 파일을 열었습니다/);
    assert.match(note, /게시물 100개의 선택\(98개 체크\), 직접 고친 글 1건/);
    assert.match(note, /첨부파일은 이 파일에 들어 있지 않습니다.*\(5개\)을 다시 올리면/);
    assert.match(note, /재창작 준비의 검토 내용은 이어지지 않으니/);
    // 열 연결 고치기는 이어하기 파일에는 해당이 없다.
    await openSaveOptions(page);
    assert(!(await page.locator("#openMapping").isVisible()));
    await page.locator("#search").fill("가상 게시물 3");
    await page.waitForFunction(
      () => document.querySelectorAll("#posts .post").length < 100,
    );
    await page.locator(".post button", { hasText: /^가상 게시물 3$/ }).click();
    assert.match(await page.locator("#detail pre").first().textContent(), /고친 가상 정리본\n둘째 줄/);
    assert(await page.locator("#detail .edited-note").isVisible());
    await page.locator("#search").fill("");
    await page.waitForFunction(
      () => document.querySelectorAll("#posts .post").length === 100,
    );
    pass("reopening the work file alone restores selection, edited text, options, name and says attachments must be added again");

    // ───────────── 3) 첨부파일을 다시 올리면 연결이 되살아난다 ─────────────
    await page.locator("#supplementalFiles").setInputFiles(fixture("가상첨부.zip"));
    await page.waitForFunction(() =>
      /첨부파일 5개 추가/.test(document.getElementById("attachAddStatus").textContent),
    );
    await idle();
    const addStatus = await text("attachAddStatus");
    assert.match(addStatus, /이어하기 파일의 연결 2개 되살림/);
    assert.deepEqual(await metrics(), [100, 98, 2, 2]);
    const after = await zipOf();
    assert.deepEqual(after.names.map(plain).sort(), before.names.map(plain).sort());
    // 손으로 고른 연결(b/동일.txt)과 푼 연결(둘째.txt)이 저장 전과 같다.
    assert.deepEqual(ledger(after), ledger(before));
    assert(ledger(after).some((row) => /동일\.txt\|user_confirmed/.test(row)));
    assert(ledger(after).some((row) => /둘째\.txt\|user_unlinked/.test(row)));
    // 글모음(순서·가린 이름·고친 글·원문 위치 표기)이 글자 하나까지 같다.
    assert.equal(
      after.text("02_줄글정리/전체_글모음.txt"),
      before.text("02_줄글정리/전체_글모음.txt"),
    );
    assert.match(after.text("02_줄글정리/전체_글모음.txt"), /원문 위치: fixture-\d+\.csv \/ CSV \/ 행 2/);
    assert.equal(
      after.text("00_안내와목록/게시물목록.csv"),
      before.text("00_안내와목록/게시물목록.csv"),
    );
    pass("adding the same attachments again restores manual and exact links; saved ZIP matches the one saved before closing (incl. source positions)");

    // ───────────── 4) 첫 화면에서 첨부를 먼저 고르고 이어하기 파일을 열어도 된다 ─────────────
    await reset();
    await page.locator("#attachments").setInputFiles(fixture("가상첨부.zip"));
    await openFile(workPath, 100);
    assert.deepEqual(await metrics(), [100, 98, 2, 2]);
    assert.match(await text("importNote"), /함께 올린 첨부파일로 연결 2개를 되살렸습니다/);
    assert.deepEqual(ledger(await zipOf()), ledger(before));
    pass("attachments chosen on the start screen are linked as soon as the work file opens");

    // ───────────── 5) 첨부 없이 다시 저장해도 연결 기록이 사라지지 않는다 ─────────────
    await reset();
    await openFile(workPath, 100);
    const again = JSON.parse((await grab("#saveWork")).toString("utf8"));
    assert.deepEqual(again.links, work.links);
    assert.deepEqual(again.assets, work.assets);
    assert.equal(again.project.posts.filter((p) => !p.selected).length, 2);
    pass("saving again before re-adding attachments keeps the link records and file list");

    // ───────────── 6) 고쳐지거나 깨진 이어하기 파일은 열지 않는다 ─────────────
    await reset();
    const broken = async (label, change, pattern) => {
      const copy = JSON.parse(workBytes.toString("utf8"));
      change(copy);
      const file = path.join(tmp, `bad-${label}.json`);
      fs.writeFileSync(file, JSON.stringify(copy));
      await page.locator("#dataFile").setInputFiles(file);
      await page.waitForFunction(() => {
        const s = document.getElementById("importStatus").textContent;
        return s && !s.startsWith("⏳") && !document.body.classList.contains("is-busy");
      });
      const status = await text("importStatus");
      assert.match(status, pattern, label + ": " + status);
      assert(await page.locator("#startScreen").isVisible(), label);
      assert(!/Error|undefined|JSON|schema/i.test(status), label + " jargon: " + status);
    };
    await broken("newer", (j) => (j.workVersion = 2), /더 새로운 앱에서 저장한 것/);
    await broken("post-id", (j) => (j.project.posts[0].id = "P-9999"), /작업 이어하기 파일을 읽을 수 없습니다/);
    await broken("dropped-post", (j) => j.project.posts.splice(10, 1), /작업 이어하기 파일을 읽을 수 없습니다/);
    await broken("size", (j) => (j.links[0].asset = { path: "첫째.txt", size: -5 }), /작업 이어하기 파일을 읽을 수 없습니다/);
    await broken("body", (j) => (j.project.posts[3].bodyOriginal = 7), /작업 이어하기 파일을 읽을 수 없습니다/);
    await broken("long-name", (j) => (j.exportName = "가".repeat(500)), /작업 이어하기 파일을 읽을 수 없습니다/);
    await broken("no-project", (j) => delete j.project, /작업 이어하기 파일을 읽을 수 없습니다/);
    pass("tampered or newer work files are refused with a plain Korean message");

    // 값은 화면에 글자로만 들어가고, 객체 오염 시도는 효과가 없다.
    const hostile = JSON.parse(workBytes.toString("utf8"));
    hostile.project.posts[0].titleOriginal = '<img src=x onerror="window.bad=3">가상 제목';
    hostile.project.board.title = "<script>window.bad=4</script>";
    hostile.exportName = '"><img src=x onerror="window.bad=5">';
    const hostileText = JSON.stringify(hostile).replace(
      '"options":{',
      '"options":{"__proto__":{"polluted":true},',
    );
    assert(hostileText.includes("__proto__"));
    fs.writeFileSync(path.join(tmp, "hostile.json"), hostileText);
    await openFile(path.join(tmp, "hostile.json"), 100);
    assert.equal(await page.evaluate(() => window.bad), undefined);
    assert.equal(await page.evaluate(() => ({}).polluted), undefined);
    assert.equal(await page.locator("#posts img, #detail img[onerror]").count(), 0);
    assert.match(await page.locator("#posts .post").first().textContent(), /<img src=x/);
    pass("values from a work file are shown as text only; no script runs and no object pollution");

    // ───────────── 7) 나눠 받기 계획(작은 한도로 단위 시험) ─────────────
    const plan = await page.evaluate(async () => {
      const x = await import("./assets/js/export.js?v=" + document.querySelector('meta[name="app-version"]').content);
      const files = new Map();
      const put = (name, size) => files.set(name, new Uint8Array(size).fill(7));
      put("00_안내와목록/게시물목록.csv", 300);
      put("01_원문/원문데이터.json", 400);
      put("02_줄글정리/전체_글모음.txt", 200);
      for (let i = 1; i <= 5; i++) put(`03_첨부자료/S-001_가상/P-000${i}_가상/F-000${i}_가상${i}.bin`, 400);
      put("99_미연결파일/F-0009_남는파일.bin", 100);
      put("00_안내와목록/읽어주세요.txt", 50);
      const project = {
        projectId: "test",
        coverage: { basis: "export-file" },
        posts: [{ id: "P-0001", selected: true, bodyOriginal: "가상" }],
        attachments: [],
      };
      const groups = x.splitPlan(project, [], files, "가상_패들렛정리", 1000);
      const manifest = JSON.parse(new TextDecoder().decode(files.get("00_안내와목록/manifest.json")));
      const result = JSON.parse(new TextDecoder().decode(files.get("00_안내와목록/수집결과.json")));
      const parts = groups.map((g) => Object.keys(fflate.unzipSync(x.makePartZip(files, g))).sort());
      return {
        groups: groups.map((g) => ({ part: g.part, kind: g.kind, name: g.name, bytes: g.bytes, paths: g.paths })),
        manifest,
        result,
        parts,
        guide: new TextDecoder().decode(files.get("00_안내와목록/나눠받기_안내.txt")),
      };
    });
    const isAttachment = (p) => /^(03_첨부자료|99_미연결파일)\//.test(p);
    assert.equal(plan.groups.length, 4);
    assert.deepEqual(plan.groups.map((g) => g.kind), ["글·목록", "첨부파일", "첨부파일", "첨부파일"]);
    assert(plan.groups[0].paths.every((p) => !isAttachment(p)));
    assert(plan.groups.slice(1).every((g) => g.paths.every(isAttachment)));
    assert(plan.groups.every((g) => g.bytes <= 950), "each part stays under the budget");
    assert.deepEqual(plan.groups.map((g) => g.name), [1, 2, 3, 4].map((i) => `가상_패들렛정리_${i}-4.zip`));
    const planned = plan.groups.flatMap((g) => g.paths);
    assert.equal(new Set(planned).size, planned.length);
    assert.equal(planned.length, 10);
    // 1번 ZIP에만 목록(manifest·수집결과)이 있고, 모든 ZIP에 같은 안내 파일이 있다.
    assert(plan.parts[0].includes("00_안내와목록/manifest.json"));
    assert(plan.parts[0].includes("00_안내와목록/수집결과.json"));
    assert(plan.parts.slice(1).every((names) => !names.includes("00_안내와목록/manifest.json")));
    assert(plan.parts.every((names) => names.includes("00_안내와목록/나눠받기_안내.txt")));
    assert.match(plan.guide, /ZIP 4개로 나눠 받도록/);
    assert.match(plan.guide, /같은 폴더에 풀면 하나의 정리 폴더/);
    assert.equal(plan.manifest.mode, "zip-split");
    assert.equal(plan.manifest.diskConfirmed, false);
    assert.deepEqual(plan.manifest.split, {
      parts: 4,
      thisPart: 1,
      names: plan.groups.map((g) => g.name),
      filesInOtherParts: 6,
    });
    // 다른 ZIP에 들어갈 파일은 packed가 아니라 planned로 적는다(받았는지 확인할 수 없으므로).
    assert.deepEqual(
      [...new Set(plan.manifest.records.filter((r) => r.part === 1).map((r) => r.status))],
      ["packed"],
    );
    assert.deepEqual(
      [...new Set(plan.manifest.records.filter((r) => r.part > 1).map((r) => r.status))],
      ["planned"],
    );
    assert.equal(plan.result.filesPacked, 4);
    assert.equal(plan.result.split.filesInOtherParts, 6);
    pass("split plan: text and lists in part 1, attachments after, every file once, other parts recorded as planned not packed");

    // ───────────── 8) 실제로 100MB를 넘는 가상 자료를 나눠 받는다 ─────────────
    await reset();
    const big = [];
    for (let i = 1; i <= 3; i++) {
      const file = path.join(tmp, `big${i}.bin`);
      fs.writeFileSync(file, Buffer.alloc(36 * 1024 * 1024, i));
      big.push(file);
    }
    const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
    const csvFile = path.join(tmp, "big.csv");
    fs.writeFileSync(
      csvFile,
      "\uFEFF제목,본문,첨부\r\n가상 큰 글 1,가상 본문 하나,big1.bin\r\n가상 큰 글 2,가상 본문 둘,big2.bin\r\n",
    );
    await page.locator("#attachments").setInputFiles(big);
    await openFile(csvFile, 2);
    assert.deepEqual(await metrics(), [2, 2, 2, 0]);
    await openSaveOptions(page);
    await page.locator("#zipPreview > summary").click();
    await page.waitForFunction(
      () => document.getElementById("zipPreviewSummary").textContent.length > 0,
    );
    assert.match(await text("zipPreviewSummary"), /ZIP으로 받을 때는 여러 개로 나눠 받게 됩니다/);
    assert(!(await page.locator("#splitSave").isVisible()));
    await page.locator("#saveZip").click();
    await page.locator("#splitSave").waitFor({ state: "visible" });
    await idle();
    assert.equal(await page.locator("#splitParts .split-part").count(), 3);
    assert.match(await text("splitIntro"), /약 108MB.*ZIP 3개로 나눴으니.*같은 폴더에 풀면/);
    // 아직 아무것도 받지 않았다고 말한다.
    assert.match(await text("saveResult"), /ZIP 3개로 나눴습니다.*아직 받은 파일은 없습니다/);
    assert.deepEqual(
      (await page.locator("#splitParts .split-part").allTextContents()).map((t) => t.replace(/약 [\d.]+ ?(KB|MB|B)/, "")),
      ["📦 1/3 · 글·목록 · 파일 17개 ·  받기", "📦 2/3 · 첨부파일 · 파일 3개 ·  받기", "📦 3/3 · 첨부파일 · 파일 2개 ·  받기"],
    );
    // 검색처럼 보기만 바꾸는 동작은 목록을 지우지 않는다.
    await page.locator("#search").fill("큰 글 1");
    await page.waitForFunction(() => document.querySelectorAll("#posts .post").length === 1);
    assert(await page.locator("#splitSave").isVisible());
    await page.locator("#search").fill("");
    await page.waitForFunction(() => document.querySelectorAll("#posts .post").length === 2);

    const part1 = await zipOf("#splitParts .split-part >> nth=0");
    assert.match(await text("saveResult"), /1\/3번.*다운로드가 시작되었습니다.*나머지도 하나씩/);
    assert.match(await page.locator("#splitParts .split-part-state").first().textContent(), /다운로드 시작됨/);
    assert(part1.names.every((n) => !isAttachment(n)));
    assert(part1.names.includes("01_원문/원문데이터.json"));
    const manifest = JSON.parse(part1.text("00_안내와목록/manifest.json"));
    assert.equal(manifest.mode, "zip-split");
    assert.equal(manifest.split.parts, 3);
    assert.equal(manifest.records.filter((r) => r.status === "planned").length, 3);
    const part2 = await zipOf("#splitParts .split-part >> nth=1");
    const part3 = await zipOf("#splitParts .split-part >> nth=2");
    // 버튼에 적은 파일 수가 실제 ZIP 안의 파일 수와 같다.
    assert.deepEqual([part1.names.length, part2.names.length, part3.names.length], [17, 3, 2]);
    const attachmentsOf = (out) => out.names.filter(isAttachment);
    assert.equal(attachmentsOf(part2).length, 2);
    assert.equal(attachmentsOf(part3).length, 1);
    assert(attachmentsOf(part3)[0].startsWith("99_미연결파일/"));
    // 세 ZIP을 합치면 계획한 파일이 하나도 빠지지 않고, 첨부 바이트가 원본과 같다.
    const merged = new Set([...part1.names, ...part2.names, ...part3.names]);
    for (const record of manifest.records) assert(merged.has(record.path), record.path);
    const original = big.map((f) => sha(fs.readFileSync(f))).sort();
    assert.deepEqual(
      [...attachmentsOf(part2).map((n) => sha(part2.bytes(n))), ...attachmentsOf(part3).map((n) => sha(part3.bytes(n)))].sort(),
      original,
    );
    // 대조표의 출력경로가 실제 ZIP 안 경로와 같다.
    for (const name of attachmentsOf(part2))
      assert(part1.text("00_안내와목록/첨부파일대조표.csv").includes(name), name);
    pass("108MB of fictional attachments: three ZIPs offered, each downloaded on its own click, merged contents complete and byte-identical");

    // 저장 내용이 바뀌면 만들어 둔 목록은 지우고 다시 누르게 한다.
    await page.locator("#posts .post input[type=checkbox]").first().uncheck();
    assert(!(await page.locator("#splitSave").isVisible()));
    assert.match(await text("saveResult"), /나눠 받기 목록을 지웠습니다/);
    // 글 하나(첨부 36MB) + 미연결 36MB = 72MB이므로 이번에는 ZIP 하나로 받는다.
    const single = await zipOf();
    assert(!(await page.locator("#splitSave").isVisible()));
    assert.equal(JSON.parse(single.text("00_안내와목록/manifest.json")).mode, "zip");
    assert(!single.names.includes("00_안내와목록/나눠받기_안내.txt"));
    pass("changing what is saved clears the split list; data back under the limit downloads as one ZIP again");

    // ── 2026-12-24 입력 해석 고침 ──────────────────────────────────────────────
    // 연결된 열이 모두 빈 글(알아보지 못한 열에만 내용이 있는 글)이 있어도 이어하기 파일과 원문데이터.json이 그대로 다시 열린다.
    {
      const version = /assets\/js\/app\.js\?v=([\w.-]+)/.exec(fs.readFileSync(path.join(root, "index.html"), "utf8"))[1];
      const fresh = async () => {
        const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
        p.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
        p.on("pageerror", (e) => pageErrors.push(String(e)));
        p.on("dialog", (d) => d.accept());
        await p.goto(base);
        await p.waitForFunction(() => document.documentElement.dataset.appReady === "1");
        return p;
      };
      const opened = async (p, file, count) => {
        await p.locator("#dataFile").setInputFiles(file);
        await p.waitForFunction((n) => document.querySelectorAll("#posts .post").length === n, count);
        await p.waitForFunction(() => !document.body.classList.contains("is-busy"));
      };
      const state = (p) =>
        p.evaluate(async (v) => {
          const { S } = await import("./assets/js/ui-state.js?v=" + v);
          return S.project.posts.map((x) => [x.id, x.titleOriginal, x.bodyOrganized, x.selected]);
        }, version);
      const save = async (p, selector) => {
        const [download] = await Promise.all([p.waitForEvent("download"), p.locator(selector).click()]);
        return fs.readFileSync(await download.path());
      };
      const csv = (rows) => ({ name: "blank-rows.csv", mimeType: "text/csv", buffer: Buffer.from("\ufeff" + rows.join("\r\n"), "utf8") });

      const first = await fresh();
      await opened(first, csv(["제목,본문,메모", "가상 글 1,가상 본문 1,", ",,메모만 있는 줄", "가상 글 3,가상 본문 3,", ",,", "가상 글 4,가상 본문 4,"]), 4);
      // 처음 가져올 때: 모든 열이 빈 줄(,,)만 건너뛴다. 연결 안 된 열에만 내용이 있는 줄은 글 한 건이다.
      assert.deepEqual(await state(first), [
        ["P-0001", "가상 글 1", "가상 본문 1", true],
        ["P-0002", null, "", true],
        ["P-0003", "가상 글 3", "가상 본문 3", true],
        ["P-0004", "가상 글 4", "가상 본문 4", true],
      ]);
      const zipBytes = await save(first, "#saveZip");
      const rawJson = Buffer.from(fflate.unzipSync(new Uint8Array(zipBytes))["01_원문/원문데이터.json"]);
      assert.equal(JSON.parse(rawJson.toString("utf8")).posts.length, 4);
      await first.locator("#posts .post input[type=checkbox]").nth(2).uncheck();
      const workBytes = await save(first, "#saveWork");
      assert.equal(JSON.parse(workBytes.toString("utf8")).project.posts.length, 4);
      await first.close();

      // 이어하기 파일: ‘손상’이라며 거절하지 않고, 체크 상태가 제 글에 돌아온다.
      const again = await fresh();
      await opened(again, { name: "work.json", mimeType: "application/json", buffer: workBytes }, 4);
      assert.match(await again.locator("#importNote").textContent(), /작업 이어하기 파일을 열었습니다.*게시물 4개의 선택\(3개 체크\)/);
      assert.deepEqual(await state(again), [
        ["P-0001", "가상 글 1", "가상 본문 1", true],
        ["P-0002", null, "", true],
        ["P-0003", "가상 글 3", "가상 본문 3", false],
        ["P-0004", "가상 글 4", "가상 본문 4", true],
      ]);
      await again.close();

      // 원문데이터.json: 글이 말없이 빠지거나 뒤 글의 번호가 당겨지지 않는다.
      const raw = await fresh();
      await opened(raw, { name: "raw.json", mimeType: "application/json", buffer: rawJson }, 4);
      assert.deepEqual(
        (await state(raw)).map((x) => x.slice(0, 3)),
        [
          ["P-0001", "가상 글 1", "가상 본문 1"],
          ["P-0002", null, ""],
          ["P-0003", "가상 글 3", "가상 본문 3"],
          ["P-0004", "가상 글 4", "가상 본문 4"],
        ],
      );
      await raw.close();
      pass("a post whose mapped columns are all empty survives: the work file reopens with its checks on the right posts, and 원문데이터.json keeps every post and its number");
    }

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
    pass("zero page errors and zero external requests");

    console.log(`\n${checks.length} checks passed (fictional data, local origin)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
