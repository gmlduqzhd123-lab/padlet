import { warmWorker, localTask, cancelLocal } from "./worker-client.js";
import {
  fields,
  suggest,
  normalize,
  relinkUnresolved,
  unusedColumns,
} from "./local-import.js";
import { parseBoardUrl, readBoard, readAttachment } from "./padlet-api.js";
import {
  summary,
  documents,
  finalize,
  makeZip,
  writeFolder,
  authorAliases,
} from "./export.js";
import { safeUrl, safeName, utf8, organize } from "./security.js";
import { LIMITS } from "./config.js";
import { createApiClient } from "./api-client.js";
import { collectBoard, collectAttachmentInfo } from "./api-collection.js";
import { downloadAttachments, attachmentUrl } from "./attachment-download.js";
import { createApiSession } from "./api-session.js";
import {
  initRewritePrep,
  resetRewritePrep,
  refreshRewritePrep,
} from "./rewrite-ui.js";

const apiSession = createApiSession();
const $ = (id) => document.getElementById(id);
let table = null,
  project = null,
  assets = [],
  active = null,
  controller = null,
  busy = false,
  quickFilter = "all",
  detailViewMode = "organized",
  autoImportTimer = null,
  isSampleMode = false,
  detailBlobUrls = [],
  visiblePostIds = [],
  detailOpen = false,
  searchTimer = null,
  listLimit = 200,
  docsDirty = true,
  editingPostId = null;
// 목록은 한 번에 이만큼만 그리고 나머지는 ‘더 보기’로 이어 붙인다. 선택·저장 범위와는 무관하다.
const LIST_PAGE = 200;
let remoteUrls = new Map(),
  approvedHosts = new Map();

function clearDetailBlobs() {
  for (const u of detailBlobUrls) {
    try {
      URL.revokeObjectURL(u);
    } catch {}
  }
  detailBlobUrls = [];
}

async function copyTextWithFeedback(value, targetEl, defaultLabel) {
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = value;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  if (targetEl) {
    targetEl.textContent = "✅ 복사 완료!";
    setTimeout(() => {
      targetEl.textContent = defaultLabel;
    }, 1600);
  }
}

// 화면·복사에 쓰는 글 한 건의 정리본. 본문은 저장 문서와 같은 bodyOrganized(직접 고친 내용 포함)를 쓴다.
function formatPostOrganized(p, withComments = $("showComments").checked) {
  const lines = [];
  lines.push(`제목: ${p.titleOriginal || "[제목 없음]"}`);
  if ($("showAuthor")?.checked) {
    lines.push(`작성자: ${shownAuthor(p) || "원본에 정보 없음"}`);
  }
  if ($("showDate")?.checked) {
    lines.push(`작성일: ${p.createdAtOriginal || "원본에 정보 없음"}`);
  }
  if (p.sourceUrl) {
    lines.push(`원문 링크: ${p.sourceUrl}`);
  }
  lines.push("");
  lines.push(p.bodyOrganized || "[본문 없음]");
  if (withComments && p.commentsPlain)
    lines.push("", "댓글:", p.commentsPlain);
  return lines.join("\n");
}

// 열 연결·인코딩 설정 묶음은 시작 화면의 접이식 메뉴에 있다가, 결과 화면에서는 대화상자로 옮겨 다시 쓴다.
function placeImportControls(inDialog) {
  const target = inDialog ? $("mappingSlot") : $("importOptions");
  if ($("importControls").parentElement !== target)
    target.append($("importControls"));
}

