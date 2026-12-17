import React, { useEffect, useState } from 'react';
import { LLMConfig, HeaderItem } from '../services/llmTypes';
import { PrimaryButton } from './glass';
import { GlassSelect } from './GlassSelect';
import { glassAlert, toast } from './feedback';
import { LLM_PRESETS, testLLMConnection, saveLLMConfig, fixIncompleteApiUrl } from '../services/llmService';
// Phosphor 按图标导入（dist/csr/*）：只进用到的图标，且可随懒加载 chunk 拆分
import { X } from '@phosphor-icons/react/dist/csr/X';
import { Key } from '@phosphor-icons/react/dist/csr/Key';
import { Globe } from '@phosphor-icons/react/dist/csr/Globe';
import { Cpu } from '@phosphor-icons/react/dist/csr/Cpu';
import { Sliders } from '@phosphor-icons/react/dist/csr/Sliders';
import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import { Trash as Trash2 } from '@phosphor-icons/react/dist/csr/Trash';
import { CheckCircle as CheckCircle2 } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { WarningCircle as AlertCircle } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { CircleNotch as Loader2 } from '@phosphor-icons/react/dist/csr/CircleNotch';
import { FloppyDisk as Save } from '@phosphor-icons/react/dist/csr/FloppyDisk';
import { Sparkle as Sparkles } from '@phosphor-icons/react/dist/csr/Sparkle';
import { Eye } from '@phosphor-icons/react/dist/csr/Eye';
import { EyeSlash as EyeOff } from '@phosphor-icons/react/dist/csr/EyeSlash';
import { Question as HelpCircle } from '@phosphor-icons/react/dist/csr/Question';
import { HardDrives as Server } from '@phosphor-icons/react/dist/csr/HardDrives';
import { MagicWand as Wand2 } from '@phosphor-icons/react/dist/csr/MagicWand';

interface LLMConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: LLMConfig;
  onSave: (newConfig: LLMConfig) => void;
}

