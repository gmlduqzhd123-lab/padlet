// 개발용 도구(앱 실행에는 필요 없음). CI가 부른다: 앱 파일이 바뀌었으면 버전도 올렸는지 본다.
//   node tools/check-version-bump.cjs <기준 커밋 또는 가지>
// 기준과 지금 커밋(HEAD)을 견준다. CI가 주는 기준: 풀 리퀘스트는 합친 커밋의 첫째 부모(HEAD^1, 합칠 때 쓴 main의 끝),
// main에 올릴 때는 올리기 직전 커밋. (풀 리퀘스트 정보에 적힌 base 커밋은 옛 값일 수 있어 쓰지 않는다.)
// 왜 필요한가: 서비스 워커는 앱 파일을 ‘padlet-app-<버전>’ 보관함에 넣고 보관본을 먼저 쓴다.
// 내용이 바뀌었는데 버전이 같으면, 이미 앱을 보관한 기기는 다음 버전이 나올 때까지 옛 파일을 계속 쓴다.
// 그래서 ‘버전 글자가 다르기만 하면’이 아니라 ‘형식이 맞고 이전보다 뒤’인지 본다.
// 끝나는 값: 0 = 통과(또는 견줄 것이 없음), 1 = 버전을 올려야 함, 2 = 검사하지 못함(사용법·기준 커밋 없음).
const { spawnSync } = require("child_process");
const path = require("path");
const { parseVersion, compareVersions, shell } = require("./set-version.cjs");
const root = path.join(__dirname, "..");
// 서비스 워커가 보관하는 것 전부: 화면, assets 아래 모든 파일, 워커 자신, 설치 정보, QR 그림.
const APP_PATHS = ["index.html", "assets", "sw.js", "manifest.webmanifest", "qr.svg"];

// 판단만 하는 부분(깃 없이 시험할 수 있게 따로 둔다).
//   changed: 기준과 달라진 앱 파일 이름들, base·head: 각 커밋의 APP_VERSION(읽지 못했으면 null)
function decide({ changed, base, head }) {
  if (!changed.length) return { ok: true, message: "앱 파일 변경 없음" };
  if (!parseVersion(head))
    return {
      ok: false,
      message: `앱 파일이 바뀌었는데 버전 '${head ?? "없음"}'이(가) 연.월.일 꼴이 아닙니다(예: 2026.12.24 또는 2026.12.24-2).`,
    };
  // 기준 쪽 버전을 읽지 못하면(아주 옛 커밋 등) 앞뒤를 견줄 수 없으므로 형식만 확인한다.
  if (!parseVersion(base))
    return { ok: true, message: `버전 ${head} · 기준 쪽 버전('${base ?? "없음"}')은 견줄 수 없어 형식만 확인함` };
  const order = compareVersions(head, base);
  if (order > 0) return { ok: true, message: `버전 ${base} → ${head}` };
  return {
    ok: false,
    message:
      order === 0
        ? `앱 파일이 바뀌었는데 버전이 그대로입니다(${head}). node tools/set-version.cjs <새 버전> 을 실행하세요.`
        : `앱 파일이 바뀌었는데 버전이 이전보다 앞입니다(${base} → ${head}). 더 뒤의 버전으로 올리세요.`,
  };
}

const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
function versionAt(rev) {
  const shown = git("show", `${rev}:assets/js/config.js`);
  if (shown.status !== 0) return null;
  return /APP_VERSION = "([^"]*)"/.exec(shown.stdout)?.[1] ?? null;
}
function compare(baseRev) {
  // sw.js의 보관 목록에 위 경로 밖의 파일이 생기면 그것도 함께 본다.
  // (파일 이름 꼴만 받는다. "./"처럼 저장소 전체를 가리키는 항목이 끼면 문서만 고쳐도 걸리기 때문이다.)
  const extra = shell()
    .map((p) => p.split("?")[0])
    .filter((p) => /^\w[\w./-]*$/.test(p) && !p.includes(".."))
    .filter((p) => !APP_PATHS.some((a) => p === a || p.startsWith(a + "/")));
  const diff = git("diff", "--name-only", baseRev, "HEAD", "--", ...APP_PATHS, ...extra);
  if (diff.status !== 0) throw Error(diff.stderr.trim() || "git diff 실패");
  const changed = diff.stdout.split("\n").filter(Boolean);
  return { changed, ...decide({ changed, base: versionAt(baseRev), head: versionAt("HEAD") }) };
}
module.exports = { decide, compare, APP_PATHS };

if (require.main === module) {
  const args = process.argv.slice(2);
  const base = args[0];
  if (args.length !== 1 || base.startsWith("-")) {
    console.error("사용법: node tools/check-version-bump.cjs <기준 커밋 또는 가지>");
    process.exit(2);
  }
  // 새 가지를 처음 올릴 때 GitHub가 주는 ‘이전 커밋’은 0으로만 된 값이다. 견줄 것이 없다.
  if (/^0+$/.test(base)) {
    console.log("견줄 이전 커밋이 없습니다. 건너뜁니다.");
    process.exit(0);
  }
  if (git("cat-file", "-e", `${base}^{commit}`).status !== 0) {
    console.error(`기준 커밋 '${base}'을(를) 찾지 못했습니다. 먼저 받아 오세요: git fetch --depth=1 origin ${base}`);
    process.exit(2);
  }
  let result;
  try {
    result = compare(base);
  } catch (error) {
    console.error("검사하지 못했습니다: " + error.message);
    process.exit(2);
  }
  if (result.changed.length) {
    const shown = result.changed.slice(0, 10).join(", ");
    console.log(`바뀐 앱 파일 ${result.changed.length}개: ${shown}${result.changed.length > 10 ? " …" : ""}`);
  }
  if (result.ok) console.log(result.message);
  else {
    // GitHub Actions에서는 요약 화면에 빨간 줄로 보이게 한다.
    console.error((process.env.GITHUB_ACTIONS ? "::error::" : "") + result.message);
    process.exit(1);
  }
}
