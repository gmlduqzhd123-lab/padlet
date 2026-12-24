// 재창작 준비 화면. 계산은 rewrite-prep.js의 순수 함수에 맡기고 여기서는 화면과 메모리 상태만 다룬다.
// 검토 상태·이름 목록은 현재 탭 메모리에만 두며 저장소·URL·로그에 남기지 않는다.
import {
  DEFAULT_TAG_DICTIONARY,
  UNCLASSIFIED,
  PURPOSES,
  LENGTHS,
  TONES,
  QUOTES,
  UNKNOWNS,
  extractKeySentences,
  parseTagDictionary,
  parseKeywords,
  suggestTags,
  findPrivacyCandidates,
  maskCandidates,
  buildBundle,
} from "./rewrite-prep.js?v=2026.12.18-9";
import { makeZip, createWorkFolder, writeFile } from "./export.js?v=2026.12.18-9";
import { safeName, friendly } from "./security.js?v=2026.12.18-9";

const SAVE_FAIL =
  "저장하지 못했습니다. 검토 내용은 그대로이니 다시 시도해 주세요.";

const $ = (id) => document.getElementById(id);
const node = (tag, text, className) => {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (className) n.className = className;
  return n;
};

let reviews = new Map();
let host = null;

function fillSelect(id, table) {
  const select = $(id);
  select.replaceChildren();
  for (const [value, label] of Object.entries(table)) {
    const option = node("option", label);
    option.value = value;
    select.append(option);
  }
}

function names() {
  return parseKeywords($("rewriteNames").value);
}

function updateSummary() {
  const project = host.getProject();
  const selected = project ? project.posts.filter((p) => p.selected) : [];
  const reviewed = selected.filter((p) => reviews.get(p.id)?.reviewed).length;
  $("rewriteSummary").textContent = reviews.size
    ? `저장할 게시물 ${selected.length}개 중 검토 완료 ${reviewed}개 · 묶음에는 검토 완료한 글만 들어갑니다.`
    : "";
  const blocked =
    host.isBusy() || !reviewed || !$("rewriteMaskConfirm").checked;
  $("rewriteDownload").disabled = blocked;
  $("rewriteFolder").disabled =
    blocked || !(window.showDirectoryPicker && isSecureContext);
}