function showResultView() {
  document.body.classList.add("has-project");
  if ($("startScreen")) $("startScreen").hidden = true;
  if ($("resultScreen")) $("resultScreen").hidden = false;
  if ($("resetProjectBtn")) $("resetProjectBtn").hidden = false;
  if ($("sampleModePill")) $("sampleModePill").hidden = !isSampleMode;
  // 결과 화면에서는 시작 카드가 숨겨지므로 건너뛰기 링크가 글 목록을 가리키게 한다.
  $("skipLink").href = "#materials";
  text("skipLink", "게시물 목록으로 건너뛰기");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function installProject(next, nextAssets = [], sampleFlag = false) {
  project = next;
  assets = nextAssets;
  isSampleMode = sampleFlag;
  active = project.posts[0]?.id;
  approvedHosts = new Map();
  quickFilter = "all";
  listLimit = LIST_PAGE;
  editingPostId = null;
  closeDetail(false);
  resetRewritePrep();
  $("sortOrder").value = "";
  $("anonymizeAuthors").checked = false;
  $("showComments").checked = false;
  $("sectionFilter").replaceChildren(node("option", "📂 모든 섹션(모둠)"));
  $("sectionFilter").firstChild.value = "";
  for (const s of project.sections) {
    const o = node("option", s.name || "섹션 없음");
    o.value = s.id;
    $("sectionFilter").append(o);
  }
  $("search").value = "";
  $("typeFilter").value = "";
  text("saveResult", "");
  text("attachAddStatus", "");
  showResultView();
  render();
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function resetProject() {
  if (busy) return;
  // 실제 자료는 선택·수동 연결 작업이 사라지므로 한 번 확인한다. 예시 체험은 바로 초기화한다.
  if (
    project &&
    !isSampleMode &&
    !window.confirm(
      "지금 화면의 자료와 선택·첨부 연결 작업이 모두 지워집니다.\n저장하지 않은 내용은 되돌릴 수 없습니다. 처음으로 돌아갈까요?",
    )
  )
    return;
  clearTimeout(autoImportTimer);
  clearDetailBlobs();
  table = null;
  project = null;
  assets = [];
  active = null;
  isSampleMode = false;
  quickFilter = "all";
  remoteUrls = new Map();
  approvedHosts = new Map();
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
  editingPostId = null;
  docsDirty = true;
  if ($("importOptions")) $("importOptions").open = false;
  if ($("importButton")) $("importButton").disabled = true;
  text("importStatus", "");
  text("modeBadge", "로컬 가져오기");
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
  $("showAuthor").checked = true;
  $("showDate").checked = true;
  $("anonymizeAuthors").checked = false;
  $("printDoc").replaceChildren();
  $("sortOrder").value = "";
  $("encoding").value = "auto";
  $("sectionFilter").replaceChildren(node("option", "📂 모든 섹션(모둠)"));
  $("sectionFilter").firstChild.value = "";
  $("search").value = "";
  $("typeFilter").value = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

if ($("resetProjectBtn")) $("resetProjectBtn").onclick = resetProject;
if ($("resetWorkspaceBtn")) $("resetWorkspaceBtn").onclick = resetProject;
if ($("brandHomeLink")) {
  $("brandHomeLink").addEventListener("click", (e) => {
    // 로고는 자료를 지우지 않는다. 결과 화면에서는 맨 위로만 이동한다.
    if (project) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });
}

function apiProgress(progress) {
  if (progress.phase === "waiting")
    text(
      "apiProgress",
      `${progress.reason} · ${Math.ceil(progress.waitMs / 1000)}초 대기 · 중지 가능`,
    );
  else if (progress.phase === "board")
    text(
      "apiProgress",
      `게시물 응답 ${progress.posts}개 읽음 · 아직 첨부 파일 저장 아님`,
    );
  else
    text(
      "apiProgress",
      `${progress.id || ""} · ${progress.status || "받은 바이트 " + (progress.bytes ?? 0)}`,
    );
}

function setRemoteBusy(value) {
  busy = value;
  document.body.classList.toggle("is-busy", value);
  for (const id of [
    "collectApi",
    "downloadRemote",
    "apiBoard",
    "apiAttachment",
    "saveZip",
    "quickCopyAll",
    "diagnose",
    "boardUrl",
    "boardId",
    "apiKey",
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
    "rewriteBuild",
    "openMapping",
  ])
    if ($(id)) $(id).disabled = value;
  $("importButton").disabled = value || !table;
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
  $("sheet").disabled = value || !table || table.sheets.length < 2;
  refreshRewritePrep();
}

async function importApi() {
  if (busy) return;
  try {
    const id =
      $("boardId").value.trim() || parseBoardUrl($("boardUrl").value).id;
    if (!id || !/^[a-zA-Z0-9]{16,22}$/.test(id)) {
      $("advancedDiagnostics").open = true;
      $("boardId").focus();
      throw Error(
        "보드 ID 미확정: 고급 연결 진단에서 직접 입력하거나 내보낸 파일을 이용하세요.",
      );
    }
  } catch (error) {
    text("diagnosis", error.message);
    return;
  }
  if (!requireApiKey()) return;
  let partial = null;
  const candidates = new Map();
  controller = new AbortController();
  const signal = controller.signal;
  setRemoteBusy(true);
  try {
    const id =
      $("boardId").value.trim() || parseBoardUrl($("boardUrl").value).id;
    const request = createApiClient(() => apiSession.get(), {
      signal,
      onProgress: apiProgress,
    });
    const next = await collectBoard(id, request, {
      signal,
      onProgress: apiProgress,
      onPartial: (p) => (partial = p),
    });
    await collectAttachmentInfo(next, request, candidates, {
      signal,
      onProgress: apiProgress,
    });
    remoteUrls = apiSession.has() ? candidates : new Map();
    installProject(next);
    text(
      "diagnosis",
      `현재 출처에서 API 게시물 응답 읽음 · ${next.posts.length}개\n범위: 가져온 API 응답 기준 (${next.coverage.status})\n첨부 파일 확보와 실제 저장은 아래 결과에서 별도로 확인하세요.`,
    );
    text(
      "apiProgress",
      `${signal.aborted ? "중지: 확보한 본문 보존" : "가져온 API 응답 기준"} · 게시물 ${next.posts.length}개\n첨부정보 읽기와 파일 바이트 확보/저장은 별도입니다.\n${next.coverage.warnings.join("\n")}`,
    );
  } catch (error) {
    text(
      "diagnosis",
      signal.aborted
        ? "API 읽기 중지 · 확보 범위는 아래 자료 확인 참조"
        : "API 가져오기 중단 · " +
            error.message +
            "\n키 없이 내보낸 파일로 계속할 수 있습니다.",
    );
    if (partial) {
      partial.coverage.status = "partial";
      partial.coverage.warnings.push("처리 중단: 확보한 본문만 보존");
      remoteUrls = new Map();
      installProject(partial);
      text("apiProgress", "부분 응답 본문 보존 · 첨부 수동 확인 필요");
    } else
      text(
        "apiProgress",
        signal.aborted
          ? "API 읽기 취소 · 기존 자료 유지"
          : error.message + "\n로컬 내보내기 파일로 계속할 수 있습니다.",
      );
  } finally {
    controller = null;
    setRemoteBusy(false);
  }
}

$("collectApi").onclick = importApi;
$("stopRemote").onclick = () => controller?.abort();
$("downloadRemote").onclick = async () => {
  if (busy) return;
  if (!project || !approvedHosts.size) {
    text(
      "apiProgress",
      "목록 상세에서 직접 원본 파일·호스트를 먼저 확인하세요.",
    );
    return;
  }
  controller = new AbortController();
  setRemoteBusy(true);
  try {
    await downloadAttachments(project, assets, remoteUrls, approvedHosts, {
      signal: controller.signal,
      onProgress: apiProgress,
    });
    render();
    text(
      "apiProgress",
      `파일 바이트 확보 완료/부분 처리 · 확보 ${summary(project, assets).uniqueAssets}개 · 미확보 ${summary(project, assets).unresolved}개\n아직 폴더 저장 또는 ZIP 생성 전입니다.`,
    );
  } finally {
    controller = null;
    setRemoteBusy(false);
  }
};

// 파일 읽기 Worker는 처음 파일을 읽을 때 시작한다. 올리려는 낌새가 보이면 미리 시작해 기다림을 줄인다.
for (const id of ["dropZone", "secondaryZone"])
  for (const evt of ["pointerenter", "focusin", "dragenter", "touchstart"])
    $(id).addEventListener(evt, warmWorker, { once: true, passive: true });

const text = (id, s) => {
  const el = $(id);
  if (el) el.textContent = s;
};
const node = (tag, s) => {
  const n = document.createElement(tag);
  if (s !== undefined) n.textContent = s;
  return n;
};
// 가져오기 안내는 시작 화면과 ‘열 연결 고치기’ 대화상자 양쪽에 같이 보여 준다.
function setImportStatus(message) {
  text("importStatus", message);
  text("mappingStatus", message);
}
function announce(e) {
  setImportStatus(e.message || String(e));
}
function capabilities() {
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

function requireApiKey() {
  if ($("apiKey").value.trim()) {
    apiSession.set($("apiKey").value);
    $("apiKey").value = "";
  }
  if (apiSession.has()) {
    text(
      "connectionStatus",
      "키 준비됨 · 현재 탭 메모리만 사용 · API 권한은 요청 결과로 확인",
    );
    return true;
  }
  $("apiConnection").open = true;
  text(
    "diagnosis",
    "API 연결 검사 안 함 · API 키가 입력되지 않았습니다.\n최초 키 입력 후 ‘게시물 가져오기’를 다시 누르세요. 같은 탭에서는 키를 다시 입력하지 않아도 됩니다.\n키가 없다면 ‘API 키 없이 CSV / XLSX · 첨부 ZIP 가져오기’를 이용하세요.",
  );
  $("apiKey").focus();
  return false;
}

$("diagnose").onclick = () => {
  try {
    const b = parseBoardUrl($("boardUrl").value);
    text(
      "diagnosis",
      "주소 형식 확인 · " +
        (b.id
          ? "보드 ID 후보: " + b.id
          : "보드 ID 미확정: 패들렛 Developer 메뉴에서 확인 필요") +
        "\n주소 형식만 확인했습니다. 이 버튼은 API 요청을 보내지 않습니다.\n" +
        (apiSession.has() || $("apiKey").value.trim()
          ? "키 입력됨 · 아래 ‘보드 연결 검사’ 또는 ‘게시물 가져오기’를 누르세요."
          : "API 연결 검사 안 함 · API 키가 필요합니다. 키 없이 쓰려면 내보낸 파일을 가져오세요.") +
        "\n첨부 파일 확보·실제 저장: 아직 수행하지 않음",
    );
    $("apiConnection").open = true;
    $(b.id ? "apiKey" : "boardId").focus();
  } catch (e) {
    text("diagnosis", e.message);
  }
};

async function diagnoseApi(type) {
  if (busy) return;
  if (!requireApiKey()) return;
  setRemoteBusy(true);
  controller = new AbortController();
  try {
    const id =
      type === "board"
        ? $("boardId").value.trim() || parseBoardUrl($("boardUrl").value).id
        : $("postId").value.trim();
    const j = await (type === "board" ? readBoard : readAttachment)(
      id,
      apiSession.get(),
      {
        signal: controller.signal,
      },
    );
    text(
      "diagnosis",
      (type === "board" ? "보드" : "첨부정보") +
        " GET 응답 읽기 성공 · HTTP 200\n" +
        (j.data ? "data 필드 있음" : "data 필드 없음: 스키마 확인 필요") +
        "\n현재 출처에서 이번 요청의 응답을 읽었습니다. 다른 보드·계정·출처의 연결은 확인하지 않았습니다.\n" +
        (type === "board"
          ? "같은 탭에서 키 재입력 없이 ‘게시물 가져오기’를 누르세요.\n"
          : "") +
        "첨부 파일 바이트 확보·실제 저장: 이 검사에서는 수행하지 않음",
    );
  } catch (e) {
    text(
      "diagnosis",
      (controller.signal.aborted
        ? "API 연결 검사 중지"
        : "API 연결 검사 실패 · " + e.message) +
        "\n키 없이 내보낸 파일로 계속할 수 있습니다.",
    );
  } finally {
    controller = null;
    setRemoteBusy(false);
  }
}

$("apiBoard").onclick = () => diagnoseApi("board");
$("apiAttachment").onclick = () => diagnoseApi("attachment");
$("clearKey").onclick = () => {
  $("apiKey").value = "";
  apiSession.clear();
  controller?.abort();
  remoteUrls.clear();
  approvedHosts.clear();
  text("connectionStatus", "연결 해제 상태 · 키 없음");
  text(
    "diagnosis",
    "연결 해제 · 요청 취소 · 키 지움 · 확보한 자료는 유지됩니다.",
  );
};

async function addLocalAssets() {
  if (busy) return;
  if (!project) {
    text("attachAddStatus", "먼저 게시물을 가져오세요.");
    return;
  }
  const picked = [...$("supplementalFiles").files];
  if (!picked.length) {
    // 파일이 아직 없으면 버튼 한 번으로 파일 선택 창을 연다.
    $("supplementalFiles").click();
    return;
  }
  setRemoteBusy(true);
  try {
    const added = await localTask("readAssets", picked);
    if (
      assets.reduce((n, f) => n + f.bytes.length, 0) +
        added.reduce((n, f) => n + f.bytes.length, 0) >
      500 * 1024 * 1024
    )
      throw Error("전체 파일 바이트 예산 초과");
    for (const file of added) {
      file.id = "F-local-" + crypto.randomUUID();
      assets.push(file);
    }
    // 내보내기 파일 기준 자료만 파일명으로 다시 대조한다. API 응답의 원본 미확인 후보는 수동 연결로 남긴다.
    const result =
      project.sourceMode === "local"
        ? relinkUnresolved(project, assets)
        : { linked: 0, ambiguous: 0 };
    render();
    const left = summary(project, assets).unresolved;
    text(
      "attachAddStatus",
      `첨부파일 ${added.length}개 추가 · 자동 연결 ${result.linked}개` +
        (result.ambiguous
          ? ` · 같은 이름이 여러 개라 직접 골라야 하는 첨부 ${result.ambiguous}개`
          : "") +
        (left
          ? ` · 아직 미연결 ${left}개 (‘미연결 첨부’ 카드를 눌러 글에서 직접 연결하세요)`
          : " · 미연결 첨부 없음"),
    );
  } catch (error) {
    text("attachAddStatus", error.message || String(error));
  } finally {
    $("supplementalFiles").value = "";
    setRemoteBusy(false);
  }
}
$("addLocalAssets").onclick = addLocalAssets;
$("supplementalFiles").onchange = () => {
  if ($("supplementalFiles").files.length) addLocalAssets();
};

$("cancel").onclick = () => controller?.abort();
$("cancelLocal").onclick = () => {
  if (!busy || controller) return;
  cancelLocal();
};

function mapping() {
  const sheet = table.sheets[Number($("sheet").value)];
  const headers = sheet.rows[0] || [];
  const map = suggest(headers);
  $("mapping").replaceChildren();
  for (const [f, label] of Object.entries(fields)) {
    const l = node("label", label),
      s = node("select");
    s.id = "map-" + f;
    const none = node("option", "사용 안 함");
    none.value = -1;
    s.append(none);
    headers.forEach((h, i) => {
      const o = node("option", h || "빈 열 " + (i + 1));
      o.value = i;
      s.append(o);
    });
    s.value = map[f];
    l.append(s);
    $("mapping").append(l);
  }
  if ($("importOptions") && map.body === -1) {
    $("importOptions").open = true;
  }
  $("importButton").disabled = false;
  return map;
}

function scheduleAutoImport() {
  clearTimeout(autoImportTimer);
  autoImportTimer = setTimeout(() => {
    autoImportTimer = null;
    if (!busy && table && !$("importButton").disabled) {
      const bodySelect = $("map-body");
      if (!bodySelect || Number(bodySelect.value) !== -1) {
        executeLocalImport();
      }
    }
  }, 150);
}

$("dataFile").onchange = async () => {
  if (busy) return;
  clearTimeout(autoImportTimer);
  const file = $("dataFile").files[0];
  if (!file) {
    text("dataFileLabel", "엑셀 · CSV 파일 찾아보기");
    return;
  }
  text("dataFileLabel", `선택됨: ${file.name}`);
  setRemoteBusy(true);
  try {
    const next = await localTask("readTable", file, $("encoding").value);
    table = next;
    $("sheet").replaceChildren();
    table.sheets.forEach((s, i) => {
      const o = node("option", s.name);
      o.value = i;
      $("sheet").append(o);
    });
    $("sheet").disabled = table.sheets.length < 2;
    const map = mapping();
    // 결과 화면에서 인코딩만 바꿔 다시 읽을 때는 사용자가 정한 저장 이름을 건드리지 않는다.
    if ($("exportName") && !project) {
      $("exportName").value = file.name.replace(/\.(csv|xlsx|json)$/i, "");
    }
    if (map.body !== -1) {
      setImportStatus(`⏳ '${file.name}' 파일을 정리하고 있습니다...`);
      scheduleAutoImport();
    } else {
      setImportStatus(
        "⚠️ 아래 상세 설정에서 '본문'에 해당하는 열을 선택해 주세요.",
      );
    }
  } catch (e) {
    table = null;
    $("importButton").disabled = true;
    announce(e);
  } finally {
    setRemoteBusy(false);
  }
};

$("attachments").onchange = () => {
  const count = $("attachments").files.length;
  if (count > 0) {
    text("attachmentsLabel", `📎 첨부파일 ${count}개 선택됨 (변경 가능)`);
    if ($("triggerAttachments")) $("triggerAttachments").classList.add("has-files");
  } else {
    text("attachmentsLabel", "+ 첨부 ZIP · 파일 추가 (선택)");
    if ($("triggerAttachments")) $("triggerAttachments").classList.remove("has-files");
  }
  if (table && !busy) {
    scheduleAutoImport();
  } else if (count) {
    text(
      "importStatus",
      `📎 첨부파일 ${count}개가 선택되었습니다. 이제 ‘패들렛 게시물 파일 올리기’에서 게시물 파일을 선택하세요.`,
    );
  }
};

$("encoding").onchange = () => $("dataFile").onchange();
$("sheet").onchange = () => {
  mapping();
  scheduleAutoImport();
};

// 사용자가 손으로 해 둔 작업(체크 해제, 수동 첨부 연결, 글 고치기)이 있는지.
function hasUserWork() {
  return (
    project.posts.some((p) => !p.selected || p.organizedEdited) ||
    project.attachments.some((a) =>
      ["user_confirmed", "user_unlinked"].includes(a.match?.status),
    )
  );
}

// 못 찾은 정보와 쓰지 않은 열을 알려, 자료가 말없이 빠지지 않게 한다.
function mappingNotes(map, sheetIndex) {
  const headers = table.sheets[sheetIndex].rows[0] || [];
  const missing = ["title", "section", "author", "date", "attachment"]
    .filter((f) => map[f] < 0)
    .map((f) => fields[f]);
  const unused = unusedColumns(headers, map);
  const notes = [];
  if (missing.length)
    notes.push(
      `이 파일에서 ${missing.join("·")} 열을 찾지 못해 그 정보 없이 가져왔습니다.`,
    );
  if (unused.length)
    notes.push(
      `쓰지 않은 열: ${unused.slice(0, 8).join(", ")}${unused.length > 8 ? ` 외 ${unused.length - 8}개` : ""}.`,
    );
  if (notes.length)
    notes.push(
      "맞는 열이 있으면 ‘열 연결·인코딩 고치기’에서 직접 연결하세요.",
    );
  return notes;
}

async function executeLocalImport() {
  clearTimeout(autoImportTimer);
  autoImportTimer = null;
  if (busy) return;
  if (!table) return;
  // 결과 화면에서 열 연결을 다시 적용할 때: 올려 둔 첨부파일은 그대로 쓰고, 손으로 해 둔 작업이 있으면 먼저 묻는다.
  const reapply =
    !!project &&
    !isSampleMode &&
    project.sourceMode === "local" &&
    document.body.classList.contains("has-project");
  if (
    reapply &&
    hasUserWork() &&
    !window.confirm(
      "열 연결을 다시 적용하면 체크 해제, 수동 첨부 연결, 직접 고친 글이 처음 상태로 돌아갑니다. 계속할까요?",
    )
  )
    return;
  setRemoteBusy(true);
  try {
    const nextAssets = reapply
      ? assets
      : await localTask("readAssets", [...$("attachments").files]);
    const sheetIndex = Number($("sheet").value);
    const map = Object.fromEntries(
      Object.keys(fields).map((f) => [f, Number($("map-" + f).value)]),
    );
    const next = normalize(table, sheetIndex, map, nextAssets);
    if (!next.posts.length)
      throw Error(
        "⚠️ 이 파일에서 게시물을 한 건도 찾지 못했습니다. 제목 줄만 있는 파일이거나, 엑셀이라면 자료가 다른 시트에 있을 수 있습니다. 아래 설정에서 시트를 바꿔 보세요.",
      );
    const savedName = $("exportName").value;
    remoteUrls = new Map();
    installProject(next, nextAssets, false);
    if (reapply) $("exportName").value = savedName;
    setImportStatus("");
    const notes = mappingNotes(map, sheetIndex);
    if (table.encodingAuto && table.encoding !== "utf-8")
      notes.unshift(
        `CSV 글자 인코딩을 ${encodingLabel(table.encoding)}(으)로 자동 판별해 읽었습니다. 글자가 깨져 보이면 ‘열 연결·인코딩 고치기’에서 인코딩을 직접 선택하세요.`,
      );
    text("importNote", notes.join(" "));
    if ($("mappingDialog").open) $("mappingDialog").close();
  } catch (e) {
    announce(e);
    if ($("importOptions") && !project && table?.sheets.length > 1)
      $("importOptions").open = true;
  } finally {
    setRemoteBusy(false);
  }
}

$("openMapping").onclick = () => {
  if (busy || !table) return;
  placeImportControls(true);
  text("mappingStatus", "");
  $("mappingDialog").showModal();
};

$("importButton").onclick = executeLocalImport;

// ‘✨ 예시 자료로 1초 체험하기’ 버튼 (#loadSampleBtn)
const SAMPLE_PNG_BYTES = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAABLSURBVHhe7c6xCQAgDAVRR7H/pnbxEHCQ8JJv5s4c6Nba+wYICBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAgScGt7sB8W6N5nUAAAAASUVORK5CYII=",
  ),
  (c) => c.charCodeAt(0),
);

if ($("loadSampleBtn")) {
  $("loadSampleBtn").addEventListener("click", () => {
    if (busy) return;
    const sampleRows = [
      ["제목", "본문", "섹션", "작성자", "작성일", "원문 링크", "첨부", "id"],
      [
        "우리 학교 분리배출 캠페인 아이디어",
        "우유팩을 씻어서 말린 뒤 모아두는 전용 수거함을 급식실 앞에 설치하면 좋겠습니다.\n\n- 역할 분담: 환경 동아리\n- 준비물: 안내 포스터와 수거 바구니",
        "1모둠 · 학교 환경 지키기",
        "김하늘",
        "2026-10-18",
        "https://padlet.com/example/board-abcdefghijklmnop",
        "캠페인_포스터_예시.png\n활동계획서_1모둠.txt",
        "sample-1",
      ],
      [
        "교실 일회용품 줄이기 실천 기록",
        "일주일 동안 개인 물병(텀블러) 쓰기 챌린지를 진행했습니다.\n\n학급 전체 참여율이 92%로 높아졌고 쓰레기통이 훨씬 깨끗해졌습니다.",
        "1모둠 · 학교 환경 지키기",
        "이바다",
        "2026-10-19",
        "https://padlet.com/example/board-abcdefghijklmnop",
        "",
        "sample-2",
      ],
      [
        "우리 동네 공원 생태 탐사 보고서",
        "학교 옆 근린공원에서 관찰한 식물과 곤충 목록을 정리했습니다.\n\n단풍나무, 은행나무, 무당벌레, 참새를 관찰하고 특징을 기록했습니다.",
        "2모둠 · 우리 동네 생태 지도",
        "박초록",
        "2026-10-20",
        "https://padlet.com/example/board-abcdefghijklmnop",
        "생태탐사_관찰기록.txt",
        "sample-3",
      ],
    ];
    const sampleTable = {
      sourceFile: "5학년1반_환경수업_예시.csv",
      sheets: [{ name: "게시물", rows: sampleRows, links: {} }],
    };
    const sampleAssets = [
      {
        id: "F-0001",
        input: "예시첨부.zip",
        path: "캠페인_포스터_예시.png",
        name: "캠페인_포스터_예시.png",
        bytes: SAMPLE_PNG_BYTES,
      },
      {
        id: "F-0002",
        input: "예시첨부.zip",
        path: "활동계획서_1모둠.txt",
        name: "활동계획서_1모둠.txt",
        bytes: utf8(
          "[1모둠 활동계획서]\n1. 목표: 우유팩 재활용 수거함 운영\n2. 기간: 10월 3주~4주",
        ),
      },
      {
        id: "F-0003",
        input: "예시첨부.zip",
        path: "생태탐사_관찰기록.txt",
        name: "생태탐사_관찰기록.txt",
        bytes: utf8(
          "[2모둠 생태탐사 기록]\n관찰 장소: 학교 옆 근린공원\n관찰 생물: 단풍나무, 은행나무, 무당벌레",
        ),
      },
    ];
    table = sampleTable;
    $("sheet").replaceChildren(node("option", "게시물"));
    $("sheet").firstChild.value = 0;
    $("sheet").disabled = true;
    const map = mapping();
    const next = normalize(sampleTable, 0, map, sampleAssets);
    remoteUrls = new Map();
    if ($("exportName")) $("exportName").value = "5학년1반_환경수업_예시";
    installProject(next, sampleAssets, true);
  });
}

// 전체 원문 / 전체 정리본 원클릭 복사 버튼
if ($("quickCopyAll")) {
  $("quickCopyAll").addEventListener("click", () => {
    ensureDocs();
    copyTextWithFeedback(
      $("organized")?.textContent || "",
      $("quickCopyAll"),
      "📋 전체 글 한 번에 복사",
    );
  });
}
if ($("copyAllOriginal")) {
  $("copyAllOriginal").addEventListener("click", () => {
    ensureDocs();
    copyTextWithFeedback(
      $("original")?.textContent || "",
      $("copyAllOriginal"),
      "📋 전체 원문 복사",
    );
  });
}
if ($("copyAllOrganized")) {
  $("copyAllOrganized").addEventListener("click", () => {
    ensureDocs();
    copyTextWithFeedback(
      $("organized")?.textContent || "",
      $("copyAllOrganized"),
      "📋 전체 정리본 복사",
    );
  });
}

// Unified Drag & Drop Upload Box (#dropZone & #secondaryZone)
if ($("triggerDataFile")) {
  $("triggerDataFile").addEventListener("click", (e) => {
    e.stopPropagation();
    if (!busy && !$("dataFile").disabled) $("dataFile").click();
  });
}
if ($("triggerAttachments")) {
  $("triggerAttachments").addEventListener("click", (e) => {
    e.stopPropagation();
    if (!busy && !$("attachments").disabled) $("attachments").click();
  });
}

const secondaryZone = $("secondaryZone");
if (secondaryZone) {
  secondaryZone.addEventListener("click", (e) => {
    if (e.target === $("attachments") || e.target.closest("#triggerAttachments")) return;
    if (!busy && !$("attachments").disabled) $("attachments").click();
  });
  for (const evt of ["dragenter", "dragover"]) {
    secondaryZone.addEventListener(evt, (e) => {
      e.preventDefault();
      if (!busy) secondaryZone.classList.add("drag-over");
    });
  }
  for (const evt of ["dragleave", "drop"]) {
    secondaryZone.addEventListener(evt, (e) => {
      e.preventDefault();
      secondaryZone.classList.remove("drag-over");
    });
  }
  secondaryZone.addEventListener("drop", (e) => {
    if (busy || $("attachments").disabled) return;
    const dropped = [...(e.dataTransfer?.files || [])];
    if (!dropped.length) return;
    const dt = new DataTransfer();
    for (const f of dropped) dt.items.add(f);
    $("attachments").files = dt.files;
    $("attachments").onchange();
  });
}

const dropZone = $("dropZone");
if (dropZone) {
  dropZone.addEventListener("click", (e) => {
    if (e.target === $("dataFile") || e.target.closest("#triggerDataFile")) return;
    if (!busy && !$("dataFile").disabled) $("dataFile").click();
  });
  dropZone.addEventListener("keydown", (e) => {
    if (
      (e.key === "Enter" || e.key === " ") &&
      !busy &&
      !$("dataFile").disabled
    ) {
      e.preventDefault();
      $("dataFile").click();
    }
  });
  for (const evt of ["dragenter", "dragover"]) {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      if (!busy) dropZone.classList.add("drag-over");
    });
  }
  for (const evt of ["dragleave", "drop"]) {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.remove("drag-over");
    });
  }
  dropZone.addEventListener("drop", async (e) => {
    if (busy || $("dataFile").disabled) return;
    const dropped = [...(e.dataTransfer?.files || [])];
    if (!dropped.length) return;
    const dataCandidates = dropped.filter((f) =>
      /\.(csv|xlsx|json)$/i.test(f.name),
    );
    const attachCandidates = dropped.filter(
      (f) => !/\.(csv|xlsx|json)$/i.test(f.name),
    );
    if (dataCandidates.length) {
      const dt = new DataTransfer();
      dt.items.add(dataCandidates[0]);
      $("dataFile").files = dt.files;
    }
    if (attachCandidates.length) {
      const dt = new DataTransfer();
      for (const f of attachCandidates) dt.items.add(f);
      $("attachments").files = dt.files;
    }
    if ($("dataFile").files.length) {
      await $("dataFile").onchange();
      if (table && !$("importButton").disabled) {
        await executeLocalImport();
      }
    }
  });
}

