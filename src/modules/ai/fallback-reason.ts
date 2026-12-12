export class AIProxyError extends Error {
  constructor(public reason: string) {
    super(reason);
    this.name = 'AIProxyError';
  }
}

const SAFE = /^[a-z0-9_]{1,64}$/;

export function getFallbackReason(error: unknown): string {
  return error instanceof AIProxyError && SAFE.test(error.reason) ? error.reason : 'unknown_error';
}

export function isTimeoutError(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

export function getOnlineSourceLabel(model?: string): string {
  const lower = (model || '').toLowerCase();
  if (lower.includes('deepseek')) return 'DeepSeek 在线生成';
  if (lower.includes('qwen')) return 'Qwen 在线生成';
  return '在线大模型生成';
}

export function getOnlineBrandName(model?: string): string {
  const lower = (model || '').toLowerCase();
  if (lower.includes('deepseek')) return 'DeepSeek';
  if (lower.includes('qwen')) return 'Qwen';
  return '在线大模型';
}

export function describeFallbackReason(code?: string): string {
  if (!code) return '未记录（历史结果）';

  switch (code) {
    case 'provider_not_configured':
      return `服务端未配置 AI API Key（${code}）`;
    case 'origin_not_allowed':
      return `请求来源未通过服务端 Origin 校验（${code}）`;
    case 'timeout':
      return `AI 模型响应超时（${code}）`;
    case 'provider_error_401':
    case 'provider_error_403':
      return `AI API Key 无效或无权限（Key 与 Base URL 需匹配）（${code}）`;
    case 'provider_error_429':
      return `调用频率或额度受限（${code}）`;
    case 'schema_invalid':
      return `AI 模型输出未通过安全校验（${code}）`;
    case 'incomplete_response':
      return `AI 模型输出被截断（${code}）`;
    case 'network_error':
    case 'provider_unreachable':
      return `网络不可达，无法连接 AI 服务（${code}）`;
    case 'http_404':
      return `当前部署未提供 AI 函数（静态托管或 vite preview）（${code}）`;
    case 'invalid_provider_endpoint':
      return `AI_BASE_URL / QWEN_BASE_URL 不在允许范围（${code}）`;
    case 'invalid_request':
    case 'request_too_large':
    case 'json_required':
      return `请求格式不符合服务端要求（${code}）`;
    case 'mock_mode':
      return `当前为离线演示模式（${code}）`;
    default: {
      const providerMatch = /^provider_error_(\d{3})$/.exec(code);
      if (providerMatch) {
        return `AI 服务返回错误（HTTP ${providerMatch[1]}）（${code}）`;
      }
      const httpMatch = /^http_(\d{3})$/.exec(code);
      if (httpMatch) {
        return `AI 服务返回 HTTP ${httpMatch[1]}（${code}）`;
      }
      return `未知原因（${code}）`;
    }
  }
}
