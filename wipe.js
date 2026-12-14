/* PC 이사 도우미 — 남은 흔적 지우기 스크립트 만들기
   PC 초기화(포맷)가 어려울 때, 브라우저 밖에 남는 것(인증서·브라우저 로그인·메신저·최근 문서·저장된 비밀번호·휴지통)을
   지우는 PowerShell 스크립트를 만든다.
   안전장치: ① 지울 대상을 먼저 모두 보여 주고 ② 항목마다 Y/N을 묻고 ③ 마지막에 '삭제'를 입력해야 실행한다.
   인증서는 USB에 복사하고 파일 수·크기가 맞을 때만 지운다. 결과는 화면에만 보여 주고 파일로 남기지 않는다. */
(function (root) {
  'use strict';

  const ITEMS = {
    cert: { name: '인증서 (GPKI·EPKI·NPKI 등)', desc: 'C:\\GPKI처럼 드라이브 맨 위에 있는 인증서 폴더와 사용자 폴더의 NPKI를 찾아, USB에 복사하고 확인한 뒤 PC에서 지워요. 다른 선생님 인증서가 같이 있을 수 있으니 목록을 보고 고르세요.', on: true },
    browser: { name: '브라우저 기록·로그인 (크롬·엣지·웨일·파이어폭스·Aside 등)', desc: '알려진 브라우저와, 크롬 방식으로 만든 다른 브라우저(Aside 등)를 찾아 지워요. 저장된 비밀번호, 로그인, 방문 기록, 즐겨찾기가 모두 지워져요. 즐겨찾기는 먼저 내보내세요. 브라우저를 모두 닫아야 해요.', on: true },
    google: { name: '구글 계정 (드라이브 앱·크롬 로그인)', desc: 'PC용 구글 드라이브 앱의 계정 연결·캐시를 지우고, 크롬의 구글 로그인을 지워요. 드라이브 앱에서 먼저 "계정 연결 해제"를 하세요. 클라우드에 있는 파일은 지우지 않아요.', on: true },
    kakao: { name: '카카오톡 PC 로그인·대화 기록', desc: '카카오톡 PC 버전의 로그인 정보와 대화 기록을 지워요.', on: true },
    msgFiles: { name: '메신저·카카오톡 받은 파일 폴더 (내 문서)', desc: '내 문서에서 교육청 메신저 폴더와 카카오톡 받은 파일 폴더를 찾아 하나씩 보여 줘요. 업무 자료와 학생 개인정보가 섞여 있으니 4단계에서 백업했는지 확인하고 지우세요.', on: true },
    apps: { name: 'AI 앱·기타 앱 로그인 (Claude, ChatGPT, Codex, Cursor 등)', desc: 'AI 앱과 Claude Code·Codex 같은 도구의 로그인 토큰을 지우고, 쿠키를 가진 다른 앱(메모·회의·업무 앱 등)도 찾아 하나씩 물어봐요. 각 서비스 웹에서 "모든 기기 로그아웃"도 하세요.', on: true },
    recent: { name: '최근 문서 목록', desc: '파일 탐색기·시작 메뉴의 최근 문서 기록(파일 이름이 남음)을 지워요. 파일 자체는 지우지 않아요.', on: true },
    cred: { name: 'Windows에 저장된 비밀번호', desc: '자격 증명 관리자에 저장된 네트워크 드라이브·프로그램 비밀번호를 지워요.', on: true },
    recycle: { name: '휴지통 비우기', desc: '모든 드라이브의 휴지통을 비워요.', on: true },
    wipe: { name: '빈 공간 덮어쓰기 (하드디스크만)', desc: '이미 지운 파일을 되살리지 못하게 빈 공간을 덮어써요. 몇 시간 걸릴 수 있고, SSD에는 필요 없어요.', on: false }
  };

  // PowerShell 작은따옴표 문자열 안에 넣기
  const q = s => "'" + String(s).replace(/'/g, "''") + "'";

  function script(opt) {
    const o = Object.assign({}, ...Object.keys(ITEMS).map(k => ({ [k]: ITEMS[k].on })), opt || {});
    const usb = String(o.usb || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1);
    const wipeDrive = String(o.wipeDrive || 'D').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1) || 'D';
    const flag = k => (o[k] ? '$true' : '$false');
    const pii = (o.files || []).filter(f => /^(desktop|documents|downloads)$/.test(f.kind) && f.rel && Number.isFinite(+f.size) && Number.isFinite(+f.mtime))
      .map(f => ({ kind: f.kind, rel: String(f.rel).replace(/\//g, '\\'), size: Math.floor(+f.size), mtime: Math.floor(+f.mtime) }));
    const L = [];
    L.push(
      '# PC 이사 도우미 - 남은 흔적 지우기',
      '# 만든 날: ' + (o.date || new Date().toISOString().slice(0, 10)),
      '# 실행 방법: 이 파일을 오른쪽 클릭 > "PowerShell에서 실행"',
      '# 지울 대상을 먼저 보여 주고, 항목마다 Y/N을 묻고, 마지막에 "삭제"를 입력해야 지웁니다.',
      '# 지운 파일은 휴지통으로 가지 않으며 되돌릴 수 없습니다.',
      '',
      '$Opt = @{',
      '  Cert = ' + flag('cert') + '; Browser = ' + flag('browser') + '; Google = ' + flag('google') + '; Kakao = ' + flag('kakao') + '; MsgFiles = ' + flag('msgFiles') + '; Apps = ' + flag('apps') + '; Recent = ' + flag('recent'),
      '  Cred = ' + flag('cred') + '; Recycle = ' + flag('recycle') + '; Wipe = ' + flag('wipe'),
      '  Usb = ' + q(usb) + '; WipeDrive = ' + q(wipeDrive),
      '}',
      '# 앱에서 개인정보가 보인다고 고른 파일 (바탕화면·문서·다운로드). 크기·수정 시각이 그대로일 때만 지운다',
      '$PiiFiles = @(',
      ...pii.map((f, i) => '  @{ K = ' + q(f.kind) + '; R = ' + q(f.rel) + '; S = ' + f.size + '; T = ' + f.mtime + ' }' + (i < pii.length - 1 ? ',' : '')),
      ')',
      String.raw`
$ErrorActionPreference = 'Continue'
$Home_ = $env:USERPROFILE; $Local = $env:LOCALAPPDATA; $Roam = $env:APPDATA
$Docs = [Environment]::GetFolderPath('MyDocuments')
$Plan = New-Object System.Collections.ArrayList

function Say([string]$t, [string]$c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Ask([string]$t) {
  while ($true) {
    $a = (Read-Host "$t (Y/N)").Trim().ToUpper()
    if ($a -eq 'Y') { return $true }
    if ($a -eq 'N') { return $false }
  }
}
function SizeMB([string]$p) {
  $s = (Get-ChildItem -LiteralPath $p -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
  if (-not $s) { $s = 0 }
  return [math]::Round($s / 1MB, 1)
}
function Running([string[]]$names) {
  return @(Get-Process -Name $names -ErrorAction SilentlyContinue).Count -gt 0
}
function WaitClosed([string]$label, [string[]]$names) {
  while (Running $names) {
    Say "  $label 이(가) 켜져 있어요. 모두 닫은 뒤 Enter를 누르세요. (건너뛰려면 S 입력)" 'Yellow'
    $a = Read-Host
    if ($a.Trim().ToUpper() -eq 'S') { return $false }
  }
  return $true
}
# 지울 대상 하나를 보여 주고, Y면 계획에 넣는다
function Offer([string]$label, [string]$path, [string]$kind = 'folder') {
  if (-not (Test-Path -LiteralPath $path)) { return }
  Say ''
  Say "  [$label]" 'White'
  Say "  위치: $path"
  Say ("  크기: {0} MB" -f (SizeMB $path))
  if ($AutoYes -or (Ask '  이것을 지울까요?')) { [void]$Plan.Add([pscustomobject]@{ Label = $label; Path = $path; Kind = $kind }) }
}
# 인증서 폴더를 USB에 복사하고 파일 수·크기가 같은지 확인
function CopyVerify([string]$src, [string]$dest) {
  try {
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
    Copy-Item -LiteralPath $src -Destination $dest -Recurse -Force -ErrorAction Stop
    $name = Split-Path $src -Leaf
    $a = Get-ChildItem -LiteralPath $src -Recurse -Force -File
    $b = Get-ChildItem -LiteralPath (Join-Path $dest $name) -Recurse -Force -File
    $sa = ($a | Measure-Object -Property Length -Sum).Sum; $sb = ($b | Measure-Object -Property Length -Sum).Sum
    return ($a.Count -eq $b.Count -and $sa -eq $sb)
  } catch { return $false }
}

Clear-Host
Say '==============================================' 'Cyan'
Say ' PC 이사 도우미 - 남은 흔적 지우기' 'Cyan'
Say '==============================================' 'Cyan'
Say ' 이 스크립트는 지금 로그인한 계정의 흔적만 지웁니다.'
Say ' 먼저 지울 대상을 하나씩 보여 드리고 물어봅니다. 아직 아무것도 지우지 않아요.'
Say ' 백업(4단계)을 끝냈는지 꼭 확인하세요.' 'Yellow'
Say ''
if (-not (Ask '백업을 끝냈고, 계속할까요?')) { Say '그만둡니다.'; Read-Host 'Enter를 누르면 닫혀요'; exit }
Say ''
Say ' 찾은 것을 하나씩 묻지 않고 모두 지울 목록에 넣을 수 있어요.'
Say ' (인증서와 빈 공간 덮어쓰기는 따로 물어보고, 지우기 전에 목록을 한 번 더 보여 드려요)'
$AutoYes = Ask '모두 넣을까요? N이면 하나씩 물어봐요.'

# ---------- 0. 개인정보 파일 ----------
if ($PiiFiles.Count) {
  Say ''; Say '--- 0. 개인정보가 보인 파일 (PC 이사 도우미에서 고른 것) ---' 'Cyan'
  $dl = (Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' -ErrorAction SilentlyContinue).'{374DE290-123F-4565-9164-39C4925E467B}'
  if ($dl) { $dl = [Environment]::ExpandEnvironmentVariables($dl) } else { $dl = Join-Path $Home_ 'Downloads' }
  $Bases = @{ desktop = [Environment]::GetFolderPath('Desktop'); documents = $Docs; downloads = $dl }
  $ready = @(); $odd = @()
  foreach ($x in $PiiFiles) {
    $p = Join-Path $Bases[$x.K] $x.R
    $it = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue
    if (-not $it -or $it.PSIsContainer) { $odd += "    못 찾음: $p"; continue }
    $ms = ([DateTimeOffset]$it.LastWriteTimeUtc).ToUnixTimeMilliseconds()
    if ($it.Length -ne $x.S -or [math]::Abs($ms - $x.T) -gt 2000) { $odd += "    찾은 뒤에 바뀜(지우지 않음): $p"; continue }
    $ready += $p
  }
  $ready | ForEach-Object { Say "    $_" 'DarkGray' }
  if ($odd.Count) { Say '  아래 파일은 지우지 않아요. 직접 확인하세요.' 'Yellow'; $odd | ForEach-Object { Say $_ 'DarkGray' } }
  if ($ready.Count -and ($AutoYes -or (Ask ("  위 개인정보 파일 {0}개를 지울까요?" -f $ready.Count)))) {
    foreach ($p in $ready) { [void]$Plan.Add([pscustomobject]@{ Label = '개인정보 파일 ' + (Split-Path $p -Leaf); Path = $p; Kind = 'file' }) }
  }
}

# ---------- 1. 인증서 ----------
if ($Opt.Cert) {
  Say ''; Say '--- 1. 인증서 ---' 'Cyan'
  $usb = $Opt.Usb
  if (-not $usb) { $usb = (Read-Host '  인증서를 복사할 USB 드라이브 문자 (예: E). 이미 USB에 옮겼으면 그냥 Enter').Trim().ToUpper() }
  # 하드디스크(고정 드라이브) 맨 위의 인증서 폴더 + 사용자 폴더의 NPKI. 백업용 USB·외장하드와 '인증서백업' 폴더는 뺀다
  $certRe = '^(GPKI|EPKI|NPKI|SignKorea|yessign|KICA|CrossCert|TradeSign)$|인증서'
  $certDirs = @()
  foreach ($dv in [IO.DriveInfo]::GetDrives()) {
    if ($dv.DriveType -ne 'Fixed' -or -not $dv.IsReady) { continue }
    if ($usb -and $dv.Name.StartsWith("$($usb):")) { continue }
    $certDirs += @(Get-ChildItem -LiteralPath $dv.RootDirectory.FullName -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $certRe -and $_.Name -notmatch '^인증서백업' } | ForEach-Object { $_.FullName })
  }
  $certDirs += @((Join-Path $Home_ 'AppData\LocalLow\NPKI'), (Join-Path $Roam 'NPKI') | Where-Object { Test-Path -LiteralPath $_ })
  if (-not $certDirs.Count) { Say '  인증서 폴더를 찾지 못했어요.' }
  else {
    Say '  찾은 인증서 폴더:' 'White'
    $certDirs | ForEach-Object { Say "    $_" }
    foreach ($d in $certDirs) {
      Say ''
      Say "  [인증서] $d" 'White'
      Get-ChildItem -LiteralPath $d -Recurse -Force -File -ErrorAction SilentlyContinue | Select-Object -First 30 | ForEach-Object { Say ("    " + $_.FullName.Substring($d.Length)) 'DarkGray' }
      Say '  ※ 다른 선생님 인증서가 함께 있으면 N을 누르고 내 것만 직접 지우세요.' 'Yellow'
      if (-not (Ask '  이 폴더를 지울까요?')) { continue }
      if ($usb) {
        $dest = "$($usb):\인증서백업_$(Get-Date -Format yyyyMMdd)"
        if (-not (Test-Path "$($usb):\")) { Say "  $($usb): 드라이브가 없어요. 이 폴더는 지우지 않습니다." 'Red'; continue }
        $dest = Join-Path $dest ($d -replace '[:\\]+', '_')
        if (CopyVerify $d $dest) { Say "  $dest 에 복사하고 확인했어요." 'Green' }
        else { Say '  USB 복사를 확인하지 못했어요. 이 폴더는 지우지 않습니다.' 'Red'; continue }
      } else {
        if (-not (Ask '  USB에 이미 옮긴 게 확실한가요?')) { continue }
      }
      [void]$Plan.Add([pscustomobject]@{ Label = '인증서'; Path = $d; Kind = 'folder' })
    }
  }
}

# ---------- 2. 브라우저 ----------
if ($Opt.Browser) {
  Say ''; Say '--- 2. 브라우저 기록·로그인 ---' 'Cyan'
  Say '  즐겨찾기를 내보내지 않았다면 N을 누르고 먼저 내보내세요.' 'Yellow'
  $browsers = @(
    @{ L = '크롬'; P = (Join-Path $Local 'Google\Chrome\User Data'); N = @('chrome') },
    @{ L = '엣지'; P = (Join-Path $Local 'Microsoft\Edge\User Data'); N = @('msedge') },
    @{ L = '웨일'; P = (Join-Path $Local 'Naver\Naver Whale\User Data'); N = @('whale') },
    @{ L = '파이어폭스'; P = (Join-Path $Roam 'Mozilla\Firefox'); N = @('firefox') },
    @{ L = '파이어폭스 캐시'; P = (Join-Path $Local 'Mozilla\Firefox'); N = @('firefox') }
  )
  $seenB = @{}
  foreach ($b in $browsers) {
    $seenB[$b.P] = 1
    if (-not (Test-Path -LiteralPath $b.P)) { continue }
    if (-not (WaitClosed $b.L $b.N)) { continue }
    Offer "$($b.L) 기록·로그인·비밀번호" $b.P
  }
  # 그 밖의 크롬 방식 브라우저(Aside 등): 'User Data\Local State'가 있는 폴더를 두 단계까지 찾는다
  Say ''; Say '  다른 브라우저(Aside 등)를 찾는 중...'
  foreach ($base in @($Local, $Roam)) {
    Get-ChildItem -LiteralPath $base -Directory -Force -ErrorAction SilentlyContinue | ForEach-Object {
      if ($_.Name -eq 'Packages') { return }
      $cands = @($_.FullName) + @(Get-ChildItem -LiteralPath $_.FullName -Directory -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
      foreach ($c in $cands) {
        $ud = Join-Path $c 'User Data'
        if ($seenB[$ud] -or -not (Test-Path -LiteralPath (Join-Path $ud 'Local State'))) { continue }
        $seenB[$ud] = 1
        $name = Split-Path $c -Leaf
        if (WaitClosed $name @($name, ($name -replace '\s', ''))) { Offer "다른 브라우저: $name 기록·로그인·비밀번호" $ud }
      }
    }
  }
}

# ---------- 2-1. 구글 계정 ----------
if ($Opt.Google) {
  Say ''; Say '--- 2-1. 구글 계정 ---' 'Cyan'
  $drive = Join-Path $Local 'Google\DriveFS'
  if (Test-Path -LiteralPath $drive) {
    Say '  PC용 구글 드라이브 앱이 있어요. 앱 설정에서 "계정 연결 해제"를 먼저 하는 것이 가장 안전해요.' 'Yellow'
    Say '  클라우드(drive.google.com)에 있는 파일은 지우지 않아요.' 'Yellow'
    if (WaitClosed '구글 드라이브 앱' @('GoogleDriveFS')) { Offer '구글 드라이브 앱 계정·캐시' $drive }
  } else { Say '  PC용 구글 드라이브 앱 기록이 없어요.' }
  $chrome = Join-Path $Local 'Google\Chrome\User Data'
  if (-not $Opt.Browser -and (Test-Path -LiteralPath $chrome)) {
    Say '  크롬에 로그인한 구글 계정은 크롬 사용자 데이터를 지워야 함께 지워져요.'
    if (WaitClosed '크롬' @('chrome')) { Offer '크롬 구글 로그인·기록·비밀번호' $chrome }
  } elseif (Test-Path -LiteralPath $chrome) { Say '  크롬 구글 로그인은 2번 브라우저 항목에서 함께 지워요.' }
  Say '  Windows 설정 > 계정 > 이메일 및 계정에 구글 계정이 있으면 직접 제거하세요.' 'Yellow'
}

# ---------- 3. 카카오톡 ----------
if ($Opt.Kakao) {
  Say ''; Say '--- 3. 카카오톡 PC ---' 'Cyan'
  if (WaitClosed '카카오톡' @('KakaoTalk')) {
    Offer '카카오톡 로그인·대화 기록' (Join-Path $Local 'Kakao\KakaoTalk')
  }
  Say '  교육청 메신저는 프로그램에서 직접 로그아웃하세요.' 'Yellow'
}

# ---------- 3-1. 메신저·카카오톡 받은 파일 (내 문서) ----------
if ($Opt.MsgFiles) {
  Say ''; Say '--- 3-1. 메신저·카카오톡 받은 파일 (내 문서) ---' 'Cyan'
  Say "  내 문서: $Docs"
  Say '  받은 파일에는 업무 자료와 학생 개인정보가 섞여 있어요. 4단계에서 백업했는지 확인하세요.' 'Yellow'
  $found = @(Get-ChildItem -LiteralPath $Docs -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '메신저|messenger|쿨메|coolmsg|카카오톡|kakaotalk|받은\s?파일' })
  if (-not $found.Count) { Say '  내 문서에서 메신저·카카오톡 폴더를 찾지 못했어요. 받은 파일 저장 위치를 바꿨다면 직접 확인하세요.' }
  else {
    Say '  메신저 프로그램과 카카오톡을 모두 종료한 뒤 진행하세요.' 'Yellow'
    if (WaitClosed '카카오톡' @('KakaoTalk')) {
      foreach ($f in $found) {
        Say ("  파일 {0}개" -f @(Get-ChildItem -LiteralPath $f.FullName -Recurse -Force -File -ErrorAction SilentlyContinue).Count) 'DarkGray'
        Offer "받은 파일 폴더: $($f.Name)" $f.FullName
      }
    }
  }
}

# ---------- 3-2. AI 앱·기타 앱 로그인 ----------
if ($Opt.Apps) {
  Say ''; Say '--- 3-2. AI 앱·기타 앱 로그인 정보 ---' 'Cyan'
  Say '  앱 폴더를 지우면 그 앱의 로그인·쿠키·설정이 지워져요. 앱은 다시 설치하지 않아도 로그인 화면부터 시작해요.'
  Say '  지우기 전에 해당 앱을 모두 종료하세요.' 'Yellow'
  $seen = @{}
  if (WaitClosed 'Claude·ChatGPT·Cursor 앱' @('claude', 'ChatGPT', 'Cursor', 'codex')) {
    $known = @(
      @{ L = 'Claude 앱'; P = (Join-Path $Roam 'Claude') },
      @{ L = 'Claude Code 로그인·기록'; P = (Join-Path $Home_ '.claude') },
      @{ L = 'Claude Code 설정'; P = (Join-Path $Home_ '.claude.json') },
      @{ L = 'Codex 로그인·기록'; P = (Join-Path $Home_ '.codex') },
      @{ L = 'Gemini CLI 로그인·기록'; P = (Join-Path $Home_ '.gemini') },
      @{ L = 'Cursor'; P = (Join-Path $Roam 'Cursor') },
      @{ L = 'GitHub Copilot 로그인'; P = (Join-Path $Local 'github-copilot') }
    )
    foreach ($k in $known) { if (Test-Path -LiteralPath $k.P) { $seen[$k.P] = 1; Offer $k.L $k.P } }
    # Microsoft Store로 설치한 AI 앱(ChatGPT 등): 앱 데이터만 비운다
    Get-ChildItem -LiteralPath (Join-Path $Local 'Packages') -Directory -Force -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -match 'ChatGPT|OpenAI|Claude|Anthropic|Perplexity|Gemini|wrtn' } | ForEach-Object {
        foreach ($sub in @('LocalCache', 'LocalState')) {
          $p = Join-Path $_.FullName $sub
          if (Test-Path -LiteralPath $p) { $seen[$p] = 1; Offer "스토어 앱 데이터: $($_.Name)\$sub" $p 'contents' }
        }
      }
  }
  # 그 밖에 쿠키·로그인 저장소를 가진 앱 (Electron·Chromium 방식 앱)
  Say ''; Say '  쿠키를 가진 다른 앱을 찾는 중...'
  foreach ($base in @($Roam, $Local)) {
    Get-ChildItem -LiteralPath $base -Directory -Force -ErrorAction SilentlyContinue | ForEach-Object {
      $d = $_.FullName
      if ($seen[$d]) { return }
      if ($_.Name -match '^(Microsoft|Packages|Temp|Google|Naver|Kakao|Claude|Cursor)$') { return }
      if ((Test-Path -LiteralPath (Join-Path $d 'Network\Cookies')) -or (Test-Path -LiteralPath (Join-Path $d 'Cookies')) -or (Test-Path -LiteralPath (Join-Path $d 'Local Storage'))) {
        $seen[$d] = 1; Offer "로그인 정보가 있는 앱: $($_.Name)" $d
      }
    }
  }
}

# ---------- 4. 최근 문서 ----------
if ($Opt.Recent) {
  Say ''; Say '--- 4. 최근 문서 목록 ---' 'Cyan'
  Offer '최근 문서 목록 (파일은 지우지 않음)' (Join-Path $Roam 'Microsoft\Windows\Recent') 'contents'
}

# ---------- 5. 저장된 비밀번호 ----------
$creds = @()
if ($Opt.Cred) {
  Say ''; Say '--- 5. Windows에 저장된 비밀번호 ---' 'Cyan'
  $creds = @(cmdkey /list | Select-String -Pattern '^\s*(대상|Target)\s*:\s*(.+)$' | ForEach-Object { $_.Matches[0].Groups[2].Value.Trim() } | Where-Object { $_ -and $_ -notmatch 'virtualapp/didlogical' })
  if (-not $creds) { Say '  저장된 비밀번호가 없어요.' }
  else {
    $creds | ForEach-Object { Say "    $_" 'DarkGray' }
    if (-not $AutoYes -and -not (Ask '  위 저장된 비밀번호를 모두 지울까요?')) { $creds = @() }
  }
}

# ---------- 6. 휴지통 / 7. 빈 공간 ----------
$doRecycle = $false; $doWipe = $false
if ($Opt.Recycle) { Say ''; Say '--- 6. 휴지통 ---' 'Cyan'; $doRecycle = $AutoYes -or (Ask '  휴지통을 비울까요?') }
if ($Opt.Wipe) {
  Say ''; Say '--- 7. 빈 공간 덮어쓰기 ---' 'Cyan'
  $wd = $Opt.WipeDrive
  if (Test-Path "$($wd):\") {
    Say "  $($wd): 드라이브의 빈 공간을 덮어써서, 이미 지운 파일을 되살리지 못하게 합니다. 오래 걸려요."
    Say '  SSD라면 필요 없어요. 하드디스크(HDD)일 때만 하세요.' 'Yellow'
    $doWipe = Ask "  $($wd): 드라이브 빈 공간을 덮어쓸까요?"
  } else { Say "  $($wd): 드라이브가 없어요." }
}

# ---------- 마지막 확인 ----------
Say ''; Say '==============================================' 'Cyan'
Say ' 지울 목록' 'Cyan'
Say '==============================================' 'Cyan'
$Plan | ForEach-Object { Say ("  - {0}: {1}" -f $_.Label, $_.Path) }
if ($creds.Count) { Say ("  - 저장된 비밀번호 {0}개" -f $creds.Count) }
if ($doRecycle) { Say '  - 휴지통 비우기' }
if ($doWipe) { Say "  - $($Opt.WipeDrive): 빈 공간 덮어쓰기" }
if (-not $Plan.Count -and -not $creds.Count -and -not $doRecycle -and -not $doWipe) { Say '  지울 것이 없어요.'; Read-Host 'Enter를 누르면 닫혀요'; exit }
Say ''
Say ' 지운 것은 되돌릴 수 없습니다.' 'Red'
$c = (Read-Host ' 정말 지우려면 "삭제"를 입력하세요').Trim()
if ($c -ne '삭제' -and $c.ToLower() -ne 'delete') { Say '입력이 달라서 아무것도 지우지 않았어요.'; Read-Host 'Enter를 누르면 닫혀요'; exit }

# ---------- 실행 ----------
$ok = 0; $fail = 0
foreach ($t in $Plan) {
  try {
    if ($t.Kind -eq 'contents') { Get-ChildItem -LiteralPath $t.Path -Force | Remove-Item -Recurse -Force -ErrorAction Stop }
    else { Remove-Item -LiteralPath $t.Path -Recurse -Force -ErrorAction Stop }
    Say ("  지움: {0}" -f $t.Label) 'Green'; $ok++
  } catch { Say ("  못 지움: {0} - {1}" -f $t.Label, $_.Exception.Message) 'Red'; $fail++ }
}
foreach ($k in $creds) { cmdkey /delete:$k | Out-Null; if ($LASTEXITCODE -eq 0) { $ok++ } else { $fail++; Say "  못 지움: 비밀번호 $k" 'Red' } }
if ($creds.Count) { Say '  저장된 비밀번호를 지웠어요.' 'Green' }
if ($doRecycle) { try { Clear-RecycleBin -Force -ErrorAction Stop; Say '  휴지통을 비웠어요.' 'Green'; $ok++ } catch { Say '  휴지통을 비우지 못했어요. 직접 비우세요.' 'Red'; $fail++ } }
if ($doWipe) { Say '  빈 공간 덮어쓰는 중... 창을 닫지 마세요.' 'Yellow'; cipher /w:"$($Opt.WipeDrive):\"; $ok++ }

Say ''
Say ("끝났어요. 성공 {0}개, 실패 {1}개" -f $ok, $fail) 'Cyan'
if ($fail) { Say '못 지운 것은 사용 중이거나 권한이 없는 경우예요. 프로그램을 닫거나 정보 담당 선생님께 문의하세요.' 'Yellow' }
Say '이 스크립트 파일도 지우고, 다운로드 폴더와 휴지통을 확인하세요.'
if ($Opt.Apps) { Say 'AI 서비스(ChatGPT, Claude, Gemini, 뤼튼, Aside 등)는 웹 설정에서 "모든 기기에서 로그아웃"을 하고, 학생 정보를 넣은 대화는 지우세요.' 'Yellow' }
if ($Opt.Google) { Say '마지막으로 휴대폰에서 구글 계정 > 보안 > 내 기기(myaccount.google.com/device-activity)에 들어가 이 PC를 로그아웃하세요.' 'Yellow' }
Read-Host 'Enter를 누르면 닫혀요'
`);
    return L.join('\r\n');
  }

  const api = { ITEMS, script };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WIPE = api;
})(typeof window !== 'undefined' ? window : globalThis);
