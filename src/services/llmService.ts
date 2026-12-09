import { CalculationParams, RepaymentRecord } from '../core/types';
import { roundToFen, normalizeAgreementNo } from '../core/calculator';
import { LLMConfig, LLMPreset, ParsedAnalysisResult, BatchCaseClient, BatchClientLoan } from './llmTypes';
import { getAuthHeaders, getSession } from './authService';
import { parseRepaymentReceiptFromText, normalizeDate } from '../parser/repaymentReceiptParser';
import { JUDGMENT_PARSER_PROMPT } from '../parser/prompt';
import dayjs from 'dayjs';

const STORAGE_KEY = 'FINANCIAL_AGENT_LLM_CONFIG';

/**
 * localStorage key 按登录用户隔离：避免不同用户共用同一份配置，
 * 也避免登出后仍残留上一位用户的 API Key。
 */
function storageKeyForUser(): string {
  try {
    const username = getSession()?.username;
    return username ? `${STORAGE_KEY}::${username}` : STORAGE_KEY;
  } catch {
    return STORAGE_KEY;
  }
}

/**
 * 常用厂商预设配置，提供开箱即用的标准 URL 与 Model
 */
export const LLM_PRESETS: LLMPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek (深度求索)',
    apiUrl: 'https://api.deepseek.com/chat/completions',
    apiVersion: 'v1',
    model: 'deepseek-flash',
    description: '国内高性价比大模型，具备极强的法律文书逻辑推理与长文本解析能力',
  },
  {
    id: 'qwen',
    name: '阿里通义千问 (DashScope)',
    apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    apiVersion: 'v1',
    model: 'qwen-plus',
    description: '通义千问官方 OpenAI 兼容接口，中文司法金融理解表现卓越',
  },
  {
    id: 'moonshot',
    name: '月之暗面 (Kimi / Moonshot)',
    apiUrl: 'https://api.moonshot.cn/v1/chat/completions',
    apiVersion: 'v1',
    model: 'moonshot-v1-32k',
    description: '超长上下文窗口，特别适合百页超长借款合同与综合判决书',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 (SiliconFlow DeepSeek-V3)',
    apiUrl: 'https://api.siliconflow.cn/v1/chat/completions',
    apiVersion: 'v1',
    model: 'deepseek-ai/DeepSeek-V3',
    description: '国内高速大模型托管平台，支持多种开源顶尖模型',
  },
  {
    id: 'custom',
    name: '自定义 API 接口 / 本地私有化模型 (Ollama/vLLM)',
    apiUrl: 'http://localhost:11434/v1/chat/completions',
    apiVersion: 'v1',
    model: 'qwen2.5:14b',
    description: '支持任何符合 OpenAI 格式的私有部署模型、中转代理或第三方中台',
  },
];

/**
 * 默认配置
 */
export const DEFAULT_LLM_CONFIG: LLMConfig = {
  providerName: 'DeepSeek (深度求索)',
  apiUrl: 'https://api.deepseek.com/chat/completions',
  apiVersion: 'v1',
  method: 'POST',
  model: 'deepseek-flash',
  apiKey: '',
  timeoutMs: 90000,
  temperature: 0.1, // 法律要素抽取建议极低温度，保证确定性
  enableThinking: true, // 默认开启深度思考；复杂批量附表建议保持，追求速度可关闭
  customHeaders: [],
  useLocalProxy: true, // 默认开启本地开发代理，彻底消除浏览器跨域 CORS 拦截
};

/**
 * 智能修正 URL：针对常见的输入不完整（如缺少 /chat/completions）进行智能修复
 */
export function fixIncompleteApiUrl(url: string): { fixedUrl: string; hasSuggestion: boolean; reason?: string } {
  if (!url) return { fixedUrl: '', hasSuggestion: false };
  let trimmed = url.trim().replace(/\/+$/, '');

  // 针对普通以 /v1 结尾的兼容端点，缺少 /chat/completions
  if (/\/v1(?:beta)?$/i.test(trimmed)) {
    return {
      fixedUrl: `${trimmed}/chat/completions`,
      hasSuggestion: true,
      reason: '补齐 /chat/completions 请求端点路径',
    };
  }

  return { fixedUrl: trimmed, hasSuggestion: false };
}

/**
 * 读取本地持久化配置
 */
