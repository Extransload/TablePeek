# TablePeek 아키텍처 설계

작성: 2026-10-16 · 갱신: 2026-11-12 · 상태: 배포 중 (v0.8.0까지 릴리스, 데스크톱 앱·AI로 SQL 작성·MCP 포함)

## 1. 제품 정의

성능을 최우선으로 하는 크로스플랫폼(macOS·Windows·Linux) DB 클라이언트.
단일 바이너리(CLI)가 로컬 엔진을 띄우고 UI는 브라우저에서 동작한다. macOS(Apple silicon)·Windows에는 같은 서버를 앱 안에서 띄워 네이티브 창에 보여 주는 데스크톱 앱(Tauri 2)도 있다.

### 확정 결정 (논의 결과)

| 항목 | 결정 | 근거 |
|---|---|---|
| 제품명 | TablePeek (`tablepeek`) | 담백한 두 단어 이름. "테이블을 가볍게 들여다본다"는 성격을 담음 |
| 배포 형태 | Model C — 로컬 동반자 (CLI + 브라우저 UI, 또는 같은 서버를 품은 데스크톱 앱) | 서버 운영 비용 0. 무설치 SaaS는 로컬 DB 접속 불가 + 자격증명 보관 부담 |
| UI 위치 | 웹 UI 하나. 브라우저 탭 또는 데스크톱 앱(Tauri 2, macOS·Windows)의 웹뷰에서 같은 서버 페이지를 연다. 데스크톱 앱은 페이지에 네이티브 API를 열지 않는다 | 한글 IME·에디터 성숙도, 크로스플랫폼 자동 확보 |
| 엔진 언어 | Rust (tokio) | 성능 최우선, 메모리 안전, 단일 툴체인 |
| 엔진 노출 | 127.0.0.1 전용 HTTP + WebSocket (M2 적용), Host 헤더 검증 | 브라우저는 DB에 직접 TCP 연결 불가 — 물리적 제약 |
| 결과 전송 | M0: JSON → M2 이후: Arrow IPC 스트리밍 (적용) | 컬럼형 버퍼로 zero-copy 정렬·필터, 윈도우 페치로 전량 로드 회피 |
| 렌더링 | Canvas 가상화 그리드 (M1 적용, M3 셀 편집) | DOM 테이블은 대량 행에서 한계 |
| SQL 에디터 | CodeMirror 6 (M1 적용) | 브라우저 네이티브 IME가 최대 리스크를 제거 |
| 파일 탐색 | OS 기본 파일 선택 창(`/api/fs/pick`: macOS `NSOpenPanel`(첫 선택 때 띄워 계속 쓰는 JXA 헬퍼: 첫 표시 ~1초, 이후 ~0.1초), Windows `OpenFileDialog`, Linux zenity/kdialog). 없는 환경은 엔진측 디렉터리 API(`/api/fs/list`) + 브라우저 모달 | 서버가 루프백 전용이라 선택 창이 브라우저와 같은 화면에 뜸. 경로 직접 입력은 오타·미검증 위험 |
| 원격 접속 | SSH 터널 내장(russh, M4) + OS 키체인(keyring) | 클라우드 릴레이·서버 비용 불필요, 비밀 정보는 키체인만 |
| 편집 안전 | PK 기반 단일 셀 UPDATE + 명시적 트랜잭션(M3), 행 추가/삭제(M9) | 안전한 최소 편집 표면. 세션 스냅샷 패치로 일관성 유지. 구조 변경 시 전 세션 무효화 |
| 다중 DB | 엔진 13종: SQLite · PostgreSQL · MySQL/MariaDB · CockroachDB · SQL Server · Oracle · ClickHouse · Cassandra · ScyllaDB · MongoDB · Elasticsearch · OpenSearch · Redis/Valkey (구조는 `docs/ENGINES.md`) | 드라이버 선택은 연결 모달에서. 여러 연결을 동시에 열고 상단 연결 바에서 오간다 |
| AI로 SQL 작성 | 선택 기능(기본 꺼짐). omp처럼 모델 선택기 하나(`모델 · 연결`)를 두고, 그 아래 연결을 모델 계열별로 묶되 연결 방법마다 독립된 행으로 둔다. GPT·OpenAI: ChatGPT 로그인(OpenAI의 오픈소스·로컬 앱용 Sign in with ChatGPT)·Codex CLI·API 키(곧 지원). Claude·Anthropic: API 키(곧 지원). Claude Code CLI 연결은 Anthropic 약관이 서드파티 앱의 구독 사용을 분명히 허용하지 않아 닫았다. Gemini·Google: API 키(유일한 방법, OS 키체인). 기타: OpenRouter·Ollama·LM Studio(곧 지원). CLI는 사용자가 설치·로그인한 것을 그 요금제로 쓰고 TablePeek은 아무것도 저장하지 않는다. 직접 입력(OpenAI 호환 주소)은 없앴다. 자체 계정·중계 없음 | 서버 운영 비용 0 유지. 같은 모델로 가는 길을 방식별 메뉴로 늘어놓지 않고, 연결은 한 번 하고 모델만 고르게 한다. 모델 목록은 각 제공자에게서 읽는다. 구독 로그인은 제공자가 공식으로 허용한 것만: OpenAI는 허용(Business·Enterprise 워크스페이스는 관리자 승인 없이는 막힘 → Codex CLI·Gemini API 키), Anthropic은 서드파티의 Claude 구독 OAuth를 금지(2026-02) → Claude는 Anthropic API 키로(곧 지원). 입력 중 제안은 ChatGPT·Gemini만(Codex CLI는 답마다 약 6초). 스키마만 보내고 행은 보내지 않는다 |
| 개발 기간 | 제약 없음 (성능 우선) | |

## 2. 구성도

