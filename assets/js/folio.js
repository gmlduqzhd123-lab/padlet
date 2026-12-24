// 학생별 포트폴리오: 체크한 글을 학생별로 모아 학생마다 한 묶음(인쇄 쪽·개별 파일)으로 만든다.
// 화면(DOM)에 의존하지 않는 계산만 둔다. 게시물 자료는 읽기만 하고 고치지 않는다.
// 없는 정보(작성자·작성일·섹션)는 지어내지 않고 그 줄을 뺀다. 누가 썼는지 모르는 글은 따로 한 묶음으로 둔다.
import { csv, escapeHtml, safeName, utf8, validPath } from "./security.js?v=2026.12.18-9";
import { nameKey } from "./roster.js?v=2026.12.18-9";

export const FOLIO_LIMITS = { title: 60 };
export const FOLIO_BASES = ["author", "roster"];
export const FOLIO_DEFAULTS = { title: "", images: true, files: true };
export const NO_TITLE = "(제목 없음)";
export const NO_AUTHOR = "작성자를 알 수 없는 글";
export const NO_MATCH = "명단과 연결하지 못한 글";
const APP_NAME = "엽쌤의 패들렛 정리함";

const oneLine = (value, max) =>
  [...String(value ?? "").replace(/\s+/g, " ").trim()].slice(0, max).join("");

// 입력 칸이나 이어하기 파일에서 온 설정을 정해진 모양으로 다듬는다.
export function cleanFolio(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    title: oneLine(r.title, FOLIO_LIMITS.title),
    images: r.images !== false,
    files: r.files !== false,
  };
}

// 글을 학생별로 나눈다.
//   posts     모을 글(체크한 글)을 실을 순서대로.
//   basis     "author": 작성자 칸에 적힌 이름대로(빈칸·대소문자 차이는 같은 사람으로 본다).
//             "roster": 제출 현황(명단 대조) 결과대로. 명단 순서를 따르고 직접 정한 연결도 반영된다.
//   authorOf  글 → 문서에 나갈 작성자 표기(이름 가리기 반영). "author" 기준에서만 쓴다.
//   students  matchRoster()가 돌려준 students. "roster" 기준에서만 쓴다.
// 돌려주는 값: { basis, groups:[{ key, label, known, note, posts }], absent }
//   known=false  누가 썼는지 알 수 없는 글 묶음(맨 뒤).   absent  명단에는 있지만 모을 글이 없는 학생 수.
export function folioGroups(posts, { basis = "author", authorOf = (p) => p.authorOriginal, students = null } = {}) {
  if (basis === "roster" && Array.isArray(students)) {
    // 같은 이름이 명단에 여러 번 있으면 누구의 글인지 가릴 수 없으므로 한 묶음으로 둔다.
    const merged = new Map();
    for (const s of students) {
      const m = merged.get(s.key);
      if (m) {
        m.same++;
        for (const id of s.postIds) m.ids.add(id);
      } else merged.set(s.key, { label: (s.no ? s.no + " " : "") + s.name, same: 1, ids: new Set(s.postIds) });
    }
    const taken = new Set();
    const groups = [];
    let absent = 0;
    for (const [key, m] of merged) {
      const mine = posts.filter((p) => m.ids.has(p.id));
      if (!mine.length) {
        absent += m.same;
        continue;
      }
      for (const p of mine) taken.add(p.id);
      groups.push({
        key: "r:" + key,
        label: m.label,
        known: true,
        note: m.same > 1 ? `명단에 같은 이름이 ${m.same}명 있어 한 묶음으로 모았습니다.` : "",
        posts: mine,
      });
    }
    const rest = posts.filter((p) => !taken.has(p.id));
    if (rest.length) groups.push({ key: "r:", label: NO_MATCH, known: false, note: "", posts: rest });
    return { basis: "roster", groups, absent };
  }
  const buckets = new Map();
  for (const p of posts) {
    const key = nameKey(p.authorOriginal);
    if (!buckets.has(key))
      buckets.set(key, {
        key: "a:" + key,
        label: key ? String(authorOf(p) ?? "").trim() || String(p.authorOriginal).trim() : NO_AUTHOR,
        known: !!key,
        note: "",
        posts: [],
      });
    buckets.get(key).posts.push(p);
  }
  const groups = [...buckets.values()].sort(
    (a, b) => b.known - a.known || a.label.localeCompare(b.label, "ko", { numeric: true }),
  );
  return { basis: "author", groups, absent: 0 };
}