// Dashboard Summary Card Click Quick Filters
for (const card of document.querySelectorAll(".metric-card")) {
  card.addEventListener("click", () => {
    if (!project) return;
    const mode = card.dataset.quickFilter || "all";
    quickFilter = mode;
    if (mode === "unresolved") {
      $("typeFilter").value = "unresolved";
    } else if ($("typeFilter").value === "unresolved") {
      $("typeFilter").value = "";
    }
    listLimit = LIST_PAGE;
    render();
  });
}

const narrowLayout = () => matchMedia("(max-width: 1024px)").matches;

// 정리본을 고치는 중에 다른 곳으로 넘어가면 입력이 사라지므로 한 번 묻는다.
function discardEditOk() {
  if (!editingPostId) return true;
  const ta = $("detail").querySelector(".organized-editor textarea");
  const p = project?.posts.find((x) => x.id === editingPostId);
  if (
    ta &&
    p &&
    ta.value !== (p.bodyOrganized || "") &&
    !window.confirm("고치던 내용을 적용하지 않고 넘어갈까요?")
  )
    return false;
  editingPostId = null;
  return true;
}

function closeDetail(restoreFocus) {
  if (restoreFocus && !discardEditOk()) return;
  const wasOpen = detailOpen;
  detailOpen = false;
  $("detail").classList.remove("open");
  document.body.classList.remove("detail-open");
  if (restoreFocus && wasOpen)
    [...$("posts").children]
      .find((item) => item.dataset.postId === active)
      ?.querySelector("button")
      ?.focus();
}

