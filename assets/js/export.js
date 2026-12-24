import { utf8, safeName, csv, escapeHtml, sizeLabel } from "./security.js?v=2026.12.18-9";
import { LIMITS, APP_VERSION } from "./config.js?v=2026.12.18-9";
// Reused bytes are written once; the first selected referencing post owns the path.
// 경로를 만들 때 쓰는 색인(첨부 → 첫 참조, 선택한 글 → 순서, 섹션)을 한 번만 만들어 둔다.
// 첨부가 수천 개일 때 참조마다 목록 전체를 다시 훑지 않게 하려는 것이며, 만들어지는 경로는 같다.
function attachmentPaths(p, refs) {
  const refByAsset = new Map();
  for (const a of refs)
    if (!refByAsset.has(a.assetId)) refByAsset.set(a.assetId, a);
  const order = new Map();
  p.posts.forEach((x, i) => {
    if (x.selected && !order.has(x.id)) order.set(x.id, i);
  });
  const sections = new Map();
  for (const s of p.sections) if (!sections.has(s.id)) sections.set(s.id, s);
  return (asset) => {
    const name = asset.id + "_" + safeName(asset.path.split("/").at(-1));
    const ref = refByAsset.get(asset.id);
    if (!ref) return "99_미연결파일/" + name;
    // 이 첨부를 가리키는 선택한 글 가운데 원본 순서로 가장 앞선 글.
    let first = Infinity;
    for (const id of ref.postIds) {
      const i = order.get(id);
      if (i !== undefined && i < first) first = i;
    }
    const post = p.posts[first];
    const section = sections.get(post.sectionId);
    return `03_첨부자료/${section.id}_${safeName(section.name)}/${post.id}_${safeName(post.titleOriginal)}/${name}`;
  };
}
export function attachmentPath(p, asset, refs) {
  return attachmentPaths(p, refs)(asset);
}
export function summary(p, assets, records = []) {
  const posts = p.posts.filter((x) => x.selected),
    ids = new Set(posts.map((x) => x.id)),
    refs = p.attachments.filter((a) => a.postIds.some((id) => ids.has(id)));
  return {
    postsObserved: p.posts.length,
    postsSelected: posts.length,
    textProcessed: posts.filter((x) => x.bodyOriginal).length,
    attachmentReferences: refs.length,
    uniqueAssets: new Set(refs.map((a) => a.assetId).filter(Boolean)).size,
    filesSaved: records.filter((x) => x.status === "saved").length,
    filesPacked: records.filter((x) => x.status === "packed").length,
    externalLinks: refs.filter((a) => a.status === "linked_only").length,
    unresolved: refs.filter((a) => !a.assetId && a.status !== "linked_only")
      .length,
    unselected: p.posts.length - posts.length,
  };
}
// 작성자 이름 → ‘작성자N’ 대응. 전체 게시물의 첫 등장 순서로 번호를 매겨 선택이 바뀌어도 번호가 유지된다.
// 이 대응표는 화면 메모리에서만 쓰고 어떤 출력 파일에도 넣지 않는다.
export function authorAliases(p) {
  const aliases = new Map();
  for (const x of p.posts)
    if (x.authorOriginal && !aliases.has(x.authorOriginal))
      aliases.set(x.authorOriginal, "작성자" + (aliases.size + 1));
  return aliases;
}
export function documents(p, assets, options = {}) {
  const basis = "내보내기 파일 기준";
  // 작성자 가리기를 켜면 모든 출력 파일의 작성자 칸을 ‘작성자N’으로 바꾼다.
  // 제목·본문·첨부 안에 적힌 이름은 바꾸지 않는다(읽어주세요.txt에 명시).
  const aliases = options.anonymize ? authorAliases(p) : null;
  const files = new Map(),
    posts = p.posts
      .filter((x) => x.selected)
      .map((x) => {
        const copy = { ...x };
        if (aliases && x.authorOriginal)
          copy.authorOriginal = aliases.get(x.authorOriginal);
        // 댓글은 사용자가 고른 경우에만 어떤 출력물에든 넣는다(기본 제외).
        if (!options.comments)
          copy.commentsOriginal = copy.commentsPlain = null;
        return copy;
      }),
    ids = new Set(posts.map((x) => x.id)),
    refs = p.attachments.filter((a) => a.postIds.some((id) => ids.has(id))),
    used = new Set(refs.map((x) => x.assetId).filter(Boolean));
  const refsByPost = new Map();
  for (const a of refs)
    for (const id of a.postIds) {
      if (!refsByPost.has(id)) refsByPost.set(id, []);
      refsByPost.get(id).push(a);
    }
  // 읽기용 글모음의 순서. 화면에서 고른 정렬이 있으면 따르고, 없으면 원본 순서다.
  // 원문데이터.json과 게시물목록.csv는 항상 원본 순서로 둔다.
  const rank = options.order
    ? new Map(options.order.map((id, i) => [id, i]))
    : null;
  const reading = rank
    ? [...posts].sort((a, b) => rank.get(a.id) - rank.get(b.id))
    : posts;
  const edited = posts.filter((x) => x.organizedEdited).length;
  const add = (path, s) => files.set(path, typeof s === "string" ? utf8(s) : s);
  const sectionById = new Map();
  for (const s of p.sections)
    if (!sectionById.has(s.id)) sectionById.set(s.id, s);
  const section = (x) => sectionById.get(x.sectionId)?.name || "섹션 없음";
  const assetById = new Map();
  for (const f of assets) if (!assetById.has(f.id)) assetById.set(f.id, f);
  const pathOf = attachmentPaths(p, refs);
  const meta = (x) =>
    `[${x.id}] ${x.titleOriginal || "[제목 없음]"}\n섹션: ${section(x)}\n${options.author !== false ? "작성자: " + (x.authorOriginal || "원본에 정보 없음") + "\n" : ""}${options.date !== false ? "작성일: " + (x.createdAtOriginal || "원본에 정보 없음") + "\n" : ""}출처: ${x.sourceUrl || "원본에 정보 없음"}\n원문 위치: ${x.provenance.sourceFile} / ${x.provenance.sheet} / 행 ${x.provenance.row}\n${x.organizedEdited ? "정리본: 사용자가 직접 고침 (원문은 01_원문 참조)\n" : ""}`;
  const body = (x) =>
    meta(x) +
    "\n" +
    (x.bodyOrganized || "[본문 없음]") +
    "\n" +
    (x.commentsPlain ? "\n댓글:\n" + x.commentsPlain + "\n" : "");
  const all = reading.map(body).join("\n---\n\n");
  add(
    "01_원문/원문데이터.json",
    JSON.stringify(
      {
        ...p,
        authorsAnonymized: !!aliases,
        posts: posts.map((x) => ({ ...x })),
        attachments: refs,
      },
      null,
      2,
    ),
  );
  for (const x of posts) {
    add(
      `01_원문/게시물별/${x.id}_${safeName(x.titleOriginal)}.txt`,
      x.bodyOriginal,
    );
    add(
      `02_줄글정리/게시물별/${x.id}_${safeName(x.titleOriginal)}.txt`,
      body(x) +
        "\n첨부 대조:\n" +
        (refsByPost.get(x.id) || [])
          .map((a) => a.id + " " + a.reference + " · " + a.match.status)
          .join("\n"),
    );
  }
  add("02_줄글정리/전체_글모음.txt", all);
  add("02_줄글정리/전체_글모음.md", all);
  for (const s of p.sections) {
    const group = reading.filter((x) => x.sectionId === s.id);
    if (group.length)
      add(
        `02_줄글정리/섹션별_글모음/${s.id}_${safeName(s.name)}.md`,
        group.map(body).join("\n---\n"),
      );
  }
  // 작성자별 글모음: 파일명에는 실명을 넣지 않고 W-번호만 쓴다. 작성자 표시를 끄면 만들지 않는다.
  if (options.author !== false) {
    const writers = [...new Set(posts.map((x) => x.authorOriginal || ""))];
    if (writers.some(Boolean)) {
      const index = ["# 작성자별 글모음 목록", ""];
      writers.forEach((name, i) => {
        const id = "W-" + String(i + 1).padStart(3, "0");
        const group = reading.filter(
          (x) => (x.authorOriginal || "") === name,
        );
        const label = name || "원본에 작성자 정보 없음";
        index.push(`- ${id}.md · ${label} · 게시물 ${group.length}개`);
        add(
          `02_줄글정리/작성자별_글모음/${id}.md`,
          `# ${label}\n\n` + group.map(body).join("\n---\n"),
        );
      });
      add("02_줄글정리/작성자별_글모음/작성자_목록.md", index.join("\n") + "\n");
    }
  }
  add(
    "02_줄글정리/글_읽기.html",
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>글 읽기</title><style>body{font:16px/1.7 system-ui;max-width:900px;margin:40px auto;padding:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>글 모음 · ' +
      basis +
      "</h1><pre>" +
      escapeHtml(all) +
      "</pre></html>",
  );
  add(
    "00_안내와목록/게시물목록.csv",
    csv([
      ["ID", "제목", "섹션", "작성자", "작성일", "출처", "입력 위치"],
      ...posts.map((x) => [
        x.id,
        x.titleOriginal,
        section(x),
        x.authorOriginal,
        x.createdAtOriginal,
        x.sourceUrl,
        JSON.stringify(x.provenance),
      ]),
    ]),
  );
  add(
    "00_안내와목록/첨부파일대조표.csv",
    csv([
      [
        "첨부ID",
        "게시물ID",
        "원본 참조",
        "연결",
        "근거",
        "확보상태",
        "확보바이트",
        "출력경로",
      ],
      ...refs.map((a) => [
        a.id,
        a.postIds.join(";"),
        a.reference,
        a.match.status,
        a.match.evidence,
        a.status,
        a.bytesReceived,
        a.assetId ? pathOf(assetById.get(a.assetId)) : "",
      ]),
    ]),
  );
  add(
    "00_안내와목록/미확보자료.csv",
    csv([
      [
        "첨부ID",
        "게시물ID",
        "참조",
        "상태",
        "사유",
        "다음 행동",
      ],
      ...refs
        .filter((a) => !a.assetId && a.status !== "linked_only")
        .map((a) => [
          a.id,
          a.postIds.join(";"),
          a.reference,
          a.status + " / " + a.match.status,
          a.match.evidence,
          "원본에서 파일 확보 후 수동 연결",
        ]),
    ]),
  );
  add(
    "04_외부링크/외부링크목록.md",
    refs
      .filter((a) => a.sourceUrl)
      .map(
        (a) =>
          `${a.id} · ${a.postIds.join(",")} · ${a.sourceUrl} · ${a.status === "linked_only" ? "링크만 보관" : "앱이 내려받지 않음"}`,
      )
      .join("\n"),
  );
  const everLinked = new Set(p.attachments.map((a) => a.assetId));
  for (const f of assets) {
    if (used.has(f.id)) add(pathOf(f), f.bytes);
    else if (!everLinked.has(f.id))
      add(
        "99_미연결파일/" + f.id + "_" + safeName(f.path.split("/").at(-1)),
        f.bytes,
      );
  }
  add(
    "00_안내와목록/읽어주세요.txt",
    basis +
      "이며 전체 보드 수집은 미확인입니다. 원문/정리본/첨부/미확보 목록을 구분합니다. ZIP packed는 ZIP 포함 확인이며 디스크 저장 확인이 아닙니다. HTML·SVG·스크립트·실행파일 첨부는 보관만 하며 앱에서 실행하지 않았습니다." +
      (aliases
        ? "\n작성자 가리기: 모든 문서와 목록의 작성자 칸을 ‘작성자N’으로 바꿔 저장했습니다. 제목·본문·댓글·첨부 파일 안에 적힌 이름은 바꾸지 않았으니 공유 전에 직접 확인하세요. 이름 대응표는 저장하지 않았습니다."
        : "") +
      // ‘작성자’ 표시를 끈 것은 글모음 문서에만 해당한다. 목록과 원문 데이터에는 원문 추적을 위해 작성자 칸이 남는다는 것을 알린다.
      (options.author === false
        ? "\n작성자 표시 끔: 02_줄글정리의 글모음 문서에는 작성자 줄을 넣지 않았고 작성자별 글모음도 만들지 않았습니다." +
          (posts.some((x) => x.authorOriginal)
            ? " 원문 추적에 쓰는 00_안내와목록/게시물목록.csv와 01_원문/원문데이터.json에는 작성자 칸이 " +
              (aliases
                ? "‘작성자N’으로 들어 있습니다."
                : "원래 이름 그대로 들어 있습니다. 파일에서 이름을 빼려면 앱의 ‘작성자 이름 가리기’를 켜고 다시 저장하세요.")
            : "")
        : "") +
      (p.boards?.length > 1
        ? `\n여러 보드 합침: 보드 ${p.boards.length}개(${p.boards.map((b) => b.title).join(", ")})를 올린 순서대로 이은 자료입니다. 섹션 이름 앞의 ‘보드 이름 ›’이 어느 보드의 글인지 알려 주고, 글마다 ‘원문 위치’에 원래 파일 이름과 줄 번호가 있습니다.`
        : "") +
      (options.orderLabel
        ? `\n글모음 순서: 전체·섹션별·작성자별 글모음은 화면에서 고른 ‘${options.orderLabel}’ 순서입니다. 원문데이터.json과 게시물목록.csv는 원본 순서입니다.`
        : "") +
      (edited
        ? `\n직접 고친 정리본: 게시물 ${edited}건의 정리본은 사용자가 직접 고친 글입니다. 원문은 01_원문에 바뀌지 않은 채 있습니다.`
        : "") +
      (options.comments && posts.some((x) => x.commentsPlain)
        ? "\n댓글: 사용자가 선택해 정리본 글모음과 원문데이터.json에 댓글을 포함했습니다."
        : ""),
  );
  return files;
}
const RESULT_FILE = "00_안내와목록/수집결과.json";
const MANIFEST_FILE = "00_안내와목록/manifest.json";
export function finalize(p, assets, files, records, mode, extra = {}) {
  files.set(
    RESULT_FILE,
    utf8(
      JSON.stringify(
        {
          basis: p.coverage.basis,
          coverage: p.coverage,
          mode,
          writeFailures: records.filter((r) => r.status === "failed").length,
          ...summary(p, assets, records),
          ...extra,
        },
        null,
        2,
      ),
    ),
  );
  files.set(MANIFEST_FILE, manifestBytes(p, records, mode, extra));
}
// manifest.json의 내용. diskConfirmed는 records에 적힌 파일이 모두 저장 확인됐을 때만 true다.
function manifestBytes(p, records, mode, extra = {}) {
  return utf8(
    JSON.stringify(
      {
        schemaVersion: "1.0",
        appVersion: APP_VERSION,
        projectId: p.projectId,
        mode,
        scope: p.coverage.basis,
        diskConfirmed:
          mode === "folder" && records.every((r) => r.status === "saved"),
        ...extra,
        records,
      },
      null,
      2,
    ),
  );
}
export function totalBytes(files) {
  let size = 0;
  for (const b of files.values()) size += b.length;
  return size;
}
function zipStore(files) {
  const input = Object.create(null);
  for (const [path, bytes] of files) input[path] = bytes;
  return fflate.zipSync(input, { level: 0 });
}
export function makeZip(files) {
  if (totalBytes(files) > LIMITS.zip)
    throw Error(
      `저장할 자료가 ${sizeLabel(LIMITS.zip)}를 넘어 ZIP 하나로 만들 수 없습니다. 저장할 글의 체크를 줄여 나눠 저장하거나, 컴퓨터의 크롬·엣지에서 ‘폴더에 직접 저장’을 이용해 주세요.`,
    );
  return zipStore(files);
}

// 큰 자료 나눠 받기: ZIP 하나의 한도를 넘으면 여러 ZIP으로 나눈다.
// 1번에는 글·목록만 담고 첨부파일은 2번부터 담는다. 폴더 구조가 같아서 같은 곳에 풀면 하나로 합쳐진다.
// files는 documents()가 만든 목록(finalize 전)이다. 각 조각은 누를 때 makePartZip으로 따로 만든다.
const SPLIT_GUIDE = "00_안내와목록/나눠받기_안내.txt";
const isAttachmentPath = (path) =>
  path.startsWith("03_첨부자료/") || path.startsWith("99_미연결파일/");
export function splitPlan(p, assets, files, baseName, limit = LIMITS.zip) {
  // 안내·목록 파일과 ZIP 머리말 몫을 남겨 둔다.
  const budget = Math.floor(limit * 0.95);
  const groups = [];
  const pack = (paths, kind) => {
    let current = [],
      size = 0;
    for (const path of paths) {
      const n = files.get(path).length;
      if (current.length && size + n > budget) {
        groups.push({ kind, paths: current, bytes: size });
        current = [];
        size = 0;
      }
      current.push(path);
      size += n;
    }
    if (current.length) groups.push({ kind, paths: current, bytes: size });
  };
  const paths = [...files.keys()];
  pack(
    paths.filter((x) => !isAttachmentPath(x)),
    "글·목록",
  );
  pack(paths.filter(isAttachmentPath), "첨부파일");
  const total = groups.length;
  groups.forEach((g, i) => {
    g.part = i + 1;
    g.name = `${baseName}_${i + 1}-${total}.zip`;
    // 실제 ZIP에 들어가는 파일 수: 안내 파일 하나, 1번에는 목록 두 개(manifest·수집결과)가 더 들어간다.
    g.count = g.paths.length + (i === 0 ? 3 : 1);
  });
  // 이 목록(manifest)은 1번 ZIP에 들어간다. 1번에 든 파일만 packed이고,
  // 다른 ZIP에 들어갈 파일은 planned(받았는지는 앱이 확인하지 못함)로 적는다.
  const records = groups.flatMap((g) =>
    g.paths.map((path) => ({
      path,
      bytes: files.get(path).length,
      status: g.part === 1 ? "packed" : "planned",
      part: g.part,
      integrity: "not-checked",
      hash: null,
    })),
  );
  files.set(
    SPLIT_GUIDE,
    utf8(
      [
        `이 자료는 ZIP 하나의 한도(${sizeLabel(limit)})를 넘어 ZIP ${total}개로 나눠 받도록 만들었습니다.`,
        "",
        ...groups.map(
          (g) =>
            `${g.part}. ${g.name} · ${g.kind} · 파일 ${g.count}개 · 약 ${sizeLabel(g.bytes)}`,
        ),
        "",
        "ZIP을 모두 받아 같은 폴더에 풀면 하나의 정리 폴더가 됩니다(안의 폴더 이름이 같아 서로 합쳐집니다).",
        "첨부파일대조표.csv의 출력경로는 모두 풀어 합친 폴더 기준입니다.",
        "manifest.json에서 status가 planned인 파일은 1번이 아닌 다른 ZIP에 들어 있다는 뜻입니다. 그 ZIP을 실제로 받았는지는 앱이 확인하지 못합니다.",
      ].join("\r\n"),
    ),
  );
  finalize(p, assets, files, records, "zip-split", {
    split: {
      parts: total,
      thisPart: 1,
      names: groups.map((g) => g.name),
      filesInOtherParts: records.filter((r) => r.status === "planned").length,
    },
  });
  return groups;
}
export function makePartZip(files, group) {
  const part = new Map();
  for (const path of group.paths) part.set(path, files.get(path));
  part.set(SPLIT_GUIDE, files.get(SPLIT_GUIDE));
  if (group.part === 1)
    for (const path of [RESULT_FILE, MANIFEST_FILE])
      part.set(path, files.get(path));
  return zipStore(part);
}

// ‘작업 이어하기 파일’. 전체 게시물(체크 안 한 글 포함)과 선택·고친 글·표시 옵션·첨부 연결 상태를 담는다.
// 첨부파일 자체는 넣지 않고 이름과 크기만 적는다. 작성자 가리기를 켜도 원래 이름이 들어간다(이어서 작업하려면 필요).
// hints: 이전 이어하기 파일에서 넘어왔지만 아직 파일을 다시 올리지 않은 연결 기록.
export function workFile(p, assets, state, hints = new Map()) {
  const byId = new Map(assets.map((f) => [f.id, f]));
  return utf8(
    JSON.stringify(
      {
        kind: "padlet-organizer-work",
        workVersion: 1,
        appVersion: APP_VERSION,
        savedAt: new Date().toISOString(),
        notice:
          "엽쌤의 패들렛 정리함 ‘작업 이어하기 파일’입니다. 원문과 작성자 이름이 그대로 들어 있고 첨부파일은 들어 있지 않습니다. 앱의 ‘패들렛 게시물 파일 올리기’ 칸에 올리면 하던 곳부터 이어집니다.",
        exportName: state.exportName || "",
        options: {
          author: state.author !== false,
          date: state.date !== false,
          comments: !!state.comments,
          anonymize: !!state.anonymize,
          sort: state.sort || "",
        },
        // 문집 만들기에 적어 둔 표지·머리말과 설정.
        book: state.book || null,
        // 학생별 포트폴리오의 묶음 제목과 설정. 명단은 넣지 않는다.
        folio: state.folio || null,
        // 다시 올려야 할 첨부파일 이름. 아직 다시 올리지 않았으면 이전 파일의 목록을 그대로 넘긴다.
        assets: assets.length
          ? assets.map((f) => ({ path: f.path, size: f.bytes.length }))
          : state.pendingAssets || [],
        links: p.attachments.map((a) => {
          const f = a.assetId ? byId.get(a.assetId) : null;
          const h = f ? null : hints.get(a.id);
          return {
            id: a.id,
            match: h ? h.match : a.match?.status || "unmatched",
            asset: f
              ? { path: f.path, size: f.bytes.length }
              : h
                ? { path: h.path, size: h.size }
                : null,
          };
        }),
        project: p,
      },
      null,
      1,
    ),
  );
}
export async function writeFile(root, path, bytes) {
  let stream;
  try {
    const parts = path.split("/");
    let dir = root;
    for (const s of parts.slice(0, -1))
      dir = await dir.getDirectoryHandle(s, { create: true });
    const handle = await dir.getFileHandle(parts.at(-1), { create: true });
    stream = await handle.createWritable();
    await stream.write(bytes);
    await stream.close();
    return {
      path,
      bytes: bytes.length,
      status: "saved",
      integrity: "write-complete",
      hash: null,
    };
  } catch {
    try {
      await stream?.abort();
    } catch {}
    return {
      path,
      bytes: bytes.length,
      status: "failed",
      integrity: "not-checked",
      hash: null,
    };
  }
}
// 선택한 폴더 안에 아직 없는 이름의 새 작업 폴더만 만든다. 기존 폴더는 건드리지 않는다.
export async function createWorkFolder(parent, name) {
  for (let i = 0; i < 10; i++) {
    const candidate = name + (i ? "_" + i : "");
    try {
      await parent.getDirectoryHandle(candidate);
      continue;
    } catch (e) {
      if (e.name !== "NotFoundError") throw e;
    }
    return {
      root: await parent.getDirectoryHandle(candidate, { create: true }),
      name: candidate,
    };
  }
  throw Error(
    "같은 이름의 폴더가 이미 여러 개 있어 새 폴더를 만들지 못했습니다. ‘저장 파일 이름’을 바꿔 다시 저장해 주세요.",
  );
}
// 폴더 저장에서 쓰지 못한 파일의 목록을 덧붙이는 파일.
const FAILURE_LIST = "00_안내와목록/미확보자료.csv";
// 돌려주는 값: { name, records, saved, failed, listed }
//   records  경로마다 한 줄(같은 경로를 두 번 적지 않는다). manifest.json에도 이 목록이 들어간다.
//   saved    스트림을 닫은 것까지 확인한 서로 다른 파일의 수
//   failed   쓰지 못한 파일의 경로들
//   listed   그 가운데 폴더 안 미확보자료.csv에 적어 둔 수(목록 파일을 쓰지 못했으면 0)
export async function writeFolder(parent, name, files, p, assets) {
  const created = await createWorkFolder(parent, name);
  const root = created.root;
  name = created.name;
  const records = [];
  for (const [path, b] of files) records.push(await writeFile(root, path, b));
  const failedFirst = records.filter((r) => r.status === "failed");
  let listed = 0;
  if (failedFirst.length) {
    // 목록 파일 자신은 아래에서 다시 쓰므로 목록에 넣지 않는다.
    const rows = failedFirst.filter((r) => r.path !== FAILURE_LIST);
    const missing = files.get(FAILURE_LIST);
    files.set(
      FAILURE_LIST,
      utf8(
        // BOM을 지우지 않고 읽는다. 지우면 다시 쓴 목록의 한글이 엑셀에서 깨져 보인다.
        new TextDecoder("utf-8", { ignoreBOM: true }).decode(missing) +
          (rows.length
            ? "\r\n" +
              csv(
                rows.map((r) => [
                  "",
                  "",
                  r.path,
                  "쓰기 실패",
                  "선택한 폴더에 이 파일을 쓰지 못했습니다",
                  "권한/디스크 여유 확인 후 새 작업으로 재저장",
                ]),
              ).replace(/^\uFEFF/, "")
            : ""),
      ),
    );
    // 다시 쓴 결과로 앞의 기록을 바꾼다. 한 번 더 넣으면 같은 파일이 두 번 세어진다.
    const again = await writeFile(root, FAILURE_LIST, files.get(FAILURE_LIST));
    const at = records.findIndex((r) => r.path === FAILURE_LIST);
    if (at < 0) records.push(again);
    else records[at] = again;
    if (again.status === "saved") listed = rows.length;
  }
  finalize(p, assets, files, records, "folder");
  // 수집결과.json을 먼저 쓰고 그 결과까지 넣어 manifest를 다시 만든다. 그러지 않으면 수집결과.json만
  // 쓰지 못했을 때 폴더에 남는 manifest가 ‘모두 저장 확인’(diskConfirmed: true)이라고 적힌다.
  // manifest.json 자신의 쓰기 결과는 그 안에 적을 수 없으므로 그 사실을 파일에 밝혀 둔다.
  records.push(await writeFile(root, RESULT_FILE, files.get(RESULT_FILE)));
  files.set(
    MANIFEST_FILE,
    manifestBytes(p, records, "folder", {
      recordsNote:
        "이 파일(manifest.json) 자신의 쓰기 결과는 여기에 적을 수 없어 records에 없습니다. diskConfirmed는 records에 적힌 파일만을 말합니다.",
    }),
  );
  records.push(await writeFile(root, MANIFEST_FILE, files.get(MANIFEST_FILE)));
  return {
    name,
    records,
    saved: records.filter((r) => r.status === "saved").length,
    failed: records.filter((r) => r.status === "failed").map((r) => r.path),
    listed,
  };
}
