// 명단 대조(제출 현황): 학급 명단과 게시물의 작성자 칸(고르면 제목까지)을 견주어 누가 몇 편 냈는지 센다.
// 화면(DOM)에 의존하지 않는 계산만 둔다. 명단과 대조 결과는 게시물 자료에 쓰지 않는다. 원문의 작성자 칸은 그대로다.
// 이름이 같으면 같은 사람으로 볼 뿐 누구인지 확인하는 기능이 아니다. 판단 근거(kind)를 결과에 함께 남긴다.
export const ROSTER_LIMIT = 200;
export const NAME_LIMIT = 40;

// 표에서 붙여 넣을 때 딸려 오는 머리글. 이름으로 세지 않는다.
const HEADER_WORDS = new Set(["이름", "성명", "학생", "학생명", "학생이름", "번호", "번", "학번", "name", "no", "no."]);

// 견줄 때 쓰는 열쇠: 자모가 풀린 한글을 합치고(NFC), 빈칸·보이지 않는 글자를 없애고, 영문은 소문자로 맞춘다.
export const nameKey = (value) =>
  String(value ?? "")
    .normalize("NFC")
    .replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, "")
    .toLowerCase();

// 붙여 넣은 글에서 명단을 읽는다. 한 줄에 한 명, 또는 쉼표로 구분. 앞의 번호(“3”, “3.”, “3번”)는 번호로 떼어 둔다.
// 학번처럼 긴 번호(“20301 김하늘”)도 통째로 번호로 보고, “1학년 3반 4번 김하늘”의 학년·반은 이름에 붙이지 않는다.
// 표에서 복사한 줄(탭으로 나뉜 칸)은 숫자만 있는 칸을 건너뛰고 첫 글자 칸을 이름으로 본다.
export function parseRoster(raw) {
  const students = [],
    notes = [];
  let tooLong = 0,
    overflow = 0;
  const add = (no, name) => {
    name = name.normalize("NFC").replace(/\s+/g, " ").trim();
    if (!name || /^\d+$/.test(name) || HEADER_WORDS.has(nameKey(name))) return;
    if ([...name].length > NAME_LIMIT) return void tooLong++;
    if (students.length >= ROSTER_LIMIT) return void overflow++;
    students.push({ no, name, key: nameKey(name) });
  };
  const entry = (piece) => {
    // 앞의 “N학년”, “N반”을 먼저 떼고, 이어지는 숫자(자릿수 제한 없이 통째로, “3-4” 같은 반-번호 포함)를 번호로 본다.
    // 학년·반 표기는 숫자에 바로 붙어 있고 뒤가 빈칸·숫자·줄 끝일 때만이다(띄어 쓴 “3 반 4번”은 뒤에 번호가 올 때만).
    // “1 반기문”, “1반기문”, “1 학년초”처럼 번호 뒤에 ‘반’·‘학년’으로 시작하는 이름이 오면 이름에서 떼어 내지 않는다.
    // 번호 뒤의 ‘번’도 숫자에 바로 붙어 있거나(“3번 박산”) 띄어 쓴 뒤 빈칸이 올 때만(“3 번 박산”) 번호 표시다.
    // “1 번개”처럼 띄어 쓴 뒤 ‘번’으로 시작하는 이름은 그대로 둔다.
    const m =
      /^\s*((?:\d{1,2}(?:학년(?=\s|\d|$)|\s+학년(?=\s*\d))\s*)?(?:\d{1,2}(?:반(?=\s|\d|$)|\s+반(?=\s*\d))\s*)?)[([]?\s*(?:(\d{1,10}(?:-\d{1,3})?)(?!\d)(?:\s*[)\]])?(?:번|\s+번(?=\s|$)|\s*[.:·-])?)?\s*(.*)$/s.exec(
        piece,
      );
    if (m && (m[1] || m[2]) && m[3].trim()) add(m[2] || "", m[3]);
    else add("", piece);
  };
  for (const line of String(raw ?? "").split(/\r\n?|\n/)) {
    if (!line.trim()) continue;
    if (line.includes("\t")) {
      const cells = line.split("\t").map((c) => c.trim());
      const no = /^\d{1,10}$/.test(cells[0]) ? cells[0] : "";
      const name = cells.find((c) => c && !/^\d+$/.test(c));
      if (name) no ? add(no, name) : entry(name);
    } else for (const piece of line.split(/[,;，、]/)) entry(piece);
  }
  const seen = new Map();
  for (const s of students) seen.set(s.key, (seen.get(s.key) || 0) + 1);
  for (const s of students) s.dup = seen.get(s.key) > 1;
  const dupNames = [...new Set(students.filter((s) => s.dup).map((s) => s.name))];
  if (dupNames.length)
    notes.push(`명단에 같은 이름이 여러 번 있습니다(${dupNames.join(", ")}). 누구의 글인지 가릴 수 없어 ‘확인 필요’로 표시합니다.`);
  if (tooLong) notes.push(`${NAME_LIMIT}자를 넘는 줄 ${tooLong}개는 이름으로 보지 않았습니다.`);
  if (overflow) notes.push(`명단은 ${ROSTER_LIMIT}명까지 읽습니다. 뒤의 ${overflow}명은 빠졌습니다.`);
  return { students, notes };
}