function encodingLabel(name) {
  return (
    {
      "euc-kr": "한국어 EUC-KR/CP949",
      "utf-16le": "UTF-16",
      "utf-16be": "UTF-16",
    }[name] || name.toUpperCase()
  );
}

// 목록 순서. 원본 순서가 아닌 것을 고르면 전체 글모음·섹션별/작성자별 글모음·복사·인쇄도 같은 순서를 따른다.
// 원문데이터.json과 게시물목록.csv는 항상 원본 순서다.
function orderedPosts(mode) {
  const list = [...project.posts];
  const text = (a, b) => {
    if (!a !== !b) return a ? -1 : 1; // 값이 없는 글은 뒤로
    return String(a || "").localeCompare(String(b || ""), "ko");
  };
  if (mode === "section") {
    const order = new Map(project.sections.map((s, i) => [s.id, i]));
    list.sort((a, b) => order.get(a.sectionId) - order.get(b.sectionId));
  } else if (mode === "author")
    list.sort((a, b) => text(a.authorOriginal, b.authorOriginal));
  else if (mode === "title")
    list.sort((a, b) => text(a.titleOriginal, b.titleOriginal));
  else if (mode === "date") {
    // 원문 날짜 문자열을 해석할 수 있을 때만 비교하고, 해석 못 하는 글은 원본 순서대로 뒤에 둔다.
    const time = (p) => {
      const t = Date.parse(p.createdAtOriginal || "");
      return Number.isNaN(t) ? Infinity : t;
    };
    list.sort((a, b) => {
      const x = time(a),
        y = time(b);
      return x === y ? 0 : x < y ? -1 : 1;
    });
  }
  return list;
}