export function loadLLMConfig(): LLMConfig {
  try {
    const raw = localStorage.getItem(storageKeyForUser());
    if (!raw) return { ...DEFAULT_LLM_CONFIG };
    const parsed = JSON.parse(raw);
    // 历史配置迁移：统一使用国内模型标识 deepseek-flash
    if (parsed && typeof parsed.model === 'string' && parsed.model.trim() === 'deepseek-chat') {
      parsed.model = 'deepseek-flash';
    }
    return { ...DEFAULT_LLM_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_LLM_CONFIG };
  }
}

/**
 * 保存配置到本地
 */
export function saveLLMConfig(config: LLMConfig): void {
  try {
    localStorage.setItem(storageKeyForUser(), JSON.stringify(config));
  } catch (err) {
    console.error('无法持久化保存 LLM 配置:', err);
  }
}

/**
 * 清理当前登录用户的本地 LLM 配置（登出时调用，避免 API Key 残留）
 */
export function clearLLMConfigForCurrentUser(): void {
  try {
    localStorage.removeItem(storageKeyForUser());
  } catch {
    /* 忽略 */
  }
}

/**
 * 构造实际发送的 HTTP 请求头
 */
export function buildRequestHeaders(config: LLMConfig): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (config.apiKey && config.apiKey.trim()) {
    headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
  }

  // 附加自定义请求头
  if (Array.isArray(config.customHeaders)) {
    for (const h of config.customHeaders) {
      if (h.enabled && h.key && h.key.trim()) {
        headers[h.key.trim()] = h.value || '';
      }
    }
  }

  // 若设置了 apiVersion 且非默认，可附带版本头
  if (config.apiVersion && config.apiVersion.trim()) {
    headers['x-api-version'] = config.apiVersion.trim();
  }

  return headers;
}

/**
 * 智能发送 HTTP 请求，支持本地代理转发与跨域自动降级
 */
async function dispatchApiRequest(
  targetUrl: string,
  method: string,
  headers: Record<string, string>,
  bodyJson: any,
  signal: AbortSignal,
  useLocalProxy: boolean
): Promise<Response> {
  // 1. 如果启用了代理，尝试通过 /api/llm-proxy 转发
  if (useLocalProxy) {
    try {
      const proxyHeaders = {
        ...headers,
        'x-target-url': targetUrl,
        ...getAuthHeaders(),
      };
      const proxyRes = await fetch('/api/llm-proxy', {
        method,
        headers: proxyHeaders,
        body: JSON.stringify(bodyJson),
        signal,
      });

      // 若当前部署环境（如纯静态托管）不支持该路由返回 404 或 405，自动降级直连
      if (proxyRes.status === 404 || proxyRes.status === 405) {
        console.warn(`代理端点返回 HTTP ${proxyRes.status}，自动降级直连目标 API`);
        return await fetch(targetUrl, {
          method,
          headers,
          body: JSON.stringify(bodyJson),
          signal,
        });
      }

      return proxyRes;
    } catch (proxyError: any) {
      console.warn('代理请求异常，降级尝试直连:', proxyError.message);
    }
  }

  // 2. 尝试直连
  try {
    return await fetch(targetUrl, {
      method,
      headers,
      body: JSON.stringify(bodyJson),
      signal,
    });
  } catch (directError: any) {
    // 3. 如果直连出现 Failed to fetch (典型的跨域 CORS 拦截)，尝试通过代理救急
    if (directError.message?.includes('Failed to fetch')) {
      console.info('直连触发 Failed to fetch，尝试通过代理转发重试...');
      const proxyHeaders = {
        ...headers,
        'x-target-url': targetUrl,
        ...getAuthHeaders(),
      };
      const fallbackRes = await fetch('/api/llm-proxy', {
        method,
        headers: proxyHeaders,
        body: JSON.stringify(bodyJson),
        signal,
      });
      if (fallbackRes.status !== 404 && fallbackRes.status !== 405) {
        return fallbackRes;
      }
    }
    throw directError;
  }
}

/**
 * 测试大模型连通性
 */
