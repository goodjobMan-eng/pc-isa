/**
 * PC 이사 도우미 — 업무 낱말 모으기 (구글 Apps Script)
 *
 * 받는 것: 업무 이름, 파일 제목(사람 이름은 가린 것), 자주 나오는 낱말 10개.
 * 받지 않는 것: 문서 내용, 학교·선생님 이름, IP, 구글 계정.
 *
 * 배포 방법
 * 1. 구글 시트를 하나 만들고 [확장 프로그램 > Apps Script]를 엽니다.
 * 2. 이 파일 내용을 모두 붙여 넣고 저장합니다.
 * 3. [배포 > 새 배포 > 유형: 웹 앱]
 *    - 다음 사용자 인증 정보로 실행: 나
 *    - 액세스 권한이 있는 사용자: 모든 사용자
 * 4. 나온 웹 앱 주소(https://script.google.com/macros/s/.../exec)를
 *    index.html 맨 위쪽의 COLLECT_URL='' 안에 넣습니다.
 *
 * 시트 '모음'에 한 줄씩 쌓이고, 앱은 GET으로 업무별 대표 낱말을 받아 갑니다.
 */
const SHEET = '모음';
const WORD_RE = /^[가-힣a-z]{2,12}$/;

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.insertSheet(SHEET);
    sh.appendRow(['날짜', '업무', '낱말', '제목']);
  }
  return sh;
}

// 시트 수식으로 읽히지 않게 (=, +, -, @로 시작하면 앞에 ' 를 붙인다)
const cell_ = s => {
  s = String(s || '').replace(/[\r\n\t]+/g, ' ').trim();
  return /^[=+\-@]/.test(s) ? "'" + s : s;
};

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    const task = String(d.task || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const words = (Array.isArray(d.words) ? d.words : []).map(String).filter(w => WORD_RE.test(w)).slice(0, 15);
    const titles = (Array.isArray(d.titles) ? d.titles : []).map(t => String(t).slice(0, 60)).slice(0, 10);
    if (!task || !words.length) return out_({ ok: false });
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      sheet_().appendRow([Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'), cell_(task), words.join(' '), cell_(titles.join(' | '))]);
    } finally { lock.releaseLock(); }
    CacheService.getScriptCache().remove('tasks');
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false });
  }
}

/* 업무별 대표 낱말: 같은 업무로 보낸 낱말을 세고, 여러 업무에 두루 나오는 낱말은 뺀다 */
function doGet() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('tasks');
  if (hit) return out_(JSON.parse(hit));
  const rows = sheet_().getDataRange().getValues().slice(1);
  const byTask = {}, name = {};
  for (const r of rows) {
    const t = String(r[1] || '').replace(/^'/, '').trim();
    if (!t) continue;
    const key = t.replace(/\s+/g, '');
    name[key] = name[key] || t;
    const c = byTask[key] || (byTask[key] = {});
    for (const w of String(r[2] || '').split(/\s+/)) if (WORD_RE.test(w)) c[w] = (c[w] || 0) + 1;
  }
  const keys = Object.keys(byTask), spread = {};
  for (const k of keys) for (const w of Object.keys(byTask[k])) spread[w] = (spread[w] || 0) + 1;
  const tooCommon = w => keys.length >= 5 && spread[w] / keys.length >= 0.4;
  const tasks = keys.map(k => ({
    task: name[k],
    words: Object.entries(byTask[k]).filter(([w]) => !tooCommon(w)).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([w]) => w)
  })).filter(x => x.words.length);
  const res = { tasks };
  cache.put('tasks', JSON.stringify(res), 3600);
  return out_(res);
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
