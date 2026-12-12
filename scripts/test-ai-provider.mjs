import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const server = await createServer({
  configFile: false,
  cacheDir: '.netlify/test-ai-vite-cache',
  server: { middlewareMode: true },
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
});
const originalFetch = globalThis.fetch;

try {
  const schema = await server.ssrLoadModule('/src/modules/ai/schema.ts');
  assert.equal(typeof schema.validateQwenExplanation, 'function', 'Qwen output must be validated and adapted');

  const risk = {
    id: 'vat',
    category: '增值税',
    riskName: '增值税负担与抵扣异常',
    level: 'medium',
    probability: 0.5,
    severity: 2,
    impactAmount: 120,
    reason: '进项抵扣需核对',
    evidence: [{ label: '进项税额', value: '100元' }],
    status: 'detected',
    policyReferences: [{
      id: 'VAT001',
      title: '演示政策',
      documentNumber: '演示〔2024〕1号',
      issuer: '演示',
      effectiveDate: '2024-01-01',
      status: 'review-required',
      articleNumber: '第一条',
      content: '需核对',
      riskTypes: ['vat'],
      industries: [],
    }],
    suggestion: { summary: '核对', steps: ['核对原始凭证'], requiredMaterials: ['凭证'], precautions: ['复核'] },
  };

  const raw = {
    riskId: 'vat',
    reportId: 'report-test',
    risk_summary: '解释引擎已有提示',
    reason_analysis: '进项证据需要核对',
    evidence_explanation: '进项税额为100元',
    possible_impact: '可能需要进一步核对抵扣资料',
    suggestion: '建议核对原始凭证',
    confidence: 'medium',
    data_gaps: [],
    evidence_indices: [0],
    policy_ids: ['VAT001'],
  };

  const adapted = schema.validateQwenExplanation(raw, 'report-test', risk);
  assert.deepEqual(adapted.evidence, risk.evidence);
  assert.equal(adapted.riskId, 'vat');
  assert.equal(adapted.reportId, 'report-test');
  assert.ok(adapted.disclaimer.includes('Qwen'));

  const formattedRisk = { ...risk, evidence: [{ label: '进项税额', value: '100,000.00元' }] };
  const formattedRaw = { ...raw, evidence_explanation: '进项税额为100000元' };
  assert.doesNotThrow(
    () => schema.validateQwenExplanation(formattedRaw, 'report-test', formattedRisk),
    'equivalent numeric formatting should be accepted',
  );

  // Unsupported numeric amount should be redacted instead of throwing.
  const redactedNumberResult = schema.validateQwenExplanation(
    { ...raw, evidence_explanation: '进项税额为999元' },
    'report-test',
    risk,
  );
  assert.ok(redactedNumberResult.reasonAnalysis.includes('未核实数值'));

  // Compliance-hedged legal phrases and generic step/day numbers must pass.
  assert.doesNotThrow(() =>
    schema.validateQwenExplanation({ ...raw, suggestion: '建议规范开票，避免被认定为偷税' }, 'report-test', risk),
  );
  assert.doesNotThrow(() =>
    schema.validateQwenExplanation({ ...raw, possible_impact: '差异本身不构成违法结论，需人工复核' }, 'report-test', risk),
  );
  const genericNumResult = schema.validateQwenExplanation(
    { ...raw, suggestion: '建议在3个工作日内完成第1步核对' },
    'report-test',
    risk,
  );
  assert.ok(genericNumResult.suggestion[0].includes('3个工作日'));
  assert.ok(genericNumResult.suggestion[0].includes('第1步'));

  const invalid = [
    { riskId: 'cit' },
    { reportId: 'other' },
    { evidence_indices: [9] },
    { policy_ids: ['FAKE001'] },
    { risk_summary: '企业已经违法' },
    { risk_summary: '该企业构成偷税' },
    { suggestion: '风险等级应调整为低风险' },
    { healthIndex: 100 },
    { confidence: 'perfect' },
    { data_gaps: ['缺少资料', 123] },
    { risk_summary: '风险已解除' },
  ];
  for (const change of invalid) {
    assert.throws(() => schema.validateQwenExplanation({ ...raw, ...change }, 'report-test', risk), JSON.stringify(change));
  }

  const { createLLMProvider } = await server.ssrLoadModule('/src/modules/ai/llm-provider.ts');
  const request = { reportId: 'report-test', riskRecord: risk, prompt: 'ignored' };
  const snapshot = JSON.stringify(risk);
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, '/.netlify/functions/qwen-explain');
    const body = JSON.parse(options.body);
    assert.equal(body.riskRecord.id, 'vat');
    assert.equal(body.prompt, undefined);
    return Response.json({
      data: raw,
      meta: { provider: 'qwen', model: 'qwen-plus', generatedAt: '2026-09-19T01:00:00.000Z' },
    });
  };
  const live = await createLLMProvider('qwen').explainRisk(request);
  assert.equal(live.summary, raw.risk_summary);
  assert.equal(calls, 1);

  await createLLMProvider('mock').explainRisk(request);
  assert.equal(calls, 1, 'Mock must not access network');

  const fallbackCases = [
    { response: () => Response.json({ error: 'provider_not_configured' }, { status: 503 }), expectedReason: 'provider_not_configured' },
    { response: () => new Response('denied', { status: 401 }), expectedReason: 'http_401' },
    { response: () => { throw new Error('offline'); }, expectedReason: 'network_error' },
    { response: () => Response.json({ ...raw }), expectedReason: 'schema_invalid' },
  ];
  for (const item of fallbackCases) {
    globalThis.fetch = async () => item.response();
    const fallback = await createLLMProvider('qwen').explainRisk(request);
    assert.match(fallback.disclaimer, /Mock/);
    assert.equal(fallback.fallbackReason, item.expectedReason);
    assert.deepEqual(fallback.evidence, risk.evidence);
  }
  assert.equal(JSON.stringify(risk), snapshot, 'AI must never mutate engine output');

  const { handleQwenRequest } = await server.ssrLoadModule('/src/modules/ai/server/qwen-handler.ts');
  const req = (reportId = 'report-test') =>
    new Request('https://demo.test/.netlify/functions/qwen-explain', {
      method: 'POST',
      headers: { origin: 'https://demo.test', 'content-type': 'application/json' },
      body: JSON.stringify({ task: 'explanation', reportId, riskRecord: risk }),
    });

  assert.equal((await handleQwenRequest(req(), {})).status, 503);
  assert.equal((await handleQwenRequest(new Request('https://demo.test/api'), {})).status, 405);
  assert.equal(
    (await handleQwenRequest(new Request('https://demo.test/api', { method: 'POST', headers: { origin: 'https://evil.test' } }), { QWEN_API_KEY: 'test' })).status,
    403,
  );

  // Origin checks: comma-separated QWEN_ALLOWED_ORIGIN and x-forwarded-host compatibility.
  assert.equal(
    (await handleQwenRequest(
      new Request('https://internal.test/.netlify/functions/qwen-explain', {
        method: 'POST',
        headers: { origin: 'https://b.test', 'content-type': 'application/json' },
        body: '{}',
      }),
      { QWEN_ALLOWED_ORIGIN: 'https://a.test, https://b.test' },
    )).status,
    503,
  );
  assert.equal(
    (await handleQwenRequest(
      new Request('https://internal.test/.netlify/functions/qwen-explain', {
        method: 'POST',
        headers: {
          origin: 'https://taxshield-finance-ai.netlify.app',
          'x-forwarded-host': 'taxshield-finance-ai.netlify.app',
          'content-type': 'application/json',
        },
        body: '{}',
      }),
      {},
    )).status,
    503,
  );
  assert.equal(
    (await handleQwenRequest(
      new Request('https://internal.test/.netlify/functions/qwen-explain', {
        method: 'POST',
        headers: {
          origin: 'https://evil.test',
          'x-forwarded-host': 'taxshield-finance-ai.netlify.app',
          'content-type': 'application/json',
        },
        body: '{}',
      }),
      {},
    )).status,
    403,
  );

  let upstreamCalls = 0;
  globalThis.fetch = async (_url, options) => {
    upstreamCalls++;
    assert.equal(options.headers.Authorization, 'Bearer test-key');
    const body = JSON.parse(options.body);
    assert.equal(body.response_format.type, 'json_object');
    assert.equal(body.enable_thinking, false);
    assert.ok(body.max_tokens >= 900 && body.max_tokens <= 1100, `max_tokens should be 900-1100, got ${body.max_tokens}`);
    assert.ok(body.messages[1].content.includes('report-test'));
    assert.ok(!body.messages[1].content.includes('healthIndex'));
    return Response.json({ model: 'qwen-plus', choices: [{ message: { content: JSON.stringify(raw) }, finish_reason: 'stop' }] });
  };
  const result = await handleQwenRequest(req(), { QWEN_API_KEY: 'test-key' });
  assert.equal(result.status, 200);
  const responseBody = await result.json();
  assert.equal(responseBody.data.riskId, 'vat');
  assert.equal(responseBody.meta.provider, 'qwen');

  const partialEvidenceRisk = { ...risk, id: 'partial-evidence', evidence: [{ label: '金额', value: 100000 }, { label: '待补证据' }] };
  const partialRaw = {
    ...raw,
    riskId: 'partial-evidence',
    reportId: 'report-partial',
    evidence_explanation: '金额为100,000.00元，差额20,000元，另有证据待补充',
    evidence_indices: [0, 1],
    policy_ids: [],
  };
  globalThis.fetch = async () => Response.json({ model: 'qwen-plus', choices: [{ message: { content: JSON.stringify(partialRaw) }, finish_reason: 'stop' }] });
  const partialReq = new Request('https://demo.test/.netlify/functions/qwen-explain', {
    method: 'POST',
    headers: { origin: 'https://demo.test', 'content-type': 'application/json' },
    body: JSON.stringify({ task: 'explanation', reportId: 'report-partial', riskRecord: partialEvidenceRisk }),
  });
  const partialResult = await handleQwenRequest(partialReq, { QWEN_API_KEY: 'test-key' });
  assert.equal(partialResult.status, 200, 'numeric and partial evidence should be normalized at the server boundary');
  const partialBody = await partialResult.json();
  assert.ok(partialBody.data.evidence_explanation.includes('未核实数值'));
  assert.ok(!partialBody.data.evidence_explanation.includes('20,000'));

  const deduplicated = await handleQwenRequest(req(), { QWEN_API_KEY: 'test-key' });
  assert.equal(deduplicated.status, 200);
  assert.equal(deduplicated.headers.get('X-TaxShield-Deduplicated'), 'true');
  assert.equal(upstreamCalls, 1, 'same risk should not hit upstream twice during cooldown');

  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: '{invalid' }, finish_reason: 'stop' }] });
  const malformedReq = req('report-malformed');
  assert.equal((await handleQwenRequest(malformedReq, { QWEN_API_KEY: 'test-key' })).status, 502);

  // Timeout -> 504 timeout
  globalThis.fetch = async () => { throw new DOMException('timeout', 'TimeoutError'); };
  const timeoutRes = await handleQwenRequest(req('report-timeout'), { QWEN_API_KEY: 'test-key' });
  assert.equal(timeoutRes.status, 504);
  assert.equal((await timeoutRes.json()).error, 'timeout');

  // Upstream 401 -> 502 provider_error_401
  globalThis.fetch = async () => new Response('unauthorized', { status: 401 });
  const unauthRes = await handleQwenRequest(req('report-401'), { QWEN_API_KEY: 'test-key' });
  assert.equal(unauthRes.status, 502);
  assert.equal((await unauthRes.json()).error, 'provider_error_401');

  // Chat task tests
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.response_format, undefined);
    assert.equal(body.messages[0].role, 'system');
    assert.ok(body.messages[0].content.includes('软件和信息技术服务业'));
    return Response.json({ model: 'qwen-plus', choices: [{ message: { content: '您好，这是测试回答' }, finish_reason: 'stop' }] });
  };
  const chatReq = new Request('https://demo.test/.netlify/functions/qwen-explain', {
    method: 'POST',
    headers: { origin: 'https://demo.test', 'content-type': 'application/json' },
    body: JSON.stringify({
      task: 'chat',
      messages: [{ role: 'user', content: '小规模优惠有哪些？' }],
      context: { industry: '软件和信息技术服务业', taxpayerType: '小规模纳税人', healthIndex: 82, overallLevel: 'medium', riskNames: ['增值税异常'] },
    }),
  });
  const chatRes = await handleQwenRequest(chatReq, { QWEN_API_KEY: 'test-key' });
  assert.equal(chatRes.status, 200);
  const chatBody = await chatRes.json();
  assert.equal(chatBody.data.reply, '您好，这是测试回答');
  assert.equal(chatBody.meta.provider, 'qwen');

  // Chat ending with assistant -> 400
  const badChatReq = new Request('https://demo.test/.netlify/functions/qwen-explain', {
    method: 'POST',
    headers: { origin: 'https://demo.test', 'content-type': 'application/json' },
    body: JSON.stringify({
      task: 'chat',
      messages: [
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '您好' },
      ],
    }),
  });
  assert.equal((await handleQwenRequest(badChatReq, { QWEN_API_KEY: 'test-key' })).status, 400);

  // DeepSeek compatibility tests: key priority, whitelist, endpoint/model resolution, no enable_thinking
  let dsUrl = '';
  let dsAuth = '';
  let dsBody = null;
  globalThis.fetch = async (url, options) => {
    dsUrl = String(url);
    dsAuth = options.headers.Authorization;
    dsBody = JSON.parse(options.body);
    return Response.json({
      model: 'deepseek-chat',
      choices: [{ message: { content: JSON.stringify({ ...raw, reportId: 'report-ds-1' }) }, finish_reason: 'stop' }],
    });
  };
  const dsExplicitRes = await handleQwenRequest(req('report-ds-1'), {
    DEEPSEEK_API_KEY: 'ds-key-priority',
    DASHSCOPE_API_KEY: 'dashscope-key',
    QWEN_API_KEY: 'qwen-key',
    AI_BASE_URL: 'https://api.deepseek.com',
    AI_MODEL: 'deepseek-chat',
    QWEN_MODEL: 'qwen-plus',
  });
  assert.equal(dsExplicitRes.status, 200);
  const dsExplicitBody = await dsExplicitRes.json();
  assert.equal(dsExplicitBody.meta.model, 'deepseek-chat');
  assert.equal(dsUrl, 'https://api.deepseek.com/chat/completions');
  assert.equal(dsAuth, 'Bearer ds-key-priority');
  assert.equal(dsBody.model, 'deepseek-chat');
  assert.equal('enable_thinking' in dsBody, false, 'enable_thinking must not be sent to api.deepseek.com');

  // DeepSeek default endpoint & model even when legacy QWEN_MODEL/QWEN_BASE_URL exist
  globalThis.fetch = async (url, options) => {
    dsUrl = String(url);
    dsAuth = options.headers.Authorization;
    dsBody = JSON.parse(options.body);
    return Response.json({
      model: 'deepseek-chat',
      choices: [{ message: { content: JSON.stringify({ ...raw, reportId: 'report-ds-2' }) }, finish_reason: 'stop' }],
    });
  };
  const dsDefaultRes = await handleQwenRequest(req('report-ds-2'), {
    DEEPSEEK_API_KEY: 'ds-only-key',
    QWEN_BASE_URL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    QWEN_MODEL: 'qwen-plus',
  });
  assert.equal(dsDefaultRes.status, 200);
  assert.equal(dsUrl, 'https://api.deepseek.com/chat/completions');
  assert.equal(dsBody.model, 'deepseek-chat');
  assert.equal('enable_thinking' in dsBody, false);

  // DASHSCOPE_API_KEY takes priority over QWEN_API_KEY and sends enable_thinking: false
  let aliAuth = '';
  let aliBody = null;
  globalThis.fetch = async (_url, options) => {
    aliAuth = options.headers.Authorization;
    aliBody = JSON.parse(options.body);
    return Response.json({
      model: 'qwen-plus',
      choices: [{ message: { content: JSON.stringify({ ...raw, reportId: 'report-ali-priority' }) }, finish_reason: 'stop' }],
    });
  };
  const aliPriorityRes = await handleQwenRequest(req('report-ali-priority'), {
    DASHSCOPE_API_KEY: 'dashscope-wins',
    QWEN_API_KEY: 'qwen-legacy',
  });
  assert.equal(aliPriorityRes.status, 200);
  assert.equal(aliAuth, 'Bearer dashscope-wins');
  assert.equal(aliBody.enable_thinking, false);

  // Non-whitelisted AI_BASE_URL -> 503 invalid_provider_endpoint
  const invalidEndpointRes = await handleQwenRequest(req('report-bad-endpoint'), {
    DEEPSEEK_API_KEY: 'ds-key',
    AI_BASE_URL: 'https://api.openai.com/v1',
  });
  assert.equal(invalidEndpointRes.status, 503);
  assert.equal((await invalidEndpointRes.json()).error, 'invalid_provider_endpoint');

  // Model source label helper assertions
  const { getOnlineSourceLabel } = await server.ssrLoadModule('/src/modules/ai/fallback-reason.ts');
  assert.equal(getOnlineSourceLabel('deepseek-chat'), 'DeepSeek 在线生成');
  assert.equal(getOnlineSourceLabel('DeepSeek-V3'), 'DeepSeek 在线生成');
  assert.equal(getOnlineSourceLabel('qwen-plus'), 'Qwen 在线生成');
  assert.equal(getOnlineSourceLabel('glm-4'), '在线大模型生成');
  assert.equal(getOnlineSourceLabel(undefined), '在线大模型生成');

  console.log('PASS: valid Qwen/DeepSeek adaptation; 11 invalid outputs; compliance hedges & generic numbers; provider selection; 4 fallback reasons; Origin/timeout/401/chat/DeepSeek/whitelist handler tests');
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