export async function testLLMConnection(config: LLMConfig): Promise<{ success: boolean; message: string; latencyMs: number }> {
  if (!config.apiUrl || !config.apiUrl.trim()) {
    throw new Error('API 调用地址不能为空');
  }
  if (!config.model || !config.model.trim()) {
    throw new Error('模型名称不能为空');
  }

  const { fixedUrl } = fixIncompleteApiUrl(config.apiUrl);
  const targetUrl = fixedUrl || config.apiUrl.trim();

  const startTime = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(config.timeoutMs || 30000, 30000));

  try {
    const headers = buildRequestHeaders(config);
    const body = {
      model: config.model.trim(),
      messages: [
        { role: 'system', content: 'You are a test assistant. Answer in one brief sentence.' },
        { role: 'user', content: 'Ping! Are you operational? Please reply with "OK".' },
      ],
      temperature: 0.1,
      max_tokens: 30,
      thinking: { type: 'disabled' }, // 连通性测试关闭思考，确保快速返回可读回复
    };

    const response = await dispatchApiRequest(
      targetUrl,
      config.method || 'POST',
      headers,
      body,
      controller.signal,
      config.useLocalProxy !== false
    );

    clearTimeout(timeout);
    const latencyMs = Date.now() - startTime;

    if (!response.ok) {
      let errorDetail = '';
      try {
        const errJson = await response.json();
        errorDetail = errJson.error?.message || JSON.stringify(errJson);
      } catch {
        errorDetail = await response.text().catch(() => '');
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error(`认证失败 (HTTP ${response.status})：请检查 API Key 是否填写正确、有效或具有该模型权限。\n详情: ${errorDetail}`);
      }
      if (response.status === 404) {
        throw new Error(`地址或模型未找到 (HTTP 404)：\n1. 请检查 API 调用完整地址是否包含 /chat/completions；\n2. 确认模型名称标识是否与服务提供商后台完全一致。\n详情: ${errorDetail}`);
      }
      if (response.status === 429) {
        throw new Error(`请求受限 (HTTP 429)：账户额度已耗尽或触发限流频率控制。\n详情: ${errorDetail}`);
      }
      throw new Error(`API 返回异常 [HTTP ${response.status}]: ${errorDetail || response.statusText}`);
    }

    const data = await response.json();
    const replyText = data.choices?.[0]?.message?.content || '连接正常';

    return {
      success: true,
      message: `连通成功！模型回复: "${replyText.trim()}" (响应耗时: ${latencyMs}ms)`,
      latencyMs,
    };
  } catch (error: any) {
    clearTimeout(timeout);
    if (error.name === 'AbortError') {
      throw new Error(`连接超时（超过 30 秒）：请检查网络连接、API 代理或服务器状态。`);
    }
    if (error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
      throw new Error(`网络请求失败 (Failed to fetch)：\n请确认 API 地址可连通或本地代理正常。`);
    }
    throw error;
  }
}

/**
 * 截断 JSON 抢救：批量案件附表客户很多时，模型输出可能达到 max_tokens 上限被截断，
 * 此时按"最后一个结构闭合点"向前回溯，补齐未闭合的括号，抢救已完整输出的客户数据
 */
function repairTruncatedJson(text: string): any | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  const s = text.slice(start);

  const stack: string[] = [];
  const safePoints: { pos: number; closers: string }[] = [];
  let inStr = false;
  let esc = false;

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
    } else if (c === '{' || c === '[') {
      stack.push(c === '{' ? '}' : ']');
    } else if (c === '}' || c === ']') {
      stack.pop();
      safePoints.push({ pos: i + 1, closers: stack.slice().reverse().join('') });
    }
  }

  // 从最后一个结构闭合点向前尝试补齐闭合并解析（限制次数避免长文卡顿）
  const maxAttempts = 300;
  for (let k = safePoints.length - 1, tried = 0; k >= 0 && tried < maxAttempts; k--, tried++) {
    try {
      return JSON.parse(s.slice(0, safePoints[k].pos) + safePoints[k].closers);
    } catch {
      // 继续向前回溯
    }
  }
  return null;
}

/**
 * 健壮的 JSON 解析器：从大模型输出的混合文本或 Markdown 中提取 JSON
 */
export function extractJSONFromLLMOutput(rawText: string): any {
  if (!rawText) {
    throw new Error('大模型未返回任何文本内容');
  }

  // 1. 尝试直接解析
  try {
    return JSON.parse(rawText.trim());
  } catch {
    // 忽略，继续尝试提取
  }

  // 2. 匹配 ```json ... ``` 块
  const jsonBlockRegex = /```(?:json)?\s*([\s\S]*?)\s*```/i;
  const match = jsonBlockRegex.exec(rawText);
  if (match && match[1]) {
    try {
      return JSON.parse(match[1].trim());
    } catch {
      // 忽略，继续尝试大括号截取
    }
  }

  // 3. 寻找最外层的 { ... }
  const firstBrace = rawText.indexOf('{');
  const lastBrace = rawText.lastIndexOf('}');
  if (firstBrace !== -1) {
    const candidate = lastBrace > firstBrace ? rawText.substring(firstBrace, lastBrace + 1) : rawText.slice(firstBrace);
    try {
      return JSON.parse(candidate);
    } catch (e: any) {
      // 4. 输出达到 max_tokens 上限被截断时，抢救已完整输出的部分数据（如前 N 位客户）
      const salvaged = repairTruncatedJson(rawText);
      if (salvaged) {
        return salvaged;
      }
      throw new Error(`从模型输出中提取到 JSON 片段，但解析失败: ${e.message}\n原始片段:\n${candidate.slice(0, 300)}...`);
    }
  }

  throw new Error(`大模型输出中未找到合法的 JSON 格式数据。原始输出片段: ${rawText.slice(0, 200)}...`);
}