```
[사용자 머신]
  [브라우저 탭 또는 데스크톱 앱 창]  웹 UI (React + CodeMirror 6 + Canvas 그리드)
       │  REST + WebSocket(Arrow IPC) + x-tablepeek-token
       ▼
  [tablepeek CLI 프로세스 또는 데스크톱 앱 프로세스]
    tablepeek-server (axum)
      - 정적 자산(rust-embed), 토큰·Host 검증
      - WS 스트리밍, SSH 터널(russh)
      - store.json(비밀 아님) + OS 키체인(비밀번호·AI 키) + ui-state.json(화면 상태) + ai.json(AI 설정)
      - AI 제공자 호출(reqwest, SSE → NDJSON 중계)
    tablepeek-engine
      - 엔진 등록부(registry.rs): 엔진마다 DriverFactory·Driver 구현 (rusqlite, tokio-postgres, mysql_async, tiberius, oracledb, …)
              │
              ▼ (SSH 터널 경유 가능)
  SQLite 파일 / PostgreSQL / MySQL / CockroachDB / SQL Server / Oracle / ClickHouse / Cassandra·ScyllaDB / MongoDB / Elasticsearch·OpenSearch
```

화면 상태(설정·언어·워크스페이스와 탭·초안·열 너비·패널 크기·최근 쿼리 등)는 `~/.tablepeek/ui-state.json`에 키-값으로 둔다. 브라우저 localStorage는 출처(포트 포함)마다 따로라서, 실행마다 포트가 바뀌는 서버에서는 매번 빈 상태가 된다. 페이지는 앱 모듈을 불러오기 전에 `GET /api/ui-state`로 한 번 읽어 메모리에 올리고(`web/src/persist.ts`), 바뀐 키만 잠깐 모았다가 `PUT /api/ui-state`(`{set, remove}`)로 보낸다. 페이지가 숨거나 닫힐 때는 바로 보낸다. 서버는 파일 잠금 아래 파일을 다시 읽고 이름 붙은 키만 바꿔 원자적으로 교체하므로, 같은 폴더를 쓰는 다른 TablePeek 프로세스가 쓴 키는 남는다. 요청에는 페이지 id(`writer`)와 번호(`seq`)가 붙고, 요청마다 아직 저장되지 않은 키를 모두 지금 값으로 싣는다. 서버는 그 페이지가 이미 저장한 번호보다 오래된 요청을 건너뛰므로, 닫힐 때 바로 보낸 요청보다 먼저 나간 요청이 늦게 닿아도 새 값을 덮지 않는다. 초안·열 너비처럼 맵 전체를 읽고 고쳐 쓰는 키가 있어서 페이지의 사본은 늘 최신이어야 한다: 같은 출처의 페이지끼리는 `BroadcastChannel`(`tablepeek.ui-state`)로 바뀐 키를 바로 알리고, 다른 출처(다른 포트의 서버, 데스크톱 앱)가 쓴 것은 페이지가 다시 앞에 오거나 포커스를 받을 때 `GET`으로 다시 읽어, 마지막으로 안 서버 값과 달라진 키만 받는다(이 페이지에서 저장 전이거나 읽는 사이에 바뀐 키는 제외). 읽기에 실패한 페이지(서버 꺼짐, 지난 실행의 토큰)는 메모리에만 두고 저장하지 않는다. 출처마다 처음 한 번, localStorage에 남은 `tablepeek.*` 키 중 서버에 없는 것을 옮겨 오고 표시(`tablepeek.ui-state-imported`)를 남긴다. localStorage에는 실행마다 바뀌는 토큰만 남는다.

## 3. 크레이트 경계

| 크레이트 | 책임 | 의존 |
|---|---|---|
| `tablepeek` | CLI 엔트리: `serve` 서브커맨드, 브라우저 오픈, MCP stdio 서버 | server, engine |
| `tablepeek-desktop` | macOS·Windows 데스크톱 앱(Tauri 2). 서버를 앱 안에서 띄우고 네이티브 창에 보여 준다 | server |
| `tablepeek-android` | 안드로이드 앱(Tauri 2, 실험). 서버를 앱 안에서 띄우고 앱 창에 보여 준다. 설정은 앱 데이터 폴더(`HOME`으로 둠). 새 창으로 여는 링크는 시스템 브라우저로 보낸다. 안드로이드가 아닌 대상에서는 빈 라이브러리. 릴리스는 `TABLEPEEK_DIST=android`로 빌드해 APK를 릴리스 열쇠로 서명한다 | server |
| `tablepeek-server` | axum 라우터, 토큰·Host 인증, 웹 자산(rust-embed), WS 스트리밍, 세션 스냅샷·저널, SSH 터널(russh), store.json·키체인 | engine, types |
| `tablepeek-engine` | 커넥션·세션·쿼리 실행. 엔진 등록부(`registry.rs`)와 엔진별 `DriverFactory`·`Driver` 구현(`src/engines/<id>/`), Arrow IPC 직렬화, 쿼리 취소, 행 추가·삭제 | types |
| `tablepeek-types` | 메시지·결과·접속 설정 공용 타입 (serde) | — |

의존 방향은 항상 위→아래. server는 engine만, engine은 types만 안다.

서버 기동(127.0.0.1 바인딩, 실행마다의 토큰, 허용 Host, `~/.tablepeek`의 store·업데이트 확인)은 `tablepeek_server::launch::Server`가 맡고, CLI와 데스크톱 앱이 같이 쓴다.

### 데스크톱 앱

