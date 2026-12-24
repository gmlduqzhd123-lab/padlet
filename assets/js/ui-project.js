// 작업 한 건의 시작과 끝: 결과 화면으로 넘어가기, 처음으로 되돌리기, 처리 중 잠금.
import { resetRewritePrep, refreshRewritePrep } from "./rewrite-ui.js?v=2026.12.18-9";
import { S, LIST_PAGE } from "./ui-state.js?v=2026.12.18-9";
import { $, text, node } from "./ui-dom.js?v=2026.12.18-9";
import { render } from "./ui-list.js?v=2026.12.18-9";
import { closeDetail, clearDetailBlobs } from "./ui-detail.js?v=2026.12.18-9";
import { forgetDocs } from "./ui-docs.js?v=2026.12.18-9";
import { clearSplit } from "./ui-save.js?v=2026.12.18-9";
import { cancelAutoImport } from "./ui-import.js?v=2026.12.18-9";
import { resetRoster } from "./ui-roster.js?v=2026.12.18-9";
import { resetBook } from "./ui-book.js?v=2026.12.18-9";
import { resetFolio } from "./ui-folio.js?v=2026.12.18-9";
import { resetBoards } from "./ui-boards.js?v=2026.12.18-9";

// 열 연결·인코딩 설정 묶음은 시작 화면의 접이식 메뉴에 있다가, 결과 화면에서는 대화상자로 옮겨 다시 쓴다.
export function placeImportControls(inDialog) {
  const target = inDialog ? $("mappingSlot") : $("importOptions");
  if ($("importControls").parentElement !== target)
    target.append($("importControls"));
}

function showResultView() {
  document.body.classList.add("has-project");
  if ($("startScreen")) $("startScreen").hidden = true;
  if ($("resultScreen")) $("resultScreen").hidden = false;
  if ($("resetProjectBtn")) $("resetProjectBtn").hidden = false;
  if ($("sampleModePill")) $("sampleModePill").hidden = !S.isSampleMode;
  // 결과 화면에서는 시작 카드가 숨겨지므로 건너뛰기 링크가 글 목록을 가리키게 한다.
  $("skipLink").href = "#materials";
  text("skipLink", "게시물 목록으로 건너뛰기");
  window.scrollTo({ top: 0, behavior: "smooth" });
  placeToolsJump();
}

export function installProject(next, nextAssets = [], sampleFlag = false) {
  S.project = next;
  S.assets = nextAssets;
  S.isSampleMode = sampleFlag;
  S.active = S.project.posts[0]?.id;
  S.quickFilter = "all";
  S.listLimit = LIST_PAGE;
  S.editingPostId = null;
  S.workHints = new Map();
  S.workAssets = [];
  S.onlyPosts = null;
  closeDetail(false);
  resetRewritePrep();
  $("sortOrder").value = "";
  $("anonymizeAuthors").checked = false;
  $("showComments").checked = false;
  fillSectionFilter();
  $("search").value = "";
  $("typeFilter").value = "";
  text("saveResult", "");
  text("attachAddStatus", "");
  showResultView();
  render();
}

// ‘수업 도구’ 바로 가기. 글이 많으면 보드 합치기·제출 현황·문집·포트폴리오 메뉴가 목록 한참 아래에 있다(휴대폰에서는 화면 수십 장).
// 그 묶음이 화면 아래쪽에 있어 보이지 않는 동안에만 버튼을 띄운다.
function placeToolsJump() {
  const box = $("tools").getBoundingClientRect();
  // 결과 화면이 숨겨져 있으면 상자의 크기가 0이다.
  $("toolsJump").hidden = !S.project || (!box.width && !box.height) || box.top < window.innerHeight;
}
// 묶음이 화면에 들어오거나 나갈 때(목록 길이 변화)와 화면을 움직일 때마다 다시 정한다.
// 한 번에 멀리 건너뛰면 묶음 제목이 화면을 스치지 않으므로 스크롤도 함께 본다(그리기 한 번에 한 번만).
if (typeof IntersectionObserver === "function") new IntersectionObserver(placeToolsJump).observe($("tools"));
let jumpQueued = false;
function queueToolsJump() {
  if (jumpQueued) return;
  jumpQueued = true;
  window.requestAnimationFrame(() => {
    jumpQueued = false;
    placeToolsJump();
  });
}
window.addEventListener("scroll", queueToolsJump, { passive: true });
window.addEventListener("resize", queueToolsJump);
$("toolsJump").onclick = () => {
  $("tools").scrollIntoView({ block: "start" });
  $("tools").focus({ preventScroll: true });
};
$("toolsBack").onclick = () => {
  $("materials").scrollIntoView({ block: "start" });
  $("materialsTitle").focus({ preventScroll: true });
};

// 섹션 고르기 목록을 지금 자료의 섹션으로 다시 채운다. 고른 섹션이 그대로 있으면 유지한다.
export function fillSectionFilter(keep = false) {
  const chosen = keep ? $("sectionFilter").value : "";
  $("sectionFilter").replaceChildren(node("option", "📂 모든 섹션(모둠)"));
  $("sectionFilter").firstChild.value = "";
  for (const s of S.project?.sections || []) {
    const o = node("option", s.name || "섹션 없음");
    o.value = s.id;
    $("sectionFilter").append(o);
  }
  $("sectionFilter").value = [...$("sectionFilter").options].some((o) => o.value === chosen) ? chosen : "";
}