/** 统一字符串归一化：null/undefined/对象等非法值回落默认，避免渲染时 TypeError */
function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  return fallback;
}

/** 统一数字归一化：非有限值（NaN/Infinity/'abc'）回落 undefined，交由上层决定默认值 */
function asFiniteNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** 统一日期归一化：非法日期回落 fallback，避免 dayjs 生成 Invalid Date 污染计算 */
function asValidDate(value: unknown, fallback: string): string {
  const s = asString(value).trim();
  if (s.length < 8) return fallback;
  return dayjs(s).isValid() ? s : fallback;
}

/**
 * 校验并规范化大模型抽取的要素参数
 */
function normalizeExtractedParams(rawJson: any): { params: CalculationParams; extra: Partial<ParsedAnalysisResult> } {
  const today = dayjs().format('YYYY-MM-DD');

  const rawExecutionDueDate = asValidDate(rawJson.executionDueDate, '');
  const rawDayCount = ['30_360', 'ACT_360', 'ACT_365'].includes(rawJson.dayCountConvention)
    ? rawJson.dayCountConvention
    : 'ACT_360';
  // 附表三“诉讼费（含保全费）被告负担”已包含保全费，避免与单列保全费重复计入
  const feeIncludesPreservation = rawJson.litigationFeeIncludesPreservation === true;

  // 核心参数校验与回退（所有金额统一精确到分位）
  const params: CalculationParams = {
    baseDate: asValidDate(rawJson.baseDate, today),
    endDate: today,
    principal: roundToFen(asFiniteNumber(rawJson.principal) || 0),
    baseInterest: roundToFen(asFiniteNumber(rawJson.baseInterest) || 0),
    // 上游模型可能分列 basePenalty/baseCompound，引擎内部合并为一个欠息池
    basePenalty: roundToFen((asFiniteNumber(rawJson.basePenalty) || 0) + (asFiniteNumber(rawJson.baseCompound) || 0)),
    rateMode: ['LPR', 'BENCHMARK', 'FIXED'].includes(rawJson.rateMode) ? rawJson.rateMode : 'LPR',
    lprTerm: rawJson.lprTerm === '1Y' ? '1Y' : '5Y',
    lprBp: asFiniteNumber(rawJson.lprBp) || 0,
    lprFloatRatio: asFiniteNumber(rawJson.lprFloatRatio) || 0,
    fixedRate: asFiniteNumber(rawJson.fixedRate),
    penaltyMultiple: asFiniteNumber(rawJson.penaltyMultiple) || 1.5,
    penaltyRate: asFiniteNumber(rawJson.penaltyRate),
    compoundMode: ['INT_ONLY', 'INT_AND_PENALTY', 'NONE'].includes(rawJson.compoundMode) ? rawJson.compoundMode : 'INT_ONLY',
    dayCountConvention: rawDayCount,
    delayInterestEnabled: rawJson.delayInterestEnabled !== false,
    executionDueDate: rawExecutionDueDate ? normalizeDate(rawExecutionDueDate) : undefined,
    litigationFee: roundToFen(asFiniteNumber(rawJson.litigationFee) || 0),
    preservationFee: feeIncludesPreservation ? 0 : roundToFen(asFiniteNumber(rawJson.preservationFee) || 0),
    litigationFeeInPool: typeof rawJson.litigationFeeInPool === 'boolean' ? rawJson.litigationFeeInPool : true,
    deductionStrategy: ['LEGAL_EXPENSE_FIRST', 'COMMERCIAL_PRINCIPAL_FIRST'].includes(rawJson.deductionStrategy)
      ? rawJson.deductionStrategy
      : 'LEGAL_EXPENSE_FIRST',
  };

  const reasoning = typeof rawJson.reasoning === 'string' && rawJson.reasoning.trim()
    ? rawJson.reasoning.trim()
    : '大模型已完成裁判要素归纳，未返回详细理由文本。';

  const rawBatchClients = Array.isArray(rawJson.batchClients) ? rawJson.batchClients : [];
  const batchClients: BatchCaseClient[] = rawBatchClients.map((c: any, index: number) => {
    const fallbackCutoff = asValidDate(rawJson.baseDate, today);
    const annualRate = asFiniteNumber(c.annualRate);
    const fixedRate = asFiniteNumber(c.fixedRate);
    const executionDueDate = asValidDate(c.executionDueDate, '');

    return {
      id: asString(c.id, String(index + 1)),
      caseNo: asString(c.caseNo, asString(rawJson.caseNo)),
      defendant: asString(c.defendant, `客户_${index + 1}`) || `客户_${index + 1}`,
      gender: asString(c.gender) || undefined,
      nation: asString(c.nation) || undefined,
      idCard: asString(c.idCard) || undefined,
      idAddress: asString(c.idAddress) || undefined,
      principal: roundToFen(asFiniteNumber(c.principal) || 0),
      baseInterest: roundToFen(asFiniteNumber(c.baseInterest) || 0),
      basePenalty: roundToFen(asFiniteNumber(c.basePenalty) || 0),
      baseCompound: roundToFen(asFiniteNumber(c.baseCompound) || 0),
      cutoffDate: asValidDate(c.cutoffDate, fallbackCutoff),
      litigationFee: roundToFen(asFiniteNumber(c.litigationFee) || 0),
      litigationFeeInPool: typeof c.litigationFeeInPool === 'boolean' ? c.litigationFeeInPool : undefined,
      // 附表三“诉讼费（含保全费）”已含保全费时不再重复计列
      preservationFee: c.litigationFeeIncludesPreservation === true ? 0 : roundToFen(asFiniteNumber(c.preservationFee) || 0),
      annualRate: annualRate ?? fixedRate,
      fixedRate: fixedRate ?? annualRate,
      penaltyRate: asFiniteNumber(c.penaltyRate),
      penaltyMultiple: asFiniteNumber(c.penaltyMultiple),
      rateMode: (['FIXED', 'LPR', 'BENCHMARK'].includes(c.rateMode) ? c.rateMode : undefined),
      lprTerm: (['1Y', '5Y'].includes(c.lprTerm) ? c.lprTerm : undefined),
      lprBp: asFiniteNumber(c.lprBp),
      dayCountConvention: (['30_360', 'ACT_360', 'ACT_365'].includes(c.dayCountConvention) ? c.dayCountConvention : undefined),
      executionDueDate: executionDueDate ? normalizeDate(executionDueDate) : undefined,
      notes: asString(c.notes) || undefined,
    };
  });

  // 3.1 解析每位客户名下的分协议号贷款明细（同一被告多协议号场景，逐行独立计息）
  batchClients.forEach((c, idx) => {
    const rawLoans = Array.isArray(rawBatchClients[idx]?.loans) ? rawBatchClients[idx].loans : [];
    const loans: BatchClientLoan[] = rawLoans
      .filter((l: any) => l && (l.agreementNo || l.loanAgreementNo))
      .map((l: any) => ({
        agreementNo: normalizeAgreementNo(asString(l.agreementNo || l.loanAgreementNo)),
        principal: roundToFen(asFiniteNumber(l.principal) || 0),
        baseInterest: roundToFen(asFiniteNumber(l.baseInterest) || 0),
        basePenalty: roundToFen(asFiniteNumber(l.basePenalty) || 0),
        baseCompound: roundToFen(asFiniteNumber(l.baseCompound) || 0),
        annualRate: asFiniteNumber(l.annualRate),
        penaltyRate: asFiniteNumber(l.penaltyRate),
        termMonths: asFiniteNumber(l.termMonths),
        loanStartDate: asValidDate(l.loanStartDate, '') ? normalizeDate(asString(l.loanStartDate)) : undefined,
        loanDueDate: asValidDate(l.loanDueDate, '') ? normalizeDate(asString(l.loanDueDate)) : undefined,
        cutoffDate: asValidDate(l.cutoffDate, '') ? normalizeDate(asString(l.cutoffDate)) : undefined,
      }));
    if (loans.length > 0) {
      c.loans = loans;
    }
  });

  const isBatchCase = rawJson.isBatchCase === true || batchClients.length > 1;

  // 4. 解析还款扣款明细记录
  const rawRepayments = Array.isArray(rawJson.repayments) ? rawJson.repayments : [];
  const repayments: RepaymentRecord[] = rawRepayments.map((r: any, index: number) => {
    const rawDate = asString(r.date).trim();
    const parsedDate = dayjs(rawDate);
    // 日期非法时保留原始文本但标记为未选中，避免 Invalid Date 进入计息链路
    const dateValid = rawDate.length >= 8 && parsedDate.isValid();
    const d = dateValid ? normalizeDate(rawDate) : rawDate;
    const isAfterBase = dateValid && parsedDate.isAfter(dayjs(params.baseDate));
    return {
      id: asString(r.id, String(index + 1)),
      serialNo: asString(r.serialNo, `FLOW_${index + 1}`),
      date: d,
      principal: roundToFen(asFiniteNumber(r.principal) || 0),
      interest: roundToFen(asFiniteNumber(r.interest) || 0),
      penalty: roundToFen(asFiniteNumber(r.penalty) || 0),
      compound: roundToFen(asFiniteNumber(r.compound) || 0),
      totalAmount: roundToFen(asFiniteNumber(r.totalAmount) || 0),
      selected: typeof r.selected === 'boolean' ? r.selected : isAfterBase,
      agreementNo: asString(r.agreementNo) ? normalizeAgreementNo(asString(r.agreementNo)) : undefined,
      remark: asString(r.remark) || (dateValid ? (isAfterBase ? '判决后还款冲减' : '判决前还款') : '还款日期无法识别'),
    };
  });

  if (repayments.length > 0) {
    params.repayments = repayments;
  }

  return {
    params,
    extra: {
      caseNo: rawJson.caseNo,
      plaintiff: rawJson.plaintiff,
      defendant: rawJson.defendant,
      reasoning,
      keyPoints: Array.isArray(rawJson.keyPoints) ? rawJson.keyPoints : [],
      isBatchCase,
      batchClients,
      selectedClientId: batchClients.length > 0 ? batchClients[0].id : undefined,
      repayments: repayments.length > 0 ? repayments : undefined,
    },
  };
}