- **구조.** Tauri의 tokio 런타임에서 `launch::Server`를 빈 포트로 띄우고, 첫 창을 `WebviewUrl::External(http://127.0.0.1:<port>/?token=…)`로 연다. 페이지는 브라우저에서와 같은 서버 페이지라 Tauri IPC·capability는 하나도 열지 않는다(opener 플러그인의 링크 가로채기 스크립트도 끈다). 앱을 끝내면 서버도 프로세스와 함께 끝난다. Linux에서는 Tauri 의존성을 빼고 바이너리가 안내만 하고 끝나, Linux CI의 workspace 빌드에 webkit2gtk가 필요 없다.
- **창 핸들러**(`src/window.rs`, 모든 창에 같게). `on_navigation`: 이 서버(`127.0.0.1`/`localhost`의 같은 포트)와 `about:`·`blob:`·`data:`만 창 안에서 열고, http(s)·mailto는 시스템 브라우저로 넘기고 취소한다. 같은 서버의 `/close-window`로 가려 하면 이동은 취소하고 그 창을 닫는다(페이지 `web/src/appWindow.ts`, 마지막 창이면 앱이 끝난다). `on_new_window`: 같은 서버 주소(`window.open('/?conn=…')`)는 새 앱 창, 나머지(OIDC 로그인, 릴리스 노트)는 시스템 브라우저. `on_download`: 페이지가 시작한 내려받기를 다운로드 폴더에 같은 이름으로, 있으면 `이름 (1).확장자`로 저장(내보내기·키·셀·GridFS 파일 저장은 서버가 사용자가 고른 경로에 쓰므로 여기를 거치지 않음). `disable_drag_drop_handler`로 파일 끌어 놓기는 페이지가 받는다. `initialization_script`가 페이지 스크립트보다 먼저 루트에 `data-app="desktop"`을 달아, 페이지(`web/src/shortcuts.ts`의 `IN_DESKTOP_APP`)가 앱에서만 다른 기본 단축키(⌘R = 새로고침)를 쓴다.
- **macOS 메뉴**(`src/menu.rs`). WKWebView의 복사·붙여넣기·실행 취소가 편집 메뉴 항목을 거치므로 편집 메뉴는 둔다. 페이지 단축키를 메뉴가 먼저 가져가지 않도록 ⌘W, ⌘T, ⌘N, ⌘R 항목은 두지 않고, 창 닫기는 ⇧⌘W. ⌘W는 페이지가 한 단계씩 닫는다: 앞의 탭, 탭이 없으면 그 연결, 홈에서는 창(마지막 창이면 앱 종료). 브라우저 탭에서는 홈의 ⌘W를 브라우저가 처리한다. WKWebView는 ⌘R로 페이지를 다시 읽지 않으므로 ⌘R은 페이지의 새로고침(스키마와 앞의 테이블을 다시 읽기)이 된다. 브라우저 탭에서는 ⌘R이 페이지 새로고침으로 남는다(설정 › 단축키에서 직접 지정하면 가져온다).
- **업데이트.** 서버의 `update::Installer` 트레이트(`prepare`: 확인·내려받기·서명 확인 후 묶음을 메모리에 보관, `apply`: 설치 후 다시 시작)를 앱이 tauri-plugin-updater의 `Update::download`·`Update::install`로 구현해 `UpdateChecker`에 넘긴다(AppState 필드가 아니다). 확인이 건너뛰지 않은 새 정식 릴리스를 찾으면 `UpdateChecker`가 클릭 없이 백그라운드에서 `prepare`를 돌리고(확인마다 릴리스당 한 번, 이미 받은 버전은 다시 받지 않고 더 새 버전이 나오면 바꾼다), 서버는 한 시간마다 상태를 스스로 물어 하루 한 번 확인 주기를 지킨다. `GET /api/update`의 `install`이 `idle`/`checking`/`downloading`(바이트)/`ready`/`installing`/`error`(`during: prepare|apply`)를 알려 주고, `ready`면 페이지가 앱 바와 홈 화면에 **다시 시작해서 업데이트** 알약을 띄운다. 클릭하면 토큰을 확인하는 `POST /api/update/install`이 `apply`를 부른다. 내려받기와 설치는 한 번에 하나만 돈다. 매니페스트는 최신 정식 릴리스의 `latest.json`, 묶음은 tauri.conf.json의 공개 키로 서명을 확인한다.

## 4. 보안 모델

- **127.0.0.1 바인딩만** — 외부 인터페이스 노출 금지.
- **실행 시마다 랜덤 토큰** 발급. 페이지 로드 시 쿼리 파라미터, API 호출 시 `x-tablepeek-token` 헤더로 검증(WS 핸드셰이크는 `?token=`). `/api/*` 전 경로는 본문·업그레이드를 읽기 전에 미들웨어에서 토큰을 확인하고, 없거나 맞지 않으면(서버가 다시 시작돼 바뀐 토큰) 언제나 401 `{code:"invalid_token"}`을 준다.
- **Host 헤더 검증** (M2 적용) — DNS 리바인딩 방어. `localhost:<port>`로 연 페이지(`/api/` 밖의 GET·HEAD)는 시작 URL의 `127.0.0.1:<port>`로 307 리다이렉트한다. 브라우저는 토큰을 출처마다 따로 저장하므로 주소를 하나로 모은다. API 호출은 두 이름 모두에서 그대로 응답한다.
- 자격증명: DB/SSH 비밀번호는 **OS 키체인에만** 저장(사용자가 "비밀번호도 저장" 선택 시). `~/.tablepeek/store.json`에는 비밀번호를 기록하지 않으며 SSH 개인키 경로만 저장. 키체인 호출(저장·읽기·삭제·되돌리기)은 모두 비동기 작업자 밖(`spawn_blocking`)에서 하고, macOS `security`는 20초 안에 답이 없으면(잠금 해제 창을 아무도 안 누를 때) 끝내고 "키체인 응답이 없습니다 — 잠금 해제 창을 확인하세요"로 실패한다. 저장은 이미 쓴 항목을 되돌린다. 멈춘 키체인 호출 하나가 다른 요청을 막지 않는다.
- SSH 터널(russh, M4): 원격 DB는 사용자 머신에서 SSH 채널을 열어 127.0.0.1 임의 포트로 포워딩. PG 호스트/포트는 SSH 서버 관점 주소로 지정.
- TLS: PostgreSQL/CockroachDB는 `ssl_mode=disable/prefer/require`와 CA·클라이언트 인증서(mTLS)를 지원한다. MySQL은 `SslOpts`로 CA·클라이언트 인증서를 적용하며 `prefer`는 TLS 실패 시 평문으로 폴백한다. 모든 rustls 경로는 `ensure_crypto_provider()`로 ring provider를 먼저 설치한다. 연결 전 점검은 `/api/fs/stat`으로 로컬 인증서·SSH 키 파일의 존재/파일 여부/읽기 가능 여부만 확인하고 실제 접속은 하지 않는다.

