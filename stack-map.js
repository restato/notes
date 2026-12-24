(function () {
  "use strict";
  // Example paths, not declarations of required vendor dependencies.
  var entries = {
    agent: ["노드 · 앱/에이전트","LangGraph · Hermes Agent","사용자 요청을 해석하고 모델·도구 호출과 실행 흐름을 관리합니다.","여러 단계의 상태나 도구 호출이 필요할 때. 단순한 LLM 호출이라면 별도 에이전트 프레임워크 없이 시작할 수 있습니다.",[["LangGraph 도구 페이지","tool-langgraph.html"],["Hermes Agent 도구 페이지","tool-hermes-agent.html"],["워크플로 가이드","guides.html#workflow"]]],
    request:["연결 · 모델 요청","에이전트 → 게이트웨이","모델 입력과 지원되는 도구 스키마를 API로 전달하고 모델 응답을 받는 경로입니다.","여러 모델의 API 규격을 하나로 맞추거나 호출 정책을 중앙에서 관리하려는 경우에 게이트웨이를 둡니다. 에이전트는 모델 API에 직접 연결할 수도 있습니다.",[["게이트웨이 가이드","guides.html#gateway"],["멀티 프로바이더 라우팅","recipes.html#litellm-routing"]]],
    gateway:["노드 · 게이트웨이","LiteLLM","다른 모델 제공자의 호출 형식을 공통 인터페이스로 제공하고 라우팅·폴백·예산 같은 정책을 적용합니다.","모델별 호출 정책과 비용을 공통으로 관리하고 싶을 때. 권한과 예산의 정책 범위는 구성에 따라 달라집니다.",[["LiteLLM 도구 페이지","tool-litellm.html"],["폴백과 쿨다운","feature-2026-12-12.html"],["비용 계산기","calculator.html"]]],
    route:["연결 · 라우팅","게이트웨이 → 모델 서빙","게이트웨이의 선택 결과에 따라 지정된 모델 API로 요청을 보냅니다. vLLM은 OpenAI 호환 API를 제공하는 선택지 중 하나입니다.","자체 서빙 모델과 관리형 API를 함께 쓰거나, 같은 논리적 모델명에 여러 배포를 연결하고 싶을 때. 폴백은 모델 지원 기능과 정책에 맞춰 별도로 설계해야 합니다.",[["모델 서버 구성 예제","recipes.html#vllm-h100"],["LiteLLM 도구 페이지","tool-litellm.html"]]],
    serving:["노드 · 모델 서빙","vLLM","모델을 로드하고 요청을 스케줄링하며 추론과 토큰 생성에 필요한 작업을 수행하는 엔진입니다.","모델 가중치와 GPU를 직접 관리할 때. 호환 모델, 양자화, 메모리 사용량, 실제 TTFT와 처리량을 함께 확인해야 합니다.",[["vLLM 도구 페이지","tool-vllm.html"],["GPU와 서빙 가이드","guides.html#serving"]]],
    compute:["연결 · 추론 실행","모델 서빙 → GPU","서빙 엔진이 모델 가중치·입력·KV 캐시를 이용해 하드웨어에서 추론합니다.","GPU를 고를 때 가중치 크기뿐 아니라 KV 캐시, 요청 동시성, 커널 지원, GPU 간 통신까지 고려해야 합니다.",[["GPU 비교","gpus.html"],["텐서 병렬","tip-2026-12-24-1929.html"]]],
    gpu:["노드 · 모델 / 하드웨어","Qwen · Gemma · GPU","모델은 품질·기능·가중치 규모의 선택 대상이고, GPU는 그 모델을 실행하는 계산 자원입니다.","먼저 필요한 모델 역할과 품질을 정하고, VRAM·정밀도·동시 처리량을 기준으로 인프라를 비교합니다.",[["모델 비교","models.html"],["GPU 비교","gpus.html"],["API vs 자체 호스팅","calculator.html"]]],
    "tools-link":["연결 · 도구 호출","에이전트 → 도구 실행","MCP 클라이언트가 서버가 노출한 도구 등을 호출할 수 있습니다. 코드를 실행한다면 별도의 격리 경계를 둘 수 있습니다.","외부 데이터·서비스를 연결할 때. MCP 자체는 실행 샌드박스가 아니므로 권한, 입력 검증, 실행 격리 등을 별도로 고려합니다.",[["MCP 주제 허브","mcp.html"],["MCP와 도구 실행 가이드","guides.html#mcp"]]],
    mcp:["노드 · 도구 연결 / 격리","FastMCP · E2B","FastMCP는 MCP 서버 작성에, E2B는 에이전트가 생성한 코드를 격리 실행하는 데 쓰는 서로 다른 도구입니다.","기존 Python 함수를 MCP로 제공하거나 외부 코드를 실행해야 할 때. 둘은 별개의 선택지이며 기본 의존관계가 아닙니다.",[["FastMCP","fastmcp-2026-12-24.html"],["E2B 샌드박스","e2b-2026-12-24.html"],["MCP 가이드","guides.html#mcp"]]],
    "remember-link":["연결 · 기억 저장/조회","에이전트 → 메모리","대화나 실행에서 필요한 정보를 선별하고 다음 요청에 사용할 기억을 조회하는 경로의 예입니다.","여러 세션 사이에서 필요한 정보를 유지해야 할 때. 모든 대화를 저장할 필요는 없으며 보존·정정·삭제 정책을 설계해야 합니다.",[["메모리 다섯 갈래","agent-memory-compare-2026-12-24.html"],["메모리와 검색 가이드","guides.html#memory"]]],
    memory:["노드 · 기억 관리","Mem0 · LangMem","대화 사실을 추출하거나 기억을 관리하는 레이어입니다. 각 도구의 기억 업데이트·검색 방식과 프레임워크 통합 방식은 다릅니다.","세션을 넘어 사용자 정보나 수행 이력이 필요할 때. 앱 요구에 따라 파일, DB, 프레임워크 내장 상태 등 대체 방법도 고려합니다.",[["Mem0","mem0-2026-12-24.html"],["기억 방식 비교","agent-memory-compare-2026-12-24.html"]]],
    "storage-link":["연결 · 저장/검색","메모리 또는 RAG 앱 → 데이터 저장소","검색·저장을 위한 질의를 저장소에서 수행하는 예입니다. 임베딩을 이용한 유사도 검색은 한 가지 방식에 불과합니다.","기억이나 문서 규모가 커지거나 여러 세션에서 검색을 공유해야 할 때. 사용하려는 메모리 제품과 실제 지원 백엔드, 일관성 요구를 먼저 확인합니다.",[["AI DB 비교","ai-db-2026-12-24.html"],["메모리와 검색 가이드","guides.html#memory"]]],
    storage:["노드 · 데이터 / 검색","pgvector · Qdrant","벡터 검색을 지원하는 저장소의 예입니다. pgvector는 PostgreSQL 확장이고 Qdrant는 벡터 검색을 위한 별도 엔진입니다. RAG는 여기에 검색·재순위화·모델 입력 구성 등을 더한 애플리케이션 패턴입니다.","기존 DB를 활용할지 별도 검색 엔진을 둘지 결정할 때. 검색 규모, 필터, 인덱싱, 운영 비용, 권한을 함께 비교합니다.",[["AI DB 여섯 자리 비교","ai-db-2026-12-24.html"],["기억 방식 비교","agent-memory-compare-2026-12-24.html"]]],
    "trace-link":["연결 · 트레이스/지표","앱 · 게이트웨이 등 → 관측","클라이언트나 서버의 계측을 통해 단계별 시간·결과·비용 등 필요한 신호를 수집합니다.","운영 장애와 지연의 원인을 추적할 때. 기본으로 모든 내부 신호가 수집되는 것은 아니며 민감정보와 보관 정책을 통제해야 합니다.",[["트레이싱 실습","recipes.html#langfuse-tracing"],["내용 없는 관측 지표","tip-2026-12-19-1929.html"]]],
    obs:["노드 · 관측","Langfuse · OpenTelemetry","Langfuse는 LLM 호출의 트레이스·평가 등 관측 기능을 제공하는 도구이고 OpenTelemetry는 계측·전송을 위한 표준 생태계입니다.","모델 호출과 도구 실행을 포함한 요청 흐름에서 지연, 오류, 비용 원인을 구분할 때. 무조건 원문을 수집하지 않습니다.",[["Langfuse 도구 페이지","tool-langfuse.html"],["트레이싱 실습","recipes.html#langfuse-tracing"]]],
    "eval-link":["연결 · 사례 → 평가","운영 사례 → 평가 데이터셋","관측에서 발견한 실패나 대표 사례를 정제·선별하고 반복 가능한 검증 입력으로 만드는 과정입니다.","변경 후 품질 회귀와 위험을 확인할 때. 운영 원문을 무조건 평가에 복사하지 말고 개인정보 제거와 데이터 사용 권한을 확인합니다.",[["데이터셋 회귀 테스트","tip-2026-12-24-1130.html"],["평가 가이드","guides.html#evaluation"]]],
    eval:["노드 · 평가 / 안전","promptfoo · garak","promptfoo는 프롬프트·모델 평가와 보안 검증을, garak은 LLM 취약점 탐색을 돕는 도구의 예입니다. 운영 중 요청을 차단하는 가드레일과는 목적이 다릅니다.","출시 전 반복 시험과 보안 검증이 필요할 때. 실제 서비스 요구 및 허가된 테스트 범위를 설정합니다.",[["평가·레드팀·가드레일 차이","agent-eval-1-2026-12-14.html"],["도구 비교","agent-eval-2-2026-12-14.html"],["평가 가이드","guides.html#evaluation"]]],
    "workflow-link":["연결 · 상태 저장/복구","에이전트 → 워크플로 상태","실행 중 상태나 진행 이력을 기록하고 실패 후 이어 실행할 수 있도록 별도 구성합니다.","오래 걸리거나 재시도가 필요한 작업에서 중요합니다. 중복 실행·외부 효과를 고려하고, 상태 기록만으로 모든 작업의 자동 복구가 보장되지는 않습니다.",[["LangGraph 체크포인터","tip-2026-12-16-1452.html"],["Temporal","temporal-2026-12-24.html"]]],
    workflow:["노드 · 워크플로 신뢰성","Temporal · LangGraph 체크포인터","Temporal은 내구 실행을 위한 워크플로 플랫폼이고 LangGraph 체크포인터는 그래프 진행 상태를 저장하는 기능입니다.","작업 복구와 재시도가 필요할 때. 두 접근은 해결 범위가 다르므로 함께 쓰거나 하나를 선택할 수 있습니다.",[["Temporal","temporal-2026-12-24.html"],["체크포인터 구성","recipes.html#langgraph-checkpoint"],["워크플로 가이드","guides.html#workflow"]]]
  };

  function selectEntry(id) {
    return Object.prototype.hasOwnProperty.call(entries,id) ? entries[id] : null;
  }

  if (typeof module === "object" && module.exports) { module.exports = { entries: entries, selectEntry: selectEntry }; }
  if (typeof document === "undefined") return;
  var map = document.getElementById("stack-map"), detail = document.getElementById("stack-detail");
  if (!map || !detail) return;
  var buttons = Array.from(map.querySelectorAll("button[data-item]"));
  function activate(button) {
    var entry = selectEntry(button.dataset.item);
    if (!entry) return;
    buttons.forEach(function (b) { b.setAttribute("aria-pressed", String(b === button)); });
    document.getElementById("stack-detail-type").textContent = entry[0];
    document.getElementById("stack-detail-title").textContent = entry[1];
    document.getElementById("stack-role").textContent = entry[2];
    document.getElementById("stack-when").textContent = entry[3];
    var links = entry[4].map(function (item) {
      var a = document.createElement("a"); a.href = item[1]; a.textContent = item[0]; return a;
    });
    document.getElementById("stack-detail-links").replaceChildren.apply(document.getElementById("stack-detail-links"), links);
    // Keep the inspector visible after selection, including when accessed by keyboard.
    if (detail.getBoundingClientRect().top > window.innerHeight - 100) {
      detail.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
    }
  }
  buttons.forEach(function (button) { button.addEventListener("click",function () { activate(button); }); });
}());
