/* PC 이사 도우미 — 개인정보 검출 엔진
   파일 내용에서 글자를 꺼내(extractText) 개인정보 형식을 찾는다(findPII).
   찾은 값은 화면에 가린 형태로만 보여 준다. */
(function (root) {
  'use strict';

  // ---------- 형식 정의 ----------
  const TYPES = {
    rrn:      { name: '주민·외국인등록번호', level: 3 },
    rrnMask:  { name: '주민번호 앞자리(뒷자리 가림)', level: 2 },
    card:     { name: '카드번호', level: 3 },
    account:  { name: '계좌번호', level: 3 },
    passport: { name: '여권번호', level: 3 },
    driver:   { name: '운전면허번호', level: 3 },
    phone:    { name: '휴대폰 번호', level: 2 },
    tel:      { name: '일반 전화번호', level: 1 },
    email:    { name: '이메일', level: 1 }
  };

  const DATE = '(\\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])';
  const RE = {
    rrnDash: new RegExp('(?<!\\d)' + DATE + '\\s?[-–‐]\\s?([1-8])(\\d{6})(?!\\d)', 'g'),
    rrnBare: new RegExp('(?<!\\d)' + DATE + '([1-8])(\\d{6})(?!\\d)', 'g'),
    rrnMask: new RegExp('(?<!\\d)' + DATE + '\\s?[-–‐]\\s?([1-8])[*xX●○◯⁎]{3,6}', 'g'),
    phone: /(?<!\d)01[016789]\s?[-.)]?\s?\d{3,4}\s?[-.]?\s?\d{4}(?!\d)/g,
    tel: /(?<!\d)0(?:2|[3-6][1-5]|70)\s?[-.)]\s?\d{3,4}\s?[-.]\s?\d{4}(?!\d)/g,
    email: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
    card: /(?<!\d)(\d{4})[- ](\d{4})[- ](\d{4})[- ](\d{4})(?!\d)/g,
    account: /(계좌|입금|예금주|통장|은행)[^\n]{0,25}?(?<!\d)(\d{2,6}-\d{2,6}-\d{2,8}(?:-\d{1,6})?)(?!\d)/g,
    passport: /(?<![A-Za-z0-9])[MSRODG]\d{8}(?!\d)/g,
    driver: /(?<!\d)(1[1-9]|2[0-8])[- ]\d{2}[- ]\d{6}[- ]\d{2}(?!\d)/g
  };

  const digits = s => s.replace(/\D/g, '');

  function rrnChecksum(d) {
    const w = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5];
    let s = 0;
    for (let i = 0; i < 12; i++) s += (+d[i]) * w[i];
    return (11 - (s % 11)) % 10 === +d[12];
  }
  function luhn(d) {
    let s = 0;
    for (let i = 0; i < d.length; i++) {
      let n = +d[d.length - 1 - i];
      if (i % 2) { n *= 2; if (n > 9) n -= 9; }
      s += n;
    }
    return s % 10 === 0;
  }

  // ---------- 가리기 ----------
  const mask = {
    rrn: d => d.slice(0, 6) + '-' + d[6] + '******',
    rrnMask: d => d.slice(0, 6) + '-' + d[6] + '******',
    phone: d => d.slice(0, 3) + '-****-' + d.slice(-4),
    tel: d => (d.startsWith('02') ? '02' : d.slice(0, 3)) + '-****-' + d.slice(-4),
    email: s => { const [u, h] = s.split('@'); return u[0] + '***@' + h; },
    card: d => '****-****-****-' + d.slice(-4),
    account: d => '****' + d.slice(-4),
    passport: s => s[0] + '****' + s.slice(-4),
    driver: d => d.slice(0, 2) + '-**-******-' + d.slice(-2)
  };

  // ---------- 찾기 ----------
  function findPII(text) {
    const hits = {};
    const add = (type, key, shown, sure) => {
      const h = hits[type] || (hits[type] = { n: 0, sure: 0, keys: new Set(), samples: [] });
      if (h.keys.has(key)) return;
      h.keys.add(key); h.n++; if (sure) h.sure++;
      if (h.samples.length < 3) h.samples.push(shown);
    };
    if (!text) return summarize(hits);
    if (text.length > TEXT_CAP) text = text.slice(0, TEXT_CAP);
    let m;
    // 주민번호 등으로 잡힌 위치는 다른 형식에서 다시 잡지 않음 (글자마다 표시해 두어 빠르게 확인)
    const mark = new Uint8Array(text.length + 1);
    const taken = { push: ([a, b]) => mark.fill(1, a, b) };
    RE.rrnDash.lastIndex = 0;
    while ((m = RE.rrnDash.exec(text))) {
      const d = digits(m[0]);
      add('rrn', d, mask.rrn(d), rrnChecksum(d));
      taken.push([m.index, m.index + m[0].length]);
    }
    RE.rrnBare.lastIndex = 0;
    while ((m = RE.rrnBare.exec(text))) {
      const d = m[0];
      if (rrnChecksum(d)) { add('rrn', d, mask.rrn(d), true); taken.push([m.index, m.index + d.length]); }
    }
    RE.rrnMask.lastIndex = 0;
    while ((m = RE.rrnMask.exec(text))) {
      const d = digits(m[0]);
      add('rrnMask', d + m.index, mask.rrnMask(d), true);
    }
    const free = (i, j) => { for (let k = i; k < j; k++) if (mark[k]) return false; return true; };
    for (const t of ['card', 'driver', 'phone', 'tel']) {
      RE[t].lastIndex = 0;
      while ((m = RE[t].exec(text))) {
        if (!free(m.index, m.index + m[0].length)) continue;
        const d = digits(m[0]);
        if (t === 'card' && !luhn(d)) continue;
        add(t, d, mask[t](d), true);
        taken.push([m.index, m.index + m[0].length]);
      }
    }
    RE.account.lastIndex = 0;
    while ((m = RE.account.exec(text))) {
      const d = digits(m[2]);
      if (d.length >= 10 && d.length <= 16) add('account', d, mask.account(d), true);
    }
    if (/여권/.test(text)) {
      RE.passport.lastIndex = 0;
      while ((m = RE.passport.exec(text))) add('passport', m[0], mask.passport(m[0]), true);
    }
    RE.email.lastIndex = 0;
    while ((m = RE.email.exec(text))) add('email', m[0].toLowerCase(), mask.email(m[0]), true);
    return summarize(hits);
  }

  function summarize(hits) {
    let level = 0, total = 0;
    const out = {};
    for (const [t, h] of Object.entries(hits)) {
      out[t] = { n: h.n, sure: h.sure, samples: h.samples };
      total += h.n;
      level = Math.max(level, TYPES[t].level);
    }
    return { hits: out, level, total };
  }

  // ---------- 글자 꺼내기 ----------
  const TEXT_EXT = ['txt', 'csv', 'tsv', 'html', 'htm', 'xml', 'json', 'md', 'hml', 'log', 'ini', 'rtf'];
  const ZIP_EXT = ['hwpx', 'docx', 'xlsx', 'xlsm', 'pptx', 'odt', 'ods', 'odp'];
  const RAW_EXT = ['doc', 'xls', 'ppt', 'cell', 'show', 'nxl', 'hwt'];
  const SKIP_EXT = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'heic', 'mp4', 'mov', 'avi', 'wmv', 'mkv', 'mp3', 'wav', 'm4a', 'exe', 'msi', 'dll', 'iso', 'zip', '7z', 'egg', 'alz', 'rar', 'lnk', 'ttf', 'otf'];
  const MAX = 60 * 1024 * 1024;
  // 한 파일에서 검사할 글자 수와, 통째로 훑을 크기의 한도 (큰 파일 하나에 브라우저가 멈추지 않게)
  const TEXT_CAP = 3000000, RAW_CAP = 8 * 1024 * 1024, UNKNOWN_MAX = 20 * 1024 * 1024;
  const KNOWN = new Set(['hwp', 'pdf']);

  function canScan(ext) { return !SKIP_EXT.includes(ext); }

  function decodeText(buf) {
    const u8 = new Uint8Array(buf);
    if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8);
    const utf = new TextDecoder('utf-8').decode(u8);
    const bad = (utf.match(/�/g) || []).length;
    if (bad > 5) { try { return new TextDecoder('euc-kr').decode(u8); } catch (e) { } }
    return utf;
  }

  function stripXml(s) {
    return s
      .replace(/<v>(1[016789]\d{7,8})<\/v>/g, '<v>0$1</v>') // 엑셀 숫자 칸의 휴대폰(앞 0 사라짐)
      .replace(/<\/(w:p|a:p|hp:p|hs:p|c|si|w:tc|hp:tc|row|text:p|table:table-cell)>/g, '\n')
      .replace(/<(w:tab|hp:tab|w:br|hp:lineBreak)\b[^>]*\/?>/g, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
  }

  async function zipText(buf) {
    if (!root.JSZip) throw new Error('ZIP 도구 없음');
    let zip;
    try { zip = await root.JSZip.loadAsync(buf); }
    catch (e) { const err = new Error('암호가 걸려 있거나 손상된 파일'); err.locked = true; throw err; }
    const parts = [];
    for (const name of Object.keys(zip.files)) {
      if (!/\.(xml|rels)$/i.test(name) || /\.rels$/i.test(name)) continue;
      if (/(theme|styles|settings|fontTable|webSettings|numbering|header\.xml$|\/media\/)/i.test(name) && !/sharedStrings/i.test(name)) continue;
      parts.push(stripXml(await zip.files[name].async('string')));
      if (parts.reduce((a, x) => a + x.length, 0) > TEXT_CAP) break;
    }
    return parts.join('\n');
  }

  function rawText(buf) {
    const u8 = new Uint8Array(buf, 0, Math.min(buf.byteLength, RAW_CAP));
    let latin = '';
    for (let i = 0; i < u8.length; i += 65536) latin += String.fromCharCode.apply(null, u8.subarray(i, i + 65536));
    const u16 = new TextDecoder('utf-16le').decode(u8.subarray(0, u8.length - (u8.length % 2)));
    const u16b = new TextDecoder('utf-16le').decode(u8.subarray(1, u8.length - ((u8.length - 1) % 2)));
    return latin.replace(/[^\x20-\x7E\n]+/g, '\n') + '\n' + u16 + '\n' + u16b;
  }

  // HWP 5.0 (OLE 복합 문서) 본문 꺼내기
  function readCFB(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    if (dv.getUint32(0, true) !== 0xE011CFD0) throw new Error('HWP 형식 아님');
    const ss = 1 << dv.getUint16(30, true), mss = 1 << dv.getUint16(32, true);
    const nFat = dv.getUint32(44, true), dirStart = dv.getUint32(48, true), cutoff = dv.getUint32(56, true);
    const mfStart = dv.getUint32(60, true), difStart = dv.getUint32(68, true);
    const off = s => (s + 1) * ss;
    const difat = [];
    for (let i = 0; i < 109 && difat.length < nFat; i++) difat.push(dv.getUint32(76 + i * 4, true));
    let d = difStart, guard = 0;
    while (difat.length < nFat && d < 0xFFFFFFFA && guard++ < 10000) {
      for (let i = 0; i < ss / 4 - 1 && difat.length < nFat; i++) difat.push(dv.getUint32(off(d) + i * 4, true));
      d = dv.getUint32(off(d) + ss - 4, true);
    }
    const fat = [];
    for (const s of difat) for (let i = 0; i < ss / 4; i++) fat.push(dv.getUint32(off(s) + i * 4, true));
    const maxSec = Math.ceil(buf.byteLength / ss) + 1;
    const chain = (s, table) => { const r = []; let g = 0; while (s < 0xFFFFFFFA && s < table.length && g++ < maxSec) { r.push(s); s = table[s]; } return r; };
    const readBig = (s, size) => {
      const out = new Uint8Array(size); let p = 0;
      for (const c of chain(s, fat)) { const n = Math.min(ss, size - p); if (n <= 0) break; out.set(u8.subarray(off(c), off(c) + n), p); p += n; }
      return out;
    };
    const dirBytes = (() => { const c = chain(dirStart, fat); const o = new Uint8Array(c.length * ss); c.forEach((s, i) => o.set(u8.subarray(off(s), off(s) + ss), i * ss)); return o; })();
    const ddv = new DataView(dirBytes.buffer);
    const entries = [];
    for (let i = 0; i + 128 <= dirBytes.length; i += 128) {
      const nl = ddv.getUint16(i + 64, true); if (!nl || nl > 64) continue;
      const name = new TextDecoder('utf-16le').decode(dirBytes.subarray(i, i + nl - 2));
      entries.push({ name, type: dirBytes[i + 66], start: ddv.getUint32(i + 116, true), size: ddv.getUint32(i + 120, true) });
    }
    const rootE = entries.find(e => e.type === 5);
    const miniStream = rootE ? readBig(rootE.start, rootE.size) : new Uint8Array(0);
    const minifat = [];
    if (mfStart < 0xFFFFFFFA) for (const s of chain(mfStart, fat)) for (let i = 0; i < ss / 4; i++) minifat.push(dv.getUint32(off(s) + i * 4, true));
    const read = e => {
      if (e.size >= cutoff) return readBig(e.start, e.size);
      const out = new Uint8Array(e.size); let p = 0;
      for (const c of chain(e.start, minifat)) { const n = Math.min(mss, e.size - p); if (n <= 0) break; out.set(miniStream.subarray(c * mss, c * mss + n), p); p += n; }
      return out;
    };
    return { entries, read };
  }

  async function inflateRaw(u8) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([u8]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function hwpRecordsText(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let p = 0; const out = [];
    while (p + 4 <= u8.length) {
      const h = dv.getUint32(p, true); p += 4;
      const tag = h & 0x3FF; let size = h >>> 20;
      if (size === 0xFFF) { if (p + 4 > u8.length) break; size = dv.getUint32(p, true); p += 4; }
      if (tag === 67) { // HWPTAG_PARA_TEXT
        let s = '';
        for (let i = 0; i + 1 < size; i += 2) {
          const c = dv.getUint16(p + i, true);
          if (c >= 32) s += String.fromCharCode(c);
          else if (c === 9) { s += ' '; i += 14; }
          else if (c === 10 || c === 13) s += '\n';
          else if ((c >= 1 && c <= 8) || c === 11 || c === 12 || (c >= 14 && c <= 23)) i += 14;
        }
        out.push(s);
      }
      p += size;
    }
    return out.join('\n');
  }

  async function hwpText(buf) {
    const { entries, read } = readCFB(buf);
    const fh = entries.find(e => e.name === 'FileHeader');
    let compressed = true;
    if (fh) {
      const h = read(fh), flags = new DataView(h.buffer).getUint32(36, true);
      compressed = !!(flags & 1);
      if (flags & 2) { const err = new Error('암호가 걸린 한글 파일'); err.locked = true; throw err; }
    }
    const parts = [];
    const secs = entries.filter(e => /^Section\d+$/.test(e.name));
    for (const s of secs) {
      let data = read(s);
      try { if (compressed) data = await inflateRaw(data); parts.push(hwpRecordsText(data)); } catch (e) { }
    }
    const prv = entries.find(e => e.name === 'PrvText');
    if (prv) parts.push(new TextDecoder('utf-16le').decode(read(prv)));
    return parts.join('\n');
  }

  let pdfReady = null;
  function loadPdfJs() {
    if (pdfReady) return pdfReady;
    const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    pdfReady = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = base + 'pdf.min.js';
      s.onload = async () => {
        try {
          const w = await (await fetch(base + 'pdf.worker.min.js')).text();
          root.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([w], { type: 'text/javascript' }));
        } catch (e) { root.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js'; }
        ok(root.pdfjsLib);
      };
      s.onerror = () => no(new Error('PDF 도구를 불러오지 못함'));
      document.head.append(s);
    });
    return pdfReady;
  }
  async function pdfText(buf) {
    const lib = await loadPdfJs();
    // 20초 안에 못 읽으면 그 PDF의 작업을 끝내고(다음 PDF가 막히지 않게) 넘어간다
    const task = lib.getDocument({ data: new Uint8Array(buf) });
    const timer = setTimeout(() => { try { task.destroy(); } catch (e) { } }, 20000);
    try { return await pdfPages(task); } finally { clearTimeout(timer); }
  }
  async function pdfPages(task) {
    let doc;
    try { doc = await task.promise; }
    catch (e) { const err = new Error(e && e.name === 'PasswordException' ? '암호가 걸린 PDF' : '열 수 없는 PDF'); err.locked = e && e.name === 'PasswordException'; throw err; }
    const parts = [];
    try {
      for (let i = 1; i <= Math.min(doc.numPages, 100); i++) {
        const tc = await (await doc.getPage(i)).getTextContent();
        parts.push(tc.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join(''));
      }
    } finally { doc.destroy(); }
    return parts.join('\n');
  }

  // 반환: { text, note, locked, skipped }
  async function extractText(file, ext) {
    if (!canScan(ext)) return { skipped: true, note: '내용 검사 안 하는 종류' };
    if (file.size > MAX) return { skipped: true, note: '60MB 넘는 파일은 건너뜀' };
    if (file.size === 0) return { text: '' };
    if (!TEXT_EXT.includes(ext) && !ZIP_EXT.includes(ext) && !RAW_EXT.includes(ext) && !KNOWN.has(ext) && file.size > UNKNOWN_MAX)
      return { skipped: true, note: '모르는 종류의 큰 파일은 건너뜀' };
    const buf = await file.arrayBuffer();
    try {
      if (TEXT_EXT.includes(ext)) return { text: decodeText(buf) };
      if (ZIP_EXT.includes(ext)) return { text: await zipText(buf) };
      if (ext === 'hwp') { try { return { text: await hwpText(buf) }; } catch (e) { if (e.locked) throw e; return { text: rawText(buf), note: '한글 구조를 못 읽어 통째로 검사' }; } }
      if (ext === 'pdf') return { text: await pdfText(buf) };
      if (RAW_EXT.includes(ext)) return { text: rawText(buf) };
      return { text: rawText(buf) };
    } catch (e) {
      return { locked: !!e.locked, note: e.message || '읽지 못함' };
    }
  }

  const api = { TYPES, findPII, extractText, canScan, rrnChecksum, luhn, stripXml, hwpRecordsText, readCFB };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PII = api;
})(typeof window !== 'undefined' ? window : globalThis);
