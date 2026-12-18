// 제출 현황(명단 대조) 화면. 계산은 roster.js에 맡기고 여기서는 화면과 이 탭의 메모리만 다룬다.
// 명단과 직접 정한 연결은 이 모듈 안에만 둔다. 브라우저 저장소·주소·저장 묶음·이어하기 파일에 넣지 않는다.
import {
  parseRoster,
  matchRoster,
  rosterTable,
  rosterText,
  statusLabel,
  kindNote,
} from "./roster.js?v=2026.12.18-5";
import { csv, safeName, utf8 } from "./security.js?v=2026.12.18-5";
import { S, LIST_PAGE } from "./ui-state.js?v=2026.12.18-5";
import { $, text, node, copyTextWithFeedback, download } from "./ui-dom.js?v=2026.12.18-5";
import { renderViewOnly } from "./ui-list.js?v=2026.12.18-5";
import { discardEditOk } from "./ui-detail.js?v=2026.12.18-5";

// ‘명단과 대조하기’를 누른 뒤에만 값이 있다.
let roster = null,
  result = null;
// 교사가 직접 정한 연결: 작성자 열쇠 → 학생 열쇠, 또는 ""(명단에 없는 사람).
let manual = new Map();
const AUTO = "__auto__",
  NOBODY = "__nobody__";
// 표기 확인 목록은 여기까지만 그린다(작성자 표기가 아주 많은 보드에서 화면이 길어지지 않게).
const REVIEW_LIMIT = 100;

function compute() {
  if (!roster || !S.project) return;
  result = matchRoster(S.project.posts, roster.students, {
    useTitle: $("rosterUseTitle").checked,
    manual,
  });
  draw();
}

// 자료가 바뀌면(열 연결 다시 적용, 고친 글 등) 목록 모듈이 부른다. 명단을 넣은 적이 없으면 아무것도 하지 않는다.
export function refreshRoster() {
  if (roster) compute();
}

// 처음으로 돌아갈 때: 명단·결과·직접 정한 연결을 모두 지운다.
export function resetRoster() {
  roster = null;
  result = null;
  manual = new Map();
  $("rosterNames").value = "";
  $("rosterUseTitle").checked = false;
  $("rosterResult").hidden = true;
  $("rosterDrawer").open = false;
  text("rosterStatus", "");
  text("rosterBrief", "");
}

// 목록에 이 글들만 보이게 한다. 다른 검색·필터는 풀어서 빠지는 글이 없게 한다.
function showPosts(label, ids) {
  if (!ids.length || S.busy) return;
  S.onlyPosts = { label, ids: new Set(ids) };
  $("search").value = "";
  $("sectionFilter").value = "";
  $("typeFilter").value = "";
  S.quickFilter = "all";
  S.listLimit = LIST_PAGE;
  if (!ids.includes(S.active) && discardEditOk()) S.active = ids[0];
  renderViewOnly();
  $("materials").scrollIntoView({ block: "start" });
  $("onlyPostsClear").focus({ preventScroll: true });
}

function viewButton(label, ids, name) {
  const b = node("button", "글 보기");
  b.type = "button";
  b.className = "link-btn roster-view";
  b.setAttribute("aria-label", `${name}의 글 ${ids.length}편 보기`);
  b.onclick = () => showPosts(label, ids);
  return b;
}