## 5. 성능 원칙과 목표

원칙 (M2에서 전부 적용):
1. 결과는 컬럼형 버퍼(Arrow)로 보관한다.
2. 그리드는 보이는 셀만 즉시 페인트한다 (가상화) — 윈도우 단위(기본 1,000행) 지연 페치.
3. 전량 로드 금지 — max_rows 상한(기본 10,000) + 커서 윈도우 페치.
4. UI/쿼리 스레드 블로킹 금지 — 전부 비동기, 취소는 백엔드 취소 토큰으로 실행 중 쿼리만 중단.

목표(측정 기준):
- 시작: < 1.5초 (CLI 실행 → 브라우저 첫 화면)
- 스크롤: 100만 행에서 60fps 유지
- 첫 결과: < 300ms (로컬, 소형 테이블)
- 유휴 메모리: < 300MB

## 6. 프로토콜 요약 (M2~M9)

- **WS `/api/ws`** (전 메시지 `id` 상관):
  - C→S: `query{sql,max_rows,window}` · `fetch{offset,limit}` · `cancel` · `edit{session,table,pk,column,value,row,col}` · `insert_row{table,values[{column,value}]}` · `delete_row{table,pk[{column,value}]}` · `tx{begin|commit|rollback}`
  - S→C: `meta` → (행>0이면) Arrow IPC 바이너리 → `window{offset,count}` · `error{code,message,cancelled,…}`(REST 오류와 같은 필드, 아래) · `edited` · `row_change{op,rows_affected,invalidate}` · `tx{state,invalidate?}`
