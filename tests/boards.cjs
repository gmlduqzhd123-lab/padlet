// Developer-only regression checks (2026-12-18): 여러 보드 합치기.
// What is checked: joining several exported files into one project (ids, section names, shared attachments),
// files that cannot be joined are listed with a reason (never dropped silently), duplicates are not added twice,
// adding boards later keeps the teacher's work, renaming, per-board and per-month views, the book grouped by
// board or month, the save bundle and the work file round trip (malformed board records refused),
// stopping mid-read changes nothing, the single-file flow is unchanged, and nothing is stored or sent.
// Fictional names and posts only. Local temporary HTTP origin and headless Chromium; touch is emulated.
// window.print is replaced by a counter: the real print dialog and a real printer are not exercised.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const { chromium, launchOptions } = require("./helpers.cjs");
const fflate = require("../assets/vendor/fflate-0.8.2.js");
const versionTool = require("../tools/set-version.cjs");
const root = path.resolve(__dirname, "..");
const bytesOf = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name));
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
// 가상의 보드 파일. 이름을 그대로 써야 보드 이름을 확인할 수 있어 내용(버퍼)으로 올린다.
const csvFile = (name, buffer) => ({ name, mimeType: "text/csv", buffer });
const READING = csvFile("9월 독서.csv", bytesOf("가상보드_9월독서.csv"));
const SCIENCE = csvFile("10월 과학.csv", bytesOf("가상보드_10월과학.csv"));
const GROUPS = csvFile("3월 모둠.csv", bytesOf("가상_euckr.csv"));
const COPY = csvFile("9월 독서 사본.csv", bytesOf("가상보드_9월독서.csv"));
const NO_COLUMNS = csvFile("빈칸.csv", Buffer.from("가,나\n1,2\n"));
const HEADER_ONLY = csvFile("제목줄만.csv", Buffer.from("제목,본문\n"));
const PICTURE = { name: "사진.png", mimeType: "image/png", buffer: Buffer.from("fictional bytes") };
const HUNDRED = { name: "1학기 글.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: bytesOf("가상100.xlsx") };
const COVER = { name: "표지.png", mimeType: "image/png", buffer: Buffer.from("fictional cover bytes") };
const SECRET = "우체부가 밤새 편지를 전하는";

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
    const { version } = versionTool.check();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    const pageErrors = [],
      external = [],
      sent = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    page.on("dialog", (d) => d.accept());
    context.on("request", (r) => {
      if (!r.url().startsWith(site) && !/^(blob|data):/.test(r.url())) external.push(r.url());
      sent.push(r.url() + "\n" + (r.postData() || ""));
    });
    const fakePrint = () => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls++;
      };
    };
    await page.addInitScript(fakePrint);
    await page.goto(site + "index.html");
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    const text = (id) => page.locator("#" + id).textContent();
    const total = (n) => page.waitForFunction((n) => document.getElementById("metricTotal").textContent === n, String(n));
    const grab = async (selector) => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator(selector).click()]);
      return fs.readFileSync(await download.path());
    };
    const home = async () => {
      await page.locator(".reset-btn:visible").first().click();
      await page.locator("#startScreen").waitFor({ state: "visible" });
    };
    const sections = () => page.evaluate(() => [...document.getElementById("sectionFilter").options].slice(1).map((o) => o.textContent));
    const openBoards = async () => {
      if (!(await page.evaluate(() => document.getElementById("boardsDrawer").open))) await page.locator("#boardsDrawer > summary").click();
      await page.locator("#boardsList li").first().waitFor();
    };
    const boards = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("#boardsList li")].map((li) => ({
          name: li.querySelector("input")?.value ?? li.querySelector("strong")?.textContent,
          facts: li.querySelector("small:not(.boards-note)").textContent,
          notes: [...li.querySelectorAll(".boards-note")].map((n) => n.textContent),
        })),
      );
    const months = () => page.evaluate(() => [...document.querySelectorAll("#boardsMonths li")].map((li) => li.firstChild.textContent.trim()));
    const skippedList = () => page.evaluate(() => [...document.querySelectorAll("#boardsSkipped li")].map((li) => li.textContent));
    const shown = () => page.evaluate(() => [...document.querySelectorAll("#posts .post")].map((el) => el.dataset.postId));
    const addBoards = async (files, done = /합쳤습니다|더 합친 보드가 없습니다/) => {
      await page.setInputFiles("#boardFiles", files);
      await page.waitForFunction((src) => new RegExp(src).test(document.getElementById("boardsStatus").textContent), done.source);
    };

    // 1) 계산(화면 없이): 이름 다듬기, 달 읽기, 잇기와 번호, 같은 보드 거르기, 한도, 이름 바꾸기, 저장 기록 검사, 시트 고르기, 문집 묶음.
    const unit = await page.evaluate(async (v) => {
      const b = await import(`./assets/js/boards.js?v=${v}`);
      const li = await import(`./assets/js/local-import.js?v=${v}`);
      const bk = await import(`./assets/js/book.js?v=${v}`);
      const make = (name, rows) => {
        const table = { sourceFile: name, sheets: [{ name: "CSV", rows, links: {} }] };
        const pick = li.pickSheet(table);
        return li.normalize(table, pick.index, pick.map, []);
      };
      const head = ["제목", "본문", "섹션", "작성일", "첨부"];
      const A = () => make("가.csv", [head, ["a1", "본문1", "국어", "2026-09-01", "x.png"], ["a2", "본문2", "", "2026-09-30", ""]]);
      const B = () => make("나.xlsx", [head, ["b1", "본문3", "국어", "2026-10-02", "y.png;z.png"], ["b2", "본문4", "수학", "", ""]]);
      const fails = (fn) => {
        try {
          fn();
          return "";
        } catch (e) {
          return e.message;
        }
      };
      const out = {};
      out.titles = [
        b.cleanBoardTitle("  가 › 나\n다  "),
        b.cleanBoardTitle(""),
        b.cleanBoardTitle(null),
        b.boardTitleFrom("5-1 독서.XLSX"),
        b.boardTitleFrom("보드.csv.csv"),
        [...b.cleanBoardTitle("가".repeat(200))].length,
      ];
      out.months = ["2026-09-03", "2026/10/07 09:30", "2026. 10. 21.", "2026년 3월 5일", "2026-11-03T20:10:00+09:00", "2026-12-31T23:30:00-05:00", "Sep 3, 2026", "", null, "어제", "2026-13-01", "12345", "3", "45000"].map(b.monthOf);
      out.groups = b
        .monthGroups([
          { id: "1", createdAtOriginal: "2026-10-02" },
          { id: "2", createdAtOriginal: null },
          { id: "3", createdAtOriginal: "2026-09-30" },
          { id: "4", createdAtOriginal: "2026.10.9" },
        ])
        .map((g) => `${g.label}:${g.ids.join("")}`);

      // 잇기
      const base = A();
      const first = base.posts[0];
      const dupSingle = b.appendBoard(base, A());
      out.dupSingle = [dupSingle.added, dupSingle.same.title, "boards" in base, base.sections.map((s) => s.name)];
      const joined = b.appendBoard(base, B(), { title: "나", sourceFile: "나.xlsx", notes: ["메모"] });
      out.joined = {
        added: joined.added,
        same: base.posts[0] === first,
        posts: base.posts.map((p) => [p.id, p.sectionId, p.boardId, p.attachmentIds.join("+")].join("/")),
        sections: base.sections.map((s) => [s.id, s.name, s.boardId, s.localName].join("/")),
        attachments: base.attachments.map((a) => `${a.id}<${a.postIds.join("+")}:${a.reference}`),
        boards: base.boards.map((x) => [x.id, x.title, x.sourceFile, x.sheet, x.notes.join("")].join("/")),
        title: base.board.title,
        observed: base.coverage.observedPosts,
        merged: [b.isMerged(base), b.isMerged(A()), b.isMerged(null)],
      };
      const dupMerged = b.appendBoard(base, B());
      out.dupMerged = [dupMerged.added, dupMerged.same.title, base.posts.length];
      const other = make("가.csv", [head, ["c1", "다른 본문", "국어", "2026-12-01", ""]]);
      out.sameName = b.appendBoard(base, other).board.title;
      out.stats = b.boardStats(base).map((s) => [s.id, s.title, s.posts, s.selected, s.sections, s.from, s.to, s.undated, s.postIds.join("+")].join("/"));
      out.statsSingle = b.boardStats(A()).map((s) => [s.id, s.title, s.posts, s.from, s.to].join("/"));

      // 이름 바꾸기
      out.rename = [
        b.renameBoard(base, "B-02", "가"),
        b.renameBoard(base, "B-02", "  새 › 이름 "),
        b.renameBoard(base, "B-99", "없음"),
        base.sections.filter((s) => s.boardId === "B-02").map((s) => s.name),
      ];

      // 저장 기록 읽기와 되살리기
      const saved = JSON.parse(JSON.stringify(base));
      const record = b.readBoards(saved);
      out.record = [record.boards.map((x) => x.id + x.title).join(","), record.postBoards.join(",")];
      const tamper = (change) => {
        const copy = JSON.parse(JSON.stringify(saved));
        change(copy);
        return fails(() => b.readBoards(copy)).slice(0, 12);
      };
      out.refused = [
        tamper((c) => (c.boards = [])),
        tamper((c) => (c.boards = "B-01")),
        tamper((c) => (c.boards[0].id = "B-02")),
        tamper((c) => (c.boards[1].title = 7)),
        tamper((c) => (c.boards[1].notes = Array(11).fill("n"))),
        tamper((c) => (c.boards[0].sourceFile = "가".repeat(301))),
        tamper((c) => (c.posts[0].boardId = "B-09")),
        tamper((c) => delete c.posts[1].boardId),
        // 한 보드의 글이 흩어져 있으면 손댄 파일이다.
        tamper((c) => (c.posts[0].boardId = "B-02")),
        tamper((c) => (c.boards = Array.from({ length: 21 }, (_, i) => ({ id: "B-" + String(i + 1).padStart(2, "0"), title: "보드" + i })))),
      ];
      out.noRecord = [b.readBoards({ posts: [] }), b.readBoards({ boards: null, posts: [] })];
      // 다시 열 때처럼 보드 기록 없는 자료를 만든 뒤 입힌다.
      const fresh = JSON.parse(JSON.stringify(saved));
      delete fresh.boards;
      for (const p of fresh.posts) delete p.boardId;
      fresh.sections = fresh.sections.map((s) => ({ id: s.id, name: s.name }));
      out.restored = [
        b.restoreBoards(fresh, record),
        JSON.stringify(fresh.sections) === JSON.stringify(saved.sections),
        fresh.posts.map((p) => p.boardId).join(",") === saved.posts.map((p) => p.boardId).join(","),
        fresh.board.title,
        b.restoreBoards(A(), null),
        fails(() => b.restoreBoards(A(), record)).slice(0, 12),
      ];

      // 한도: 보드 20개, 글 20,000편, 글 전체 20MB. 넘으면 아무것도 바꾸지 않는다.
      const many = A();
      for (let i = 2; i <= b.BOARD_LIMIT; i++) b.appendBoard(many, make(`보드${i}.csv`, [head, ["글" + i, "본문" + i, "", "", ""]]));
      const beforeMany = many.posts.length;
      out.limits = [
        many.boards.length,
        fails(() => b.appendBoard(many, make("넘침.csv", [head, ["넘침", "넘침", "", "", ""]]))),
        many.boards.length,
        many.posts.length === beforeMany,
      ];
      const small = A();
      const huge = { posts: Array.from({ length: b.POST_LIMIT }, (_, i) => ({ titleOriginal: "t" + i, bodyOriginal: "" })), sections: [], attachments: [] };
      out.limits.push(fails(() => b.appendBoard(small, huge)), "boards" in small, small.posts.length);
      const heavy = { posts: [{ titleOriginal: "긴 글", bodyOriginal: "가".repeat(7 * 1024 * 1024) }], sections: [], attachments: [] };
      out.limits.push(fails(() => b.appendBoard(small, heavy)), "boards" in small);

      // 시트·열 자동 고르기
      const sheets = (...list) => ({ sourceFile: "t.xlsx", sheets: list.map(([name, ...rows]) => ({ name, rows, links: {} })) });
      const t1 = sheets(["메모", ["메모"], ["x"]], ["목록", ["제목", "첨부"]], ["글", ["Body", "Author", "Likes"], ["본", "저"]]);
      const p1 = li.pickSheet(t1);
      out.pick = [
        p1.index,
        p1.map.body,
        p1.map.author,
        li.pickSheet(sheets(["메모", ["메모"]], ["목록", ["제목", "첨부"]])).index,
        li.pickSheet(sheets(["메모", ["메모"]])),
        li.boardNotes({ ...t1, encodingAuto: true, encoding: "euc-kr" }, p1),
      ];

      // 문집: 보드별·달별로 묶기
      const model = (project, group) => {
        const m = bk.bookModel(project, project.posts, bk.cleanBook({ group }));
        return [m.grouped, m.chapters.map((c) => `${c.title}:${c.pieces.length}`)];
      };
      const undated = make("날짜없음.csv", [["제목", "본문"], ["가", "나"], ["다", "라"]]);
      out.book = [model(base, "board"), model(base, "month"), model(A(), "board"), model(undated, "month"), bk.cleanBook({ group: "board" }).group, bk.cleanBook({ group: "week" }).group];
      return out;
    }, version);
    assert.deepEqual(unit.titles, ["가 - 나 다", "보드", "보드", "5-1 독서", "보드.csv", 60]);
    assert.deepEqual(unit.months, ["2026-09", "2026-10", "2026-10", "2026-03", "2026-11", "2026-12", "2026-09", "", "", "", "", "", "", ""]);
    assert.deepEqual(unit.groups, ["2026년 9월:3", "2026년 10월:14", "날짜를 알 수 없는 글:2"]);
    assert.deepEqual(unit.dupSingle, [false, "가", false, ["국어", ""]], "a duplicate of a single board changes nothing");
    assert.deepEqual(unit.joined, {
      added: true,
      same: true,
      posts: ["P-0001/S-001/B-01/A-0001", "P-0002/S-002/B-01/", "P-0003/S-003/B-02/A-0002+A-0003", "P-0004/S-004/B-02/"],
      sections: ["S-001/가 › 국어/B-01/국어", "S-002/가/B-01/", "S-003/나 › 국어/B-02/국어", "S-004/나 › 수학/B-02/수학"],
      attachments: ["A-0001<P-0001:x.png", "A-0002<P-0003:y.png", "A-0003<P-0003:z.png"],
      boards: ["B-01/가/가.csv/CSV/", "B-02/나/나.xlsx/CSV/메모"],
      title: "여러 보드 합침 (2개)",
      observed: 4,
      merged: [true, false, false],
    });
    assert.deepEqual(unit.dupMerged, [false, "나", 4]);
    assert.equal(unit.sameName, "가 (2)");
    assert.deepEqual(unit.stats, ["B-01/가/2/2/2/2026-09/2026-09/0/P-0001+P-0002", "B-02/나/2/2/2/2026-10/2026-10/1/P-0003+P-0004", "B-03/가 (2)/1/1/1/2026-12/2026-12/0/P-0005"]);
    assert.deepEqual(unit.statsSingle, ["/가/2/2026-09/2026-09"]);
    assert.deepEqual(unit.rename, ["가 (3)", "새 - 이름", "", ["새 - 이름 › 국어", "새 - 이름 › 수학"]]);
    assert.deepEqual(unit.record, ["B-01가,B-02새 - 이름,B-03가 (2)", "B-01,B-01,B-02,B-02,B-03"]);
    assert.deepEqual(unit.refused, Array(10).fill("보드 기록이 깨져 있어"));
    assert.deepEqual(unit.noRecord, [null, null]);
    assert.deepEqual(unit.restored, [true, true, true, "여러 보드 합침 (3개)", false, "보드 기록이 깨져 있어"]);
    assert.equal(unit.limits[0], 20);
    assert.match(unit.limits[1], /보드는 20개까지/);
    assert.deepEqual(unit.limits.slice(2, 4), [20, true]);
    assert.match(unit.limits[4], /20,000편을 넘습니다/);
    assert.deepEqual(unit.limits.slice(5, 7), [false, 2]);
    assert.match(unit.limits[7], /20MB를 넘습니다/);
    assert.equal(unit.limits[8], false);
    assert.deepEqual(unit.pick.slice(0, 5), [2, 0, 1, 1, null]);
    assert.deepEqual(unit.pick[5], [
      "제목·섹션·작성일·첨부 경로/링크 열을 찾지 못해 그 정보 없이 합쳤습니다.",
      "쓰지 않은 열: Likes.",
      "시트 3개 가운데 ‘글’ 시트를 읽었습니다.",
      "글자 인코딩을 EUC-KR(으)로 자동 판별했습니다.",
    ]);
    assert.deepEqual(unit.book, [
      [true, ["가:2", "새 - 이름:2", "가 (2):1"]],
      [true, ["2026년 9월:2", "2026년 10월:1", "2026년 12월:1", "날짜를 알 수 없는 글:1"]],
      [false, [":2"]],
      [false, [":2"]],
      "board",
      "section",
    ]);
    pass("logic: titles, months as written, joining with running ids and ‘board › section’ names, duplicates and limits change nothing, renaming, saved records validated and restored, sheet picking, book grouped by board or month");

    // 1-2) 2026-12-24: 작성일 읽기(readDate)는 달별 묶기와 ‘작성일 순’이 함께 쓴다. 한글식 날짜·오전/오후를 읽고, 모르는 것은 지어내지 않는다.
    {
      const dates = await page.evaluate(async (v) => {
        const b = await import(`./assets/js/boards.js?v=${v}`);
        const time = (s) => b.readDate(s)?.time ?? null;
        const ordered = [
          "2026년 9월 18일",
          "2026. 10. 20. 오전 12:05:00",
          "2026. 10. 20. 오전 9:05:00",
          "2026-10-20 12:10",
          "2026. 10. 20. 오후 12:30:00",
          "2026-10-20T15:20:00",
          "2026. 10. 20. 오후 3:21:00",
          "2026/10/20 15:22",
          "2026년 10월 20일 오후 11시 59분",
          "2026. 10. 21.",
          "2026-11",
        ];
        return {
          rising: ordered.map(time).every((t, i, all) => t !== null && (i === 0 || all[i - 1] < t)),
          same: [
            time("2026년 10월 20일 오후 3시 21분") === time("2026-10-20 15:21"),
            time("2026-10-20T15:21:00+09:00") === time("2026-10-20T06:21:00Z"),
            time("2026.10.20 (화) 15:21") === time("2026-10-20 15:21"),
            time("2026-10-20") === time("2026. 10. 20."),
          ],
          // 날짜 뒤의 쉼표, 글자로 적힌 시간대(UTC·GMT·KST). 시간 범위(15:21-16:00)의 뒤쪽은 시간대가 아니다.
          zones: [
            time("2026-10-20, 15:21") === time("2026-10-20 15:21"),
            time("2026년 10월 20일, 오후 3시 21분") === time("2026-10-20 15:21"),
            time("2026-10-20 15:21:00 UTC") === time("2026-10-20T15:21:00Z"),
            time("2026-10-20 15:21 GMT") === time("2026-10-20T15:21:00Z"),
            time("2026-10-20 15:21:00 GMT+0900") === time("2026-10-20T15:21:00+09:00"),
            time("2026-10-20 15:21 UTC+9") === time("2026-10-20T06:21:00Z"),
            time("2026-10-20 15:21 KST") === time("2026-10-20T06:21:00Z"),
            time("2026-10-20 15:21:00 utc") < time("2026-10-20T15:21:00-01:00"),
            time("2026-10-20 15:21-16:00") === time("2026-10-20 15:21"),
            time("2026-10-20 15:21 -3") === time("2026-10-20 15:21"),
          ],
          zoneMonths: ["2026-10-31, 23:50", "2026-10-31 23:50:00 UTC", "2026-11-01 00:10 GMT+0900"].map(b.monthOf),
          months: ["2026. 10. 20. 오후 3:21:00", "2026년 12월 31일 오후 11시 59분", "2026-12-31T23:30:00-05:00", "2026.9", "10/20/2026"].map(b.monthOf),
          unread: ["", null, undefined, "어제", "10/20/26", "3", "12345", "45000", "2026-13-01", "오후 3:21"].map((s) => b.readDate(s)),
        };
      }, version);
      assert.equal(dates.rising, true, "dates must sort by day, then by the written time of day");
      assert.deepEqual(dates.same, [true, true, true, true]);
      assert.deepEqual(dates.zones, Array(10).fill(true), "a comma after the date and written time zones (UTC, GMT, KST, GMT+0900) are read; a time range is not a zone");
      // 달은 시간대와 상관없이 적힌 글자를 따른다.
      assert.deepEqual(dates.zoneMonths, ["2026-10", "2026-10", "2026-11"]);
      assert.deepEqual(dates.months, ["2026-10", "2026-12", "2026-12", "2026-09", "2026-10"]);
      assert.deepEqual(dates.unread, Array(10).fill(null), "unreadable text gives no date at all");
      pass("dates: Korean ‘2026. 10. 20. 오후 3:21:00’ and ‘2026년 10월 20일’ are read like the ISO forms (same month, right order within a day); ‘2026-10-20, 15:21’ and UTC/GMT/KST zones keep their time; two-digit years and bare numbers are not guessed");
    }

    // 2) 시작 화면에서 게시물 파일 여러 개: 한 자료로 잇고, 못 합친 파일은 이유와 함께 남긴다.
    await page.setInputFiles("#attachments", [COVER]);
    await page.setInputFiles("#dataFile", [READING, SCIENCE, GROUPS, COPY, NO_COLUMNS, HEADER_ONLY, PICTURE, { name: "work.json", mimeType: "application/json", buffer: Buffer.from("{}") }]);
    await total(12);
    assert.equal(await page.inputValue("#exportName"), "패들렛 모음");
    assert.equal(await text("boardsBrief"), "· 보드 3개 · 글 12편");
    assert.deepEqual(await sections(), ["9월 독서 › 국어", "9월 독서 › 도서관", "10월 과학 › 관찰", "10월 과학 › 실험", "10월 과학", "3월 모둠 › 가상 2모둠", "3월 모둠 › 가상 1모둠"]);
    const note = await text("importNote");
    assert.match(note, /^🧩 보드 3개를 합쳤습니다\(글 12편\)\. 섹션 이름 앞에 보드 이름을 붙였습니다\. 시트·열·글자 인코딩은 파일마다 자동으로 골랐습니다\./);
    assert.match(note, /합치지 못한 파일 5개:/);
    assert.equal(await page.evaluate(() => document.getElementById("boardsDrawer").open), true, "the board list is opened after a merge");
    assert.deepEqual(await boards(), [
      { name: "9월 독서", facts: "파일: 9월 독서.csv · 글 5편(체크 5편) · 섹션 2개 · 2026년 9월 ~ 2026년 10월", notes: [] },
      { name: "10월 과학", facts: "파일: 10월 과학.csv · 글 4편(체크 4편) · 섹션 3개 · 2026년 10월 ~ 2026년 11월 · 작성일을 알 수 없는 글 1편", notes: ["※ 쓰지 않은 열: Likes."] },
      {
        name: "3월 모둠",
        facts: "파일: 3월 모둠.csv · 글 3편(체크 3편) · 섹션 2개 · 2026년 3월 · 작성일을 알 수 없는 글 1편",
        notes: ["※ 첨부 경로/링크 열을 찾지 못해 그 정보 없이 합쳤습니다.", "※ 글자 인코딩을 EUC-KR(으)로 자동 판별했습니다."],
      },
    ]);
    assert.deepEqual(await months(), ["2026년 3월 · 2편", "2026년 9월 · 4편", "2026년 10월 · 3편", "2026년 11월 · 1편", "날짜를 알 수 없는 글 · 2편"]);
    const skippedAtStart = await skippedList();
    assert.equal(skippedAtStart.length, 5);
    assert.match(skippedAtStart[0], /^빈칸\.csv — 제목·본문·첨부 열을 찾지 못했습니다\. 이 파일만 따로 올려 열을 직접 연결해 주세요\.$/);
    assert.match(skippedAtStart[1], /^제목줄만\.csv — 글을 한 건도 찾지 못했습니다/);
    assert.match(skippedAtStart[2], /^사진\.png — PDF·이미지로 내보낸 파일에서는 글을 읽어 올 수 없습니다/);
    assert.match(skippedAtStart[3], /^work\.json — 이어하기 파일·원문데이터\(JSON\)는 다른 보드와 합칠 수 없습니다/);
    assert.match(skippedAtStart[4], /^9월 독서 사본\.csv — ‘9월 독서’ 보드와 글 내용이 같아 다시 넣지 않았습니다\.$/);
    // 합친 자료에는 파일 하나의 열 연결을 다시 적용할 수 없다.
    assert.equal(await page.locator("#openMapping").isHidden(), true);
    // 두 보드가 가리키는 같은 이름의 첨부는 올려 둔 파일 하나에 함께 연결되고, 없는 파일은 미연결로 남는다.
    assert.equal(await text("metricAssets"), "1");
    assert.equal(await text("metricUnresolved"), "1");
    const ids = await page.evaluate(() => [...document.querySelectorAll("#posts .post")].map((el) => el.dataset.postId));
    assert.deepEqual(ids, Array.from({ length: 12 }, (_, i) => "P-" + String(i + 1).padStart(4, "0")));
    // 가상의 공격 제목은 글자로만 보인다.
    assert.equal(await page.locator("#posts img").count(), 0);
    pass("several files at the start become one project: 3 boards, 12 posts in order, prefixed section names, a shared attachment linked once; 5 files that could not be joined are listed with reasons");

    // 3) 보드별·달별 ‘글 보기’, 체크 수 반영, 이름 바꾸기(겹치면 번호, 기호는 글자로).
    await page.locator("#boardsList li").nth(1).locator("button").click();
    assert.deepEqual(await shown(), ["P-0006", "P-0007", "P-0008", "P-0009"]);
    assert.match(await text("onlyPostsLabel"), /보드 ‘10월 과학’/);
    await page.locator("#posts .post").first().locator("input[type=checkbox]").uncheck();
    assert.match((await boards())[1].facts, /글 4편\(체크 3편\)/);
    await page.locator("#boardsMonths li").nth(1).locator("button").click();
    assert.deepEqual(await shown(), ["P-0001", "P-0002", "P-0003", "P-0004"]);
    await page.locator("#boardsMonths li").last().locator("button").click();
    assert.equal((await shown()).length, 2);
    await page.click("#onlyPostsClear");
    assert.equal((await shown()).length, 12);
    const nameInput = (n) => page.locator("#boardsList li").nth(n).locator("input");
    await nameInput(1).fill("  과학 › <b>탐구</b>  ");
    await nameInput(1).press("Enter");
    assert.equal(await nameInput(1).inputValue(), "과학 - <b>탐구</b>");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.board), "B-02", "the name box keeps the focus after redrawing");
    assert.match(await text("boardsStatus"), /보드 이름을 ‘과학 - <b>탐구<\/b>’\(으\)로 바꿨습니다\. 섹션 이름과 저장할 때의 폴더·파일 이름에도 반영됩니다\./);
    assert.deepEqual((await sections()).slice(2, 5), ["과학 - <b>탐구</b> › 관찰", "과학 - <b>탐구</b> › 실험", "과학 - <b>탐구</b>"]);
    assert.equal(await page.locator("#boardsDrawer b, #sectionFilter b").count(), 2, "only the two <b> of the fixed hint exist; the typed tag is text");
    await nameInput(2).fill("9월 독서");
    await nameInput(2).press("Tab");
    assert.equal(await nameInput(2).inputValue(), "9월 독서 (2)");
    await nameInput(2).fill("");
    await nameInput(2).press("Enter");
    assert.equal(await nameInput(2).inputValue(), "보드");
    await nameInput(1).fill("10월 과학");
    await nameInput(1).press("Enter");
    await nameInput(2).fill("3월 모둠");
    await nameInput(2).press("Enter");
    assert.deepEqual((await boards()).map((b) => b.name), ["9월 독서", "10월 과학", "3월 모둠"]);
    assert.equal(await text("metricTotal"), "12");
    assert.equal(await text("metricSelected"), "11", "renaming keeps the unchecked post unchecked");
    pass("‘글 보기’ narrows the list to one board or one month; the checked count follows; a board can be renamed (clashes numbered, markup kept as text) and the section names follow");

    // 4) 문집: 보드별·달별로 묶어 인쇄한다(체크한 글만).
    await page.locator("#bookDrawer > summary").click();
    await page.locator("#bookOutline li").first().waitFor();
    const printBook = async (group) => {
      await page.selectOption("#bookGroup", group);
      const before = await page.evaluate(() => window.__printCalls);
      await page.click("#bookPrint");
      await page.waitForFunction((n) => window.__printCalls > n, before);
      const doc = await page.evaluate(() =>
        [...document.querySelectorAll("#printDoc .book-chapter")].map((c) => `${c.querySelector(".book-chapter-title")?.textContent}:${c.querySelectorAll(".book-piece").length}`),
      );
      await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
      return doc;
    };
    assert.deepEqual(await printBook("board"), ["9월 독서:5", "10월 과학:3", "3월 모둠:3"]);
    assert.deepEqual(await printBook("month"), ["2026년 3월:2", "2026년 9월:4", "2026년 10월:2", "2026년 11월:1", "날짜를 알 수 없는 글:2"]);
    await page.selectOption("#bookGroup", "section");
    await page.locator("#bookDrawer > summary").click();
    pass("the book can be grouped by board (upload order) or by month as written (undated posts last); unchecked posts stay out");

    // 5) 저장 묶음(ZIP): 안내, 보드 이름이 붙은 섹션 폴더, 원문 위치는 원래 파일 기준, 수식 주입 방지. 원문데이터.json을 다시 열면 보드가 되살아난다.
    const zip = fflate.unzipSync(new Uint8Array(await grab("#saveZip")));
    const names = Object.keys(zip);
    const read = (name) => fflate.strFromU8(zip[name]);
    const guide = read("00_안내와목록/읽어주세요.txt");
    assert.match(guide, /여러 보드 합침: 보드 3개\(9월 독서, 10월 과학, 3월 모둠\)를 올린 순서대로 이은 자료입니다\./);
    assert(names.some((n) => n.startsWith("02_줄글정리/섹션별_글모음/S-003_10월 과학 › 관찰")), names.filter((n) => n.includes("섹션별")).join("\n"));
    assert(names.some((n) => n.startsWith("03_첨부자료/S-001_9월 독서 › 국어/P-0001_")));
    const all = read("02_줄글정리/전체_글모음.txt");
    assert.match(all, /원문 위치: 9월 독서\.csv \/ CSV \/ 행 2/);
    assert.match(all, /원문 위치: 10월 과학\.csv \/ CSV \/ 행 3/);
    assert.match(all, /원문 위치: 3월 모둠\.csv \/ CSV \/ 행 2/);
    assert.match(all, /섹션: 10월 과학 › 실험/);
    const listCsv = read("00_안내와목록/게시물목록.csv");
    assert(!/(^|,)"?=1\+1/m.test(listCsv), "a body starting with = is not written as a formula");
    const rawJson = JSON.parse(read("01_원문/원문데이터.json"));
    assert.deepEqual(rawJson.boards.map((b) => [b.id, b.title, b.sourceFile]), [
      ["B-01", "9월 독서", "9월 독서.csv"],
      ["B-02", "10월 과학", "10월 과학.csv"],
      ["B-03", "3월 모둠", "3월 모둠.csv"],
    ]);
    assert.equal(rawJson.posts.length, 11);
    assert.deepEqual([...new Set(rawJson.posts.map((p) => p.boardId))], ["B-01", "B-02", "B-03"]);
    const work = JSON.parse((await grab("#saveWork")).toString("utf8"));
    await home();
    // 처음으로 돌아가면 보드 목록과 안내가 지워진다.
    assert.deepEqual(
      await page.evaluate(() => ["boardsBrief", "boardsStatus", "boardsSummary", "boardsList", "boardsMonths", "boardsSkipped"].map((id) => document.getElementById(id).textContent).concat(document.getElementById("boardsDrawer").open)),
      ["", "", "", "", "", "", false],
    );
    await page.setInputFiles("#dataFile", { name: "원문데이터.json", mimeType: "application/json", buffer: Buffer.from(zip["01_원문/원문데이터.json"]) });
    await total(11);
    assert.equal(await text("boardsBrief"), "· 보드 3개 · 글 11편");
    // 체크하지 않은 글은 저장 묶음에 없으므로 섹션은 남은 글이 처음 나오는 순서다.
    assert.deepEqual((await sections()).slice(0, 4), ["9월 독서 › 국어", "9월 독서 › 도서관", "10월 과학 › 실험", "10월 과학 › 관찰"]);
    await openBoards();
    assert.deepEqual((await boards()).map((b) => b.name + "|" + b.facts.match(/글 \d+편/)[0]), ["9월 독서|글 5편", "10월 과학|글 3편", "3월 모둠|글 3편"]);
    await home();
    pass("save bundle: the guide names the boards, section folders carry the board name, every post keeps its own file and row, no formula cells; the saved JSON reopens with its boards");

    // 6) 이어하기 파일: 보드 기록·체크가 함께 저장되고 되살아난다. 보드 기록이 깨진 파일은 열지 않는다.
    assert.deepEqual(work.project.boards.map((b) => b.title), ["9월 독서", "10월 과학", "3월 모둠"]);
    assert.equal(work.project.posts.length, 12);
    const reopen = (json, name = "work.json") => page.setInputFiles("#dataFile", { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(json)) });
    await reopen(work);
    await total(12);
    assert.equal(await text("metricSelected"), "11");
    assert.equal(await text("boardsBrief"), "· 보드 3개 · 글 12편");
    assert.equal((await sections()).length, 7);
    assert.equal(await page.locator("#openMapping").isHidden(), true);
    await openBoards();
    const reopened = await boards();
    assert.equal(reopened[1].facts, "파일: 10월 과학.csv · 글 4편(체크 3편) · 섹션 3개 · 2026년 10월 ~ 2026년 11월 · 작성일을 알 수 없는 글 1편");
    assert.deepEqual(reopened[2].notes, ["※ 첨부 경로/링크 열을 찾지 못해 그 정보 없이 합쳤습니다.", "※ 글자 인코딩을 EUC-KR(으)로 자동 판별했습니다."]);
    // 다시 연 자료에도 보드를 더 이을 수 있고, 다시 저장하면 같은 보드 기록이 나온다.
    const again = JSON.parse((await grab("#saveWork")).toString("utf8"));
    assert.deepEqual(again.project.boards, work.project.boards);
    assert.deepEqual(again.project.sections, work.project.sections);
    assert.deepEqual(again.project.posts.map((p) => [p.id, p.boardId, p.selected, p.provenance.sourceFile, p.provenance.row]), work.project.posts.map((p) => [p.id, p.boardId, p.selected, p.provenance.sourceFile, p.provenance.row]));
    await home();
    const broken = (change) => {
      const copy = JSON.parse(JSON.stringify(work));
      change(copy.project);
      return copy;
    };
    for (const bad of [
      broken((p) => (p.boards[1].id = "B-07")),
      broken((p) => (p.posts[3].boardId = "B-03")),
      broken((p) => delete p.posts[0].boardId),
      broken((p) => (p.boards = {})),
    ]) {
      await reopen(bad, "bad.json");
      await page.waitForFunction(() => /작업 이어하기 파일을 읽을 수 없습니다/.test(document.getElementById("importStatus").textContent));
      assert(await page.locator("#startScreen").isVisible());
      await page.setInputFiles("#dataFile", []);
      await page.evaluate(() => (document.getElementById("importStatus").textContent = ""));
    }
    pass("work file: boards, names, notes and unchecked posts come back and save again unchanged; a file with a broken board record is refused");

    // 7) 파일 하나만 올리면 예전과 똑같다. 그 뒤 ‘보드 더 합치기’는 해 둔 작업을 그대로 두고 뒤에 잇는다.
    await page.setInputFiles("#attachments", [COVER]);
    await page.setInputFiles("#dataFile", [READING]);
    await total(5);
    assert.equal(await page.inputValue("#exportName"), "9월 독서");
    assert.deepEqual(await sections(), ["국어", "도서관"]);
    assert.equal(await text("boardsBrief"), "");
    assert.equal(await page.evaluate(() => document.getElementById("boardsDrawer").open), false);
    const single = JSON.parse((await grab("#saveWork")).toString("utf8"));
    assert.equal("boards" in single.project, false, "a single board is saved exactly as before");
    assert(single.project.posts.every((p) => !("boardId" in p)) && single.project.sections.every((s) => Object.keys(s).join() === "id,name"));
    await page.locator("#saveOptions > summary").click();
    assert.equal(await page.locator("#openMapping").isVisible(), true);
    await openBoards();
    assert.match(await text("boardsSummary"), /^지금은 보드 1개입니다\. \[＋ 보드 더 합치기\]/);
    assert.deepEqual(await boards(), [{ name: "9월 독서", facts: "파일: 9월 독서.csv · 글 5편(체크 5편) · 2026년 9월 ~ 2026년 10월", notes: [] }]);
    assert.equal(await page.locator("#boardsList input").count(), 0);
    // 해 둔 작업: 둘째 글 체크 해제, 첫 글 정리본 고치기.
    await page.locator("#posts .post").nth(1).locator("input[type=checkbox]").uncheck();
    const editedBefore = await page.evaluate(() => document.getElementById("metricSelected").textContent);
    assert.equal(editedBefore, "4");
    // 같은 내용의 파일만 고르면 아무것도 바뀌지 않는다.
    await addBoards([COPY], /더 합친 보드가 없습니다/);
    assert.equal(await text("metricTotal"), "5");
    assert.deepEqual(await skippedList(), ["9월 독서 사본.csv — ‘9월 독서’ 보드와 글 내용이 같아 다시 넣지 않았습니다."]);
    assert.equal(await page.locator("#openMapping").isVisible(), true, "nothing was merged, so the column mapping is still available");
    assert.deepEqual(await sections(), ["국어", "도서관"]);
    // 두 보드를 더 잇는다(엑셀 100편 포함).
    await addBoards([SCIENCE, HUNDRED, NO_COLUMNS]);
    await total(109);
    assert.match(await text("boardsStatus"), /^보드 2개를 더 합쳤습니다\(글 104편 추가 · 이제 보드 3개, 글 109편\)\. 먼저 해 둔 체크·고친 글·첨부 연결은 그대로입니다\./);
    assert.equal(await text("metricSelected"), "108");
    assert.equal(await page.locator("#openMapping").isHidden(), true);
    assert.deepEqual((await sections()).slice(0, 5), ["9월 독서 › 국어", "9월 독서 › 도서관", "10월 과학 › 관찰", "10월 과학 › 실험", "10월 과학"]);
    assert.deepEqual((await boards()).map((b) => b.name + "|" + b.facts.match(/글 \d+편\(체크 \d+편\)/)[0]), ["9월 독서|글 5편(체크 4편)", "10월 과학|글 4편(체크 4편)", "1학기 글|글 100편(체크 100편)"]);
    assert.deepEqual(await skippedList(), ["빈칸.csv — 제목·본문·첨부 열을 찾지 못했습니다. 이 파일만 따로 올려 열을 직접 연결해 주세요."]);
    assert.equal(await text("boardsBrief"), "· 보드 3개 · 글 109편");
    // 새 보드의 첨부도 이미 올려 둔 파일과 이름으로 연결된다(표지.png는 두 보드가 함께 쓴다).
    assert.equal(await text("metricAssets"), "1");
    const merged = JSON.parse((await grab("#saveWork")).toString("utf8"));
    assert.deepEqual(merged.project.posts.slice(0, 6).map((p) => [p.id, p.boardId, p.selected]), [
      ["P-0001", "B-01", true],
      ["P-0002", "B-01", false],
      ["P-0003", "B-01", true],
      ["P-0004", "B-01", true],
      ["P-0005", "B-01", true],
      ["P-0006", "B-02", true],
    ]);
    assert.equal(merged.project.posts.at(-1).id, "P-0109");
    assert.equal(merged.project.posts.at(-1).provenance.sourceFile, "1학기 글.xlsx");
    assert.deepEqual(merged.links.filter((l) => l.asset).map((l) => [l.id, l.asset.path]), [["A-0001", "표지.png"], ["A-0002", "표지.png"]]);
    pass("one file alone behaves and saves exactly as before; ‘보드 더 합치기’ appends 2 boards (104 posts) after the existing ones, keeps the unchecked post and links, refuses an identical board and reports the unreadable file");

    // 8) 읽는 도중 ‘처리 중지’: 아무것도 합치지 않고 자료는 그대로다. 그 뒤 다시 합칠 수 있다. 예시 체험에서는 합치지 않는다.
    const stopWhen = (statusId, mark) =>
      page.evaluate(
        ([statusId, mark]) => {
          const el = document.getElementById(statusId);
          const watch = new MutationObserver(() => {
            if (el.textContent.includes(mark)) {
              watch.disconnect();
              document.getElementById("cancelLocal").click();
            }
          });
          watch.observe(el, { childList: true, characterData: true, subtree: true });
        },
        [statusId, mark],
      );
    await stopWhen("boardsStatus", "2/2");
    await page.setInputFiles("#boardFiles", [GROUPS, csvFile("추가.csv", Buffer.from("제목,본문\n가,나\n"))]);
    await page.waitForFunction(() => /파일 읽기를 멈췄습니다/.test(document.getElementById("boardsStatus").textContent));
    assert.equal(await text("boardsStatus"), "파일 읽기를 멈췄습니다. 아무것도 합치지 않았고 기존 자료는 그대로입니다.");
    assert.equal(await text("metricTotal"), "109");
    assert.equal(await text("boardsBrief"), "· 보드 3개 · 글 109편");
    assert.equal(await page.locator("#boardsAdd").isDisabled(), false, "the button is released after stopping");
    await addBoards([GROUPS]);
    await total(112);
    assert.equal((await boards()).length, 4);
    await home();
    await stopWhen("importStatus", "2/3");
    await page.setInputFiles("#dataFile", [READING, SCIENCE, GROUPS]);
    await page.waitForFunction(() => /파일 읽기를 멈췄습니다/.test(document.getElementById("importStatus").textContent));
    assert(await page.locator("#startScreen").isVisible());
    assert.equal(await text("metricTotal"), "0");
    await page.setInputFiles("#dataFile", []);
    await page.click("#loadSampleBtn");
    await page.locator("#resultScreen").waitFor({ state: "visible" });
    await openBoards();
    const chooser = { opened: false };
    page.once("filechooser", () => (chooser.opened = true));
    await page.click("#boardsAdd");
    assert.equal(await text("boardsStatus"), "예시 체험에서는 보드를 합칠 수 없습니다. 리셋한 뒤 실제 파일을 올려 주세요.");
    assert.equal(chooser.opened, false);
    await home();
    pass("stopping in the middle joins nothing (later and at the start) and the next attempt works; the sample cannot be merged into");

    // 9) 끌어다 놓기: 게시물 파일 여러 개와 첨부를 함께 놓으면 보드로 합치고 첨부는 첨부 칸으로 간다. 어디에도 남기거나 보내지 않는다.
    await page.evaluate(
      async ([reading, science]) => {
        const dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(reading), (c) => c.charCodeAt(0))], "9월 독서.csv", { type: "text/csv" }));
        dt.items.add(new File([Uint8Array.from(atob(science), (c) => c.charCodeAt(0))], "10월 과학.csv", { type: "text/csv" }));
        dt.items.add(new File(["fictional cover bytes"], "표지.png", { type: "image/png" }));
        document.getElementById("dropZone").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      },
      [READING.buffer.toString("base64"), SCIENCE.buffer.toString("base64")],
    );
    await total(9);
    assert.equal(await text("boardsBrief"), "· 보드 2개 · 글 9편");
    assert.equal(await text("metricAssets"), "1");
    assert.deepEqual(await skippedList(), []);
    const stored = await page.evaluate(async () => {
      const out = [JSON.stringify(Object.entries(localStorage)), JSON.stringify(Object.entries(sessionStorage)), location.href, document.cookie];
      out.push(JSON.stringify((await indexedDB.databases?.()) || []));
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(req.url);
      return out.join("\n");
    });
    for (const secret of [SECRET, "9월 독서", "김하늘"]) assert(!stored.includes(secret) && !stored.includes(encodeURIComponent(secret)), secret + " was stored");
    assert(!sent.join("\n").includes(SECRET) && !sent.join("\n").includes(encodeURIComponent("9월 독서")));
    assert.deepEqual(external, []);
    // 가상의 공격 제목(<img onerror>)이 여러 화면에 그려졌지만 실행되지 않았다.
    assert.equal(await page.evaluate(() => window.bad), undefined);
    assert.deepEqual(pageErrors, []);
    await home();
    await context.close();
    pass("dropping several post files with an attachment merges the boards and keeps the attachment; nothing is written to browser storage or sent anywhere, and hostile titles stay text");

    // 10) 휴대폰(390px, 터치 흉내): 가로 넘침 없음, 누를 곳 44px 이상, 입력 글자 16px.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const mp = await phone.newPage();
    mp.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    mp.on("pageerror", (e) => pageErrors.push(String(e)));
    await mp.goto(site + "index.html");
    await mp.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    assert.equal(await mp.evaluate(() => document.getElementById("dataFile").multiple), true);
    await mp.setInputFiles("#dataFile", [READING, SCIENCE, GROUPS, NO_COLUMNS]);
    await mp.waitForFunction(() => document.getElementById("metricTotal").textContent === "12");
    await mp.locator("#boardsList li").first().waitFor();
    const layout = await mp.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const targets = [...document.querySelectorAll("#boardsDrawer button, #boardsDrawer input[type=text], #boardsDrawer > summary")].filter((el) => el.offsetParent);
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: targets.filter((el) => box(el).height < 44).map((el) => el.id || el.className || el.tagName),
        count: targets.length,
        fonts: [...document.querySelectorAll("#boardsList input")].map((el) => getComputedStyle(el).fontSize),
        fits: [...document.querySelectorAll("#boardsDrawer li, #boardsDrawer button, #boardsDrawer input[type=text], #boardsSkippedBox")].every((el) => box(el).right <= innerWidth + 0.5 && box(el).left >= 0),
      };
    });
    assert(layout.overflow <= 0, "horizontal overflow " + layout.overflow);
    assert.deepEqual(layout.small, []);
    assert(layout.count >= 13, "targets " + layout.count);
    assert.deepEqual(layout.fonts, ["16px", "16px", "16px"]);
    assert.equal(layout.fits, true);
    await mp.locator("#boardsList li").nth(2).locator("button").tap();
    assert.equal(await mp.locator("#posts .post").count(), 3);
    assert.deepEqual(pageErrors, []);
    await phone.close();
    pass(`phone width 390px: no sideways scrolling, ${layout.count} touch targets all 44px or taller, 16px input text, board and month lists fit`);

    console.log(`\n${checks.length} checks passed (fictional boards and names, local origin, emulated touch, print dialog replaced by a counter)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