function options() {
  const sortMode = $("sortOrder").value;
  return {
    author: $("showAuthor").checked,
    date: $("showDate").checked,
    anonymize: $("anonymizeAuthors").checked,
    comments: $("showComments").checked,
    order: sortMode ? orderedPosts(sortMode).map((p) => p.id) : null,
    orderLabel: sortMode
      ? $("sortOrder").selectedOptions[0].textContent.trim()
      : "",
  };
}

// 저장·복사·인쇄 문서에 나갈 작성자 표기. 가리기를 켜면 ‘작성자N’으로 바꾼다.
// 화면의 목록·배지는 검토를 위해 원래 이름을 그대로 보여 준다.
function shownAuthor(p) {
  if (!p.authorOriginal || !$("anonymizeAuthors").checked)
    return p.authorOriginal;
  return authorAliases(project).get(p.authorOriginal);
}

// 전체 다시 그리기. 체크 하나처럼 작은 변화는 아래의 부분 갱신 함수를 따로 부른다.
function render() {
  if (!project) return;
  renderSummary();
  renderList();
  renderDetail();
  markDocsDirty();
}

// 숫자 카드·제목·안내 문구. 목록과 문서는 건드리지 않는다.
function renderSummary() {
  const basis =
    project.coverage.basis === "api-response"
      ? "가져온 API 응답 기준"
      : "내보내기 파일 기준";
  text(
    "modeBadge",
    project.sourceMode === "api"
      ? "공식 API · 조건부"
      : project.sourceMode === "mixed"
        ? "혼합 처리"
        : "로컬 가져오기",
  );
  text(
    "coverage",
    project.coverage.warnings.join("\n") +
      (project.coverage.missingPostIds?.length
        ? "\n누락 게시물 ID: " + project.coverage.missingPostIds.join(", ")
        : ""),
  );
  const stats = summary(project, assets);
  text(
    "stats",
    `${basis} · 가져옴 ${stats.postsObserved} · 선택 ${stats.postsSelected} · 본문 ${stats.textProcessed} · 첨부 참조 ${stats.attachmentReferences} · 서로 다른 확보 파일 ${stats.uniqueAssets} · 링크만 ${stats.externalLinks} · 미확보 ${stats.unresolved}`,
  );

  // 상단 완료 배너 제목 업데이트
  text(
    "resultHeadline",
    isSampleMode
      ? `🎉 예시 게시물 ${stats.postsObserved}개와 첨부파일 ${stats.uniqueAssets}개가 준비되었습니다!`
      : stats.unresolved
        ? `총 ${stats.postsObserved}개의 게시물을 정리했습니다 · 첨부 ${stats.unresolved}개는 확인이 필요합니다`
        : `🎉 총 ${stats.postsObserved}개의 게시물이 깔끔하게 정리되었습니다!`,
  );
  text(
    "resultSubline",
    isSampleMode
      ? "[📦 ZIP 파일로 바로 다운로드]를 눌러 보거나 아래에서 글을 눌러 확인해 보세요. 끝내려면 리셋 버튼을 누르세요."
      : `저장할 게시물 ${stats.postsSelected}개 · 연결된 첨부파일 ${stats.uniqueAssets}개 · [📦 ZIP 파일로 바로 다운로드]로 저장하거나 글을 복사하세요.`,
  );
  // 열 연결을 고칠 수 있는 것은 파일에서 가져온 자료뿐이다.
  $("openMapping").hidden =
    !table || isSampleMode || project.sourceMode !== "local";
  // 좁은 화면에서는 숫자 카드와 겹치는 부제를 숨기되, 예시 체험의 안내는 남긴다.
  $("resultSubline").classList.toggle("sample-guide", isSampleMode);
  // 댓글 옵션은 댓글 열을 가져온 자료에서만 보인다. 기본은 제외다.
  $("showCommentsPill").hidden = !project.posts.some((p) => p.commentsPlain);

  // Update 4 Summary Dashboard Metric Cards
  text("metricTotal", String(stats.postsObserved));
  text("metricSelected", String(stats.postsSelected));
  text("metricAssets", String(stats.uniqueAssets));
  text("metricUnresolved", String(stats.unresolved));
  for (const card of document.querySelectorAll(".metric-card")) {
    const isUnresolvedFilter = $("typeFilter").value === "unresolved";
    const cardMode = card.dataset.quickFilter;
    const isActive = isUnresolvedFilter
      ? cardMode === "unresolved"
      : quickFilter === cardMode;
    card.classList.toggle("active", isActive);
  }

  text(
    "savePrivacyNote",
    $("anonymizeAuthors").checked
      ? "작성자 칸은 ‘작성자N’으로 바뀌어 저장됩니다. 제목·본문·댓글·첨부 파일 안에 적힌 이름은 그대로이니 공유 전에 직접 확인하세요."
      : "저장·복사·인쇄 문서에는 원문과 작성자 이름이 그대로 들어갑니다. 다른 사람과 공유하기 전에 내용을 확인하세요.",
  );

  const linkedIds = new Set(project.attachments.map((a) => a.assetId));
  const unlinkedList = assets
    .filter((f) => !linkedIds.has(f.id))
    .map((f) => f.path);
  text(
    "unlinked",
    unlinkedList.length
      ? `💡 아직 글에 연결되지 않은 추가 파일 ${unlinkedList.length}개(ZIP 저장 시 함께 보관됨): ` +
          unlinkedList.slice(0, 10).join(", ") +
          (unlinkedList.length > 10
            ? ` 외 ${unlinkedList.length - 10}개`
            : "")
      : "",
  );
}

