// 워드 문서(.docx)로 저장: 글모음 · 문집 · 학생별 포트폴리오. 문서의 뼈대와 XML은 docx.js가 만든다.
// 여기서는 그림을 문서에 넣을 수 있게 다시 그리고, 파일들을 ZIP으로 묶어(.docx가 곧 ZIP이다) 내려받게 한다.
// 어디로도 보내지 않고 브라우저에 남기지도 않는다. 다운로드가 시작된 것까지만 확인한다.
import { DOCX_MIME, plainBlocks, bookBlocks, folioBlocks, blockImages, docxFiles, docxBytes } from "./docx.js?v=2026.12.18-9";
import { bookOutline } from "./book.js?v=2026.12.18-9";
import { folioCount } from "./folio.js?v=2026.12.18-9";
import { LIMITS } from "./config.js?v=2026.12.18-9";
import { friendly, safeName, sizeLabel } from "./security.js?v=2026.12.18-9";
import { S } from "./ui-state.js?v=2026.12.18-9";
import { $, text, download } from "./ui-dom.js?v=2026.12.18-9";
import { getExportBaseName, checkSave } from "./ui-view.js?v=2026.12.18-9";
import { setBusy } from "./ui-project.js?v=2026.12.18-9";
import { printModel } from "./ui-save.js?v=2026.12.18-9";
import { bookNow, refreshBook } from "./ui-book.js?v=2026.12.18-9";
import { folioNow, refusedNote, refreshFolio } from "./ui-folio.js?v=2026.12.18-9";

// 문서에 넣는 그림의 긴 변 한도(픽셀). A4 폭에 넣었을 때 인쇄해도 흐리지 않을 만큼만 남긴다.
const LONG_SIDE = 1600;
const JPEG_QUALITY = 0.9;
// 한 번 다시 그린 그림은 기억해 둔다(올린 파일의 바이트 묶음 → 결과). 리셋으로 파일이 사라지면 함께 사라진다.
const prepared = new WeakMap();
// ZIP 안의 파일 시각. 만든 때를 파일에 남기지 않으려고 고정한다.
const ZIP_TIME = new Date(2020, 0, 1);
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

// 파일 이름이 아니라 내용의 첫머리로 형식을 가린다.
const starts = (bytes, ...sig) => sig.every((x, i) => bytes[i] === x);
const kindOf = (bytes) =>
  starts(bytes, 0x89, 0x50, 0x4e, 0x47) ? "png" : starts(bytes, 0x47, 0x49, 0x46, 0x38) ? "gif" : starts(bytes, 0xff, 0xd8, 0xff) ? "jpeg" : "other";
// 브라우저에 그림을 건넬 때 알려 줄 형식. 형식을 적지 않으면 열지 않는 브라우저가 있을 수 있다.
const typeOf = (bytes, kind) =>
  kind !== "other" ? "image/" + kind : starts(bytes, 0x52, 0x49, 0x46, 0x46) && starts(bytes.subarray(8), 0x57, 0x45, 0x42, 0x50) ? "image/webp" : "";

