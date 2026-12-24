// Developer-only unit tests (no browser): tools/set-version.cjs 와 tools/check-version-bump.cjs.
// 버전 글자를 읽고 앞뒤를 견주는 계산, 잘못된 인자에 파일을 건드리지 않는 것, 앱 파일이 바뀌면 버전도 올렸는지 보는 검사.
// 도구를 실제로 돌리는 시험은 임시 폴더에 만든 아주 작은 가상 앱(과 임시 git 저장소)에서만 한다. 이 저장소의 파일은 바꾸지 않는다.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { requireFromRepo } from "./load.mjs";

const { parseVersion, compareVersions, check } = requireFromRepo("./tools/set-version.cjs");
const { decide, APP_PATHS } = requireFromRepo("./tools/check-version-bump.cjs");
const repo = fileURLToPath(new URL("../../", import.meta.url));

test("parseVersion: 연.월.일(같은 날 두 번째부터 -n)만 버전으로 읽는다", () => {
  assert.deepEqual(parseVersion("2026.12.24"), [2026, 12, 24, 0]);
  assert.deepEqual(parseVersion("2026.12.24-2"), [2026, 12, 24, 2]);
  assert.deepEqual(parseVersion("2026.01.05-13"), [2026, 1, 5, 13]);
  for (const bad of ["--check", "--chekc", "--help", "-h", "", "1", "2026.12", "2026.12.24.1", "2026.1.5", "v2026.12.24", "2026.12.24-", "2026.12.24-x", "2026.12.24 ", " 2026.12.24", "2026.12.24\n", "2026-12-24", "../x", null, undefined])
    assert.equal(parseVersion(bad), null, JSON.stringify(bad));
  // 달력에 없는 날짜(오타)도 버전이 아니다.
  for (const bad of ["2026.12.81", "2026.13.01", "2026.00.10", "2026.02.30", "2026.04.31", "2026.12.00"]) assert.equal(parseVersion(bad), null, bad);
  assert.deepEqual(parseVersion("2028.02.29"), [2028, 2, 29, 0]);
});

test("compareVersions: 날짜를 먼저, 그다음 -n을 숫자로 견준다", () => {
  const ordered = ["2025.12.31-99", "2026.01.01", "2026.01.01-2", "2026.01.01-9", "2026.01.01-10", "2026.01.02", "2026.02.01", "2026.12.18-9", "2026.12.24", "2027.01.01"];
  for (let i = 0; i < ordered.length; i++)
    for (let j = 0; j < ordered.length; j++)
      assert.equal(compareVersions(ordered[i], ordered[j]), Math.sign(i - j), `${ordered[i]} vs ${ordered[j]}`);
  assert.throws(() => compareVersions("2026.12.24", "--chekc"));
  assert.throws(() => compareVersions("최신", "2026.12.24"));
});

test("이 저장소의 버전은 형식에 맞고 모든 주소가 같은 버전을 쓴다", () => {
  const now = check();
  assert.ok(parseVersion(now.version), now.version);
  assert.deepEqual(now.bad, []);
  assert.ok(now.count > 0);
});

test("decide: 앱 파일이 바뀌었으면 버전이 형식에 맞고 이전보다 뒤여야 한다", () => {
  const changed = ["assets/js/ui-list.js"];
  assert.equal(decide({ changed: [], base: "2026.12.24", head: "2026.12.24" }).ok, true);
  assert.equal(decide({ changed, base: "2026.12.18-9", head: "2026.12.24" }).ok, true);
  assert.equal(decide({ changed, base: "2026.12.24", head: "2026.12.24-2" }).ok, true);
  // 같은 버전으로 두 번 내보내는 것, 뒤로 가는 것, 형식이 아닌 것은 통과시키지 않는다.
  const same = decide({ changed, base: "2026.12.24", head: "2026.12.24" });
  assert.equal(same.ok, false);
  assert.match(same.message, /버전이 그대로/);
  const back = decide({ changed, base: "2026.12.24", head: "2020.01.01" });
  assert.equal(back.ok, false);
  assert.match(back.message, /이전보다 앞/);
  for (const head of ["--chekc", "2026.12.81", "", null]) assert.equal(decide({ changed, base: "2026.12.24", head }).ok, false, String(head));
  // 기준 쪽 버전을 읽지 못하면 앞뒤는 견줄 수 없으므로 형식만 본다.
  assert.equal(decide({ changed, base: null, head: "2026.12.24" }).ok, true);
  assert.equal(decide({ changed, base: null, head: "버전" }).ok, false);
  // 서비스 워커가 보관하는 것은 모두 검사 대상이다.
  for (const name of ["index.html", "assets", "sw.js", "manifest.webmanifest", "qr.svg"]) assert.ok(APP_PATHS.includes(name), name);
});

