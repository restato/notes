/* 모델 비교: 기사에 출처가 명시된 스냅샷, 모델 카드 메타와 가상 비용 산술을 분리한다. */
(function (root) {
  "use strict";
  var EVIDENCE = {
    "meta-models/Muse-Glimmer-1.5-30B-NVFP4": {
      date: "2026-12-24", post: "glimmer-1-5-deep-2026-12-24.html",
      performance: "DeepSWE v1.1 74.1 (Glimmer 1.5 xhigh, Meta 발표)",
      condition: "Meta의 비교표. 정확한 체크포인트·엔진·추론 강도에 따라 재현 필요.",
      params: "29.6B", license: "Apache-2.0 · 별도 사용 정책 확인",
      memory: "NVFP4 약 21.8GiB (1M 토큰, 4비트 KV 조건)",
      engine: "Meta 로컬 엔진. vLLM NVFP4 패치 필요, 4비트 KV 미지원.",
      cost: "해당 엔진·GPU 조합의 실제 단가 미확인"
    },
    "Qwen/Qwen4-35B-A3B": {
      date: "2026-12-24", post: "glimmer-1-5-deep-2026-12-24.html",
      performance: "DeepSWE v1.1 63.0 (Meta 비교표)",
      condition: "Meta가 선정한 비교군. 설정·하네스·독립 재현 여부는 별도 확인.",
      params: "35B 전체 · 3B 활성"
    },
    "deepseek-ai/DeepSeek-V4.1-Flash-1214": {
      date: "2026-12-16", post: "deepseek-v41-flash-1214-2026-12-16.html",
      performance: "Terminal-Bench 4.1 61.1 (DeepSeek 발표)",
      condition: "Claude Code 하네스 측정. 다른 제작사·조건의 점수와 직접 순위 비교 금지.",
      params: "284B", license: "MIT", memory: "레시피 최소 표기 614GB VRAM",
      engine: "vLLM 0.31+ 레시피의 이전 체크포인트 검증 기준. 1214 실측 별도 필요.",
      cost: "실측 배치·정확한 클라우드 구성 미확인",
      api: "입력 미스 $0.30 / 출력 $1.20 (피크), 비피크 $0.15 / $0.60",
      apiSrc: "https://api-docs.deepseek.com/quick_start/pricing/"
    },
    "mistralai/NemoChonk-Nano-95B-A7B-Preview": {
      date: "2026-12-18", post: "model-news-2026-12-18.html",
      performance: "AA Intelligence Index 35.7 (max, Mistral 발표)",
      condition: "프리뷰 모델 카드의 제작사 비교표. 독립 재현 미확인.",
      params: "95.2B 전체 · 6.7B 활성", license: "자체 오픈 웨이트 약관",
      memory: "MXFP4 약 63GB 가중치 · H100/H200 1장 제시",
      engine: "Mistral vLLM 포크 (레퍼런스 구현, 업스트림 검증 아님)",
      cost: "레시피·리전·메모리 조건에 따른 구성 필요"
    },
    "mistralai/NemoChonk-Flash-422B-A24B-Preview": {
      date: "2026-12-18", post: "model-news-2026-12-18.html",
      performance: "AA Intelligence Index 40.4 (Mistral 발표)",
      condition: "같은 제작사 비교표. 프리뷰 모델이며 독립 재현 미확인.",
      params: "422.1B 전체 · 24.1B 활성", license: "자체 오픈 웨이트 약관",
      memory: "약 258GB 가중치 · 8×H100 / 4×H200 / 2×B200·B300 제시",
      engine: "Mistral vLLM 포크 (레퍼런스 구현)",
      cost: "레시피·리전·메모리 조건에 따른 구성 필요"
    },
    "zai-org/GLM-5.4": {
      date: "2026-12-24", post: "model-news-2026-12-24.html",
      performance: "독립 검증 수치 미확인", condition: "지능 수준은 제작사 주장, 순위화하지 않음.",
      params: "754B", license: "Z.ai 전용 라이선스",
      memory: "MXFP8 가중치 약 780GB (KV·런타임 별도)",
      engine: "vLLM, SGLang, TokenSpeed, Transformers (카드 안내)",
      cost: "실측 구성 미확인", api: "입력 $1.40 / 캐시 $0.26 / 출력 $4.40",
      apiSrc: "https://docs.z.ai/guides/overview/pricing"
    },
    "sensenova/SenseNova-Decision-4B": {
      date: "2026-12-24", post: "model-news-2026-12-24.html",
      performance: "Decision Index Vision 79.02 / Text 75.80 (제작사)",
      condition: "결정 모델 전용 지표. 생성 모델의 코딩·추론 점수와 비교하지 않음.",
      params: "4B", license: "Apache-2.0"
    },
    "infly/Infinity-Parser3-Preview": {
      date: "2026-12-23", post: "model-news-2026-12-23.html",
      performance: "ParseBench-2 종합 87.48 (제작사)",
      condition: "문서 파싱 평가. 생성 모델 점수와 비교하지 않음.",
      params: "2B", license: "Apache-2.0"
    }
  };
  var PRESETS = [
    {label: "코딩 에이전트", ids: ["meta-models/Muse-Glimmer-1.5-30B-NVFP4","Qwen/Qwen4-35B-A3B"]},
    {label: "Mistral Nano vs Flash", ids: ["mistralai/NemoChonk-Nano-95B-A7B-Preview","mistralai/NemoChonk-Flash-422B-A24B-Preview"]},
    {label: "대형 모델 API", ids: ["deepseek-ai/DeepSeek-V4.1-Flash-1214","zai-org/GLM-5.4"]}
  ];
  var esc = function (value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c];
    });
  };
  function modelUrl(id) {
    return "https://huggingface.co/" + id.split("/").map(encodeURIComponent).join("/");
  }
  function rootModelMap(lists) {
    var result = new Map();
    lists.forEach(function (list) {
      (list || []).forEach(function (m) {
        if (!m || typeof m.id !== "string") return;
        var merged = Object.assign({}, result.get(m.id) || {});
        Object.keys(m).forEach(function (k) {
          // 상세한 원문/라이선스/통계를 빈 트렌딩 행으로 덮어쓰지 않는다.
          if (m[k] != null && m[k] !== "") merged[k] = m[k];
        });
        result.set(m.id, merged);
      });
    });
    return result;
  }
  function setSelection(selected, id) {
    var ids = selected.slice();
    if (ids.includes(id) || ids.length >= 3) return ids;
    return ids.concat(id);
  }
  function estimate(params, precision, prices) {
    if (typeof params !== "number" || !Number.isFinite(params) || params <= 0) return null;
    if (!["bf16","fp8","int4"].includes(precision)) return null;
    var needed = Math.ceil(params * ({bf16:2.4, fp8:1.2, int4:0.6}[precision]));
    var gpu = needed <= 22 ? "L4 24GB" : needed <= 44 ? "L40S 48GB" : "H100 80GB";
    var count = gpu === "H100 80GB" ? Math.ceil(needed / 76) : 1;
    var price = prices[gpu] || {};
    return { needed:needed, gpu:gpu, count:count, hourly: ["aws","gcp","azure"].map(function(provider) {
      return typeof price[provider] === "number" ? price[provider]*count : null;
    }) };
  }
  function fmtPrice(n) { return n == null ? "미확인" : "$" + n.toFixed(2); }
  function support(m, supports) {
    var s = supports[m.id] || {};
    return [s.vllm && "vLLM", s.omni && "vLLM-Omni", s.litellm && "LiteLLM 경유"].filter(Boolean).join(" · ");
  }
  function row(term, value, detail) {
    return '<div class="mc-row"><dt>' + esc(term) + '</dt><dd>' + value + (detail ? '<small>' + detail + '</small>' : "") + '</dd></div>';
  }
  function renderCard(m, opts) {
    var ev = EVIDENCE[m.id] || {};
    var p = opts.paramsOf(m);
    // 카드에 명시된 신뢰할 수 있는 메모리 조건이 있으면 가상의 다른 정밀도로 덮어쓰지 않는다.
    var e = ev.memory ? null : estimate(p, opts.precision, opts.prices);
    var lic = ev.license || (Array.isArray(m.license) ? m.license.join(", ") : m.license) || "미확인";
    var engine = ev.engine || support(m, opts.supports) || "미확인";
    var params = ev.params || (p ? p+"B (대략)" : "미확인");
    var paramDetail = !ev.params && p && !opts.hasKnownParams(m) ? "모델명에서 추정한 값" : "";
    var memory = ev.memory || (e ? opts.precision.toUpperCase() + " 약 " + e.needed + "GB" : "미확인");
    var memDetail = ev.memory ? "공개된 특정 조건 · " + ev.date : e ? "가중치 + 20% 산술 (실행 검증 아님)" : "";
    var timeCost = e ? ["AWS","GCP","Azure"].map(function(v,i) {return v+" "+fmtPrice(e.hourly[i]);}).join(" / ") : ev.cost || "미확인";
    var costDetail = e ? e.gpu + " × " + e.count + " 가정, USD/시간" : "";
    var api = ev.api ? esc(ev.api) + '<small><a href="' + ev.apiSrc + '" target="_blank" rel="noopener">공식 가격표</a> · ' + ev.date + '</small>' : "비교 가능한 공개 단가 미확인";
    var evidence = ev.performance ? esc(ev.performance) : "비교 가능한 성능 지표 미확인";
    var source = ev.post || m.post;
    var id = esc(m.id), parts=m.id.split("/");
    return '<article class="mc-card">' +
      '<header class="mc-card-head"><div><span class="mc-org">' + esc(parts[0]) +
      '</span><h3><a href="' + modelUrl(m.id) + '" target="_blank" rel="noopener">' + esc(parts.slice(1).join("/")) +
      '</a></h3></div><button type="button" class="mc-remove" data-mc-remove="' + id + '" aria-label="' + id + ' 비교에서 제거">×</button></header>' +
      '<dl>' +
      row("성능 근거", evidence, esc(ev.condition || "다운로드 수는 성능이 아닙니다.")) +
      row("구성 · VRAM", esc(params) + '<br>' + esc(memory), esc(paramDetail ? paramDetail + " · " + memDetail : memDetail)) +
      row("실행 스택", esc(engine), ev.engine ? "" : "표시된 지원 경로만 확인. 버전·정밀도 별도 검증.") +
      row("GPU 인프라 비용", esc(timeCost), esc(costDetail)) +
      row("API · 100만 토큰당", api) +
      row("라이선스", esc(lic), '<a href="' + modelUrl(m.id) + '" target="_blank" rel="noopener">모델 카드에서 조건 확인</a>') +
      row("인기도 · 다운로드 / 좋아요", opts.fmt(m.downloads) + " / " + opts.fmt(m.likes)) +
      '</dl>' +
      (source ? '<p class="mc-source"><a href="' + esc(source) + '">관련 노트 · 출처 보기</a>' + (ev.date ? ' · '+ev.date : '') + '</p>' : '') +
      '</article>';
  }
  var api = { evidence:EVIDENCE, presets:PRESETS, rootModelMap:rootModelMap, setSelection:setSelection, estimate:estimate, renderCard:renderCard, esc:esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ModelCompare = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
