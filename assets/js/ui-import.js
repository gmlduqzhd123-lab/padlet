// 가져오기: 게시물 파일 읽기, 열 연결, 첨부 추가, 이어하기 파일 되살리기, 끌어다 놓기.
import { warmWorker, localTask, cancelLocal } from "./worker-client.js?v=2026.12.18-9";
import {
  fields,
  suggest,
  normalize,
  relinkUnresolved,
  unusedColumns,
  applyWork,
  restoreLinks,
} from "./local-import.js?v=2026.12.18-9";
import { summary } from "./export.js?v=2026.12.18-9";
import { friendly } from "./security.js?v=2026.12.18-9";
import { LIMITS } from "./config.js?v=2026.12.18-9";
import { S } from "./ui-state.js?v=2026.12.18-9";
import { $, text, node } from "./ui-dom.js?v=2026.12.18-9";
import { installProject, setBusy, placeImportControls } from "./ui-project.js?v=2026.12.18-9";
import { render } from "./ui-list.js?v=2026.12.18-9";
import { applyBook } from "./ui-book.js?v=2026.12.18-9";
import { applyFolio } from "./ui-folio.js?v=2026.12.18-9";
import { importBoards } from "./ui-boards.js?v=2026.12.18-9";
import { restoreBoards } from "./boards.js?v=2026.12.18-9";

let autoImportTimer = null;
export function cancelAutoImport() {
  clearTimeout(autoImportTimer);
  autoImportTimer = null;
}

// 파일 읽기 Worker는 처음 파일을 읽을 때 시작한다. 올리려는 낌새가 보이면 미리 시작해 기다림을 줄인다.
for (const id of ["dropZone", "secondaryZone"])
  for (const evt of ["pointerenter", "focusin", "dragenter", "touchstart"])
    $(id).addEventListener(evt, warmWorker, { once: true, passive: true });

// 가져오기 안내는 시작 화면과 ‘열 연결 고치기’ 대화상자 양쪽에 같이 보여 준다.
function setImportStatus(message) {
  text("importStatus", message);
  text("mappingStatus", message);
}
// 화면에 보여 줄 오류 문구. 영어로 된 브라우저 오류는 쉬운 안내로 감싼다.
const READ_FAIL =
  "파일을 읽지 못했습니다. 파일이 손상되지 않았는지 확인하고 다시 올려 주세요.";
function announce(e) {
  setImportStatus(friendly(e, READ_FAIL));
}
// 첨부 ZIP 안의 파일 이름을 EUC-KR로 읽었으면 CSV 인코딩처럼 화면에 알린다.
function zipNameNote(files) {
  const count = files.filter((f) => f.nameEncoding === "euc-kr").length;
  return count
    ? `첨부 ZIP 안의 파일 이름 ${count}개를 한국어 EUC-KR/CP949로 읽었습니다. 이름이 깨져 보이면 압축을 다시 만들어 올려 주세요.`
    : "";
}