// 게시물과 명단을 견준다.
//   useTitle  작성자 칸에서 못 찾은 글은 제목에 적힌 이름으로 찾는다.
//   manual    교사가 직접 정한 연결. Map(작성자 열쇠 → 학생 열쇠, 또는 ""(명단에 없는 사람))
// 판단 근거(kind): exact(같은 이름) · contains(작성자 표기 안에 이름이 들어 있음) · title(제목에 이름이 있음) · manual(직접 정함)
export function matchRoster(posts, students, { useTitle = false, manual = new Map() } = {}) {
  const byKey = new Map();
  for (const s of students) if (!byKey.has(s.key)) byKey.set(s.key, { name: s.name, postIds: [], kinds: new Set() });
  // 글자 하나짜리 이름은 다른 낱말에 우연히 들어 있기 쉬워 ‘들어 있음’ 판단에는 쓰지 않는다.
  const searchable = [...byKey.keys()].filter((k) => [...k].length >= 2);
  const namesIn = (textKey) => {
    const hits = searchable.filter((k) => textKey.includes(k));
    // “김하”와 “김하늘”이 함께 걸리면 더 긴 쪽만 남긴다.
    return hits.filter((k) => !hits.some((o) => o !== k && o.includes(k)));
  };
  const authors = new Map(); // 작성자 표기별 묶음(같은 이름으로 연결된 것은 넣지 않는다)
  const authorGroup = (aKey, label) => {
    if (!authors.has(aKey)) authors.set(aKey, { key: aKey, label, count: 0, unmatched: 0, postIds: [], kind: "unmatched", student: null, candidates: [] });
    return authors.get(aKey);
  };
  const noAuthor = { count: 0, unmatched: 0, postIds: [] };
  let matchedPosts = 0,
    titleMatches = 0,
    withAuthor = 0;

  for (const p of posts) {
    const label = String(p.authorOriginal ?? "").trim();
    const aKey = nameKey(label);
    let hit = null,
      kind = null,
      blocked = false,
      group = null;
    if (aKey) {
      withAuthor++;
      if (manual.has(aKey)) {
        const target = manual.get(aKey);
        group = authorGroup(aKey, label);
        if (target && byKey.has(target)) {
          hit = target;
          kind = "manual";
          group.kind = "manual";
          group.student = byKey.get(target).name;
        } else {
          blocked = true; // ‘명단에 없는 사람’으로 정했으면 제목으로도 찾지 않는다.
          group.kind = "excluded";
        }
      } else if (byKey.has(aKey)) {
        hit = aKey;
        kind = "exact";
      } else {
        group = authorGroup(aKey, label);
        const found = namesIn(aKey);
        if (found.length === 1) {
          hit = found[0];
          kind = "contains";
          group.kind = "contains";
          group.student = byKey.get(hit).name;
        } else if (found.length > 1) {
          group.kind = "ambiguous";
          group.candidates = found.map((k) => byKey.get(k).name);
        }
      }
    } else noAuthor.count++;
    if (!hit && !blocked && useTitle) {
      const found = namesIn(nameKey(p.titleOriginal));
      if (found.length === 1) {
        hit = found[0];
        kind = "title";
        titleMatches++;
      }
    }
    if (group) {
      group.count++;
      group.postIds.push(p.id);
    }
    if (hit) {
      matchedPosts++;
      byKey.get(hit).postIds.push(p.id);
      byKey.get(hit).kinds.add(kind);
    } else if (group) group.unmatched++;
    else {
      noAuthor.unmatched++;
      noAuthor.postIds.push(p.id);
    }
  }

  const rows = students.map((s) => {
    const m = byKey.get(s.key);
    const count = m.postIds.length;
    return {
      no: s.no,
      name: s.name,
      key: s.key,
      dup: !!s.dup,
      count,
      postIds: m.postIds,
      kinds: [...m.kinds],
      // 같은 이름이 둘 이상이면 글이 있어도 누구 것인지 알 수 없다.
      status: count ? (s.dup ? "check" : "done") : "none",
    };
  });
  const tally = (status) => rows.filter((r) => r.status === status).length;
  return {
    students: rows,
    authors: [...authors.values()],
    noAuthor,
    summary: {
      roster: rows.length,
      done: tally("done"),
      none: tally("none"),
      check: tally("check"),
      posts: posts.length,
      withAuthor,
      matchedPosts,
      unmatchedPosts: posts.length - matchedPosts,
      titleMatches,
    },
  };
}