function buildCard(post, project) {
  const sectionName =
    project.sections.find((s) => s.id === post.sectionId)?.name || "섹션 없음";
  const extraction = extractKeySentences(post, {
    keywords: $("rewriteKeywords").value,
    sectionName,
  });
  const tags = suggestTags(
    post,
    parseTagDictionary($("rewriteTagDictionary").value),
  );
  const full = post.bodyOrganized || "";
  const review = {
    title: post.titleOriginal || "",
    text: "",
    tags: tags.map((t) => t.tag),
    basis: extraction.shortened ? "핵심 문장 발췌" : "정리본 전체",
    positions: [],
    edited: false,
    reviewed: false,
  };
  reviews.set(post.id, review);

  const card = node("article", undefined, "rewrite-card");
  card.dataset.postId = post.id;
  card.append(node("p", `${post.id} · ${sectionName}`, "rewrite-card-id"));

  const titleLabel = node("label", "제목 (묶음에 들어갈 표기)");
  const title = node("input");
  title.type = "text";
  title.value = review.title;
  title.className = "rewrite-title";
  titleLabel.append(title);

  const tagLabel = node(
    "label",
    "주제 태그 (쉼표로 구분 · 근거: " +
      (tags
        .filter((t) => t.evidence.length)
        .map((t) => `${t.tag} ← ${t.evidence.join("/")}`)
        .join(", ") || "사전과 일치하는 낱말 없음") +
      ")",
  );
  const tagInput = node("input");
  tagInput.type = "text";
  tagInput.value = review.tags.join(", ");
  tagInput.className = "rewrite-tags";
  tagLabel.append(tagInput);

  // 핵심 문장 발췌: 문장별 체크로 수정·해제할 수 있고, 원문 위치를 함께 보여 준다.
  const excerptBox = node("fieldset", undefined, "rewrite-excerpts");
  excerptBox.append(
    node(
      "legend",
      extraction.shortened
        ? `핵심 문장 발췌 (전체 ${extraction.total}문장 중 선택 · 원문 순서 유지)`
        : `문장 ${extraction.total}개 · 글이 짧거나 고를 근거가 없어 줄이지 않았습니다`,
    ),
  );
  const boxes = [];
  for (const s of extraction.sentences) {
    const row = node("label", undefined, "rewrite-sentence");
    const box = node("input");
    box.type = "checkbox";
    box.checked = s.picked;
    box.dataset.index = String(s.index);
    const where = node(
      "small",
      `문장 ${s.index + 1} · 원문 ${s.start + 1}~${s.end}번째 글자` +
        (s.reasons.length ? ` · ${s.reasons.join(" / ")}` : ""),
    );
    row.append(box, node("span", s.text), where);
    excerptBox.append(row);
    boxes.push({ box, sentence: s });
  }
  const modeRow = node("div", undefined, "rewrite-mode");
  const useExcerpt = node("button", "체크한 문장만 사용", "secondary sm-btn");
  useExcerpt.type = "button";
  const useFull = node("button", "정리본 전체 사용", "secondary sm-btn");
  useFull.type = "button";
  modeRow.append(useExcerpt, useFull);

  const textLabel = node("label", "검토할 텍스트 (묶음에는 이 내용만 들어갑니다)");
  const area = node("textarea");
  area.className = "rewrite-text";
  area.rows = 6;
  textLabel.append(area);

  const privacy = node("div", undefined, "rewrite-privacy");
  const done = node("label", undefined, "confirm-check rewrite-done");
  const doneBox = node("input");
  doneBox.type = "checkbox";
  doneBox.className = "rewrite-reviewed";
  done.append(
    doneBox,
    node("span", "이 글의 텍스트와 개인정보를 직접 확인했습니다 (검토 완료)"),
  );

  let generated = "";
  const unreview = () => {
    review.reviewed = false;
    doneBox.checked = false;
  };
  const scan = () => {
    review.title = title.value;
    review.text = area.value;
    review.edited = area.value !== generated;
    const inText = findPrivacyCandidates(area.value, names());
    const inTitle = findPrivacyCandidates(title.value, names());
    privacy.replaceChildren();
    const total = inText.length + inTitle.length;
    if (!total) {
      privacy.append(
        node(
          "p",
          "자동 탐지 후보 없음 · 형식과 입력한 이름만 찾으므로 직접 읽어 확인해 주세요.",
        ),
      );
    } else {
      privacy.append(
        node(
          "p",
          `개인정보 후보 ${total}건: ` +
            [...inTitle, ...inText]
              .map((c) => `${c.type} “${c.match}”`)
              .join(", "),
        ),
      );
      const mask = node("button", "후보 모두 가리기", "secondary sm-btn");
      mask.type = "button";
      mask.onclick = () => {
        area.value = maskCandidates(area.value, inText);
        title.value = maskCandidates(title.value, inTitle);
        unreview();
        scan();
        updateSummary();
      };
      privacy.append(mask);
    }
    privacy.dataset.count = String(total);
  };
  const setText = (basis) => {
    const picked = boxes.filter((b) => b.box.checked).map((b) => b.sentence);
    review.basis = basis;
    review.positions =
      basis === "핵심 문장 발췌"
        ? picked.map((s) => ({
            sentence: s.index + 1,
            start: s.start,
            end: s.end,
          }))
        : [];
    generated =
      basis === "핵심 문장 발췌" ? picked.map((s) => s.text).join("\n") : full;
    area.value = generated;
    unreview();
    scan();
    updateSummary();
  };
  useExcerpt.onclick = () => setText("핵심 문장 발췌");
  useFull.onclick = () => setText("정리본 전체");
  for (const { box } of boxes)
    box.onchange = () => {
      if (review.basis === "핵심 문장 발췌") setText("핵심 문장 발췌");
    };
  area.oninput = title.oninput = () => {
    unreview();
    scan();
    updateSummary();
  };
  tagInput.oninput = () => {
    review.tags = parseKeywords(tagInput.value);
    if (!review.tags.length) review.tags = [UNCLASSIFIED];
  };
  doneBox.onchange = () => {
    review.reviewed = doneBox.checked;
    updateSummary();
  };

  card.append(
    titleLabel,
    tagLabel,
    excerptBox,
    modeRow,
    textLabel,
    privacy,
    done,
  );
  setText(review.basis);
  return card;
}

function buildList() {
  const project = host.getProject();
  if (!project || host.isBusy()) return;
  reviews = new Map();
  const list = $("rewriteList");
  list.replaceChildren();
  const posts = project.posts.filter((p) => p.selected);
  for (const post of posts) list.append(buildCard(post, project));
  $("rewriteMaskConfirm").checked = false;
  $("rewriteStatus").textContent = posts.length
    ? `검토 목록 ${posts.length}개를 만들었습니다. 발췌와 태그는 규칙으로 고른 후보이며 내용을 이해한 요약이 아닙니다. 원문과 비교해 고쳐 주세요.`
    : "저장에 포함할 게시물을 먼저 체크해 주세요.";
  updateSummary();
}

function currentBundle(project) {
  if (!$("rewriteMaskConfirm").checked)
    throw Error("마스킹 검토 완료를 직접 체크해 주세요.");
  return buildBundle(project, reviews, {
    purpose: $("rewritePurpose").value,
    length: $("rewriteLength").value,
    tone: $("rewriteTone").value,
    quote: $("rewriteQuote").value,
    unknown: $("rewriteUnknown").value,
    audience: $("rewriteAudience").value,
    maskingConfirmed: true,
  });
}