- **오류 응답** (`docs/ERRORS.md` §2): REST·WS 모두 `{code, message}`에 아는 만큼 `sqlstate`(PG·CockroachDB·MySQL) · `position`(`{offset}` 문장 안 1부터 센 글자 — PG·SQLite `sqlite3_error_offset`, 또는 `{line}` — MySQL `at line N`·SQL Server) · `server_code`(MongoDB code, MySQL errno, SQL Server 번호, SQLite 확장 코드) · `code_name`(MongoDB) · `details`(PG `detail`·`hint`·`schema`·`table`·`column`·`constraint`·`datatype`, MongoDB `errInfo`·`writeErrors[{index,code,code_name?,message,errInfo?}]` canonical EJSON, MongoDB 서버 선택 실패의 `topology`·`set_name`·`servers[{address,type,error}]`) · `raw`(드라이버 원문 전체, 연결 문자열 비밀번호 가림)를 덧붙인다. `message`는 사람에게 보일 첫 줄로, 엔진 라벨·`[SQLSTATE …]`·`ERROR 1064 (42000):` 같은 코드 꼬리 없이 데이터베이스의 말만 담는다(코드는 필드로, 원문은 `raw`로). 사용자가 고칠 수 있는 실패(인증, 연결 거부, 문법, 제약, 트랜잭션 상태, 인증서 설정)는 `내부 오류`(`internal`)가 아니며, `TLS 연결 실패:`는 원인이 TLS일 때만 붙는다. MongoDB 연결 실패는 드라이버 오류 종류로 한 줄 요약한다: `MongoDB 인증 실패: …`(18 AuthenticationFailed), `복제 세트 'rs0'에서 닿을 수 있는 프라이머리가 없습니다 … 직접 연결(directConnection)을 켜세요`, `서버에 연결할 수 없습니다 (연결 거부): host:port`, `호스트를 찾을 수 없습니다`, `DNS 조회 실패`. 연결 실패의 `code`는 `connect_failed`, 다른 MongoDB 오류는 `mongo_<code>`. 문서별 삽입 실패(`insert`의 `errors[]`)도 `server_code`·`code_name`·`details.errInfo`를 갖는다. MCP는 이 필드를 `[SQLSTATE …, offset N]` 꼬리로 붙여 돌려준다.
- **세션·편집 (M3·M9)**: 결과 세션 상한 8(최근 사용 유지). 셀 편집은 PK 단일 행 UPDATE, 행 추가는 지정 컬럼 INSERT(빈 배열=DEFAULT VALUES), 행 삭제는 PK 일치 DELETE. 성공 시 서버가 세션 스냅샷 셀을 패치(M9: 행 추가/삭제는 `row_change.invalidate=true`를 보내고 전 세션을 비움 → UI가 활성 탭 재실행). 트랜잭션 중 편집은 저널(old 값) 기록, 구조적 변경(행 추가/삭제)은 저널에 `Structural` 마커 → `rollback` 시 전 세션 무효화(`tx.invalidate=true`), `commit`/`begin` 시 저널 폐기.
- **REST**: `/api/engines`(등록된 엔진 정의 전체 `{engines:[{id,aliases,label,paradigm,family,transport,default_port?,url_schemes,capabilities,connection}],keychain}`, `docs/ENGINES.md` §3. `keychain`: 이 기기에 비밀번호를 둘 키체인이 있는지. Android는 `false`라 연결 창이 저장 방식을 숨기고, 서버는 비밀번호 저장 요청을 `keyring_error`로 거절한다) · `/api/meta`(+`capabilities`: 접속한 연결의 실제 능력) · `/api/doc/*`(문서형 엔진: `databases`·`collections`·`stats`·`find`·`count`·`aggregate`·`distinct`·`insert`·`update`·`replace`·`delete`·`indexes`(GET·POST·DELETE)·`explain`·`command`·`perf`(`serverStatus` 일부)·`update/preview`(트랜잭션 안에서 앞 몇 건을 고쳐 읽고 `abortTransaction`, 단일 서버는 `previewed:false`)·`search-indexes`(GET·POST·PUT·DELETE, Atlas Search가 없으면 `unsupported_capability`)·`watch`(변경 스트림 NDJSON, 15초마다 `$heartbeat`, `resumeAfter`)·`gridfs/{buckets,files,upload}`(스트리밍 올리기). 내보내기와 GridFS 파일 저장은 `/api/export`의 `docs`·`grid_fs` 원천. find·count·aggregate·explain과 내보내기는 `collation`·`hint`·`maxTimeMS`를 받음. 본문·응답은 canonical EJSON, 오류는 `mongo_<code>`+원문, 조건 없는 `many`·`drop`·`dropDatabase`·`collMod`·`renameCollection`·`killOp`·`profile` 수준 바꾸기·`$out`/`$merge` 집계·검색 인덱스와 GridFS 파일 삭제는 `confirmed:true` 필요, SQL 엔진에서는 `unsupported_capability`. `perf`·`watch`·GridFS 올리기·내보내기와 상태 명령(`currentOp`·`killOp`·`top` 등)은 연결의 게이트 밖에서 돌아 긴 쿼리 뒤에서 기다리지 않음. `docs/MONGODB.md` §6·§6.1·§8.3) · `/api/exec`(문 하나 실행, 결과 행은 최대 10,000행 + `truncated`) · `/api/open`(SQLite/데모 전환. 이미 열린 파일이면 그 연결로, 저장 프로필 연결도 같음. SQLite 기록·안전 모드는 프로필이 아닌 파일 기준) · `/api/connect`(`{driver, config, ssh?, http_tunnel?}`, 옛 `{driver, postgres:{…}}` 형식도 읽음. 모르는 엔진은 `unsupported_driver` "지원하지 않는 엔진: x") · `/api/connection-info`(`conn`, 연결을 연 설정 `{driver,config}`: 저장된 연결은 저장 프로필, 아니면 연 요청. 엔진 정의의 비밀 필드는 빼고 연결 문자열 안 비밀번호도 지움, 파일·데모는 둘 다 `null`) · `/api/fs/list` · `/api/fs/pick`(OS 파일 선택 창) · `/api/fs/pick-save`(OS 저장 창) · `/api/schema` · `/api/relations`(`conn`·`system`, 연결의 외래 키 전체 `{relations:[{table,columns,ref_table,ref_columns}]}`, 테이블 이름은 `/api/schema` 표기) · `/api/connections`(CRUD + `/{id}/connect`, sqlite 파일 프로필 포함) · `/api/history`(GET/DELETE) · `/api/favorites`(CRUD) · `/api/table`(컬럼·인덱스·외래 키·DDL·추정 행 수·크기) · `/api/server`(버전·크기·가동 시간·세션 목록) · `/api/objects`(뷰·함수·트리거·시퀀스) · `/api/definition`(뷰/함수/트리거/시퀀스 DDL) · `/api/kill`(세션 종료, 지원 엔진만) — 전부 토큰 인증(헤더; `/api/ws`만 쿼리 `token`도).
- **내보내기·SQL 백업** (`crates/tablepeek-server/src/export_job.rs`·`export_file.rs`·`export_sources.rs`, 화면 `web/src/components/ExportModal.tsx`·`DumpModal.tsx`·`SaveLocation.tsx`·`ExportDock.tsx`): 페이지가 저장 경로(`/api/fs/pick-save`의 OS 저장 창 또는 직접 입력, 기본은 `/api/fs/downloads`), 형식(`csv`·`json`·`sql`·`xlsx`·`raw`, gzip), CSV 옵션, 파일의 틀(SQL이면 머리말·테이블마다 주석·CREATE TABLE·인덱스·끝의 외래 키·`dumpBefore`/`dumpAfter`; MySQL은 `SHOW CREATE TABLE`이 인덱스·외래 키를 품으므로 `keysInCreate`)과 항목마다 SELECT·컬럼 정보(INSERT용 이름, 숫자·바이너리·선언 타입) 또는 `source`(MongoDB `docs`·검색 `hits`·Redis `key`·`grid_fs`·`cell`)를 계획해 `POST /api/export`로 보내면, 서버가 `<파일>.part`를 먼저 만들고(이미 있는 파일은 409 `file_exists`, 페이지가 덮어쓸지 묻고 `overwrite`로 다시 보냄) id를 준다. 작업은 요청과 따로 서버 작업으로 돈다. 행은 `SqlDriver::stream_rows`로 DB가 보내는 대로 5,000행 또는 약 8 MiB(`STREAM_BATCH_BYTES`, 모든 엔진)씩 받아(페이징·행 상한·쿼리 시간 제한 없음) 작업 전용 스레드가 `export_file`로 형식에 맞춰 바로 디스크에 쓴다(CSV·JSON은 페이지의 `csvField`·`jsonItems`와 같은 글자, SQL은 `sql_literal`로 INSERT 하나에 1,000행 또는 1 MiB를 넘을 때까지, Excel은 시트당 1,048,576행, 여러 CSV·JSON 항목은 zip, 여러 Excel 항목은 시트별 한 통합 문서). 문서·검색 결과도 1,000건 또는 8 MiB씩 포맷한다. 메모리는 배치 두어 개 수준. `own_session` 항목(테이블·데이터 탭)은 `Engine::connect_sibling`으로 그 작업만의 연결을 슬롯의 터널 경로로 열어 읽고(페이지 세션은 막히지 않음), 쿼리 재실행과 파일·데모는 페이지 세션에서 job으로 게이트를 잡는다. ClickHouse는 `native` 항목을 `export_native`가 DB가 쓴 파일 그대로 받는다. 진행은 `GET /api/export/progress`(`running|done|failed|stopped`, 항목·`item_index`·행·`rows_total`·예상 행·`expected_total`·첫 행을 기다리는 중인 `waiting`·`elapsed_ms`·바이트·경로)를 페이지가 0.5초마다 읽어 오른쪽 아래 카드(`ExportDock`, 속도·남은 시간은 `exportLive.ts`)에 보이고, 창이 앞에 없으면 끝날 때 `POST /api/notify`(macOS 알림 센터, Linux `notify-send`)로 알린다. 중지는 `POST /api/export/stop`(읽던 문장 취소, 별도 연결은 2초 안에 안 끝나면 끊음). 끝나면 `sync_all` 뒤 `.part`를 이름으로 바꾸고, 실패·중지·연결 닫기면 `.part`를 지운다. 페이지만 가진 행(불러온 행, 다시 실행할 수 없는 문장)은 페이지가 파일을 만들어 `POST /api/fs/save?path&overwrite`로 같은 방식(`.part` 뒤 이름 바꾸기)으로 저장한다. 끝난 파일은 `POST /api/fs/reveal`이 Finder·탐색기에서 보여 준다. 복원은 `POST /api/sql/restore?id&encoding&lexing&transaction` 본문에 파일을 한 번 올리고, 서버가 `encoding_rs`로 풀어(BOM 우선) `sql_split`(웹 `sqlSplit.ts`와 같은 규칙, 방언의 `lexing`을 받음)으로 8 MiB씩 나눠 문장마다 job으로 실행한다. `transaction=true`면 앞머리 PRAGMA 뒤 첫 문장 전에 트랜잭션을 열고(MySQL·Oracle DDL의 암묵 커밋 뒤엔 다시 엶) 끝에 한 번 커밋, 실패·중지·읽기 실패면 롤백한다. 파일 자체의 BEGIN·COMMIT·ROLLBACK(`controls_transaction`)은 그 문장에서 거절. 응답은 끝난 뒤 `{statements, stopped, rolled_back, failure:{stage:statement|read|commit, error, statement, line}|null}`, 진행은 `GET /api/sql/restore/progress`, 중지는 `POST /api/sql/restore/stop`(업로드 도착 전에 와도 지켜짐). 연결 점유(`/api/job`)와 세션 설정 스냅샷·되돌리기는 페이지가 앞뒤로 한다.
- **드라이버 취소·한계 (M6~M9)**: SQLite `interrupt` · PG `pg_cancel_backend` · MySQL `KILL QUERY`(실제 실행 중 쿼리에만 유효) · CockroachDB `pg_cancel_backend` · SQL Server `KILL {spid}` + 세션 죽음 감지 시 재접속. MSSQL 트랜잭션은 TDS Transaction Manager RPC 사용(배치 경유 `BEGIN TRAN`은 오류 266). MSSQL 구조 조회는 `sys.*` 카탈로그, DDL 스크립트 재구성.
- **전송 규약**: 행 1개 = Arrow IPC 배치 1개(BATCH_CHUNK 65,536행), Decimal/문자열 타입 매핑은 엔진 `arrow_schema` 참조.