/**
 * 流式过程钩子：用于悬浮窗实时展示模型 API 原始输出
 */
export interface LLMStreamHooks {
  /** 客户筛选：多人判决书/批量案件时仅提取指定客户数据（节省 token），空则解析全部客户 */
  clientFilter?: string;
  /** 模型思考过程 (reasoning_content) 增量 */
  onReasoningDelta?: (text: string) => void;
  /** 模型最终输出 (content) 增量 */
  onContentDelta?: (text: string) => void;
  /** 生命周期事件（发起请求、流式开始、完成、中断等，纯文本，时间戳由 UI 侧补充） */
  onEvent?: (text: string) => void;
  /** token 用量统计（流式最后一个 chunk 或非流式响应携带时触发） */
  onUsage?: (usage: any) => void;
}

/**
 * 调用真实大模型进行裁判文书智能分析与要素提取
 * 采用流式 (stream) 请求：长文书推理耗时可达数分钟，流式可保证连接持续有字节流动，
 * 既绕开 Cloudflare 边缘 ~100 秒无响应即断开的限制，也让前端实时感知运行状态。
 * timeoutMs 语义为「数据流空闲超时」：每收到一次数据自动续期，仅在持续无数据时才中止。
 */
export async function analyzeJudgmentWithLLM(
  documentText: string,
  config: LLMConfig,
  onProgress?: (statusText: string) => void,
  streamHooks?: LLMStreamHooks
): Promise<ParsedAnalysisResult> {
  if (!documentText || !documentText.trim()) {
    throw new Error('裁判文书内容为空，请输入或上传文书文本');
  }
  if (!config.apiUrl || !config.apiUrl.trim()) {
    throw new Error('未配置大模型 API 地址，请在右上角“大模型配置”中设置');
  }
  if (!config.apiKey || !config.apiKey.trim()) {
    throw new Error('未配置 API 密钥 (API Key)，请在右上角“大模型配置”中输入并保存');
  }

  const { fixedUrl } = fixIncompleteApiUrl(config.apiUrl);
  const targetUrl = fixedUrl || config.apiUrl.trim();

  onProgress?.('正在向大模型组装司法审判上下文与 Prompt...');

  const idleMs = config.timeoutMs || 90000;
  const controller = new AbortController();
  // 空闲超时计时器：每收到一次流数据自动续期，只有持续收不到数据才会触发 abort
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const armIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(), idleMs);
  };
  const disarmIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  try {
    const headers = buildRequestHeaders(config);

    // 客户筛选指令：多人判决书时仅提取目标客户数据，避免输出全部客户浪费 token
    const clientFilterInstruction = streamHooks?.clientFilter
      ? `\n\n【用户指定客户筛选（最高优先级指令，必须严格执行）】：\n本次解析用户只关注客户「${streamHooks.clientFilter}」。请遵守：\n1. 仅提取该客户（按姓名精确匹配，姓名完全一致即可）在附表/正文中的全部数据；其余所有客户的行与数据一律忽略，严禁输出；\n2. "batchClients" 数组只包含该客户 1 条记录；顶层 "principal"、"baseInterest"、"basePenalty"、"defendant"、"caseNo"、"fixedRate" 等字段一律填该客户（而非附表第 1 位客户）的数值；\n3. 该客户名下若有多个协议号行，仍须在其 "loans" 数组中逐行完整提取，不得省略；\n4. "repayments" 若文书中含还款记录，仅保留与该客户相关（或无法区分归属时的全部）记录；\n5. 若文书中找不到该客户，"batchClients" 输出空数组 [] 并在 "reasoning" 中说明未检索到该客户。`
      : '';

    const userContent = `以下是需要深度审阅和清算的借贷纠纷裁判文书/合同文本内容：\n\n${documentText.trim()}${clientFilterInstruction}\n\n请严格按照要求提取 JSON 数据并返回。`;

    const requestBody = {
      model: config.model.trim(),
      messages: [
        { role: 'system', content: JUDGMENT_PARSER_PROMPT },
        { role: 'user', content: userContent },
      ],
      temperature: config.temperature ?? 0.1,
      // 深度思考开关 (DeepSeek thinking 参数)：关闭后模型跳过推理直接输出，大幅缩短响应时间
      thinking: { type: config.enableThinking === false ? 'disabled' : 'enabled' },
      stream: true, // 流式输出：规避边缘网络对长连接无响应字节的掐断，并支持实时进度
    };

    onProgress?.(`正在请求大模型 [${config.model}] 进行司法要素深度推理 (请稍候)...`);
    streamHooks?.onEvent?.(`发起流式请求 → ${targetUrl} | 模型: ${config.model.trim()} | 深度思考: ${config.enableThinking === false ? '关闭' : '开启'} | 数据流空闲超时: ${Math.round(idleMs / 1000)}s`);

    const response = await dispatchApiRequest(
      targetUrl,
      config.method || 'POST',
      headers,
      requestBody,
      controller.signal,
      config.useLocalProxy !== false
    );

    if (!response.ok) {
      disarmIdleTimer();
      let errorDetail = '';
      try {
        const errJson = await response.json();
        errorDetail = errJson.error?.message || JSON.stringify(errJson);
      } catch {
        errorDetail = await response.text().catch(() => '');
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error(`大模型 API 认证失败 (HTTP ${response.status})：请检查 API Key 是否有效。详情: ${errorDetail}`);
      }
      if (response.status === 404) {
        throw new Error(`大模型接口地址或模型标识错误 (HTTP 404)：请检查请求路径与模型名称。详情: ${errorDetail}`);
      }
      if (response.status === 429) {
        throw new Error(`大模型调用频次超限或额度不足 (HTTP 429)。详情: ${errorDetail}`);
      }
      throw new Error(`大模型调用异常 [HTTP ${response.status}]: ${errorDetail || response.statusText}`);
    }

    onProgress?.('已建立连接，正在接收模型返回数据流...');

    const contentType = response.headers.get('content-type') || '';
    let rawContent = '';
    let reasoningText = '';
    let usageInfo: any = null;
    let finishReason = '';
    let receivedChars = 0;

    if (contentType.includes('text/event-stream') && response.body) {
      // ===== 流式模式：逐段读取 SSE 数据 =====
      streamHooks?.onEvent?.('连接成功，开始接收 SSE 数据流 (stream=true)...');
      armIdleTimer();
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let streamDone = false;

      while (!streamDone) {
        const { done, value } = await reader.read();
        armIdleTimer(); // 每收到一个网络分块即续期空闲计时
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let nlIdx: number;
        while ((nlIdx = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nlIdx).trim();
          buffer = buffer.slice(nlIdx + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') {
            streamDone = true;
            break;
          }
          try {
            const chunk = JSON.parse(payload);
            if (chunk.usage) {
              usageInfo = chunk.usage;
              streamHooks?.onUsage?.(chunk.usage);
            }
            const chunkFinish = chunk.choices?.[0]?.finish_reason;
            if (chunkFinish) finishReason = chunkFinish;
            const delta = chunk.choices?.[0]?.delta;
            if (delta?.reasoning_content) {
              reasoningText += delta.reasoning_content;
              streamHooks?.onReasoningDelta?.(delta.reasoning_content);
            }
            if (delta?.content) {
              rawContent += delta.content;
              receivedChars += delta.content.length;
              streamHooks?.onContentDelta?.(delta.content);
              if (receivedChars % 500 < delta.content.length) {
                onProgress?.(`正在接收模型输出流... 已接收 ${receivedChars} 字符`);
              }
            }
          } catch {
            // 忽略无法解析的心跳/注释行
          }
        }
      }
      disarmIdleTimer();
      streamHooks?.onEvent?.(`数据流接收完毕，累计思考 ${reasoningText.length} 字符，正文输出 ${rawContent.length} 字符`);
    } else {
      // ===== 非流式兼容降级：部分厂商端点不支持 stream 时自动回退 =====
      streamHooks?.onEvent?.('端点未返回 event-stream，自动按非流式 JSON 模式解析...');
      armIdleTimer();
      const responseData = await response.json();
      disarmIdleTimer();
      rawContent = responseData.choices?.[0]?.message?.content || '';
      reasoningText = responseData.choices?.[0]?.message?.reasoning_content || '';
      finishReason = responseData.choices?.[0]?.finish_reason || '';
      usageInfo = responseData.usage || null;
      if (usageInfo) streamHooks?.onUsage?.(usageInfo);
    }

    onProgress?.('已接收模型返回数据，正在进行格式化解析与结构化校准...');

    if (!rawContent) {
      throw new Error('大模型响应结果中未包含有效文本内容 (choices[0].message.content 为空)');
    }

    if (usageInfo) {
      streamHooks?.onEvent?.(`token 用量: ${JSON.stringify(usageInfo)}`);
    }

    if (finishReason === 'length') {
      streamHooks?.onEvent?.('⚠️ 模型输出因达到 max_tokens 上限被截断：正在尝试抢救已完整输出的部分数据（如前 N 位客户），未输出到的客户会缺失。建议关闭深度思考后重试，或将文书分段提取后合并。');
    }

    // 结构化提取 JSON
    const parsedJson = extractJSONFromLLMOutput(rawContent);
    if (finishReason === 'length') {
      const clientCount = Array.isArray(parsedJson?.batchClients) ? parsedJson.batchClients.length : 0;
      streamHooks?.onEvent?.(`⚠️ 截断抢救完成：本次仅加载 ${clientCount} 位客户，请核对名单完整性后再计算`);
    }
    const { params, extra } = normalizeExtractedParams(parsedJson);

    // 智能兜底：若文档包含扣款回单/流水特征，自动补齐流水抽取
    if ((!params.repayments || params.repayments.length === 0) &&
        (documentText.includes('扣款回单') || documentText.includes('交易流水号') || documentText.includes('归还本金'))) {
      const receiptRes = parseRepaymentReceiptFromText(documentText);
      if (receiptRes.records.length > 0) {
        params.repayments = receiptRes.records.map(r => ({
          ...r,
          selected: dayjs(r.date).isAfter(dayjs(params.baseDate)),
        }));
        extra.repayments = params.repayments;
        extra.receiptMeta = receiptRes.meta;
      }
    }

    // 原始输出附带思考过程，便于法务审计与超时排查
    const fullRawOutput = reasoningText
      ? `════ 【模型思考过程 reasoning_content】 ════\n${reasoningText}\n\n════ 【模型最终输出 content】 ════\n${rawContent}`
      : rawContent;

    return {
      params,
      caseNo: extra.caseNo,
      plaintiff: extra.plaintiff,
      defendant: extra.defendant,
      reasoning: extra.reasoning || '',
      keyPoints: extra.keyPoints,
      rawOutput: fullRawOutput,
      isBatchCase: extra.isBatchCase,
      batchClients: extra.batchClients,
      selectedClientId: extra.selectedClientId,
      receiptMeta: extra.receiptMeta,
      repayments: extra.repayments,
    };
  } catch (error: any) {
    disarmIdleTimer();
    if (error.name === 'AbortError') {
      throw new Error(`大模型数据流空闲超时（连续 ${Math.round(idleMs / 1000)} 秒未收到任何模型数据），请检查网络稳定性或适当调整超时设置。`);
    }
    if (error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) {
      throw new Error(`网络请求失败 (Failed to fetch)：\n请确认 API 地址可连通或本地代理正常。`);
    }
    throw error;
  }
}