const STATUS_LABEL = { done: "냄", none: "안 냄", check: "확인 필요(같은 이름)" };
const KIND_LABEL = { exact: "", contains: "작성자 표기에 이름이 들어 있음", title: "제목에 적힌 이름", manual: "직접 연결함" };
export const statusLabel = (status) => STATUS_LABEL[status];
export const kindNote = (kinds) =>
  kinds
    .map((k) => KIND_LABEL[k])
    .filter(Boolean)
    .join(" · ");

// 복사·CSV용 표. 첫 줄은 머리글이다. 연결하지 못한 작성자는 표 아래에 따로 적는다.
export function rosterTable(result) {
  const rows = [["번호", "이름", "낸 글 수", "상태", "비고"]];
  for (const s of result.students) rows.push([s.no, s.name, String(s.count), STATUS_LABEL[s.status], kindNote(s.kinds)]);
  const loose = result.authors.filter((a) => a.unmatched);
  if (loose.length || result.noAuthor.unmatched) {
    rows.push([], ["", "명단과 연결하지 못한 글", "", "", ""]);
    for (const a of loose)
      rows.push(["", a.label, String(a.unmatched), a.kind === "excluded" ? "명단에 없는 사람으로 정함" : "명단에서 찾지 못함", a.candidates.length ? "명단의 이름 여러 개가 들어 있음: " + a.candidates.join(", ") : ""]);
    if (result.noAuthor.unmatched) rows.push(["", "(작성자 칸이 빈 글)", String(result.noAuthor.unmatched), "", ""]);
  }
  return rows;
}

// 표 계산 프로그램에 붙여 넣을 글(탭 구분). 수식으로 읽힐 수 있는 칸은 앞에 작은따옴표를 붙인다.
export function rosterText(result) {
  const cell = (v) => {
    let s = String(v ?? "").replace(/[\t\r\n]+/g, " ");
    if (/^[\s]*[=+@-]/.test(s)) s = "'" + s;
    return s;
  };
  return rosterTable(result)
    .map((row) => row.map(cell).join("\t"))
    .join("\n");
}