## 7. 마일스톤

| 단계 | 내용 | 상태 |
|---|---|---|
| M0 | 로컬 서버 + 브라우저 UI + SQLite 실행 + JSON 결과 표시 | 완료 |
| M1 | Canvas 가상화 그리드, CodeMirror 6, 복사·키보드 내비게이션, `--db` 파일 UX | 완료 |
| M2 | WebSocket + Arrow IPC 스트리밍, 쿼리 취소, 윈도우 페치, Host 검증 | 완료 |
| M3 | 셀 편집(DOM 오버레이 에디터)·트랜잭션, 세션 스냅샷 일관성, IME 체크리스트 | 완료 |
| M4 | PostgreSQL 드라이버(백엔드 enum), SSH 터널(russh), 스키마 브라우저, 히스토리/즐겨찾기, 키체인 | 완료 |
| M6 | MySQL/MariaDB 드라이버(mysql_async), 연결 모달 드라이버 선택, 키체인 계정 분리 | 완료 |
| M6c | CockroachDB(PG 경로 재사용·`crdb_internal` 제외) + SQL Server(tiberius, TLS 옵션) | 완료 |
| M7 | UI 셸 전면 개편(탭·툴바·스플리터·결과 패널) + 데이터 탭(필터·정렬·페이지·행 상세·컨텍스트 메뉴·내보내기) | 완료 |
| M9 | 행 추가/삭제, 구조 탭·서버 정보 탭·오브젝트 브라우저·정의 보기·세션 킬, 커맨드 팔레트(⌘P), 안전 모드·실행 계획·참조 행 점프·스니펫 | 완료 |
| M16 | Quick Look(셀/행), 가운데·⌘클릭 새 탭, ⌥클릭 셀 메뉴, 입력·체크박스 디자인 시스템, 모션 | 완료 |
| M17 | 인코딩/HEX 인스펙터, MySQL `prefer` TLS 오류 한정, 키체인 왕복, MCP stdio 서버 | 완료 |
| M18 | 스피너·탭 모션, SQL syntax preset, JSON 트리 우측 Quick Look, 환경 배지, 행 관계 탭·FK 점프 | 완료 |
| M18.1 | 그리드 셀 텍스트 대비·헤더 ellipsis, 상단 다중 연결 바, DB 컨텍스트 사이드바, 카테고리 설정 모달, 저장 연결 삭제 | 완료 |
| M5 | 배포: SemVer 버전(v0.1.0부터, `CHANGELOG.md`), GitHub Releases 명령줄 아카이브 4종(macOS arm64, Linux x64·arm64, Windows x64) + `SHA256SUMS`(`.github/workflows/release.yml`, `docs/RELEASING.md`), CI, 앱 안 새 버전 알림 | 완료 |
| M5+ | 데스크톱 앱(macOS `.dmg`, Windows NSIS `setup.exe`)과 서명 확인 자동 업데이트(`latest.json`), Homebrew cask(`extransload/tap/tablepeek`). Intel Mac 빌드는 0.6.0에서 뺌 | 완료 |
| M5++ | 유료 인증서 코드 서명·공증, winget/scoop | 제외 |

## 8. UI 셸 구성 (M18.1)

