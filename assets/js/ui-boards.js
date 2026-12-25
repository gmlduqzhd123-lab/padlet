// 여러 보드 합치기 화면. 계산은 boards.js에 맡기고 여기서는 파일을 차례로 읽어 잇는 일과 서랍 화면만 다룬다.
// 파일은 이 브라우저 안에서만 읽는다. 합치지 못한 파일은 이유와 함께 화면에 남겨 말없이 빠지지 않게 한다.
import { localTask } from "./worker-client.js?v=2026.12.24";
import { normalize, pickSheet, boardNotes, zipNameNote } from "./local-import.js?v=2026.12.24";
import {
  BOARD_LIMIT,
  BOARD_TITLE_LIMIT,
  appendBoard,
  boardStats,
  boardTitleFrom,
  isMerged,
  monthGroups,
  monthLabel,
  renameBoard,
  toBoards,
} from "./boards.js?v=2026.12.24";
import { friendly } from "./security.js?v=2026.12.24";
import { S } from "./ui-state.js?v=2026.12.24";
import { $, text, node } from "./ui-dom.js?v=2026.12.24";
import { installProject, setBusy, fillSectionFilter } from "./ui-project.js?v=2026.12.24";
import { render, showOnlyPosts } from "./ui-list.js?v=2026.12.24";

const READ_FAIL = "파일을 읽지 못했습니다. 파일이 손상되지 않았는지 확인해 주세요.";
const JSON_SKIP =
  "이어하기 파일·원문데이터(JSON)는 다른 보드와 합칠 수 없습니다. 패들렛에서 내보낸 엑셀·CSV 파일을 올려 주세요.";
const NO_COLUMNS =
  "제목·본문·첨부 열을 찾지 못했습니다. 이 파일만 따로 올려 열을 직접 연결해 주세요.";
const NO_POSTS = "글을 한 건도 찾지 못했습니다(제목 줄만 있는 파일일 수 있습니다).";
const STOPPED = "파일 읽기를 멈췄습니다. 아무것도 합치지 않았고 기존 자료는 그대로입니다.";

// 마지막으로 합칠 때 넣지 못한 파일: [{ name, reason }]. 다음에 합치거나 처음으로 돌아가면 지운다.
let skipped = [];

// 파일을 하나씩 읽어 보드 조각으로 만든다. 읽지 못한 파일은 이유를 적어 건너뛴다.
// 사용자가 ‘처리 중지’를 누르면 그 자리에서 멈추고 stopped를 알린다(아무것도 합치지 않는다).
async function readParts(files, encoding, assets, progress) {
  const parts = [],
    missed = [];
  for (const [i, file] of files.entries()) {
    progress(`⏳ 보드 파일 ${i + 1}/${files.length} ‘${file.name}’ 읽는 중…`);
    if (/\.json$/i.test(file.name)) {
      missed.push({ name: file.name, reason: JSON_SKIP });
      continue;
    }
    try {
      const table = await localTask("readTable", file, encoding);
      const pick = pickSheet(table);
      if (!pick) {
        missed.push({ name: file.name, reason: NO_COLUMNS });
        continue;
      }
      const project = normalize(table, pick.index, pick.map, assets);
      if (!project.posts.length) {
        missed.push({ name: file.name, reason: NO_POSTS });
        continue;
      }
      parts.push({
        project,
        info: {
          title: boardTitleFrom(file.name),
          sourceFile: file.name,
          sheet: table.sheets[pick.index].name,
          notes: boardNotes(table, pick),
        },
      });
    } catch (error) {
      if (error?.stopped) return { parts: [], missed: [], stopped: true };
      missed.push({ name: file.name, reason: friendly(error, READ_FAIL) });
    }
  }
  return { parts, missed, stopped: false };
}

// 조각들을 base 뒤에 차례로 잇는다. 내용이 같은 보드와 한도를 넘는 보드는 이유를 적어 넣지 않는다.
function fold(base, parts, missed) {
  const added = [];
  for (const part of parts) {
    try {
      const result = appendBoard(base, part.project, part.info);
      if (result.added) added.push(result.board);
      else
        missed.push({
          name: part.info.sourceFile,
          reason: `‘${result.same.title}’ 보드와 글 내용이 같아 다시 넣지 않았습니다.`,
        });
    } catch (error) {
      missed.push({ name: part.info.sourceFile, reason: friendly(error, "합치지 못했습니다.") });
    }
  }
  return added;
}

const missedLine = (list) =>
  list.length ? ` 합치지 못한 파일 ${list.length}개: ${list.map((m) => `${m.name}(${m.reason})`).join(" ")}` : "";