function draw() {
  const { summary, students, authors, noAuthor } = result;
  const useTitle = $("rosterUseTitle").checked;
  $("rosterResult").hidden = false;
  text("rosterBrief", `· 낸 학생 ${summary.done} / ${summary.roster}명`);
  text(
    "rosterCounts",
    `명단 ${summary.roster}명 · 낸 학생 ${summary.done}명 · 안 낸 학생 ${summary.none}명` +
      (summary.check ? ` · 확인 필요 ${summary.check}명` : "") +
      ` · 명단과 연결하지 못한 글 ${summary.unmatchedPosts}편 (가져온 글 ${summary.posts}편 기준, 체크 여부와 무관)`,
  );

  // 안내: 명단을 읽으며 생긴 일과, 이름을 거의 찾지 못했을 때의 다음 행동.
  const notes = [...roster.notes];
  if (summary.posts && !summary.withAuthor)
    notes.push(
      "올린 자료의 작성자 칸이 모두 비어 있습니다. 학생들이 제목에 이름을 적었다면 ‘제목에 적힌 이름도 찾기’를 켜 보세요. 작성자 열이 잘못 연결됐다면 위 ‘표시·저장 옵션’의 ‘열 연결·인코딩 고치기’에서 다시 고를 수 있습니다.",
    );
  else if (summary.posts && !summary.matchedPosts && !useTitle)
    notes.push(
      "작성자 칸에서 명단의 이름을 하나도 찾지 못했습니다. 학생들이 제목에 이름을 적었다면 ‘제목에 적힌 이름도 찾기’를 켜 보세요.",
    );
  if (summary.titleMatches) notes.push(`제목에 적힌 이름으로 연결한 글이 ${summary.titleMatches}편 있습니다.`);
  text("rosterStatus", notes.join("\n"));

  // 안 낸 학생: 이 기능에서 가장 먼저 보는 것.
  const missing = $("rosterMissing");
  missing.replaceChildren();
  const none = students.filter((s) => s.status === "none");
  missing.append(node("h3", `안 낸 학생 ${none.length}명`));
  if (none.length) {
    const ul = node("ul");
    ul.className = "roster-chips";
    for (const s of none) ul.append(node("li", (s.no ? s.no + " " : "") + s.name));
    missing.append(ul);
  } else
    missing.append(
      node(
        "p",
        summary.check
          ? "글을 찾지 못한 학생은 없습니다. 다만 같은 이름이 있어 확인이 필요한 학생이 있습니다."
          : "명단의 모든 학생 이름으로 글을 찾았습니다.",
      ),
    );

  // 작성자 표기 확인: 명단의 이름과 똑같지 않아 추정으로 연결했거나 연결하지 못한 작성자.
  const review = $("rosterReview");
  review.replaceChildren();
  const groups = authors.filter((a) => a.kind !== "unmatched" || a.unmatched);
  if (groups.length || noAuthor.unmatched) {
    review.append(
      node("h3", `작성자 표기 확인 ${groups.length + (noAuthor.unmatched ? 1 : 0)}건`),
      node("p", "명단의 이름과 똑같지 않은 작성자입니다. 연결이 틀렸거나 빠졌으면 오른쪽에서 직접 정해 주세요. 원문의 작성자 칸은 바뀌지 않습니다."),
    );
    const ul = node("ul");
    ul.className = "roster-review-list";
    const options = [];
    const seen = new Set();
    for (const s of students)
      if (!seen.has(s.key)) {
        seen.add(s.key);
        options.push([s.key, (s.no ? s.no + " " : "") + s.name]);
      }
    for (const a of groups.slice(0, REVIEW_LIMIT)) {
      const li = node("li");
      const what = node("span");
      what.className = "roster-review-what";
      const strong = node("strong", `‘${a.label}’`);
      const state =
        a.kind === "contains"
          ? `→ ${a.student} (표기 안에 이름이 들어 있어 연결함)`
          : a.kind === "manual"
            ? `→ ${a.student} (직접 연결함)`
            : a.kind === "excluded"
              ? "명단에 없는 사람으로 정함"
              : a.kind === "ambiguous"
                ? `명단의 이름 여러 개(${a.candidates.join(", ")})가 들어 있어 연결하지 않음`
                : useTitle && a.unmatched < a.count
                  ? `명단에서 찾지 못함 (${a.count - a.unmatched}편은 제목으로 연결)`
                  : "명단에서 찾지 못함";
      what.append(strong, ` ${a.count}편 ${state.startsWith("→") ? state : "· " + state}`);
      const select = node("select");
      select.setAttribute("aria-label", `${a.label} 작성자를 명단의 누구로 볼지 정하기`);
      for (const [value, label] of [[AUTO, "자동으로 판단"], [NOBODY, "명단에 없는 사람"], ...options]) {
        const o = node("option", label);
        o.value = value;
        select.append(o);
      }
      select.value = manual.has(a.key) ? manual.get(a.key) || NOBODY : AUTO;
      select.onchange = () => {
        if (select.value === AUTO) manual.delete(a.key);
        else manual.set(a.key, select.value === NOBODY ? "" : select.value);
        compute();
        // 다시 그리면 선택 상자가 새로 만들어지므로 같은 작성자의 상자로 포커스를 돌려준다.
        [...$("rosterReview").querySelectorAll("select")].find((el) => el.dataset.author === a.key)?.focus();
      };
      select.dataset.author = a.key;
      li.append(what, select, viewButton(`작성자 ‘${a.label}’의 글 ${a.count}편만 보는 중`, a.postIds, a.label));
      ul.append(li);
    }
    if (noAuthor.unmatched) {
      const li = node("li");
      const what = node("span", `작성자 칸이 빈 글 ${noAuthor.unmatched}편 · 누가 썼는지 알 수 없음`);
      what.className = "roster-review-what";
      li.append(what, viewButton(`작성자 칸이 빈 글 ${noAuthor.unmatched}편만 보는 중`, noAuthor.postIds, "작성자 칸이 빈 글"));
      ul.append(li);
    }
    review.append(ul);
    if (groups.length > REVIEW_LIMIT) review.append(node("p", `작성자 표기가 많아 먼저 ${REVIEW_LIMIT}건만 보여 줍니다. 나머지 ${groups.length - REVIEW_LIMIT}건은 ‘제출 현황 복사’나 CSV에서 볼 수 있습니다.`));
  }

  // 명단 순서 그대로의 표.
  const rows = $("rosterRows");
  rows.replaceChildren();
  for (const s of students) {
    const tr = node("tr");
    tr.dataset.status = s.status;
    const name = node("th", s.name);
    name.scope = "row";
    const status = node("td", statusLabel(s.status));
    const note = kindNote(s.kinds);
    if (note) {
      const small = node("small", " " + note);
      status.append(small);
    }
    const action = node("td");
    if (s.count) action.append(viewButton(`‘${s.name}’의 글 ${s.count}편만 보는 중`, s.postIds, s.name));
    tr.append(node("td", s.no), name, node("td", `${s.count}편`), status, action);
    rows.append(tr);
  }
}