- **상단 연결 바**: 홈 버튼과 열린 연결별 `.conn-tab`을 한 줄에 배치하고, 오른쪽 끝의 연결(플러그) 버튼이 저장된 연결 열기와 새 연결을 맡는다. 탭은 connMeta 색상(`--conn-color`), 환경·드라이버 배지, 연결 상태 점, active 하단 stripe를 표시하며 기존 compact dropdown을 대체한다.
- **사이드바**: 열린/저장 연결 목록은 홈과 상단 바가 담당한다. 사이드바는 현재 연결의 DB 헤더(아이콘·label·driver·env·상태)와 테이블/오브젝트 탐색에 집중한다.
- **설정 모달**: 좌측 카테고리(일반·테마 / 화면: SQL 에디터·데이터 테이블·사이드바 / 가져오기·내보내기·단축키·보안) + 우측 pane 구조. 화면 영역 pane은 그 영역의 글꼴·동작과 미리보기를 함께 둔다(SQL 에디터 미리보기는 실제 에디터 설정의 읽기 전용 CodeMirror). 선택된 pane만 그리며, 입력 중인 값은 모달 상태에 남는다.
- **연결 홈**: 저장 연결 카드에서 삭제를 지원한다. 삭제는 저장 목록과 connMeta만 제거하고 이미 열린 세션은 유지한다.
- **Canvas 그리드**: 셀 값 타입별 잉크 색(`textInk`)과 헤더 ellipsis(`fitText`)를 적용해 라이트/다크 테마 모두에서 텍스트 대비와 컬럼 경계를 보장한다.
- **차트·피벗**: 쿼리 결과 바와 테이블 탭의 보기 전환에 `데이터 | 차트 | 피벗`이 있다. 보기와 설정은 탭(`analysis`)에 저장된다. 쿼리 탭은 결과 행을, 테이블 탭은 필터를 적용한 테이블 전체를 별도 job 쿼리로 읽으며 둘 다 최대 50,000행(`ANALYSIS_ROW_CAP`)까지다. 집계·버킷·상위 N+기타·축 눈금은 순수 모듈 `web/src/chartData.ts`가 맡고, 차트는 직접 그린 SVG(라이브러리 없음, 테마 CSS 변수 색), 피벗은 Canvas 그리드 + TSV 복사로 보여 준다.

## 9. 열린 결정