// 시작 화면에서 게시물 파일을 여러 개 올렸을 때. 첨부파일은 먼저 올려 둔 것을 모든 보드가 함께 쓴다.
export async function importBoards(files) {
  if (S.busy) return;
  const status = (message) => text("importStatus", message);
  setBusy(true);
  try {
    // 앞서 한 파일만 올려 둔 열 연결 화면이 남아 있으면 치운다(여러 보드는 파일마다 자동으로 고른다).
    S.table = null;
    $("mapping").replaceChildren();
    $("sheet").replaceChildren();
    status(`⏳ 보드 파일 ${files.length}개를 읽을 준비를 하고 있습니다…`);
    const assets = await localTask("readAssets", [...$("attachments").files]);
    const { parts, missed, stopped } = await readParts(files, $("encoding").value, assets, status);
    if (stopped) {
      status(STOPPED);
      return;
    }
    if (!parts.length) {
      status(`⚠️ 올린 파일 ${files.length}개에서 합칠 수 있는 게시물을 찾지 못했습니다.${missedLine(missed)}`);
      return;
    }
    const base = parts[0].project;
    toBoards(base, parts[0].info);
    fold(base, parts.slice(1), missed);
    skipped = missed;
    installProject(base, assets, false);
    const merged = isMerged(base);
    $("exportName").value = merged ? "패들렛 모음" : base.boards[0].title;
    status("");
    text(
      "importNote",
      (merged
        ? `🧩 보드 ${base.boards.length}개를 합쳤습니다(글 ${base.posts.length}편). 섹션 이름 앞에 보드 이름을 붙였습니다.`
        : `올린 파일 ${files.length}개 가운데 ‘${base.boards[0].sourceFile}’ 하나만 읽었습니다(글 ${base.posts.length}편).`) +
        " 시트·열·글자 인코딩은 파일마다 자동으로 골랐습니다. 아래 ‘🧩 여러 보드 합치기’에서 보드별 안내를 확인하세요. 열을 직접 연결해야 하는 파일은 그 파일 하나만 따로 올려 주세요." +
        missedLine(missed) +
        // 첨부 ZIP 안의 이름을 EUC-KR로 읽었으면 한 파일을 가져올 때와 같은 문장으로 알린다.
        (zipNameNote(assets) ? ` ${zipNameNote(assets)}` : ""),
    );
    $("boardsDrawer").open = true;
    draw();
  } catch (error) {
    status(error?.stopped ? STOPPED : friendly(error, READ_FAIL));
  } finally {
    setBusy(false);
  }
}

// 결과 화면에서 지금 자료 뒤에 보드를 더 잇는다. 이미 해 둔 체크·고친 글·첨부 연결은 그대로 둔다.
async function addBoards() {
  const files = [...$("boardFiles").files];
  if (!files.length || S.busy || !S.project || S.isSampleMode) return;
  const status = (message) => text("boardsStatus", message);
  setBusy(true);
  try {
    const before = S.project.posts.length;
    const { parts, missed, stopped } = await readParts(files, "auto", S.assets, status);
    if (stopped) {
      status(STOPPED);
      return;
    }
    const added = fold(S.project, parts, missed);
    skipped = missed;
    if (added.length) {
      // 합친 자료에는 파일 하나의 열 연결을 다시 적용할 수 없다(다시 적용하면 합친 보드가 사라진다).
      S.table = null;
      fillSectionFilter(true);
      render();
    }
    status(
      added.length
        ? `보드 ${added.length}개를 더 합쳤습니다(글 ${S.project.posts.length - before}편 추가 · 이제 보드 ${S.project.boards.length}개, 글 ${S.project.posts.length}편). 먼저 해 둔 체크·고친 글·첨부 연결은 그대로입니다. 합친 자료에서는 ‘열 연결·인코딩 고치기’를 쓸 수 없습니다.`
        : "더 합친 보드가 없습니다. 아래 이유를 확인해 주세요.",
    );
    draw();
  } catch (error) {
    status(error?.stopped ? STOPPED : friendly(error, READ_FAIL));
  } finally {
    $("boardFiles").value = "";
    setBusy(false);
  }
}

$("boardsAdd").onclick = () => {
  if (S.busy || !S.project) return;
  if (S.isSampleMode) {
    text("boardsStatus", "예시 체험에서는 보드를 합칠 수 없습니다. 리셋한 뒤 실제 파일을 올려 주세요.");
    return;
  }
  if ((S.project.boards?.length || 1) >= BOARD_LIMIT) {
    text("boardsStatus", `보드는 ${BOARD_LIMIT}개까지 합칠 수 있습니다.`);
    return;
  }
  $("boardFiles").click();
};
$("boardFiles").onchange = addBoards;

const span = (from, to) => (from ? (from === to ? monthLabel(from) : `${monthLabel(from)} ~ ${monthLabel(to)}`) : "");

function viewButton(label, ids, name) {
  const b = node("button", "글 보기");
  b.type = "button";
  b.className = "link-btn roster-view";
  b.setAttribute("aria-label", `${name}의 글 ${ids.length}편 보기`);
  b.onclick = () => showOnlyPosts(label, ids);
  return b;
}

