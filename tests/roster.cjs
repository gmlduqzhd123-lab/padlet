// Developer-only regression checks (2026-12-18): 제출 현황(명단 대조).
// What is checked: reading a pasted class list, matching it against the author column (and, when asked,
// the title), the teacher's manual corrections, "show these posts", copy/CSV output (formula-safe),
// and that the class list never reaches storage, the ZIP, the work file or the network.
// Fictional names and posts only. Local temporary HTTP origin and headless Chromium; touch is emulated.
// The saved NAME of the CSV download is not verified (this headless browser reports "download").
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const { chromium, launchOptions, asciiCopy } = require("./helpers.cjs");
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
// 표 계산 프로그램에서 복사한 모양(탭, 머리글 포함). ‘로스터전용’은 어떤 게시물에도 없는 이름이다.
const ROSTER = "번호\t이름\n1\t김하늘\n2\t이바다\n3\t박산\n4\t최강\n5\t정들\n6\t한별\n7\t김민준\n8\t김민준\n9\t로스터전용\n";
const SECRET = "로스터전용";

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
    await page.goto(site + "index.html");
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    const text = (id) => page.locator("#" + id).textContent();
    const grab = async (selector) => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator(selector).click()]);
      return fs.readFileSync(await download.path());
    };
    const table = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("#rosterRows tr")].map((tr) => [...tr.children].slice(0, 4).map((c) => c.textContent.trim()).join("|")),
      );
    const missing = () => page.evaluate(() => [...document.querySelectorAll("#rosterMissing li")].map((li) => li.textContent));
    const listed = () => page.evaluate(() => [...document.querySelectorAll("#posts .post > button")].map((b) => b.textContent));
    const reviewRow = (label) => page.locator("#rosterReview li", { hasText: label });

    // 1) 명단 읽기(화면 없이 계산만): 번호·쉼표·표 복사·머리글·같은 이름·한도.
    const unit = await page.evaluate(async (v) => {
      const m = await import(`./assets/js/roster.js?v=${v}`);
      const names = (raw) => m.parseRoster(raw).students.map((s) => (s.no ? s.no + ":" : "") + s.name);
      const many = Array.from({ length: 205 }, (_, i) => "학생" + i).join("\n");
      return {
        lines: names("1 김하늘\n2. 이바다\n3번 박산\n(4) 최강\n  \n정들"),
        commas: names("김하늘, 이바다，박산;최강"),
        sheet: names("번호\t이름\t성별\n1\t김하늘\t여\n2\t이바다\t남"),
        junk: names("이름\n12\n김하늘"),
        nfd: m.parseRoster("김하늘".normalize("NFD")).students[0].key === m.nameKey("김 하늘"),
        dup: m.parseRoster("김민준\n김민준\n이바다"),
        long: m.parseRoster("가".repeat(41) + "\n김하늘"),
        limit: [m.parseRoster(many).students.length, m.parseRoster(many).notes.join(" ")],
      };
    }, version);
    assert.deepEqual(unit.lines, ["1:김하늘", "2:이바다", "3:박산", "4:최강", "정들"]);
    assert.deepEqual(unit.commas, ["김하늘", "이바다", "박산", "최강"]);
    assert.deepEqual(unit.sheet, ["1:김하늘", "2:이바다"]);
    assert.deepEqual(unit.junk, ["김하늘"]);
    assert.equal(unit.nfd, true);
    assert.deepEqual(unit.dup.students.map((s) => s.dup), [true, true, false]);
    assert.match(unit.dup.notes.join(" "), /같은 이름이 여러 번.*김민준/);
    assert.equal(unit.long.students.length, 1);
    assert.match(unit.long.notes.join(" "), /40자를 넘는 줄 1개/);
    assert.equal(unit.limit[0], 200);
    assert.match(unit.limit[1], /200명까지.*5명은 빠졌습니다/);
    pass("class list is read from numbered lines, comma lists and spreadsheet rows; headers, bare numbers, over-long lines and names past 200 are left out and reported");

    // 1-2) 2026-12-24: 학번(4~6자리)과 “N반 N번” 꼴. 번호의 뒷자리나 ‘반’이 이름에 붙지 않아야 한다.
    {
      const ids = await page.evaluate(async (v) => {
        const m = await import(`./assets/js/roster.js?v=${v}`);
        const names = (raw) => m.parseRoster(raw).students.map((s) => (s.no ? s.no + ":" : "") + s.name);
        const roster = m.parseRoster("20301 김하늘\n20302 이바다\n2314 박초록");
        const posts = ["김하늘", "이바다", "박초록"].map((a, i) => ({ id: "p" + i, authorOriginal: a, titleOriginal: "" }));
        const r = m.matchRoster(posts, roster.students);
        return {
          ids: names("20301 김하늘\n20302 이바다\n2314 박초록\n100001 정여섯"),
          notes: roster.notes,
          matched: [r.summary.matchedPosts, r.students.filter((s) => !s.count).length],
          classNo: names("3반 4번 김하늘\n3반 최둘\n1학년 3반 12번 이바다\n2학년 박초록"),
          glued: names("20301김하늘, 20302 이바다; 3-4 박초록"),
          sheet: names("20301\t김하늘\n20302\t이바다\t남"),
          old: names("1 김하늘\n12 이바다\n123 박초록\n(3) 최둘\n[4] 한셋\n5번 정넷\n6: 강다섯\n7-윤여섯\n8·임일곱\n9. 오여덟"),
          plain: names("김하늘\n3반\n4번\n12345\nKim 2nd\n김 3"),
          // 성이 ‘반’인 학생, ‘학년’으로 시작하는 별명: 번호 뒤의 ‘반’·‘학년’을 학급 표기로 떼어 내면 안 된다.
          ban: names("1 반기문\n12 반하늘\n1반기문\n2. 반지수\n5번 반지수\n20301 반기문\n3반 반기문\n3반 7번 반기문\n7 반 아이\n1 학년초\n10 학년대표 김"),
          spaced: names("3 반 4번 김하늘\n1 학년 3 반 12번 이바다\n3반4번 최둘"),
          banMatched: (() => {
            const list = m.parseRoster("1 반기문\n2 김하늘").students;
            const res = m.matchRoster([{ id: "p0", authorOriginal: "반기문", titleOriginal: "" }], list);
            return res.students.map((s) => `${s.no}:${s.name}:${s.status}`);
          })(),
        };
      }, version);
      assert.deepEqual(ids.ids, ["20301:김하늘", "20302:이바다", "2314:박초록", "100001:정여섯"]);
      assert.deepEqual(ids.notes, []);
      assert.deepEqual(ids.matched, [3, 0], "all three student-number lines must match their posts");
      assert.deepEqual(ids.classNo, ["4:김하늘", "최둘", "12:이바다", "박초록"]);
      assert.deepEqual(ids.glued, ["20301:김하늘", "20302:이바다", "3-4:박초록"]);
      assert.deepEqual(ids.sheet, ["20301:김하늘", "20302:이바다"]);
      // 전부터 읽던 꼴은 그대로다.
      assert.deepEqual(ids.old, ["1:김하늘", "12:이바다", "123:박초록", "3:최둘", "4:한셋", "5:정넷", "6:강다섯", "7:윤여섯", "8:임일곱", "9:오여덟"]);
      // 이름이 따로 없는 줄은 지어내지 않는다: 숫자만 있는 줄은 빼고, 나머지는 적힌 그대로 둔다.
      assert.deepEqual(ids.plain, ["김하늘", "3반", "4번", "Kim 2nd", "김 3"]);
      pass("student numbers of 4–6 digits (20301 김하늘, 2314 박초록) and ‘3반 4번 김하늘’ give the right names and match their posts; earlier formats still read the same");
      assert.deepEqual(
        ids.ban,
        ["1:반기문", "12:반하늘", "1:반기문", "2:반지수", "5:반지수", "20301:반기문", "반기문", "7:반기문", "7:반 아이", "1:학년초", "10:학년대표 김"],
        "a number followed by a name that starts with 반 or 학년 keeps both the number and the whole name",
      );
      assert.deepEqual(ids.spaced, ["4:김하늘", "12:이바다", "4:최둘"]);
      assert.deepEqual(ids.banMatched, ["1:반기문:done", "2:김하늘:none"], "a student whose family name is 반 must be matched with their post");
      pass("a family name 반 after the number (1 반기문, 12 반하늘, 1반기문) keeps its number and full name; ‘3반 반기문’ and spaced ‘3 반 4번’ still read as class labels");
    }

    // 2) 견주기(계산만): 같은 이름, 표기 안의 이름, 겹치는 이름, 한 글자 이름, 제목, 직접 연결, 원문 불변.
    const match = await page.evaluate(async (v) => {
      const m = await import(`./assets/js/roster.js?v=${v}`);
      const roster = m.parseRoster("김하\n김하늘\n이바다\n박\n정들\n한별").students;
      const posts = [
        { id: "a", authorOriginal: "KIM", titleOriginal: "" },
        { id: "b", authorOriginal: "5번 김하늘", titleOriginal: "" },
        { id: "c", authorOriginal: "박씨네", titleOriginal: "" },
        { id: "d", authorOriginal: "정들 한별", titleOriginal: "" },
        { id: "e", authorOriginal: "", titleOriginal: "이바다의 일기" },
        { id: "f", authorOriginal: "모둠장", titleOriginal: "김하의 글" },
      ];
      const before = JSON.stringify(posts);
      const pick = (r) => ({
        counts: Object.fromEntries(r.students.map((s) => [s.name, s.count + ":" + s.kinds.join("+")])),
        authors: Object.fromEntries(r.authors.map((a) => [a.label, a.kind + (a.student ? ">" + a.student : "")])),
        summary: r.summary,
      });
      const en = m.matchRoster([{ id: "x", authorOriginal: " kim  ", titleOriginal: "" }], m.parseRoster("Kim").students);
      return {
        plain: pick(m.matchRoster(posts, roster)),
        title: pick(m.matchRoster(posts, roster, { useTitle: true })),
        manual: pick(m.matchRoster(posts, roster, { useTitle: true, manual: new Map([[m.nameKey("KIM"), m.nameKey("이바다")], [m.nameKey("모둠장"), ""]]) })),
        untouched: JSON.stringify(posts) === before,
        english: en.students[0].count,
      };
    }, version);
    // “5번 김하늘”에는 “김하”도 들어 있지만 더 긴 “김하늘” 하나로 본다. 한 글자 이름 “박”은 “박씨네”에 연결하지 않는다.
    assert.deepEqual(match.plain.counts, { 김하: "0:", 김하늘: "1:contains", 이바다: "0:", 박: "0:", 정들: "0:", 한별: "0:" });
    assert.deepEqual(match.plain.authors, { KIM: "unmatched", "5번 김하늘": "contains>김하늘", 박씨네: "unmatched", "정들 한별": "ambiguous", 모둠장: "unmatched" });
    assert.equal(match.plain.summary.matchedPosts, 1);
    assert.deepEqual([match.title.counts.이바다, match.title.counts.김하, match.title.summary.titleMatches], ["1:title", "1:title", 2]);
    // 직접 연결이 가장 먼저다. ‘명단에 없는 사람’으로 정한 작성자의 글은 제목으로도 연결하지 않는다.
    assert.deepEqual([match.manual.counts.이바다, match.manual.counts.김하], ["2:manual+title", "0:"]);
    assert.deepEqual([match.manual.authors.KIM, match.manual.authors.모둠장], ["manual>이바다", "excluded"]);
    assert.equal(match.untouched, true);
    assert.equal(match.english, 1);
    pass("matching: same name, a name inside the author text (longest one wins, never a one-letter name), ambiguous pairs left alone, title only when asked, manual choices first; posts are not modified");

    // 3) 화면: 가상 게시물 12건을 올리고 명단을 붙여 넣는다.
    await page.setInputFiles("#dataFile", fixture("가상명단대조.csv"));
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "12");
    assert.equal(await page.locator("#rosterResult").isHidden(), true);
    await page.locator("#rosterDrawer > summary").click();
    // 입력 칸의 설명이 읽을 수 있는 표기(번호·학번·‘3반 4번’)를 알려 준다.
    assert.match(await page.locator("label[for=rosterNames]").innerText(), /앞에 번호나 학번, ‘3반 4번’을 붙여도 됩니다/);
    await page.fill("#rosterNames", ROSTER);
    await page.click("#rosterCheck");
    await page.locator("#rosterResult").waitFor({ state: "visible" });
    assert.match(await text("rosterCounts"), /^명단 9명 · 낸 학생 2명 · 안 낸 학생 5명 · 확인 필요 2명 · 명단과 연결하지 못한 글 7편 \(가져온 글 12편 기준/);
    assert.deepEqual(await missing(), ["3 박산", "4 최강", "5 정들", "6 한별", "9 로스터전용"]);
    assert.deepEqual(await table(), [
      "1|김하늘|2편|냄",
      "2|이바다|2편|냄 작성자 표기에 이름이 들어 있음",
      "3|박산|0편|안 냄",
      "4|최강|0편|안 냄",
      "5|정들|0편|안 냄",
      "6|한별|0편|안 냄",
      "7|김민준|1편|확인 필요(같은 이름)",
      "8|김민준|1편|확인 필요(같은 이름)",
      "9|로스터전용|0편|안 냄",
    ]);
    assert.match(await text("rosterStatus"), /같은 이름이 여러 번 있습니다\(김민준\)/);
    assert.match(await text("rosterBrief"), /낸 학생 2 \/ 9명/);
    pass("on screen: 9 students from a pasted sheet, who submitted, who did not, and two same-name students marked 'check' instead of guessed");

    // 4) 작성자 표기 확인: 추정으로 연결한 것과 연결하지 못한 것을 보여 주고, 교사가 직접 바꿀 수 있다.
    assert.match(await reviewRow("3번 이바다").textContent(), /1편 → 이바다 \(표기 안에 이름이 들어 있어 연결함\)/);
    assert.match(await reviewRow("‘하늘이’").textContent(), /1편 · 명단에서 찾지 못함/);
    assert.match(await reviewRow("정들·한별").textContent(), /명단의 이름 여러 개\(정들, 한별\)가 들어 있어 연결하지 않음/);
    assert.match(await reviewRow("작성자 칸이 빈 글").textContent(), /작성자 칸이 빈 글 2편/);
    const key = await page.evaluate(async (v) => (await import(`./assets/js/roster.js?v=${v}`)).nameKey("김하늘"), version);
    await reviewRow("‘하늘이’").locator("select").selectOption(key);
    assert.equal((await table())[0], "1|김하늘|3편|냄 직접 연결함");
    assert.match(await reviewRow("‘하늘이’").textContent(), /→ 김하늘 \(직접 연결함\)/);
    await reviewRow("3번 이바다").locator("select").selectOption({ label: "명단에 없는 사람" });
    assert.equal((await table())[1], "2|이바다|1편|냄");
    assert.match(await reviewRow("3번 이바다").textContent(), /명단에 없는 사람으로 정함/);
    await reviewRow("3번 이바다").locator("select").selectOption({ label: "자동으로 판단" });
    assert.equal((await table())[1], "2|이바다|2편|냄 작성자 표기에 이름이 들어 있음");
    // 원문의 작성자 칸은 그대로다(목록의 작성자 표시로 확인).
    assert.equal(await page.locator("#posts .post label", { hasText: "하늘이" }).count(), 1);
    pass("spelling review: guessed and unmatched authors are listed with the reason; the teacher can link, exclude or return to automatic, and the original author text stays as it was");

    // 5) 제목에 적힌 이름도 찾기.
    await page.check("#rosterUseTitle");
    assert.match(await text("rosterCounts"), /낸 학생 4명 · 안 낸 학생 3명/);
    assert.deepEqual(await missing(), ["5 정들", "6 한별", "9 로스터전용"]);
    assert.deepEqual((await table()).slice(2, 4), ["3|박산|1편|냄 제목에 적힌 이름", "4|최강|1편|냄 제목에 적힌 이름"]);
    assert.match(await text("rosterStatus"), /제목에 적힌 이름으로 연결한 글이 2편/);
    assert.match(await reviewRow("작성자 칸이 빈 글").textContent(), /작성자 칸이 빈 글 1편/);
    pass("'also look in titles' links two more posts by the name written in the title and says how many");

    // 6) 글 보기: 그 학생의 글만 목록에 보이고, 걸려 있던 검색은 풀린다. ‘모든 글 보기’로 되돌린다.
    await page.fill("#search", "아무것도없는검색어");
    await page.waitForFunction(() => document.querySelectorAll("#posts .post").length === 0);
    await page.locator("#rosterRows tr", { hasText: "김하늘" }).locator(".roster-view").click();
    assert.deepEqual(await listed(), ["독서 감상문", "두 번째 감상문", "별명으로 올린 글"]);
    assert.equal((await text("onlyPostsLabel")).trim(), "‘김하늘’의 글 3편만 보는 중");
    assert.equal(await page.inputValue("#search"), "");
    assert.match(await text("resultCount"), /게시물 12개 중 3개 표시/);
    assert.equal(await text("selectAll"), "보이는 3개 선택");
    await reviewRow("작성자 칸이 빈 글").locator(".roster-view").click();
    assert.deepEqual(await listed(), ["작성자도 제목도 없는 글"]);
    await page.click("#onlyPostsClear");
    assert.equal((await listed()).length, 12);
    assert.equal(await page.locator("#onlyPostsBar").isHidden(), true);
    pass("'view posts' shows exactly that student's posts (other filters cleared) and 'all posts' restores the list");

    // 7) 복사·CSV: 표 모양, 수식처럼 보이는 칸은 작은따옴표로 막는다.
    const copied = await page.evaluate(async (v) => {
      const m = await import(`./assets/js/roster.js?v=${v}`);
      const r = m.matchRoster([{ id: "1", authorOriginal: "=1+1", titleOriginal: "" }], m.parseRoster("3 김하늘\n+이바다").students);
      return m.rosterText(r).split("\n").map((l) => l.split("\t"));
    }, version);
    assert.deepEqual(copied[0], ["번호", "이름", "낸 글 수", "상태", "비고"]);
    assert.deepEqual(copied[1].slice(0, 4), ["3", "김하늘", "0", "안 냄"]);
    assert.equal(copied[2][1], "'+이바다");
    assert.equal(copied.find((r) => r[1] === "'=1+1")[3], "명단에서 찾지 못함");
    const csvText = (await grab("#rosterCsv")).toString("utf8");
    assert.equal(csvText.charCodeAt(0), 0xfeff);
    const csvLines = csvText.slice(1).split("\r\n");
    assert.equal(csvLines[0], '"번호","이름","낸 글 수","상태","비고"');
    assert.equal(csvLines[1], '"1","김하늘","3","냄","직접 연결함"');
    assert(csvLines.includes('"7","김민준","1","확인 필요(같은 이름)",""'));
    assert(csvLines.some((l) => l.startsWith('"","\'=HYPERLINK(')), "formula-like author must be quoted as text");
    assert(!csvLines.some((l) => /^"[^"]*","=/.test(l)), "no cell may start with =");
    assert.match(await text("rosterStatus"), /다운로드를 시작했습니다.*다운로드 목록에서 확인/);
    assert.doesNotMatch(await text("rosterStatus"), /저장했습니다|저장 완료/);
    pass("copy text and CSV carry the table; cells that look like formulas are neutralised; the app only claims the download started");

    // 8) 명단은 어디에도 남지 않는다: 브라우저 저장소, 저장 묶음(ZIP), 이어하기 파일, 네트워크.
    const stored = await page.evaluate(async () => {
      const out = [JSON.stringify(Object.entries(localStorage)), JSON.stringify(Object.entries(sessionStorage)), location.href, document.cookie];
      out.push(JSON.stringify((await indexedDB.databases?.()) || []));
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(req.url);
      return out.join("\n");
    });
    assert(!stored.includes(SECRET));
    const zip = fflate.unzipSync(new Uint8Array(await grab("#saveZip")));
    for (const [name, bytes] of Object.entries(zip)) assert(!(name + fflate.strFromU8(bytes)).includes(SECRET), "class list leaked into " + name);
    assert(Object.keys(zip).length > 5);
    assert(!Object.keys(zip).some((n) => /제출현황|명단/.test(n)));
    const work = (await grab("#saveWork")).toString("utf8");
    assert(work.includes("하늘이") && !work.includes(SECRET) && !/roster|명단/.test(work));
    assert(!sent.join("\n").includes(SECRET) && !sent.join("\n").includes(encodeURIComponent(SECRET)));
    pass("the class list is not written to browser storage, the ZIP, the work file or any request");

    // 9) 자료가 바뀌면 다시 세고, 처음으로 돌아가면 명단과 결과를 모두 지운다.
    await page.locator("#rosterRows tr", { hasText: "이바다" }).locator(".roster-view").click();
    assert.equal(await page.locator("#onlyPostsBar").isVisible(), true);
    await page.locator(".reset-btn:visible").first().click();
    await page.locator("#startScreen").waitFor({ state: "visible" });
    assert.deepEqual(
      await page.evaluate(() => [
        document.getElementById("rosterNames").value,
        document.getElementById("rosterResult").hidden,
        document.getElementById("rosterRows").closest("details").open,
        document.getElementById("rosterUseTitle").checked,
        document.getElementById("rosterBrief").textContent,
      ]),
      ["", true, false, false, ""],
    );
    await page.setInputFiles("#dataFile", fixture("가상100.csv"));
    await page.waitForFunction(() => document.getElementById("metricTotal").textContent === "100");
    assert.equal(await page.locator("#onlyPostsBar").isHidden(), true);
    assert.equal(await page.locator("#posts .post").count(), 100);
    await page.locator("#rosterDrawer > summary").click();
    await page.click("#rosterCheck");
    assert.match(await text("rosterStatus"), /명단에서 이름을 찾지 못했습니다/);
    await page.fill("#rosterNames", "가상 작성자, 김하늘");
    await page.click("#rosterCheck");
    assert.match(await text("rosterCounts"), /^명단 2명 · 낸 학생 1명 · 안 낸 학생 1명 · 명단과 연결하지 못한 글 50편 \(가져온 글 100편/);
    assert.equal((await table())[0], "|가상 작성자|50편|냄");
    // 열 연결을 다시 맞추면(작성자 열을 뺌) 명단은 그대로 두고 새 자료로 다시 센다.
    await page.locator("#saveOptions > summary").click();
    await page.locator("#openMapping").click();
    await page.locator("#map-author").selectOption("-1");
    await page.locator("#importButton").click();
    await page.waitForFunction(() => !document.getElementById("mappingDialog").open);
    await page.waitForFunction(() => /낸 학생 0명/.test(document.getElementById("rosterCounts").textContent));
    assert.match(await text("rosterCounts"), /^명단 2명 · 낸 학생 0명 · 안 낸 학생 2명 · 명단과 연결하지 못한 글 100편/);
    assert.match(await text("rosterStatus"), /작성자 칸이 모두 비어 있습니다/);
    assert.equal(await page.locator("#rosterNames").inputValue(), "가상 작성자, 김하늘");
    // 명단을 고치면 결과가 옛 명단 기준임을 알린다.
    await page.locator("#rosterNames").pressSequentially("\n이바다");
    assert.match(await text("rosterStatus"), /다시 눌러 주세요/);
    pass("'back to start' clears the class list, results and the post filter; an empty list is refused with guidance; counting works on the 100-post file and is redone when the columns are remapped");

    // 가상의 공격 글(<img onerror>, 수식)이 들어 있었지만 실행되지 않았다.
    assert.equal(await page.evaluate(() => window.bad), undefined);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(external, []);
    await context.close();

    // 10) 휴대폰(390px, 터치 흉내): 가로 넘침 없음, 누를 곳 44px 이상, 입력 글자 16px.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const mp = await phone.newPage();
    mp.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
    mp.on("pageerror", (e) => pageErrors.push(String(e)));
    await mp.goto(site + "index.html");
    await mp.waitForFunction(() => document.documentElement.dataset.appReady === "1");
    await mp.setInputFiles("#dataFile", fixture("가상명단대조.csv"));
    await mp.waitForFunction(() => document.getElementById("metricTotal").textContent === "12");
    await mp.locator("#rosterDrawer > summary").tap();
    await mp.fill("#rosterNames", ROSTER);
    await mp.locator("#rosterCheck").tap();
    await mp.locator("#rosterResult").waitFor({ state: "visible" });
    const layout = await mp.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const targets = [...document.querySelectorAll("#rosterDrawer button, #rosterDrawer select, #rosterDrawer .check-pill, #rosterDrawer > summary")].filter((el) => el.offsetParent);
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: targets.filter((el) => box(el).height < 44).map((el) => el.id || el.className || el.tagName),
        count: targets.length,
        font: getComputedStyle(document.getElementById("rosterNames")).fontSize,
        tableFits: box(document.querySelector(".roster-table")).width <= box(document.querySelector(".roster-table-wrap")).width + 1,
      };
    });
    assert(layout.overflow <= 0, "horizontal overflow " + layout.overflow);
    assert.deepEqual(layout.small, []);
    assert(layout.count >= 10);
    assert.equal(layout.font, "16px");
    assert.equal(layout.tableFits, true);
    await mp.locator("#rosterRows tr", { hasText: "김하늘" }).locator(".roster-view").tap();
    await mp.waitForFunction(() => !document.getElementById("onlyPostsBar").hidden);
    assert.equal(await mp.locator("#posts .post").count(), 2);
    assert.deepEqual(pageErrors, []);
    await phone.close();
    pass(`phone width 390px: no sideways scrolling, ${layout.count} touch targets all 44px or taller, 16px input text, table fits`);

    console.log(`\n${checks.length} checks passed (fictional names and posts, local origin, emulated touch)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
