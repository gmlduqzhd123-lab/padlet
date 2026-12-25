// 저장: ZIP(큰 자료는 나눠 받기), 작업 이어하기 파일, 폴더에 직접 저장, 인쇄 · PDF. 워드 저장은 ui-word가 맡는다.
import {
  documents,
  finalize,
  makeZip,
  writeFolder,
  totalBytes,
  splitPlan,
  makePartZip,
  workFile,
} from "./export.js?v=2026.12.24";
import { safeName, friendly, sizeLabel } from "./security.js?v=2026.12.24";
import { LIMITS } from "./config.js?v=2026.12.24";
import { S } from "./ui-state.js?v=2026.12.24";
import { $, text, node, download } from "./ui-dom.js?v=2026.12.24";
import {
  orderedPosts,
  options,
  shownAuthor,
  getExportBaseName,
  checkSave,
} from "./ui-view.js?v=2026.12.24";
import { setBusy } from "./ui-project.js?v=2026.12.24";
import { bookState } from "./ui-book.js?v=2026.12.24";
import { folioState } from "./ui-folio.js?v=2026.12.24";
import { attachmentName } from "./ui-print.js?v=2026.12.24";

const SAVE_FAIL =
  "저장하지 못했습니다. 화면의 자료는 그대로이니 다시 시도해 주세요. 계속되면 다른 저장 방법을 써 보세요.";
// 안내문에서 가리키는 ZIP 받기 버튼의 이름(index.html의 #saveZip과 같아야 한다).
const ZIP_BUTTON = "[📦 ZIP 파일로 받기]";
// 나눠 받기 화면이 붙들고 있는 저장 목록(조각을 다 받을 때까지 같은 내용으로 만든다).
let splitState = null;

// 인쇄 · PDF 저장: 체크한 글의 정리본을 인쇄 전용 문서로 만든 뒤 브라우저 인쇄 창을 연다.
// 원격 요청이나 파일 저장은 하지 않으며, PDF 저장 여부는 브라우저 인쇄 창에서 사용자가 정한다.
// 글모음의 뼈대. 인쇄 문서와 워드 문서(ui-word)가 같은 내용을 쓴다.
// 돌려주는 값: { title, basis, pieces:[{ title, meta, body, comments, attach }] }
export function printModel() {
  const posts = orderedPosts($("sortOrder").value).filter((p) => p.selected);
  const opts = options();
  // 글마다 섹션·첨부 목록 전체를 다시 훑지 않도록 한 번만 색인해 둔다(결과는 같다).
  const sectionNames = new Map();
  for (const s of S.project.sections)
    if (!sectionNames.has(s.id)) sectionNames.set(s.id, s.name);
  // 첨부 이름은 문집·학생별 포트폴리오와 같은 규칙(ui-print의 attachmentName)으로 적는다:
  // 올린 파일이 있으면 그 파일의 이름, 없고 참조가 주소이면 읽을 수 있게 푼 이름.
  const byId = new Map(S.assets.map((f) => [f.id, f]));
  const attachNames = new Map();
  for (const a of S.project.attachments) {
    const name = attachmentName(a, a.assetId ? byId.get(a.assetId) : null);
    for (const id of new Set(a.postIds)) {
      if (!attachNames.has(id)) attachNames.set(id, []);
      attachNames.get(id).push(name);
    }
  }
  return {
    title: $("exportName").value.trim() || "패들렛 글 모음",
    basis: `내보내기 파일 기준 · 게시물 ${posts.length}개`,
    pieces: posts.map((p) => {
      const sectionName = sectionNames.get(p.sectionId) || "섹션 없음";
      const meta = [`섹션: ${sectionName}`];
      if (opts.author)
        meta.push(`작성자: ${shownAuthor(p) || "원본에 정보 없음"}`);
      if (opts.date)
        meta.push(`작성일: ${p.createdAtOriginal || "원본에 정보 없음"}`);
      const names = attachNames.get(p.id) || [];
      return {
        title: p.titleOriginal || "[제목 없음]",
        meta: meta.join(" · "),
        body: p.bodyOrganized || "[본문 없음]",
        comments: opts.comments && p.commentsPlain ? "댓글:\n" + p.commentsPlain : "",
        attach: names.length ? "첨부: " + names.join(", ") : "",
      };
    }),
  };
}
function buildPrintDoc() {
  const doc = $("printDoc");
  doc.replaceChildren();
  doc.className = "print-doc";
  S.printMode = null;
  if (!S.project) return 0;
  const model = printModel();
  doc.append(node("h1", model.title), node("p", model.basis));
  doc.lastChild.className = "print-basis";
  for (const p of model.pieces) {
    const article = node("article");
    const metaP = node("p", p.meta);
    metaP.className = "print-meta";
    const body = node("div", p.body);
    body.className = "print-body";
    article.append(node("h2", p.title), metaP, body);
    if (p.comments) {
      const comments = node("div", p.comments);
      comments.className = "print-body print-comments";
      article.append(comments);
    }
    if (p.attach) {
      const attach = node("p", p.attach);
      attach.className = "print-meta";
      article.append(attach);
    }
    doc.append(article);
  }
  return model.pieces.length;
}
$("printDocBtn").onclick = () => {
  if (S.busy) return;
  try {
    checkSave();
    buildPrintDoc();
    text(
      "saveResult",
      "🖨️ 인쇄 창을 열었습니다. PDF로 남기려면 인쇄 창의 대상(프린터)에서 ‘PDF로 저장’을 고르세요. 실제 인쇄·저장 여부는 앱이 확인하지 못합니다.",
    );
    window.print();
  } catch (e) {
    text(
      "saveResult",
      friendly(e, "인쇄 문서를 만들지 못했습니다. 다시 시도해 주세요."),
    );
  }
};
// 브라우저 메뉴(Ctrl+P)로 인쇄해도 같은 문서가 나오게 한다.
// 문집·포트폴리오(ui-print)가 문서를 만들어 둔 경우에는 그 문서를 그대로 둔다.
window.addEventListener("beforeprint", () => {
  if (!S.printMode) buildPrintDoc();
});
window.addEventListener("afterprint", () => {
  if (!S.printMode) $("printDoc").replaceChildren();
});

