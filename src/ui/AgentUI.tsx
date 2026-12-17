import React, { useState, useRef, useEffect } from 'react';
import { InterestCalculator, roundToFen, calculatePerAgreement, normalizeAgreementNo } from '../core/calculator';
import { CalculationParams, CalculationResult, RepaymentRecord, RepaymentReceiptMeta } from '../core/types';
import { RATE_HISTORY } from '../core/rates';
import { cleanDocumentText } from '../parser/textCleaner';
// LLM 配置弹窗懒加载：打开时才下载，不进首屏
const LLMConfigModal = React.lazy(() =>
  import('./LLMConfigModal').then((m) => ({ default: m.LLMConfigModal })),
);
import { Panel, PrimaryButton } from './glass';
import { ThemeToggle } from './theme';
import { GlassDatePicker } from './GlassDatePicker';
import { GlassSelect } from './GlassSelect';
import { glassAlert } from './feedback';
import { GlassInput } from '../components/liquid-glass';
import { LLMConfig, ParsedAnalysisResult, BatchCaseClient } from '../services/llmTypes';
import { loadLLMConfig, analyzeJudgmentWithLLM } from '../services/llmService';
import { parseRepaymentReceiptFromText, SAMPLE_REPAYMENT_RECEIPT, normalizeDate } from '../parser/repaymentReceiptParser';
import { desensitizeText, desensitizeReceiptMeta } from '../parser/desensitize';
import dayjs from 'dayjs';
// Phosphor 按图标导入（dist/csr/*）：只进用到的图标，且可随懒加载 chunk 拆分
import { FileArrowUp as FileUp } from '@phosphor-icons/react/dist/csr/FileArrowUp';
import { CircleNotch as Loader2 } from '@phosphor-icons/react/dist/csr/CircleNotch';
import { CheckCircle as CheckCircle2 } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { DownloadSimple as Download } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { Sparkle as Sparkles } from '@phosphor-icons/react/dist/csr/Sparkle';
import { Scales as Scale } from '@phosphor-icons/react/dist/csr/Scales';
import { Flask } from '@phosphor-icons/react/dist/csr/Flask';
import { Printer } from '@phosphor-icons/react/dist/csr/Printer';
import { ShieldCheck } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { TrendUp as TrendingUp } from '@phosphor-icons/react/dist/csr/TrendUp';
import { Calendar } from '@phosphor-icons/react/dist/csr/Calendar';
import { CurrencyDollar as DollarSign } from '@phosphor-icons/react/dist/csr/CurrencyDollar';
import { WarningCircle as AlertCircle } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Question as HelpCircle } from '@phosphor-icons/react/dist/csr/Question';
import { Clock } from '@phosphor-icons/react/dist/csr/Clock';
import { ArrowRight } from '@phosphor-icons/react/dist/csr/ArrowRight';
import { ArrowCircleDown as ArrowDownCircle } from '@phosphor-icons/react/dist/csr/ArrowCircleDown';
import { Database } from '@phosphor-icons/react/dist/csr/Database';
import { SlidersHorizontal as Settings2 } from '@phosphor-icons/react/dist/csr/SlidersHorizontal';
import { Key as KeyRound } from '@phosphor-icons/react/dist/csr/Key';
import { Code as Code2 } from '@phosphor-icons/react/dist/csr/Code';
import { CaretDown as ChevronDown } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretUp as ChevronUp } from '@phosphor-icons/react/dist/csr/CaretUp';
import { ArrowsClockwise as RefreshCw } from '@phosphor-icons/react/dist/csr/ArrowsClockwise';
import { Info } from '@phosphor-icons/react/dist/csr/Info';
import { Users } from '@phosphor-icons/react/dist/csr/Users';
import { UserCheck } from '@phosphor-icons/react/dist/csr/UserCheck';
import { MagnifyingGlass as Search } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Buildings as Building2 } from '@phosphor-icons/react/dist/csr/Buildings';
import { Receipt } from '@phosphor-icons/react/dist/csr/Receipt';
import { CheckSquare } from '@phosphor-icons/react/dist/csr/CheckSquare';
import { Square } from '@phosphor-icons/react/dist/csr/Square';
import { Funnel as Filter } from '@phosphor-icons/react/dist/csr/Funnel';
import { Trash as Trash2 } from '@phosphor-icons/react/dist/csr/Trash';
import { PlusCircle } from '@phosphor-icons/react/dist/csr/PlusCircle';
import { SignOut as LogOut } from '@phosphor-icons/react/dist/csr/SignOut';
import { X } from '@phosphor-icons/react/dist/csr/X';

const SAMPLE_JUDGMENT = `【民事判决书摘录（广东省高级人民法院典型金融借贷案例）】
案号：（2023）粤民终1268号
原告：某某商业银行股份有限公司广州分行
被告：某某现代供应链管理有限公司、赵某某、钱某某

【法院查明事实】：
原告与被告于2020年6月15日签署编号为《GR-2020-0615》的《流动资金借款合同》，约定借款本金为人民币2,000,000.00元整。借款利率采用浮动利率定价方式，以借款发放日前一工作日全国银行间同业拆借中心公布的5年期以上LPR为定价基准，加60个基点（BP）执行（即按 LPR + 0.60% 计息）。
借款人违约逾期的，贷款人有权对逾期本金自逾期之日起按借款合同约定利率加收50%计收罚息（即执行罚息倍数1.5倍）；对借款人未按时支付的正常利息及罚息，按前述执行罚息利率按月计收复利。
合同履行中，借款人发生重大违约，原告依约宣布贷款提前到期。截至2023年1月1日（债权确认基准日），被告尚欠原告本金人民币2,000,000.00元，欠付正常利息56,000.00元，逾期罚息及复利8,200.00元。

【裁判主文如下】：
一、被告某某现代供应链管理有限公司于本判决生效之日起十日内向原告偿还借款本金2,000,000.00元，并支付截至2023年1月1日的欠息56,000.00元、罚复利8,200.00元；
二、被告某某现代供应链管理有限公司自2023年1月2日起至实际清偿之日止，以本金2,000,000.00元为基数，按全国银行间同业拆借中心公布的5年期以上LPR加60个基点上浮50%计算逾期罚息；并以未付正常利息与未付罚息为基数，按前述罚息利率计付复利；
三、如果未按本判决指定的期间履行给付金钱义务，应当依照《中华人民共和国民事诉讼法》第二百六十四条之规定，加倍支付迟延履行期间的债务利息（日万分之一点七五）；
四、被告赵某某、钱某某对上述债务承担连带清偿责任。`;

const SAMPLE_BATCH_JUDGMENT = `【民事判决书摘录（深圳市福田区人民法院金融借款批量诉讼系列案）】
案号：（2022）粤0304民初21154号等系列案
原告：某某消费金融股份有限公司
被告：谢某、高某、张某、钟某、朱某、贺某等借款人

【裁判查明与认定事实】：
原告某某消费金融公司与各被告在线分别签署《个人消费贷款授信合同》，约定贷款利率按借款发放日全国银行间同业拆借中心公布的1年期LPR执行并加收相应基点。借款人违约逾期的，自违约之日起按原借款执行利率的1.5倍加计逾期罚息；未按时支付的正常利息及罚息按前述罚息利率计收复利。
原告向本院提起批量给付之诉。经本院审理查明各被告截至指定截息日的尚欠借款本金及利息罚息明细，并制定《附表一 原告诉讼请求附表》。

附表一 原告诉讼请求附表 金额单位：元
| 序号 | 案号 | 被告 | 性别 | 民族 | 身份证号码 | 身份证地址 | 本金余额 | 利息 | 罚息 | 复利 | 截息日期 | 案件受理费 | 保全费 |
| 1 | (2022)粤0304民初21154号 | 谢某 | 男 | 汉族 | 4****************8 | 广东省高州市××镇××村××号 | 104869.00 | 0 | 17531.75 | 1379.15 | 2020-11-2 | 2775.60 | 1138.89 |
| 2 | (2022)粤0304民初21157号 | 高某 | 男 | 汉族 | 4****************7 | 广东省深圳市福田区××小区××栋 | 300000.00 | 20338.27 | 28798.00 | 3976.47 | 2020-11-2 | 6596.70 | / |
| 3 | (2022)粤0304民初21158号 | 张某 | 男 | 汉族 | 4****************5 | 湖北省随县××镇××组 | 68100.00 | 2264.29 | 5738.70 | 447.81 | 2020-11-2 | 1713.78 | 785.50 |
| 4 | (2022)粤0304民初21160号 | 钟某 | 男 | 汉族 | 4****************4 | 广东省五华县××镇××村 | 62300.00 | 4169.07 | 8020.02 | 1164.18 | 2020-11-2 | 1691.34 | / |
| 5 | (2022)粤0304民初21164号 | 朱某 | 男 | 汉族 | 4****************8 | 广东省深圳市罗湖区××路××号 | 130315.08 | 0 | 14931.64 | 817.01 | 2021-2-4 | 3221.28 | 1250.31 |
| 6 | (2022)粤0304民初21165号 | 贺某 | 男 | 汉族 | 4****************6 | 河南省信阳市浉河区××乡××路××号 | 227800.00 | 6195.16 | 13357.46 | 783.81 | 2020-11-2 | 5022.04 | / |

【判决主文】：
一、各被告应于本判决生效之日起十日内向原告偿还附表一所列尚欠借款本金，并支付截至附表所列截息日期的利息、罚息及复利；
二、各被告自附表所列截息日期次日起至实际清偿之日止，以本金余额为基数，按同期全国银行间同业拆借中心公布的1年期LPR加60个基点上浮50%计算逾期罚息，并按上述罚息利率计付复利；
三、依照《中华人民共和国民事诉讼法》第二百六十四条之规定，加倍支付迟延履行期间的债务利息（日万分之一点七五）；
四、各被告承担附表一所列诉讼费与保全费。`;

export const SAMPLE_BATCH_CLIENTS: BatchCaseClient[] = [
  {
    id: '1',
    caseNo: '(2023)粤0304民初16637号',
    defendant: '秦某',
    gender: '女',
    nation: '汉族',
    idCard: '3****************2',
    idAddress: '广东省深圳市××区（已脱敏）',
    principal: 147321.69,
    baseInterest: 0,
    basePenalty: 51301.75,
    baseCompound: 0,
    cutoffDate: '2023-06-20',
    executionDueDate: '2024-03-28',
    rateMode: 'FIXED',
    annualRate: 7.18,
    fixedRate: 7.18,
    penaltyMultiple: 1.5,
    penaltyRate: 10.77,
    dayCountConvention: '30_360',
    litigationFee: 3529.56,
    preservationFee: 1327.38,
    notes: '对应图一律师计算明细表标准案件：合同执行年利率7.18%，罚息利率10.77%，30/360计息规则',
  },
  {
    id: '2',
    caseNo: '(2022)粤0304民初21154号',
    defendant: '谢某',
    gender: '男',
    nation: '汉族',
    idCard: '4****************8',
    idAddress: '广东省高州市××镇××村××号',
    principal: 104869.00,
    baseInterest: 0,
    basePenalty: 17531.75,
    baseCompound: 1379.15,
    cutoffDate: '2020-11-02',
    rateMode: 'LPR',
    lprTerm: '1Y',
    lprBp: 60,
    penaltyMultiple: 1.5,
    litigationFee: 2775.60,
    preservationFee: 1138.89,
    notes: '1年期LPR+60BP浮动调息，上浮50%',
  },
  {
    id: '3',
    caseNo: '(2022)粤0304民初21157号',
    defendant: '高某',
    gender: '男',
    nation: '汉族',
    idCard: '4****************7',
    idAddress: '广东省深圳市福田区××小区××栋',
    principal: 300000.00,
    baseInterest: 20338.27,
    basePenalty: 28798.00,
    baseCompound: 3976.47,
    cutoffDate: '2020-11-02',
    rateMode: 'FIXED',
    annualRate: 8.50,
    fixedRate: 8.50,
    penaltyMultiple: 1.5,
    penaltyRate: 12.75,
    litigationFee: 6596.70,
    preservationFee: 0,
    notes: '合同固定年利率8.50%，罚息12.75%',
  },
  {
    id: '4',
    caseNo: '(2022)粤0304民初21158号',
    defendant: '张某',
    gender: '男',
    nation: '汉族',
    idCard: '4****************5',
    idAddress: '湖北省随县××镇××组',
    principal: 68100.00,
    baseInterest: 2264.29,
    basePenalty: 5738.70,
    baseCompound: 447.81,
    cutoffDate: '2020-11-02',
    rateMode: 'FIXED',
    annualRate: 6.80,
    fixedRate: 6.80,
    penaltyMultiple: 1.3,
    penaltyRate: 8.84,
    litigationFee: 1713.78,
    preservationFee: 785.50,
    notes: '固定年利率6.80%，罚息上浮30%',
  },
  {
    id: '5',
    caseNo: '(2022)粤0304民初21160号',
    defendant: '钟某',
    gender: '男',
    nation: '汉族',
    idCard: '4****************4',
    idAddress: '广东省五华县××镇××村',
    principal: 62300.00,
    baseInterest: 4169.07,
    basePenalty: 8020.02,
    baseCompound: 1164.18,
    cutoffDate: '2020-11-02',
    rateMode: 'LPR',
    lprTerm: '5Y',
    lprBp: 50,
    penaltyMultiple: 1.5,
    litigationFee: 1691.34,
    preservationFee: 0,
    notes: '5年期以上LPR+50BP，上浮50%',
  },
  {
    id: '6',
    caseNo: '(2022)粤0304民初21164号',
    defendant: '朱某',
    gender: '男',
    nation: '汉族',
    idCard: '4****************8',
    idAddress: '广东省深圳市罗湖区××路××号',
    principal: 130315.08,
    baseInterest: 0,
    basePenalty: 14931.64,
    baseCompound: 817.01,
    cutoffDate: '2021-02-04',
    rateMode: 'FIXED',
    annualRate: 9.60,
    fixedRate: 9.60,
    penaltyMultiple: 1.5,
    penaltyRate: 14.40,
    litigationFee: 3221.28,
    preservationFee: 1250.31,
    notes: '固定年利率9.60%，罚息14.40%',
  },
  {
    id: '7',
    caseNo: '(2022)粤0304民初21159号',
    defendant: '贺某',
    gender: '男',
    nation: '汉族',
    idCard: '4****************9',
    idAddress: '湖北省襄阳市襄州区××镇××组',
    principal: 200000.00,
    baseInterest: 0,
    basePenalty: 13357.46,
    baseCompound: 783.81,
    cutoffDate: '2020-11-02',
    rateMode: 'LPR',
    lprTerm: '1Y',
    lprBp: 90,
    penaltyMultiple: 1.5,
    litigationFee: 5022.04,
    preservationFee: 0,
    notes: '1年期LPR+90BP，上浮50%',
  },
  {
    id: '8',
    caseNo: '(2023)粤0304民初88001号',
    defendant: '戴某',
    gender: '男',
    nation: '汉族',
    idCard: '4****************1',
    idAddress: '广东省东莞市××镇××路××号（已脱敏）',
    principal: 111022.17,
    baseInterest: 1126.50,
    basePenalty: 11747.60,
    baseCompound: 144.65,
    cutoffDate: '2023-03-20',
    rateMode: 'FIXED',
    annualRate: 6.09,
    fixedRate: 6.09,
    penaltyMultiple: 1.5,
    penaltyRate: 9.135,
    litigationFee: 1346.81,
    preservationFee: 0,
    notes: '多协议号客户：同一被告名下 4 笔贷款协议，附表分项列示，需分协议独立计息后汇总',
    loans: [
      {
        agreementNo: '811032383950002',
        principal: 53216.53,
        baseInterest: 612.38,
        basePenalty: 5871.14,
        baseCompound: 71.29,
        annualRate: 6.09,
        penaltyRate: 9.135,
        loanStartDate: '2020-06-21',
        loanDueDate: '2023-06-21',
        cutoffDate: '2023-03-20',
      },
      {
        agreementNo: '811032383950003',
        principal: 24891.42,
        baseInterest: 187.55,
        basePenalty: 2103.77,
        baseCompound: 25.66,
        annualRate: 6.09,
        penaltyRate: 9.135,
        loanStartDate: '2020-08-15',
        loanDueDate: '2023-08-15',
        cutoffDate: '2023-03-20',
      },
      {
        agreementNo: '811032383950004',
        principal: 18914.22,
        baseInterest: 154.09,
        basePenalty: 1836.02,
        baseCompound: 22.41,
        annualRate: 6.09,
        penaltyRate: 9.135,
        loanStartDate: '2020-09-30',
        loanDueDate: '2023-09-30',
        cutoffDate: '2023-03-20',
      },
      {
        agreementNo: '811032383950005',
        principal: 14000.00,
        baseInterest: 172.48,
        basePenalty: 1936.67,
        baseCompound: 25.29,
        annualRate: 6.09,
        penaltyRate: 9.135,
        loanStartDate: '2020-11-11',
        loanDueDate: '2023-11-11',
        cutoffDate: '2023-03-20',
      },
    ],
  },
];