async function addLocalAssets() {
  if (S.busy) return;
  if (!S.project) {
    text("attachAddStatus", "먼저 게시물을 가져오세요.");
    return;
  }
  const picked = [...$("supplementalFiles").files];
  if (!picked.length) {
    // 파일이 아직 없으면 버튼 한 번으로 파일 선택 창을 연다.
    $("supplementalFiles").click();
    return;
  }
  setBusy(true);
  try {
    const added = await localTask("readAssets", picked);
    if (
      S.assets.reduce((n, f) => n + f.bytes.length, 0) +
        added.reduce((n, f) => n + f.bytes.length, 0) >
      LIMITS.expanded
    )
      throw Error(
        "올린 첨부파일 전체가 500MB를 넘습니다. 이번에 고른 파일은 추가하지 않았습니다. 꼭 필요한 파일만 골라 다시 올려 주세요.",
      );
    for (const file of added) {
      file.id = "F-local-" + crypto.randomUUID();
      S.assets.push(file);
    }
    // 이어하기 파일에 적힌 연결을 먼저 되살리고, 남은 미연결 첨부를 새로 올린 파일 이름과 다시 대조한다.
    const restored = restoreLinks(S.project, S.assets, S.workHints);
    const result = relinkUnresolved(S.project, S.assets);
    render();
    const left = summary(S.project, S.assets).unresolved;
    text(
      "attachAddStatus",
      `첨부파일 ${added.length}개 추가 · ` +
        (restored ? `이어하기 파일의 연결 ${restored}개 되살림 · ` : "") +
        `자동 연결 ${result.linked}개` +
        (result.ambiguous
          ? ` · 같은 이름이 여러 개라 직접 골라야 하는 첨부 ${result.ambiguous}개`
          : "") +
        (left
          ? ` · 아직 미연결 ${left}개 (‘미연결 첨부’ 카드를 눌러 글에서 직접 연결하세요)`
          : " · 미연결 첨부 없음") +
        (zipNameNote(added) ? ` · ${zipNameNote(added)}` : ""),
    );
  } catch (error) {
    text("attachAddStatus", friendly(error, READ_FAIL));
  } finally {
    $("supplementalFiles").value = "";
    setBusy(false);
  }
}
$("addLocalAssets").onclick = addLocalAssets;
$("supplementalFiles").onchange = () => {
  if ($("supplementalFiles").files.length) addLocalAssets();
};

$("cancelLocal").onclick = () => {
  if (!S.busy) return;
  cancelLocal();
};