// 올린 그림 하나를 워드에 넣을 수 있는 모양으로 만든다. 열 수 없으면 null.
//   · 사진(JPG)은 JPG로, 그 밖의 그림은 PNG로 다시 그린다(투명한 곳이 없는 WEBP는 JPG).
//     다시 그리면 눕혀 찍은 사진이 바로 서고, 촬영 위치 같은 파일 속 정보는 따라오지 않는다.
//   · 작은 GIF만 원본 그대로 넣는다(움직이는 그림이 멈추지 않게).
async function prepare(bytes) {
  if (prepared.has(bytes)) return prepared.get(bytes);
  let result = null,
    bitmap = null;
  try {
    const kind = kindOf(bytes);
    bitmap = await createImageBitmap(new Blob([bytes], { type: typeOf(bytes, kind) }));
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale)),
      height = Math.max(1, Math.round(bitmap.height * scale));
    if (kind === "gif" && scale === 1) result = { bytes, ext: "gif", width, height };
    else {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, width, height);
      let jpeg = kind === "jpeg";
      if (kind === "other") {
        const pixels = ctx.getImageData(0, 0, width, height).data;
        jpeg = true;
        for (let i = 3; i < pixels.length; i += 4)
          if (pixels[i] !== 255) {
            jpeg = false;
            break;
          }
      }
      const type = jpeg ? "image/jpeg" : "image/png";
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, JPEG_QUALITY));
      canvas.width = canvas.height = 0;
      if (blob && blob.type === type) result = { bytes: new Uint8Array(await blob.arrayBuffer()), ext: jpeg ? "jpeg" : "png", width, height };
    }
  } catch {
    result = null;
  } finally {
    bitmap?.close?.();
  }
  prepared.set(bytes, result);
  return result;
}

// 블록에 쓰인 그림을 모두 준비한다. 돌려주는 값: Map(파일 ID → 준비한 그림 또는 null)
// onPicture(끝난 수, 전체 수): 진행을 화면에 알릴 때 쓴다.
async function pictures(blocks, onPicture) {
  const ids = blockImages(blocks);
  const out = new Map();
  if (!ids.length || typeof createImageBitmap !== "function") return out;
  const byId = new Map(S.assets.map((f) => [f.id, f]));
  let done = 0;
  for (const id of ids) {
    const f = byId.get(id);
    out.set(id, f?.bytes?.length ? await prepare(f.bytes) : null);
    done++;
    if (done % 5 === 0 || done === ids.length) {
      onPicture?.(done, ids.length);
      await breathe();
    }
  }
  return out;
}

// 블록 묶음을 .docx 파일 하나(바이트)로 만든다. 학생별 ZIP(ui-folio)도 같은 것을 쓴다.
// 돌려주는 값: { bytes, images(넣은 그림 수), dropped(열 수 없어 뺀 그림 이름) }
export async function wordFile(blocks, options, onPicture) {
  const ready = await pictures(blocks, onPicture);
  const made = docxFiles(blocks, { ...options, pictureOf: (id) => ready.get(id) || null });
  const weight = docxBytes(made.files);
  if (weight > LIMITS.zip)
    throw Error(
      `워드 문서가 ${sizeLabel(LIMITS.zip)}를 넘어 만들 수 없습니다(어림 ${sizeLabel(weight)}). 그림 넣기를 끄거나 글의 체크를 줄여 나눠 만들어 주세요.`,
    );
  // 글자(XML)는 줄여 담고, 이미 줄어 있는 그림은 그대로 담는다. [Content_Types].xml을 맨 앞에 둔다.
  const input = Object.create(null);
  const paths = [...made.files.keys()].sort((a, b) => (b === "[Content_Types].xml") - (a === "[Content_Types].xml"));
  for (const path of paths) input[path] = [made.files.get(path), { level: path.startsWith("word/media/") ? 0 : 6, mtime: ZIP_TIME }];
  return { bytes: fflate.zipSync(input), images: made.images, dropped: made.dropped };
}

const STARTED = " 다운로드 시작만 확인했으며 디스크 저장 여부는 브라우저 다운로드 목록에서 확인하세요.";
const FORMAT = " MS 워드 형식(.docx)이라 워드에서 바로 고쳐 쓸 수 있습니다. 다른 프로그램에서는 모양이 다르게 보이거나 열리지 않을 수 있으며, 그 부분은 앱이 확인하지 못했습니다.";