/**
 * 统一金额格式化：严格精确到分位（保留且仅保留2位小数，千分位，绝无3位小数）
 */
export const formatMoney = (val?: number | null): string => {
  if (val === undefined || val === null || isNaN(Number(val))) return '0.00';
  const num = roundToFen(Number(val));
  return num.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

export interface AgentUIProps {
  /** 当前登录用户名（用于顶栏展示） */
  sessionUsername?: string;
  /** 退出登录回调 */
  onLogout?: () => void;
}

export const AgentUI: React.FC<AgentUIProps> = ({ sessionUsername, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'agent' | 'rates' | 'guide'>('agent');
  const [aboutOpen, setAboutOpen] = useState(false);
  const aboutRef = useRef<HTMLDivElement>(null);
  const aboutBtnRef = useRef<HTMLButtonElement>(null);
  // 「关于」菜单：点击外部 / Esc 关闭（Esc 后焦点回按钮）
  useEffect(() => {
    if (!aboutOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (aboutRef.current && !aboutRef.current.contains(e.target as Node)) setAboutOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setAboutOpen(false); aboutBtnRef.current?.focus(); }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [aboutOpen]);
  const [inputText, setInputText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parseProgressText, setParseProgressText] = useState<string>('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [extractStats, setExtractStats] = useState<{ pages: number; chars: number; filtered: number; masked: number } | null>(null);
  // 客户筛选：多人判决书时仅提取指定客户数据，节省 token
  const [clientFilter, setClientFilter] = useState('');
  const [scannedWarning, setScannedWarning] = useState(false);
  
  // 大模型与解析状态
  const [llmConfig, setLlmConfig] = useState<LLMConfig>(loadLLMConfig);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<ParsedAnalysisResult | null>(null);
  const [showRawOutput, setShowRawOutput] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // 模型 API 原始输出悬浮窗（实时流日志，用于观察运行状态与排查超时）
  const [showApiPanel, setShowApiPanel] = useState(false);
  const [apiLog, setApiLog] = useState('');
  const [apiRunning, setApiRunning] = useState(false);
  const [apiStartedAt, setApiStartedAt] = useState(0);
  const [apiNow, setApiNow] = useState(0);
  const apiStartedAtRef = useRef(0);
  const [apiStats, setApiStats] = useState({ reasoning: 0, content: 0 });
  const [apiUsage, setApiUsage] = useState('');
  const apiLogRef = useRef('');
  const apiStatsRef = useRef({ reasoning: 0, content: 0 });
  const apiFlushTimerRef = useRef<number | null>(null);
  const apiSectionFlagsRef = useRef({ reasoning: false, content: false });
  const apiPanelScrollRef = useRef<HTMLPreElement | null>(null);

  // 追加原始日志（120ms 节流批量刷新，避免高频 setState 卡顿）
  const pushApiLog = (text: string) => {
    apiLogRef.current += text;
    if (apiFlushTimerRef.current === null) {
      apiFlushTimerRef.current = window.setTimeout(() => {
        apiFlushTimerRef.current = null;
        setApiLog(apiLogRef.current);
        setApiStats({ ...apiStatsRef.current });
      }, 120);
    }
  };
  const appendApiEvent = (text: string) => {
    pushApiLog(`\n[${dayjs().format('HH:mm:ss')}] ${text}\n`);
  };

  // 日志更新后自动滚动到底部
  useEffect(() => {
    if (apiPanelScrollRef.current) {
      apiPanelScrollRef.current.scrollTop = apiPanelScrollRef.current.scrollHeight;
    }
  }, [apiLog]);

  // 运行期间每 500ms 刷新一次计时
  useEffect(() => {
    if (!apiRunning) return;
    const timer = window.setInterval(() => setApiNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [apiRunning]);

  // 批量案件多客户选择与检索状态
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [clientSearchKeyword, setClientSearchKeyword] = useState<string>('');

  // 银行扣款明细 / 还款流水状态 (支持多笔勾选参与算息；多协议案件支持多份回单按协议号分账)
  const [repayments, setRepayments] = useState<RepaymentRecord[]>([]);
  const [receiptMetas, setReceiptMetas] = useState<RepaymentReceiptMeta[]>([]);
  const [isRepaymentSectionOpen, setIsRepaymentSectionOpen] = useState<boolean>(true);
  const repaymentFileInputRef = useRef<HTMLInputElement>(null);

  // 计算引擎状态
  const [result, setResult] = useState<CalculationResult | null>(null);
  const [params, setParams] = useState<CalculationParams | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 客户列表实时过滤
  const filteredClients = (analysisResult?.batchClients || []).filter(c => {
    if (!clientSearchKeyword.trim()) return true;
    const kw = clientSearchKeyword.trim().toLowerCase();
    return (
      c.defendant?.toLowerCase().includes(kw) ||
      c.caseNo?.toLowerCase().includes(kw) ||
      c.idCard?.toLowerCase().includes(kw) ||
      c.id === kw
    );
  });

  // 获取当前选中客户名下的分协议号贷款明细（≥2 个协议号时启用分协议独立计算）
  const getSelectedClientLoans = () => {
    const clientId = analysisResult?.selectedClientId || selectedClientId;
    const client = analysisResult?.batchClients?.find(c => c.id === clientId);
    return (client?.loans || []).filter(l => !!l.agreementNo);
  };

  // 核心计算分发：多协议客户按协议号分账独立计息后汇总；单协议客户走整体测算
  // overrideClient 用于切换客户/初次解析场景，避免读到尚未更新的选中态
  const runCalculation = (
    targetParams: CalculationParams,
    targetRepayments: RepaymentRecord[],
    overrideClient?: BatchCaseClient | null
  ) => {
    const loans = overrideClient !== undefined
      ? (overrideClient?.loans || []).filter(l => !!l.agreementNo)
      : getSelectedClientLoans();
    const finalParams: CalculationParams = {
      ...targetParams,
      repayments: targetRepayments,
    };
    setParams(finalParams);
    try {
      if (loans.length >= 2) {
        const { merged } = calculatePerAgreement(
          finalParams,
          loans.map(l => ({
            agreementNo: l.agreementNo,
            principal: l.principal,
            baseInterest: l.baseInterest,
            basePenalty: (l.basePenalty || 0) + (l.baseCompound || 0),
            annualRate: l.annualRate,
            penaltyRate: l.penaltyRate,
            cutoffDate: l.cutoffDate,
          })),
          targetRepayments
        );
        setResult(merged);
        return;
      }
      const calculator = new InterestCalculator();
      setResult(calculator.calculate(finalParams));
    } catch (err) {
      console.error('利息计算执行异常:', err);
    }
  };

  // 触发核心热重算
  const triggerRecalculate = (targetParams: CalculationParams, targetRepayments?: RepaymentRecord[]) => {
    const activeRepayments = targetRepayments !== undefined ? targetRepayments : repayments;
    runCalculation(targetParams, activeRepayments);
  };

  // 批量上传银行扣款明细 / 还款回单 PDF（多协议号案件每个协议号一份回单，逐份解析后按协议号合并）
  const handleRepaymentPdfUpload = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(Boolean);
    if (files.length === 0) return;
    const invalid = files.find(f => !f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf');
    if (invalid) {
      glassAlert('请上传 PDF 格式的银行扣款回单或还款流水清单');
      return;
    }
    setIsUploading(true);
    setParseProgressText(`正在解析 ${files.length} 份扣款回单 PDF...`);
    try {
      const mergedNewRecords: RepaymentRecord[] = [];
      const newMetas: RepaymentReceiptMeta[] = [];
      const failedFiles: string[] = [];
      let lastMeta: RepaymentReceiptMeta = {};
      let totalRepaidSum = 0;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setParseProgressText(`正在解析第 ${i + 1}/${files.length} 份回单：${file.name}`);
        try {
          const { extractTextFromPDF } = await import('../parser/pdfUtil');
          const extractRes = await extractTextFromPDF(file);
          const parsedReceipt = parseRepaymentReceiptFromText(desensitizeText(extractRes.text).text);
          if (parsedReceipt.records.length === 0) {
            failedFiles.push(file.name);
            continue;
          }

          // 回单 meta 中的借款人姓名/证件号强制脱敏
          const safeMeta = desensitizeReceiptMeta(parsedReceipt.meta);
          lastMeta = safeMeta;
          totalRepaidSum += parsedReceipt.totalRepaidSum;
          newMetas.push(safeMeta);

          // 回单级协议号（借据号归一化）；流水级 agreementNo 缺失时回退使用回单级
          const receiptAgreementNo = safeMeta.agreementNo
            || (safeMeta.loanReceiptNo ? normalizeAgreementNo(safeMeta.loanReceiptNo) : undefined);
          parsedReceipt.records.forEach((r, ri) => {
            const rawAgreement = r.agreementNo || receiptAgreementNo || '';
            mergedNewRecords.push({
              ...r,
              id: `${Date.now()}-${i}-${ri}`,
              agreementNo: rawAgreement ? normalizeAgreementNo(rawAgreement) : undefined,
              selected: true,
            });
          });
        } catch (fileErr: any) {
          console.error(`回单 ${file.name} 解析失败:`, fileErr);
          failedFiles.push(file.name);
        }
      }

      if (mergedNewRecords.length === 0) {
        glassAlert(failedFiles.length > 0
          ? `以下回单未探测到格式化扣款明细流水，请核对是否为包含流水号与扣款金额的回单：\n${failedFiles.join('\n')}`
          : '未在上传的 PDF 中探测到格式化扣款明细流水，请核对是否为包含流水号与扣款金额的回单');
        return;
      }

      const baseDate = params?.baseDate || lastMeta.loanDueDate || '2019-12-10';
      const initializedRecords = mergedNewRecords.map(r => ({
        ...r,
        selected: dayjs(r.date).isAfter(dayjs(baseDate)),
      }));

      // 多份回单按协议号合并：同一协议号重复上传时，以最新回单流水覆盖旧记录
      const newAgreements = new Set(
        initializedRecords.map(r => r.agreementNo).filter((v): v is string => !!v)
      );
      const finalRepayments = [
        ...repayments.filter(r => !(r.agreementNo && newAgreements.has(r.agreementNo))),
        ...initializedRecords,
      ];
      setRepayments(finalRepayments);
      setReceiptMetas(prev => [...prev, ...newMetas]);

      const currentParams: CalculationParams = params || {
        baseDate,
        endDate: dayjs().format('YYYY-MM-DD'),
        principal: lastMeta.loanAmount || 258700,
        baseInterest: 0,
        basePenalty: 0,
        rateMode: 'LPR',
        lprTerm: '1Y',
        lprBp: 0,
        lprFloatRatio: 0,
        penaltyMultiple: 1.5,
        compoundMode: 'INT_ONLY',
        delayInterestEnabled: true,
        deductionStrategy: 'LEGAL_EXPENSE_FIRST',
        litigationFee: 0,
        preservationFee: 0,
      };

      if (!analysisResult) {
        setAnalysisResult({
          params: currentParams,
          caseNo: lastMeta.loanReceiptNo ? `借据:${lastMeta.loanReceiptNo}` : '银行扣款回单测算',
          plaintiff: lastMeta.loanOrg || '深圳高新区支行',
          defendant: lastMeta.borrowerName || '借款人',
          reasoning: `【银行扣款流水已提取】：共导入 ${files.length} 份扣款回单、${initializedRecords.length} 笔流水，累计还款 ￥${formatMoney(totalRepaidSum)} 元${newAgreements.size > 1 ? `，覆盖 ${newAgreements.size} 个贷款协议号，已启用分协议号独立计息与分账冲抵` : ''}。系统已自动按基准日（${baseDate}）智能匹配判决后生效抵扣流水，并切入分段利息冲减模型。`,
          keyPoints: [
            `成功提取贷款借据：${lastMeta.loanReceiptNo || '未指定'}，借款金额 ￥${formatMoney(lastMeta.loanAmount)}`,
            `共解析出 ${initializedRecords.length} 笔流水${newAgreements.size > 1 ? `，覆盖 ${newAgreements.size} 个协议号（每个协议号独立计息后再汇总）` : ''}，基准日后还款将自动冲减计息本金`,
            '支持在还款明细表中自由勾选或排除任一还款项进行敏感性测算'
          ],
          repayments: finalRepayments,
        });
      }

      triggerRecalculate(currentParams, finalRepayments);
    } catch (err: any) {
      console.error('扣款回单解析失败:', err);
      glassAlert(`扣款回单解析失败: ${err.message || '文件格式异常'}`);
    } finally {
      setIsUploading(false);
      setParseProgressText('');
    }
  };

  // 载入扣款回单样例（对应深圳高新区支行 秦某 258,700 元贷款扣款回单与司法裁判标准，已脱敏）
  const handleLoadSampleReceipt = () => {
    setReceiptMetas([SAMPLE_REPAYMENT_RECEIPT.meta]);
    const baseDate = '2019-12-10';
    const sampleRecords = SAMPLE_REPAYMENT_RECEIPT.records.map(r => ({
      ...r,
      selected: dayjs(r.date).isAfter(dayjs(baseDate)),
    }));
    setRepayments(sampleRecords);

    const currentParams: CalculationParams = {
      baseDate: '2019-12-10',
      endDate: '2026-09-11',
      principal: 258700.00,
      baseInterest: 0,
      basePenalty: 0,
      rateMode: 'FIXED',
      fixedRate: 7.18,
      penaltyMultiple: 1.5,
      compoundMode: 'NONE',
      delayInterestEnabled: true,
      executionDueDate: '2024-03-28',
      dayCountConvention: '30_360',
      deductionStrategy: 'COMMERCIAL_PRINCIPAL_FIRST',
      litigationFee: 3529.56,
      preservationFee: 1327.38,
      lprTerm: '1Y',
      lprBp: 0,
      lprFloatRatio: 0,
    };

    setAnalysisResult({
      params: currentParams,
      caseNo: '(2023)粤0304民初16637号 (借据: 811032260373)',
      plaintiff: '某某商业银行股份有限公司深圳高新区支行',
      defendant: '秦某',
      reasoning: '【司法判决与扣款回单全流程对账】：案号(2023)粤0304民初16637号，贷款到期日 2019-12-10，本金 258,700 元，合同执行年利率 7.18%，罚息利率 10.77%（上浮50%），计息规则严格采用 30/360（每月按30天/年360天，DAYS360）。到期后发生 9 笔还本流水，2023-06-20 判决查明本金为 147,321.69 元、暂计罚息 51,301.75 元；本金于 2025-05-22 全部还清（本金清零熔断停止计提加倍迟延履行金）。迟延金从 2024-03-28 计至 2025-05-22 共 415 天。',
      keyPoints: [
        '合同执行年利率固定 7.18%，逾期罚息按上浮50%为 10.77%，计息基准采用 30/360',
        '判决确认案件受理费 ￥3,529.56、保全费 ￥1,327.38 并入执行标的池',
        '依据法释〔2014〕8号第一条，加倍迟延金自 2024-03-28 计至 2025-05-22 本金清偿日熔断终止',
        '扣除银行已扣罚息 ￥15,150.82 后，最终净债权本息与费用合计 ￥89,239.04'
      ],
      repayments: sampleRecords,
      receiptMeta: SAMPLE_REPAYMENT_RECEIPT.meta,
    });

    triggerRecalculate(currentParams, sampleRecords);
  };

  // 单笔还款切换勾选
  const handleToggleRepayment = (id: string) => {
    const updated = repayments.map(r => r.id === id ? { ...r, selected: !r.selected } : r);
    setRepayments(updated);
    if (params) {
      triggerRecalculate(params, updated);
    }
  };

  // 批量全选 / 全不选还款
  const handleSelectAllRepayments = (selected: boolean) => {
    const updated = repayments.map(r => ({ ...r, selected }));
    setRepayments(updated);
    if (params) {
      triggerRecalculate(params, updated);
    }
  };

  // 仅选基准日后的还款
  const handleSelectAfterBaseDate = () => {
    const baseDate = params?.baseDate || '2019-12-10';
    const updated = repayments.map(r => ({
      ...r,
      selected: dayjs(r.date).isAfter(dayjs(baseDate)),
    }));
    setRepayments(updated);
    if (params) {
      triggerRecalculate(params, updated);
    }
  };

  // 清空扣款流水
  const handleClearRepayments = () => {
    setRepayments([]);
    setReceiptMetas([]);
    if (params) {
      triggerRecalculate(params, []);
    }
  };

  // 初始化加载配置
  useEffect(() => {
    setLlmConfig(loadLLMConfig());
  }, []);

  // 文件拖拽与上传，调用增强型 PDF 提取与清洗模块
  const handleFileUpload = async (file: File) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      glassAlert('请上传 PDF 格式的裁判文书或合同文本');
      return;
    }

    setIsUploading(true);
    setUploadedFileName(file.name);
    setScannedWarning(false);
    setErrorMessage(null);

    try {
      const { extractTextFromPDF } = await import('../parser/pdfUtil');
      const extractRes = await extractTextFromPDF(file, {
        onProgress: (cur, total) => {
          setParseProgressText(`正在提取 PDF 文本：第 ${cur} / ${total} 页...`);
        },
      });

      // 敏感信息强制脱敏：身份证号/手机号/账号/姓名，展示与后续送审均为脱敏文本
      const des = desensitizeText(extractRes.text);
      if (des.count > 0) {
        setParseProgressText(`已自动脱敏 ${des.count} 处客户敏感信息...`);
      }

      setInputText(des.text);
      setExtractStats({
        pages: extractRes.totalPages,
        chars: extractRes.cleanResult.cleanedLength,
        filtered: extractRes.cleanResult.filteredLinesCount,
        masked: des.count,
      });

      // 智能探测是否同时包含银行贷款扣款明细回单（基于脱敏后文本解析）
      if (des.text.includes('个人贷款扣款回单') || des.text.includes('交易流水号') || des.text.includes('归还本金')) {
        const parsedReceipt = parseRepaymentReceiptFromText(des.text);
        if (parsedReceipt.records.length > 0) {
          setReceiptMetas([desensitizeReceiptMeta(parsedReceipt.meta)]);
          const baseDate = params?.baseDate || parsedReceipt.meta.loanDueDate || '2019-12-10';
          const recs = parsedReceipt.records.map(r => ({
            ...r,
            selected: dayjs(r.date).isAfter(dayjs(baseDate)),
          }));
          setRepayments(recs);
        }
      }

      if (extractRes.isScannedWarning) {
        setScannedWarning(true);
      }
    } catch (error: any) {
      console.error('PDF 解析失败:', error);
      setErrorMessage(`PDF 解析异常：${error.message || '文件读取错误'}`);
    } finally {
      setIsUploading(false);
      setParseProgressText('');
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const loadSample = () => {
    setUploadedFileName('粤民终1268号民事判决书_单一案件样本.pdf');
    setInputText(SAMPLE_JUDGMENT);
    setScannedWarning(false);
    setErrorMessage(null);
    setExtractStats(null);
    setSelectedClientId(null);
  };

  // 载入典型的批量案件附表样例（深圳福田消金批量诉讼系列案）
  const loadBatchSample = () => {
    setUploadedFileName('深圳福田消金系列案_附表一原告诉讼请求附表.pdf');
    setInputText(SAMPLE_BATCH_JUDGMENT);
    setScannedWarning(false);
    setErrorMessage(null);
    setExtractStats(null);

    // 预置解析状态
    const firstClient = SAMPLE_BATCH_CLIENTS[0];
    setSelectedClientId(firstClient.id);

    const initialBatchParams: CalculationParams = {
      baseDate: firstClient.cutoffDate || '2023-06-20',
      endDate: '2026-09-11',
      principal: firstClient.principal,
      baseInterest: firstClient.baseInterest,
      basePenalty: (firstClient.basePenalty || 0) + (firstClient.baseCompound || 0),
      rateMode: firstClient.rateMode || 'FIXED',
      fixedRate: firstClient.fixedRate || firstClient.annualRate || 7.18,
      lprTerm: firstClient.lprTerm || '1Y',
      lprBp: firstClient.lprBp || 0,
      lprFloatRatio: 0,
      penaltyMultiple: firstClient.penaltyMultiple || 1.5,
      penaltyRate: firstClient.penaltyRate,
      compoundMode: 'NONE',
      delayInterestEnabled: true,
      deductionStrategy: 'LEGAL_EXPENSE_FIRST',
      dayCountConvention: firstClient.dayCountConvention || 'ACT_360',
      executionDueDate: firstClient.executionDueDate || '2024-03-28',
      litigationFee: firstClient.litigationFee || 0,
      litigationFeeInPool: firstClient.litigationFeeInPool !== false,
      preservationFee: firstClient.preservationFee || 0,
    };

    const mockAnalysis: ParsedAnalysisResult = {
      params: initialBatchParams,
      caseNo: firstClient.caseNo,
      plaintiff: '某某商业银行股份有限公司 / 消费金融公司',
      defendant: `${firstClient.defendant} (附表第1位客户)`,
      reasoning: '【批量案件司法审查结论】：本案系针对多名借款人的批量系列案件。判决主文及附表分别载明了各被告姓名、案号、身份证、尚欠本金及利息罚息。【关键支持】：各借款人合同执行年利率（如7.18%、8.50%、6.80%或LPR浮动）与罚息上浮比例各自独立，系统已支持逐一读取并自动切换个人专属利率精准测算。',
      keyPoints: [
        `共提取到附表内 ${SAMPLE_BATCH_CLIENTS.length} 位借款人清单（含秦某、谢某、高某、张某、钟某、朱某、贺某等）`,
        '每位借款人具有独立的合同年利率与罚息规则，切换借款人时自动重载该客户专属年利率',
        '首位借款人秦某对应图一律师计算明细表标准案卷（执行年利率7.18%，罚息10.77%，30/360规则）',
        '支持在下方【批量案件客户选择器】中自由点击切换指定客户进行独立清算与证据生成'
      ],
      isBatchCase: true,
      batchClients: SAMPLE_BATCH_CLIENTS,
      selectedClientId: firstClient.id,
      rawOutput: JSON.stringify({
        isBatchCase: true,
        batchClients: SAMPLE_BATCH_CLIENTS,
        note: '样例已自动组装 8 名客户附表明细（每人利率独立；其中戴某名下含 4 个贷款协议号，演示分协议独立计息）'
      }, null, 2),
    };

    setAnalysisResult(mockAnalysis);
    setParams(initialBatchParams);

    // 多协议客户自动启用分协议独立计息后汇总；单协议客户走整体测算
    runCalculation(initialBatchParams, [], firstClient);
  };

  // 用户在批量列表中切换选定特定客户并立即重算
  const handleSelectClient = (client: BatchCaseClient) => {
    setSelectedClientId(client.id);

    if (!analysisResult) return;

    // 依据选定客户重构计算参数（严格精确到分位，并完整载入该借款人专属年利率）
    // basePenalty 语义：判决暂计罚息 + 复利 合并计入罚息池（与分协议计算口径一致）
    const currentParams = params || analysisResult.params;
    const updatedParams: CalculationParams = {
      ...currentParams,
      principal: roundToFen(client.principal),
      baseInterest: roundToFen(client.baseInterest),
      basePenalty: roundToFen((client.basePenalty || 0) + (client.baseCompound || 0)),
      litigationFee: roundToFen(client.litigationFee || 0),
      preservationFee: roundToFen(client.preservationFee || 0),
      baseDate: client.cutoffDate || currentParams.baseDate,
      // 核心修复：读取每位客户独立的年利率与利率定价规则
      rateMode: client.rateMode || currentParams.rateMode,
      fixedRate: client.fixedRate !== undefined ? client.fixedRate : (client.annualRate !== undefined ? client.annualRate : currentParams.fixedRate),
      penaltyMultiple: client.penaltyMultiple !== undefined ? client.penaltyMultiple : currentParams.penaltyMultiple,
      penaltyRate: client.penaltyRate !== undefined ? client.penaltyRate : currentParams.penaltyRate,
      litigationFeeInPool: client.litigationFeeInPool !== undefined ? client.litigationFeeInPool : currentParams.litigationFeeInPool,
      lprTerm: client.lprTerm || currentParams.lprTerm,
      lprBp: client.lprBp !== undefined ? client.lprBp : currentParams.lprBp,
      executionDueDate: client.executionDueDate || currentParams.executionDueDate,
      dayCountConvention: client.dayCountConvention || currentParams.dayCountConvention || 'ACT_360',
    };

    // 更新文书显示的原被告与案号
    setAnalysisResult({
      ...analysisResult,
      caseNo: client.caseNo || analysisResult.caseNo,
      defendant: `${client.defendant} (附表序号 ${client.id})`,
      selectedClientId: client.id,
    });

    // 立即执行确定性精算（多协议客户自动启用分协议独立计息后汇总）
    runCalculation(updatedParams, repayments, client);
  };

  // Agent 核心触发逻辑：调用真实大模型接口
  const handleExecuteAgent = async () => {
    if (!inputText.trim()) return;

    // 检查 API Key 是否配置
    if (!llmConfig.apiKey || !llmConfig.apiKey.trim()) {
      setIsConfigOpen(true);
      setErrorMessage('未检测到 API Key，请先录入您的大模型 API 密钥以启用真实 AI 分析');
      return;
    }

    setIsParsing(true);
    setErrorMessage(null);
    setParseProgressText('初始化大模型客户端...');

    // 重置并开启模型原始输出悬浮窗，实时观察运行状态与排查超时
    apiLogRef.current = '';
    apiStatsRef.current = { reasoning: 0, content: 0 };
    apiSectionFlagsRef.current = { reasoning: false, content: false };
    setApiLog('');
    setApiStats({ reasoning: 0, content: 0 });
    setApiUsage('');
    setApiStartedAt(Date.now());
    apiStartedAtRef.current = Date.now();
    setApiNow(Date.now());
    setApiRunning(true);
    setShowApiPanel(true);

    try {
      // 0. 发送大模型前再次强制脱敏（覆盖手工粘贴等入口），确保行外传输零敏感明文
      const safeInput = desensitizeText(inputText).text;
      appendApiEvent(`文书已脱敏，送审长度 ${safeInput.length} 字符（约 ${Math.max(1, Math.round(safeInput.length / 800))} 页体量）`);

      // 1. 调用真实大模型完成文书解析与要素提取（流式，实时上报原始输出）
      const parsedData = await analyzeJudgmentWithLLM(safeInput, llmConfig, (statusText) => {
        setParseProgressText(statusText);
      }, {
        clientFilter: clientFilter.trim() || undefined,
        onEvent: (text) => appendApiEvent(text),
        onReasoningDelta: (text) => {
          if (!apiSectionFlagsRef.current.reasoning) {
            apiSectionFlagsRef.current.reasoning = true;
            pushApiLog('\n════════ 【模型思考过程 reasoning_content】 ════════\n');
          }
          apiStatsRef.current.reasoning += text.length;
          pushApiLog(text);
        },
        onContentDelta: (text) => {
          if (!apiSectionFlagsRef.current.content) {
            apiSectionFlagsRef.current.content = true;
            pushApiLog('\n\n════════ 【模型最终输出 content】 ════════\n');
          }
          apiStatsRef.current.content += text.length;
          pushApiLog(text);
        },
        onUsage: (usage) => setApiUsage(JSON.stringify(usage)),
      });
      appendApiEvent('✅ 模型调用与结构化解析全部成功');

      setAnalysisResult(parsedData);
      setParams(parsedData.params);

      // 若包含还款流水，同步填充状态（回单摘要随之刷新）
      if (parsedData.repayments && parsedData.repayments.length > 0) {
        setRepayments(parsedData.repayments);
        setReceiptMetas(parsedData.receiptMeta ? [parsedData.receiptMeta] : []);
      } else if (parsedData.receiptMeta) {
        setReceiptMetas([parsedData.receiptMeta]);
      }

      let effectiveParams = parsedData.params;

      // 若识别出批量客户，默认选中第 1 位客户，并完整载入该客户专属利率与本金
      let targetClient: BatchCaseClient | null = null;
      if (parsedData.batchClients && parsedData.batchClients.length > 0) {
        const firstC = parsedData.batchClients[0];
        targetClient = firstC;
        setSelectedClientId(firstC.id);
        effectiveParams = {
          ...effectiveParams,
          principal: roundToFen(firstC.principal),
          baseInterest: roundToFen(firstC.baseInterest),
          // basePenalty 语义：暂计罚息 + 复利 合并计入罚息池（与分协议计算口径一致）
          basePenalty: roundToFen((firstC.basePenalty || 0) + (firstC.baseCompound || 0)),
          litigationFee: roundToFen(firstC.litigationFee || 0),
          preservationFee: roundToFen(firstC.preservationFee || 0),
          baseDate: firstC.cutoffDate || effectiveParams.baseDate,
          rateMode: firstC.rateMode || effectiveParams.rateMode,
          fixedRate: firstC.fixedRate !== undefined ? firstC.fixedRate : (firstC.annualRate !== undefined ? firstC.annualRate : effectiveParams.fixedRate),
          penaltyMultiple: firstC.penaltyMultiple !== undefined ? firstC.penaltyMultiple : effectiveParams.penaltyMultiple,
          penaltyRate: firstC.penaltyRate !== undefined ? firstC.penaltyRate : effectiveParams.penaltyRate,
          litigationFeeInPool: firstC.litigationFeeInPool !== undefined ? firstC.litigationFeeInPool : effectiveParams.litigationFeeInPool,
          lprTerm: firstC.lprTerm || effectiveParams.lprTerm,
          lprBp: firstC.lprBp !== undefined ? firstC.lprBp : effectiveParams.lprBp,
          executionDueDate: firstC.executionDueDate || effectiveParams.executionDueDate,
          dayCountConvention: firstC.dayCountConvention || effectiveParams.dayCountConvention || 'ACT_360',
        };
      } else {
        setSelectedClientId(null);
      }

      // 2. 调度确定性高精算法进行清算（多协议客户自动启用分协议独立计息后汇总）
      const repaymentsForCalc = (parsedData.repayments && parsedData.repayments.length > 0)
        ? parsedData.repayments
        : (effectiveParams.repayments || []);
      runCalculation(effectiveParams, repaymentsForCalc, targetClient);
    } catch (err: any) {
      console.error('大模型解析调用失败:', err);
      setErrorMessage(err.message || '大模型调用异常，请检查网络或配置');
      appendApiEvent(`❌ 调用失败: ${err.message || '未知异常'}（总耗时 ${Math.round((Date.now() - (apiStartedAtRef.current || Date.now())) / 1000)} 秒，可在悬浮日志中定位中断位置）`);
      setShowApiPanel(true);
    } finally {
      setApiRunning(false);
      setIsParsing(false);
      setParseProgressText('');
    }
  };

  // 人机协同交互：支持微调任何参数并实时热重算
  const handleParamChange = (field: keyof CalculationParams, value: any) => {
    if (!params) return;
    let cleanVal = value;
    if (['principal', 'baseInterest', 'basePenalty', 'litigationFee', 'preservationFee'].includes(field)) {
      cleanVal = roundToFen(Number(value) || 0);
    }
    const updated = { ...params, [field]: cleanVal };
    triggerRecalculate(updated);
  };

  return (
    <div className="lg-root min-h-screen text-slate-100 px-3 pt-3 pb-6 sm:px-6 sm:pt-4 sm:pb-8 lg:px-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6">

        {/* 顶栏（2026-12-17 去悬浮）：GlucoFit 式页面顶部一行，无卡片容器、不吸顶，
            滚动随页面走不遮挡；左 logo（点击回主控台），右短胶囊操作组。
            利率/规则收进「关于」下拉，主控台为默认页不再设导航钮。打印隐藏。 */}
        <header className="lg-topbar print:hidden relative z-40 flex flex-wrap items-center gap-x-2 gap-y-2">
          {/* 左：logo tile + 产品名，点击回主控台 */}
          <button
            type="button"
            onClick={() => { setActiveTab('agent'); setAboutOpen(false); }}
            title="回主控台"
            aria-label="ClaimLex，回主控台"
            className="order-1 flex shrink-0 items-center gap-2.5 rounded-full pr-1 text-left"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-600 text-white shadow-[0_8px_20px_rgba(53,99,232,0.45)] sm:h-10 sm:w-10">
              <Scale className="h-5 w-5" />
            </span>
            <span className="text-lg font-extrabold tracking-tight text-white sm:text-xl">ClaimLex</span>
          </button>

          {/* 右：操作组（主题/模型/打印/关于/账号，短胶囊等高 h-10，移动触控 44） */}
          <ThemeToggle className="order-2 ml-auto !w-11 shrink-0 !rounded-full sm:order-2 sm:!w-10" />
          {/* 大模型配置入口按钮（只留图标+模型名+状态点） */}
          <button
            onClick={() => setIsConfigOpen(true)}
            className={`relative order-4 inline-flex h-10 min-w-0 flex-1 max-sm:basis-[calc(100%-160px)] items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-medium shadow-lg transition-all sm:order-3 sm:max-w-[240px] sm:flex-none sm:justify-start ${
              !llmConfig.apiKey
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 hover:bg-amber-500/30'
                : 'bg-slate-800/90 border-slate-700/80 text-slate-200 hover:bg-slate-700'
            }`}
            title="配置大模型 API 地址、密钥及参数"
          >
            <Settings2 className="w-4 h-4 shrink-0 text-blue-400" />
            <span className="min-w-0 truncate">{llmConfig.model || '未设置'}</span>
            {!llmConfig.apiKey ? (
              <span className="px-1.5 py-[3px] rounded-md text-[10px] leading-none font-semibold whitespace-nowrap bg-amber-400 text-slate-950">
                需配置 Key
              </span>
            ) : (
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
            )}
          </button>

          <button
            onClick={() => window.print()}
            className="order-5 inline-flex h-10 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-700/60 bg-slate-800/80 px-0 text-sm font-medium text-slate-200 shadow-lg transition-all hover:bg-slate-700/80 sm:order-4 sm:w-auto sm:px-3.5"
            title="打印底稿"
            aria-label="打印底稿"
          >
            <Printer className="w-4 h-4 text-slate-400" />
            <span className="hidden sm:inline">打印底稿</span>
          </button>

          {/* 关于：利率数据中心 / 裁判规则说明 */}
          <div ref={aboutRef} className="relative order-6 shrink-0 sm:order-5">
            <button
              ref={aboutBtnRef}
              type="button"
              onClick={() => setAboutOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={aboutOpen}
              title="关于：利率数据中心、裁判规则说明"
              className={`inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium shadow-lg transition-all ${
                activeTab !== 'agent'
                  ? 'border-transparent bg-blue-600 text-white hover:bg-blue-500'
                  : 'border-slate-700/60 bg-slate-800/80 text-slate-200 hover:bg-slate-700/80'
              }`}
            >
              <Info className="w-4 h-4" />
              关于
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${aboutOpen ? 'rotate-180' : ''}`} />
            </button>
            {aboutOpen && (
              <div role="menu" aria-label="关于" className="lg-select-menu absolute right-0 top-full z-50 mt-2 w-52">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setActiveTab('rates'); setAboutOpen(false); }}
                  className={`lg-select-option ${activeTab === 'rates' ? 'lg-select-option-selected' : ''}`}
                >
                  <Database className="w-4 h-4 shrink-0" />
                  利率数据中心
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setActiveTab('guide'); setAboutOpen(false); }}
                  className={`lg-select-option ${activeTab === 'guide' ? 'lg-select-option-selected' : ''}`}
                >
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  裁判规则说明
                </button>
              </div>
            )}
          </div>

          {onLogout && (
            <button
              onClick={onLogout}
              className="order-3 inline-flex h-10 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-700/60 bg-slate-800/80 px-0 text-sm font-medium text-slate-200 shadow-lg transition-all hover:border-red-800/60 hover:bg-red-900/40 sm:order-6 sm:w-auto sm:px-3.5"
              title={sessionUsername ? `当前用户：${sessionUsername}，点击退出登录` : '退出登录'}
              aria-label={sessionUsername ? `当前用户：${sessionUsername}，点击退出登录` : '退出登录'}
            >
              <LogOut className="w-4 h-4 text-slate-400" />
              <span className="hidden max-w-[120px] truncate sm:inline">{sessionUsername || '退出登录'}</span>
            </button>
          )}
        </header>

        {/* 异常错误提示卡片 */}
        {errorMessage && (
          <div className="rounded-xl p-4 bg-red-950/50 border border-red-800/80 text-red-200 text-xs flex flex-wrap items-start gap-3 shadow-lg animate-in fade-in">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <div className="font-bold text-sm text-red-300">执行或配置提示</div>
              <div className="whitespace-pre-wrap font-mono text-xs leading-relaxed">
                {errorMessage}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <button
                onClick={() => setIsConfigOpen(true)}
                className="inline-flex items-center h-8 px-3 rounded-lg bg-red-900/60 hover:bg-red-800 text-white text-xs font-medium transition border border-red-700/60"
              >
                配置大模型
              </button>
              <button
                onClick={() => setErrorMessage(null)}
                className="text-red-400 hover:text-red-200 w-8 h-8 grid place-items-center rounded-lg hover:bg-red-900/40 transition"
                aria-label="关闭提示"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ---------------- 视图 1：Agent 主控台 ---------------- */}
        {activeTab === 'agent' && (
          <div className="space-y-6">

            {/* 步骤 1：文书感知与输入 */}
            <Panel className="p-4 sm:p-6 space-y-4">
              {/* 卡头：标题行 + 主操作（上传）右对齐；样例/导入按钮独立成等宽网格行，左右边缘与文本区对齐 */}
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 shrink-0 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center font-bold text-sm border border-blue-500/30">
                    1
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-white flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      裁判文书/借款合同感知层
                      <span className="text-xs font-normal text-slate-400">（支持上传 PDF 自动清洗或直接输入正文）</span>
                    </h2>
                  </div>
                </div>

                {/* 上传类同类功能并排：上传裁判文书 + 导入扣款明细，同蓝色主样式等宽 */}
                <div className="grid w-full shrink-0 grid-cols-2 gap-2 sm:w-[calc((100%-1rem)*2/3+0.5rem)]">
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0])}
                    accept=".pdf"
                    className="hidden"
                  />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="inline-flex h-full min-h-8 w-full min-w-0 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-3 text-center text-xs font-semibold leading-tight text-white shadow-md shadow-blue-600/20 transition-all hover:from-blue-500 hover:to-indigo-500"
                  >
                    {isUploading ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <FileUp className="w-3.5 h-3.5 shrink-0" />}
                    {isUploading ? '正在深度解析 PDF...' : '上传裁判文书 (PDF)'}
                  </button>
                  <input
                    type="file"
                    ref={repaymentFileInputRef}
                    multiple
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        handleRepaymentPdfUpload(e.target.files);
                      }
                      e.target.value = '';
                    }}
                    accept=".pdf,application/pdf"
                    className="hidden"
                  />
                  <button
                    onClick={() => repaymentFileInputRef.current?.click()}
                    disabled={isUploading}
                    className="inline-flex h-full min-h-8 w-full min-w-0 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-3 text-center text-xs font-semibold leading-tight text-white shadow-md shadow-blue-600/20 transition-all hover:from-blue-500 hover:to-indigo-500"
                    title="独立上传并提取行内《个人贷款扣款回单》PDF 表格流水（多协议号案件可一次选中多份回单，每个协议号一份，系统将按协议号分账）"
                  >
                    <FileUp className="w-3.5 h-3.5 shrink-0" /> 导入扣款明细 (PDF，可多选)
                  </button>
                </div>
              </div>

              {/* 样例类：三个样例按钮等宽一行 */}
              <div className="grid grid-cols-3 gap-2 pb-4 border-b border-slate-800">
                <button
                  onClick={loadSample}
                  className="inline-flex w-full min-w-0 justify-center items-center gap-1.5 h-full min-h-8 px-2 sm:px-3 rounded-lg text-xs font-semibold leading-tight text-center bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 transition-all shadow-sm"
                  title="载入普通单一案件判决书示例"
                >
                  <Flask className="w-3.5 h-3.5 shrink-0 text-blue-400" /> 单一案件样例
                </button>

                <button
                  onClick={loadBatchSample}
                  className="inline-flex w-full min-w-0 justify-center items-center gap-1.5 h-full min-h-8 px-2 sm:px-3 rounded-lg text-xs font-semibold leading-tight text-center bg-blue-950 text-blue-300 border border-blue-700/60 hover:bg-blue-900/80 transition-all shadow-sm"
                  title="载入包含《原告诉讼请求附表》的批量案件裁判文书示例（含多位借款人）"
                >
                  <Flask className="w-3.5 h-3.5 shrink-0 text-indigo-400" /> 载入批量案件附表样例 (消金系列案)
                </button>

                <button
                  onClick={handleLoadSampleReceipt}
                  className="inline-flex w-full min-w-0 justify-center items-center gap-1.5 h-full min-h-8 px-2 sm:px-3 rounded-lg text-xs font-semibold leading-tight text-center bg-emerald-950 text-emerald-300 border border-emerald-700/60 hover:bg-emerald-900/80 transition-all shadow-sm"
                  title="载入银行个人贷款扣款回单明细流水示例（秦某 25.87万元借款扣款表）"
                >
                  <Flask className="w-3.5 h-3.5 shrink-0 text-emerald-400" /> 载入扣款回单流水样例
                </button>

              </div>

              {/* 扫描件提示 */}
              {scannedWarning && (
                <div className="p-3 bg-amber-950/40 border border-amber-800/60 rounded-xl text-xs text-amber-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>
                    提示：该 PDF 提取到的文本量极少，可能为<strong>纯图片扫描件</strong>。若解析不全，建议使用已 OCR 的文档或直接粘贴文书正文。
                  </span>
                </div>
              )}

              {/* 拖拽/粘贴文本区 */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className="relative group rounded-xl border-2 border-dashed border-slate-700/80 hover:border-blue-500/60 transition-colors bg-slate-950/60 p-1"
              >
                <textarea
                  className="w-full h-44 p-4 bg-transparent text-slate-200 text-sm leading-relaxed placeholder-slate-500 focus:outline-none resize-y font-mono"
                  placeholder="可将判决书 PDF 文件直接拖拽到此处，或粘贴借款合同文本、民事起诉状、判决主文..."
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                />

                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:justify-between sm:items-center px-4 py-2 bg-slate-900/80 rounded-b-lg border-t border-slate-800 text-xs text-slate-400 gap-2">
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="flex items-center gap-1.5" title="多人判决书/批量案件时，输入目标客户姓名（如：戴伟），大模型将只提取该客户相关数据并返回，其余客户全部忽略，大幅节省 token 与响应时间。留空则解析全部客户。">
                      <span className="text-xs font-semibold text-slate-300 shrink-0">客户筛选</span>
                      <GlassInput
                      size="sm"
                      clearable={false}
                      material="tinted"
                      value={clientFilter}
                      onChange={(e) => setClientFilter(e.target.value)}
                      placeholder="输入姓名，仅解析该客户"
                      className="w-40 max-w-[52vw] bg-[rgba(51,80,156,0.38)] text-white"
                      inputClassName="text-xs"
                    />
                      {clientFilter.trim() && (
                        <span className="text-emerald-400 shrink-0 flex items-center gap-0.5">
                          <Filter className="w-3.5 h-3.5" /> 仅提取「{clientFilter.trim()}」
                        </span>
                      )}
                    </label>
                    {uploadedFileName ? (
                      <span className="text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> 已加载：{uploadedFileName}
                      </span>
                    ) : (
                      <span>字符数：{inputText.length}</span>
                    )}
                    {extractStats && (
                      <span className="text-slate-500 text-xs">
                        (共 {extractStats.pages} 页，过滤杂质噪音 {extractStats.filtered} 行
                        {extractStats.masked > 0 && <>，<span className="text-emerald-400 font-medium">已脱敏 {extractStats.masked} 处敏感信息</span></>}
                        )
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-2 text-slate-400 text-xs w-full sm:w-auto">
                    <span>当前调用模型：<span className="font-mono text-blue-300">{llmConfig.model}</span></span>
                    <span>｜</span>
                    <span>计息标准：实际天数 ÷ 360</span>
                  </div>
                </div>
              </div>

              {/* 启动 Agent 执行按钮 */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div className="text-xs text-slate-400">
                  {isParsing && (
                    <div className="flex items-center gap-2 text-blue-400 animate-pulse font-mono">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{parseProgressText || '正在调度大模型与司法解析引擎...'}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
                  {/* 模型 API 原始输出悬浮窗开关（实时观察运行状态 / 排查超时） */}
                  <button
                    onClick={() => setShowApiPanel(!showApiPanel)}
                    title="悬浮窗实时展示大模型 API 原始输出（思考过程与 JSON 正文），用于确认运行状态与排查超时"
                    className={`relative inline-flex justify-center items-center gap-2 h-12 px-4 rounded-xl text-sm font-medium border transition-all ${
                      showApiPanel
                        ? 'bg-cyan-950 text-cyan-200 border-cyan-600/60 shadow-lg shadow-cyan-900/40'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800 hover:text-cyan-200'
                    }`}
                  >
                    <Code2 className="w-4 h-4 text-cyan-400" />
                    <span>模型原始输出</span>
                    {apiRunning && (
                      <span className="absolute -top-1 -right-1 flex h-3 w-3">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500 border-2 border-slate-900"></span>
                      </span>
                    )}
                  </button>

                  <PrimaryButton
                    size="lg"
                    onClick={handleExecuteAgent}
                    disabled={isParsing || !inputText.trim()}
                    className="w-full sm:w-auto"
                  >
                    {isParsing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>正在进行真实 LLM 推理与清算...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-amber-300 animate-bounce" />
                        <span>⚡ 启动真实大模型智能解析与债权清算</span>
                      </>
                    )}
                  </PrimaryButton>
                </div>
              </div>
            </Panel>

            {/* 步骤 2：大模型司法分析报告与要素结构化展示 */}
            {analysisResult && (
              <Panel className="p-4 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-indigo-600/20 text-indigo-400 flex items-center justify-center font-bold text-sm border border-indigo-500/30">
                      2
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        大模型司法文书结构化研判报告
                        <span className="text-xs font-medium px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20">
                          {llmConfig.model} 提取与论证
                        </span>
                      </h2>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    {analysisResult.rawOutput && (
                      <button
                        onClick={() => setShowRawOutput(!showRawOutput)}
                        className="inline-flex w-full sm:w-auto justify-center sm:justify-start items-center gap-1 h-8 px-3 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                      >
                        <Code2 className="w-3.5 h-3.5 text-indigo-400" />
                        {showRawOutput ? '收起模型原文' : '查看模型原始响应'}
                      </button>
                    )}
                  </div>
                </div>

                {/* 核心文书元信息（案号、原被告） */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/80">
                    <div className="text-[11px] font-medium text-slate-400">判决案号</div>
                    <div className="text-sm font-semibold text-white font-mono mt-1 leading-5">
                      {analysisResult.caseNo || '未识别案号 / 非涉诉文书'}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/80">
                    <div className="text-[11px] font-medium text-slate-400">原告 / 债权人</div>
                    <div className="text-sm font-semibold text-slate-200 mt-1 leading-5 truncate">
                      {analysisResult.plaintiff || '文书未明确'}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/80">
                    <div className="text-[11px] font-medium text-slate-400">被告 / 债务人</div>
                    <div className="text-sm font-semibold text-slate-200 mt-1 leading-5 truncate">
                      {analysisResult.defendant || '文书未明确'}
                    </div>
                  </div>
                </div>

                {/* 司法论证与判决逻辑 */}
                <div className="p-4 bg-indigo-950/20 rounded-xl border border-indigo-800/40 space-y-2">
                  <div className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                    【大模型裁判事实与法律逻辑审查结论】：
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap font-sans">
                    {analysisResult.reasoning}
                  </p>

                  {analysisResult.keyPoints && analysisResult.keyPoints.length > 0 && (
                    <div className="pt-2 border-t border-indigo-900/40 space-y-1">
                      <div className="text-xs text-indigo-400 font-semibold">提取要点提炼：</div>
                      <ul className="list-disc list-inside text-xs text-slate-300 space-y-1 leading-relaxed">
                        {analysisResult.keyPoints.map((pt, idx) => (
                          <li key={idx}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* 大模型原始 JSON 输出折叠查看 */}
                {showRawOutput && analysisResult.rawOutput && (
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="text-[11px] text-slate-400 flex justify-between items-center">
                      <span>大模型完整响应文本 (Raw Output):</span>
                      <span className="text-[11px] text-slate-500">用于法务核验审计</span>
                    </div>
                    <pre className="p-3 bg-slate-900/90 rounded-lg text-slate-300 text-xs font-mono overflow-x-auto max-h-60 overflow-y-auto whitespace-pre-wrap">
                      {analysisResult.rawOutput}
                    </pre>
                  </div>
                )}

                {/* 批量案件客户附表明细与靶向选择器（供用户按需挑选特定客户计算） */}
                {analysisResult.batchClients && analysisResult.batchClients.length > 0 && (
                  <div className="pt-4 border-t border-slate-800 space-y-3">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3">
                      <div>
                        <div className="text-sm font-bold text-white flex items-center gap-2">
                          <Users className="w-4 h-4 text-blue-400" />
                          <span>批量案件借款人客户附表明细与靶向选择器</span>
                          <span className="text-[11px] font-semibold leading-4 px-2 py-0.5 rounded-full bg-blue-900/50 text-blue-300 border border-blue-700/50">
                            共识别到 {analysisResult.batchClients.length} 位客户
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 mt-1">
                          系统当前正在清算客户：
                          <span className="text-amber-300 font-bold ml-1 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/60">
                            {analysisResult.batchClients.find(c => c.id === selectedClientId)?.defendant || analysisResult.defendant}
                          </span>
                          <span className="text-slate-400 ml-2 font-mono">
                            (案号: {analysisResult.batchClients.find(c => c.id === selectedClientId)?.caseNo || analysisResult.caseNo})
                          </span>
                          <span className="text-slate-500 ml-2 text-xs">点击任一客户即可一键切换精准清算与生成质证清单</span>
                        </div>
                      </div>

                      {/* 快捷搜索过滤 */}
                      <div className="relative w-full sm:w-64 shrink-0">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={clientSearchKeyword}
                          onChange={(e) => setClientSearchKeyword(e.target.value)}
                          autoComplete="off"
                          inputMode="search"
                          placeholder="搜索姓名、身份证、案号..."
                          className="w-full h-9 pl-8 pr-3 bg-slate-950 border border-slate-700 rounded-[10px] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 font-sans"
                        />
                      </div>
                    </div>

                    {/* 客户列表表格 */}
                    <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/80 max-h-80 overflow-y-auto shadow-inner">
                      <table className="w-full text-left text-xs text-slate-300">
                        <thead className="bg-slate-900/95 text-slate-400 border-b border-slate-800 text-[11px] sticky top-0 z-10">
                          <tr>
                            <th className="hidden md:table-cell px-2 py-2.5 text-center">状态</th>
                            <th className="hidden sm:table-cell px-2 py-2.5">序号</th>
                            <th className="hidden lg:table-cell px-2 py-2.5">对应子案号</th>
                            <th className="px-2 py-2.5">被告姓名</th>
                            <th className="hidden md:table-cell px-2 py-2.5">身份证号码</th>
                            <th className="hidden min-[1440px]:table-cell px-2 py-2.5">身份证地址</th>
                            <th className="px-2 py-2.5 text-right">尚欠本金<span className="hidden sm:inline"> (元)</span></th>
                            <th className="hidden md:table-cell px-2 py-2.5 text-right">暂计利息</th>
                            <th className="hidden md:table-cell px-2 py-2.5 text-right">暂计罚息</th>
                            <th className="hidden min-[1440px]:table-cell px-2 py-2.5 text-right">暂计复利</th>
                            <th className="hidden sm:table-cell px-2 py-2.5 text-center text-amber-300 font-bold">专属年利率<span className="hidden lg:inline"> / 罚息规则</span></th>
                            <th className="hidden min-[1440px]:table-cell px-2 py-2.5">截息日期</th>
                            <th className="hidden min-[1440px]:table-cell px-2 py-2.5 text-right">受理费 / 保全费</th>
                            <th className="px-2 py-2.5 text-center">靶向操作</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {filteredClients.map((client) => {
                            const isSelected = selectedClientId === client.id;
                            return (
                              <tr
                                key={client.id}
                                onClick={() => handleSelectClient(client)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-blue-950/60 text-white font-medium border-l-4 border-blue-500'
                                    : 'hover:bg-slate-900/70 text-slate-300'
                                }`}
                              >
                                <td className="hidden md:table-cell px-2 py-2.5 text-center">
                                  {isSelected ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] leading-[14px] font-semibold whitespace-nowrap bg-blue-600 text-white shadow-sm shadow-blue-500/30">
                                      <UserCheck className="w-3 h-3" /> 清算中
                                    </span>
                                  ) : (
                                    <span className="w-2 h-2 rounded-full bg-slate-700 inline-block"></span>
                                  )}
                                </td>
                                <td className="hidden sm:table-cell px-2 py-2.5 font-mono text-slate-400">{client.id}</td>
                                <td className="hidden lg:table-cell px-2 py-2.5 font-mono text-xs text-blue-300 whitespace-nowrap">
                                  {client.caseNo || '-'}
                                </td>
                                <td className="px-2 py-2.5 font-semibold text-white whitespace-normal break-words md:whitespace-nowrap">
                                  {client.defendant}
                                  {client.gender && <span className="ml-1 text-[11px] font-normal text-slate-400">({client.gender})</span>}
                                  {(client.loans?.length || 0) >= 2 && (
                                    <span
                                      className="ml-1.5 px-2 py-0.5 rounded-full text-[10px] leading-[14px] font-semibold bg-indigo-950 text-indigo-300 border border-indigo-700/60 whitespace-nowrap"
                                      title={`该被告名下含 ${client.loans!.length} 个贷款协议号，已启用分协议号独立计息，Excel 导出将按协议维度列示`}
                                    >
                                      多协议×{client.loans!.length}
                                    </span>
                                  )}
                                </td>
                                <td className="hidden md:table-cell px-2 py-2.5 font-mono text-xs text-slate-300 whitespace-nowrap">
                                  {client.idCard || '-'}
                                </td>
                                <td className="hidden min-[1440px]:table-cell px-2 py-2.5 text-slate-400 text-xs max-w-[150px] truncate" title={client.idAddress}>
                                  {client.idAddress || '-'}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                                  ￥{formatMoney(client.principal)}
                                </td>
                                <td className="hidden md:table-cell px-2 py-2.5 text-right font-mono text-slate-300 whitespace-nowrap">
                                  ￥{formatMoney(client.baseInterest)}
                                </td>
                                <td className="hidden md:table-cell px-2 py-2.5 text-right font-mono text-amber-400 whitespace-nowrap">
                                  ￥{formatMoney(client.basePenalty)}
                                </td>
                                <td className="hidden min-[1440px]:table-cell px-2 py-2.5 text-right font-mono text-purple-400 whitespace-nowrap">
                                  ￥{formatMoney(client.baseCompound)}
                                </td>
                                <td className="hidden sm:table-cell px-2 py-2.5 text-center whitespace-nowrap">
                                  <div className="inline-flex flex-col items-center">
                                    <span className="font-mono text-xs font-semibold text-amber-300">
                                      {client.rateMode === 'FIXED' 
                                        ? `${client.fixedRate || client.annualRate || '-'}%/年 (固定)` 
                                        : `${client.lprTerm || '1Y'} LPR${(client.lprBp || 0) >= 0 ? '+' : ''}${client.lprBp || 0}BP`}
                                    </span>
                                    <span className="text-[11px] text-slate-400">
                                      罚息: {client.penaltyRate ? `${client.penaltyRate}%` : `${client.penaltyMultiple || 1.5}倍上浮`}
                                    </span>
                                  </div>
                                </td>
                                <td className="hidden min-[1440px]:table-cell px-2 py-2.5 font-mono text-xs text-slate-300 whitespace-nowrap">
                                  {client.cutoffDate || '-'}
                                </td>
                                <td className="hidden min-[1440px]:table-cell px-2 py-2.5 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                                  {client.litigationFee ? `￥${formatMoney(client.litigationFee)}` : '-'}{client.preservationFee ? ` / ￥${formatMoney(client.preservationFee)}` : ''}
                                </td>
                                <td className="px-2 py-2.5 text-center whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSelectClient(client);
                                    }}
                                    className={`px-2 sm:px-3 py-1 rounded-lg text-xs font-semibold transition ${
                                      isSelected
                                        ? 'bg-blue-600 text-white shadow'
                                        : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
                                    }`}
                                  >
                                    <span className="sm:hidden">{isSelected ? '正在' : '选定'}</span>
                                    <span className="hidden sm:inline">{isSelected ? '✓ 正在清算' : '🎯 选定清算'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 银行贷款扣款明细与判决后还款冲减核算 */}
                {repayments.length > 0 && (
                  <div className="pt-4 border-t border-slate-800 space-y-3">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3">
                      <div>
                        <div className="text-sm font-bold text-white flex items-center gap-2">
                          <Receipt className="w-4 h-4 text-emerald-400" />
                          <span>银行贷款扣款明细与判决后还款冲减核算</span>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/60 font-semibold leading-4">
                            共提取到 {repayments.length} 笔流水 · 选中 {repayments.filter(r => r.selected !== false).length} 笔参与算息
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span>
                            参与冲减总还款：
                            <strong className="text-emerald-400 font-mono text-sm ml-1">
                              ￥{formatMoney(repayments.filter(r => r.selected !== false).reduce((s, r) => s + r.totalAmount, 0))}
                            </strong>
                          </span>
                          <span>
                            累计冲减本金：
                            <strong className="text-cyan-400 font-mono ml-1">
                              ￥{formatMoney(repayments.filter(r => r.selected !== false).reduce((s, r) => s + r.principal, 0))}
                            </strong>
                          </span>
                          <span>
                            累计冲减利息罚息：
                            <strong className="text-amber-400 font-mono ml-1">
                              ￥{formatMoney(repayments.filter(r => r.selected !== false).reduce((s, r) => s + r.interest + r.penalty + r.compound, 0))}
                            </strong>
                          </span>
                        </div>
                      </div>

                      {/* 快捷操作按钮组 */}
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={handleSelectAfterBaseDate}
                          className="inline-flex justify-center items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 transition"
                          title="自动选定在基准日之后发生的还款（基准日前还款通常已在起诉时冲减完毕）"
                        >
                          <Filter className="w-3.5 h-3.5" /> 仅选基准日后还款
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectAllRepayments(true)}
                          className="inline-flex justify-center items-center h-7 px-2.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                        >
                          全选
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectAllRepayments(false)}
                          className="inline-flex justify-center items-center h-7 px-2.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                        >
                          全不选
                        </button>
                        <button
                          type="button"
                          onClick={handleClearRepayments}
                          className="inline-flex justify-center items-center h-7 px-2.5 rounded-lg text-xs font-medium text-rose-400 hover:bg-rose-950/40 border border-transparent hover:border-rose-900/60 transition flex items-center gap-1"
                          title="移除扣款流水明细"
                        >
                          <Trash2 className="w-3 h-3" /> 清空流水
                        </button>
                      </div>
                    </div>

                    {/* 借据抬头摘要条（若有；多协议号案件逐份回单展示，含协议号徽标） */}
                    {receiptMetas.map((meta, mi) => (
                      <div key={mi} className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
                        {receiptMetas.length > 1 && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-800 text-[10px] leading-[14px] font-semibold text-slate-300">回单 {mi + 1}</span>
                        )}
                        {meta.borrowerName && <span>借款人：<strong className="text-slate-200">{meta.borrowerName}</strong></span>}
                        {meta.loanReceiptNo && <span>借据号：<span className="font-mono text-slate-200">{meta.loanReceiptNo}</span></span>}
                        {meta.agreementNo && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-950 text-blue-300 border border-blue-800 font-mono text-[10px] leading-[14px] font-medium">
                            协议号 {meta.agreementNo}
                          </span>
                        )}
                        {meta.loanAmount !== undefined && <span>借款金额：<span className="font-mono text-emerald-400">￥{formatMoney(meta.loanAmount)}</span></span>}
                        {meta.loanStartDate && <span>借款期限：<span className="font-mono text-slate-300">{meta.loanStartDate} 至 {meta.loanDueDate || '-'}</span></span>}
                        {meta.loanOrg && <span>经办机构：<span className="text-slate-300">{meta.loanOrg}</span></span>}
                      </div>
                    ))}

                    {/* 还款明细表格 */}
                    <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/80 max-h-72 overflow-y-auto shadow-inner">
                      <table className="w-full text-left text-xs text-slate-300">
                        <thead className="bg-slate-900/95 text-slate-400 border-b border-slate-800 text-[11px] sticky top-0 z-10">
                          <tr>
                            <th className="px-2 py-2.5 text-center w-12">参与算息</th>
                            <th className="px-2 py-2.5 hidden sm:table-cell">序号</th>
                            <th className="px-2 py-2.5 hidden md:table-cell">交易流水号</th>
                            <th className="px-2 py-2.5">扣款日期</th>
                            <th className="px-2 py-2.5 text-right text-emerald-400 hidden md:table-cell">归还本金 (元)</th>
                            <th className="px-2 py-2.5 text-right hidden lg:table-cell">归还利息 (元)</th>
                            <th className="px-2 py-2.5 text-right text-amber-400 hidden lg:table-cell">归还罚息 (元)</th>
                            <th className="px-2 py-2.5 text-right text-purple-400 hidden lg:table-cell">归还复利 (元)</th>
                            <th className="px-2 py-2.5 text-right font-bold text-white">还款总额 (元)</th>
                            <th className="px-2 py-2.5 text-center hidden md:table-cell">状态说明 / 建议</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-sans">
                          {repayments.map((r, idx) => {
                            const isAfterBase = params?.baseDate ? dayjs(r.date).isAfter(dayjs(params.baseDate)) : true;
                            const isSelected = r.selected !== false;
                            // 多协议案件：流水协议号未匹配当前清算客户的任何协议 → 分协议计算时不参与冲抵
                            const activeLoans = getSelectedClientLoans();
                            const unmatchedAgreement = !!(r.agreementNo && activeLoans.length >= 2 && !activeLoans.some(l => l.agreementNo === r.agreementNo));
                            return (
                              <tr
                                key={r.id || idx}
                                onClick={() => handleToggleRepayment(r.id)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-emerald-950/20 hover:bg-emerald-950/30'
                                    : 'hover:bg-slate-900/60 opacity-60'
                                }`}
                              >
                                <td className="px-2 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => handleToggleRepayment(r.id)}
                                    className="w-3.5 h-3.5 rounded bg-slate-900 border-slate-700 text-emerald-600 focus:ring-0 cursor-pointer"
                                  />
                                </td>
                                <td className="px-2 py-2.5 text-slate-400 font-mono hidden sm:table-cell">{idx + 1}</td>
                                <td className="px-2 py-2.5 font-mono font-medium text-slate-200 hidden md:table-cell">
                                  {r.serialNo}
                                  {r.agreementNo && (
                                    <div className="text-[11px] font-normal text-blue-400/90 mt-0.5">协议 {r.agreementNo}</div>
                                  )}
                                </td>
                                <td className="px-2 py-2.5 font-mono text-slate-300">{r.date}</td>
                                <td className="px-2 py-2.5 text-right font-mono font-semibold text-emerald-400 hidden md:table-cell">
                                  ￥{formatMoney(r.principal)}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono text-slate-300 hidden lg:table-cell">
                                  ￥{formatMoney(r.interest)}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono text-amber-400 hidden lg:table-cell">
                                  ￥{formatMoney(r.penalty)}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono text-purple-400 hidden lg:table-cell">
                                  ￥{formatMoney(r.compound)}
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono font-bold text-white">
                                  ￥{formatMoney(r.totalAmount)}
                                </td>
                                <td className="px-2 py-2.5 text-center hidden md:table-cell">
                                  {unmatchedAgreement ? (
                                    <span
                                      className="px-2 py-0.5 rounded-full text-[10px] leading-[14px] font-semibold bg-rose-950/60 text-rose-300 border border-rose-800"
                                      title="该流水的协议号未匹配当前清算客户的任何贷款协议，分协议计算时不参与冲抵，请核对回单归属"
                                    >
                                      未匹配协议号 · 未参与分账
                                    </span>
                                  ) : isAfterBase ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] leading-[14px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
                                      判决基准日后 · 冲减算息
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] leading-[14px] font-semibold text-slate-400 bg-slate-900 border border-slate-800">
                                      基准日前 (已在判决本金中)
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 人机协同微调表单 */}
                {params && (
                  <div className="pt-4 border-t border-slate-800 space-y-3">
                    <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                      <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
                        <Scale className="w-4 h-4 text-blue-400" />
                        提取参数人机协同校验 (Human-in-the-Loop 实时联动重算)
                      </div>
                      <span className="text-[11px] text-slate-500 shrink-0">修改任意参数，清算底稿即刻自动刷新</span>
                    </div>

                    <div className="lg-param-grid grid grid-cols-2 md:grid-cols-4 md:[grid-auto-flow:dense] gap-3 bg-slate-950/40 p-3 sm:p-4 rounded-xl border border-slate-800/80">
                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300">债权基准日</label>
                        <GlassDatePicker
                          value={params.baseDate}
                          onChange={(v) => handleParamChange('baseDate', v)}
                          ariaLabel="债权基准日"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300">测算截止日</label>
                        <GlassDatePicker
                          value={params.endDate}
                          onChange={(v) => handleParamChange('endDate', v)}
                          ariaLabel="测算截止日"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300">尚欠本金余额 (元)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={params.principal}
                          inputMode="decimal"
                          autoComplete="off"
                          onChange={(e) => handleParamChange('principal', parseFloat(e.target.value) || 0)}
                          className="lg-field font-mono"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                          <span>案件受理费 (元)</span>
                          <span className="text-[11px] font-normal text-blue-400 font-normal">诉讼从债务</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={params.litigationFee || 0}
                          inputMode="decimal"
                          autoComplete="off"
                          onChange={(e) => handleParamChange('litigationFee', parseFloat(e.target.value) || 0)}
                          className="lg-field font-mono"
                          placeholder="0.00"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                          <span>保全费/执行费 (元)</span>
                          <span className="text-[11px] font-normal text-blue-400 font-normal">固定费用</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={params.preservationFee || 0}
                          inputMode="decimal"
                          autoComplete="off"
                          onChange={(e) => handleParamChange('preservationFee', parseFloat(e.target.value) || 0)}
                          className="lg-field font-mono"
                          placeholder="0.00"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300">历史欠付利息 (元)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={params.baseInterest}
                          inputMode="decimal"
                          autoComplete="off"
                          onChange={(e) => handleParamChange('baseInterest', parseFloat(e.target.value) || 0)}
                          className="lg-field font-mono"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300">历史罚复利 (元)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={params.basePenalty}
                          inputMode="decimal"
                          autoComplete="off"
                          onChange={(e) => handleParamChange('basePenalty', parseFloat(e.target.value) || 0)}
                          className="lg-field font-mono"
                        />
                      </div>

                      <div className="space-y-1 md:col-span-2">
                        <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                          <span>还款抵扣策略 (Waterfall 清偿顺序)</span>
                          <span className="text-[11px] font-normal text-emerald-400 font-normal">多模式抵充引擎</span>
                        </label>
                        <GlassSelect
                          ariaLabel="还款抵扣策略"
                          menuMinWidth={420}
                          value={params.deductionStrategy || 'LEGAL_EXPENSE_FIRST'}
                          onChange={(v) => handleParamChange('deductionStrategy', v as any)}
                          options={[
                            { value: 'LEGAL_EXPENSE_FIRST', label: '选项 1：法定清偿顺序（民法典561条: 费用 → 欠息罚息 → 本金 → 迟延金）【推荐】' },
                            { value: 'COMMERCIAL_PRINCIPAL_FIRST', label: '选项 2：商业优先冲本模式（协商重组场景: 全额优先冲本金 → 罚息利息 → 费用 → 迟延金）' },
                          ]}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300">利率定价模式</label>
                        <GlassSelect
                          ariaLabel="利率定价模式"
                          value={params.rateMode}
                          onChange={(v) => handleParamChange('rateMode', v as any)}
                          options={[
                            { value: 'LPR', label: 'LPR 浮动利率' },
                            { value: 'BENCHMARK', label: '人民银行基准利率' },
                            { value: 'FIXED', label: '固定年利率' },
                          ]}
                        />
                      </div>

                      {params.rateMode === 'LPR' ? (
                        <>
                          <div className="space-y-1">
                            <label className="block text-xs font-semibold text-slate-300">LPR 品种</label>
                            <GlassSelect
                              ariaLabel="LPR 品种"
                              value={params.lprTerm}
                              onChange={(v) => handleParamChange('lprTerm', v as any)}
                              options={[
                                { value: '5Y', label: '5年期以上' },
                                { value: '1Y', label: '1年期' },
                              ]}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-xs font-semibold text-slate-300">加减基点 (BP)</label>
                            <input
                              type="number"
                              value={params.lprBp}
                              inputMode="numeric"
                              autoComplete="off"
                              onChange={(e) => handleParamChange('lprBp', parseFloat(e.target.value) || 0)}
                              className="lg-field font-mono"
                            />
                          </div>
                        </>
                      ) : (
                        <div className="space-y-1">
                          <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                            <span>固定年利率 (%)</span>
                            <span className="text-[11px] font-normal text-amber-300 font-normal">
                              {params.penaltyRate && params.penaltyRate > 0
                                ? `判决罚息/复利: ${params.penaltyRate.toFixed(2)}%/年（优先）`
                                : `罚息: ${((params.fixedRate || 0) * (params.penaltyMultiple || 1.5)).toFixed(2)}%/年`}
                            </span>
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            value={params.fixedRate || 0}
                            inputMode="decimal"
                            autoComplete="off"
                            onChange={(e) => handleParamChange('fixedRate', parseFloat(e.target.value) || 0)}
                            className="lg-field font-mono"
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300">罚息倍数 (如1.5倍)</label>
                        <input
                          type="number"
                          step="0.05"
                          value={params.penaltyMultiple}
                          inputMode="decimal"
                          autoComplete="off"
                          onChange={(e) => handleParamChange('penaltyMultiple', parseFloat(e.target.value) || 1.5)}
                          className="lg-field font-mono"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300">复利计息范围</label>
                        <GlassSelect
                          ariaLabel="复利计息范围"
                          value={params.compoundMode}
                          onChange={(v) => handleParamChange('compoundMode', v as any)}
                          options={[
                            { value: 'INT_AND_PENALTY', label: '对利息与罚息均计收复利' },
                            { value: 'INT_ONLY', label: '仅对正常利息计复利' },
                            { value: 'NONE', label: '不计复利' },
                          ]}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                          <span>计息天数基准 (Day-Count)</span>
                          <span className="text-[11px] font-normal text-blue-400 font-normal">司法精算标准</span>
                        </label>
                        <GlassSelect
                          ariaLabel="计息天数基准"
                          tone="amber"
                          menuMinWidth={320}
                          value={params.dayCountConvention || 'ACT_360'}
                          onChange={(v) => handleParamChange('dayCountConvention', v as any)}
                          options={[
                            { value: '30_360', label: '30/360（每月按30天/年360天）' },
                            { value: 'ACT_360', label: '实际天数/360（ACT/360，法定公历实际天数）' },
                            { value: 'ACT_365', label: '实际天数/365（ACT/365，常规公历天数）' },
                          ]}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                          <span>加倍迟延履行利息 (法释8号)</span>
                          <span className="text-[11px] font-normal text-amber-300 font-normal">
                            {params.delayInterestEnabled ? (params.delayBaseMode === 'PRINCIPAL_AND_FEES' ? '本金+费用基数' : '仅本金基数') : '不计'}
                          </span>
                        </label>
                        <GlassSelect
                          ariaLabel="加倍迟延履行利息"
                          tone="amber"
                          menuMinWidth={360}
                          value={
                            !params.delayInterestEnabled
                              ? 'NO'
                              : params.delayBaseMode === 'PRINCIPAL_AND_FEES'
                              ? 'YES_ALL'
                              : 'YES_PRINCIPAL'
                          }
                          onChange={(val) => {
                            if (val === 'NO') {
                              handleParamChange('delayInterestEnabled', false);
                            } else if (val === 'YES_ALL') {
                              handleParamChange('delayInterestEnabled', true);
                              handleParamChange('delayBaseMode', 'PRINCIPAL_AND_FEES');
                            } else {
                              handleParamChange('delayInterestEnabled', true);
                              handleParamChange('delayBaseMode', 'PRINCIPAL_ONLY');
                            }
                          }}
                          options={[
                            { value: 'YES_PRINCIPAL', label: '计收 (日万分之1.75，仅本金为基数)' },
                            { value: 'YES_ALL', label: '计收 (日万分之1.75，本金+诉讼保全费，严格法释8号)' },
                            { value: 'NO', label: '暂不计收加倍迟延履行金' },
                          ]}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                          <span>履行期届满日</span>
                          <span className="text-[11px] font-normal text-amber-400 font-normal">需手工录入</span>
                        </label>
                        <GlassDatePicker
                          value={params.executionDueDate || ''}
                          onChange={(v) => handleParamChange('executionDueDate', v)}
                          tone="amber"
                          clearable
                          ariaLabel="履行期届满日"
                          title="生效文书确定的履行期届满之日，加倍迟延履行金自该日起算"
                        />
                      </div>
                    </div>

                    <div className="text-xs text-slate-400 space-y-1.5 bg-slate-950/60 p-3 sm:p-4 rounded-lg border border-slate-800/80">
                      <div className="flex items-center gap-1.5 font-medium text-slate-300">
                        <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span>合规清算与执行分配规则指引：</span>
                      </div>
                      <div className="pl-5 text-slate-400 leading-relaxed space-y-0.5">
                        <p>• <strong>加倍迟延履行金</strong>：依据法释〔2014〕8号第一条，计算基数仅限除一般利息外的金钱债务（本金及诉讼保全费），严禁利滚利；本金及固定费用清偿完毕时自动触发基数归零熔断机制，停止计提迟延金。</p>
                        <p>• <strong>还款抵扣策略</strong>：法定清偿顺序依据《民法典》第561条及执行解释第4条，先费用、次欠息罚息、再本金、最后加倍迟延利息；商业优先冲本模式优先快速压降本金以节约罚息。</p>
                      </div>
                    </div>
                  </div>
                )}
              </Panel>
            )}

            {/* 步骤 3：执行层（精确清算成果与法庭证据清单） */}
            {result && (
              <Panel className="p-4 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-emerald-600/20 text-emerald-400 flex items-center justify-center font-bold text-sm border border-emerald-500/30">
                      3
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        司法级精确清算与法庭证据清单
                        <span className="text-xs font-normal text-slate-400">（已按人民银行与全国银行间调息日自动切割分段）</span>
                      </h2>
                    </div>
                  </div>

                  <button
                    onClick={async () => { const { exportToExcel } = await import('../core/exportUtil'); exportToExcel(result, {
                      caseNo: analysisResult?.caseNo,
                      defendant: analysisResult?.defendant,
                      plaintiff: analysisResult?.plaintiff,
                      repayments: repayments.filter(r => r.selected !== false),
                      executionDueDate: params?.executionDueDate,
                    }); }}
                    className="inline-flex w-full sm:w-auto shrink-0 justify-center sm:justify-start items-center gap-2 h-10 px-4 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
                  >
                    <Download className="w-4 h-4" /> 导出“法院蓝”制式 Excel 证据清单
                  </button>
                </div>

                {/* 6 大核心清算汇总指标大屏 */}
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="p-3 md:p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-slate-400 text-[11px] font-medium leading-4">
                      <span className="truncate">清算跨期天数</span>
                      <Calendar className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                    </div>
                    <div className="flex items-baseline gap-1 md:min-h-8 text-base md:text-[19px] leading-tight tracking-tight font-bold whitespace-nowrap text-white">{result.totalDays} <span className="text-[11px] font-normal text-slate-400">天</span></div>
                    <div className="text-[11px] leading-4 text-slate-500 mt-auto pt-1">实际天数 / 360</div>
                  </div>

                  <div className="p-3 md:p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-slate-400 text-[11px] font-medium leading-4">
                      <span className="truncate">最新计息本金余额</span>
                      <DollarSign className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    </div>
                    <div className="flex items-baseline gap-1 md:min-h-8 text-base md:text-[19px] leading-tight tracking-tight font-bold whitespace-nowrap text-slate-200 truncate">￥{formatMoney(result.principal)}</div>
                    <div className="text-[11px] leading-4 text-slate-500 mt-auto pt-1">{result.totalRepaidPrincipal > 0 ? `已冲减本金 ￥${formatMoney(result.totalRepaidPrincipal)}` : '判决固定本金'}</div>
                  </div>

                  <div className="p-3 md:p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-amber-400/90 text-[11px] font-medium leading-4">
                      <span className="truncate">新发生利息/罚息</span>
                      <TrendingUp className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                    </div>
                    <div className="flex items-baseline gap-1 md:min-h-8 text-base md:text-[19px] leading-tight tracking-tight font-bold whitespace-nowrap text-amber-400 truncate">￥{formatMoney(result.newPenalty)}</div>
                    <div className="text-[11px] leading-4 text-slate-500 mt-auto pt-1">分段浮动累加</div>
                  </div>

                  <div className="p-3 md:p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-amber-400/90 text-[11px] font-medium leading-4">
                      <span className="truncate">新发生复利</span>
                      <TrendingUp className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                    </div>
                    <div className="flex items-baseline gap-1 md:min-h-8 text-base md:text-[19px] leading-tight tracking-tight font-bold whitespace-nowrap text-amber-400 truncate">￥{formatMoney(result.newCompound)}</div>
                    <div className="text-[11px] leading-4 text-slate-500 mt-auto pt-1">滚动欠息复利</div>
                  </div>

                  <div className="p-3 md:p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col gap-1.5 col-span-2 md:col-span-1">
                    <div className="flex items-center justify-between text-indigo-400 text-[11px] font-medium leading-4">
                      <span className="truncate">迟延履行加倍金</span>
                      <Clock className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                    </div>
                    <div className="flex items-baseline gap-1 md:min-h-8 text-base md:text-[19px] leading-tight tracking-tight font-bold whitespace-nowrap text-indigo-400 truncate">￥{formatMoney(result.delayInterest)}</div>
                    {result.delayTerminated ? (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] leading-[14px] font-semibold bg-amber-950 text-amber-300 border border-amber-600/60">
                        <AlertCircle className="w-3 h-3" />
                        基数已清零熔断 (停止计提)
                      </div>
                    ) : (
                      <div className="text-[11px] leading-4 text-slate-500 truncate mt-auto pt-1">
                        {params?.executionDueDate ? `自届满日 ${params.executionDueDate} 起算` : '日万分之 1.75'}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400 leading-relaxed pt-1.5 border-t border-slate-800/80">
                      依据法释〔2014〕8号第一条，本金及固定金钱债务清偿完毕后，不再计提加倍迟延利息
                    </div>
                  </div>

                  <div className="p-3 md:p-4 rounded-xl bg-gradient-to-br from-red-950/60 to-red-900/40 border border-red-700/50 flex flex-col gap-1 col-span-2 md:col-span-1">
                    <div className="flex items-center justify-between text-red-300 text-[11px] font-semibold leading-4">
                      <span className="truncate">{result.totalRepaid > 0 ? '扣减还款后结欠净额' : '债权本息合计总额'}</span>
                      <ShieldCheck className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                    </div>
                    <div className="flex items-baseline gap-1 md:min-h-8 text-lg md:text-[22px] leading-tight tracking-tight font-extrabold text-red-400 whitespace-nowrap">￥{formatMoney(result.netDebt !== undefined ? result.netDebt : result.totalDebt)}</div>
                    <div className="text-[11px] leading-4 text-red-300/80 truncate mt-auto pt-1">
                      {result.totalRepaid > 0 
                        ? `已冲减还款 -￥${formatMoney(result.totalRepaid)} (原总额￥${formatMoney(result.totalDebt)})`
                        : '包含基准日前未清款'}
                    </div>
                  </div>
                </div>

                {/* 分段利息测算明细表 */}
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-1 sm:gap-3">
                    <h3 className="text-sm font-bold text-slate-200">
                      分段计息测算流水明细清单（按中国人民银行调息日及还款节点自动切割）：
                    </h3>
                    <span className="text-xs text-slate-500">
                      已自动匹配对应历史周期报价与动态冲减本金
                    </span>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="min-w-full divide-y divide-slate-800 text-xs text-left">
                      <thead className="bg-slate-950/80 text-slate-300">
                        <tr>
                          <th className="px-3 py-3 text-center w-10 hidden sm:table-cell">序号</th>
                          <th className="px-3 py-3">分段区间</th>
                          <th className="px-2.5 py-3 text-right hidden sm:table-cell">天数</th>
                          <th className="px-2.5 py-3 text-right hidden lg:table-cell">基准/LPR</th>
                          <th className="px-2.5 py-3 text-right hidden lg:table-cell">罚息年利率</th>
                          <th className="px-3 py-3 text-right hidden md:table-cell">计息本金</th>
                          <th className="px-3 py-3 text-right hidden lg:table-cell">迟延金基数(法释8号)</th>
                          <th className="px-3 py-3 text-right">利息/罚息</th>
                          <th className="px-2.5 py-3 text-right hidden lg:table-cell">复利</th>
                          <th className="px-3 py-3 text-right hidden md:table-cell">迟延履行金</th>
                          <th className="px-3 py-3 text-center hidden lg:table-cell">事件说明 / 还款抵充</th>
                          <th className="px-3 py-3 text-right font-bold text-white">区间小计(元)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 bg-slate-900/40">
                        {result.intervals.map((row, idx) => (
                          <tr key={idx} className="hover:bg-blue-950/20 transition-colors">
                            <td className="px-3 py-2.5 text-center text-slate-500 font-mono hidden sm:table-cell">{idx + 1}</td>
                            <td className="px-3 py-2.5 font-medium text-slate-200 whitespace-normal sm:whitespace-nowrap">{row.start} 至 {row.end}</td>
                            <td className="px-2 py-2.5 text-right font-bold text-slate-300 hidden sm:table-cell">{row.days}</td>
                            <td className="px-2 py-2.5 text-right text-blue-400 font-mono font-medium hidden lg:table-cell">{row.baseRate.toFixed(2)}%</td>
                            <td className="px-2 py-2.5 text-right text-amber-400 font-mono font-bold hidden lg:table-cell">{row.penaltyRate.toFixed(4)}%</td>
                            <td className="px-3 py-2.5 text-right text-slate-300 font-mono hidden md:table-cell">￥{formatMoney(row.principal)}</td>
                            <td className="px-3 py-2.5 text-right font-mono hidden lg:table-cell">
                              {row.isDelayTerminated ? (
                                <span className="text-amber-400/90 text-[11px] inline-flex items-center gap-0.5" title="依据法释〔2014〕8号第一条，基数已清零熔断">
                                  <AlertCircle className="w-3 h-3" /> 熔断(￥0.00)
                                </span>
                              ) : (
                                <span className="text-indigo-300">￥{formatMoney(row.delayBase)}</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right text-slate-200 font-mono">￥{formatMoney(row.interest)}</td>
                            <td className="px-2 py-2.5 text-right text-slate-200 font-mono hidden lg:table-cell">￥{formatMoney(row.compound)}</td>
                            <td className="px-3 py-2.5 text-right text-slate-200 font-mono hidden md:table-cell">
                              {row.isDelayTerminated && row.delay === 0 ? (
                                <span className="text-slate-500">￥0.00</span>
                              ) : (
                                <span className="text-indigo-300 font-medium">￥{formatMoney(row.delay)}</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center whitespace-nowrap hidden lg:table-cell">
                              {row.repaidTotal ? (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <span className="px-2 py-0.5 rounded-full text-[10px] leading-[14px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-700/60 inline-flex items-center gap-1">
                                    <ArrowDownCircle className="w-3 h-3" />
                                    冲减还款 ￥{formatMoney(row.repaidTotal)}
                                  </span>
                                  <span className="text-[11px] text-slate-400">
                                    {[
                                      row.repaidFee ? `费￥${formatMoney(row.repaidFee)}` : null,
                                      row.repaidInterest ? `息￥${formatMoney(row.repaidInterest)}` : null,
                                      row.repaidPrincipal ? `本￥${formatMoney(row.repaidPrincipal)}` : null,
                                      row.repaidDelay ? `迟￥${formatMoney(row.repaidDelay)}` : null,
                                    ].filter(Boolean).join(' | ')}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-500 font-normal">
                                  {row.eventDesc || '调息分段'}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold text-emerald-400 font-mono">￥{formatMoney(row.subtotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 需求2核心产物：《执行款分配与结清确认表》（法院司法级证据清单） */}
                <div className="rounded-xl border border-blue-900/60 bg-gradient-to-b from-slate-950/90 to-blue-950/30 p-4 sm:p-5 space-y-4 shadow-xl">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-blue-900/40">
                    <div className="flex items-center gap-2">
                      <Scale className="w-5 h-5 text-blue-400" />
                      <div>
                        <h3 className="text-sm font-bold text-white flex flex-wrap items-center gap-x-2 gap-y-1">
                          执行款分配与结清确认表
                          <span className="px-2 py-0.5 rounded-full text-[10px] leading-[14px] font-semibold whitespace-nowrap bg-blue-900/60 text-blue-300 border border-blue-700/60">
                            司法级对账证据
                          </span>
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                          遵循《民法典》第561条法定清偿顺序与最高法《关于执行程序中计算迟延履行期间的债务利息若干问题的解释》（法释〔2014〕8号）
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 w-full sm:flex sm:w-auto sm:items-center">
                      <span className="px-2.5 py-1 rounded-lg text-xs font-semibold text-center bg-slate-900 border border-slate-700 text-slate-300">
                        抵扣模式：{result.deductionStrategy === 'COMMERCIAL_PRINCIPAL_FIRST' ? '商业优先冲本' : '法定清偿顺序(推荐)'}
                      </span>
                      {result.settlement.isFullySettled ? (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-900/60 text-emerald-300 border border-emerald-600/60 flex items-center justify-center sm:justify-start gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> 债务全额结清
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold text-center bg-red-900/50 text-red-300 border border-red-700/60">
                          结欠净额 ￥{formatMoney(result.netDebt)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 三大对账模块：执行标的池 vs 还款抵充流向 vs 最终结欠净额 */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    {/* 1. 标的项目池 */}
                    <div className="bg-slate-900/70 p-4 rounded-xl border border-slate-800 flex flex-col gap-2">
                      <div className="font-bold text-slate-200 flex items-center justify-between pb-1.5 border-b border-slate-800">
                        <span>一、执行标的清算池</span>
                        <span className="text-[11px] font-medium text-slate-400">应计总额</span>
                      </div>
                      <div className="flex flex-1 flex-col gap-1.5 text-xs leading-[18px]">
                        <div className="flex justify-between text-slate-300">
                          <span>生效裁判借款本金：</span>
                          <span className="font-mono font-medium">￥{formatMoney(result.settlement.principalTarget)}</span>
                        </div>
                        <div className="flex justify-between text-blue-300">
                          <span>案件受理费 (诉讼费)：</span>
                          <span className="font-mono">
                            ￥{formatMoney(result.settlement.litigationFeeTarget)}
                            {!result.litigationFeeInPool && <span className="text-[11px] text-slate-500 ml-1">(已退费，未并入)</span>}
                          </span>
                        </div>
                        <div className="flex justify-between text-blue-300">
                          <span>保全费 / 执行费：</span>
                          <span className="font-mono">￥{formatMoney(result.settlement.preservationFeeTarget)}</span>
                        </div>
                        <div className="flex justify-between text-amber-300">
                          <span>期初历史欠息与罚复利：</span>
                          <span className="font-mono">￥{formatMoney(result.settlement.baseInterestTarget + result.settlement.basePenaltyTarget)}</span>
                        </div>
                        <div className="flex justify-between text-amber-300">
                          <span>期间新发生利息/罚息：</span>
                          <span className="font-mono">￥{formatMoney(result.settlement.newPenaltyTarget)}</span>
                        </div>
                        <div className="flex justify-between text-amber-300">
                          <span>期间新发生复利：</span>
                          <span className="font-mono">￥{formatMoney(result.settlement.newCompoundTarget)}</span>
                        </div>
                        <div className="flex justify-between text-indigo-300">
                          <span>加倍迟延履行利息：</span>
                          <span className="font-mono">￥{formatMoney(result.settlement.delayInterestTarget)}</span>
                        </div>
                        <div className="flex justify-between text-white font-bold pt-1.5 mt-auto border-t border-slate-800 text-xs">
                          <span>应计债务总标的：</span>
                          <span className="font-mono text-emerald-400">￥{formatMoney(result.settlement.totalDebtTarget)}</span>
                        </div>
                      </div>
                    </div>

                    {/* 2. 还款抵充分配汇总 */}
                    <div className="bg-slate-900/70 p-4 rounded-xl border border-slate-800 flex flex-col gap-2">
                      <div className="font-bold text-slate-200 flex items-center justify-between pb-1.5 border-b border-slate-800">
                        <span>二、还款抵充与冲销分配</span>
                        <span className="text-[11px] font-medium text-emerald-400">流水抵扣</span>
                      </div>
                      <div className="flex flex-1 flex-col gap-1.5 text-xs leading-[18px]">
                        <div className="flex justify-between text-slate-300">
                          <span>累计抵充诉讼/保全费：</span>
                          <span className="font-mono text-emerald-400 font-medium">￥{formatMoney(result.settlement.allocatedFeeTotal)}</span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>累计抵充利息/罚复利：</span>
                          <span className="font-mono text-emerald-400 font-medium">￥{formatMoney(result.settlement.allocatedInterestTotal)}</span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>累计抵充借款本金：</span>
                          <span className="font-mono text-emerald-400 font-medium">￥{formatMoney(result.settlement.allocatedPrincipalTotal)}</span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>累计抵充迟延履行金：</span>
                          <span className="font-mono text-emerald-400 font-medium">￥{formatMoney(result.settlement.allocatedDelayTotal)}</span>
                        </div>
                        {result.settlement.surplusTotal > 0 && (
                          <div className="flex justify-between text-purple-300">
                            <span>结清超额溢缴款：</span>
                            <span className="font-mono">￥{formatMoney(result.settlement.surplusTotal)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-white font-bold pt-1.5 mt-auto border-t border-slate-800 text-xs">
                          <span>累计入账还款总额：</span>
                          <span className="font-mono text-emerald-400">￥{formatMoney(result.settlement.totalRepaid)}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 pt-1 leading-relaxed">
                          清偿顺位依据：{result.deductionStrategy === 'COMMERCIAL_PRINCIPAL_FIRST' ? '全额先充本金 -> 欠息 -> 费用 -> 迟延金' : '按民法典第561条：费用 -> 欠息 -> 本金 -> 迟延金'}
                        </div>
                      </div>
                    </div>

                    {/* 3. 最终结欠净额 */}
                    <div className="bg-slate-900/70 p-4 rounded-xl border border-slate-800 flex flex-col gap-2">
                      <div className="font-bold text-slate-200 flex items-center justify-between pb-1.5 border-b border-slate-800">
                        <span>三、最终执行结欠确认</span>
                        <span className="text-[11px] font-medium text-red-400">申请执行净额</span>
                      </div>
                      <div className="flex flex-1 flex-col gap-1.5 text-xs leading-[18px]">
                        <div className="flex justify-between text-slate-300">
                          <span>尚欠借款本金：</span>
                          <span className="font-mono font-medium">￥{formatMoney(result.settlement.remainingPrincipal)}</span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>尚欠诉讼/保全费：</span>
                          <span className="font-mono">￥{formatMoney(result.settlement.remainingFee)}</span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>尚欠利息/罚复利：</span>
                          <span className="font-mono">￥{formatMoney(result.settlement.remainingInterest)}</span>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>尚欠加倍迟延金：</span>
                          <span className="font-mono">￥{formatMoney(result.settlement.remainingDelay)}</span>
                        </div>
                        <div className="flex justify-between text-white font-bold pt-1.5 mt-auto border-t border-slate-800 text-xs">
                          <span>申请执行结欠净额：</span>
                          <span className="font-mono text-red-400 text-sm">￥{formatMoney(result.settlement.netDebtTotal)}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 pt-1 leading-relaxed">
                          {result.settlement.delayTerminated ? (
                            <span className="text-amber-300">★ 迟延金基数归零已熔断，后续不再滋生加倍迟延利息</span>
                          ) : (
                            <span>本金及固定费用清偿日前，迟延金依实际天数持续计提</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 若有单笔还款流水，展示流水逐笔抵充分配明细表 */}
                  {result.settlement.allocations.length > 0 && (
                    <div className="space-y-2 pt-4">
                      <div className="flex flex-col items-start gap-1 sm:flex-row sm:justify-between sm:items-center text-xs font-semibold text-slate-300">
                        <span>银行扣款流水逐笔抵充分配明细清单（共 {result.settlement.allocations.length} 笔）：</span>
                        <span className="text-xs text-slate-500 font-normal">严格按 Waterfall 顺序冲减各项债权</span>
                      </div>
                      <div className="overflow-x-auto rounded-lg border border-slate-800">
                        <table className="min-w-full divide-y divide-slate-800 text-xs text-left">
                          <thead className="bg-slate-950 text-slate-300">
                            <tr>
                              <th className="px-3 py-2.5 text-center w-10 hidden sm:table-cell">序号</th>
                              <th className="px-3 py-2.5">还款日期</th>
                              <th className="px-3 py-2.5 hidden md:table-cell">交易流水号</th>
                              <th className="px-3 py-2.5 text-right">还款金额</th>
                              <th className="px-3 py-2.5 text-right text-blue-300 hidden md:table-cell">抵充费用</th>
                              <th className="px-3 py-2.5 text-right text-amber-300 hidden md:table-cell">抵充欠息</th>
                              <th className="px-3 py-2.5 text-right text-emerald-300">抵充本金</th>
                              <th className="px-3 py-2.5 text-right text-indigo-300 hidden lg:table-cell">抵充迟延金</th>
                              <th className="px-2 sm:px-3 py-2.5 text-right text-slate-400 hidden md:table-cell">溢缴款</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 bg-slate-900/30">
                            {result.settlement.allocations.map((item, idx) => (
                              <tr key={idx} className="hover:bg-slate-800/40">
                                <td className="px-3 py-1.5 text-center text-slate-500 font-mono hidden sm:table-cell">{idx + 1}</td>
                                <td className="px-2 sm:px-3 py-1.5 font-medium text-slate-200">{item.date}</td>
                                <td className="px-3 py-1.5 font-mono text-slate-400 hidden md:table-cell">{item.serialNo || '-'}</td>
                                <td className="px-2 sm:px-3 py-1.5 text-right font-mono font-bold text-white">￥{formatMoney(item.amount)}</td>
                                <td className="px-3 py-1.5 text-right font-mono text-blue-300 hidden md:table-cell">{item.allocatedFee > 0 ? `￥${formatMoney(item.allocatedFee)}` : '-'}</td>
                                <td className="px-3 py-1.5 text-right font-mono text-amber-300 hidden md:table-cell">{(item.allocatedInterest + (item.allocatedPenalty || 0) + (item.allocatedCompound || 0)) > 0 ? `￥${formatMoney(item.allocatedInterest + (item.allocatedPenalty || 0) + (item.allocatedCompound || 0))}` : '-'}</td>
                                <td className="px-2 sm:px-3 py-1.5 text-right font-mono text-emerald-300">{item.allocatedPrincipal > 0 ? `￥${formatMoney(item.allocatedPrincipal)}` : '-'}</td>
                                <td className="px-3 py-1.5 text-right font-mono text-indigo-300 hidden lg:table-cell">{item.allocatedDelay > 0 ? `￥${formatMoney(item.allocatedDelay)}` : '-'}</td>
                                <td className="px-2 sm:px-3 py-1.5 text-right font-mono text-slate-400 hidden md:table-cell">{item.surplusAmount > 0 ? `￥${formatMoney(item.surplusAmount)}` : '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              </Panel>
            )}
          </div>
        )}

        {/* ---------------- 视图 2：内置利率数据中心 ---------------- */}
        {activeTab === 'rates' && (
          <Panel className="p-4 sm:p-6 space-y-5">
            <div className="flex justify-between items-center pb-3 border-b border-slate-800">
              <div>
                <h2 className="text-base font-bold text-white">中国人民银行贷款基准利率及全国银行间 LPR 历史数据库</h2>
                <p className="text-xs text-slate-400 mt-1">
                  涵盖 2000 年至今历次存贷款基准利率调整及 2019 年 8 月以来的全部 LPR 报价，为确定性分段精算提供数据基座。
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="min-w-[600px] w-full table-fixed divide-y divide-slate-800 text-xs">
                  <colgroup><col className="w-[15%]" /><col className="w-[13%]" /><col className="w-[16%]" /><col className="w-[18%]" /><col className="w-[38%]" /></colgroup>
                <thead className="bg-slate-950 text-slate-300">
                  <tr>
                    <th className="px-4 py-3 text-left">生效/公布日期</th>
                    <th className="px-4 py-3 text-left">类型</th>
                    <th className="px-4 py-3 text-right">1年期 / 短期利率 (%)</th>
                    <th className="px-4 py-3 text-right">5年期以上 / 中长期利率 (%)</th>
                    <th className="px-4 py-3 text-left">说明</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 bg-slate-900/40">
                  {RATE_HISTORY.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-800/50">
                      <td className="px-4 py-2.5 font-mono text-slate-200 whitespace-nowrap">{item.date}</td>
                      <td className="px-4 py-2.5">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                          item.type === 'LPR' ? 'bg-blue-900/50 text-blue-300 border border-blue-700/50' : 'bg-purple-900/50 text-purple-300 border border-purple-700/50'
                        }`}>
                          {item.type === 'LPR' ? 'LPR报价' : '央行基准'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-blue-400 font-medium">{item.r1.toFixed(2)}%</td>
                      <td className="px-4 py-2.5 text-right font-mono text-emerald-400 font-medium">{item.r5.toFixed(2)}%</td>
                      <td className="px-4 py-2.5 text-slate-400">{item.remark}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}

        {/* ---------------- 视图 3：司法裁判与算法规则说明 ---------------- */}
        {activeTab === 'guide' && (
          <Panel className="p-4 sm:p-6 space-y-5">
            <div className="pb-3 border-b border-slate-800">
              <h2 className="text-base font-bold text-white">金融借款司法清算核心计算逻辑与裁判依据</h2>
              <p className="text-xs text-slate-400 mt-1">符合《最高人民法院关于审理民间借贷案件适用法律若干问题的规定》及金融借款司法解释标准。</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col gap-2">
                <h3 className="font-bold text-blue-400 text-sm flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> 1. 浮动利率与分段切割原则
                </h3>
                <p className="text-slate-300 leading-[1.75]">
                  若合同约定或法院判决以 <strong>LPR / 央行基准利率</strong> 浮动计息，清算引擎会自动检索基准日至清偿日之间的全部调息节点。对每一个调息周期，严格执行“算头不算尾”法，以当期适用的基准利率加上/减去约定基点（BP）计算实际天数的利息。
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col gap-2">
                <h3 className="font-bold text-amber-400 text-sm flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4" /> 2. 罚息与复利计付口径
                </h3>
                <p className="text-slate-300 leading-[1.75]">
                  逾期罚息通常按借款合同约定利率加收 30%~50%（即上浮 1.3~1.5 倍）。复利则分为“仅对欠付利息计复利”和“对欠付利息及罚息合并计收复利”。本引擎支持动态选择，且计复利利率按当期实际罚息利率执行。
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col gap-2">
                <h3 className="font-bold text-indigo-400 text-sm flex items-center gap-1.5">
                  <Clock className="w-4 h-4" /> 3. 加倍迟延履行利息合规口径 (法释〔2014〕8号)
                </h3>
                <p className="text-slate-300 leading-[1.75]">
                  严格遵循《民事诉讼法》第264条及法释〔2014〕8号第一条：<strong>加倍部分债务利息 = 尚未清偿的生效法律文书确定的除一般债务利息之外的金钱债务 × 日万分之1.75 × 迟延天数</strong>。计息基数仅限借款本金及判决确认的诉讼保全等固定费用，<strong>严禁将一般利息、罚息、复利作为计提基数（杜绝利滚利）</strong>。当冲减结算后本金及固定费用清零时，立即触发<strong>基数归零熔断机制</strong>，日增量置为 0。
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col gap-2">
                <h3 className="font-bold text-purple-400 text-sm flex items-center gap-1.5">
                  <Scale className="w-4 h-4" /> 4. 多模式还款抵充顺序引擎 (Waterfall 机制)
                </h3>
                <p className="text-slate-300 leading-[1.75]">
                  <strong>法定清偿顺序（推荐）</strong>：依《民法典》第561条及法释〔2014〕8号第四条，还款优先冲减费用及实现债权费用，再充一般利息/罚息/复利，最后冲减本金；全部主债权清偿后再冲减加倍迟延利息。<br/>
                  <strong>商业优先冲本模式</strong>：适用于债务重组与协商场景，还款全额优先冲抵尚欠本金，快速降低计息基数以减免罚息，余款再冲罚息利息与迟延金。
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col gap-2 md:col-span-2">
                <h3 className="font-bold text-emerald-400 text-sm flex items-center gap-1.5">
                  <Download className="w-4 h-4" /> 5. 司法级证据链条交付与《执行款分配与结清确认表》
                </h3>
                <p className="text-slate-300 leading-[1.75]">
                  导出的 Excel 文件遵循<strong>司法证据“法院蓝”制式标准</strong>，除分段利息流水外，特别生成独立的《执行款分配与结清确认表》Sheet，包含标的项目池、还款抵充流向统计、最终执行结欠净额及每笔还款流水逐笔抵充分配明细，满足执行立案、庭审质证与破产对账的严苛要求。
                </p>
              </div>
            </div>
          </Panel>
        )}

      </div>

      {/* 大模型配置弹窗 */}
      {isConfigOpen && (
        <React.Suspense fallback={null}>
      <LLMConfigModal
        isOpen={isConfigOpen}
        onClose={() => {
          setIsConfigOpen(false);
          // 弹窗卸载后触发玻璃引擎重拍背景快照，消除 backdrop 重绘残影（同 GlucoFit 解法）
          requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
        }}
        config={llmConfig}
        onSave={(newCfg) => setLlmConfig(newCfg)}
      />
        </React.Suspense>
      )}

      {/* 模型 API 原始输出悬浮窗（实时流日志：请求事件 / 思考过程 / JSON 正文 / 用量 / 错误） */}
      {showApiPanel && (
        <div className="fixed bottom-2 right-2 sm:bottom-6 sm:right-6 z-40 flex flex-col rounded-2xl bg-slate-950/95 border border-slate-700 shadow-2xl overflow-hidden w-[calc(100vw-1rem)] sm:w-[min(720px,calc(100vw-3rem))] h-[min(480px,calc(100dvh-1rem))] sm:h-[min(560px,calc(100dvh-1rem))]">
          {/* 标题栏 */}
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-2 h-2 rounded-full shrink-0 ${apiRunning ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'}`} />
              <span className="text-[13px] font-semibold text-slate-200 truncate">模型 API 原始输出（实时流）</span>
              {apiRunning && apiStartedAt > 0 && (
                <span className="text-[11px] font-mono text-emerald-300 shrink-0">
                  已运行 {Math.max(0, Math.round((apiNow - apiStartedAt) / 1000))}s
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => {
                  const log = apiLogRef.current;
                  if (!log.trim()) {
                    glassAlert('当前暂无可导出的日志内容');
                    return;
                  }
                  const blob = new Blob([log], { type: 'text/plain;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `模型原始输出_${dayjs().format('YYYYMMDD_HHmmss')}.txt`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
                title="将当前原始流日志导出为 txt 文件，便于排查"
                className="inline-flex items-center h-7 px-2.5 text-[11px] font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
              >
                导出
              </button>
              <button
                onClick={() => { apiLogRef.current = ''; apiSectionFlagsRef.current = { reasoning: false, content: false }; setApiLog(''); }}
                className="inline-flex items-center h-7 px-2.5 text-[11px] font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700 transition"
              >
                清空
              </button>
              <button
                onClick={() => setShowApiPanel(false)}
                className="inline-flex items-center h-7 px-2.5 text-[11px] font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700 transition"
              >
                ✕
              </button>
            </div>
          </div>

          {/* 统计条 */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 bg-slate-900/60 border-b border-slate-800/70 text-[11px] font-mono text-slate-400 shrink-0">
            <span>思考 {apiStats.reasoning.toLocaleString()} 字符</span>
            <span>正文 {apiStats.content.toLocaleString()} 字符</span>
            {apiUsage && <span className="text-cyan-400 truncate max-w-[45%]" title={apiUsage}>usage: {apiUsage}</span>}
            {apiRunning && <span className="text-emerald-400 animate-pulse">● 数据流接收中…</span>}
          </div>

          {/* 原始日志体 */}
          <pre
            ref={apiPanelScrollRef}
            className="flex-1 m-0 p-3 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-all text-xs leading-relaxed font-mono text-slate-300"
          >
            {apiLog || '等待发起请求…点击「⚡ 启动真实大模型智能解析与债权清算」后，此处将实时显示模型思考过程与 JSON 原始输出。'}
          </pre>
        </div>
      )}
    </div>
  );
};
