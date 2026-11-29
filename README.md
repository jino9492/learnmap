# LearnMap

PDF, TXT, Markdown 자료에서 개념과 관계를 추출해 과목별 지식 그래프로 보여 줍니다. 그래프에서 개념의 원문 근거와 선수 개념을 확인하고, 문제를 풀어 이해도와 복습 순서를 확인할 수 있습니다.

## 로컬 실행

Node.js 24 이상이 필요합니다. `.env.example`을 복사해 `.env`를 만들고 AI 공급자(OpenAI, Gemini, Ollama)와 모델을 설정합니다.

```powershell
npm ci
npm start
```

[LearnMap 열기](http://127.0.0.1:8787)

- 개발할 때는 `npm run dev`로 API와 Vite를 실행하고 [개발 서버](http://127.0.0.1:5173)를 엽니다. API 포트는 `API_PORT`로 바꿀 수 있습니다.
- 과목, 업로드 원본, 문제 풀이 기록은 `.learnmap/workspace.json`에 저장됩니다. 같은 파일을 여러 서버에서 동시에 열지 마세요.
- 로그인 없이 학습할 수 있습니다. 로그인하면 현재 브라우저의 비로그인 과목이 계정으로 이동하고, 다른 기기에서도 볼 수 있습니다.
- 스캔 PDF를 읽으려면 Windows 한국어 OCR 언어 팩 또는 Linux의 Tesseract 한국어·영어 언어 팩이 필요합니다. 업로드 한도는 파일당 11 MiB입니다.

CLI에서는 `npm run ai -- examples/lecture.pdf`로 분석할 수 있습니다. 텍스트 추출만 확인하려면 `--extract-only`를 붙입니다. `--concept-mode conceptual`은 세부 항목을 핵심 개념으로 묶습니다.

## 운영 환경

Ubuntu API 서버에서 스캔 PDF도 분석하려면 `sudo apt install tesseract-ocr tesseract-ocr-kor tesseract-ocr-eng`를 실행합니다. `tesseract --list-langs`에서 `kor`와 `eng`를 확인한 뒤 API를 다시 시작하고 실패한 자료를 재분석합니다.

1. MySQL 8.0 이상에 LearnMap 전용 데이터베이스와 계정을 만듭니다.

   ```sql
   CREATE DATABASE learnmap CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'learnmap'@'127.0.0.1' IDENTIFIED BY '<DB 비밀번호>';
   GRANT ALL PRIVILEGES ON learnmap.* TO 'learnmap'@'127.0.0.1';
   ```

2. API 호스트의 `.env`에 `DATABASE_URL`과 AI 설정을 입력합니다. 연결 주소는 `mysql://learnmap:<URL 인코딩한 비밀번호>@127.0.0.1:3306/learnmap` 형식입니다. `APP_ORIGIN`에는 끝에 슬래시를 붙이지 않은 공개 HTTPS 주소를 넣고, `API_HOST`와 `API_PORT`로 프록시에서 접근할 수 있는 주소를 설정합니다.

   ```sh
   npm ci
   npm run db:generate
   npm run db:migrate
   npm run start:api
   ```

3. 프런트엔드 호스트에서 `npm ci`, `npm run build`를 실행하고 `apps/web/dist`를 서비스합니다. React 화면 경로는 `index.html`로 연결하고, `/api/`는 같은 공개 주소에서 API 호스트로 프록시합니다. 공개 Host와 Origin을 전달하고, 업로드는 API 한도인 11 MiB까지 허용합니다. DB와 AI 인증 정보는 API 호스트에 둡니다.
4. 프록시가 클라이언트 IP 헤더를 덮어쓰도록 설정하고 필요한 경우 `API_TRUST_PROXY`에 프록시 IP를 지정합니다. API 호스트에서 `GET /healthz`로 연결 상태를 확인합니다.

로컬 JSON을 옮기려면 API 시작 전에 빈 DB에 `npm run db:import -- --file <workspace.json 경로>`를 실행합니다. 소유자 없는 과목은 로컬 복구 화면에서 가져오거나 `--legacy-owner <기존 계정 이메일>`로 소유자를 지정할 수 있습니다. 이전 PostgreSQL 데이터는 별도로 이전해야 합니다.

## 분석 설정

- `AI_DETAIL_MODE=on-demand`에서는 그래프를 먼저 표시하고 개념 상세 페이지에서 요청할 때 상세 설명을 작성합니다. `eager`로 바꾸면 분석 중에 설명까지 작성합니다.
- `*_MODEL`은 관계 분석에, `*_FAST_MODEL`은 개념 추출·문제 생성 등 나머지 작업에 사용할 모델입니다. 빠른 모델이 비어 있으면 기본 모델을 사용합니다.
- 그래프 분석과 문제 풀이 요청은 별도 큐에서 처리합니다. `AI_GRAPH_QUEUE_*`와 `AI_INTERACTIVE_QUEUE_*`로 한도를 조절할 수 있습니다. 큐 설정은 API 프로세스별로 적용됩니다.
- 실패한 분석을 다시 실행할 때 검증을 마친 결과를 재사용합니다. `AI_ANALYSIS_CACHE=0`으로 끌 수 있습니다. 분석 기준이 바뀐 경우 과목에서 자료를 재분석합니다.
- 요청 상태, 토큰 사용량, 단계별 소요 시간은 `logs/ai-YYYY-MM-DD.jsonl`에 기록됩니다.

## 검증

```powershell
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
```

Node.js 테스트는 `tests/node/`에 있습니다. 브라우저 테스트는 `tests/e2e/`의 테스트 서버와 샘플 응답을 사용합니다. MySQL 통합 테스트를 실행하려면 `LEARNMAP_TEST_DATABASE_URL`에 별도 테스트 DB를 지정합니다.

`npm run queue:lab`은 모델 호출 없이 큐 동작을 확인합니다. 파일 간 분석 요청량 추정은 `node scripts/benchmark-cross-material.mjs`로 실행합니다.

## 프로젝트 자료

- [Figma 디자인](https://www.figma.com/design/RaU0AGaqtBoOIf1X6GcEdM)
- [Notion 프로젝트 명세](https://app.notion.com/p/3eacf77e35a7803f90e7e147637108e3)