export function mapping() {
  const sheet = S.table.sheets[Number($("sheet").value)];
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

// 파일을 고르거나 끌어다 놓았을 때 바로 정리해도 되는지. 본문 열을 찾지 못했으면 열을 고르는 단계에 머문다.
// 파일 선택과 끌어다 놓기가 같은 조건을 쓴다.
function readyToAutoImport() {
  if (S.busy || !S.table || $("importButton").disabled) return false;
  const bodySelect = $("map-body");
  return !bodySelect || Number(bodySelect.value) !== -1;
}
function scheduleAutoImport() {
  clearTimeout(autoImportTimer);
  autoImportTimer = setTimeout(() => {
    autoImportTimer = null;
    if (readyToAutoImport()) executeLocalImport();
  }, 150);
}

// 마지막으로 읽기에 성공한 인코딩 선택. 다시 읽기에 실패하면 이 값으로 되돌린다.
let goodEncoding = "auto";

$("dataFile").onchange = async () => {
  if (S.busy) return;
  clearTimeout(autoImportTimer);
  const file = $("dataFile").files[0];
  if (!file) {
    text("dataFileLabel", "엑셀 · CSV 파일 찾아보기");
    return;
  }
  // 게시물 파일을 여러 개 고르면 보드마다 읽어 한 자료로 잇는다(여러 보드 합치기).
  if ($("dataFile").files.length > 1) {
    text("dataFileLabel", `선택됨: 게시물 파일 ${$("dataFile").files.length}개`);
    await importBoards([...$("dataFile").files]);
    return;
  }
  text("dataFileLabel", `선택됨: ${file.name}`);
  setBusy(true);
  // 읽는 동안에도 멈춘 것처럼 보이지 않게 먼저 알린다(큰 파일은 몇 초 넘게 걸린다).
  setImportStatus(`⏳ '${file.name}' 파일을 읽고 있습니다... 큰 파일은 시간이 조금 걸립니다.`);
  try {
    const next = await localTask("readTable", file, $("encoding").value);
    S.table = next;
    goodEncoding = $("encoding").value;
    $("sheet").replaceChildren();
    S.table.sheets.forEach((s, i) => {
      const o = node("option", s.name);
      o.value = i;
      $("sheet").append(o);
    });
    $("sheet").disabled = S.table.sheets.length < 2;
    const map = mapping();
    // 결과 화면에서 인코딩만 바꿔 다시 읽을 때는 사용자가 정한 저장 이름을 건드리지 않는다.
    if ($("exportName") && !S.project) {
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
    if (S.project && S.table) {
      // 결과 화면에서 인코딩만 바꿔 다시 읽다 실패했다. 이미 정리한 자료와 표는 그대로 두고 선택만 되돌린다.
      const changed = $("encoding").value !== goodEncoding;
      $("encoding").value = goodEncoding;
      setImportStatus(
        friendly(e, READ_FAIL) +
          (changed ? " 인코딩 선택을 이전 값으로 되돌렸습니다." : "") +
          // 사용자가 멈춘 경우의 안내에는 이미 ‘기존 자료는 그대로’라는 말이 들어 있다.
          (e?.stopped ? "" : " 지금 화면의 자료는 그대로입니다."),
      );
    } else {
      S.table = null;
      $("importButton").disabled = true;
      announce(e);
    }
  } finally {
    setBusy(false);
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
  if (S.table && !S.busy) {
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
    S.project.posts.some((p) => !p.selected || p.organizedEdited) ||
    S.project.attachments.some((a) =>
      ["user_confirmed", "user_unlinked"].includes(a.match?.status),
    )
  );
}

// 못 찾은 정보와 쓰지 않은 열을 알려, 자료가 말없이 빠지지 않게 한다.
function mappingNotes(map, sheetIndex) {
  const headers = S.table.sheets[sheetIndex].rows[0] || [];
  const missing = ["title", "body", "section", "author", "date", "attachment"]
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
  if (S.busy) return;
  if (!S.table) return;
  // 결과 화면에서 열 연결을 다시 적용할 때: 올려 둔 첨부파일은 그대로 쓰고, 손으로 해 둔 작업이 있으면 먼저 묻는다.
  const reapply =
    !!S.project &&
    !S.isSampleMode &&
    document.body.classList.contains("has-project");
  if (
    reapply &&
    hasUserWork() &&
    !window.confirm(
      "열 연결을 다시 적용하면 체크 해제, 수동 첨부 연결, 직접 고친 글이 처음 상태로 돌아갑니다. 계속할까요?",
    )
  ) {
    // ‘정리하고 있습니다’ 안내가 남아 있지 않게 한다. 아무것도 바꾸지 않았다.
    setImportStatus("다시 적용하지 않았습니다. 지금 화면의 자료는 그대로입니다.");
    return;
  }
  setBusy(true);
  try {
    const nextAssets = reapply
      ? S.assets
      : await localTask("readAssets", [...$("attachments").files]);
    const sheetIndex = Number($("sheet").value);
    const map = Object.fromEntries(
      Object.keys(fields).map((f) => [f, Number($("map-" + f).value)]),
    );
    const next = normalize(S.table, sheetIndex, map, nextAssets);
    // 이어하기 파일이면 선택·원문 위치·첨부 연결 상태를 그 위에 되살린다.
    const resumed = S.table.work ? applyWork(next, S.table.work, nextAssets) : null;
    // 여러 보드를 합쳐 저장한 파일이면 보드 기록(어느 글이 어느 보드인지)을 되살린다.
    restoreBoards(next, S.table.boards);
    if (!next.posts.length)
      throw Error(
        "⚠️ 이 파일에서 게시물을 한 건도 찾지 못했습니다. 제목 줄만 있는 파일이거나, 엑셀이라면 자료가 다른 시트에 있을 수 있습니다. 아래 설정에서 시트를 바꿔 보세요.",
      );
    const savedName = $("exportName").value;
    // 다시 적용할 때는 저장 이름처럼 표시 옵션(이름 가리기·순서·댓글 포함)도 그대로 둔다.
    // installProject는 새 자료에 맞춰 이 값들을 기본으로 되돌리므로 미리 적어 두었다가 되살린다.
    const kept = reapply
      ? {
          anonymize: $("anonymizeAuthors").checked,
          comments: $("showComments").checked,
          sort: $("sortOrder").value,
        }
      : null;
    installProject(next, nextAssets, false);
    let droppedComments = false;
    if (kept) {
      $("exportName").value = savedName;
      $("anonymizeAuthors").checked = kept.anonymize;
      $("sortOrder").value = kept.sort;
      // 댓글 열이 없어졌으면 ‘댓글 포함’은 켤 수 없다. 꺼졌다는 것을 아래 안내에 적는다.
      const hasComments = next.posts.some((p) => p.commentsPlain);
      $("showComments").checked = kept.comments && hasComments;
      droppedComments = kept.comments && !hasComments;
      renderAgain();
    }
    setImportStatus("");
    if (resumed) {
      resumeWork(S.table.work, resumed);
      // 이어하기 파일과 함께 올린 첨부 ZIP의 이름을 EUC-KR로 읽었으면 여기서도 알린다.
      const zipNote = zipNameNote(nextAssets);
      if (zipNote) text("importNote", `${$("importNote").textContent} ${zipNote}`);
      if ($("mappingDialog").open) $("mappingDialog").close();
      return;
    }
    const notes = mappingNotes(map, sheetIndex);
    if (S.table.encodingAuto && S.table.encoding !== "utf-8")
      notes.unshift(
        `CSV 글자 인코딩을 ${encodingLabel(S.table.encoding)}(으)로 자동 판별해 읽었습니다. 글자가 깨져 보이면 ‘열 연결·인코딩 고치기’에서 인코딩을 직접 선택하세요.`,
      );
    const zipNote = zipNameNote(nextAssets);
    if (zipNote) notes.unshift(zipNote);
    if (kept)
      notes.unshift(
        droppedComments
          ? "열 설정을 다시 적용했습니다. 이름 가리기와 순서는 그대로 두었고, 댓글 열이 없어져 ‘댓글 포함’은 껐습니다."
          : "열 설정을 다시 적용했습니다. 이름 가리기·순서·댓글 포함 같은 표시 옵션은 그대로 두었습니다.",
      );
    text("importNote", notes.join(" "));
    // 안내가 ‘열 연결·인코딩 고치기’를 가리키므로 그 버튼이 든 옵션 메뉴를 펼쳐 둔다.
    if (notes.length) $("saveOptions").open = true;
    if ($("mappingDialog").open) $("mappingDialog").close();
  } catch (e) {
    announce(e);
    if ($("importOptions") && !S.project && S.table?.sheets.length > 1)
      $("importOptions").open = true;
  } finally {
    setBusy(false);
  }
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

// installProject 바로 뒤에 옵션을 되살리고 한 번 더 그릴 때 쓴다.
// installProject가 방금 그린 상세의 첨부 미리 보기는 아직 불러오기 전이다. 다시 그리면 그 임시 주소가 풀리므로,
// 풀린 주소를 불러오려다 오류가 나지 않게 그림에서 주소를 먼저 떼어 둔다(새로 그린 상세가 새 주소로 다시 보여 준다).
function renderAgain() {
  for (const img of $("detail").querySelectorAll("img")) img.removeAttribute("src");
  render();
}

// 이어하기 파일을 연 뒤: 표시 옵션·순서·저장 이름을 되살리고 무엇이 돌아왔는지 알려 준다.
function resumeWork(work, resumed) {
  S.workHints = resumed.hints;
  S.workAssets = work.assets;
  $("showAuthor").checked = work.options.author;
  $("showDate").checked = work.options.date;
  $("anonymizeAuthors").checked = work.options.anonymize;
  $("showComments").checked =
    work.options.comments && S.project.posts.some((p) => p.commentsPlain);
  $("sortOrder").value = work.options.sort;
  if (work.exportName) $("exportName").value = work.exportName;
  applyBook(work.book);
  applyFolio(work.folio);
  renderAgain();
  const when = work.savedAt
    ? ` (${new Date(work.savedAt).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" })} 저장)`
    : "";
  const waiting = S.workHints.size;
  const edited = S.project.posts.filter((p) => p.organizedEdited).length;
  text(
    "importNote",
    `💾 작업 이어하기 파일을 열었습니다${when}. 게시물 ${S.project.posts.length}개의 선택(${S.project.posts.filter((p) => p.selected).length}개 체크)` +
      (edited ? `, 직접 고친 글 ${edited}건` : "") +
      ", 표시 옵션을 되살렸습니다. " +
      (work.assets.length
        ? S.assets.length
          ? `함께 올린 첨부파일로 연결 ${resumed.restored}개를 되살렸습니다.` +
            (waiting ? ` 아직 파일을 찾지 못한 연결 ${waiting}개는 ‘📎 첨부파일 추가’로 같은 파일을 올리면 되살아납니다.` : "")
          : `첨부파일은 이 파일에 들어 있지 않습니다. ‘📎 첨부파일 추가’로 저장할 때 쓰던 첨부 ZIP·파일(${work.assets.length}개)을 다시 올리면 연결이 되살아납니다.`
        : "") +
      " 재창작 준비의 검토 내용은 이어지지 않으니 필요하면 다시 검토해 주세요.",
  );
}

$("openMapping").onclick = () => {
  if (S.busy || !S.table) return;
  placeImportControls(true);
  text("mappingStatus", "");
  $("mappingDialog").showModal();
};

$("importButton").onclick = executeLocalImport;

// Unified Drag & Drop Upload Box (#dropZone & #secondaryZone)
if ($("triggerDataFile")) {
  $("triggerDataFile").addEventListener("click", (e) => {
    e.stopPropagation();
    if (!S.busy && !$("dataFile").disabled) $("dataFile").click();
  });
}
if ($("triggerAttachments")) {
  $("triggerAttachments").addEventListener("click", (e) => {
    e.stopPropagation();
    if (!S.busy && !$("attachments").disabled) $("attachments").click();
  });
}

const secondaryZone = $("secondaryZone");
if (secondaryZone) {
  secondaryZone.addEventListener("click", (e) => {
    if (e.target === $("attachments") || e.target.closest("#triggerAttachments")) return;
    if (!S.busy && !$("attachments").disabled) $("attachments").click();
  });
  for (const evt of ["dragenter", "dragover"]) {
    secondaryZone.addEventListener(evt, (e) => {
      e.preventDefault();
      if (!S.busy) secondaryZone.classList.add("drag-over");
    });
  }
  for (const evt of ["dragleave", "drop"]) {
    secondaryZone.addEventListener(evt, (e) => {
      e.preventDefault();
      secondaryZone.classList.remove("drag-over");
    });
  }
  secondaryZone.addEventListener("drop", (e) => {
    if (S.busy || $("attachments").disabled) return;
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
    if (!S.busy && !$("dataFile").disabled) $("dataFile").click();
  });
  dropZone.addEventListener("keydown", (e) => {
    if (
      (e.key === "Enter" || e.key === " ") &&
      !S.busy &&
      !$("dataFile").disabled
    ) {
      e.preventDefault();
      $("dataFile").click();
    }
  });
  for (const evt of ["dragenter", "dragover"]) {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      if (!S.busy) dropZone.classList.add("drag-over");
    });
  }
  for (const evt of ["dragleave", "drop"]) {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.remove("drag-over");
    });
  }
  dropZone.addEventListener("drop", async (e) => {
    if (S.busy || $("dataFile").disabled) return;
    const dropped = [...(e.dataTransfer?.files || [])];
    if (!dropped.length) return;
    const dataCandidates = dropped.filter((f) =>
      /\.(csv|xlsx|json)$/i.test(f.name),
    );
    const attachCandidates = dropped.filter(
      (f) => !/\.(csv|xlsx|json)$/i.test(f.name),
    );
    if (dataCandidates.length) {
      // 게시물 파일을 여러 개 놓으면 모두 받아 여러 보드로 합친다.
      const dt = new DataTransfer();
      for (const f of dataCandidates) dt.items.add(f);
      $("dataFile").files = dt.files;
    }
    if (attachCandidates.length) {
      const dt = new DataTransfer();
      for (const f of attachCandidates) dt.items.add(f);
      $("attachments").files = dt.files;
    }
    if ($("dataFile").files.length) {
      await $("dataFile").onchange();
      // 파일 선택과 같은 규칙: 본문 열을 찾지 못했으면 가져오지 않고 열을 고르는 단계에 머문다.
      if (readyToAutoImport()) await executeLocalImport();
    }
  });
}
