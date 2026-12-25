// Developer-only regression checks (2026-12-17): plain-language error messages, the unexpected-error
// banner, version stamping (cache busting) and touch target sizes.
// Fictional data only. Local temporary HTTP origin and headless Chromium; not a real device.
const fs = require("fs"),
  path = require("path"),
  http = require("http"),
  assert = require("assert");
const { chromium, launchOptions, openDrawer } = require("./helpers.cjs");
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
    assert.match(await page.locator("#appErrorBody").textContent(), /ZIP 파일로 받기/);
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

    // ── 2026-12-24 입력 해석 고침 ──────────────────────────────────────────────
    // 아래 시험은 모두 가상 자료다. 페이지마다 새로 열어 서로 영향을 주지 않게 한다.
    const V = "?v=" + version.version;
    const fresh = async () => {
      const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
      p.setDefaultTimeout(Number(process.env.PADLET_TEST_TIMEOUT || 30000));
      p.problems = [];
      p.outside = [];
      p.on("pageerror", (e) => p.problems.push(String(e)));
      p.on("console", (m) => {
        if (m.type() === "error") p.problems.push(m.text());
      });
      p.on("request", (r) => {
        if (!r.url().startsWith(base.replace(/index\.html$/, "")) && !/^(blob|data):/.test(r.url())) p.outside.push(r.url());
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
    const settled = (p) => p.waitForFunction(() => !document.body.classList.contains("is-busy"));
    const imported = async (p, count) => {
      await p.waitForFunction((n) => document.querySelectorAll("#posts .post").length === n, count);
      await settled(p);
    };
    const posts = (p) =>
      p.evaluate(async (V) => {
        const { S } = await import("./assets/js/ui-state.js" + V);
        return {
          posts: S.project.posts.map((x) => ({
            id: x.id,
            title: x.titleOriginal,
            plain: x.bodyPlain,
            organized: x.bodyOrganized,
            comments: x.commentsPlain,
            date: x.createdAtOriginal,
            source: x.sourceUrl,
            warnings: x.warnings,
          })),
          attachments: S.project.attachments.map((a) => ({ ref: a.reference, status: a.match?.status ?? null, linked: !!a.assetId })),
          assets: S.assets.map((f) => ({ path: f.path, size: f.bytes.length, sum: f.bytes.reduce((n, b) => (n * 31 + b) >>> 0, 7) })),
        };
      }, V);

    // 7) 본문·댓글의 꺾쇠 글: 태그가 아닌 ‘<영문…>’은 글자로 남고, 진짜 HTML은 전처럼 글자만 뽑는다.
    {
      const p = await fresh();
      // “<Summary>”는 HTML 태그 이름과 같지만 닫는 태그가 없으니 영어 소제목이다(글자로 남아야 한다).
      const dream = "<My Dream>\nI want to be a teacher.\n<Summary>\nTeaching is fun.",
        math = "a<b 이고 b>c 이면 a<c 입니다. 끝.",
        code = "#include <stdio.h>\nint main(){ if (a<b && c>d) return 0; }\n제네릭 List<String> 과 Map<K,V>",
        real =
          '<p>첫 문단</p><div>둘째<br>줄 &amp; 끝</div><ul><li>하나</li><li>둘</li></ul><a href="https://example.invalid/x">링크</a>' +
          '<script>window.bad=1</script><style>@import url(http://example.invalid/a.css);</style>' +
          '<img src="http://example.invalid/x.png" onerror="window.bad=2"><svg onload="window.bad=3"><path d="M0"/></svg>';
      await p.locator("#dataFile").setInputFiles(
        csvFile("angle.csv", [
          ["제목", "본문", "작성자", "댓글"],
          ["꺾쇠 제목", dream, "김하늘", "좋아요 <Good Job>"],
          ["부등식", math, "이바다", "x<y 이면 y>x"],
          ["코드", code, "박초록", ""],
          ["진짜 HTML", real, "최둘", "<p>댓글 <b>굵게</b></p>"],
          ["취소선 아님", "x<s 이면 s>t", "한셋", ""],
          ["표", "<table><tr><td>칸</td></tr></table>", "정넷", ""],
        ]),
      );
      await imported(p, 6);
      const got = (await posts(p)).posts;
      assert.equal(got[0].plain, dream);
      assert.equal(got[0].organized, dream);
      assert.equal(got[0].comments, "좋아요 <Good Job>");
      assert.equal(got[1].organized, math);
      assert.equal(got[1].comments, "x<y 이면 y>x");
      assert.equal(got[2].organized, code);
      assert.equal(got[3].organized, "첫 문단\n둘째\n줄 & 끝\n하나\n둘\n링크");
      assert.equal(got[3].comments, "댓글 굵게");
      assert.equal(got[4].organized, "x<s 이면 s>t");
      assert.equal(got[5].organized, "칸");
      // 서식 변환 주의는 진짜 표·삭제 표시 태그일 때만 단다(‘x<s’는 태그가 아니다).
      assert.deepEqual(got.map((x) => x.warnings.length), [0, 0, 0, 0, 0, 1]);
      // 화면: 검색과 모아보기에서도 꺾쇠 글이 그대로 보인다.
      await p.locator("#search").fill("My Dream");
      await p.waitForFunction(() => /게시물 6개 중 1개 표시/.test(document.getElementById("resultCount").textContent));
      await p.locator("#search").fill("");
      await p.waitForFunction(() => /게시물 6개 모두 표시/.test(document.getElementById("resultCount").textContent));
      await openDrawer(p);
      const organized = await p.locator("#organized").textContent();
      for (const piece of ["<My Dream>", "<Summary>\nTeaching is fun.", "a<b 이고 b>c 이면 a<c 입니다", "#include <stdio.h>", "List<String> 과 Map<K,V>", "if (a<b && c>d)"])
        assert(organized.includes(piece), "organized view lost: " + piece);
      assert(!/window\.bad|@import/.test(organized));
      // 모듈 단위: 헷갈리기 쉬운 꼴과 진짜 HTML.
      const unitHtml = await p.evaluate(async (V) => {
        const s = await import("./assets/js/security.js" + V);
        const keep = [
          "<a>, <b>, <c> 중에서 고르세요",
          "a<b and b>c",
          "a<p>b 이면",
          "3 < 5 이고 7 > 2",
          "<나의 꿈>",
          "HTML의 <title> 태그는 제목, <script> 태그는 동작, <style> 태그는 모양입니다.",
          "<p>열기만 있는 글",
          "HTML 문서는 <html>, <head>, <body>로 이루어집니다.",
          "<!-- 주석처럼 보이는 글 --> 뒤",
          // 아는 태그 이름과 철자가 같은 한 낱말 꺾쇠 글: 닫는 태그가 없으면 글이다.
          "<Summary>\nThis story is about a dog.",
          "<Dialog>\nA: Hi\nB: Hello",
          "<Menu>\n김밥 3000원",
          "#include <map>\n#include <string>",
          "<table> 태그는 표를 만들고 <li> 태그는 목록을 만듭니다.",
          "<Source> 교과서 32쪽",
          "<Input> 3 5\n<Output> 8",
          "<Summary>\n글\n<My Opinion>\n의견",
          "<img> 태그에는 주소가 필요합니다",
        ];
        const turn = {
          "<P CLASS=x>대문자</P><BR/>다음": "대문자\n\n다음",
          "<b>굵게</b> 그리고 <i>기울임</i>": "굵게 그리고 기울임",
          "줄1<br>줄2": "줄1\n줄2",
          "<p>본문 <My Dream> 과 a<b 그리고 List<String></p>": "본문 <My Dream> 과 a<b 그리고 List<String>\n",
          "<p>주석 <!-- 숨김 --> 뒤</p>": "주석  뒤\n",
          "<div>가</div><s>지움</s>": "가\n[삭제 표시: 지움]",
          "<h1>제목</h1><blockquote>인용 &lt;꺾쇠&gt;</blockquote>": "제목\n인용 <꺾쇠>\n",
          "<div>앞</div><script>닫지 않은 스크립트 뒤의 글": "앞\n<script>닫지 않은 스크립트 뒤의 글",
          // 닫는 태그를 생략한 진짜 HTML(목록·표·선택 상자)과 혼자 쓰는 줄바꿈·가로줄은 전처럼 태그다.
          "<ul><li>하나<li>둘</ul>": "하나\n둘\n",
          "<table><tr><td>칸<td>둘<tr><td>셋</table>": "칸둘\n셋\n",
          "<details><summary>요약</summary>내용</details>": "요약내용",
          "<div>a<hr>b</div>": "ab\n",
          '<div class="x">속성이 있으면 닫지 않아도 태그': "속성이 있으면 닫지 않아도 태그\n",
          // 진짜 태그와 섞여 있어도 닫는 태그 없는 한 낱말 꺾쇠 글은 남는다.
          "<b>굵게</b> <Summary>\n요약": "굵게 <Summary>\n요약",
          "<pre>코드 #include <map></pre>": "코드 #include <map>",
        };
        // 한없이 느려지지 않는다(닫히지 않는 태그·주석·따옴표가 수십만 개).
        const started = performance.now();
        for (const unit of ["<a ", "<b>", "<!--", "</a ", '<a x="', "<!doctype "]) s.plainText("<p>x</p>" + unit.repeat(200000));
        const ms = performance.now() - started;
        // 아주 깊게 겹친 태그(조작된 파일): 겹친 수의 제곱만큼 걸리지 않는다. 고치기 전에는 ‘<div>’ 6만 겹 하나에 10초, 20만 겹(1MB)에 2분이었다.
        const deepStarted = performance.now();
        const deepTexts = ["<div>", "<b>", "<span>", "<ul><li>", "<object>", "<svg>", "<math>", "<table><tr><td>", "<blockquote>"].map((open) => {
          const close = open.replace(/<(\w+)>/g, "</$1>").split(/(?=<)/).reverse().join("");
          return s.plainText(open.repeat(60000) + "깊은 글" + close).trim();
        });
        const deepMs = performance.now() - deepStarted;
        // 한도(512겹) 안쪽은 전과 같고, 한도를 넘은 문서도 그 뒤의 태그는 그대로 태그로 읽는다(깊이를 다시 0까지 센다).
        const nest = (n, inner = "가") => "<div>".repeat(n) + inner + "</div>".repeat(n) + "<p>나</p><s>다</s>";
        const deep = {
          within: s.plainText(nest(500)) === "가" + "\n".repeat(500) + "나\n[삭제 표시: 다]",
          // 한도를 넘으면 빈 줄 수만 달라질 수 있다(정리본에서는 어차피 줄인다). 글과 뒤따르는 태그의 뜻은 그대로다.
          beyond: /^\n*가\n{400,600}나\n\[삭제 표시: 다\]$/.test(s.plainText(nest(600))),
          beyondTidy: s.organize(s.plainText(nest(3000))) === "가\n\n나\n[삭제 표시: 다]",
          script: /^\n*가\n{400,600}나\n\[삭제 표시: 다\]$/.test(s.plainText(nest(600, "<script>window.bad=3</script><style>p{}</style>가"))),
          // 닫는 태그를 생략하는 태그(목록 줄·문단)는 깊이를 만들지 않으므로 아무리 많아도 그대로 읽는다.
          flat: s.plainText("<ul>" + "<li>줄".repeat(2000) + "</ul>" + "<p>문단".repeat(2000) + "</p>") === "줄\n".repeat(2000) + "문단\n".repeat(2000),
          tags: [...s.htmlTags(nest(600))].join(","),
        };
        // 스타일 내용은 글자 뽑기용 문서에 넣지 않는다. 넣으면 일부 브라우저(CI의 Chromium 153)가 글마다
        // ‘인라인 스타일을 CSP가 막았다’는 콘솔 오류를 남긴다. 브라우저 판과 상관없이 보려고 넘겨지는 글을 직접 본다.
        const parsed = [];
        const parse = DOMParser.prototype.parseFromString;
        DOMParser.prototype.parseFromString = function (text, ...rest) {
          parsed.push(String(text));
          return parse.call(this, text, ...rest);
        };
        const styleTexts = [
          "<div>앞</div><style>@import url(http://example.invalid/a.css); p{color:red}</style>뒤",
          "<p>앞</p><STYLE >b{} /* <b>굵게</b> */</STYLE >뒤<style>i{}</style >끝",
          "<div>앞<style>a{}</style></div><s>지움</s>",
        ].map((t) => s.plainText(t));
        DOMParser.prototype.parseFromString = parse;
        const style = { texts: styleTexts, parsed: parsed.length, leaked: parsed.filter((t) => /<style|color:red|@import|b\{\}/i.test(t)) };
        return {
          style,
          deepTexts,
          deepMs,
          deep,
          kept: keep.filter((t) => s.plainText(t) !== t),
          turned: Object.entries(turn).filter(([t, want]) => s.plainText(t) !== want).map(([t]) => t + " → " + s.plainText(t)),
          tags: [...s.htmlTags('<p>가</p><My Dream><table border="1"></table>')].join(","),
          wordTags: [...s.htmlTags("<table> 태그는 표, <del> 태그는 삭제 표시입니다.")].join(","),
          ms,
          bad: window.bad,
        };
      }, V);
      assert.deepEqual(unitHtml.kept, [], "plain text with angle brackets must stay as written");
      assert.deepEqual(unitHtml.style.texts, ["앞\n뒤", "앞\n뒤끝", "앞\n[삭제 표시: 지움]"], "style content is not text");
      assert.equal(unitHtml.style.parsed, 3);
      assert.deepEqual(unitHtml.style.leaked, [], "style content must not reach the parser (browsers log a CSP error for it)");
      assert.deepEqual(unitHtml.turned, [], "real HTML must still become text");
      assert.equal(unitHtml.tags, "p,table");
      assert.equal(unitHtml.wordTags, "", "a tag name written as a word (no closing tag) is not a tag, so no format warning");
      assert(unitHtml.ms < 5000, `tag scan too slow: ${unitHtml.ms}ms`);
      assert(unitHtml.deepMs < 5000, `deeply nested tags too slow: ${Math.round(unitHtml.deepMs)}ms`);
      // 안의 글은 남는다(object·svg·math는 전처럼 통째로 지운다).
      assert.deepEqual(unitHtml.deepTexts, ["깊은 글", "깊은 글", "깊은 글", "깊은 글", "", "", "", "깊은 글", "깊은 글"]);
      assert.deepEqual(unitHtml.deep, { within: true, beyond: true, beyondTidy: true, script: true, flat: true, tags: "div,p,s" });
      await p.waitForTimeout(300);
      assert.equal(unitHtml.bad, undefined);
      assert.equal(await p.evaluate(() => window.bad), undefined, "script, onerror and onload in the body must never run");
      assert.deepEqual(p.outside, [], "nothing in the body may be loaded");
      assert.deepEqual(p.problems, [], "no console error (event attributes are dropped before parsing): " + JSON.stringify(p.problems));
      await p.close();
      pass("angle-bracket text (<My Dream>, <Summary>, a<b … b>c, #include <stdio.h>, #include <map>, List<String>) survives in body, comments, search and the organized view; real HTML still becomes text; tags nested 60,000 deep do not stall the page; nothing runs or loads");
    }

    // 8) 파일·폴더 이름 다듬기: 자른 뒤에 끝의 빈칸·점을 지우고, 긴 이름의 확장자를 남기고, 보이지 않는 글자를 뺀다.
    {
      const p = await fresh();
      const names = await p.evaluate(async (V) => {
        const { safeName } = await import("./assets/js/security.js" + V);
        const ga = "가".repeat(99);
        return {
          spaceAt100: safeName(ga + " " + "나".repeat(200)),
          dotAt100: safeName(ga + "." + "나".repeat(200)),
          longPhoto: safeName("L".repeat(150) + ".jpg"),
          longKorean: safeName("긴 이름 ".repeat(40) + ".hwpx"),
          longNoExt: safeName("제목. " + "가".repeat(120) + ".끝 그리고 더"),
          bidi: safeName("photo\u202egnp.exe"),
          hidden: safeName("\u202aa\u202bb\u202cc\u202dd\u2066e\u2067f\u2068g\u2069h\u200bi\u200cj\u200dk\ufeffl\u2060m"),
          emoji: safeName(ga + "😀😀.png"),
          reserved: [safeName("CON"), safeName("lpt1.txt"), safeName("aux."), safeName("nul" + " ".repeat(120) + "x")],
          nfc: safeName("\u1100\u1161.txt"),
          forbidden: safeName('a/b\\c:d*e?f"g<h>i|j'),
          empty: [safeName(""), safeName("..."), safeName(" . "), safeName("\u202e\u200b")],
          tail: safeName("끝 . "),
          short: safeName("보통 이름.png"),
        };
      }, V);
      const ga = "가".repeat(99);
      assert.equal(names.spaceAt100, ga, "no trailing space after cutting");
      assert.equal(names.dotAt100, ga, "no trailing dot after cutting");
      assert.equal(names.longPhoto, "L".repeat(96) + ".jpg");
      assert(names.longKorean.length <= 100 && names.longKorean.endsWith(".hwpx") && !/[ .]\.hwpx$/.test(names.longKorean), names.longKorean);
      assert(names.longNoExt.length <= 100 && !/[ .]$/.test(names.longNoExt));
      assert.equal(names.bidi, "photognp.exe");
      assert.equal(names.hidden, "abcdefghijklm");
      assert(names.emoji.length <= 100 && names.emoji.endsWith(".png") && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(names.emoji), "no half emoji");
      assert.deepEqual(names.reserved.slice(0, 3), ["_CON", "_lpt1.txt", "_aux"]);
      assert(/^_nul/.test(names.reserved[3]) || !/^nul(\.|$)/i.test(names.reserved[3]));
      assert.equal(names.nfc, "가.txt");
      assert.equal(names.forbidden, "a_b_c_d_e_f_g_h_i_j");
      assert.deepEqual(names.empty, ["이름없음", "이름없음", "이름없음", "이름없음"]);
      assert.equal(names.tail, "끝");
      assert.equal(names.short, "보통 이름.png");
      // 실제 ZIP: 100번째 글자가 빈칸인 긴 제목, 150자 첨부 이름, 방향 뒤집기 글자가 든 제목.
      const longTitle = "가".repeat(99) + " " + "나".repeat(200),
        longFile = "L".repeat(150) + ".jpg";
      await p.locator("#attachments").setInputFiles([{ name: longFile, mimeType: "image/jpeg", buffer: Buffer.from("fictional jpeg bytes") }]);
      await p.locator("#dataFile").setInputFiles(
        csvFile("names.csv", [
          ["제목", "본문", "첨부"],
          [longTitle, "가상 본문 1", longFile],
          ["photo\u202egnp.exe", "가상 본문 2", ""],
        ]),
      );
      await imported(p, 2);
      const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#saveZip").click()]);
      const entries = Object.keys(fflate.unzipSync(new Uint8Array(fs.readFileSync(await download.path()))));
      const partsOf = entries.flatMap((e) => e.split("/").filter(Boolean));
      assert.deepEqual(partsOf.filter((x) => /[ .]$/.test(x)), [], "no folder or file name may end with a space or a dot");
      assert.deepEqual(partsOf.filter((x) => /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(x)), [], "no hidden direction characters in names");
      assert.deepEqual(partsOf.filter((x) => x.length > 110), [], "names stay short");
      const photo = entries.filter((e) => e.startsWith("03_") && /L{50}/.test(e));
      assert.equal(photo.length, 1, entries.join("\n"));
      assert(photo[0].endsWith(".jpg"), "a long attachment name keeps its extension: " + photo[0]);
      assert(entries.some((e) => e.includes("photognp.exe")), "the title with a direction override is written without it");
      assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
      await p.close();
      pass("safe names: cut first then strip trailing spaces and dots, long file names keep their extension, hidden direction and zero-width characters are removed (unit and real ZIP)");
    }

    // 9) 첨부 ZIP 안의 한글 파일 이름: UTF-8 표시가 없으면 UTF-8 → EUC-KR/CP949 순으로 읽는다.
    {
      const crcTable = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
      });
      const crc32 = (buf) => {
        let c = 0xffffffff;
        for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
      };
      // 이름 바이트와 UTF-8 표시(비트 11)를 직접 정하는 무압축 ZIP.
      const rawZip = (entries) => {
        const locals = [],
          centrals = [];
        let off = 0;
        for (const [nameBytes, data, utf8Flag] of entries) {
          const flag = utf8Flag ? 0x0800 : 0,
            crc = crc32(data);
          const lh = Buffer.alloc(30);
          lh.writeUInt32LE(0x04034b50, 0);
          lh.writeUInt16LE(20, 4);
          lh.writeUInt16LE(flag, 6);
          lh.writeUInt32LE(crc, 14);
          lh.writeUInt32LE(data.length, 18);
          lh.writeUInt32LE(data.length, 22);
          lh.writeUInt16LE(nameBytes.length, 26);
          const ch = Buffer.alloc(46);
          ch.writeUInt32LE(0x02014b50, 0);
          ch.writeUInt16LE(20, 4);
          ch.writeUInt16LE(20, 6);
          ch.writeUInt16LE(flag, 8);
          ch.writeUInt32LE(crc, 16);
          ch.writeUInt32LE(data.length, 20);
          ch.writeUInt32LE(data.length, 24);
          ch.writeUInt16LE(nameBytes.length, 28);
          ch.writeUInt32LE(off, 42);
          locals.push(lh, nameBytes, data);
          centrals.push(ch, nameBytes);
          off += 30 + nameBytes.length + data.length;
        }
        const cd = Buffer.concat(centrals),
          end = Buffer.alloc(22);
        end.writeUInt32LE(0x06054b50, 0);
        end.writeUInt16LE(entries.length, 8);
        end.writeUInt16LE(entries.length, 10);
        end.writeUInt32LE(cd.length, 12);
        end.writeUInt32LE(off, 16);
        return Buffer.concat([...locals, cd, end]);
      };
      // CP949(EUC-KR)로 적은 가상 파일 이름의 바이트.
      const cp949 = {
        "캠페인.png": "c4b7c6e4c0ce2e706e67",
        "계획서.txt": "b0e8c8b9bcad2e747874",
        "김유진.png": "b1e8c0afc1f82e706e67",
        "이지진.png": "c0ccc1f6c1f82e706e67",
        "박현윤.png": "b9dac7f6c0b12e706e67",
        "가나.png": "b0a1b3aa2e706e67",
      };
      const kr = (name) => Buffer.from(cp949[name], "hex");
      const zipFile = (name, entries) => ({ name, mimeType: "application/zip", buffer: rawZip(entries) });
      const board = (names) => csvFile("zipnames.csv", [["제목", "본문", "첨부"], ...names.map((n, i) => [`가상 글 ${i + 1}`, "가상 본문", n])]);

      // (a) CP949 이름: 바르게 읽혀 자동 연결되고, 그렇게 읽었다고 화면에 알린다.
      let p = await fresh();
      await p.locator("#attachments").setInputFiles(zipFile("cp949.zip", [[kr("캠페인.png"), Buffer.from("fictional png")], [kr("계획서.txt"), Buffer.from("fictional plan")]]));
      await p.locator("#dataFile").setInputFiles(board(["캠페인.png", "계획서.txt"]));
      await imported(p, 2);
      let got = await posts(p);
      assert.deepEqual(got.assets.map((f) => f.path).sort(), ["계획서.txt", "캠페인.png"]);
      assert.deepEqual(got.attachments.map((a) => a.status), ["exact", "exact"]);
      assert.equal(await p.locator("#metricUnresolved").textContent(), "0");
      const note = await p.locator("#importNote").textContent();
      assert.match(note, /첨부 ZIP 안의 파일 이름 2개를 한국어 EUC-KR\/CP949로 읽었습니다/);
      assert(!JARGON.test(note), note);
      // 작업 이어하기 파일과 같은 ZIP을 함께 올려 다시 열 때도 연결이 되살아나고 같은 안내가 보인다.
      const [workDownload] = await Promise.all([p.waitForEvent("download"), p.locator("#saveWork").click()]);
      const workBytes = fs.readFileSync(await workDownload.path());
      await p.close();
      p = await fresh();
      await p.locator("#attachments").setInputFiles(zipFile("cp949.zip", [[kr("캠페인.png"), Buffer.from("fictional png")], [kr("계획서.txt"), Buffer.from("fictional plan")]]));
      await p.locator("#dataFile").setInputFiles({ name: "work.json", mimeType: "application/json", buffer: workBytes });
      await imported(p, 2);
      assert.deepEqual((await posts(p)).attachments.map((a) => a.status), ["exact", "exact"]);
      const resumedNote = await p.locator("#importNote").textContent();
      assert.match(resumedNote, /작업 이어하기 파일을 열었습니다.*연결 2개를 되살렸습니다.*첨부 ZIP 안의 파일 이름 2개를 한국어 EUC-KR\/CP949로 읽었습니다/);
      assert(!JARGON.test(resumedNote), resumedNote);
      assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
      await p.close();

      // (a-2) 이전 버전(2026.12.18-9까지)에서 저장한 이어하기 파일: 그때는 같은 ZIP의 이름을 바이트마다 한 글자로 적었고(‘Ä·ÆäÀÎ.png’),
      //       글의 첨부와 이름이 맞지 않아 사용자가 손으로 골라 연결했다. 같은 ZIP과 함께 열면 그 연결이 되살아난다.
      const oldName = (name) => kr(name).toString("latin1");
      assert.equal(oldName("캠페인.png"), "Ä·ÆäÀÎ.png");
      const oldWork = JSON.parse(workBytes.toString("utf8"));
      for (const list of [oldWork.assets, oldWork.links.map((l) => l.asset)]) for (const f of list) f.path = oldName(f.path);
      for (const l of oldWork.links) l.match = "user_confirmed";
      assert.deepEqual(oldWork.links.map((l) => l.asset.path).sort(), [oldName("계획서.txt"), oldName("캠페인.png")].sort());
      p = await fresh();
      await p.locator("#attachments").setInputFiles(zipFile("cp949.zip", [[kr("캠페인.png"), Buffer.from("fictional png")], [kr("계획서.txt"), Buffer.from("fictional plan")]]));
      await p.locator("#dataFile").setInputFiles({ name: "old-work.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(oldWork), "utf8") });
      await imported(p, 2);
      got = await posts(p);
      assert.deepEqual(got.attachments.map((a) => a.status), ["user_confirmed", "user_confirmed"], "hand-made links written with the old spelling come back");
      assert.equal(await p.locator("#metricUnresolved").textContent(), "0");
      assert.match(await p.locator("#importNote").textContent(), /연결 2개를 되살렸습니다/);
      assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
      // 모듈 단위: 다시 읽은 이름이 맞을 때만 잇는다. 크기만 같은 다른 파일, 이름이 맞아도 크기가 다른 파일로는 잇지 않는다.
      const reread = await p.evaluate(
        async ({ V, old }) => {
          const l = await import("./assets/js/local-import.js" + V);
          const run = (hintPath, files, match = "exact") => {
            const project = { attachments: [{ id: "A-001", reference: "x", assetId: null, match: { status: "unmatched" }, status: "manual_required" }] };
            const assets = files.map(([path, size], i) => ({ id: "F-" + i, path, bytes: new Uint8Array(size) }));
            const linked = l.restoreLinks(project, assets, new Map([["A-001", { path: hintPath, size: 5, match }]]));
            return [linked, project.attachments[0].assetId, project.attachments[0].match.status];
          };
          return {
            same: run(old, [["캠페인.png", 5]]),
            folder: run("zip/" + old, [["다른 폴더/캠페인.png", 5]], "user_confirmed"),
            otherName: run(old, [["계획서.txt", 5]]),
            otherSize: run(old, [["캠페인.png", 6]]),
            twins: run(old, [["가/캠페인.png", 5], ["나/캠페인.png", 5]]),
            // 깨진 이름 그대로인 파일이 있으면(이전 버전 그대로의 폴더 등) 그 파일이 먼저다.
            literal: run(old, [[old, 5], ["캠페인.png", 5]]),
            plain: run("photo.png", [["캠페인.png", 5]]),
            korean: run("사진.png", [["캠페인.png", 5]]),
          };
        },
        { V, old: oldName("캠페인.png") },
      );
      assert.deepEqual(reread, {
        same: [1, "F-0", "exact"],
        folder: [1, "F-0", "user_confirmed"],
        otherName: [0, null, "unmatched"],
        otherSize: [0, null, "unmatched"],
        twins: [0, null, "unmatched"],
        literal: [1, "F-0", "exact"],
        plain: [0, null, "unmatched"],
        korean: [0, null, "unmatched"],
      });
      await p.close();

      // (a-3) ‘여러 보드 합치기’로 가져올 때도 같은 ZIP에 대해 같은 안내가 나온다.
      p = await fresh();
      await p.locator("#attachments").setInputFiles(zipFile("cp949.zip", [[kr("캠페인.png"), Buffer.from("fictional png")], [kr("계획서.txt"), Buffer.from("fictional plan")]]));
      await p.locator("#dataFile").setInputFiles([
        csvFile("가상 보드 하나.csv", [["제목", "본문", "첨부"], ["가상 글 1", "가상 본문", "캠페인.png"]]),
        csvFile("가상 보드 둘.csv", [["제목", "본문", "첨부"], ["가상 글 2", "가상 본문 둘", "계획서.txt"]]),
      ]);
      await imported(p, 2);
      assert.deepEqual((await posts(p)).attachments.map((a) => a.status), ["exact", "exact"]);
      const boardsNote = await p.locator("#importNote").textContent();
      assert.match(boardsNote, /보드 2개를 합쳤습니다.*첨부 ZIP 안의 파일 이름 2개를 한국어 EUC-KR\/CP949로 읽었습니다\. 이름이 깨져 보이면 압축을 다시 만들어 올려 주세요\.$/);
      assert(!JARGON.test(boardsNote), boardsNote);
      assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
      await p.close();

      // (b) 길이가 같은 서로 다른 한글 이름 셋: ‘같은 이름이 두 번’이라며 거절하지 않는다.
      p = await fresh();
      await p.locator("#attachments").setInputFiles(
        zipFile("students.zip", [
          [kr("김유진.png"), Buffer.from("fictional one")],
          [kr("이지진.png"), Buffer.from("fictional two!")],
          [kr("박현윤.png"), Buffer.from("fictional three!!")],
        ]),
      );
      await p.locator("#dataFile").setInputFiles(board(["김유진.png", "이지진.png", "박현윤.png"]));
      await imported(p, 3);
      got = await posts(p);
      assert.deepEqual(got.attachments.map((a) => a.status), ["exact", "exact", "exact"]);
      assert.deepEqual(got.assets.map((f) => [f.path, f.size]), [["김유진.png", 13], ["이지진.png", 14], ["박현윤.png", 17]]);
      await p.close();

      // (c) UTF-8 이름인데 표시만 없는 ZIP(일부 압축 도구): 바르게 읽고, EUC-KR 안내는 하지 않는다.
      //     결과 화면의 ‘첨부파일 추가’로 CP949 ZIP을 더하면 그 자리에서 알린다.
      p = await fresh();
      await p.locator("#attachments").setInputFiles(zipFile("noflag.zip", [[Buffer.from("그림일기.png", "utf8"), Buffer.from("fictional diary")]]));
      await p.locator("#dataFile").setInputFiles(board(["그림일기.png", "캠페인.png"]));
      await imported(p, 2);
      got = await posts(p);
      assert.deepEqual(got.assets.map((f) => f.path), ["그림일기.png"]);
      assert.deepEqual(got.attachments.map((a) => a.status), ["exact", "unmatched"]);
      assert(!/EUC-KR/.test(await p.locator("#importNote").textContent()));
      await p.locator("#supplementalFiles").setInputFiles(zipFile("later.zip", [[kr("캠페인.png"), Buffer.from("fictional png")]]));
      await p.waitForFunction(() => /자동 연결/.test(document.getElementById("attachAddStatus").textContent));
      await settled(p);
      const added = await p.locator("#attachAddStatus").textContent();
      assert.match(added, /자동 연결 1개/);
      assert.match(added, /파일 이름 1개를 한국어 EUC-KR\/CP949로 읽었습니다/);
      assert.equal(await p.locator("#metricUnresolved").textContent(), "0");

      // (d) 모듈 단위: 진짜 중복은 여전히 거절, 풀어 낸 이름에도 경로 안전 검사, 못 읽는 바이트는 전처럼 둔다.
      const zipUnit = await p.evaluate(
        async ({ V, zips }) => {
          const l = await import("./assets/js/local-import.js" + V);
          const run = (b64) => {
            try {
              return l.unzipChecked(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))).map((f) => [f.path, f.bytes.length, f.nameEncoding || ""]);
            } catch (e) {
              return e.message;
            }
          };
          return Object.fromEntries(Object.entries(zips).map(([k, b64]) => [k, run(b64)]));
        },
        {
          V,
          zips: Object.fromEntries(
            Object.entries({
              sameTwice: [[kr("가나.png"), Buffer.from("a")], [kr("가나.png"), Buffer.from("bb")]],
              sameAcross: [[Buffer.from("가나.png", "utf8"), Buffer.from("a"), true], [kr("가나.png"), Buffer.from("bb")]],
              escape: [[Buffer.concat([Buffer.from("../"), kr("가나.png")]), Buffer.from("a")]],
              absolute: [[Buffer.concat([Buffer.from("/"), kr("가나.png")]), Buffer.from("a")]],
              folder: [[Buffer.concat([Buffer.from("b0a1b3aa", "hex"), Buffer.from("/"), kr("캠페인.png")]), Buffer.from("abc")]],
              unreadable: [[Buffer.from([0xff, 0xfe, 0x2e, 0x70, 0x6e, 0x67]), Buffer.from("a")]],
              flagged: [[Buffer.from("캠페인.png", "utf8"), Buffer.from("abcd"), true]],
              ascii: [[Buffer.from("plain.txt"), Buffer.from("ab")]],
            }).map(([k, entries]) => [k, rawZip(entries).toString("base64")]),
          ),
        },
      );
      assert.match(zipUnit.sameTwice, /같은 이름의 파일이 두 번 들어 있어/);
      assert.match(zipUnit.sameAcross, /같은 이름의 파일이 두 번 들어 있어/);
      assert.match(zipUnit.escape, /쓸 수 없는 글자가 있어 안전을 위해 열지 않았습니다/);
      assert.match(zipUnit.absolute, /쓸 수 없는 글자가 있어 안전을 위해 열지 않았습니다/);
      assert.deepEqual(zipUnit.folder, [["가나/캠페인.png", 3, "euc-kr"]]);
      assert.deepEqual(zipUnit.unreadable, [["\u00ff\u00fe.png", 1, ""]]);
      assert.deepEqual(zipUnit.flagged, [["캠페인.png", 4, ""]]);
      assert.deepEqual(zipUnit.ascii, [["plain.txt", 2, ""]]);
      assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
      await p.close();
      pass("attachment ZIP names without the UTF-8 flag: CP949 and unflagged UTF-8 names link automatically, the EUC-KR reading is shown (also when reopening a work file with the ZIP and when merging several boards), links saved by the previous version with byte-per-letter names come back, different names are not called duplicates, real duplicates and unsafe paths are still refused");
    }

    // 10) 범위만 크게 적힌 엑셀: 작은 파일이 수십 초·수백 MB를 쓰지 않는다.
    {
      const XLSX = require("../assets/vendor/xlsx-0.20.3.min.js");
      const book = (name, ws) => {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "게시물");
        return { name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" })) };
      };
      const rows = [
        ["제목", "본문", "작성자"],
        ["가상 글 1", "가상 본문 1", "김하늘"],
        ["가상 글 2", "가상 본문 2", "이바다"],
      ];
      // 엑셀 라이브러리로 큰 범위를 그대로 쓰게 하면 만드는 데만 수십 초가 걸리므로, 보통 파일의 시트 XML을 고쳐 만든다.
      const parts = fflate.unzipSync(new Uint8Array(book("plain.xlsx", XLSX.utils.aoa_to_sheet(rows)).buffer));
      const sheetXml = Buffer.from(parts["xl/worksheets/sheet1.xml"]).toString("utf8");
      assert(sheetXml.includes('<dimension ref="A1:C3"/>') && sheetXml.includes("</sheetData>"), "fixture builder changed");
      // extra: 시트 끝에 덧붙일 줄 XML(멀리 떨어진 칸 만들기).
      const stray = (cell, text = "멀리 있는 글") => `<row r="${cell.match(/\d+$/)[0]}"><c r="${cell}" t="inlineStr"><is><t>${text}</t></is></c></row>`;
      const patch = (name, base, baseXml, baseRef, ref, extra = "") => ({
        name,
        mimeType: "application/octet-stream",
        buffer: Buffer.from(
          fflate.zipSync({
            ...base,
            "xl/worksheets/sheet1.xml": new Uint8Array(
              Buffer.from(baseXml.replace(`<dimension ref="${baseRef}"/>`, `<dimension ref="${ref}"/>`).replace("</sheetData>", extra + "</sheetData>")),
            ),
          }),
        ),
      });
      const patched = (name, ref, strayCell) => patch(name, parts, sheetXml, "A1:C3", ref, strayCell ? stray(strayCell) : "");
      const settled = (p) =>
        p.waitForFunction(() => {
          const t = document.getElementById("importStatus").textContent;
          return t.length > 0 && !t.startsWith("⏳") && !document.body.classList.contains("is-busy");
        });
      // (a) 내용은 3줄인데 시트 범위만 XFD3000까지라고 적힌 파일.
      const declared = patched("declared.xlsx", "A1:XFD3000");
      assert(declared.buffer.length < 20000);
      let p = await fresh();
      let started = Date.now();
      await p.locator("#dataFile").setInputFiles(declared);
      await imported(p, 2);
      const declaredMs = Date.now() - started;
      assert(declaredMs < 10000, `a sheet that only declares a huge range took ${declaredMs}ms`);
      assert.deepEqual((await posts(p)).posts.map((x) => [x.title, x.organized]), [["가상 글 1", "가상 본문 1"], ["가상 글 2", "가상 본문 2"]]);
      await p.close();

      // (b) 먼 칸 하나(마지막 열 XFD3000, 마지막 줄 A1048576)가 남은 흔한 실수: 그 줄 하나만 읽으면 되므로 금방 열린다.
      //     줄 번호는 그대로다(멀리 있는 글의 원본 줄이 3000번째·1,048,576번째로 남는다).
      p = await fresh();
      started = Date.now();
      await p.locator("#dataFile").setInputFiles(patched("far.xlsx", "A1:XFD3000", "XFD3000"));
      await imported(p, 3);
      const farMs = Date.now() - started;
      assert(farMs < 10000, `a stray cell in the last column took ${farMs}ms`);
      let read = await p.evaluate(async (V) => (await import("./assets/js/ui-state.js" + V)).S.project.posts.map((x) => [x.titleOriginal, x.provenance.row]), V);
      assert.deepEqual(read, [["가상 글 1", 2], ["가상 글 2", 3], [null, 3000]]);
      await p.close();
      // 열 10개짜리 표 + 시트 맨 아랫줄의 칸 하나(Ctrl+↓ 뒤에 남긴 글자). 칸 수로만 막으면 거절되던 파일이다.
      const wideRows = [["제목", "본문", "작성자", "작성일", "섹션", "첨부", "댓글", "메모1", "메모2", "메모3"]];
      for (let i = 1; i <= 30; i++) wideRows.push([`가상 글 ${i}`, `가상 본문 ${i}`, "김하늘", "2026-10-20", "모둠", "", "", "가", "나", "다"]);
      const wideParts = fflate.unzipSync(new Uint8Array(book("wide.xlsx", XLSX.utils.aoa_to_sheet(wideRows)).buffer));
      const wideXml = Buffer.from(wideParts["xl/worksheets/sheet1.xml"]).toString("utf8");
      assert(wideXml.includes('<dimension ref="A1:J31"/>'), "fixture builder changed");
      p = await fresh();
      started = Date.now();
      await p.locator("#dataFile").setInputFiles(patch("bottom.xlsx", wideParts, wideXml, "A1:J31", "A1:J1048576", stray("A1048576")));
      await imported(p, 31);
      const bottomMs = Date.now() - started;
      assert(bottomMs < 10000, `a stray cell in the last row took ${bottomMs}ms`);
      read = await p.evaluate(async (V) => (await import("./assets/js/ui-state.js" + V)).S.project.posts.map((x) => [x.titleOriginal, x.provenance.row]), V);
      assert.deepEqual(read.slice(-2), [["가상 글 30", 31], ["멀리 있는 글", 1048576]]);
      assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
      await p.close();

      // (b-2) 엑셀 한도(1,048,576줄 · 16,384열) 밖의 주소를 적은 칸 하나: 범위는 A1:C3이라고 적혀 있어도 그 칸을 따라가
      //       줄 번호만큼 긴 목록을 만들지 않는다(고치기 전에는 1.2억 번째 줄 하나에 28초, 3억 번째 줄은 영어 오류였다).
      for (const [cell, label] of [["A1048577", "one row past the limit"], ["A120000000", "row 120,000,000"], ["A300000000", "row 300,000,000"], ["XFE2", "one column past the limit"]]) {
        const outside = patched("outside.xlsx", "A1:C3", cell);
        assert(outside.buffer.length < 20000);
        p = await fresh();
        started = Date.now();
        await p.locator("#dataFile").setInputFiles(outside);
        await settled(p);
        const outsideMs = Date.now() - started;
        const said = await p.locator("#importStatus").textContent();
        assert.match(said, /^엑셀 시트 ‘게시물’에 엑셀이 쓸 수 있는 범위\(1,048,576줄 · 16,384열\) 밖의 칸이 있어 열 수 없습니다\./, `${label}: ${said}`);
        assert(/주세요\.$/.test(said) && !JARGON.test(said) && !/기술 정보|Invalid|array/i.test(said), said);
        assert(outsideMs < 5000, `${label}: refusing took ${outsideMs}ms`);
        assert.equal(await p.locator("#posts .post").count(), 0);
        assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
        await p.close();
      }

      // (c) 내용이 정말로 넓게 퍼진 파일(400줄마다 마지막 열에 칸): 오래 붙잡지 않고 쉬운 말로 거절한다.
      let spread = "";
      for (let r = 4; r < 404; r++) spread += stray("XFD" + r, "칸");
      p = await fresh();
      started = Date.now();
      await p.locator("#dataFile").setInputFiles(patch("spread.xlsx", parts, sheetXml, "A1:C3", "A1:XFD403", spread));
      await settled(p);
      const refusedMs = Date.now() - started;
      const refused = await p.locator("#importStatus").textContent();
      assert.match(refused, /엑셀 시트 ‘게시물’의 내용이 너무 넓게 퍼져 있어 열 수 없습니다\(내용이 있는 줄 403개, 가장 먼 칸은 16,384번째 열\)/);
      assert(/주세요\.$/.test(refused) && !JARGON.test(refused), refused);
      assert(refusedMs < 10000, `refusing took ${refusedMs}ms`);
      assert(await p.locator("#startScreen").isVisible());
      // 먼 줄에 칸 하나가 남은 파일은 거절 뒤에도 바로 읽힌다.
      await p.locator("#dataFile").setInputFiles(patched("deep.xlsx", "A1:C200000", "A200000"));
      await imported(p, 3);
      assert.deepEqual((await posts(p)).posts.map((x) => x.title), ["가상 글 1", "가상 글 2", "멀리 있는 글"]);
      await p.close();

      // (d) 표가 A1에서 시작하지 않아도 칸에 걸린 링크가 제 줄에 붙는다.
      const shifted = XLSX.utils.aoa_to_sheet([["제목", "본문", "원문 링크"], ["가상 글 1", "가상 본문 1", "열기"], ["가상 글 2", "가상 본문 2", "열기"]], { origin: "B3" });
      shifted.D5.l = { Target: "https://example.invalid/post/2" };
      shifted["!ref"] = "B3:D5";
      p = await fresh();
      await p.locator("#dataFile").setInputFiles(book("shifted.xlsx", shifted));
      await imported(p, 2);
      assert.deepEqual((await posts(p)).posts.map((x) => [x.title, x.source]), [["가상 글 1", "열기"], ["가상 글 2", "https://example.invalid/post/2"]]);
      assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
      await p.close();
      pass(`a 20KB-or-smaller XLSX that claims the range A1:XFD3000 imports in ${declaredMs}ms; one stray cell in the last column (${farMs}ms) or the last row (${bottomMs}ms) still opens with its row number; a cell address outside the Excel grid (row 1,048,577 · 120,000,000 · 300,000,000, column 16,385) is refused at once in plain words; content really spread over 403 rows × 16,384 columns is refused in plain words in ${refusedMs}ms; a table that does not start at A1 still reads correctly`);
    }

    // 11) 첨부 바이트는 Worker에서 화면으로 옮겨 온다(복사하지 않는다). 옮긴 뒤에도 내용이 그대로이고 Worker는 계속 쓸 수 있다.
    {
      const workerSource = fs.readFileSync(path.join(root, "assets/js/import-worker.js"), "utf8");
      assert.match(workerSource, /self\.postMessage\(\{ id, result \}, moved\)/, "readAssets results must be posted with a transfer list");
      const p = await fresh();
      const moved = await p.evaluate(async (V) => {
        const { localTask } = await import("./assets/js/worker-client.js" + V);
        const sum = (bytes) => bytes.reduce((n, b) => (n * 31 + b) >>> 0, 7);
        const big = new Uint8Array(300000).map((_, i) => (i * 7) % 251);
        const zip = fflate.zipSync({ "a/one.bin": big, "a/empty.txt": new Uint8Array(0), "two.txt": [new TextEncoder().encode("가상 글자"), { level: 0 }] });
        const inputs = [
          new File([zip], "pack.zip"),
          new File([big.subarray(0, 1000)], "loose.bin"),
          new File([], "empty.dat"),
        ];
        const first = await localTask("readAssets", inputs);
        const second = await localTask("readAssets", inputs);
        const shape = (list) => list.map((f) => [f.path, f.bytes.length, sum(f.bytes), f.bytes.byteOffset, f.bytes.buffer.byteLength]);
        return { first: shape(first), second: shape(second), want: [sum(big), sum(new TextEncoder().encode("가상 글자")), sum(big.subarray(0, 1000)), sum(new Uint8Array(0))] };
      }, V);
      assert.deepEqual(
        moved.first.map((f) => f.slice(0, 3)),
        [
          ["a/one.bin", 300000, moved.want[0]],
          ["a/empty.txt", 0, moved.want[3]],
          ["two.txt", 13, moved.want[1]],
          ["loose.bin", 1000, moved.want[2]],
          ["empty.dat", 0, moved.want[3]],
        ],
      );
      // 받은 바이트는 저마다 제 버퍼 전체를 쓴다(다른 파일과 버퍼를 나눠 쓰지 않는다).
      for (const f of moved.first) assert(f[3] === 0 && f[4] === f[1], "each file owns its buffer: " + f[0]);
      assert.deepEqual(moved.second, moved.first, "the worker still works after its buffers were moved");
      assert.deepEqual(p.problems, [], "console or page errors: " + JSON.stringify(p.problems));
      await p.close();
      pass("attachment bytes are moved (not copied) from the reader to the page: ZIP entries, loose and empty files arrive intact twice in a row");
    }

    // 12) 첨부 대조: 파일 목록을 한 번만 색인해도 결과는 전과 같고, 수천 개에서도 금방 끝난다.
    {
      const p = await fresh();
      const found = await p.evaluate(async (V) => {
        const l = await import("./assets/js/local-import.js" + V);
        const assets = [];
        for (let i = 0; i < 3000; i++) assets.push({ id: "F-" + i, path: `사진/${i % 7 ? "모둠" + (i % 5) : "공용"}/학생${i}.png`, bytes: new Uint8Array(i % 9) });
        assets.push({ id: "F-nfd", path: "글/" + "한글이름.txt".normalize("NFD"), bytes: new Uint8Array(3) });
        assets.push({ id: "F-dup1", path: "a/같은이름.txt", bytes: new Uint8Array(1) }, { id: "F-dup2", path: "b/같은이름.txt", bytes: new Uint8Array(2) });
        assets.push({ id: "F-top", path: "학생5.png", bytes: new Uint8Array(4) });
        // 고치기 전의 방식(참조마다 전체를 훑음)을 그대로 적은 기준.
        const naive = (ref) => {
          const exact = assets.filter((f) => f.path.normalize("NFC") === String(ref).normalize("NFC"));
          if (exact.length) return exact;
          let name = String(ref).split("/").at(-1);
          try {
            name = decodeURIComponent(new URL(ref).pathname.split("/").at(-1));
          } catch {}
          return assets.filter((f) => f.path.split("/").at(-1).normalize("NFC") === name.normalize("NFC"));
        };
        const refs = [];
        for (let i = 0; i < 3000; i++) refs.push(i % 3 ? `학생${i}.png` : assets[i].path);
        refs.push("한글이름.txt", "글/한글이름.txt", "한글이름.txt".normalize("NFD"), "같은이름.txt", "a/같은이름.txt", "학생5.png", "없는파일.png", "", "https://example.invalid/files/" + encodeURIComponent("학생12.png") + "?x=1", "https://example.invalid/%E0%A4%A", "다른폴더/학생7.png");
        const ids = (list) => list.map((f) => f.id).join(",");
        let t = performance.now();
        const want = refs.map((r) => ids(naive(r)));
        const naiveMs = performance.now() - t;
        const index = l.assetIndex(assets);
        t = performance.now();
        const got = refs.map((r) => ids(l.findCandidates(r, assets, index)));
        const indexedMs = performance.now() - t;
        // 색인을 넘기지 않는 예전 부르는 방식도 같은 답을 낸다.
        const plainCall = refs.slice(-11).map((r) => ids(l.findCandidates(r, assets)));
        // 실제 가져오기와 나중 대조(normalize·relinkUnresolved)도 같은 결과.
        const table = { sourceFile: "many.csv", sheets: [{ name: "CSV", rows: [["제목", "본문", "첨부"], ...refs.slice(0, 3000).map((r, i) => ["가상 글 " + i, "가상 본문", r]), ["가상 글 중복", "가상 본문", "같은이름.txt"]], links: {} }] };
        t = performance.now();
        const project = l.normalize(table, 0, { ...l.suggest(table.sheets[0].rows[0]) }, assets);
        const normalizeMs = performance.now() - t;
        const later = l.normalize(table, 0, { ...l.suggest(table.sheets[0].rows[0]) }, []);
        const relinked = l.relinkUnresolved(later, assets);
        return {
          same: got.filter((g, i) => g !== want[i]).length,
          tail: got.slice(-11),
          plainSame: plainCall.join("|") === got.slice(-11).join("|"),
          naiveMs,
          indexedMs,
          normalizeMs,
          linked: project.attachments.filter((a) => a.assetId).length,
          ambiguous: project.attachments.filter((a) => a.match.status === "ambiguous").length,
          relinked,
          laterSame: later.attachments.every((a, i) => a.assetId === project.attachments[i].assetId),
        };
      }, V);
      assert.equal(found.same, 0, "indexed matching must give exactly the earlier answers");
      assert.deepEqual(found.tail, ["F-nfd", "F-nfd", "F-nfd", "F-dup1,F-dup2", "F-dup1", "F-top", "", "", "F-12", "", "F-7"]);
      assert.equal(found.plainSame, true);
      assert.equal(found.linked, 3000);
      assert.equal(found.ambiguous, 1, "a name that exists in two folders is left for the teacher to choose");
      assert.deepEqual(found.relinked, { linked: found.linked, ambiguous: found.ambiguous });
      assert.equal(found.laterSame, true);
      assert(found.indexedMs * 5 < found.naiveMs, `indexed ${found.indexedMs}ms vs scanning ${found.naiveMs}ms`);
      await p.close();
      pass(`attachment matching with a one-time index: same answers as scanning for 3,011 references over 3,004 files (exact path, file name, NFD, encoded link, duplicates), ${Math.round(found.indexedMs)}ms instead of ${Math.round(found.naiveMs)}ms`);
    }

    console.log(`\n${checks.length} checks passed (fictional data, local origin, emulated touch)`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