- 원격 접속 중계(클라우드 릴레이) 여부 — 도입 시에만 서버 비용 발생
- 라이선스 모델 — 결정: `AGPL-3.0-only`(0.4.0부터, `LICENSE`). 동봉한 Oracle 드라이버(`crates/vendor/oracledb`)는 자기 라이선스(UPL-1.0 OR Apache-2.0)
- 다중 접속·탭 UX — 결정: 여러 연결을 동시에 열고 상단 연결 바(M18.1)에서 오간다
- View Using Encoding: Quick Look은 UTF-8 바이트 기준 재해석을 제공한다. 원본 바이트 복원은 별도 드라이버 계층 설계 필요
- MCP: `tablepeek mcp`로 읽기 전용 도구를 제공한다. 도구 목록은 기본 연결(`--conn` 또는 서버 기본 연결)의 엔진을 따른다: SQL 엔진이면 `tablepeek_list_tables`·`tablepeek_describe_table`·`tablepeek_query`, MongoDB면 `mongo_list_collections`·`mongo_find`(≤100건)·`mongo_aggregate`(`$out`·`$merge` 거절, ≤100건)·`mongo_schema`(`$sample` ≤200건으로 필드 경로·있는 비율·타입 분포를 MCP 프로세스가 요약)·`mongo_indexes`. 연결을 알 수 없으면 둘 다 낸다. Plugin 샌드박스와 서드파티 드라이버 로딩은 별도 마일스톤
- AI로 SQL 작성(`crates/tablepeek-server/src/ai.rs`, `web/src/aiEditor.ts`, `web/src/components/AiInlineEdit.tsx`, `web/src/components/AiModelPicker.tsx`, `web/src/components/settings/AiSettings.tsx`, `crates/tablepeek-server/src/ai/cli.rs`): 쓸 수 있는 제공자(연결)는 `chatgpt`·`codex`·`gemini` 세 가지이고(계열별 묶음은 웹의 `AI_METHODS` 표), `openai`·`anthropic`·`openrouter`·`ollama`·`lmstudio`는 `available: false`(곧 지원: 고르면 `provider_unavailable`, 예전 파일에 저장된 선택은 남지만 답하지 않음). `custom`과 `claude`(Claude Code CLI)는 없앴다(예전 파일의 모르는 제공자는 버리고, 그것이 고른 제공자였으면 기본 제공자로). `GET`/`PUT /api/ai`는 켜기와 고른 모델(`provider`+`model`, 제공자마다 마지막 모델을 기억), 입력 중 제안 `autocomplete`(따로 켜는 opt-in)과 그 모델 `complete_model`(`{provider, model}` 또는 `null` = 기본 모델과 같음; `ai.json`에 저장)을 다루고, `providers`에 제공자별 `available`과 CLI 제공자의 `cli {installed, path, version, signed_in, email, account, workspace}`(Codex CLI의 `codex login status`와 app-server `account/read`로 확인)를, 키 제공자(`openai`·`anthropic`·`gemini`·`openrouter`)에는 `has_key`를 싣는다. `PUT /api/ai/providers/{id} {key} | {clear_key: true}`가 키를 키체인 `ai:<provider>`에 넣거나 지운다(쓸 수 있는 키 제공자, 지금은 `gemini`만; 주소는 없음). `GET /api/ai/models?provider=`가 제공자의 모델 목록을 읽는다(ChatGPT 계정 모델, Codex는 `codex debug models`가 목록에 보이라고 한 것, Gemini는 저장한 키로 API 목록; CLI가 없으면 `ai_cli_missing`, 키가 없으면 `ai_not_configured`). `POST /api/ai/sql {conn, prompt, context?}`: 서버가 연결의 `schema`·`relations`로 스키마 요약(약 48,000자, 넘으면 요청에 나온 테이블과 그 FK 이웃 먼저, 나머지는 이름만)을 만들어 제공자에 묻는다: ChatGPT는 Responses SSE, Gemini는 OpenAI 호환 Chat Completions SSE(`reasoning_effort: low`), CLI는 빈 임시 폴더에서 도구를 끈 채 한 번 실행해 stdin으로 요청을 넘긴다(`codex exec --json --ephemeral --ignore-user-config --sandbox read-only`). CLI가 없거나 로그인하지 않았으면 스트림 전에 `ai_cli_missing`·`ai_cli_signed_out`. Codex는 끝난 답이 한 번에 온다. 답을 읽어 `{"status"}`(스키마·모델 단계) → `{"partial": 지금까지의 SQL}`(50ms마다) → `{"done":{sql, read_only, timing}}` 또는 `{"error"}` NDJSON으로 넘긴다. 답의 Markdown 펜스는 걷어내고, `read_only`는 앞 주석과 끝 `;`를 뺀 `is_read_only`. 페이지가 읽기를 그만두면 제공자 요청도 끊긴다. 실행은 하지 않는다. 문서형·검색 엔진은 `unsupported_capability`. `POST /api/ai/complete {conn, before, after}`(`complete`): `autocomplete`가 꺼져 있으면 `ai_autocomplete_off`, 켜져 있으면 `complete_model`(없으면 기본 모델; ChatGPT·Gemini가 아니면 `ai_complete_unsupported`)로 커서 앞뒤 텍스트(`before` ≤8,000자·`after` ≤3,000자, 커서는 `<CURSOR>`)와 스키마 요약(약 24,000자, `/api/ai/sql`과 같은 스키마 캐시)을 묻고 30초 안에 `{"completion"}`을 돌려준다. `clean_completion`이 펜스와, 모델이 되풀이한 커서 앞 텍스트·뒤에 이미 있는 닫는 텍스트를 걷어낸다(빈 문자열은 제안 없음). 페이지가 요청을 끊으면 제공자 요청도 끊긴다. 웹: `aiEditor.ts`가 CodeMirror 확장 셋을 둔다. ① 인라인 편집 자리(`aiZoneField`: 블록 위젯 스페이서 + 스크롤러 안 오버레이 `.cm-ai-zone-host`를 `lineBlockAt`·`documentTop`으로 스페이서 위에 맞춤 — 입력란이 contenteditable 밖이라 IME가 페이지 것 그대로) ② 대기 중인 AI 변경(`aiPendingField`: 범위·원문·선택 오프셋; 스트리밍 쓰기는 `addToHistory(false)`, 수락 때 원문으로 되돌린 뒤 한 번에 다시 써 `isolateHistory`로 실행 취소 한 단계, 거절은 원문·선택 그대로 복원) ③ 고스트 텍스트(`ghostField` + 400ms 멈춤 뒤 `store.completeSql` 호출(앞 6,000자·뒤 2,000자), 키 입력·커서 이동마다 abort, `(before, after)` 캐시 24개, 맞는 타이핑은 소비·다른 타이핑은 해제; 커서 뒤가 공백·닫는 문자일 때만, 선택·자동 완성 팝업·IME 조합·인라인 편집 중엔 묻지 않음). `AiInlineEdit`은 `SqlEditor`가 `createPortal`로 그 오버레이에 그리고, Tab·⌘↵(수락)·Esc(거절)는 상자와 에디터 키맵 둘 다에서 `AiInlineControl`로 받는다. 앱 단축키 `aiSql`(기본 `Mod+e`, `KEYMAP_VERSION` 5가 옛 기본 `Mod+Shift+Space`를 옮김)·`run`·`runAll`이 한글 조합 중(`isComposing`/keyCode 229)에 눌리면 `compositionend` 뒤(최대 600ms)에 실행하고, 상자의 Enter·⌘↵도 조합이 끝난 뒤 DOM 값으로 처리한다. 제안 실패는 에디터에 띄우지 않고 AI 버튼 옆 상태(`aria-describedby`)로만 보이며, 설정으로만 고칠 오류(`ai_autocomplete_off`·`ai_not_configured`·`ai_signed_out`·`ai_usage_limit`·`ai_complete_unsupported` 등)는 AI 상태가 바뀔 때까지 제안을 멈춘다
- ChatGPT 로그인(`crates/tablepeek-server/src/chatgpt.rs`, `web/src/components/ChatGpt.tsx`): `POST /api/ai/chatgpt/login {new_account?}`가 PKCE·`state`·`nonce`를 만들고 OpenAI authorize URL을 준다(처음엔 `client_id=dynamic_agent_client`+`agent_name_hint=TablePeek`, 이후엔 발급받은 `client_id`+`login_hint`·`id_token_hint`, 설치마다 고정 `ext_agent_host_id=urn:uuid:…`). 브라우저는 이 서버의 `/auth/callback`(`/api` 밖, 토큰 없음, 대기 중인 `state`만 받음, 포트만 실행마다 다름)으로 돌아오고, 서버가 코드를 교환해 ID 토큰의 RS256 서명(JWKS)·`iss`·`aud`·`exp`·`nonce`와 `chatgpt.tokens.use.direct` 범위를 확인한다. 토큰은 `chatgpt.json`(0600, 원자적 교체; OpenAI 안내대로 파일, 키체인 아님)에 두고, 갱신은 `chatgpt.lock` 파일 잠금 아래에서 한다(1시간짜리 액세스 토큰, 갱신마다 바뀌는 30일 갱신 토큰, 데스크톱 앱과 `serve`가 폴더를 같이 써도 경합 없음). 갱신 토큰이 죽으면(`invalid_grant`·`refresh_token_reused` 등) 세션을 지우고 `ai_signed_out`. 요청은 Responses API(`store:false`, `stream:true`, `instructions`+`input`)로 하고 `response.completed`가 와야 끝난 것으로 본다. 사용 한도(`subscription_sharing_usage_limit_exceeded`)는 `ai_usage_limit`. 계정 모델은 `GET /api/ai/models?provider=chatgpt`(`visibility:list`만), `POST /api/ai/chatgpt/logout`(revocation 후 로컬 삭제, 등록·호스트 ID는 유지), `DELETE /api/ai/chatgpt/login`(대기 취소)
- 추가 드라이버: Oracle·문서형(MongoDB)·검색(Elasticsearch·OpenSearch)·와이드 컬럼(Cassandra·ScyllaDB)·ClickHouse·키-값(Redis·Valkey, `docs/engines/redis.md`)은 들어왔다. Snowflake 등은 별도 마일스톤·제품 결정 필요(`docs/REMAINING-SCOPE.md` §3)