export const LLMConfigModal: React.FC<LLMConfigModalProps> = ({
  isOpen,
  onClose,
  config: initialConfig,
  onSave,
}) => {
  const [config, setConfig] = useState<LLMConfig>({ ...initialConfig });
  const [showApiKey, setShowApiKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);

  // 弹窗打开时锁定页面滚动，避免背景内容跟随滑动（移动端尤为明显）
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  // 快捷应用厂商预设
  const handleSelectPreset = (presetId: string) => {
    const preset = LLM_PRESETS.find(p => p.id === presetId);
    if (!preset) return;

    setConfig(prev => ({
      ...prev,
      providerName: preset.name,
      apiUrl: preset.apiUrl,
      apiVersion: preset.apiVersion,
      model: preset.model,
    }));
    setTestResult(null);
  };

  // 检查 URL 建议
  const urlCheck = fixIncompleteApiUrl(config.apiUrl);

  const applyUrlFix = () => {
    if (urlCheck.hasSuggestion && urlCheck.fixedUrl) {
      setConfig(prev => ({ ...prev, apiUrl: urlCheck.fixedUrl }));
      setTestResult(null);
    }
  };

  // 添加自定义 Header
  const handleAddHeader = () => {
    const newHeader: HeaderItem = { key: '', value: '', enabled: true };
    setConfig(prev => ({
      ...prev,
      customHeaders: [...(prev.customHeaders || []), newHeader],
    }));
  };

  // 更新 Header
  const handleUpdateHeader = (index: number, field: keyof HeaderItem, val: any) => {
    setConfig(prev => {
      const updated = [...(prev.customHeaders || [])];
      updated[index] = { ...updated[index], [field]: val };
      return { ...prev, customHeaders: updated };
    });
  };

  // 删除 Header
  const handleRemoveHeader = (index: number) => {
    setConfig(prev => ({
      ...prev,
      customHeaders: (prev.customHeaders || []).filter((_, i) => i !== index),
    }));
  };

  // 连通性测试
  const handleTestConnection = async () => {
    // 若存在 URL 自动修复，先自动应用
    let currentConfig = { ...config };
    if (urlCheck.hasSuggestion && urlCheck.fixedUrl) {
      currentConfig.apiUrl = urlCheck.fixedUrl;
      setConfig(currentConfig);
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testLLMConnection(currentConfig);
      setTestResult(res);
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.message || '连接测试异常',
      });
    } finally {
      setIsTesting(false);
    }
  };

  // 保存配置
  const handleSave = () => {
    if (!config.apiUrl.trim()) {
      glassAlert('请输入完整的 API 调用地址');
      return;
    }
    if (!config.model.trim()) {
      glassAlert('请输入模型名称');
      return;
    }

    let saveTarget = { ...config };
    if (urlCheck.hasSuggestion && urlCheck.fixedUrl) {
      saveTarget.apiUrl = urlCheck.fixedUrl;
    }

    saveLLMConfig(saveTarget);
    onSave(saveTarget);
    onClose();
    toast.success('模型配置已保存并生效');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
      <div className="relative w-full min-w-0 max-w-[calc(100vw-1rem)] sm:max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] overflow-y-auto lg-modal-panel border border-slate-700/70 rounded-2xl shadow-2xl text-slate-100 flex flex-col">
        
        {/* 标题栏 */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-800 lg-modal-bar sticky top-0 z-10">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="hidden sm:block p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
              <Server className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-2">
                大模型 (LLM) 接口与推理配置
                <span className="hidden sm:inline-block text-xs font-semibold leading-4 px-2.5 py-0.5 rounded-full bg-blue-900/50 text-blue-300 border border-blue-700/50">
                  司法文书专用
                </span>
              </h2>
              <p className="hidden sm:block text-xs text-slate-400">配置您的大模型 API 地址、密钥及调用参数，用于解析裁判文书</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-10 h-10 grid place-items-center text-slate-400 hover:text-white rounded-full hover:bg-slate-800 transition"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* 内容主体 */}
        <div className="p-4 sm:p-6 space-y-5 flex-1 text-sm">
          
          {/* 预设快捷选择 */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
              快捷选择官方/主流模型预设模板
            </label>
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-6 gap-2">
              {LLM_PRESETS.map((preset, idx) => {
                const isSelected = config.apiUrl === preset.apiUrl && config.model === preset.model;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`p-2.5 rounded-xl text-left border transition relative overflow-hidden ${idx < 3 ? 'sm:col-span-2' : 'sm:col-span-3'} ${idx === 4 ? 'min-[420px]:col-span-2' : ''} ${
                      isSelected
                        ? 'bg-blue-600/20 border-blue-500 text-blue-200 shadow-md shadow-blue-500/10'
                        : 'bg-slate-800/60 border-slate-700 hover:border-slate-600 text-slate-300'
                    }`}
                  >
                    <div className="font-semibold text-[13px] leading-5 truncate">{preset.name}</div>
                    <div className="text-[11px] leading-4 text-slate-400 truncate mt-0.5">{preset.model}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 核心必填参数 */}
          <div className="space-y-4 bg-slate-950/40 p-4 rounded-xl border border-slate-800/80">
            
            {/* API 地址 */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-blue-400" />
                  API 调用完整地址 (Full Endpoint URL) <span className="text-red-400">*</span>
                </span>
                <span className="text-[11px] text-slate-400 font-normal">需包含 /chat/completions</span>
              </label>
              <input
                type="url"
                autoComplete="off"
                inputMode="url"
                value={config.apiUrl}
                onChange={e => setConfig({ ...config, apiUrl: e.target.value })}
                placeholder="https://api.deepseek.com/chat/completions"
                className="w-full h-10 px-3.5 bg-slate-900 border border-slate-700 rounded-[10px] text-white font-mono text-xs focus:outline-none focus:border-blue-500"
              />

              {/* 智能 URL 补全提示 */}
              {urlCheck.hasSuggestion && (
                <div className="mt-2 p-2.5 bg-amber-950/40 border border-amber-800/60 rounded-lg flex items-center justify-between gap-2 text-xs text-amber-300">
                  <div className="flex items-center gap-1.5 truncate">
                    <Wand2 className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                    <span className="truncate">建议补全路径：<span className="font-mono text-white">{urlCheck.fixedUrl}</span></span>
                  </div>
                  <button
                    type="button"
                    onClick={applyUrlFix}
                    className="shrink-0 inline-flex items-center h-7 px-2.5 bg-amber-600 hover:bg-amber-500 text-slate-950 font-semibold rounded-lg text-xs transition shadow"
                  >
                    一键更正
                  </button>
                </div>
              )}
            </div>

            {/* 模型名称 */}
            <div>
              <div className="flex flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                  模型名称标识 (Model Identifier) <span className="text-red-400">*</span>
                </label>
                <span className="text-[11px] text-slate-400">支持直接输入任意自定义模型标识</span>
              </div>
              <input
                type="text"
                autoComplete="off"
                value={config.model}
                onChange={e => setConfig({ ...config, model: e.target.value })}
                placeholder="例如 deepseek-flash、qwen-plus、moonshot-v1-32k 等"
                className="w-full h-10 px-3.5 bg-slate-900 border border-slate-700 rounded-[10px] text-white font-mono text-xs focus:outline-none focus:border-blue-500"
              />
              <div className="mt-2 space-y-1.5 text-xs">
                <span className="block text-xs text-slate-400">常用/最新模型快速填充:</span>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                {[
                  'deepseek-flash',
                  'deepseek-reasoner',
                  'qwen-plus',
                  'qwen-max',
                  'moonshot-v1-32k'
                ].map((mName, idx) => (
                  <button
                    key={mName}
                    type="button"
                    onClick={() => setConfig({ ...config, model: mName })}
                    className={`inline-flex items-center justify-center min-w-0 h-7 px-2 rounded-lg font-mono font-medium whitespace-nowrap border transition ${idx < 3 ? 'sm:col-span-2' : 'sm:col-span-3'} ${idx === 4 ? 'col-span-2' : ''} ${
                      config.model === mName
                        ? 'bg-blue-600/30 border-blue-500 text-blue-300'
                        : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {mName}
                  </button>
                ))}
                </div>
              </div>
            </div>

            {/* API Key */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-emerald-400" />
                  API 访问密钥 (API Key / Bearer Token) <span className="text-red-400">*</span>
                </span>
                <span className="text-[11px] text-emerald-400/80">仅保存在当前浏览器本地，不外泄</span>
              </label>
              <div className="relative">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  autoComplete="off"
                  value={config.apiKey}
                  onChange={e => setConfig({ ...config, apiKey: e.target.value })}
                  placeholder="sk-..."
                  className="w-full h-10 pl-3.5 pr-10 bg-slate-900 border border-slate-700 rounded-[10px] text-white font-mono text-xs focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-slate-400 hover:text-slate-200"
                >
                  {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

          </div>

          {/* 高级 API 参数折叠栏 */}
          <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900/50">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-300 hover:bg-slate-800/50 transition"
            >
              <span className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-purple-400" />
                具体 API 接口参数设置 (请求方法、版本、自定义 Headers、超时)
              </span>
              <span className="text-[11px] text-slate-400">
                {showAdvanced ? '收起 ▲' : '展开自定义设置 ▼'}
              </span>
            </button>

            {showAdvanced && (
              <div className="p-4 space-y-4 border-t border-slate-800 bg-slate-950/30 text-xs">
                
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* 请求方法 */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">HTTP 请求方法</label>
                    <GlassSelect
                      ariaLabel="HTTP 请求方法"
                      size="modal"
                      value={config.method}
                      onChange={v => setConfig({ ...config, method: v as 'POST' | 'PUT' })}
                      options={[
                        { value: 'POST', label: 'POST (默认)' },
                        { value: 'PUT', label: 'PUT' },
                      ]}
                    />
                  </div>

                  {/* 接口版本 */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">接口版本 (API Version)</label>
                    <input
                      type="text"
                      autoComplete="off"
                      value={config.apiVersion}
                      onChange={e => setConfig({ ...config, apiVersion: e.target.value })}
                      placeholder="v1"
                      className="w-full h-10 px-3.5 bg-slate-900 border border-slate-700 rounded-[10px] text-white text-xs focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {/* 数据流空闲超时 */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">数据流空闲超时 (秒)</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      autoComplete="off"
                      min={10}
                      max={600}
                      value={Math.round((config.timeoutMs || 90000) / 1000)}
                      onChange={e => setConfig({ ...config, timeoutMs: Math.max(10, Number(e.target.value)) * 1000 })}
                      className="w-full h-10 px-3.5 bg-slate-900 border border-slate-700 rounded-[10px] text-white text-xs focus:outline-none focus:border-blue-500"
                    />
                    <p className="text-[11px] leading-relaxed text-slate-500 mt-1.5">
                      仅在连续 N 秒未收到任何模型数据时才中断；每收到一次数据自动续期。长文书推理可保持 90 秒默认值。
                    </p>
                  </div>
                </div>

                {/* 本地代理转发开关 */}
                <div className="p-3 rounded-lg bg-blue-950/30 border border-blue-800/40 flex items-center justify-between">
                  <div>
                    <div className="text-[13px] leading-5 text-slate-200 font-semibold flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                      本地开发服务器代理转发 (消除浏览器跨域 CORS 拦截)
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      推荐开启。由本地 Node.js 开发服务代发请求，解决部分官方接口在前端浏览器中的 CORS 跨域拦截与网络握手问题。
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer ml-3 shrink-0 py-2.5 -my-2.5">
                    <input
                      type="checkbox"
                      checked={config.useLocalProxy !== false}
                      onChange={e => setConfig({ ...config, useLocalProxy: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="relative w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-5 peer-checked:after:border-white after:content-[''] after:absolute after:top-1 after:left-1 after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>

                {/* 采样温度 */}
                <div>
                  <div className="flex justify-between text-slate-400 mb-1">
                    <span>推理温度 (Temperature)</span>
                    <span className="font-mono text-blue-400">{config.temperature} (法务提取建议 0.0 - 0.2)</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={config.temperature}
                    onChange={e => setConfig({ ...config, temperature: parseFloat(e.target.value) })}
                    className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                </div>

                {/* 深度思考开关 (DeepSeek thinking) */}
                <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[13px] leading-5 text-slate-200 font-semibold flex items-center gap-1.5">
                      深度思考模式 (Thinking)
                      <span className={`text-[10px] leading-[14px] font-semibold px-2 py-0.5 rounded-full border ${config.enableThinking === false ? 'bg-slate-800 text-slate-400 border-slate-700' : 'bg-indigo-950/60 text-indigo-300 border-indigo-700/50'}`}>
                        {config.enableThinking === false ? '已关闭' : '已开启'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                      开启后模型先推理再输出，批量附表提取更准但耗时明显更长；关闭后直接输出 JSON，速度大幅提升。长文书超时可尝试关闭。
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.enableThinking !== false}
                    onClick={() => setConfig({ ...config, enableThinking: config.enableThinking === false })}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] ${config.enableThinking === false ? 'bg-slate-700' : 'bg-blue-600'}`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${config.enableThinking === false ? 'translate-x-1' : 'translate-x-6'}`}
                    />
                  </button>
                </div>

                {/* 自定义 Headers 列表 */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold text-slate-300">自定义 Request Headers</label>
                    <button
                      type="button"
                      onClick={handleAddHeader}
                      className="inline-flex items-center h-7 px-2 -mr-2 rounded-lg text-xs font-medium gap-1 text-blue-400 hover:text-blue-300"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      添加 Header
                    </button>
                  </div>

                  {(!config.customHeaders || config.customHeaders.length === 0) ? (
                    <div className="text-xs text-slate-500 italic py-2">
                      暂无自定义 Header（默认已自动携带 Content-Type 与 Authorization）
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {config.customHeaders.map((item, idx) => (
                        <div key={idx} className="flex flex-wrap items-center gap-2">
                          <input
                            type="checkbox"
                            checked={item.enabled}
                            onChange={e => handleUpdateHeader(idx, 'enabled', e.target.checked)}
                            className="h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-900 text-blue-600"
                          />
                          <input
                            type="text"
                            placeholder="Header Name (例如 X-Custom-Auth)"
                            value={item.key}
                            onChange={e => handleUpdateHeader(idx, 'key', e.target.value)}
                            className="flex-1 min-w-[140px] h-10 px-3.5 bg-slate-900 border border-slate-700 rounded-[10px] text-xs text-white"
                          />
                          <input
                            type="text"
                            placeholder="Header Value"
                            value={item.value}
                            onChange={e => handleUpdateHeader(idx, 'value', e.target.value)}
                            className="flex-1 min-w-[140px] h-10 px-3.5 bg-slate-900 border border-slate-700 rounded-[10px] text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveHeader(idx)}
                            className="text-red-400 hover:text-red-300 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </div>
            )}
          </div>

          {/* 连通性测试结果面板 */}
          {testResult && (
            <div
              className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs leading-relaxed ${
                testResult.success
                  ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                  : 'bg-red-950/40 border-red-800/60 text-red-200'
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 whitespace-pre-wrap font-mono text-xs leading-relaxed">
                {testResult.message}
              </div>
            </div>
          )}

        </div>

        {/* 底部按钮栏 */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-800 lg-modal-bar sticky bottom-0">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={isTesting || !config.apiUrl.trim()}
            className="flex items-center justify-center gap-2 w-full sm:w-auto h-10 px-5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 rounded-full text-sm font-medium transition border border-slate-700"
          >
            {isTesting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                正在连通测试...
              </>
            ) : (
              <>
                <Server className="w-4 h-4 text-blue-400" />
                测试 API 连通性
              </>
            )}
          </button>

          <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none inline-flex items-center justify-center h-10 px-5 rounded-full border border-slate-700/60 bg-slate-800/60 hover:bg-slate-700/80 text-slate-300 hover:text-white text-sm font-medium transition"
            >
              取消
            </button>
            <PrimaryButton type="button" onClick={handleSave} className="flex-1 sm:flex-none font-semibold">
              <Save className="w-4 h-4" />
              保存并生效
            </PrimaryButton>
          </div>
        </div>

      </div>
    </div>
  );
};