// 글 목록. 검색·필터·정렬 결과 전체를 visiblePostIds에 담고, 화면에는 listLimit개까지만 그린다.
function renderList() {
  const list = $("posts");
  list.replaceChildren();
  visiblePostIds = [];
  const q = $("search").value.toLowerCase(),
    section = $("sectionFilter").value,
    type = $("typeFilter").value;
  const refsByPost = new Map();
  for (const a of project.attachments)
    for (const id of a.postIds) {
      if (!refsByPost.has(id)) refsByPost.set(id, []);
      refsByPost.get(id).push(a);
    }
  const sectionNames = new Map(project.sections.map((x) => [x.id, x.name]));

  const sortMode = $("sortOrder").value;
  const frag = document.createDocumentFragment();
  let lastGroup = null,
    shown = 0;
  for (const p of orderedPosts(sortMode)) {
    const refs = refsByPost.get(p.id) || [];
    const sectionName = sectionNames.get(p.sectionId) || "섹션 없음";
    const hasUnresolved = refs.some(
      (a) => !a.assetId && a.status !== "linked_only",
    );
    const hasResolvedAsset = refs.some((a) => !!a.assetId);

    if (
      (section && p.sectionId !== section) ||
      (q &&
        ![p.titleOriginal, p.bodyPlain, p.authorOriginal, sectionName]
          .map((x) => String(x || ""))
          .join("\n")
          .toLowerCase()
          .includes(q)) ||
      (type === "body" && !p.bodyOriginal) ||
      (type === "unresolved" && !hasUnresolved) ||
      (type &&
        !["body", "unresolved"].includes(type) &&
        !refs.some((a) => a.mediaKind === type)) ||
      (quickFilter === "selected" && !p.selected) ||
      (quickFilter === "assets" && !hasResolvedAsset)
    )
      continue;

    visiblePostIds.push(p.id);
    if (shown >= listLimit) continue;
    shown++;
    if (sortMode === "section" && lastGroup !== p.sectionId) {
      lastGroup = p.sectionId;
      const heading = node("h4", sectionName);
      heading.className = "post-group";
      frag.append(heading);
    }
    const card = node("div");
    card.className = "post" + (p.id === active ? " active" : "");
    card.dataset.postId = p.id;
    card.dataset.status = hasUnresolved
      ? "unresolved"
      : refs.length
        ? "resolved"
        : "text";

    const label = node("label"),
      c = node("input");
    c.type = "checkbox";
    c.checked = p.selected;
    c.onchange = () => {
      p.selected = c.checked;
      // 체크 하나에 목록 전체와 저장 문서를 다시 만들지 않는다. 숫자만 고치고 문서는 필요할 때 만든다.
      renderSummary();
      if (quickFilter === "selected") {
        renderList();
        [...$("posts").children]
          .find((item) => item.dataset.postId === p.id)
          ?.querySelector("input")
          ?.focus();
      }
      markDocsDirty();
    };
    const authorTag = p.authorOriginal ? ` · ✍️ ${p.authorOriginal}` : "";
    label.append(c, document.createTextNode(` 저장에 포함${authorTag}`));

    const b = node("button", p.titleOriginal || "[제목 없음]");
    b.type = "button";
    b.onclick = () => {
      if (active !== p.id && !discardEditOk()) return;
      active = p.id;
      for (const item of $("posts").children) item.classList.remove("active");
      card.classList.add("active");
      detailOpen = true;
      renderDetail();
      // 좁은 화면에서는 상세가 전체 화면으로 열리므로 닫기 버튼으로 포커스를 옮긴다.
      if (narrowLayout()) $("detail").querySelector(".detail-back")?.focus();
    };

    const attachStatus = hasUnresolved
      ? `⚠️ 첨부 확인 필요 (${refs.length}개)`
      : refs.length
        ? `📎 첨부 ${refs.length}개`
        : "📄 글만 있음";

    card.append(
      label,
      b,
      node("p", p.bodyPlain ? p.bodyPlain.slice(0, 90) : "[본문 없음]"),
      node("small", `${attachStatus} · ${sectionName}`),
    );
    frag.append(card);
  }
  list.append(frag);
  const total = project.posts.length,
    visible = visiblePostIds.length;
  if (visible > shown) {
    const more = node(
      "button",
      `다음 ${Math.min(LIST_PAGE, visible - shown)}개 더 보기 (남은 글 ${visible - shown}개)`,
    );
    more.type = "button";
    more.className = "secondary sm-btn list-more";
    more.onclick = () => {
      const firstNew = shown;
      listLimit += LIST_PAGE;
      renderList();
      $("posts").querySelectorAll(".post button")[firstNew]?.focus();
    };
    list.append(more);
  }
  text(
    "resultCount",
    (visible === total
      ? `게시물 ${total}개 모두 표시`
      : `게시물 ${total}개 중 ${visible}개 표시`) +
      (visible > shown ? ` · 화면에는 먼저 ${shown}개` : "") +
      (sortMode ? " · 전체 글모음·복사·인쇄도 이 순서" : ""),
  );
  if (!visible)
    list.append(
      node(
        "p",
        "조건에 맞는 게시물이 없습니다. 검색이나 필터를 변경하세요.",
      ),
    );
  const filtered = visible !== total;
  text("selectAll", filtered ? `보이는 ${visible}개 선택` : "전체 선택");
  text("selectNone", filtered ? `보이는 ${visible}개 해제` : "전체 해제");
}

// ‘모아보기’와 ZIP 미리보기는 열려 있을 때만 다시 만든다. 복사·저장은 누르는 순간에 새로 만든다.
function markDocsDirty() {
  docsDirty = true;
  if ($("organizeDrawer").open) refreshDocs();
  if ($("zipPreview").open) renderZipPreview();
  refreshRewritePrep();
}
function refreshDocs() {
  if (!project) return;
  const selected = orderedPosts($("sortOrder").value).filter(
    (x) => x.selected,
  );
  text(
    "original",
    selected.map((p) => `[${p.id}]\n${p.bodyOriginal}`).join("\n\n"),
  );
  const docs = documents(project, assets, options());
  text(
    "organized",
    new TextDecoder().decode(docs.get("02_줄글정리/전체_글모음.txt")),
  );
  docsDirty = false;
}
function ensureDocs() {
  if (docsDirty) refreshDocs();
}
$("organizeDrawer").addEventListener("toggle", () => {
  if ($("organizeDrawer").open) ensureDocs();
});

// 저장 전에 ZIP·폴더에 들어갈 파일을 보여 준다. 실제 저장과 같은 함수로 목록을 만든다.
function renderZipPreview(docs) {
  if (!project) return;
  const files = docs || documents(project, assets, options());
  finalize(project, assets, files, [], "zip");
  const folders = new Map();
  let bytes = 0;
  for (const [path, b] of files) {
    const top = path.split("/")[0];
    folders.set(top, (folders.get(top) || 0) + 1);
    bytes += b.length;
  }
  text(
    "zipPreviewSummary",
    `체크한 게시물 기준 · 파일 ${files.size}개 · 약 ${formatBytes(bytes)} (압축 전). 저장 전 예상 목록이며 실제 저장 결과는 저장 후 안내와 manifest에서 확인하세요.`,
  );
  $("zipPreviewFolders").replaceChildren(
    ...[...folders]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => node("li", `${name} · 파일 ${count}개`)),
  );
  const paths = [...files.keys()].sort();
  text(
    "zipPreviewList",
    paths.slice(0, 300).join("\n") +
      (paths.length > 300 ? `\n… 외 ${paths.length - 300}개` : ""),
  );
}
$("zipPreview").addEventListener("toggle", () => {
  if ($("zipPreview").open) renderZipPreview();
});

