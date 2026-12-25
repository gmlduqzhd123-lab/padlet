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

// CI 워크플로의 한 단계에 적힌 셸 스크립트를 그대로 꺼낸다(YAML 도구 없이: 그 단계의 `run: |` 아래로 더 들여 쓴 줄들).
function workflowStepScript(name) {
  const lines = fs.readFileSync(path.join(repo, ".github/workflows/tests.yml"), "utf8").split("\n");
  const step = lines.findIndex((line) => line.trim().startsWith("- name: " + name));
  assert.ok(step >= 0, "tests.yml has the step: " + name);
  const run = lines.findIndex((line, i) => i > step && /^\s*run: \|\s*$/.test(line));
  assert.ok(run > step && !lines.slice(step + 1, run).some((line) => /^\s*- /.test(line)), "the step has a `run: |` block");
  const indent = lines[run].match(/^\s*/)[0].length;
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && line.match(/^\s*/)[0].length <= indent) break;
    body.push(line.slice(indent + 2));
  }
  return body.join("\n");
}

test("CI의 버전 올림 단계: 풀 리퀘스트는 합친 커밋의 첫째 부모(합칠 때의 main 끝)와 견준다(임시 git 저장소)", (t) => {
  if (spawnSync("bash", ["--version"]).status !== 0) return t.skip("bash가 없어 워크플로 스크립트를 돌릴 수 없음");
  const app = scratchApp(t);
  const bump = (version) => assert.equal(app.node("tools/set-version.cjs", version).status, 0);
  const commit = (message) => {
    app.git("add", "-A");
    app.git("commit", "-q", "-m", message);
    return app.git("rev-parse", "HEAD");
  };
  app.write("ci-step.sh", workflowStepScript("Version bumped when app files change"));
  // GitHub Actions의 기본 셸과 같은 방식(bash -e)으로 돌린다. 실제 원격 저장소 대신 이 임시 저장소 자신을 origin으로 둔다.
  const step = (env) =>
    spawnSync("bash", ["-e", "ci-step.sh"], { cwd: app.dir, encoding: "utf8", env: { PATH: process.env.PATH, HOME: app.dir, GIT_CONFIG_NOSYSTEM: "1", ...env } });
  app.git("init", "-q", "-b", "main");
  const m0 = commit("기준(2026.01.01)");
  app.git("remote", "add", "origin", "file://" + app.dir);

  // 가지: 앱 파일만 고치고 버전은 올리지 않았다.
  app.git("checkout", "-q", "-b", "work");
  app.write("assets/css/base.css", "body{margin:2px}\n");
  const w = commit("가지: 스타일만 고침");
  // 그 사이 main에는 다른 변경과 버전 올림이 들어왔다.
  app.git("checkout", "-q", "main");
  app.write("qr.svg", "<svg xmlns='http://www.w3.org/2000/svg'><title>가상</title></svg>\n");
  bump("2026.01.02");
  const m1 = commit("main: 다른 변경 + 2026.01.02");
  // GitHub가 풀 리퀘스트 검사에 주는 커밋: main의 지금 끝에 가지를 합친 커밋.
  app.git("merge", "-q", "--no-ff", "-m", "합친 커밋", "work");
  assert.equal(app.git("rev-parse", "HEAD^1"), m1);
  assert.equal(app.git("rev-parse", "HEAD^2"), w);

  // 풀 리퀘스트 정보의 base 커밋이 옛 값(m0)이어도, 버전을 올리지 않은 풀 리퀘스트는 걸린다.
  const stale = step({ EVENT_NAME: "pull_request", PR_BASE_SHA: m0, BEFORE_SHA: "", GITHUB_BASE_REF: "main" });
  assert.equal(stale.status, 1, stale.stdout + stale.stderr);
  assert.match(stale.stderr, /버전이 그대로입니다\(2026\.01\.02\)/);
  assert.ok(stale.stdout.includes("assets/css/base.css") && !stale.stdout.includes("qr.svg"), "main이 고친 파일은 이 풀 리퀘스트의 변경으로 세지 않는다: " + stale.stdout);
  assert.ok(stale.stdout.includes(m1), "견준 기준 커밋을 적는다: " + stale.stdout);
  // (옛 base와 견주면 main이 올린 버전 덕에 통과한다. 그래서 그 값을 쓰지 않는다.)
  assert.equal(app.node("tools/check-version-bump.cjs", m0).status, 0);
  // 합쳐진 뒤 main에 올린 것의 검사(직전 커밋과 견줌)도 같은 것을 잡는다.
  const pushed = step({ EVENT_NAME: "push", PR_BASE_SHA: "", BEFORE_SHA: m1 });
  assert.equal(pushed.status, 1, pushed.stdout + pushed.stderr);
  // 새 가지를 처음 올릴 때는 견줄 것이 없다.
  const fresh = step({ EVENT_NAME: "push", PR_BASE_SHA: "", BEFORE_SHA: "0".repeat(40) });
  assert.equal(fresh.status, 0, fresh.stdout + fresh.stderr);
  assert.match(fresh.stdout, /건너뜁니다/);
  // 받아 올 수 없는 기준 커밋은 통과가 아니라 실패다.
  const missing = step({ EVENT_NAME: "push", PR_BASE_SHA: "", BEFORE_SHA: "1234567890".repeat(4) });
  assert.equal(missing.status, 1, missing.stdout + missing.stderr);
  assert.match(missing.stdout, /::error::.*버전 검사를 하지 못했습니다/);

  // 받은 커밋이 합친 커밋이 아닐 때(가지 끝 그대로)는 base 가지의 지금 끝을 받아 견준다: 여기서도 걸린다.
  app.git("checkout", "-q", w);
  const plain = step({ EVENT_NAME: "pull_request", PR_BASE_SHA: m0, BEFORE_SHA: "", GITHUB_BASE_REF: "main" });
  assert.equal(plain.status, 1, plain.stdout + plain.stderr);

  // 버전을 올린 풀 리퀘스트는 통과한다.
  app.git("checkout", "-q", "-B", "work2", m1);
  app.write("assets/css/base.css", "body{margin:3px}\n");
  bump("2026.01.03");
  commit("가지 2: 스타일 + 2026.01.03");
  app.git("checkout", "-q", "-B", "main", m1);
  app.git("merge", "-q", "--no-ff", "-m", "합친 커밋 2", "work2");
  const good = step({ EVENT_NAME: "pull_request", PR_BASE_SHA: m0, BEFORE_SHA: "", GITHUB_BASE_REF: "main" });
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /버전 2026\.01\.02 → 2026\.01\.03/);
});