// 사용자가 고른 폴더 안의 새 작업 폴더에만 쓴다. 스트림을 닫은 파일만 saved로 센다.
async function saveToFolder() {
  const project = host.getProject();
  if (!project || host.isBusy()) return;
  try {
    const bundle = currentBundle(project);
    const parent = await window.showDirectoryPicker({ mode: "readwrite" });
    const created = await createWorkFolder(
      parent,
      safeName(host.exportName() || "패들렛정리") +
        "_재창작준비_" +
        Date.now(),
    );
    const records = [];
    for (const [path, bytes] of bundle.files)
      records.push(await writeFile(created.root, path, bytes));
    const saved = records.filter((r) => r.status === "saved").length;
    const failed = records.filter((r) => r.status === "failed");
    // 스트림을 닫은 파일만 저장으로 센다. 하나도 못 썼으면 ‘저장했습니다’라고 하지 않는다.
    const where = `‘${parent.name}/${created.name}’`;
    const retry = " 권한과 디스크 여유를 확인한 뒤 다시 저장하세요.";
    $("rewriteStatus").textContent = !failed.length
      ? `${where} 폴더에 파일 ${saved}개를 저장했습니다 (검토 완료한 글 ${bundle.count}개). 원본 첨부·작성자·원문 링크·이름 목록은 넣지 않았습니다.`
      : saved
        ? `⚠️ ${where} 폴더에 파일 ${saved}개를 저장했지만 ${failed.length}개는 저장하지 못했습니다(쓰기 실패: ${failed.map((r) => r.path).join(", ")}). 묶음이 온전하지 않습니다.${retry} 검토 내용은 그대로 있습니다.`
        : `⚠️ ${where} 폴더는 만들었지만 파일을 하나도 저장하지 못했습니다(${failed.length}개 모두 쓰기 실패).${retry} 검토 내용은 그대로 있습니다.`;
  } catch (error) {
    $("rewriteStatus").textContent =
      error.name === "AbortError"
        ? "폴더 선택이 취소되었습니다. 검토 내용은 그대로 있습니다."
        : friendly(error, SAVE_FAIL);
  }
}

function download() {
  const project = host.getProject();
  if (!project || host.isBusy()) return;
  try {
    const bundle = currentBundle(project);
    const url = URL.createObjectURL(
      new Blob([makeZip(bundle.files)], { type: "application/zip" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName(host.exportName() || "패들렛정리") + "_재창작준비.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    let bytes = 0;
    for (const b of bundle.files.values()) bytes += b.length;
    $("rewriteStatus").textContent =
      `‘${a.download}’ 다운로드를 시작했습니다. 검토 완료한 글 ${bundle.count}개(${bundle.ids.join(", ")}) · 파일 ${bundle.files.size}개 · 약 ${Math.ceil(bytes / 1024)} KB. ` +
      "원본 첨부·작성자·원문 링크·이름 목록은 넣지 않았습니다. 다운로드 시작만 확인했으며 디스크 저장 여부는 브라우저에서 확인하세요.";
  } catch (error) {
    $("rewriteStatus").textContent = friendly(error, SAVE_FAIL);
  }
}

export function initRewritePrep(options) {
  host = options;
  fillSelect("rewritePurpose", PURPOSES);
  fillSelect("rewriteLength", LENGTHS);
  $("rewriteLength").value = "medium";
  fillSelect("rewriteTone", TONES);
  fillSelect("rewriteQuote", QUOTES);
  $("rewriteQuote").value = "short";
  fillSelect("rewriteUnknown", UNKNOWNS);
  $("rewriteTagDictionary").value = DEFAULT_TAG_DICTIONARY;
  $("rewriteBuild").onclick = buildList;
  $("rewriteDownload").onclick = download;
  $("rewriteFolder").onclick = saveToFolder;
  $("rewriteMaskConfirm").onchange = updateSummary;
  // 이름 목록이 바뀌면 이미 만든 카드의 후보를 다시 찾는다.
  $("rewriteNames").oninput = () => {
    for (const area of document.querySelectorAll(".rewrite-text"))
      area.dispatchEvent(new Event("input"));
  };
  updateSummary();
}

// 자료가 바뀌거나 리셋되면 검토 상태와 이름 목록을 모두 지운다.
export function resetRewritePrep() {
  reviews = new Map();
  if (!host) return;
  $("rewriteList").replaceChildren();
  $("rewriteStatus").textContent = "";
  $("rewriteNames").value = "";
  $("rewriteKeywords").value = "";
  $("rewriteAudience").value = "";
  $("rewriteTagDictionary").value = DEFAULT_TAG_DICTIONARY;
  $("rewriteMaskConfirm").checked = false;
  $("rewritePrep").open = false;
  updateSummary();
}

// 저장 대상 선택이 바뀌면 요약과 버튼 상태만 맞춘다(카드는 ‘검토 목록 만들기’로 새로 만든다).
export function refreshRewritePrep() {
  if (host) updateSummary();
}