// make(): { blocks, options, name, what, note } 를 돌려주는 함수. after: 끝난 뒤 화면을 다시 그릴 함수.
async function saveWord(statusId, make, after) {
  if (S.busy) return;
  setBusy(true);
  try {
    checkSave();
    text(statusId, "워드 문서를 만드는 중입니다…");
    await breathe();
    const job = await make();
    const made = await wordFile(job.blocks, job.options, (done, all) => text(statusId, `워드 문서를 만드는 중입니다… (그림 ${done}/${all})`));
    download(made.bytes, job.name, DOCX_MIME);
    const lost = made.dropped.length;
    text(
      statusId,
      `✅ '${job.name}' 다운로드가 시작되었습니다. (${job.what}${made.images ? `, 그림 ${made.images}장` : ""})` +
        STARTED +
        FORMAT +
        (lost ? ` 그림 ${lost}장은 열 수 없어 뺐습니다(${made.dropped.slice(0, 3).join(", ")}${lost > 3 ? " 등" : ""}).` : "") +
        (job.note || ""),
    );
  } catch (e) {
    text(statusId, friendly(e, "워드 문서를 만들지 못했습니다. 화면의 자료는 그대로이니 다시 시도해 주세요."));
  } finally {
    setBusy(false);
    after?.();
  }
}

// 글모음: ‘인쇄 · PDF로 저장’과 같은 내용. 그림은 넣지 않고 첨부 이름만 적는다.
$("saveDocx").onclick = () =>
  saveWord("saveResult", () => {
    const doc = printModel();
    return {
      blocks: plainBlocks(doc),
      options: { title: doc.title, pageNumbers: true },
      name: `${getExportBaseName()}.docx`,
      what: `글 ${doc.pieces.length}편`,
    };
  });

// 문집: 표지 · 머리말 · 차례 · 묶음. 문집 설정(묶는 기준, 쪽 나눔, 그림, 큰 글씨)을 그대로 따른다.
$("bookDocx").onclick = () =>
  saveWord(
    "bookStatus",
    () => {
      const { settings, model } = bookNow();
      return {
        blocks: bookBlocks(settings, model, bookOutline(model)),
        options: { title: settings.title, large: settings.large, pageNumbers: true, cover: true },
        name: `${safeName(settings.title)}_문집.docx`,
        what: `글 ${model.pieces}편`,
        note: " 쪽 번호는 표지를 빼고 아래 가운데에 들어갑니다.",
      };
    },
    refreshBook,
  );

// 학생 한 명의 글모음 문서에 들어갈 것. 학생 목록의 ‘워드 받기’와 학생별 ZIP이 함께 쓴다.
export function studentWord(model, s) {
  return {
    blocks: folioBlocks(model, [s], folioCount),
    options: { title: [s.label, model.title].filter(Boolean).join(" · ") },
    name: `${safeName(s.label)}_글모음.docx`,
  };
}

// 학생 목록의 ‘워드 받기’: 그 학생의 글만 담은 문서 하나.
export function saveStudentWord(no) {
  return saveWord(
    "folioStatus",
    async () => {
      const { model, refused } = await folioNow();
      const s = model.students.find((x) => x.no === no);
      if (!s) throw Error("받을 학생 묶음을 찾지 못했습니다. 목록을 다시 확인해 주세요.");
      return { ...studentWord(model, s), what: `글 ${s.posts}편`, note: " 학생 이름과 글이 들어 있는 파일입니다." + refusedNote(refused) };
    },
    refreshFolio,
  );
}

// 학생별 포트폴리오: 학생마다 새 쪽에서 시작하는 문서 하나.
$("folioDocx").onclick = () =>
  saveWord(
    "folioStatus",
    async () => {
      const { model, refused } = await folioNow();
      const custom = $("exportName").value.trim();
      return {
        blocks: folioBlocks(model, model.students, folioCount),
        options: { title: model.title || "학생별 글 모음" },
        name: `${custom ? safeName(custom) : "패들렛"}_학생별포트폴리오.docx`,
        what: `학생 묶음 ${model.students.length}개, 글 ${model.posts}편`,
        note: " 학생마다 새 쪽에서 시작합니다. 학생 이름과 글이 들어 있는 파일입니다." + refusedNote(refused),
      };
    },
    refreshFolio,
  );