// 나눠 받기 화면을 지운다. changed가 참이면 선택·옵션이 바뀌어 지웠다는 것을 알린다.
export function clearSplit(changed = false) {
  if (!splitState) return;
  splitState = null;
  $("splitSave").hidden = true;
  $("splitParts").replaceChildren();
  if (changed)
    text(
      "saveResult",
      `선택이나 옵션이 바뀌어 나눠 받기 목록을 지웠습니다. 다시 받으려면 ${ZIP_BUTTON}를 눌러 주세요.`,
    );
}

// 자료가 ZIP 하나의 한도를 넘으면 여러 ZIP으로 나눠 받게 한다. 조각은 누를 때마다 하나씩 만든다.
function showSplit(files) {
  const size = totalBytes(files);
  const groups = splitPlan(S.project, S.assets, files, getExportBaseName());
  splitState = { files, groups };
  text(
    "splitIntro",
    `자료가 약 ${sizeLabel(size)}라서 ZIP 하나(${sizeLabel(LIMITS.zip)}까지)에 담을 수 없습니다. ZIP ${groups.length}개로 나눴으니 아래 버튼을 하나씩 눌러 모두 받아 주세요. 모두 같은 폴더에 풀면 하나의 정리 폴더가 됩니다. 글만 필요하면 1번만 받아도 됩니다.`,
  );
  $("splitParts").replaceChildren(
    ...groups.map((g) => {
      const item = node("li");
      const label = `${g.part}/${groups.length} · ${g.kind} · 파일 ${g.count}개 · 약 ${sizeLabel(g.bytes)}`;
      const button = node("button", `📦 ${label} 받기`);
      button.type = "button";
      button.className = "secondary sm-btn split-part";
      button.dataset.part = String(g.part);
      const state = node("span", "");
      state.className = "split-part-state";
      state.setAttribute("aria-live", "polite");
      button.onclick = () => {
        if (S.busy || !splitState) return;
        setBusy(true);
        try {
          download(makePartZip(splitState.files, g), g.name, "application/zip");
          state.textContent = `✅ '${g.name}' 다운로드 시작됨`;
          text(
            "saveResult",
            `✅ ${g.part}/${groups.length}번 '${g.name}' 다운로드가 시작되었습니다. 나머지도 하나씩 받아 주세요. 다운로드 시작만 확인했으며 디스크 저장 여부는 브라우저 다운로드 목록에서 확인하세요.`,
          );
        } catch (e) {
          text("saveResult", friendly(e, SAVE_FAIL));
        } finally {
          setBusy(false);
        }
      };
      item.append(button, state);
      return item;
    }),
  );
  $("splitSave").hidden = false;
  text(
    "saveResult",
    `자료가 커서 ZIP ${groups.length}개로 나눴습니다. 아래 ‘나눠 받기’ 버튼을 하나씩 눌러 주세요. 아직 받은 파일은 없습니다.`,
  );
  $("splitSave").scrollIntoView({ block: "nearest" });
}

$("saveZip").onclick = () => {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    clearSplit();
    const files = documents(S.project, S.assets, options());
    if (totalBytes(files) > LIMITS.zip) {
      showSplit(files);
      return;
    }
    const records = [...files].map(([path, b]) => ({
      path,
      bytes: b.length,
      status: "packed",
      integrity: "not-checked",
      hash: null,
    }));
    finalize(S.project, S.assets, files, records, "zip");
    const name = getExportBaseName() + ".zip";
    download(makeZip(files), name, "application/zip");
    text(
      "saveResult",
      `✅ '${name}' 다운로드가 시작되었습니다. (포함된 파일 ${files.size}개) 다운로드 시작만 확인했으며 디스크 저장 여부는 브라우저 다운로드 목록에서 확인하세요.`,
    );
  } catch (e) {
    text("saveResult", friendly(e, SAVE_FAIL));
  } finally {
    setBusy(false);
  }
};

