// 가져오기: 게시물 파일 읽기, 열 연결, 첨부 추가, 이어하기 파일 되살리기, 끌어다 놓기.
import { warmWorker, localTask, cancelLocal } from "./worker-client.js?v=2026.12.18-8";
import {
  fields,
  suggest,
  normalize,
  relinkUnresolved,
  unusedColumns,
  applyWork,
  restoreLinks,
} from "./local-import.js?v=2026.12.18-8";
import { summary } from "./export.js?v=2026.12.18-8";
import { friendly } from "./security.js?v=2026.12.18-8";
import { LIMITS } from "./config.js?v=2026.12.18-8";
import { S } from "./ui-state.js?v=2026.12.18-8";
import { $, text, node } from "./ui-dom.js?v=2026.12.18-8";
import { installProject, setBusy, placeImportControls } from "./ui-project.js?v=2026.12.18-8";
import { render } from "./ui-list.js?v=2026.12.18-8";
import { applyBook } from "./ui-book.js?v=2026.12.18-8";
import { applyFolio } from "./ui-folio.js?v=2026.12.18-8";
import { importBoards } from "./ui-boards.js?v=2026.12.18-8";
import { restoreBoards } from "./boards.js?v=2026.12.18-8";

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
          : " · 미연결 첨부 없음"),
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

function scheduleAutoImport() {
  clearTimeout(autoImportTimer);
  autoImportTimer = setTimeout(() => {
    autoImportTimer = null;
    if (!S.busy && S.table && !$("importButton").disabled) {
      const bodySelect = $("map-body");
      if (!bodySelect || Number(bodySelect.value) !== -1) {
        executeLocalImport();
      }
    }
  }, 150);
}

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
  try {
    const next = await localTask("readTable", file, $("encoding").value);
    S.table = next;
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
    S.table = null;
    $("importButton").disabled = true;
    announce(e);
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
  )
    return;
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
    installProject(next, nextAssets, false);
    if (reapply) $("exportName").value = savedName;
    setImportStatus("");
    if (resumed) {
      resumeWork(S.table.work, resumed);
      if ($("mappingDialog").open) $("mappingDialog").close();
      return;
    }
    const notes = mappingNotes(map, sheetIndex);
    if (S.table.encodingAuto && S.table.encoding !== "utf-8")
      notes.unshift(
        `CSV 글자 인코딩을 ${encodingLabel(S.table.encoding)}(으)로 자동 판별해 읽었습니다. 글자가 깨져 보이면 ‘열 연결·인코딩 고치기’에서 인코딩을 직접 선택하세요.`,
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
  render();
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
      if (S.table && !$("importButton").disabled) {
        await executeLocalImport();
      }
    }
  });
}