// 학생별 묶음의 뼈대.
//   grouping  folioGroups()의 결과.
//   settings  cleanFolio()를 거친 설정. title은 화면에서 채운 최종 제목.
//   view      { date, comments } 표시 여부.
//   links     Map(글 ID → { files:[{ assetId, name, image }], missing:[이름] })
//             files는 올려서 그 글과 연결된 파일(image=true면 그릴 수 있는 그림), missing은 올린 파일이 없는 첨부.
// 돌려주는 값: { title, students:[{ no, label, known, note, folder, pieces, posts, images, files }], posts, images, files, … }
//   images  문서에 그려 넣는 그림 수.   files  이름으로만 적는(ZIP에는 원본을 넣을 수 있는) 연결 파일 수.
export function folioModel(project, grouping, settings, view = {}, links = new Map()) {
  const sectionName = new Map(project.sections.map((s) => [s.id, String(s.name ?? "").trim()]));
  const width = Math.max(2, String(grouping.groups.length).length);
  const total = { posts: 0, images: 0, files: 0 };
  const students = grouping.groups.map((g, i) => {
    const count = { posts: 0, images: 0, files: 0 };
    const pieces = g.posts.map((p) => {
      const link = links.get(p.id) || { files: [], missing: [] };
      // 그림을 넣지 않기로 하면 그림도 다른 첨부처럼 이름으로만 적는다.
      const images = settings.images ? link.files.filter((f) => f.image) : [];
      const files = link.files.filter((f) => !settings.images || !f.image);
      count.posts++;
      count.images += images.length;
      count.files += files.length;
      return {
        id: p.id,
        title: String(p.titleOriginal ?? "").trim() || NO_TITLE,
        section: sectionName.get(p.sectionId) || "",
        date: view.date === false ? "" : String(p.createdAtOriginal ?? "").trim(),
        body: p.bodyOrganized || "",
        comments: view.comments && p.commentsPlain ? p.commentsPlain : "",
        images,
        files,
        missing: link.missing,
      };
    });
    for (const k of Object.keys(total)) total[k] += count[k];
    return {
      no: i + 1,
      label: g.label,
      known: g.known,
      note: g.note,
      folder: `${String(i + 1).padStart(width, "0")}_${safeName(g.label)}`,
      pieces,
      ...count,
    };
  });
  return {
    title: settings.title,
    basis: grouping.basis,
    absent: grouping.absent,
    students,
    known: students.filter((s) => s.known).length,
    ...total,
  };
}

// “글 3편 · 그림 2장 · 첨부 파일 1개”
export function folioCount(s) {
  return (
    `글 ${s.posts}편` + (s.images ? ` · 그림 ${s.images}장` : "") + (s.files ? ` · 첨부 파일 ${s.files}개` : "")
  );
}

const metaLine = (piece) => [piece.section, piece.date].filter(Boolean).join(" · ");
const fileLine = (piece) => {
  const names = [...piece.files.map((f) => f.name), ...piece.missing.map((n) => `${n} (올린 파일 없음)`)];
  return names.length ? "첨부 파일: " + names.join(", ") : "";
};

function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const PAGE_STYLE =
  "body{font:16px/1.75 system-ui,'Malgun Gothic',sans-serif;max-width:820px;margin:32px auto;padding:0 20px;color:#111}" +
  "header{border-bottom:2px solid #111;margin-bottom:24px;padding-bottom:12px}" +
  ".kicker{margin:0;color:#444;font-size:14px}h1{margin:4px 0;font-size:28px}.count{margin:0;color:#444;font-size:14px}" +
  "article{margin:0 0 28px;padding-bottom:20px;border-bottom:1px solid #bbb}h2{margin:0 0 4px;font-size:20px}" +
  ".meta,.files{margin:0 0 8px;color:#444;font-size:14px}.text{white-space:pre-wrap;overflow-wrap:anywhere}" +
  "figure{margin:14px 0}img{max-width:100%;height:auto}figcaption{color:#444;font-size:13px}" +
  ".comments{margin-top:12px;padding-left:12px;border-left:3px solid #bbb;font-size:15px}" +
  "footer{color:#555;font-size:13px}@media print{body{margin:0;max-width:none}article{break-inside:auto}}";

