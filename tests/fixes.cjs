// Developer-only regression checks for the first UX defect batch (2026-12-15).
// Fictional fixtures only; no live API and no real user data.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
// 다른 개발 환경에서는 PLAYWRIGHT_PATH로 Playwright 위치를 지정한다. 앱 실행 의존성이 아니다.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const { openSaveOptions } = require("./helpers.cjs");
const root = path.resolve(__dirname, "..");
// 일부 헤드리스 환경은 한글 경로의 파일 선택을 조용히 무시하므로 ASCII 이름의 임시 사본을 쓴다.
const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "padlet-fixes-"));
const fixture = (name) => {
  const copy = path.join(tmp, name.endsWith(".zip") ? "virtual.zip" : "virtual.csv");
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
    });
    const base = `http://127.0.0.1:${server.address().port}/repo/index.html`;
    const origin = new URL(base).origin;
    const errors = [],
      external = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      // 가상 XSS 본문의 인라인 핸들러를 CSP가 차단했다는 브라우저 보고는 기대 동작이다.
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
    let dialogAnswer = null;
    const dialogs = [];
    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.type());
      if (dialogAnswer === "accept") await dialog.accept();
      else await dialog.dismiss();
    });
    await page.goto(base);
    await page.waitForFunction(
      () => !document.getElementById("dataFile").disabled,
    );

    // 1·2: 게시물 파일만 먼저 올린 뒤 결과 화면에서 첨부를 추가하면 자동 연결된다.
    await page.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 100,
    );
    await idle(page);
    const before = await metric(page, "metricUnresolved");
    assert(before >= 3, "첨부 없이 가져오면 미연결 첨부가 남아야 한다");
    assert.equal(await metric(page, "metricAssets"), 0);
    assert(await page.locator("#addLocalAssets").isVisible());
    await page
      .locator("#supplementalFiles")
      .setInputFiles(fixture("가상첨부.zip"));
    await page.waitForFunction(() =>
      /자동 연결/.test(document.getElementById("attachAddStatus").textContent),
    );
    await idle(page);
    const status = await page.locator("#attachAddStatus").textContent();
    const linked = Number(status.match(/자동 연결 (\d+)개/)[1]);
    assert(linked >= 2, status);
    assert.equal(await metric(page, "metricUnresolved"), before - linked);
    assert.equal(await metric(page, "metricAssets"), linked);
    assert.match(status, /같은 이름이 여러 개/);
    pass(
      `late attachment add relinks by unique name (${linked} linked, ambiguous left manual)`,
    );

    // 3: 연결 해제 후 다른 파일로 다시 연결할 수 있다.
    await page.locator(".post button").first().click();
    const unlinkCount = await page.locator("#detail .unlink-btn").count();
    assert(unlinkCount >= 2);
    await page.locator("#detail .unlink-btn").first().click();
    assert.equal(await metric(page, "metricAssets"), linked - 1);
    assert.equal(
      await page.locator("#detail .unlink-btn").count(),
      unlinkCount - 1,
    );
    const select = page.locator("#detail select").first();
    assert(await select.isVisible());
    assert.doesNotMatch(await select.textContent(), /\d{4,} B\)/);
    await select.selectOption({ index: 1 });
    assert.equal(
      await page.locator("#detail .unlink-btn").count(),
      unlinkCount,
    );
    pass("linked attachment can be unlinked and relinked; sizes human-readable");

    // 6: 보기 전환 버튼과 체크박스의 키보드 조작·포커스 유지.
    await page.locator('.view-pill[data-view="original"]').focus();
    await page.keyboard.press("Enter");
    assert.equal(
      await page.evaluate(() => {
        const el = document.activeElement;
        return (
          el.tagName +
          ":" +
          el.dataset.view +
          ":" +
          el.getAttribute("aria-pressed")
        );
      }),
      "BUTTON:original:true",
    );
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await page.locator(".post input").first().focus();
    await page.keyboard.press("Space");
    assert.equal(await metric(page, "metricSelected"), 99);
    assert.equal(
      await page.evaluate(
        () =>
          document.activeElement.type +
          ":" +
          document.activeElement.closest(".post")?.dataset.postId,
      ),
      "checkbox:P-0001",
    );
    await page.keyboard.press("Space");
    assert.equal(await metric(page, "metricSelected"), 100);
    pass("view switch buttons and checkbox work by keyboard with focus kept");

    // 7: 필터 중 전체 선택/해제는 보이는 글에만 적용된다.
    await page.locator("#search").fill("가상 게시물 1");
    await page.waitForFunction(() =>
      /개 중/.test(document.getElementById("resultCount").textContent),
    );
    const visible = await page.locator(".post").count();
    assert(visible > 0 && visible < 100);
    assert.equal(
      await page.locator("#selectNone").textContent(),
      `보이는 ${visible}개 해제`,
    );
    await page.locator("#selectNone").click();
    assert.equal(await metric(page, "metricSelected"), 100 - visible);
    await page.locator("#selectAll").click();
    assert.equal(await metric(page, "metricSelected"), 100);
    await page.locator("#search").fill("");
    await page.waitForFunction(() =>
      /모두 표시/.test(document.getElementById("resultCount").textContent),
    );
    assert.equal(await page.locator("#selectAll").textContent(), "전체 선택");
    pass(`select all/none scoped to ${visible} visible posts while filtered`);

    // 4: 리셋은 확인을 거치고, 로고 클릭은 자료를 지우지 않는다.
    await page.locator("#brandHomeLink").click();
    assert.equal(await page.locator(".post").count(), 100);
    assert.equal(dialogs.length, 0);
    dialogAnswer = "dismiss";
    await page.locator(".reset-btn:visible").click();
    assert.deepEqual(dialogs, ["confirm"]);
    assert.equal(await page.locator(".post").count(), 100);
    assert(await page.locator("#resultScreen").isVisible());
    pass("brand click keeps data; reset asks first and cancel keeps data");

    // 5: 좁은 화면 결과 화면에서 가로 넘침이 없다.
    for (const width of [360, 390, 768, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      const wide = await page.evaluate(() =>
        document.documentElement.scrollWidth <= innerWidth
          ? ""
          : [...document.querySelectorAll("body *")]
              .filter(
                (el) =>
                  el.offsetParent &&
                  el.getBoundingClientRect().right > innerWidth + 0.5,
              )
              .map((el) => el.id || el.className || el.tagName)
              .slice(0, 8)
              .join(", ") || "unknown element",
      );
      assert.equal(wide, "", `overflow at ${width}px: ${wide}`);
    }
    // 리셋 버튼은 어느 너비에서든 하나만 보인다(넓으면 상단바, 좁으면 배너).
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.locator(".reset-btn:visible").count(), 1);
    }
    pass("no horizontal overflow on result screen at 360/390/768/1024px");
    await page.setViewportSize({ width: 1280, height: 900 });

    dialogAnswer = "accept";
    await page.locator("#resetProjectBtn").click();
    assert.equal(dialogs.length, 2);
    assert(await page.locator("#startScreen").isVisible());
    assert(await page.locator("#resultScreen").isHidden());
    pass("confirmed reset returns to start screen");

    // 예시 체험은 확인 없이 초기화되고, 첨부를 먼저 고르는 기존 흐름도 유지된다.
    await page.locator("#loadSampleBtn").click();
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 3,
    );
    await page.locator(".reset-btn:visible").click();
    assert.equal(dialogs.length, 2);
    assert(await page.locator("#startScreen").isVisible());
    await page.locator("#attachments").setInputFiles(fixture("가상첨부.zip"));
    await page.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
    await page.waitForFunction(
      () => document.querySelectorAll(".post").length === 100,
    );
    await idle(page);
    assert.equal(await metric(page, "metricAssets"), linked);
    pass("sample reset skips confirm; attachments-first flow links the same files");

    // ── 2026-12-24 입력 해석 고침 ──────────────────────────────────────────────
    // 가상 자료만 쓴다. 검사마다 새 페이지를 열어 서로 영향을 주지 않게 한다.
    const V = "?v=" + /assets\/js\/app\.js\?v=([\w.-]+)/.exec(fs.readFileSync(path.join(root, "index.html"), "utf8"))[1];
    const fresh = async () => {
      const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
      p.problems = [];
      p.asked = [];
      p.answer = "accept";
      p.on("pageerror", (e) => p.problems.push(e.message));
      p.on("console", (m) => {
        if (m.type() === "error") p.problems.push(m.text());
      });
      p.on("request", (r) => {
        if (new URL(r.url()).origin !== origin && !/^(blob|data):/.test(r.url())) p.problems.push("external request " + r.url());
      });
      p.on("dialog", async (d) => {
        p.asked.push(d.message());
        if (p.answer === "accept") await d.accept();
        else await d.dismiss();
      });
      await p.goto(base);
      await p.waitForFunction(() => document.documentElement.dataset.appReady === "1");
      return p;
    };
    const csvFile = (name, rows) => ({
      name,
      mimeType: "text/csv",
      buffer: Buffer.from("\ufeff" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "utf8"),
    });
    const imported = async (p, count) => {
      await p.waitForFunction((n) => document.querySelectorAll("#posts .post").length === n, count);
      await idle(p);
    };
    const titles = (p) => p.evaluate(() => [...document.querySelectorAll("#posts .post > button")].map((b) => b.textContent));
    const state = (p) =>
      p.evaluate(async (V) => {
        const { S } = await import("./assets/js/ui-state.js" + V);
        const { monthOf } = await import("./assets/js/boards.js" + V);
        return S.project.posts.map((x) => ({ id: x.id, title: x.titleOriginal, body: x.bodyOrganized, date: x.createdAtOriginal, month: monthOf(x.createdAtOriginal), author: x.authorOriginal }));
      }, V);
    const shown = (p, id) => p.locator("#" + id).textContent();
    const sortBy = async (p, mode) => {
      await p.locator("#sortOrder").selectOption(mode);
      await p.waitForFunction(() => !document.body.classList.contains("is-busy"));
    };

    // 6) 엑셀 날짜 칸은 ‘10/20/26’이 아니라 2026-10-20으로 읽는다(시각은 칸에 있을 때만). 글자로 적힌 날짜는 그대로 둔다.
    {
      const XLSX = require("../assets/vendor/xlsx-0.20.3.min.js");
      const serial = (y, m, d, hh = 0, mm = 0, ss = 0) => (Date.UTC(y, m - 1, d, hh, mm, ss) - Date.UTC(1899, 11, 30)) / 86400000;
      const ws = XLSX.utils.aoa_to_sheet([
        ["제목", "본문", "작성일"],
        ["가 미국식 날짜 칸", "가상 본문", ""],
        ["나 시각이 있는 칸", "가상 본문", ""],
        ["다 한글 서식 칸", "가상 본문", ""],
        ["라 글자로 적은 날짜", "가상 본문", "2026. 10. 21. 오후 3:21:00"],
        ["마 시각만 있는 칸", "가상 본문", ""],
        ["바 초까지 있는 칸", "가상 본문", ""],
        ["사 읽을 수 있는 서식 칸", "가상 본문", ""],
        ["아 날·달·해 순서 칸", "가상 본문", ""],
        ["자 달·날·네 자리 해 칸", "가상 본문", ""],
      ]);
      ws.C2 = { t: "n", v: serial(2026, 10, 20), z: "m/d/yy" };
      ws.C3 = { t: "n", v: serial(2026, 9, 18, 15, 21), z: "m/d/yy h:mm" };
      ws.C4 = { t: "n", v: serial(2026, 11, 2), z: 'yyyy"년" m"월" d"일"' };
      ws.C6 = { t: "n", v: 0.5, z: "h:mm" };
      ws.C7 = { t: "n", v: serial(2026, 8, 3, 7, 5, 9), z: "d-mmm" };
      ws.C8 = { t: "n", v: serial(2026, 12, 1, 9, 30), z: "yyyy-mm-dd hh:mm" };
      // 표시는 ‘03/04/2026’이지만 칸 값은 4월 3일이다. 표시 글자를 미국식으로 읽어 3월로 만들면 안 된다.
      ws.C9 = { t: "n", v: serial(2026, 4, 3), z: "dd/mm/yyyy" };
      ws.C10 = { t: "n", v: serial(2026, 4, 5, 8, 0), z: "m/d/yyyy h:mm" };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "게시물");
      const p = await fresh();
      await p.locator("#dataFile").setInputFiles({
        name: "dates.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" })),
      });
      await imported(p, 9);
      const got = await state(p);
      assert.deepEqual(
        got.map((x) => x.date),
        ["2026-10-20", "2026-09-18 15:21", "2026년 11월 2일", "2026. 10. 21. 오후 3:21:00", "12:00", "2026-08-03 07:05:09", "2026-12-01 09:30", "2026-04-03", "2026-04-05 08:00"],
      );
      // 달별 묶기가 같은 글자를 읽는다. 시각만 있는 칸에서는 달을 지어내지 않는다.
      assert.deepEqual(got.map((x) => x.month), ["2026-10", "2026-09", "2026-11", "2026-10", "", "2026-08", "2026-12", "2026-04", "2026-04"]);
      await sortBy(p, "date");
      assert.deepEqual((await titles(p)).map((t) => t[0]), ["아", "자", "바", "나", "가", "라", "다", "사", "마"]);
      const note = await shown(p, "resultCount");
      assert.match(note, /전체 글모음·복사·인쇄도 이 순서/);
      assert.match(note, /작성일을 읽지 못한 글 1개는 원본 순서대로 뒤에 두었습니다/);
      assert.deepEqual(p.problems, []);
      await p.close();
      pass("XLSX date cells read as yyyy-mm-dd (time only when the cell has one), also when shown as dd/mm/yyyy or m/d/yyyy; text dates stay as written; a time-only cell is not given a date");
    }

    // 7) ‘작성일 순’은 한글식 날짜도 읽고, 읽지 못한 글이 있으면 그렇다고 적는다.
    {
      const p = await fresh();
      await p.locator("#dataFile").setInputFiles(
        csvFile("korean-dates.csv", [
          ["제목", "본문", "작성일"],
          ["셋째(오후 3시 21분)", "가상 본문", "2026. 10. 20. 오후 3:21:00"],
          ["첫째(9월 18일)", "가상 본문", "2026년 9월 18일"],
          ["넷째(10월 21일)", "가상 본문", "2026. 10. 21."],
          ["둘째(오전 9시 5분)", "가상 본문", "2026. 10. 20. 오전 9:05:00"],
          ["둘째 반(15시 20분)", "가상 본문", "2026-10-20T15:20:00"],
          ["다섯째(12월)", "가상 본문", "2026년 12월 1일 오후 1시 5분"],
        ]),
      );
      await imported(p, 6);
      // 원문에 적힌 글자는 바꾸지 않는다.
      assert.equal((await state(p))[0].date, "2026. 10. 20. 오후 3:21:00");
      await sortBy(p, "date");
      assert.deepEqual(await titles(p), ["첫째(9월 18일)", "둘째(오전 9시 5분)", "둘째 반(15시 20분)", "셋째(오후 3시 21분)", "넷째(10월 21일)", "다섯째(12월)"]);
      let note = await shown(p, "resultCount");
      assert.match(note, /전체 글모음·복사·인쇄도 이 순서/);
      assert(!/읽지 못한|읽을 수 있는 글이 없어/.test(note), note);
      await p.close();

      // 하나도 읽지 못하면 순서가 바뀐 것처럼 말하지 않는다. 두 자리 해(10/20/26)는 달·날 순서를 알 수 없어 읽지 않는다.
      const q = await fresh();
      await q.locator("#dataFile").setInputFiles(
        csvFile("unreadable-dates.csv", [
          ["제목", "본문", "작성일"],
          ["가상 글 ㄱ", "가상 본문", "어제"],
          ["가상 글 ㄴ", "가상 본문", "10/20/26"],
          ["가상 글 ㄷ", "가상 본문", ""],
        ]),
      );
      await imported(q, 3);
      await sortBy(q, "date");
      assert.deepEqual(await titles(q), ["가상 글 ㄱ", "가상 글 ㄴ", "가상 글 ㄷ"]);
      note = await shown(q, "resultCount");
      assert.match(note, /작성일을 읽을 수 있는 글이 없어 원본 순서 그대로입니다/);
      assert(!/이 순서/.test(note), note);
      assert.deepEqual((await state(q)).map((x) => [x.date, x.month]), [["어제", ""], ["10/20/26", ""], [null, ""]]);
      // 다른 순서(제목순)에서는 날짜 안내를 붙이지 않는다.
      await sortBy(q, "title");
      note = await shown(q, "resultCount");
      assert(/전체 글모음·복사·인쇄도 이 순서/.test(note) && !/작성일/.test(note), note);
      assert.deepEqual([...p.problems, ...q.problems], []);
      await q.close();
      pass("date order reads ‘2026. 10. 20. 오후 3:21:00’ and ‘2026년 9월 18일’; unreadable dates are reported instead of pretending the order changed");
    }

    // 8) ‘열 설정 다시 적용’과 인코딩 바꾸기는 이름 가리기·순서·댓글 포함을 그대로 둔다.
    {
      const p = await fresh();
      await p.locator("#dataFile").setInputFiles(
        csvFile("options.csv", [
          ["제목", "본문", "작성자", "댓글", "메모"],
          ["가상 글 1", "가상 본문 1", "나가상", "가상 댓글 1", "메모 1"],
          ["가상 글 2", "가상 본문 2", "가가상", "", "메모 2"],
        ]),
      );
      await imported(p, 2);
      await openSaveOptions(p);
      await p.locator("#anonymizeAuthors").check();
      await p.locator("#showComments").check();
      await sortBy(p, "author");
      const options = () =>
        p.evaluate(() => ({
          anonymize: document.getElementById("anonymizeAuthors").checked,
          comments: document.getElementById("showComments").checked,
          sort: document.getElementById("sortOrder").value,
          author: document.getElementById("showAuthor").checked,
          date: document.getElementById("showDate").checked,
          name: document.getElementById("exportName").value,
        }));
      await p.locator("#showDate").uncheck();
      await p.locator("#exportName").fill("가상 저장 이름");
      const before = await options();
      assert.deepEqual(before, { anonymize: true, comments: true, sort: "author", author: true, date: false, name: "가상 저장 이름" });
      const privacyBefore = await shown(p, "savePrivacyNote");
      // (a) 작성자 열만 다른 열로 바꿔 다시 적용.
      await p.locator("#openMapping").click();
      await p.locator("#map-author").selectOption({ label: "메모" });
      await p.locator("#importButton").click();
      await p.waitForFunction(() => !document.getElementById("mappingDialog").open);
      await idle(p);
      assert.deepEqual(await options(), before, "re-applying the columns must keep every display option");
      assert.deepEqual(p.asked, [], "nothing was unchecked or edited, so no confirmation");
      assert.match(await shown(p, "importNote"), /열 설정을 다시 적용했습니다\. 이름 가리기·순서·댓글 포함 같은 표시 옵션은 그대로 두었습니다\./);
      assert.equal(await shown(p, "savePrivacyNote"), privacyBefore, "the privacy note still says names are hidden");
      assert.match(await shown(p, "saveOptionsSummary"), /작성자 이름 가림/);
      assert.deepEqual(await titles(p), ["가상 글 1", "가상 글 2"], "still ordered by the (new) author column: 메모 1, 메모 2");
      // 저장한 글모음에도 가린 이름이 들어간다.
      const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#saveZip").click()]);
      const zip = require("../assets/vendor/fflate-0.8.2.js").unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
      const organizedDocs = Object.entries(zip)
        .filter(([name]) => name.startsWith("02_") && /\.(txt|md|html)$/.test(name))
        .map(([, bytes]) => Buffer.from(bytes).toString("utf8"))
        .join("\n");
      assert(organizedDocs.includes("작성자1") && !/메모 1|메모 2/.test(organizedDocs), "saved documents must still hide the names");
      // (b) 댓글 열을 빼고 다시 적용: 켤 수 없게 된 ‘댓글 포함’만 끄고 그렇게 알린다.
      await p.locator("#openMapping").click();
      await p.locator("#map-comments").selectOption("-1");
      await p.locator("#importButton").click();
      await p.waitForFunction(() => !document.getElementById("mappingDialog").open);
      await idle(p);
      assert.deepEqual(await options(), { ...before, comments: false });
      assert.match(await shown(p, "importNote"), /이름 가리기와 순서는 그대로 두었고, 댓글 열이 없어져 ‘댓글 포함’은 껐습니다\./);
      // 손으로 한 작업(체크 해제)이 있으면 먼저 묻고, ‘취소’하면 바꾸지 않았다고 알린다(진행 안내가 남지 않는다).
      await p.locator("#posts .post input[type=checkbox]").first().uncheck();
      p.answer = "dismiss";
      await p.locator("#openMapping").click();
      await p.locator("#importButton").click();
      await p.waitForFunction(() => document.getElementById("mappingStatus").textContent.length > 0);
      assert.equal(await shown(p, "mappingStatus"), "다시 적용하지 않았습니다. 지금 화면의 자료는 그대로입니다.");
      assert.equal(p.asked.length, 1);
      assert.equal(await metric(p, "metricSelected"), 1);
      assert.deepEqual(await options(), { ...before, comments: false });
      await p.close();

      // (c) 인코딩만 바꿔도(자동으로 다시 적용된다) 그대로다.
      const q = await fresh();
      await q.locator("#dataFile").setInputFiles({ name: "euckr.csv", mimeType: "text/csv", buffer: fs.readFileSync(path.join(__dirname, "fixtures", "가상_euckr.csv")) });
      await imported(q, 3);
      await openSaveOptions(q);
      await q.locator("#anonymizeAuthors").check();
      await sortBy(q, "title");
      await q.locator("#openMapping").click();
      await q.locator("#encoding").selectOption("euc-kr");
      await q.waitForFunction(() => !document.getElementById("mappingDialog").open);
      await idle(q);
      assert.equal(await q.locator("#anonymizeAuthors").isChecked(), true, "changing the encoding must not switch name hiding off");
      assert.equal(await q.locator("#sortOrder").inputValue(), "title");
      assert.match(await shown(q, "importNote"), /표시 옵션은 그대로 두었습니다/);
      assert.equal((await titles(q)).length, 3);
      assert.deepEqual([...p.problems, ...q.problems], []);
      await q.close();
      pass("re-applying columns or changing the encoding keeps name hiding, order, comments, shown fields and the save name; a dropped comments column is reported");
    }

    // 9) 결과 화면에서 맞지 않는 인코딩을 골라도 자료와 ‘열 연결·인코딩 고치기’ 버튼이 남는다.
    {
      const q = await fresh();
      await q.locator("#dataFile").setInputFiles({ name: "euckr.csv", mimeType: "text/csv", buffer: fs.readFileSync(path.join(__dirname, "fixtures", "가상_euckr.csv")) });
      await imported(q, 3);
      await openSaveOptions(q);
      await q.locator("#anonymizeAuthors").check();
      await q.locator("#openMapping").click();
      await q.locator("#encoding").selectOption("euc-kr");
      await q.waitForFunction(() => !document.getElementById("mappingDialog").open);
      await idle(q);
      await q.locator("#openMapping").click();
      await q.locator("#encoding").selectOption("utf-8");
      await q.waitForFunction(() => /읽을 수 없습니다/.test(document.getElementById("mappingStatus").textContent));
      await idle(q);
      const failed = await shown(q, "mappingStatus");
      assert.match(failed, /이 파일은 고른 인코딩\(UTF-8\)으로는 읽을 수 없습니다\. 다른 인코딩이나 ‘자동 감지’를 골라 주세요\./);
      assert.match(failed, /인코딩 선택을 이전 값으로 되돌렸습니다\. 지금 화면의 자료는 그대로입니다\./);
      assert(!/기술 정보|TextDecoder/.test(failed), failed);
      assert.equal(await q.locator("#encoding").inputValue(), "euc-kr", "the previous encoding choice is restored");
      assert.equal(await q.locator("#importButton").isDisabled(), false);
      await q.keyboard.press("Escape");
      await q.waitForFunction(() => !document.getElementById("mappingDialog").open);
      // 목록이 다시 그려져도(체크 변경·순서 변경) 버튼이 남아 있고 다시 열린다.
      await q.locator("#posts .post input[type=checkbox]").first().uncheck();
      await sortBy(q, "");
      assert.equal((await titles(q)).length, 3);
      assert.equal(await q.locator("#anonymizeAuthors").isChecked(), true);
      assert(await q.locator("#openMapping").isVisible(), "the mapping button must not disappear after a failed re-read");
      await q.locator("#openMapping").click();
      assert(await q.locator("#mappingDialog").evaluate((d) => d.open));
      // 되돌린 뒤에도 다시 적용이 된다(체크를 풀어 둔 글이 있어 먼저 묻는다).
      await q.locator("#importButton").click();
      await q.waitForFunction(() => !document.getElementById("mappingDialog").open);
      await idle(q);
      assert.equal(q.asked.length, 1);
      assert.equal((await titles(q)).length, 3);
      assert.deepEqual(q.problems, []);
      await q.close();
      pass("a failed re-read with the wrong encoding keeps the table, restores the previous choice and leaves the mapping button usable");
    }

    // 10) 끌어다 놓기도 파일 선택과 같은 규칙: 본문 열을 찾지 못하면 열을 고르는 단계에 머문다.
    {
      const rows = [
        ["제목", "글", "작성자"],
        ["가상 글 1", "가상 내용 1", "가가상"],
        ["가상 글 2", "가상 내용 2", "나가상"],
      ];
      const file = csvFile("nobody.csv", rows);
      const waitNotice = (p) =>
        p.waitForFunction(() => /'본문'에 해당하는 열을 선택해 주세요/.test(document.getElementById("importStatus").textContent) && !document.body.classList.contains("is-busy"));
      const picked = await fresh();
      await picked.locator("#dataFile").setInputFiles(file);
      await waitNotice(picked);
      await picked.waitForTimeout(400);
      assert(await picked.locator("#startScreen").isVisible());
      await picked.close();

      const p = await fresh();
      const drop = (target, f) =>
        p.evaluate(
          ({ target, name, b64 }) => {
            const dt = new DataTransfer();
            dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type: "text/csv" }));
            document.getElementById(target).dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
          },
          { target, name: f.name, b64: f.buffer.toString("base64") },
        );
      await drop("dropZone", file);
      await waitNotice(p);
      await p.waitForTimeout(400);
      assert(await p.locator("#startScreen").isVisible(), "a dropped file without a body column must not be imported as ‘no body’");
      assert(await p.locator("#resultScreen").isHidden());
      assert(await p.locator("#importOptions").evaluate((d) => d.open), "the column settings are opened for the user");
      // 본문 열을 고르면 정리된다.
      await p.locator("#map-body").selectOption({ label: "글" });
      await p.locator("#importButton").click();
      await imported(p, 2);
      assert.deepEqual((await state(p)).map((x) => x.body), ["가상 내용 1", "가상 내용 2"]);
      // 본문 열이 인식되는 파일은 놓자마자 정리된다(시험용 합성 drop 이벤트).
      const ok = await fresh();
      await ok.evaluate(() => 0);
      const dropOk = (f) =>
        ok.evaluate(
          ({ name, b64 }) => {
            const dt = new DataTransfer();
            dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type: "text/csv" }));
            document.getElementById("dropZone").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
          },
          { name: f.name, b64: f.buffer.toString("base64") },
        );
      await dropOk(csvFile("withbody.csv", [["제목", "본문"], ["가상 글", "가상 본문"]]));
      await imported(ok, 1);
      await ok.close();
      // 본문 없이 가져오기로 정했을 때는 빠진 열 안내에 ‘본문’이 들어간다.
      const noBody = await fresh();
      await noBody.locator("#dataFile").setInputFiles(file);
      await waitNotice(noBody);
      await noBody.locator("#importButton").click();
      await imported(noBody, 2);
      assert.match(await shown(noBody, "importNote"), /이 파일에서 본문·섹션·작성일·첨부 경로\/링크 열을 찾지 못해 그 정보 없이 가져왔습니다\./);
      assert.deepEqual([...p.problems, ...noBody.problems], []);
      await p.close();
      await noBody.close();
      pass("drag and drop follows the file picker: no body column → stay on the column step (synthetic drop event); the missing-column note names 본문");
    }

    // 11) 게시물 파일을 읽는 동안에도 진행 안내가 보인다(표가 준비되기 전부터).
    {
      const p = await fresh();
      await p.evaluate(() => {
        window.__status = [];
        const box = document.getElementById("importStatus");
        new MutationObserver(() => window.__status.push([box.textContent, document.body.classList.contains("is-busy")])).observe(box, { childList: true, characterData: true, subtree: true });
      });
      await p.locator("#dataFile").setInputFiles(fixture("가상100.csv"));
      await imported(p, 100);
      const seen = await p.evaluate(() => window.__status);
      assert.match(seen[0][0], /^⏳ 'virtual\.csv' 파일을 읽고 있습니다\.\.\. 큰 파일은 시간이 조금 걸립니다\.$/);
      assert.equal(seen[0][1], true, "the reading notice appears while the app is busy");
      const reading = seen.findIndex(([t]) => /읽고 있습니다/.test(t)),
        organizing = seen.findIndex(([t]) => /정리하고 있습니다/.test(t));
      assert(reading === 0 && organizing > reading, JSON.stringify(seen));
      assert.equal(await shown(p, "importStatus"), "", "the notice is cleared when the import is done");
      assert.deepEqual(p.problems, []);
      await p.close();
      pass("a progress line is shown while the data file is being read, before the table is ready");
    }

    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    pass("zero page errors and zero external requests");
    fs.mkdirSync(path.join(root, "test-results"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "test-results/fixes-results.json"),
      JSON.stringify(
        {
          date: new Date().toISOString().slice(0, 10),
          url: base,
          status: "PASS",
          browser: await browser.version(),
          input: "fictional CSV and ZIP fixtures",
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