function getSafeImageMime(pathStr) {
  const lower = String(pathStr || "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  return null;
}

function renderDetail() {
  clearDetailBlobs();
  const p = project?.posts.find((x) => x.id === active);
  // 고치는 중에 화면이 다시 그려져도(필터·옵션 변경 등) 입력하던 글을 잃지 않게 한다.
  const draft =
    p && editingPostId === p.id
      ? $("detail").querySelector(".organized-editor textarea")?.value
      : undefined;
  $("detail").replaceChildren();
  $("detail").classList.toggle("open", detailOpen && !!p);
  document.body.classList.toggle("detail-open", detailOpen && !!p);
  if (!p) return;

  const back = node("button", "← 목록으로");
  back.type = "button";
  back.className = "secondary sm-btn detail-back";
  back.onclick = () => closeDetail(true);
  $("detail").append(back);

  const sectionName =
    project.sections.find((s) => s.id === p.sectionId)?.name || "섹션 없음";

  const headBar = node("div");
  headBar.className = "detail-head-bar";
  const badge = node(
    "span",
    `📂 ${sectionName}${p.authorOriginal ? " · ✍️ " + p.authorOriginal : ""}`,
  );
  badge.className = "detail-section-badge";

  // 화면에서는 댓글을 아래에 따로 보여 주므로 본문 칸에는 넣지 않는다. 복사에는 옵션대로 넣는다.
  const bodyText =
    detailViewMode === "organized"
      ? formatPostOrganized(p, false)
      : p.bodyPlain || "[본문 없음]";
  const editing = editingPostId === p.id && detailViewMode === "organized";

  const viewSwitch = node("div");
  viewSwitch.className = "detail-view-switch";
  const tabOrg = node("button", "✨ 깔끔한 정리본");
  tabOrg.type = "button";
  tabOrg.className =
    "view-pill" + (detailViewMode === "organized" ? " active" : "");
  tabOrg.dataset.view = "organized";
  tabOrg.setAttribute("aria-pressed", String(detailViewMode === "organized"));
  const tabOrig = node("button", "📄 원문 그대로");
  tabOrig.type = "button";
  tabOrig.className =
    "view-pill" + (detailViewMode === "original" ? " active" : "");
  tabOrig.dataset.view = "original";
  tabOrig.setAttribute("aria-pressed", String(detailViewMode === "original"));
  const copyBtn = node("button", "📋 이 글 복사");
  copyBtn.type = "button";
  copyBtn.className = "view-pill copy-pill";

  const switchView = (mode) => {
    if (mode !== detailViewMode && !discardEditOk()) return;
    detailViewMode = mode;
    renderDetail();
    // 다시 그린 뒤에도 방금 누른 보기 버튼에 포커스를 유지한다.
    $("detail").querySelector(`.view-pill[data-view="${mode}"]`)?.focus();
  };
  tabOrg.onclick = () => switchView("organized");
  tabOrig.onclick = () => switchView("original");
  copyBtn.onclick = () => {
    copyTextWithFeedback(
      detailViewMode === "organized" ? formatPostOrganized(p) : bodyText,
      copyBtn,
      "📋 이 글 복사",
    );
  };
  viewSwitch.append(tabOrg, tabOrig, copyBtn);
  if (detailViewMode === "organized" && !editing) {
    const editBtn = node("button", "✏️ 정리본 고치기");
    editBtn.type = "button";
    editBtn.className = "view-pill edit-pill";
    editBtn.onclick = () => {
      editingPostId = p.id;
      renderDetail();
      $("detail").querySelector(".organized-editor textarea")?.focus();
    };
    viewSwitch.append(editBtn);
  }
  headBar.append(badge, viewSwitch);

  const warnP = node("p", p.warnings.join("\n"));
  warnP.className = "detail-warnings";

  $("detail").append(headBar, node("h3", p.titleOriginal || "[제목 없음]"));
  if (p.organizedEdited && detailViewMode === "organized") {
    const edited = node(
      "p",
      "✏️ 직접 고친 정리본입니다. 원문은 ‘원문 그대로’에서 볼 수 있고 바뀌지 않았습니다.",
    );
    edited.className = "edited-note";
    $("detail").append(edited);
  }
  if (editing) {
    // 정리본 본문만 고친다. 제목·작성자·원문은 그대로 둔다.
    const box = node("div");
    box.className = "organized-editor";
    const ta = node("textarea");
    ta.value = draft ?? (p.bodyOrganized || "");
    ta.rows = 12;
    ta.setAttribute("aria-label", "정리본 본문 고치기");
    const help = node(
      "p",
      "여기서 고친 내용은 정리본·글모음·복사·인쇄에만 반영됩니다. 원문은 바뀌지 않으며 01_원문에 그대로 저장됩니다.",
    );
    help.className = "muted";
    const status = node("p");
    status.className = "attach-failure";
    status.setAttribute("aria-live", "polite");
    const actions = node("div");
    actions.className = "action-row";
    const apply = node("button", "고친 내용 적용");
    apply.type = "button";
    apply.className = "primary-btn sm-btn";
    apply.onclick = () => {
      const value = organize(ta.value);
      if (utf8(value).length > LIMITS.post) {
        status.textContent = "본문이 너무 깁니다(1MiB 초과). 줄여 주세요.";
        return;
      }
      p.bodyOrganized = value;
      p.organizedEdited = value !== organize(p.bodyPlain || "");
      editingPostId = null;
      renderDetail();
      markDocsDirty();
      $("detail").querySelector(".edit-pill")?.focus();
    };
    const cancel = node("button", "취소");
    cancel.type = "button";
    cancel.className = "secondary sm-btn";
    cancel.onclick = () => {
      editingPostId = null;
      renderDetail();
      $("detail").querySelector(".edit-pill")?.focus();
    };
    actions.append(apply, cancel);
    if (p.organizedEdited) {
      const revert = node("button", "처음 정리본으로 되돌리기");
      revert.type = "button";
      revert.className = "secondary sm-btn";
      revert.onclick = () => {
        p.bodyOrganized = organize(p.bodyPlain || "");
        p.organizedEdited = false;
        editingPostId = null;
        renderDetail();
        markDocsDirty();
        $("detail").querySelector(".edit-pill")?.focus();
      };
      actions.append(revert);
    }
    box.append(help, ta, status, actions);
    $("detail").append(box);
  } else $("detail").append(node("pre", bodyText));
  $("detail").append(warnP);

  if (p.commentsPlain) {
    const heading = node("h4", "💬 댓글");
    heading.className = "detail-attach-heading";
    const note = node(
      "p",
      "저장·복사·인쇄 문서에는 위의 ‘댓글’을 켰을 때만 들어갑니다.",
    );
    note.className = "muted";
    $("detail").append(heading, node("pre", p.commentsPlain), note);
  }

  if (safeUrl(p.sourceUrl)) {
    const a = node("a", "🔗 패들렛 원문 링크 열기");
    a.className = "detail-source-link";
    a.href = safeUrl(p.sourceUrl);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    $("detail").append(a);
  }

  const postAttachments = project.attachments.filter((x) =>
    x.postIds.includes(p.id),
  );
  if (postAttachments.length) {
    const attachHeading = node(
      "h4",
      `📎 첨부파일 (${postAttachments.length}개)`,
    );
    attachHeading.className = "detail-attach-heading";
    $("detail").append(attachHeading);
  }

  for (const a of postAttachments) {
    const d = node("div");
    d.className = "attachment";
    d.dataset.status = a.assetId
      ? "resolved"
      : a.status === "linked_only"
        ? "linked"
        : "unresolved";
    if (a.failure) {
      const failP = node("p", a.failure.message);
      failP.className = "attach-failure";
      d.append(failP);
    }

    if (a.assetId) {
      const matchedAsset = assets.find((f) => f.id === a.assetId);
      const imgMime =
        matchedAsset && getSafeImageMime(matchedAsset.path || matchedAsset.name);
      if (matchedAsset && imgMime && matchedAsset.bytes?.length) {
        const blobUrl = URL.createObjectURL(
          new Blob([matchedAsset.bytes], { type: imgMime }),
        );
        detailBlobUrls.push(blobUrl);
        const img = node("img");
        img.className = "attach-thumb";
        img.src = blobUrl;
        img.alt = `${matchedAsset.name || a.reference} 미리보기`;
        // 썸네일을 누르면 같은 로컬 이미지를 크게 본다. 원격 이미지는 불러오지 않는다.
        const zoom = node("button");
        zoom.type = "button";
        zoom.className = "attach-thumb-btn";
        zoom.setAttribute(
          "aria-label",
          `${matchedAsset.name || a.reference} 크게 보기`,
        );
        zoom.onclick = () => {
          $("imageDialogImg").src = blobUrl;
          $("imageDialogImg").alt = img.alt;
          text("imageDialogName", matchedAsset.name || a.reference);
          $("imageDialog").showModal();
        };
        zoom.append(img);
        d.append(zoom);
      }
    }

    const statusLabel = a.assetId
      ? `✅ 연결 완료: ${a.reference}`
      : a.status === "linked_only"
        ? `🔗 외부 링크: ${a.reference}`
        : `⚠️ 파일 확인 필요: ${a.reference}`;
    d.append(node("p", statusLabel));
    // 내보내기 파일에 첨부가 주소로 적혀 있으면 사용자가 눌러서 새 탭으로 열 수 있게 한다.
    // 앱이 그 주소로 요청을 보내지는 않는다. API로 받은 후보 주소는 여기서 링크로 만들지 않는다.
    const openUrl =
      !a.assetId && project.sourceMode === "local"
        ? safeUrl(a.sourceUrl || a.reference)
        : null;
    if (!a.assetId && a.status !== "linked_only") {
      const help = node(
        "p",
        (openUrl
          ? "원본 주소를 새 탭에서 열어 파일을 내려받은 뒤, 목록 위의 ‘📎 첨부파일 추가’로 올리면 파일 이름이 같을 때 자동으로 연결됩니다."
          : "목록 위의 ‘📎 첨부파일 추가’로 파일을 올리면 이름이 같을 때 자동으로 연결됩니다.") +
          (assets.length ? " 이미 올린 파일 중에서 아래 상자로 직접 고를 수도 있습니다." : ""),
      );
      help.className = "attach-help";
      d.append(help);
    }
    if (openUrl) {
      const link = node("a", "🔗 원본 주소 열기 (새 탭)");
      link.className = "detail-source-link";
      link.href = openUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      d.append(link);
    }

    if (a.assetId) {
      const unlink = node("button", "연결 해제 · 다른 파일로 바꾸기");
      unlink.type = "button";
      unlink.className = "secondary sm-btn unlink-btn";
      unlink.setAttribute("aria-label", `${a.reference} 연결 해제`);
      unlink.onclick = () => {
        // 파일 자체는 지우지 않는다. 미연결 파일 목록에 남아 다시 고를 수 있다.
        a.assetId = null;
        a.match = { status: "user_unlinked", evidence: "사용자 연결 해제" };
        a.bytesReceived = 0;
        a.status = "manual_required";
        render();
        $("detail")
          .querySelector(`select[data-attachment-id="${a.id}"]`)
          ?.focus();
      };
      d.append(unlink);
    }

    if (!a.assetId && assets.length > 0 && a.status !== "linked_only") {
      const select = node("select");
      select.setAttribute("aria-label", a.id + " 파일 수동 연결");
      select.dataset.attachmentId = a.id;
      const none = node("option", "연결할 첨부파일 직접 선택...");
      none.value = "";
      select.append(none);
      for (const f of assets) {
        const o = node("option", `${f.path} (${formatBytes(f.bytes.length)})`);
        o.value = f.id;
        select.append(o);
      }
      select.value = a.assetId || "";
      select.onchange = () => {
        a.assetId = select.value || null;
        a.match = {
          status: a.assetId ? "user_confirmed" : "unmatched",
          evidence: "사용자 수동 연결",
        };
        a.bytesReceived =
          assets.find((f) => f.id === a.assetId)?.bytes.length || 0;
        a.status = a.assetId ? "discovered" : "manual_required";
        if (a.assetId) a.failure = null;
        render();
      };
      d.append(select);
    }
    $("detail").append(d);
  }
}

for (const id of [
  "sectionFilter",
  "typeFilter",
  "sortOrder",
])
  $(id).oninput = () => {
    listLimit = LIST_PAGE;
    render();
  };
// 문서 표시 옵션은 목록 모양을 바꾸지 않으므로 안내 문구·상세·문서만 갱신한다.
for (const id of ["showAuthor", "showDate", "showComments", "anonymizeAuthors"])
  $(id).oninput = () => {
    renderSummary();
    renderDetail();
    markDocsDirty();
  };
// 검색은 글자마다 목록을 다시 만들지 않도록 잠깐 모았다가 한 번만 그린다.
$("search").oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    listLimit = LIST_PAGE;
    render();
  }, 150);
};

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && detailOpen && narrowLayout()) closeDetail(true);
});