test("CI의 브라우저 시험 단계: 한 묶음이 실패해도 나머지를 끝까지 돌리고, 실패한 묶음 이름을 알리며 실패로 끝난다", (t) => {
  if (spawnSync("bash", ["--version"]).status !== 0) return t.skip("bash가 없어 워크플로 스크립트를 돌릴 수 없음");
  const script = workflowStepScript("Run regression tests");
  const names = /for t in ([\w -]+); do/.exec(script)?.[1].trim().split(/\s+/);
  assert.ok(names?.length >= 10, script);
  const run = (failing) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "padlet-ci-loop-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, "tests"));
    // 가상 묶음: 돌았다는 표시만 남기고, 실패할 묶음은 실패로 끝난다.
    for (const name of names)
      fs.writeFileSync(
        path.join(dir, "tests", name + ".cjs"),
        `require("fs").appendFileSync("ran.txt", "${name}\\n");\nprocess.exit(${failing.includes(name) ? 1 : 0});\n`,
      );
    fs.writeFileSync(path.join(dir, "step.sh"), script);
    const r = spawnSync("bash", ["-e", "step.sh"], { cwd: dir, encoding: "utf8", env: { PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}` } });
    return { ...r, ran: fs.readFileSync(path.join(dir, "ran.txt"), "utf8").trim().split("\n") };
  };
  const clean = run([]);
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.deepEqual(clean.ran, names);
  const broken = run([names[1], names.at(-2)]);
  assert.equal(broken.status, 1, broken.stdout + broken.stderr);
  assert.deepEqual(broken.ran, names, "뒤 묶음도 모두 돈다");
  assert.match(broken.stdout, new RegExp(`::error::실패한 시험 묶음: ${names[1]} ${names.at(-2)}\\n`));
  // 접어 둔 묶음(::group::)은 실패해도 닫힌다.
  assert.equal(broken.stdout.match(/::group::/g).length, names.length);
  assert.equal(broken.stdout.match(/::endgroup::/g).length, names.length);
});