export function resetProject() {
  if (S.busy) return;
  // 실제 자료는 선택·수동 연결 작업이 사라지므로 한 번 확인한다. 예시 체험은 바로 초기화한다.
  if (
    S.project &&
    !S.isSampleMode &&
    !window.confirm(
      "지금 화면의 자료와 선택·첨부 연결 작업이 모두 지워집니다.\n저장하지 않은 내용은 되돌릴 수 없습니다. 처음으로 돌아갈까요?\n\n나중에 이어서 하려면 [취소]를 누르고 ‘💾 이어하기 파일 받기’를 먼저 눌러 주세요.",
    )
  )
    return;
  cancelAutoImport();
  clearDetailBlobs();
  S.table = null;
  S.project = null;
  S.assets = [];
  S.active = null;
  S.isSampleMode = false;
  S.quickFilter = "all";
  S.workHints = new Map();
  S.workAssets = [];
  S.onlyPosts = null;
  resetRoster();
  resetBook();
  resetFolio();
  resetBoards();
  clearSplit();
  document.body.classList.remove("has-project");
  if ($("resultScreen")) $("resultScreen").hidden = true;
  if ($("startScreen")) $("startScreen").hidden = false;
  if ($("resetProjectBtn")) $("resetProjectBtn").hidden = true;
  if ($("sampleModePill")) $("sampleModePill").hidden = true;
  if ($("dataFile")) $("dataFile").value = "";
  if ($("attachments")) $("attachments").value = "";
  if ($("supplementalFiles")) $("supplementalFiles").value = "";
  if ($("exportName")) $("exportName").value = "";
  text("dataFileLabel", "엑셀 · CSV 파일 찾아보기");
  text("attachmentsLabel", "+ 첨부 ZIP · 파일 추가 (선택)");
  if ($("triggerAttachments")) $("triggerAttachments").classList.remove("has-files");
  if ($("sheet")) {
    $("sheet").replaceChildren();
    $("sheet").disabled = true;
  }
  if ($("mapping")) $("mapping").replaceChildren();
  if ($("mappingDialog").open) $("mappingDialog").close();
  placeImportControls(false);
  text("mappingStatus", "");
  $("openMapping").hidden = true;
  $("showCommentsPill").hidden = true;
  $("showComments").checked = false;
  $("skipLink").href = "#import";
  text("skipLink", "자료 가져오기로 건너뛰기");
  S.editingPostId = null;
  forgetDocs();
  if ($("importOptions")) $("importOptions").open = false;
  if ($("importButton")) $("importButton").disabled = true;
  text("importStatus", "");
  text("metricTotal", "0");
  text("metricSelected", "0");
  text("metricAssets", "0");
  text("metricUnresolved", "0");
  text("stats", "내보내기 파일 기준 · 아직 가져온 자료가 없습니다.");
  text("coverage", "");
  text("unlinked", "");
  text("original", "");
  text("organized", "");
  text("saveResult", "");
  text("attachAddStatus", "");
  text("importNote", "");
  text("resultCount", "");
  closeDetail(false);
  resetRewritePrep();
  $("zipPreview").open = false;
  $("saveOptions").open = false;
  $("filterToggle").setAttribute("aria-expanded", "false");
  $("filterMore").classList.remove("open");
  $("showAuthor").checked = true;
  $("showDate").checked = true;
  $("anonymizeAuthors").checked = false;
  $("printDoc").replaceChildren();
  $("sortOrder").value = "";
  $("encoding").value = "auto";
  fillSectionFilter();
  $("search").value = "";
  $("typeFilter").value = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
  placeToolsJump();
}

if ($("resetProjectBtn")) $("resetProjectBtn").onclick = resetProject;
if ($("resetWorkspaceBtn")) $("resetWorkspaceBtn").onclick = resetProject;
if ($("brandHomeLink")) {
  $("brandHomeLink").addEventListener("click", (e) => {
    // 로고는 자료를 지우지 않는다. 결과 화면에서는 맨 위로만 이동한다.
    if (S.project) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });
}

export function setBusy(value) {
  S.busy = value;
  document.body.classList.toggle("is-busy", value);
  for (const id of [
    "saveZip",
    "saveWork",
    "quickCopyAll",
    "attachments",
    "triggerDataFile",
    "triggerAttachments",
    "supplementalFiles",
    "addLocalAssets",
    "selectAll",
    "selectNone",
    "search",
    "sectionFilter",
    "typeFilter",
    "sortOrder",
    "printDocBtn",
    "saveDocx",
    "bookPrint",
    "bookDocx",
    "folioPrint",
    "folioZip",
    "folioDocx",
    "boardsAdd",
    "rewriteBuild",
    "openMapping",
  ])
    if ($(id)) $(id).disabled = value;
  $("importButton").disabled = value || !S.table;
  capabilities();
  if (value) $("saveFolder").disabled = true;
  $("dataFile").disabled = value;
  for (const control of document.querySelectorAll(
    "#posts input, #posts button, #detail input, #detail select, #detail button, #mapping select, #sheet, #encoding, #showAuthor, #showDate, #showComments, #anonymizeAuthors, #detail textarea",
  )) {
    if (value) {
      if (control.dataset.wasDisabled === undefined)
        control.dataset.wasDisabled = String(control.disabled);
      control.disabled = true;
    } else if (control.dataset.wasDisabled !== undefined) {
      control.disabled = control.dataset.wasDisabled === "true";
      delete control.dataset.wasDisabled;
    }
  }
  $("sheet").disabled = value || !S.table || S.table.sheets.length < 2;
  refreshRewritePrep();
}

export function capabilities() {
  const folder = !!window.showDirectoryPicker && isSecureContext;
  $("saveFolder").disabled = !folder;
  text(
    "capability",
    folder
      ? "크롬·엣지 브라우저에서 폴더 직접 저장이 가능합니다."
      : "현재 브라우저는 ZIP 파일 다운로드를 지원합니다.",
  );
}
capabilities();

window.addEventListener("beforeunload", (e) => {
  if (S.project && !S.isSampleMode) {
    e.preventDefault();
    e.returnValue = "";
  }
});
