/* PC 이사 도우미 — 정리 엔진
   1) 이름이 비슷한 파일(최종·수정·복사본·날짜만 다른 것)을 묶는다(similar)
   2) 파일마다 부서·업무·날짜를 추측한다(guess, dateOf, period)
   3) 백업할 때 쓸 폴더 경로를 만든다(folderOf) */
(function (root) {
  'use strict';

  // ---------- 1. 비슷한 이름 묶기 ----------
  // 긴 낱말부터 지워야 '최최종'이 '최종'보다 먼저 빠진다
  const VER_KO = ['진짜최종', '최최종', '최종본', '최종', '수정본', '수정안', '수정', '완성본', '완성',
    '확정본', '확정', '제출용', '원본', '사본', '복사본', '백업', '초안', '검토본', '검토', '보완', '새파일'];
  const VER_EN = /(^|[^a-z])(final|copy|new|old|rev|draft|edit(?:ed)?)(?![a-z])/g;
  const DOC_CATS = new Set(['hwp', 'office', 'pdf', 'text']);

  function stem(name) {
    let s = String(name).normalize('NFC').toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '');
    s = s.replace(/-\s*복사본/g, ' ').replace(/\s*[(\[]\d{1,3}[)\]]/g, ' ');
    // 날짜: 2024.12.03 / 2024-12-3 / 2024년 12월 3일 / 20241203 / 241203 / 12월 3일
    s = s.replace(/(19|20)\d{2}\s*[.\-_\/년]\s*\d{1,2}\s*[.\-_\/월]\s*\d{1,2}\s*일?/g, ' ');
    s = s.replace(/(^|\D)(?:19|20)?\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?!\d)/g, '$1 ');
    s = s.replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, ' ');
    // 버전: v2, ver1.3, rev3, 2차, 3차수정
    s = s.replace(/(^|[^a-z])(?:v|ver\.?|rev\.?)\s*\d+(?:\.\d+)*/g, '$1 ');
    s = s.replace(/\d+\s*차(?:\s*수정)?/g, ' ');
    for (const w of VER_KO) s = s.split(w).join(' ');
    s = s.replace(VER_EN, '$1 ');
    s = s.replace(/[\s_\-.,()\[\]{}~!@#$%^&+=·'"]+/g, ' ').trim();
    // 끝에 붙은 1~2자리 번호(계획서2, 계획서 3)는 버전으로 본다
    s = s.replace(/(?<=[가-힣a-z ])\s?\d{1,2}$/, '').trim();
    return s.replace(/\s+/g, '');
  }

  function bigrams(s) { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const b = s.slice(i, i + 2); m.set(b, (m.get(b) || 0) + 1) } return m }
  function dice(a, b) {
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    const A = bigrams(a), B = bigrams(b); let n = 0;
    for (const [k, v] of A) n += Math.min(v, B.get(k) || 0);
    return 2 * n / (a.length - 1 + b.length - 1);
  }

  const dirOf = p => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i) };

  /* files: [{id,name,path,cat,size,mtime,ext}] → [{key,label,files:[...]}], 2개 이상인 묶음만 */
  function similar(files) {
    const byKey = new Map();
    for (const f of files) {
      if (!DOC_CATS.has(f.cat)) continue;
      const k = stem(f.name);
      if (!k) continue;
      // '공문', '자료'처럼 짧고 흔한 이름은 같은 폴더 안에서만 묶는다
      const key = k.length >= 4 ? k : dirOf(f.path) + '|' + k;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(f);
    }
    // 이름이 거의 같은 묶음끼리 합치기 (오타·띄어쓰기·낱말 한두 개 차이)
    const keys = [...byKey.keys()], parent = new Map(keys.map(k => [k, k]));
    const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k) } return k };
    const buckets = new Map();
    for (const k of keys) { if (k.includes('|') || k.length < 6) continue; const b = k.slice(0, 2); if (!buckets.has(b)) buckets.set(b, []); buckets.get(b).push(k) }
    for (const list of buckets.values()) {
      if (list.length > 600) continue;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (Math.abs(a.length - b.length) > Math.max(2, a.length * 0.2)) continue;
        if (dice(a, b) >= 0.85) parent.set(find(a), find(b));
      }
    }
    const merged = new Map();
    for (const k of keys) { const r = find(k); if (!merged.has(r)) merged.set(r, []); merged.get(r).push(...byKey.get(k)) }
    const out = [];
    for (const [key, all] of merged) {
      if (all.length < 2) continue;
      // 내용을 읽은 파일끼리 내용이 많이 다르면(자료1·자료2처럼) 같은 문서의 버전이 아니므로 나눈다.
      // 내용을 못 읽은 파일은 이름만 보고 묶는다
      const up = all.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i };
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i].sample, b = all[j].sample;
        if (!a || !b || dice(a, b) >= 0.4) up[top(i)] = top(j);
      }
      const parts = new Map();
      all.forEach((f, i) => { const r = top(i); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(f) });
      let n = 0;
      for (const fs of parts.values()) {
        if (fs.length < 2) continue;
        fs.sort((a, b) => b.mtime - a.mtime);
        out.push({ key: key + '#' + (n++), label: fs[0].name.replace(/\.[^.]+$/, ''), files: fs });
      }
    }
    // 파일이 많은 묶음, 최근 묶음 먼저
    return out.sort((a, b) => b.files.length - a.files.length || b.files[0].mtime - a.files[0].mtime);
  }

  /* 이름 속 날짜가 서로 다르면(회의록_1203, 회의록_1210) 버전이 아니라 다른 문서일 수 있다 */
  function datedApart(files) {
    const ds = new Set();
    for (const f of files) { const r = dateOf(f.name, 0); if (r.from === 'name') ds.add(r.d.getTime()) }
    return ds.size > 1;
  }

  /* 추천: 확장자마다 가장 최근 것 하나 (hwp와 pdf가 같이 있으면 둘 다 남김).
     이름 속 날짜가 서로 다르면 모두 남김 */
  function recommend(files) {
    if (datedApart(files)) return new Set(files.map(f => f.id));
    const seen = new Set(), keep = new Set();
    for (const f of [...files].sort((a, b) => b.mtime - a.mtime)) {
      const fam = f.ext === 'hwpx' ? 'hwp' : f.ext === 'docx' ? 'doc' : f.ext === 'xlsx' ? 'xls' : f.ext === 'pptx' ? 'ppt' : f.ext;
      if (!seen.has(fam)) { seen.add(fam); keep.add(f.id) }
    }
    return keep;
  }

  // ---------- 2. 부서·업무 추측 ----------
  // [업무, 기본 부서, 낱말들] — 103개 초등학교 업무분장표에서 뽑은 업무 유형 63개 + 분장표에 없는 교사 개인 업무 4개
  const TASKS = [
    ['보건교육(수업)', '보건실', ['보건교육', '보건수업']],
    ['성교육', '보건실', ['성교육', '성폭력예방', '성희롱', '양성평등', '성인지']],
    ['흡연·약물예방교육', '보건실', ['흡연', '금연', '약물오남용', '음주예방', '약물']],
    ['영양·식생활교육', '급식실', ['영양교육', '식생활', '영양상담']],
    ['독서교육', '도서관', ['독서교육', '독서토론', '한학기한권', '독서행사', '책읽', '독서']],
    ['정보이용·미디어교육', '도서관', ['정보이용교육', '미디어리터러시', '미디어교육']],
    ['상담교육(집단)', '진로상담부', ['집단상담', '상담교육', '또래상담']],
    ['생명존중·자살예방교육', '진로상담부', ['생명존중', '자살예방']],
    ['학교폭력예방교육', '생활인권부', ['학교폭력예방교육', '학폭예방교육', '학교폭력예방', '어울림']],
    ['안전교육(7대)', '생활인권부', ['안전교육', '생활안전', '교통안전', '재난안전', '7대안전']],
    ['민주시민·인성교육', '생활인권부', ['민주시민', '인성교육', '인권교육', '인성']],
    ['통일·독도·다문화교육', '교육연구부', ['통일교육', '독도', '다문화교육', '세계시민', '다문화']],
    ['환경·생태교육', '과학부', ['환경교육', '생태', '기후']],
    ['진로교육', '진로상담부', ['진로교육', '진로체험', '진로']],
    ['정보·SW·AI교육', '정보부', ['정보교육', 'sw', '소프트웨어', 'ai교육', '인공지능', '코딩', '디지털']],
    ['과학·발명·영재교육', '과학부', ['과학교육', '발명', '영재', '과학의날', '탐구대회', '과학실', '과학행사']],
    ['체육교육·스포츠클럽', '체육부', ['스포츠클럽', '체육교육', 'paps', '팝스', '건강체력', '생존수영', '수영교육', '체육행사']],
    ['문화예술교육', '교육연구부', ['문화예술', '예술교육', '예술강사', '오케스트라', '합창', '음악회', '미술관']],
    ['기초학력', '교육연구부', ['기초학력', '두드림', '학습지원', '한글교육', '보정']],
    ['학생자치', '생활인권부', ['학생자치', '전교어린이회', '학생회', '어린이회', '다모임', '선거', '임원선거', '회장선거', '임원선출', '전교회장', '부회장', '선거관리', '투표', '후보', '공약', '당선', '선거공보']],
    ['동아리', '교육연구부', ['동아리']],
    ['특수교육', '특수교육부', ['특수교육', '통합교육', '개별화', '특수학급', 'iep', '장애이해']],
    ['영어·외국어교육', '교육연구부', ['원어민', '외국어', '영어교육', '영어캠프', '영어체험', '영어마을']],
    ['교육과정 편성·운영', '교무기획부', ['교육과정', '시간표', '학교자율시간', '창의적체험', '창체', '진도표', '시수', '학사일정', '학교교육계획']],
    ['학생평가·성적', '교육연구부', ['학생평가', '수행평가', '지필', '성취도평가', '진단평가', '평가계획', '평가결과', '통지표', '성취기준', '성적']],
    ['수업공개·장학·연수', '교육연구부', ['장학', '수업공개', '교원연수', '교직원연수', '학습공동체', '전학공', '연수', '공개수업', '수업나눔', '컨설팅', '교원능력개발']],
    ['현장체험·수련활동', '교무기획부', ['현장체험', '체험학습', '수련활동', '수학여행', '숙박형', '수련회']],
    ['학교행사(입학·졸업·운동회)', '교무기획부', ['입학식', '졸업식', '졸업', '운동회', '체육대회', '학예회', '축제', '입학', '기념식', '행사']],
    ['방과후·늘봄 기획', '방과후부', ['방과후', '늘봄', '돌봄']],
    ['학생맞춤통합지원', '교육복지부', ['학생맞춤형통합지원', '맞춤통합지원', '학맞통']],
    ['교육복지', '교육복지부', ['교육복지', '복지', '장학금', '교육급여', '저소득']],
    ['학교폭력 사안처리', '생활인권부', ['사안처리', '사안조사', '전담기구', '학교폭력', '학폭', '심의위원회']],
    ['생활지도·생활교육', '생활인권부', ['생활지도', '생활교육', '생활규정', '생활인권', '선도']],
    ['학부모 상담·교육', '교무기획부', ['학부모상담', '학부모교육', '학부모연수']],
    ['응급처치·건강관리', '보건실', ['응급처치', '보건실', '건강관리', '투약', '환자', '건강상담']],
    ['감염병 관리', '보건실', ['감염병', '전염병', '방역', '예방접종']],
    ['건강검사', '보건실', ['건강검사', '건강검진', '신체검사', '체격검사', '구강검진', '시력']],
    ['개인상담·위기관리', '진로상담부', ['개인상담', '위기학생', 'wee', '위클래스', '심리검사', '상담실', '상담']],
    ['급식 운영·위생', '급식실', ['급식', '식단', '검수', '조리', '식재료', '위생관리']],
    ['도서관 운영', '도서관', ['도서관', '도서실', '장서', '대출']],
    ['특수교육 대상 지원', '특수교육부', ['특수교육대상', '치료지원', '보조인력']],
    ['정서행동특성검사', '보건실', ['정서·행동', '정서행동']],
    ['건강기록부·NEIS건강', '보건실', ['건강기록부', '건강기록']],
    ['환경위생(공기질·수질·정수기)', '보건실', ['공기질', '미세먼지', '수질', '정수기', '먹는물', '환경위생']],
    ['안전공제회', '생활인권부', ['공제회', '안전공제']],
    ['법정 안전점검·소방훈련', '생활인권부', ['안전점검', '소방', '민방위', '재난대비', '대피훈련', '화재', '비상대피', '대피로', '대피', '피난', '비상구', '재난훈련', '지진', '소화기', '안전훈련', '재난대응', '비상연락망']],
    ['CCTV', '정보부', ['cctv', '씨씨티비', '영상정보']],
    ['교과서', '교무기획부', ['교과서', '교과용도서']],
    ['도서 구입·등록·폐기', '도서관', ['도서구입', '도서구매', '도서선정', '도서등록', '도서정리', '도서폐기', 'dls', '독서로']],
    ['급식비·우유급식 정산', '급식실', ['우유급식', '급식비', '무상급식', '우유']],
    ['출결·학적', '교무기획부', ['출결', '출석', '결석', '학적', '전출입', '취학', '전입', '전출']],
    ['NEIS·학교생활기록부', '교무기획부', ['neis', '나이스', '생활기록부', '생기부', '학생부', '행발', '행동특성']],
    ['정보공시·통계', '정보부', ['정보공시', '통계', '학교알리미']],
    ['개인정보·정보보안', '정보부', ['개인정보', '정보보안', '보안점검', '정보보호']],
    ['기자재·전산기기 관리', '정보부', ['기자재', '전산', '태블릿', '크롬북', '스마트기기']],
    ['홈페이지·홍보', '정보부', ['홈페이지', '홍보', '보도자료', 'sns']],
    ['학교운영위원회', '교무기획부', ['학교운영위원회', '학운위', '운영위원회', '운영위원', '선출관리위원회', '선출관리', '학부모위원', '교원위원', '지역위원', '위원선출', '위원선거']],
    ['학부모회 운영', '교무기획부', ['학부모회', '학부모총회', '학부모회장', '녹색어머니', '학부모폴리스']],
    ['공문·문서', '교무기획부', ['공문', '문서접수', '문서관리', '기록물']],
    ['예산·품의·회계', '행정실', ['예산', '품의', '에듀파인', '정산', '결산', '회계', '지출', '견적']],
    ['물품·시설 관리', '행정실', ['물품', '시설', '비품', '자산', '교구']],
    ['학교평가·보고', '교무기획부', ['학교평가', '자체평가', '실적보고']],
    ['강사·인력 채용관리', '교무기획부', ['강사채용', '강사관리', '강사선발', '채용', '인력관리']],
    ['인사·복무', '교무기획부', ['복무', '출장', '연가', '성과급', '근무상황', '호봉', '전보', '인사자문', '교원인사']],
    ['가정통신문', '교무기획부', ['가정통신문', '통신문', '안내장', '동의서', '회신서']],
    ['학급운영', '학년부', ['학급', '명렬', '자리배치', '청소당번', '1인1역', '알림장', '학급경영', '생일']],
    // 시험지·평가지는 수업자료와 따로 모은다 (평가 계획·결과 같은 업무 문서는 '학생평가·성적')
    ['시험지', '학년부', ['단원평가', '시험지', '형성평가', '문제지', '답안지', '정답지', '쪽지시험', '학력평가', '평가지', '서술형평가', '기출', '시험문제', '수행평가지', '평가도구', '평가문항', '채점기준', '루브릭']],
    ['수업자료', '학년부', ['수업', '학습지', '활동지', '지도안', '교수학습', '차시', '국어', '수학', '사회', '과학', '영어', '도덕', '음악', '미술', '체육', '실과', '창체', '통합교과', '바른생활', '슬기로운생활', '즐거운생활', '받아쓰기', '프로젝트', '놀이']]
  ];
  // 폴더 이름에 부서가 보이면 그걸 먼저 쓴다
  const DEPT_RE = /((?:교무|기획|교무기획|교육과정|연구|교육연구|혁신|생활|인권|생활인권|생활지도|안전|인성|정보|정보과학|과학|체육|체육건강|보건|방과후|돌봄|늘봄|진로|상담|진로상담|교육복지|복지|학년)[가-힣]{0,4}부)|행정실|교무실|보건실|급식실|상담실/;
  const GRADE_RE = /([1-6])\s*학년/;
  const DEPTS = ['교무기획부', '교육연구부', '생활인권부', '진로상담부', '교육복지부', '정보부', '과학부', '체육부', '방과후부', '특수교육부', '보건실', '급식실', '도서관', '학년부', '행정실'];
  // 학교마다 부르는 이름이 달라서 고를 수 있게 보여 줄 이름들
  const DEPT_NAMES = ['교무부', '교무기획부', '교육과정부', '교무학사부', '연구부', '교육연구부', '혁신연구부', '교육혁신부',
    '생활인권부', '생활교육부', '학생생활부', '인성인권부', '생활안전부', '학생안전부', '정보부', '정보과학부', '디지털교육부', '미래교육부',
    '과학부', '과학정보부', '체육부', '체육건강부', '방과후부', '늘봄지원실', '돌봄교실', '진로상담부', '진로진학부', '교육복지부',
    '특수교육부', '보건실', '급식실', '도서관', '상담실', '학년부', '1학년', '2학년', '3학년', '4학년', '5학년', '6학년', '행정실'];
  const TASK_DEPT = Object.fromEntries(TASKS.map(t => [t[0], t[1]]));

  // ---------- 업무 안의 작은 묶음 (예: 학생자치/선거) ----------
  const SUBTOPICS = {
    '학생자치': [['선거', ['선거', '투표', '후보', '공약', '당선', '임원선출', '개표']]],
    '현장체험·수련활동': [['수학여행', ['수학여행']], ['수련활동', ['수련활동', '수련회', '수련원', '야영']], ['교외체험학습', ['교외체험', '학교장허가', '가정체험']], ['숙박형', ['숙박형', '숙박']]],
    '학교운영위원회': [['위원 선출', ['선출관리', '위원선출', '위원선거', '선출', '선거', '투표', '후보']]],
    '체육교육·스포츠클럽': [['생존수영', ['생존수영', '수영교육', '수영']], ['스포츠클럽', ['스포츠클럽']], ['PAPS', ['paps', '팝스', '건강체력']]],
    '학교행사(입학·졸업·운동회)': [['입학식', ['입학식', '입학']], ['졸업식', ['졸업식', '졸업']], ['운동회', ['운동회', '체육대회']], ['학예회', ['학예회', '발표회', '축제']]],
  };
  function subOf(task, name, text) {
    const L = SUBTOPICS[task];
    if (!L) return '';
    const n = String(name || '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
    const t = text ? String(text).slice(0, 5000).normalize('NFC').toLowerCase().replace(/\s+/g, '') : '';
    for (const [sub, ws] of L) if (ws.some(w => n.includes(w)) || ws.filter(w => t.includes(w)).length >= 2) return sub;
    return '';
  }

  // ---------- 교과 찾기 (수업자료·시험지를 교과별로) ----------
  const SUBJECTS = [
    ['국어', ['국어', '받아쓰기', '맞춤법', '독해', '띄어쓰기', '문법']],
    ['수학', ['수학', '연산', '분수', '곱셈', '나눗셈', '도형', '구구단']],
    ['사회', ['사회', '역사', '지리']],
    ['과학', ['과학', '실험']],
    ['영어', ['영어', 'english', '파닉스', '알파벳']],
    ['도덕', ['도덕']],
    ['음악', ['음악', '리코더', '계이름']],
    ['미술', ['미술']],
    ['체육', ['체육']],
    ['실과', ['실과']],
    ['창체', ['창체', '창의적체험']],
    ['통합교과', ['통합교과', '바른생활', '슬기로운생활', '즐거운생활']]
  ];
  /* 이름 → 폴더 → 내용 순서로 교과를 찾는다. 이름·폴더에서는 가장 앞에 나온 교과, 내용에서는 세 번 넘게 나온 것 중 가장 많은 교과 */
  function subjectOf(name, path, text) {
    const first = str => {
      let best = null, at = Infinity;
      for (const [sj, ws] of SUBJECTS) for (const w of ws) { const k = str.indexOf(w); if (k >= 0 && k < at) { at = k; best = sj } }
      return best;
    };
    const n = String(name || '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
    const hit = first(n);
    if (hit) return hit;
    const folders = String(path || '').normalize('NFC').toLowerCase().replace(/\s+/g, '').split('/').slice(0, -1);
    for (let i = folders.length - 1; i >= 0; i--) { const h = first(folders[i]); if (h) return h }
    if (text) {
      const t = String(text).slice(0, 8000).normalize('NFC').toLowerCase().replace(/\s+/g, '');
      let best = null, bc = 3;
      for (const [sj, ws] of SUBJECTS) { let c = 0; for (const w of ws) c += t.split(w).length - 1; if (c > bc) { bc = c; best = sj } }
      if (best) return best;
    }
    return '교과 모름';
  }

  // ---------- 업무분장표 읽기 ----------
  /* 분장표 글자에서 '부서 칸'을 만나면 그 뒤에 나오는 업무 문구를 그 부서의 일로 센다.
     칸·문단·줄·쉼표 하나하나를 한 덩어리로 보고, 덩어리의 첫 낱말이 부서 이름(○○부, 행정실 등, N학년)이면 지금 부서를 바꾼다.
     업무는 유형 낱말로 찾는데, 긴 낱말이 먼저 자리를 차지한다('학교폭력예방교육' 안의 '학교폭력'은 다시 세지 않음).
     반환: { map: {업무: 부서}, depts: [부서…], hits: 센 횟수 } — 사람 이름 같은 다른 내용은 쓰지도 남기지도 않는다 */
  const DEPT_NOT = new Set(['교육부', '일부', '내부', '외부', '전부', '세부', '본부', '간부', '각부', '상부', '하부', '담당부', '학부', '해당부', '소속부', '주관부', '전담부', '협조부', '관련부', '행정안전부', '보건복지부', '여성가족부', '학생부', '생기부', '장부', '대장부', '교육기부', '거부', '등교거부', '등록부', '기록부']);
  // 운동부·방송부 같은 학생 동아리, ○○기록부 같은 서류는 부서가 아니다
  const CLUB = /(축구|야구|농구|배구|육상|유도|태권도|씨름|수영|탁구|배드민턴|핸드볼|피구|줄넘기|체조|운동|방송|도서|합창|관현악|오케스트라|밴드|댄스|기자|미술|과학|발명|로봇|영재)부$|기록부$|대장부$|기부$|명부$|배부$|분부$/;
  // 교무실·상담실·위클래스는 '특별실 관리' 칸에 자주 나오는 방 이름이라 부서로 보지 않는다
  const ROOM_DEPT = /^(행정실|보건실|급식실)$/;
  const OWN_TASKS = new Set(['수업자료', '시험지', '학급운영', '가정통신문']);
  const ROLE = /^(부장|교사|교감|교장|담당|담당자|총괄|관리|관리자|통할|실무사|교무실무사|행정사|교무행정사|지원사|수석|수석교사|보건교사|영양교사|사서|사서교사|상담교사|전문상담교사|기간제|강사|비고|순|구분|직|직위|학반|성명|교사명|소속|담임|전담|계|부|부서|부서명|업무|업무명|업무내용|세부업무|내용|특별실|업무분장|분야|교과전담|교과|특수|영양|보건|학교장|교원장|관리|비교과|업무내용)$/;
  const DEPT_STEM = /^(교무|교육|연구|생활|학생|과학|정보|체육|진로|문화|예술|예체능|인성|안전|미래|기초|특수|방과후|늘봄|돌봄|복지|혁신|수업|학력|통합|유치원|행정|기획|창의|에듀|디지털|보건|상담|학교|인권|민주|자치|급식|평가|글로벌|국제|독서|환경|생태|행복|꿈|마을|지역|공동체|협력|나눔|배움|teach)/;
  const isDept = w => w.length >= 3 && w.length <= 10 && /^[가-힣]+부$/.test(w) && !DEPT_NOT.has(w) && !CLUB.test(w) && !/^[1-6]?학년부$/.test(w);
  function parseBunjang(text) {
    const words = [];
    for (const [task, , ws] of TASKS) if (!OWN_TASKS.has(task)) for (const w of ws) words.push([w, task]);
    words.sort((a, b) => b[0].length - a[0].length);
    const tasksIn = line => {
      const used = new Uint8Array(line.length), got = new Set();
      for (const [w, task] of words) {
        let k = line.indexOf(w);
        while (k >= 0) {
          let free = false;
          for (let i = k; i < k + w.length; i++) if (!used[i]) { free = true; break }
          if (free) { for (let i = k; i < k + w.length; i++) used[i] = 1; got.add(task) }
          k = line.indexOf(w, k + w.length);
        }
      }
      return got;
    };
    // 칸 나누기: 줄(한글·엑셀 칸)과, PDF에서 칸 사이에 생기는 넓은 띄어쓰기
    const cells = String(text || '').normalize('NFC').replace(/[‣•◦▪■□◆◇○●※]|[①-⑳㉑-㉟]/g, ' ').split(/\r?\n|\t| {3,}/).map(c => c.trim()).filter(Boolean);
    // 1) 칸마다 부서·업무명·내용 가리기. 이름·직위·학반·숫자 칸은 보지 않는다
    const items = [];
    let frag = [];
    const flushFrag = () => { frag = [] };
    let prevW = '';
    for (const c of cells) {
      const w = c.replace(/\s+/g, '');
      // 학년부장 칸(1학년부장, '6학년' 다음 '부장')부터는 학년 업무라 앞 부서에 넣지 않는다
      const gradeHead = /^[1-6]학년부(장)?$/.test(w) || (w === '부장' && /^[1-6]학년$/.test(prevW));
      prevW = w;
      if (gradeHead) { items.push({ grade: true }); frag = []; continue }
      // 세로로 한 글자씩 쓴 부서(교/무/기/획/부, 교무/기획/부)는 이어 붙인다
      if (/^[가-힣]{1,3}$/.test(w)) {
        frag.push(w); if (frag.length > 8) frag.shift();
        let found = false;
        // 앞 칸(학년·영어 같은 다른 칸)까지 붙지 않게, 흔한 부서 첫머리로 시작하는 가장 긴 것을 고른다
        for (let k = 0; k < frag.length; k++) { const t = frag.slice(k).join(''); if (t.length > w.length && (isDept(t) || ROOM_DEPT.test(t)) && DEPT_STEM.test(t)) { items.push({ dept: t }); frag = []; found = true; break } }
        if (!found && (isDept(w) || ROOM_DEPT.test(w))) { items.push({ dept: w }); frag = []; found = true }
        if (!found && w.length >= 2 && !ROLE.test(w) && !nameLike(w)) items.push({ label: w });
        continue;
      }
      flushFrag();
      const head = w.replace(/[()\[\]0-9.,:：]+$/g, '');
      const bj = w.match(/\(?([가-힣]{2,8})부장\)?/);
      if (isDept(head) || ROOM_DEPT.test(head)) { items.push({ dept: head }); continue }
      if (bj && !/학년$/.test(bj[1]) && isDept(bj[1] + '부')) { items.push({ dept: bj[1] + '부' }); if (w.length <= bj[0].length + 2) continue }
      if (/^[\d\s.,\-~()\/·:]+$/.test(c) || /^[○0oO]{2,4}$/i.test(w) || ROLE.test(w) || /^[1-6]-\d+$/.test(w) || /^\(?[\d,]+\)?$/.test(w)) continue;
      if (nameLike(w) || /^[○0O]{3}/.test(w)) continue;
      const long = w.length > 14 || /[,，\/、]/.test(c);
      if (!long && w.length >= 2) { if (!/^[가-힣A-Za-z]/.test(w)) continue; items.push({ label: w.replace(/[\dⅠⅡⅢⅣ\-]+$/, '') || w }); continue }
      items.push({ content: w.toLowerCase() });
    }
    // 2) 부서가 둘 넘게 보이면 부서로, 아니면 업무명(학교가 쓰는 업무 이름)으로 묶는다
    const deptSet = new Set(items.filter(x => x.dept && /부$/.test(x.dept)).map(x => x.dept));
    const byDept = deptSet.size >= 2;
    const count = {}, units = new Set();
    let cur = null, label = null, hits = 0;
    const add = (task, u) => { ((count[task] = count[task] || {})[u] = (count[task][u] || 0) + 1); hits++; units.add(u) };
    for (const it of items) {
      if (it.dept) { cur = it.dept; continue }
      if (it.grade) { if (byDept) cur = null; continue }
      if (it.label) {
        label = it.label;
        const lt = tasksIn(it.label.toLowerCase());
        const u = byDept ? cur : label;
        if (u) for (const t of lt) add(t, u);
        continue;
      }
      const u = byDept ? cur : label;
      if (!u) continue;
      // 업무명 칸이 학년이면(1학년 등) 그 칸은 학년 업무 묶음이라 건너뛴다
      if (!byDept && /^[1-6]학년$/.test(u)) continue;
      for (const t of tasksIn(it.content)) add(t, u);
    }
    const map = {};
    for (const [task, c] of Object.entries(count)) map[task] = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
    const used = [...new Set(Object.values(map))];
    return { map: byDept ? map : {}, depts: byDept ? used : [], by: byDept ? 'dept' : 'label', hits };
  }

  // ---------- 공문 읽기 ----------
  // 공문 끝의 "시행 처리과명-일련번호 (시행일)" 줄. 교육청마다 과 이름은 달라도 핵심 낱말은 같다
  const PROC_MAP = [
    [/학교폭력|학폭/, '학교폭력 사안처리'],
    [/생활교육|학생생활|생활지도/, '생활지도·생활교육'],
    [/인성|인권|민주시민/, '민주시민·인성교육'],
    [/학생자치/, '학생자치'],
    [/안전/, '안전교육(7대)'],
    [/진로/, '진로교육'],
    [/상담|wee|위센터|심리|정서/i, '개인상담·위기관리'],
    [/특수/, '특수교육'],
    [/늘봄|돌봄|방과후/, '방과후·늘봄 기획'],
    [/급식|영양/, '급식 운영·위생'],
    [/보건|건강/, '응급처치·건강관리'],
    [/체육/, '체육교육·스포츠클럽'],
    [/과학|영재|수학|융합/, '과학·발명·영재교육'],
    [/디지털|정보|미래교육|에듀테크|ai교육/i, '정보·SW·AI교육'],
    [/다문화|세계시민|통일/, '통일·독도·다문화교육'],
    [/독서|도서관/, '독서교육'],
    [/예술|문화/, '문화예술교육'],
    [/복지/, '교육복지'],
    [/인사|교원|복무/, '인사·복무'],
    [/연수|교육연구|장학|교수학습|수업/, '수업공개·장학·연수'],
    [/기초학력/, '기초학력'],
    [/평가|학업성취/, '학생평가·성적'],
    [/학적|학사/, '출결·학적'],
    [/교육과정|초등교육|중등교육|유초등|유아|학교교육|교육정책|교육혁신|학교혁신|교육지원/, '교육과정 편성·운영'],
    [/재정|예산|회계|행정|총무|급여|계약|재무/, '예산·품의·회계'],
    [/시설/, '물품·시설 관리']
  ];
  /* 공문이면 { proc: 처리과 이름, task: 처리과로 짐작한 업무, date: 시행일, issuer: 교육청 이름 }, 아니면 null */
  function parseGongmun(text) {
    if (!text) return null;
    const s = String(text).slice(0, 60000).normalize('NFC');
    const m = s.match(/시\s*행\s*([가-힣A-Za-z0-9·()]{2,30}?)\s*[-–]\s*\d{1,7}\s*\(\s*(\d{4})\s*[.\-]\s*(\d{1,2})\s*[.\-]\s*(\d{1,2})\s*\.?\s*\)/);
    const looks = /수\s*신/.test(s) && /제\s*목/.test(s) && /(교육감|교육장|학교장|교장)/.test(s);
    if (!m && !looks) return null;
    const r = { proc: '', task: '', date: null, issuer: '', title: '' };
    const tt = s.match(/제\s*목\s*[:：]?\s*([^\n\r]{2,80})/);
    if (tt) r.title = tt[1].replace(/\s*시\s*행[\s\S]*$/, '').trim();
    if (m) {
      r.proc = m[1];
      const y = +m[2], mo = +m[3], d = +m[4];
      if (y >= 2000 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) r.date = new Date(y, mo - 1, d);
      // 학교가 만든 공문은 처리과가 학교 이름이라 업무를 알 수 없다(과학고등학교 같은 이름에 속지 않게)
      if (!/학교$/.test(r.proc)) { const hit = PROC_MAP.find(([re]) => re.test(r.proc)); if (hit) r.task = hit[1] }
    }
    const is = s.match(/([가-힣]{2,12}(?:교육지원청|교육청))/);
    if (is) r.issuer = is[1];
    return r;
  }

  /* 부서 정하기: 폴더 이름에 부서가 있으면 그것, 없으면 업무에 맞춘 우리 학교 부서(deptMap) → 기본 부서 */
  function resolveDept(path, name, task, deptMap) {
    const folders = String(path).normalize('NFC').split('/').slice(0, -1);
    for (let i = folders.length - 1; i >= 0; i--) {
      const m = folders[i].replace(/\s+/g, '').match(DEPT_RE);
      if (m) return { dept: m[0], from: 'folder' };
    }
    let dept = (deptMap && deptMap[task]) || TASK_DEPT[task] || '기타';
    if (dept === '학년부') { const g = (String(name) + '/' + String(path)).match(GRADE_RE); if (g) dept = g[1] + '학년' }
    return { dept, from: 'task' };
  }

  /* text: 파일 내용(있으면). 이름에서 낱말이 보이면 3점, 폴더 이름 1점,
     내용은 한 번 나올 때마다 0.4점(낱말마다 최대 2점). 내용만으로 정하려면 1.2점(세 번쯤) 이상이어야 한다.
     공문이면 처리과로 짐작한 업무에 3점(처리과를 모르면 '공문·문서'에 1.5점).
     deptMap: { 업무: 우리 학교 부서 이름 } */
  function guess(path, name, text, deptMap, extra) {
    // extra: 선생님이 알려 준 업무·모은 업무 [[업무, 부서, 낱말들]] — 기본 업무보다 먼저 본다
    const list = extra && extra.length ? extra.concat(TASKS) : TASKS;
    const p = String(path).normalize('NFC').toLowerCase().replace(/\s+/g, '');
    const n = String(name).normalize('NFC').toLowerCase().replace(/\s+/g, '');
    const t = text ? String(text).slice(0, 30000).normalize('NFC').toLowerCase().replace(/\s+/g, '') : '';
    const gm = parseGongmun(text);
    const ti = gm && gm.title ? gm.title.normalize('NFC').toLowerCase().replace(/\s+/g, '') : '';
    const bonus = {};
    if (gm) { if (gm.task) bonus[gm.task] = 3; else bonus['공문·문서'] = 1.5 }
    let best = null, bestScore = 0;
    // 파일 이름(또는 공문 제목)에서 업무 낱말이 하나라도 보이면, 내용으로만 맞은 업무는 고르지 않는다
    // (예: '안전점검의날 체크리스트'인데 내용에 도서실·과학실 같은 장소가 많이 나와도 안전 업무)
    const nameHit = list.some(([, , words]) => words.some(w => n.includes(w) || (ti && ti.includes(w))));
    list.forEach(([task, dept, words], i) => {
      let base = 0, tx = 0;
      for (const w of words) {
        // 긴(더 구체적인) 낱말이 맞으면 조금 더 준다: '급식비'가 '급식'보다, '학교폭력예방교육'이 '학교폭력'보다 앞선다
        if (n.includes(w) || (ti && ti.includes(w))) base += 3 + w.length * 0.05; else if (p.includes(w)) base += 1 + w.length * 0.02;
        if (t) tx += Math.min(t.split(w).length - 1, 5) * 0.4;
      }
      const bn = bonus[task] || 0;
      if (!base && !bn && tx < 1.2) return;
      if (nameHit && !base && !bn) return;
      const sc = base + bn + tx - i * 0.001; // 같은 점수면 앞쪽(더 구체적인) 업무
      if (sc > bestScore) { bestScore = sc; best = { task, from: base ? (words.some(w => n.includes(w)) ? 'name' : ti && words.some(w => ti.includes(w)) ? 'gongmun' : 'name') : bn ? 'gongmun' : 'content' } }
    });
    let task = best ? best.task : '기타';
    // 이름에 시험지 낱말이 있으면 시험지(단, 계획·결과·분석 같은 업무 문서는 그대로)
    const EXAM = TASKS.find(x => x[0] === '시험지')[2];
    const planDoc = /계획|결과|분석|안내|통계|협의/.test(n);
    if (EXAM.some(w => n.includes(w)) && !planDoc) task = '시험지';
    else if (task === '시험지' && planDoc) task = '학생평가·성적';
    // 업무를 못 정했어도 이름에 교과가 보이면 수업자료
    else if (task === '기타' && subjectOf(name, '', '') !== '교과 모름') task = '수업자료';
    const d = resolveDept(path, name, task, deptMap);
    return { dept: d.dept, deptFrom: d.from, task, from: best ? best.from : '', gongmun: gm };
  }

  // ---------- 내 업무 낱말 뽑기 ----------
  // 어느 업무 문서에나 많이 나와서 분류에 쓸모없는 낱말
  const STOP = new Set(('학교 학생 학생들 교육 교사 교원 선생님 계획 계획서 계획안 운영 실시 관련 담당 담당자 학부모 내용 일정 결과 사항 '
    + '위한 위해 대한 대하여 따라 따른 경우 통해 함께 모든 해당 기타 붙임 수신 발신 시행 협조 안내 요청 제출 보고 공문 문서 자료 참고 '
    + '목적 방법 기간 대상 장소 시간 비고 구분 학년 학급 번호 이름 성명 오전 오후 본교 우리 교내 학년도 추진 활동 프로그램 지도 참여 진행 '
    + '관리 지원 활용 개선 향상 강화 확인 검토 결재 기안 협조자 교장 교감 부장 전결 공개 비공개 경유 수신자 참조 제목 첨부 이상 다음 아래 '
    + '기준 현황 총괄 개요 세부 추진계획 운영계획 세부계획 시행일 접수 처리과 홈페이지 전화 전송 주소 우편번호 www http https com kr '
    + '있음 없음 있는 없는 하는 있습니다 합니다 바랍니다 주시기 하시기 관하여 가능 필요 사용 이용 실시함 예정 완료 작성 등록 신청 '
    + '교육청 교육지원청 교육감 교육장 학교장 초등학교 중학교 고등학교 유치원 전체 각각 정도 이후 이전 당일 매주 매월 연간').split(/\s+/));
  const JOSA = ['에서는', '으로는', '에게서', '까지', '부터', '에서', '에게', '으로', '이며', '이고', '하며', '하고', '하여', '해서', '하는', '하기',
    '하게', '한다', '했다', '합니다', '입니다', '됩니다', '되는', '되어', '된다', '은', '는', '이', '가', '을', '를', '의', '에', '로', '와', '과', '도', '만', '께', '별', '들'];
  const SURNAME = new Set('김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예경봉사부'.split(''));
  const NOUN_END = new Set('회표서부실과원비문식금자생장청교법안도소록기지물관사단제화계권품전반급력성학습적류명당대업터점선증액률결형별시'.split(''));
  // 성씨로 시작하는 세 글자이고 끝이 흔한 명사 끝말이 아니면 사람 이름일 수 있다
  const nameLike = w => /^[가-힣]{3}$/.test(w) && SURNAME.has(w[0]) && !NOUN_END.has(w[2]);
  function tokens(text) {
    const out = [];
    for (let w of String(text || '').normalize('NFC').toLowerCase().match(/[가-힣a-z]{2,}/g) || []) {
      for (const j of JOSA) if (w.length - j.length >= 2 && w.endsWith(j)) { w = w.slice(0, -j.length); break; }
      if (w.length < 2 || w.length > 12 || STOP.has(w) || nameLike(w)) continue;
      out.push(w);
    }
    return out;
  }
  /* docs: [{title, text}] → 많이 나오는 낱말 n개 (제목 낱말은 세 배, 여러 문서에 나오면 더 높게). skip: 빼야 할 낱말 */
  function topWords(docs, n, skip) {
    const tf = new Map(), df = new Map(), sk = skip || new Set();
    for (const d of docs) {
      const seen = new Set();
      const add = (w, k) => { if (sk.has(w)) return; tf.set(w, (tf.get(w) || 0) + k); if (!seen.has(w)) { seen.add(w); df.set(w, (df.get(w) || 0) + 1) } };
      for (const w of tokens(d.title)) add(w, 3);
      for (const w of tokens(String(d.text || '').slice(0, 30000))) add(w, 1);
    }
    const N = docs.length || 1;
    return [...tf].map(([w, c]) => [w, c * (1 + (df.get(w) || 0) / N)]).filter(([, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1]).slice(0, n || 10).map(([w]) => w);
  }
  /* 제목에서 사람 이름처럼 보이는 낱말과 숫자를 가린다 */
  function maskNames(s) {
    return String(s || '').normalize('NFC').replace(/(?<![가-힣])[가-힣]{3}(?![가-힣])/g, w => nameLike(w) ? w[0] + '○' + w[2] : w);
  }
  // 모으기용 제목: 사람 이름처럼 보이는 낱말과 숫자는 아예 뺀다
  const cleanTitle = s => String(s || '').normalize('NFC').replace(/\.[^.]{1,5}$/, '').replace(/(?<![가-힣])[가-힣]{3}(?![가-힣])/g, w => nameLike(w) ? ' ' : w).replace(/\d+/g, ' ').replace(/[_\-()\[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

  // ---------- 3. 날짜 ----------
  /* 파일 이름에 날짜가 있으면 그걸, 없으면 수정한 날짜를 쓴다 */
  function dateOf(name, mtime) {
    const s = String(name).normalize('NFC');
    const now = new Date(), maxY = now.getFullYear() + 1;
    const ok = (y, m, d) => y >= 2000 && y <= maxY && m >= 1 && m <= 12 && (!d || (d >= 1 && d <= 31));
    let m = s.match(/(20\d{2})\s*[.\-_\/년]\s*(\d{1,2})\s*(?:[.\-_\/월]\s*(\d{1,2}))?/);
    if (m && ok(+m[1], +m[2], m[3] && +m[3])) return { d: new Date(+m[1], +m[2] - 1, +(m[3] || 1)), from: 'name' };
    m = s.match(/(?<!\d)(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/);
    if (m && ok(+m[1], +m[2], +m[3])) return { d: new Date(+m[1], +m[2] - 1, +m[3]), from: 'name' };
    m = s.match(/(?<!\d)(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/);
    if (m && ok(2000 + +m[1], +m[2], +m[3])) return { d: new Date(2000 + +m[1], +m[2] - 1, +m[3]), from: 'name' };
    // '2025학년도'만 있으면 그 학년도 3월로
    // '2025학년도' 또는 '2024 현장체험학습'처럼 연도만 있으면 그 학년도 3월로
    m = s.match(/(20\d{2})\s*학년도/) || s.match(/(?<!\d)(20\d{2})(?!\d)/);
    if (m && ok(+m[1], 3)) return { d: new Date(+m[1], 2, 1), from: 'name' };
    return { d: new Date(mtime), from: 'mtime' };
  }

  /* 학년도는 3월에 시작해 다음 해 2월에 끝난다 */
  function period(d, unit) {
    const y = d.getFullYear(), m = d.getMonth() + 1, sy = m >= 3 ? y : y - 1;
    if (unit === 'term') return `${sy}학년도 ${m >= 3 && m <= 8 ? 1 : 2}학기`;
    if (unit === 'month') return `${y}-${String(m).padStart(2, '0')}`;
    return `${sy}학년도`;
  }

  // ---------- 4. 폴더 경로 ----------
  const clean = s => (String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim() || '기타');

  /* order: ['dept','task','date'] 순서대로 폴더를 만든다 */
  function folderOf(f, unit, order) {
    const v = { dept: f.dept, task: f.task, date: period(f.date, unit) };
    return (order || ['dept', 'task', 'date']).map(k => clean(v[k])).join('/');
  }

  /* 같은 폴더에 같은 이름이 생기면 "이름 (2).hwp"처럼 바꾼다 */
  function uniquePaths(items) {
    const used = new Set();
    return items.map(([dir, name]) => {
      let n = clean(name), p = dir + '/' + n, i = 2;
      const dot = n.lastIndexOf('.'), base = dot > 0 ? n.slice(0, dot) : n, ext = dot > 0 ? n.slice(dot) : '';
      while (used.has(p.toLowerCase())) p = `${dir}/${base} (${i++})${ext}`;
      used.add(p.toLowerCase());
      return p;
    });
  }

  const api = { subOf, SUBTOPICS, parseBunjang, subjectOf, SUBJECTS, tokens, topWords, maskNames, cleanTitle, nameLike, STOP, parseGongmun, resolveDept, DEPT_NAMES, TASK_DEPT, stem, dice, similar, recommend, datedApart, guess, dateOf, period, folderOf, uniquePaths, clean, TASKS, DEPTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ORG = api;
})(typeof window !== 'undefined' ? window : globalThis);