// 인쇄 · PDF 저장: 체크한 글의 정리본을 인쇄 전용 문서로 만든 뒤 브라우저 인쇄 창을 연다.
// 원격 요청이나 파일 저장은 하지 않으며, PDF 저장 여부는 브라우저 인쇄 창에서 사용자가 정한다.
function buildPrintDoc() {
  const doc = $("printDoc");
  doc.replaceChildren();
  if (!project) return 0;
  const posts = orderedPosts($("sortOrder").value).filter((p) => p.selected);
  const opts = options();
  const basis =
    project.coverage.basis === "api-response"
      ? "가져온 API 응답 기준"
      : "내보내기 파일 기준";
  doc.append(
    node("h1", $("exportName").value.trim() || "패들렛 글 모음"),
    node("p", `${basis} · 게시물 ${posts.length}개`),
  );
  doc.lastChild.className = "print-basis";
  for (const p of posts) {
    const article = node("article");
    const sectionName =
      project.sections.find((s) => s.id === p.sectionId)?.name || "섹션 없음";
    const meta = [`섹션: ${sectionName}`];
    if (opts.author)
      meta.push(`작성자: ${shownAuthor(p) || "원본에 정보 없음"}`);
    if (opts.date)
      meta.push(`작성일: ${p.createdAtOriginal || "원본에 정보 없음"}`);
    const metaP = node("p", meta.join(" · "));
    metaP.className = "print-meta";
    const body = node("div", p.bodyOrganized || "[본문 없음]");
    body.className = "print-body";
    article.append(node("h2", p.titleOriginal || "[제목 없음]"), metaP, body);
    if (opts.comments && p.commentsPlain) {
      const comments = node("div", "댓글:\n" + p.commentsPlain);
      comments.className = "print-body print-comments";
      article.append(comments);
    }
    const names = project.attachments
      .filter((a) => a.postIds.includes(p.id))
      .map((a) => a.originalName || a.reference);
    if (names.length) {
      const attach = node("p", "첨부: " + names.join(", "));
      attach.className = "print-meta";
      article.append(attach);
    }
    doc.append(article);
  }
  return posts.length;
}
$("printDocBtn").onclick = () => {
  if (busy) return;
  try {
    checkSave();
    buildPrintDoc();
    text(
      "saveResult",
      "🖨️ 인쇄 창을 열었습니다. PDF로 남기려면 인쇄 창의 대상(프린터)에서 ‘PDF로 저장’을 고르세요. 실제 인쇄·저장 여부는 앱이 확인하지 못합니다.",
    );
    window.print();
  } catch (e) {
    text("saveResult", e.message);
  }
};
// 브라우저 메뉴(Ctrl+P)로 인쇄해도 같은 문서가 나오게 한다.
window.addEventListener("beforeprint", buildPrintDoc);
window.addEventListener("afterprint", () => $("printDoc").replaceChildren());

for (const [id, selected] of [
  ["selectAll", true],
  ["selectNone", false],
])
  $(id).onclick = () => {
    // 검색·필터 중에는 화면에 보이는 글만 바꾼다. 숨겨진 글의 선택은 유지한다.
    const visible = new Set(visiblePostIds);
    project?.posts.forEach((p) => {
      if (visible.has(p.id)) p.selected = selected;
    });
    render();
  };

function getExportBaseName() {
  const custom = $("exportName")?.value.trim();
  if (custom) {
    return safeName(custom) + "_패들렛정리";
  }
  return "패들렛정리_" + project.projectId;
}

function checkSave() {
  if (!project || !project.posts.some((p) => p.selected))
    throw Error("먼저 저장할 게시물을 하나 이상 체크해 주세요.");
}

$("saveZip").onclick = () => {
  if (busy) return;
  setRemoteBusy(true);
  try {
    checkSave();
    const files = documents(project, assets, options());
    const records = [...files].map(([path, b]) => ({
      path,
      bytes: b.length,
      status: "packed",
      integrity: "not-checked",
      hash: null,
    }));
    finalize(project, assets, files, records, "zip");
    const bytes = makeZip(files),
      url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
    const a = node("a");
    a.href = url;
    a.download = getExportBaseName() + ".zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    text(
      "saveResult",
      `✅ '${a.download}' 다운로드가 시작되었습니다. (포함된 파일 ${files.size}개) 다운로드 시작만 확인했으며 디스크 저장 여부는 브라우저 다운로드 목록에서 확인하세요.`,
    );
  } catch (e) {
    text("saveResult", e.message);
  } finally {
    setRemoteBusy(false);
  }
};

$("saveFolder").onclick = async () => {
  if (busy) return;
  setRemoteBusy(true);
  try {
    checkSave();
    const parent = await window.showDirectoryPicker({ mode: "readwrite" });
    text("saveResult", "⏳ 선택한 폴더 안에 새 정리 폴더를 만들고 있습니다…");
    const folderName = getExportBaseName() + "_" + Date.now();
    const result = await writeFolder(
      parent,
      folderName,
      documents(project, assets, options()),
      project,
      assets,
    );
    text(
      "saveResult",
      `✅ '${parent.name}/${result.name}' 폴더에 파일 ${result.records.filter((r) => r.status === "saved").length}개를 저장했습니다!`,
    );
  } catch (e) {
    text(
      "saveResult",
      e.name === "AbortError"
        ? "폴더 선택이 취소되었습니다. 다시 선택하거나 위의 [📦 ZIP 파일로 바로 다운로드]를 눌러주세요."
        : e.message,
    );
  } finally {
    setRemoteBusy(false);
  }
};

window.addEventListener("beforeunload", (e) => {
  if (project && !isSampleMode) {
    e.preventDefault();
    e.returnValue = "";
  }
});

$("imageDialog").addEventListener("close", () => {
  $("imageDialogImg").removeAttribute("src");
});

initRewritePrep({
  getProject: () => project,
  isBusy: () => busy,
  exportName: () => $("exportName").value.trim(),
});