// 학생 한 명의 글모음을 혼자서 열리는 HTML 파일로 만든다.
// 글은 모두 글자로만 넣고(태그로 해석되지 않게), 그림은 파일 안에 담는다. 스크립트·링크·원격 자료는 넣지 않는다.
//   dataOf(assetId) → { mime, bytes } 또는 null(그릴 수 없으면 그림을 빼고 이름만 적는다)
//   화면 쪽(ui-folio)은 올린 원본이 아니라 워드에 넣는 것과 같은 ‘다시 그린 그림’을 건넨다. 원본을 그대로 담으면
//   파일이 원본의 3분의 4배로 커지고, 사진 파일 속 촬영 정보(위치·기기)까지 받는 사람에게 건너가기 때문이다.
export function folioHtml(title, student, dataOf = () => null) {
  const out = [
    '<!doctype html><html lang="ko"><head><meta charset="utf-8">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">",
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(student.label)} 글모음</title><style>${PAGE_STYLE}</style></head><body>`,
    "<header>",
    title ? `<p class="kicker">${escapeHtml(title)}</p>` : "",
    `<h1>${escapeHtml(student.label)}</h1>`,
    `<p class="count">${escapeHtml(folioCount(student))}</p>`,
    student.note ? `<p class="count">${escapeHtml(student.note)}</p>` : "",
    "</header>",
  ];
  for (const piece of student.pieces) {
    out.push(`<article><h2>${escapeHtml(piece.title)}</h2>`);
    const meta = metaLine(piece);
    if (meta) out.push(`<p class="meta">${escapeHtml(meta)}</p>`);
    out.push(`<div class="text">${escapeHtml(piece.body)}</div>`);
    const unreadable = [];
    for (const pic of piece.images) {
      const data = dataOf(pic.assetId);
      if (!data) {
        unreadable.push(pic.name);
        continue;
      }
      out.push(
        `<figure><img alt="${escapeHtml(pic.name)}" src="data:${data.mime};base64,${base64(data.bytes)}">` +
          `<figcaption>${escapeHtml(pic.name)}</figcaption></figure>`,
      );
    }
    const files = fileLine({ files: [...unreadable.map((name) => ({ name })), ...piece.files], missing: piece.missing });
    if (files) out.push(`<p class="files">${escapeHtml(files)}</p>`);
    if (piece.comments) out.push(`<div class="text comments">${escapeHtml(piece.comments)}</div>`);
    out.push("</article>");
  }
  out.push(`<footer>${APP_NAME}에서 만든 파일입니다. 학생 자료가 들어 있으니 보낼 곳을 확인해 주세요.</footer></body></html>`);
  return out.join("\n");
}

// 학생 한 명의 글모음을 글자만 있는 파일로 만든다(한글·워드에 붙여 넣기 좋게).
export function folioText(title, student) {
  const lines = [];
  if (title) lines.push(title);
  lines.push(student.label, folioCount(student));
  if (student.note) lines.push(student.note);
  student.pieces.forEach((piece, i) => {
    lines.push("", "─".repeat(20), `${i + 1}. ${piece.title}`);
    const meta = metaLine(piece);
    if (meta) lines.push(meta);
    lines.push("", piece.body);
    if (piece.images.length) lines.push("", "그림: " + piece.images.map((f) => f.name).join(", "));
    const files = fileLine(piece);
    if (files) lines.push(piece.images.length ? files : "\n" + files);
    if (piece.comments) lines.push("", "[댓글]", piece.comments);
  });
  return lines.join("\n") + "\n";
}

// 학생별 목록 표(첫 줄은 머리글). CSV로 쓸 때는 security.js의 csv()가 수식으로 읽히지 않게 막는다.
export function folioTable(model) {
  return [
    ["번호", "학생", "글 수", "그림 수", "첨부 파일 수", "폴더"],
    ...model.students.map((s) => [String(s.no), s.label, String(s.posts), String(s.images), String(s.files), s.folder]),
  ];
}

// 묶음을 만들기 전에 크기를 어림한다. 실제로 쓰일 것만 센다.
//   · 그림: 글모음 HTML에는 다시 그린 그림이 글자(base64)로 담기면서 3분의 4배가 되고, 워드 문서에는 학생마다 한 번씩 그대로 담긴다.
//   · 원본 첨부: withFiles일 때만, 학생 폴더마다 한 번씩(folioPackage와 같은 규칙).
//   pictureSize(assetId) → 다시 그린 그림의 바이트 수(아직 모르면 0)   fileSize(assetId) → 올린 원본의 바이트 수
// 돌려주는 값: { total, pictures(그림 몫), originals(원본 첨부 몫) }
export function folioWeight(model, { pictureSize = () => 0, fileSize = () => 0, withFiles = true, withWord = true } = {}) {
  let pictures = 0,
    originals = 0,
    text = 0;
  for (const s of model.students) {
    const inWord = new Set(),
      copied = new Set();
    for (const piece of s.pieces) {
      for (const pic of piece.images) {
        const size = pictureSize(pic.assetId) || 0;
        pictures += Math.ceil(size / 3) * 4;
        if (withWord && !inWord.has(pic.assetId)) {
          inWord.add(pic.assetId);
          pictures += size;
        }
      }
      if (withFiles)
        for (const f of piece.files)
          if (!copied.has(f.assetId)) {
            copied.add(f.assetId);
            originals += fileSize(f.assetId) || 0;
          }
      // 글자는 HTML과 TXT에 한 번씩 들어간다(한글 한 글자는 3바이트).
      text += (piece.body.length + (piece.comments || "").length) * 6;
    }
  }
  return { total: pictures + originals + text, pictures, originals };
}

// 그림을 다 다시 그려 보기 전에 한도를 넘을지 미리 가릴 때 쓰는 값.
// 다시 그린 크기는 그려 봐야 알 수 있어서, 사진이 아주 많은 묶음은 그대로 두면 거절까지 한참(150장에 10초쯤) 걸린다.
//   from    섞은 순서로 그림을 이만큼 다시 그려 본 뒤부터 남은 그림의 크기를 어림한다.
//   margin  어림이 한도의 이 배수를 넘을 때만 미리 멈춘다. 될 묶음을 잘못 거절하는 것이 몇 초 늦게 거절하는 것보다
//           나쁘므로 여유를 둔다(그 사이의 묶음은 실제로 넘는 순간에 멈춘다).
export const FOLIO_GUESS = { from: 10, margin: 1.1 };

// 0…n-1을 섞은 순서. 같은 n에는 늘 같은 순서가 나온다(정해 둔 수로 섞는다. 화면을 다시 그려도 순서가 바뀌지 않게).
// 그림을 앞에서부터 차례로 열면 먼저 본 그림이 앞 번호 학생 몇 명의 것뿐이라, 그것으로 남은 그림을 어림하면 크게 빗나갈 수 있다
// (앞 학생은 바깥에서 찍은 사진, 나머지는 학습지 사진인 반처럼). 섞어서 열면 앞의 몇 장이 전체를 고루 뽑은 표본이 된다.
export function sampleOrder(n) {
  const order = Array.from({ length: n }, (_, i) => i);
  let seed = n;
  for (let i = n - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    const j = (seed >>> 8) % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// 아직 다시 그리지 않은 그림 한 장의 크기를 낮춰 잡는다.
//   sizes  섞은 순서(sampleOrder)로 이미 다시 그려 본 그림들의 바이트 수(열 수 없던 그림은 0)
// 돌려주는 값: 낮춰 잡은 한 장의 크기. 본 그림이 FOLIO_GUESS.from장보다 적으면 0(아직 모른다).
// 평균을 그대로 쓰지 않고 표준오차의 세 배를 뺀다. 본 그림들의 크기가 들쭉날쭉할수록(유난히 큰 그림이 섞여 있을 때도)
// 더 낮게 잡히고, 그림을 더 볼수록 실제 평균에 가까워진다.
export function pictureFloor(sizes) {
  const n = sizes.length;
  if (n < FOLIO_GUESS.from) return 0;
  const mean = sizes.reduce((sum, x) => sum + x, 0) / n;
  const spread = Math.sqrt(sizes.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (n - 1));
  return Math.max(0, Math.floor(mean - (3 * spread) / Math.sqrt(n)));
}

// 학생별 파일 묶음: 경로 → 바이트.
//   학생마다 폴더 하나에 글모음 HTML·TXT를 두고, withFiles이면 그 학생 글에 연결된(HTML에 담기지 않은) 원본 파일을 ‘첨부’에 넣는다.
//   dataOf(assetId) → 글모음 HTML에 담을 그림 { mime, bytes } 또는 null. 다시 그린 그림을 건네야 한다(안내문이 그렇게 적는다).
//   bytesOf(assetId) → Uint8Array 또는 null
//   wordOf(student) → 그 학생의 워드 문서(.docx) 바이트 또는 null. 화면 쪽(ui-folio)이 미리 만들어 건넨다.
export function folioPackage(model, { dataOf = () => null, bytesOf = () => null, wordOf = () => null, withFiles = true } = {}) {
  const files = new Map();
  const add = (path, bytes) => files.set(validPath(path), typeof bytes === "string" ? utf8(bytes) : bytes);
  let copied = 0,
    words = 0;
  for (const s of model.students) {
    const base = `${s.folder}/${safeName(s.label)}_글모음`;
    const word = wordOf(s);
    if (word) {
      add(base + ".docx", word);
      words++;
    }
    add(base + ".html", folioHtml(model.title, s, dataOf));
    add(base + ".txt", "\uFEFF" + folioText(model.title, s));
    if (!withFiles) continue;
    const done = new Set();
    for (const piece of s.pieces)
      for (const f of piece.files) {
        if (done.has(f.assetId)) continue;
        done.add(f.assetId);
        const bytes = bytesOf(f.assetId);
        if (!bytes) continue;
        // 같은 이름이 겹치지 않게 글 ID를 앞에 붙이고, 그래도 겹치면 번호를 덧붙인다.
        const name = `${piece.id}_${safeName(f.name)}`;
        let path = `${s.folder}/첨부/${name}`;
        for (let n = 2; files.has(path); n++) path = `${s.folder}/첨부/(${n}) ${name}`;
        add(path, bytes);
        copied++;
      }
  }
  add("학생별_목록.csv", csv(folioTable(model)));
  add(
    "읽어주세요.txt",
    "\uFEFF" +
      [
        `${APP_NAME} · 학생별 포트폴리오`,
        model.title ? `제목: ${model.title}` : "",
        `학생 묶음 ${model.students.length}개 · 글 ${model.posts}편 · 그림 ${model.images}장 · 원본 첨부 파일 ${copied}개`,
        "",
        "· 폴더 하나가 학생 한 명(또는 누가 썼는지 알 수 없는 글 묶음)입니다.",
        "· ‘…_글모음.html’은 더블클릭하면 브라우저에서 열립니다. 그림은 그 파일 안에 들어 있어 파일 하나만 보내도 보입니다.",
        "· ‘…_글모음.txt’는 한글·워드에 붙여 넣을 수 있는 글자만 있는 파일입니다.",
        words
          ? "· ‘…_글모음.docx’는 MS 워드에서 바로 고쳐 쓸 수 있는 문서입니다. 다른 프로그램에서는 모양이 다르게 보이거나 열리지 않을 수 있으며, 그 부분은 앱이 확인하지 못했습니다."
          : "",
        model.images
          ? `· 글모음(${words ? "HTML·워드" : "HTML"})에 넣은 그림은 앱이 긴 변 1600픽셀 이하로 다시 그린 것입니다. 사진 파일 속 촬영 정보(찍은 위치·기기 등)는 따라오지 않습니다. 움직임이 멈추지 않게 그대로 넣는 작은 GIF만 예외입니다.`
          : "",
        withFiles
          ? "· ‘첨부’ 폴더에는 그 학생의 글에 연결된 원본 파일 가운데 글모음에 그려 넣지 않은 것이 들어 있습니다. 올린 그대로이며 앱이 내용을 검사하지 않았으니, 모르는 형식의 파일은 열기 전에 확인하세요."
          : "· 원본 첨부 파일은 넣지 않았습니다. 글모음에는 파일 이름만 적혀 있습니다.",
        withFiles && copied
          ? "· ‘첨부’ 폴더의 원본 파일에는 파일 속 정보가 그대로 남아 있습니다. 사진이라면 찍은 위치·기기 같은 촬영 정보가 들어 있을 수 있으니, 보내기 전에 확인하세요."
          : "",
        model.basis === "roster"
          ? "· 학생은 제출 현황의 명단과 이름이 같은 글끼리 모았습니다. 이름이 같다는 것 말고 본인 여부를 확인한 것은 아닙니다."
          : "· 학생은 작성자 칸에 적힌 이름이 같은 글끼리 모았습니다. 표기가 다르면 다른 학생으로 나뉩니다.",
        "· 본문은 정리본(직접 고친 내용 포함)입니다. 작성일·섹션이 원문에 없으면 적지 않았습니다.",
        "· 학생 이름과 글이 들어 있습니다. 보낼 곳을 확인하고, 다 쓴 뒤에는 지워 주세요.",
      ]
        .filter((line, i) => line || i === 3)
        .join("\r\n") +
      "\r\n",
  );
  return { files, copied };
}