// 작업 이어하기 파일: 지금 화면의 작업 상태를 파일 하나로 내려받는다. 브라우저에는 아무것도 남기지 않는다.
$("saveWork").onclick = () => {
  if (S.busy || !S.project) return;
  setBusy(true);
  try {
    const custom = $("exportName").value.trim();
    const name =
      (custom ? safeName(custom) : "패들렛정리") + "_작업이어하기.json";
    download(
      workFile(
        S.project,
        S.assets,
        {
          exportName: custom,
          author: $("showAuthor").checked,
          date: $("showDate").checked,
          comments: $("showComments").checked,
          anonymize: $("anonymizeAuthors").checked,
          sort: $("sortOrder").value,
          book: bookState(),
          folio: folioState(),
          pendingAssets: S.workAssets,
        },
        S.workHints,
      ),
      name,
      "application/json",
    );
    const files = S.assets.length || S.workAssets.length;
    text(
      "saveResult",
      `💾 '${name}' 다운로드가 시작되었습니다. 다음에 이 파일을 첫 화면의 ‘패들렛 게시물 파일 올리기’ 칸에 올리면 하던 곳부터 이어집니다.` +
        (files
          ? ` 첨부파일 ${files}개는 이 파일에 들어 있지 않으니 원래 첨부 ZIP·파일을 함께 보관해 두세요.`
          : "") +
        " 원문과 작성자 이름이 (이름 가리기를 켰어도) 그대로 들어 있으니 다른 사람과 공유하지 마세요. 다운로드 시작만 확인했으며 디스크 저장 여부는 브라우저 다운로드 목록에서 확인하세요.",
    );
  } catch (e) {
    text("saveResult", friendly(e, SAVE_FAIL));
  } finally {
    setBusy(false);
  }
};

// 폴더 저장 결과 문구. 스트림을 닫은 것까지 확인한 파일만 ‘저장’으로 세고,
// 하나라도 쓰지 못했으면 초록 체크 대신 몇 개를 못 썼는지와 어떤 파일인지를 먼저 말한다.
// result는 export.js writeFolder가 돌려준 값이다.
const FAILED_SHOWN = 3;
function folderSaveMessage(parentName, result) {
  const where = `'${parentName}/${result.name}'`;
  const failed = result.failed.length;
  if (!failed)
    return `✅ ${where} 폴더에 파일 ${result.saved}개를 저장했습니다!`;
  const examples =
    result.failed.slice(0, FAILED_SHOWN).join(", ") +
    (failed > FAILED_SHOWN ? ` 외 ${failed - FAILED_SHOWN}개` : "");
  const retry = `폴더의 쓰기 권한과 디스크 여유 공간을 확인한 뒤 다시 저장하거나 위의 ${ZIP_BUTTON}를 이용해 주세요. 화면의 자료는 그대로입니다.`;
  if (!result.saved)
    return `⚠️ ${where} 폴더는 만들었지만 파일을 하나도 저장하지 못했습니다(${failed}개 모두 쓰기 실패).\n${retry}`;
  const list =
    result.listed === failed
      ? "저장하지 못한 파일의 목록은 폴더 안 ‘00_안내와목록/미확보자료.csv’의 ‘쓰기 실패’ 줄에도 적어 두었습니다."
      : result.listed
        ? `이 가운데 ${result.listed}개는 폴더 안 ‘00_안내와목록/미확보자료.csv’의 ‘쓰기 실패’ 줄에 적어 두었습니다.`
        : "폴더 안의 목록 파일(00_안내와목록/미확보자료.csv)에는 적지 못했습니다.";
  return `⚠️ ${where} 폴더에 파일 ${result.saved}개를 저장했지만 ${failed}개는 저장하지 못했습니다.\n저장하지 못한 파일: ${examples}\n${list}\n${retry}`;
}

$("saveFolder").onclick = async () => {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    const parent = await window.showDirectoryPicker({ mode: "readwrite" });
    text("saveResult", "⏳ 선택한 폴더 안에 새 정리 폴더를 만들고 있습니다…");
    const folderName = getExportBaseName() + "_" + Date.now();
    const result = await writeFolder(
      parent,
      folderName,
      documents(S.project, S.assets, options()),
      S.project,
      S.assets,
    );
    text("saveResult", folderSaveMessage(parent.name, result));
  } catch (e) {
    text(
      "saveResult",
      e.name === "AbortError"
        ? `폴더 선택이 취소되었습니다. 다시 선택하거나 위의 ${ZIP_BUTTON}를 눌러주세요.`
        : friendly(e, SAVE_FAIL),
    );
  } finally {
    setBusy(false);
  }
};