function boardItem(b, index, merged) {
  const li = node("li");
  li.dataset.board = b.id;
  const what = node("div");
  what.className = "roster-review-what boards-what";
  if (b.id) {
    // 보드 이름은 섹션 이름·저장 폴더 이름 앞에 붙으므로 알아보기 쉽게 고쳐 쓸 수 있다.
    const label = node("label", `보드 ${index + 1} 이름`);
    const input = node("input");
    input.type = "text";
    input.value = b.title;
    input.maxLength = BOARD_TITLE_LIMIT;
    input.autocomplete = "off";
    input.dataset.board = b.id;
    input.onchange = () => rename(b.id, input.value);
    label.append(input);
    what.append(label);
  } else what.append(node("strong", b.title));
  const facts = [
    b.sourceFile ? `파일: ${b.sourceFile}` : "",
    `글 ${b.posts}편(체크 ${b.selected}편)`,
    merged ? `섹션 ${b.sections}개` : "",
    span(b.from, b.to),
    b.undated ? `작성일을 알 수 없는 글 ${b.undated}편` : "",
  ].filter(Boolean);
  what.append(node("small", facts.join(" · ")));
  for (const note of b.notes) {
    const n = node("small", "※ " + note);
    n.className = "boards-note";
    what.append(n);
  }
  li.append(what);
  if (b.postIds.length) li.append(viewButton(`보드 ‘${b.title}’`, b.postIds, `보드 ${b.title}`));
  return li;
}

function rename(id, value) {
  if (S.busy || !S.project) return;
  const before = S.project.boards.find((b) => b.id === id)?.title;
  const now = renameBoard(S.project, id, value);
  if (!now) return;
  if (now !== before) {
    fillSectionFilter(true);
    render();
    text(
      "boardsStatus",
      `보드 이름을 ‘${now}’(으)로 바꿨습니다. 섹션 이름과 저장할 때의 폴더·파일 이름에도 반영됩니다.`,
    );
  }
  draw();
}

function draw() {
  if (!S.project) return;
  const merged = isMerged(S.project);
  text("boardsBrief", merged ? `· 보드 ${S.project.boards.length}개 · 글 ${S.project.posts.length}편` : "");
  if (!$("boardsDrawer").open) return;
  // 이름 칸을 고치던 중이면 다시 그린 뒤에도 그 칸에 머문다.
  const editing = document.activeElement?.closest?.("#boardsList") ? document.activeElement.dataset.board : "";
  const stats = boardStats(S.project);
  text(
    "boardsSummary",
    merged
      ? `보드 ${stats.length}개를 올린 순서대로 이어 한 자료로 만들었습니다. 글마다 원래 파일 이름과 줄 번호가 ‘원문 위치’에 남아 있습니다.`
      : "지금은 보드 1개입니다. [＋ 보드 더 합치기]로 다른 보드의 내보내기 파일(엑셀·CSV)을 뒤에 이을 수 있습니다.",
  );
  $("boardsList").replaceChildren(...stats.map((b, i) => boardItem(b, i, merged)));
  const months = monthGroups(S.project.posts);
  const dated = months.some((m) => m.key);
  text(
    "boardsMonthNote",
    dated
      ? "원문에 적힌 작성일로 나눈 것입니다. 날짜를 읽을 수 없는 글은 따로 모았습니다."
      : "작성일을 읽을 수 있는 글이 없어 달별로 나눌 수 없습니다.",
  );
  $("boardsMonths").replaceChildren(
    ...(dated ? months : []).map((m) => {
      const li = node("li", `${m.label} · ${m.ids.length}편 `);
      li.append(viewButton(m.label, m.ids, m.label));
      return li;
    }),
  );
  $("boardsSkippedBox").hidden = !skipped.length;
  $("boardsSkipped").replaceChildren(
    ...skipped.map((m) => {
      const li = node("li");
      li.append(node("strong", m.name), document.createTextNode(" — " + m.reason));
      return li;
    }),
  );
  if (editing) $("boardsList").querySelector(`input[data-board="${editing}"]`)?.focus();
}

// 자료가 바뀌면(체크, 고친 글, 다시 가져오기) 문서 모듈이 부른다. 서랍이 닫혀 있으면 요약만 고친다.
export function refreshBoards() {
  draw();
}
$("boardsDrawer").addEventListener("toggle", () => {
  if ($("boardsDrawer").open) draw();
});

// 처음으로 돌아갈 때.
export function resetBoards() {
  skipped = [];
  $("boardFiles").value = "";
  $("boardsDrawer").open = false;
  for (const id of ["boardsList", "boardsMonths", "boardsSkipped"]) $(id).replaceChildren();
  $("boardsSkippedBox").hidden = true;
  for (const id of ["boardsBrief", "boardsStatus", "boardsSummary", "boardsMonthNote"]) text(id, "");
}