$("rosterCheck").onclick = () => {
  if (S.busy || !S.project) return;
  const parsed = parseRoster($("rosterNames").value);
  if (!parsed.students.length) {
    roster = null;
    result = null;
    $("rosterResult").hidden = true;
    text("rosterBrief", "");
    text("rosterStatus", "명단에서 이름을 찾지 못했습니다. 한 줄에 한 명씩, 또는 쉼표로 구분해 적어 주세요.");
    return;
  }
  roster = parsed;
  // 명단에서 빠진 학생을 가리키던 직접 연결은 버린다.
  const keys = new Set(roster.students.map((s) => s.key));
  for (const [author, target] of manual) if (target && !keys.has(target)) manual.delete(author);
  compute();
};
$("rosterUseTitle").onchange = () => compute();
$("rosterNames").addEventListener("input", () => {
  if (roster) text("rosterStatus", "명단을 고쳤으면 ‘명단과 대조하기’를 다시 눌러 주세요. 아래 결과는 고치기 전 명단 기준입니다.");
});
$("rosterClear").onclick = () => {
  if (S.busy) return;
  const hadFilter = !!S.onlyPosts;
  resetRoster();
  $("rosterDrawer").open = true;
  S.onlyPosts = null;
  if (hadFilter && S.project) renderViewOnly();
  $("rosterNames").focus();
};
$("rosterCopy").onclick = () => {
  if (result) copyTextWithFeedback(rosterText(result), $("rosterCopy"), "📋 제출 현황 복사");
};
$("rosterCsv").onclick = () => {
  if (!result || S.busy) return;
  const custom = $("exportName").value.trim();
  download(utf8(csv(rosterTable(result))), `${custom ? safeName(custom) : "패들렛"}_제출현황.csv`, "text/csv;charset=utf-8");
  // 다운로드를 시작했다는 것까지만 안다. 저장됐다고 말하지 않는다.
  text("rosterStatus", "제출 현황 CSV 다운로드를 시작했습니다. 실제로 저장됐는지는 브라우저의 다운로드 목록에서 확인하세요. 학생 이름이 들어 있는 파일입니다.");
};