// 임시 폴더에 도구와 아주 작은 가상 앱을 만든다. 돌려주는 값: 그 폴더와, 그 안에서 명령을 돌리는 함수들.
function scratchApp(t, version = "2026.01.01") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "padlet-tools-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, content) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  };
  for (const tool of ["set-version.cjs", "check-version-bump.cjs"]) write("tools/" + tool, fs.readFileSync(path.join(repo, "tools", tool)));
  write(
    "index.html",
    `<!doctype html><meta name="app-version" content="${version}"><link rel="stylesheet" href="./assets/css/base.css?v=${version}">` +
      `<span id="appVersion">버전 ${version}</span><script type="module" src="./assets/js/app.js?v=${version}"></script>\n`,
  );
  write("assets/css/base.css", "body{margin:0}\n");
  write("assets/js/config.js", `export const APP_VERSION = "${version}";\n`);
  write("assets/js/app.js", `import { APP_VERSION } from "./config.js?v=${version}";\nexport default APP_VERSION;\n`);
  write("sw.js", `const VERSION = "${version}";\nconst v = (p) => p + "?v=" + VERSION;\nconst SHELL = [\n  "index.html",\n  "manifest.webmanifest",\n  "qr.svg",\n  v("assets/js/app.js"),\n];\n`);
  write("manifest.webmanifest", '{"name":"가상 앱"}\n');
  write("qr.svg", "<svg xmlns='http://www.w3.org/2000/svg'/>\n");
  write("README.md", "가상 문서\n");
  const node = (...args) => spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8" });
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}\n${r.stderr}`);
    return r.stdout.trim();
  };
  const snapshot = () =>
    ["index.html", "assets/js/config.js", "assets/js/app.js", "sw.js"].map((name) => fs.readFileSync(path.join(dir, name), "utf8")).join("\u0000");
  return { dir, write, node, git, snapshot };
}

test("set-version: --check와 날짜 꼴 버전만 받는다. 그 밖의 인자에는 사용법만 보여 주고 파일을 건드리지 않는다", (t) => {
  const app = scratchApp(t);
  const before = app.snapshot();
  const cases = [["--chekc"], ["--help"], ["-h"], ["1"], ["2026.12.81"], ["v2026.12.24"], ["2026.12.24-"], [""], [], ["--check", "2026.12.24"], ["2026.12.24", "--check"], ["2026.12.24", "2026.12.25"]];
  for (const args of cases) {
    const r = app.node("tools/set-version.cjs", ...args);
    assert.equal(r.status, 1, JSON.stringify(args));
    assert.match(r.stderr, /사용법: node tools\/set-version\.cjs/, JSON.stringify(args));
    assert.equal(r.stdout, "", JSON.stringify(args));
    assert.equal(app.snapshot(), before, JSON.stringify(args) + " 뒤에 파일이 바뀌었다");
  }
  const ok = app.node("tools/set-version.cjs", "--check");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /버전 2026\.01\.01 · 주소 \d+곳 일치/);
  assert.equal(app.snapshot(), before);
});

test("set-version: 새 버전을 주면 화면·스크립트·서비스 워커의 버전을 한 번에 같은 값으로 바꾼다", (t) => {
  const app = scratchApp(t);
  const r = app.node("tools/set-version.cjs", "2026.12.24-2");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const after = app.snapshot();
  assert.ok(!after.includes("2026.01.01"));
  assert.equal(after.match(/2026\.12\.24-2/g).length, 7);
  assert.equal(app.node("tools/set-version.cjs", "--check").status, 0);
  // 한 곳만 어긋나면 검사가 알아챈다.
  app.write("sw.js", fs.readFileSync(path.join(app.dir, "sw.js"), "utf8").replace('VERSION = "2026.12.24-2"', 'VERSION = "2026.12.24"'));
  const mismatch = app.node("tools/set-version.cjs", "--check");
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /버전 불일치: sw\.js/);
  // 이전보다 뒤가 아닌 버전은 바꾸기는 하되 알려 준다(올렸는지는 CI가 본다).
  const lower = app.node("tools/set-version.cjs", "2020.01.01");
  assert.equal(lower.status, 0);
  assert.match(lower.stderr, /뒤가 아닙니다/);
});

test("check-version-bump: 앱 파일이 바뀌었는데 버전이 그대로이거나 뒤로 가면 실패한다(임시 git 저장소)", (t) => {
  const app = scratchApp(t);
  const bump = (version) => assert.equal(app.node("tools/set-version.cjs", version).status, 0);
  const commit = (message) => {
    app.git("add", "-A");
    app.git("commit", "-q", "-m", message);
    return app.git("rev-parse", "HEAD");
  };
  const run = (base) => app.node("tools/check-version-bump.cjs", base);
  app.git("init", "-q");
  const base = commit("기준");

  assert.equal(run(base).status, 0);
  app.write("README.md", "가상 문서 고침\n");
  app.write("tests/new.cjs", "// 가상 시험\n");
  const docs = commit("문서와 시험만");
  assert.equal(run(base).status, 0, "앱 파일이 아닌 변경에는 버전을 요구하지 않는다");
  assert.match(run(base).stdout, /앱 파일 변경 없음/);

  // 서비스 워커가 보관하는 파일은 어느 것이든 버전 없이 바꾸면 걸린다.
  for (const name of ["assets/css/base.css", "assets/js/app.js", "index.html", "sw.js", "manifest.webmanifest", "qr.svg"]) {
    app.git("checkout", "-q", docs);
    fs.appendFileSync(path.join(app.dir, name), "\n");
    commit(name + "만 고침");
    const r = run(base);
    assert.equal(r.status, 1, name);
    assert.match(r.stderr, /버전이 그대로입니다\(2026\.01\.01\)/, name);
    assert.ok(r.stdout.includes(name), name);
  }

  // 두 작업이 같은 날짜 버전을 골라 차례로 들어오는 경우: 둘째가 들어올 때(직전 커밋과 견줄 때) 걸린다.
  app.git("checkout", "-q", docs);
  app.write("assets/css/base.css", "body{margin:1px}\n");
  bump("2026.01.02");
  const first = commit("첫째 작업 + 버전");
  assert.equal(run(base).status, 0);
  assert.match(run(base).stdout, /버전 2026\.01\.01 → 2026\.01\.02/);
  app.write("assets/js/app.js", fs.readFileSync(path.join(app.dir, "assets/js/app.js"), "utf8") + "// 둘째 작업\n");
  commit("둘째 작업(같은 버전)");
  assert.equal(run(base).status, 0, "옛 기준과 견주면 통과한다(그래서 직전 커밋과도 견줘야 한다)");
  const second = run(first);
  assert.equal(second.status, 1);
  assert.match(second.stderr, /버전이 그대로입니다\(2026\.01\.02\)/);
  bump("2026.01.02-2");
  const fixed = commit("버전 올림");
  assert.equal(run(first).status, 0);

  // 뒤로 가는 버전, 날짜 꼴이 아닌 버전.
  bump("2025.12.31");
  commit("낮은 버전");
  const lower = run(fixed);
  assert.equal(lower.status, 1);
  assert.match(lower.stderr, /이전보다 앞입니다\(2026\.01\.02-2 → 2025\.12\.31\)/);
  app.git("checkout", "-q", fixed);
  app.write("assets/js/config.js", 'export const APP_VERSION = "--chekc";\n');
  commit("버전이 아닌 글자");
  assert.equal(run(fixed).status, 1);

  // 견줄 것이 없을 때와 검사하지 못할 때를 구별한다.
  const none = run("0".repeat(40));
  assert.equal(none.status, 0);
  assert.match(none.stdout, /건너뜁니다/);
  assert.equal(run("1234567890".repeat(4)).status, 2);
  assert.equal(app.node("tools/check-version-bump.cjs").status, 2);
  assert.equal(app.node("tools/check-version-bump.cjs", "--help").status, 2);
});
