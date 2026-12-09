import {
  CalculationParams,
  CalculationResult,
  CalculationInterval,
  RateMode,
  LPRTerm,
  RepaymentAllocationItem,
  RepaymentRecord,
  SettlementConfirmation,
  AgreementSummary,
  DeductionStrategy,
  DayCountConvention,
  DelayBaseMode
} from './types';
import { RATE_HISTORY } from './rates';
import dayjs from 'dayjs';

/**
 * 严格四舍五入到分（保留两位小数）
 */
export const roundToFen = (num: number): number => {
  if (isNaN(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

/**
 * 30/360 天数算法（同 Excel DAYS360 标准版，每月按30天/年360天，银行借据与司法精算表最常用标准）
 */
export function calculateDays360(startDateStr: string, endDateStr: string): number {
  if (startDateStr === endDateStr) return 0;
  const d1 = dayjs(startDateStr);
  const d2 = dayjs(endDateStr);
  let y1 = d1.year(), m1 = d1.month() + 1, day1 = d1.date();
  let y2 = d2.year(), m2 = d2.month() + 1, day2 = d2.date();

  if (day1 === 31) day1 = 30;
  if (day2 === 31 && day1 >= 30) day2 = 30;

  return (y2 - y1) * 360 + (m2 - m1) * 30 + (day2 - day1);
}

/**
 * 根据计息惯例计算两个日期之间的天数
 */
export function calculateIntervalDays(
  startDateStr: string,
  endDateStr: string,
  convention: DayCountConvention = '30_360'
): number {
  if (startDateStr === endDateStr) return 0;
  if (convention === '30_360') {
    return calculateDays360(startDateStr, endDateStr);
  }
  return dayjs(endDateStr).diff(dayjs(startDateStr), 'day');
}

export class InterestCalculator {
  /**
   * 获取特定日期的基础利率或LPR
   */
  private getHistoricalRate(dateStr: string, mode: RateMode, term: LPRTerm, fixedRate?: number): number {
    if (mode === 'FIXED') {
      return fixedRate || 0;
    }

    const filtered = RATE_HISTORY.filter(item => {
      if (mode === 'BENCHMARK') return item.type === 'BENCHMARK';
      return item.type === 'LPR';
    });

    // 找生效日期小于等于给定日期的最新一条
    for (const item of filtered) {
      if (dateStr >= item.date) {
        return term === '1Y' ? item.r1 : item.r5;
      }
    }
    
    // 若早于历史记录则取最早的一条
    const last = filtered[filtered.length - 1];
    return term === '1Y' ? last.r1 : last.r5;
  }

  /**
   * 执行核心利息测算（严格遵循法释〔2014〕8号与民法典第561条）
   */
  public calculate(params: CalculationParams): CalculationResult {
    const {
      baseDate,
      endDate,
      principal,
      baseInterest = 0,
      basePenalty = 0,
      rateMode,
      lprTerm,
      lprBp = 0,
      lprFloatRatio = 0,
      fixedRate,
      penaltyMultiple = 1.5,
      penaltyRate,
      compoundMode,
      delayInterestEnabled,
      delayBaseMode = 'PRINCIPAL_ONLY',
      executionDueDate,
      // 判决主文通常按“罚息、复利年利率 ÷ 360 × 实际天数”计至实际清偿日，默认采用实际天数/360
      dayCountConvention = 'ACT_360',
      deductionStrategy = 'LEGAL_EXPENSE_FIRST',
      litigationFee = 0,
      preservationFee = 0,
      litigationFeeInPool = true,
      repayments
    } = params;

    // 判决暂计日（baseDate）当天的息费已计入判决确认额，新发生息费自次日起算
    const interestStartDate = dayjs(baseDate).add(1, 'day').format('YYYY-MM-DD');

    if (!baseDate || !endDate || !dayjs(endDate).isAfter(dayjs(interestStartDate))) {
      throw new Error('无效的日期范围');
    }

    const cleanPrincipal = roundToFen(principal);
    const cleanBaseInterest = roundToFen(baseInterest);
    const cleanBasePenalty = roundToFen(basePenalty);
    const cleanLitigationFee = roundToFen(litigationFee);
    const cleanPreservationFee = roundToFen(preservationFee);
    // 诉讼费已由法院退还原告时，仅列示、不并入执行款清偿标的池
    const cleanLitigationFeeInPool = litigationFeeInPool ? cleanLitigationFee : 0;
    const cleanFixedFees = roundToFen(cleanLitigationFeeInPool + cleanPreservationFee);

    // 1. 筛选生效的判决后银行扣款/还款流水记录
    const activeRepayments = (repayments || []).filter(r => 
      r.selected !== false &&
      dayjs(r.date).isAfter(dayjs(baseDate)) &&
      (dayjs(r.date).isBefore(dayjs(endDate)) || dayjs(r.date).isSame(dayjs(endDate)))
    ).sort((a, b) => a.date.localeCompare(b.date));

    // 整理分段切分节点（含利率调整日、借款人还款日及履行期届满日）
    const dateCutPoints = new Set<string>([interestStartDate, endDate]);
    RATE_HISTORY.forEach(r => {
      if (dayjs(r.date).isAfter(dayjs(interestStartDate)) && dayjs(r.date).isBefore(dayjs(endDate))) {
        if (rateMode === 'LPR' && r.type === 'LPR') dateCutPoints.add(r.date);
        if (rateMode === 'BENCHMARK' && r.type === 'BENCHMARK') dateCutPoints.add(r.date);
      }
    });

    // 注入还款节点切分
    activeRepayments.forEach(r => {
      dateCutPoints.add(r.date);
    });

    // 注入履行期届满日切分（确保加倍迟延履行金精确从届满日起算）
    if (executionDueDate && !dayjs(executionDueDate).isBefore(dayjs(interestStartDate)) && dayjs(executionDueDate).isBefore(dayjs(endDate))) {
      dateCutPoints.add(executionDueDate);
    }

    const sortedDates = Array.from(dateCutPoints).sort();
    const intervals: CalculationInterval[] = [];

    let totalPenalty = 0;
    let totalCompound = 0;
    let totalDelay = 0;
    let totalDays = 0;

    // 状态机变量追踪
    let currentPrincipal = cleanPrincipal;
    let currentFee = cleanFixedFees;
    let accumulatedInterest = roundToFen(cleanBaseInterest + cleanBasePenalty);
    // 利息池内部细分：用于区分复利计收范围，且不把已计提复利再滚入基数（复利不计复利）
    let accruedInterestOnly = cleanBaseInterest;   // 一般利息（仅此部分作为复利基数）
    let accruedPenaltyBase = cleanBasePenalty;     // 基准日前欠付罚息（上游未拆分时含基准日前复利）
    let accruedCompoundOnly = 0;                   // 期间新发生复利（不滚入复利基数）
    let accumulatedDelay = 0;

    /**
     * 按回单原始分类定向冲减利息池：一般利息 / 罚息 / 复利分别落到各自子项。
     * 复利冲减优先消耗期间新发生复利，不足部分再冲减基准日前合并罚息池。
     */
    const deductInterestByReceipt = (general: number, penalty: number, compound: number) => {
      const g = roundToFen(Math.min(Math.max(0, general), accruedInterestOnly));
      accruedInterestOnly = roundToFen(accruedInterestOnly - g);

      const p = roundToFen(Math.min(Math.max(0, penalty), accruedPenaltyBase));
      accruedPenaltyBase = roundToFen(accruedPenaltyBase - p);

      let c = roundToFen(Math.min(Math.max(0, compound), accruedCompoundOnly));
      accruedCompoundOnly = roundToFen(accruedCompoundOnly - c);
      const compoundRest = roundToFen(Math.max(0, compound) - c);
      let pExtra = 0;
      if (compoundRest > 0) {
        // 回单列“复利”但判决核定复利为 0 时，超出部分实际冲减罚息池，分项应记为罚息而非复利
        pExtra = roundToFen(Math.min(compoundRest, accruedPenaltyBase));
        accruedPenaltyBase = roundToFen(accruedPenaltyBase - pExtra);
      }

      const total = roundToFen(g + p + pExtra + c);
      accumulatedInterest = roundToFen(Math.max(0, accumulatedInterest - total));
      return { interest: g, penalty: roundToFen(p + pExtra), compound: c, total };
    };

    /**
     * 无回单分类（或回单分类后的剩余款）按一般利息 -> 罚息 -> 复利顺序冲减，
     * 并返回实际冲减的分项金额，保证抵充分配流水可逐项回算。
     */
    const applyInterestDeduction = (deducted: number) => {
      if (accumulatedInterest <= 0 || deducted <= 0) {
        return { interest: 0, penalty: 0, compound: 0, total: 0 };
      }
      let rem = deducted;
      const g = roundToFen(Math.min(rem, accruedInterestOnly));
      rem = roundToFen(rem - g);
      const p = roundToFen(Math.min(rem, accruedPenaltyBase));
      rem = roundToFen(rem - p);
      const c = roundToFen(Math.min(rem, accruedCompoundOnly));
      rem = roundToFen(rem - c);

      accruedInterestOnly = roundToFen(accruedInterestOnly - g);
      accruedPenaltyBase = roundToFen(accruedPenaltyBase - p);
      accruedCompoundOnly = roundToFen(accruedCompoundOnly - c);
      const total = roundToFen(g + p + c);
      accumulatedInterest = roundToFen(Math.max(0, accumulatedInterest - total));
      return { interest: g, penalty: p, compound: c, total };
    };

    // 统计各类别累计冲减额
    let totalRepaid = 0;
    let totalRepaidPrincipal = 0;
    let totalRepaidFee = 0;
    let totalRepaidInterest = 0;
    let totalRepaidDelay = 0;
    let totalSurplus = 0;

    const allocations: RepaymentAllocationItem[] = [];

    // 聚合同一日期的还款明细流水列表
    const repaymentByDate = new Map<string, typeof activeRepayments>();
    activeRepayments.forEach(r => {
      const list = repaymentByDate.get(r.date) || [];
      list.push(r);
      repaymentByDate.set(r.date, list);
    });

    // 单笔还款执行 Waterfall 抵充引擎
    const executeWaterfallDeduction = (repList: typeof activeRepayments) => {
      let nodeRepaidTotal = 0;
      let nodeRepaidFee = 0;
      let nodeRepaidInterest = 0;
      let nodeRepaidPrincipal = 0;
      let nodeRepaidDelay = 0;

      for (const r of repList) {
        const amount = roundToFen(r.totalAmount || (r.principal + r.interest + r.penalty + r.compound) || 0);
        let rem = amount;
        let allocFee = 0;
        let allocInterest = 0;
        let allocPenalty = 0;
        let allocCompound = 0;
        let allocPrincipal = 0;
        let allocDelay = 0;
        let surplus = 0;

        // A. 回单原始分类优先：银行回单载明的本金/利息/罚息/复利是判决已采信的证据事实，
        //    不得以程序自设的清偿顺序覆盖。回单分类不足或缺失的部分，才进入 B 段 Waterfall。
        const receiptPrincipal = roundToFen(r.principal || 0);
        const receiptInterest = roundToFen(r.interest || 0);
        const receiptPenalty = roundToFen(r.penalty || 0);
        const receiptCompound = roundToFen(r.compound || 0);
        const hasReceiptSplit = roundToFen(receiptPrincipal + receiptInterest + receiptPenalty + receiptCompound) > 0;

        if (hasReceiptSplit) {
          if (currentPrincipal > 0 && rem > 0 && receiptPrincipal > 0) {
            allocPrincipal = roundToFen(Math.min(rem, receiptPrincipal, currentPrincipal));
            rem = roundToFen(rem - allocPrincipal);
            currentPrincipal = roundToFen(currentPrincipal - allocPrincipal);
          }
          if (rem > 0) {
            const wantG = Math.min(rem, receiptInterest);
            const wantP = Math.min(Math.max(0, rem - wantG), receiptPenalty);
            const wantC = Math.min(Math.max(0, rem - wantG - wantP), receiptCompound);
            const parts = deductInterestByReceipt(wantG, wantP, wantC);
            allocInterest = parts.interest;
            allocPenalty = parts.penalty;
            allocCompound = parts.compound;
            rem = roundToFen(rem - parts.total);
          }
        }

        // B. 剩余款按选定清偿策略抵充
        if (rem > 0) {
          const waterfallInterest = () => {
            if (accumulatedInterest <= 0 || rem <= 0) return;
            const parts = applyInterestDeduction(rem);
            allocInterest = roundToFen(allocInterest + parts.interest);
            allocPenalty = roundToFen(allocPenalty + parts.penalty);
            allocCompound = roundToFen(allocCompound + parts.compound);
            rem = roundToFen(rem - parts.total);
          };

          if (deductionStrategy === 'LEGAL_EXPENSE_FIRST') {
            // 选项 1：法定清偿顺序（《民法典》第561条及法释〔2014〕8号第四条）
            // 先费用及实现债权的费用 -> 再一般利息/罚息/复利 -> 最后本金 -> 加倍迟延履行利息
            if (currentFee > 0 && rem > 0) {
              allocFee = roundToFen(Math.min(rem, currentFee));
              rem = roundToFen(rem - allocFee);
              currentFee = roundToFen(currentFee - allocFee);
            }
            waterfallInterest();
            if (currentPrincipal > 0 && rem > 0) {
              const p = roundToFen(Math.min(rem, currentPrincipal));
              allocPrincipal = roundToFen(allocPrincipal + p);
              rem = roundToFen(rem - p);
              currentPrincipal = roundToFen(currentPrincipal - p);
            }
          } else {
            // 选项 2：商业优先冲本模式（协商重组场景）
            if (currentPrincipal > 0 && rem > 0) {
              const p = roundToFen(Math.min(rem, currentPrincipal));
              allocPrincipal = roundToFen(allocPrincipal + p);
              rem = roundToFen(rem - p);
              currentPrincipal = roundToFen(currentPrincipal - p);
            }
            waterfallInterest();
            if (currentFee > 0 && rem > 0) {
              allocFee = roundToFen(Math.min(rem, currentFee));
              rem = roundToFen(rem - allocFee);
              currentFee = roundToFen(currentFee - allocFee);
            }
          }

          if (accumulatedDelay > 0 && rem > 0) {
            allocDelay = roundToFen(Math.min(rem, accumulatedDelay));
            rem = roundToFen(rem - allocDelay);
            accumulatedDelay = roundToFen(accumulatedDelay - allocDelay);
          }
          if (rem > 0) {
            surplus = rem;
          }
        }

        const allocInterestTotal = roundToFen(allocInterest + allocPenalty + allocCompound);

        nodeRepaidTotal = roundToFen(nodeRepaidTotal + amount);
        nodeRepaidFee = roundToFen(nodeRepaidFee + allocFee);
        nodeRepaidInterest = roundToFen(nodeRepaidInterest + allocInterestTotal);
        nodeRepaidPrincipal = roundToFen(nodeRepaidPrincipal + allocPrincipal);
        nodeRepaidDelay = roundToFen(nodeRepaidDelay + allocDelay);

        totalRepaid = roundToFen(totalRepaid + amount);
        totalRepaidFee = roundToFen(totalRepaidFee + allocFee);
        totalRepaidInterest = roundToFen(totalRepaidInterest + allocInterestTotal);
        totalRepaidPrincipal = roundToFen(totalRepaidPrincipal + allocPrincipal);
        totalRepaidDelay = roundToFen(totalRepaidDelay + allocDelay);
        totalSurplus = roundToFen(totalSurplus + surplus);

        allocations.push({
          date: r.date,
          serialNo: r.serialNo,
          amount,
          allocatedFee: allocFee,
          allocatedInterest: allocInterest,
          allocatedPenalty: allocPenalty,
          allocatedCompound: allocCompound,
          allocatedPrincipal: allocPrincipal,
          allocatedDelay: allocDelay,
          surplusAmount: surplus
        });
      }

      return {
        nodeRepaidTotal,
        nodeRepaidFee,
        nodeRepaidInterest,
        nodeRepaidPrincipal,
        nodeRepaidDelay
      };
    };

    let delayTerminatedGlobal = false;

    // 逐段测算
    const yearDenominator = (dayCountConvention === 'ACT_365' ? 365 : 360);

    for (let i = 0; i < sortedDates.length - 1; i++) {
      const start = sortedDates[i];
      const end = sortedDates[i + 1];
      const days = calculateIntervalDays(start, end, dayCountConvention);
      totalDays += days;

      // 1. 如果当前节点起始点存在借款人还款事件，调用 Waterfall 抵充引擎冲减
      let repaymentNodeStats: {
        nodeRepaidTotal: number;
        nodeRepaidFee: number;
        nodeRepaidInterest: number;
        nodeRepaidPrincipal: number;
        nodeRepaidDelay: number;
      } | null = null;

      let eventDesc: string | undefined = undefined;

      if (repaymentByDate.has(start)) {
        const repList = repaymentByDate.get(start)!;
        repaymentNodeStats = executeWaterfallDeduction(repList);

        const descParts: string[] = [];
        if (repaymentNodeStats.nodeRepaidFee > 0) descParts.push(`冲费用￥${repaymentNodeStats.nodeRepaidFee.toFixed(2)}`);
        if (repaymentNodeStats.nodeRepaidInterest > 0) descParts.push(`冲欠息￥${repaymentNodeStats.nodeRepaidInterest.toFixed(2)}`);
        if (repaymentNodeStats.nodeRepaidPrincipal > 0) descParts.push(`冲本金￥${repaymentNodeStats.nodeRepaidPrincipal.toFixed(2)}`);
        if (repaymentNodeStats.nodeRepaidDelay > 0) descParts.push(`冲迟延金￥${repaymentNodeStats.nodeRepaidDelay.toFixed(2)}`);

        eventDesc = `还款抵扣 (共入账￥${repaymentNodeStats.nodeRepaidTotal.toFixed(2)}: ${descParts.join('，') || '全额冲抵'})`;
      } else if (i === 0) {
        eventDesc = '期初确认';
      } else if (executionDueDate && start === executionDueDate) {
        eventDesc = '履行期届满 (加倍金起算)';
      } else {
        eventDesc = '利率分段调整';
      }

      if (executionDueDate && start === executionDueDate && !eventDesc.includes('履行期届满')) {
        eventDesc += ' · 履行期届满';
      }

      // 2. 利率计算
      const baseRate = this.getHistoricalRate(start, rateMode, lprTerm, fixedRate);
      let actualContractRate = baseRate;
      if (rateMode === 'LPR') {
        actualContractRate = (baseRate + (lprBp / 100)) * (1 + lprFloatRatio / 100);
      }
      // 判决附表二载明“罚息、复利年利率”时直接采用判决调减后的利率，禁止用合同罚息利率或基准利率×上浮倍数反推
      const appliedPenaltyRate = (Number.isFinite(penaltyRate) && (penaltyRate as number) > 0)
        ? (penaltyRate as number)
        : actualContractRate * penaltyMultiple;

      // 3. 罚息计算: 天数 / 年基准天数，按冲减后本金计算
      let periodPenalty = 0;
      if (currentPrincipal > 0) {
        periodPenalty = roundToFen(currentPrincipal * (appliedPenaltyRate / 100) * (days / yearDenominator));
      }

      // 4. 复利计算: 判决口径为“复利以尚欠利息为基数”，基数不因新发生罚息/复利而放大
      let periodCompound = 0;
      let compoundBaseUsed = 0;
      if (compoundMode !== 'NONE') {
        if (compoundMode === 'INT_ONLY') {
          // 仅对一般利息计复利（不含罚息，也不含已计提复利）
          compoundBaseUsed = accruedInterestOnly;
        } else if (compoundMode === 'INT_AND_PENALTY') {
          // 对一般利息与欠付罚息计复利（已计提复利不再滚入基数）
          compoundBaseUsed = roundToFen(accruedInterestOnly + accruedPenaltyBase);
        }
        if (compoundBaseUsed > 0) {
          periodCompound = roundToFen(compoundBaseUsed * (appliedPenaltyRate / 100) * (days / yearDenominator));
        }
      }

      // 5. 迟延履行金合规化改造（严格遵循法释〔2014〕8号第一条）
      // 法释〔2014〕8号第一条：加倍部分债务利息=尚未清偿的生效法律文书确定的除一般债务利息之外的金钱债务×日万分之1.75×迟延履行期间
      // 模式 A（PRINCIPAL_ONLY）：仅以尚欠本金为基数（司法实践主流：本金清零即彻底终止迟延金）
      // 模式 B（PRINCIPAL_AND_FEES）：本金余额 + 判决确认的诉讼保全等固定费用余额（严格法释8号理论口径）
      const delayBaseRaw = (delayBaseMode === 'PRINCIPAL_AND_FEES')
        ? roundToFen(Math.max(0, currentPrincipal + currentFee))
        : roundToFen(Math.max(0, currentPrincipal));

      const isDelayTerminated = (delayBaseRaw <= 0);
      if (isDelayTerminated && currentPrincipal <= 0) {
        delayTerminatedGlobal = true;
      }

      let periodDelay = 0;
      let delayDaysUsed = 0;
      let isDelayEffective = false;
      if (delayInterestEnabled) {
        isDelayEffective = executionDueDate
          ? (dayjs(start).isAfter(dayjs(executionDueDate)) || dayjs(start).isSame(dayjs(executionDueDate)))
          : true;

        if (isDelayEffective) {
          if (!isDelayTerminated) {
            // 基数未归零，按法定基数计收日万分之1.75
            // 司法实践中，加倍迟延履行金自起算日算至清偿日通常含首尾两日
            delayDaysUsed = (dayCountConvention === '30_360' && executionDueDate && start === executionDueDate && delayBaseMode === 'PRINCIPAL_ONLY')
              ? (days + 1)
              : days;
            periodDelay = roundToFen(delayBaseRaw * 0.000175 * delayDaysUsed);
          } else {
            // 基数归零熔断机制：属于加倍迟延金计息基数的部分清零时，立即停止计提，增量置为 0
            periodDelay = 0;
            if (!eventDesc.includes('迟延金停止计提')) {
              eventDesc += ' [本金及固定费用已清偿，迟延金停止计提]';
            }
          }
        }
      }
      // 迟延履行期间未起算时，迟延金基数按 0 展示，避免被误读为“已计提但漏加”
      const delayBaseDisplay = (isDelayEffective && !isDelayTerminated) ? delayBaseRaw : 0;

      // 将本段产生的新罚息、新复利滚入累计池；新罚息不再并入复利基数
      accumulatedInterest = roundToFen(accumulatedInterest + periodPenalty + periodCompound);
      accruedPenaltyBase = roundToFen(accruedPenaltyBase + periodPenalty);
      accruedCompoundOnly = roundToFen(accruedCompoundOnly + periodCompound);
      accumulatedDelay = roundToFen(accumulatedDelay + periodDelay);

      const subtotal = roundToFen(periodPenalty + periodCompound + periodDelay);
      totalPenalty = roundToFen(totalPenalty + periodPenalty);
      totalCompound = roundToFen(totalCompound + periodCompound);
      totalDelay = roundToFen(totalDelay + periodDelay);

      intervals.push({
        start,
        end,
        days,
        baseRate,
        penaltyRate: appliedPenaltyRate,
        principal: roundToFen(currentPrincipal),
        interest: periodPenalty,
        compound: periodCompound,
        compoundBase: compoundBaseUsed,
        delay: periodDelay,
        subtotal,
        eventDesc,
        delayBase: delayBaseDisplay,
        delayDays: delayDaysUsed,
        isDelayTerminated,
        repaidTotal: repaymentNodeStats ? repaymentNodeStats.nodeRepaidTotal : undefined,
        repaidFee: repaymentNodeStats && repaymentNodeStats.nodeRepaidFee > 0 ? repaymentNodeStats.nodeRepaidFee : undefined,
        repaidInterest: repaymentNodeStats && repaymentNodeStats.nodeRepaidInterest > 0 ? repaymentNodeStats.nodeRepaidInterest : undefined,
        repaidPrincipal: repaymentNodeStats && repaymentNodeStats.nodeRepaidPrincipal > 0 ? repaymentNodeStats.nodeRepaidPrincipal : undefined,
        repaidDelay: repaymentNodeStats && repaymentNodeStats.nodeRepaidDelay > 0 ? repaymentNodeStats.nodeRepaidDelay : undefined,
        remainingPrincipal: roundToFen(currentPrincipal)
      });
    }

    // 检查截止日 (endDate) 是否有还款
    if (repaymentByDate.has(endDate)) {
      executeWaterfallDeduction(repaymentByDate.get(endDate)!);
    }

    // 结欠计算与总标的池
    const remainingPrincipal = roundToFen(Math.max(0, currentPrincipal));
    const remainingFee = roundToFen(Math.max(0, currentFee));
    const remainingInterest = roundToFen(Math.max(0, accumulatedInterest));
    const remainingDelay = roundToFen(Math.max(0, accumulatedDelay));

    // 债权执行标的总应计金额（生效裁判确认本金及费用 + 期初欠息 + 期间新产生罚复利与加倍迟延金）
    const totalDebt = roundToFen(
      cleanPrincipal +
      cleanLitigationFeeInPool +
      cleanPreservationFee +
      cleanBaseInterest +
      cleanBasePenalty +
      totalPenalty +
      totalCompound +
      totalDelay
    );

    // 扣减还款后的最终结欠债权净额（申请执行标的）
    const netDebt = roundToFen(remainingPrincipal + remainingFee + remainingInterest + remainingDelay);
    const isFullySettled = (netDebt === 0);

    const settlement: SettlementConfirmation = {
      deductionStrategy,
      principalTarget: cleanPrincipal,
      litigationFeeTarget: cleanLitigationFee,
      preservationFeeTarget: cleanPreservationFee,
      totalFixedDebtTarget: cleanFixedFees + cleanPrincipal,
      baseInterestTarget: cleanBaseInterest,
      basePenaltyTarget: cleanBasePenalty,
      newPenaltyTarget: totalPenalty,
      newCompoundTarget: totalCompound,
      delayInterestTarget: totalDelay,
      totalDebtTarget: totalDebt,
      totalRepaid,
      allocatedFeeTotal: totalRepaidFee,
      allocatedInterestTotal: totalRepaidInterest,
      allocatedPrincipalTotal: totalRepaidPrincipal,
      allocatedDelayTotal: totalRepaidDelay,
      surplusTotal: totalSurplus,
      remainingFee,
      remainingPrincipal,
      remainingInterest,
      remainingDelay,
      netDebtTotal: netDebt,
      isFullySettled,
      delayTerminated: delayTerminatedGlobal || (remainingPrincipal <= 0 && remainingFee <= 0),
      allocations
    };

    return {
      totalDays,
      principal: remainingPrincipal,
      newPenalty: totalPenalty,
      newCompound: totalCompound,
      delayInterest: totalDelay,
      totalDebt,
      totalRepaid,
      totalRepaidPrincipal,
      totalRepaidFee,
      totalRepaidInterest,
      totalRepaidDelay,
      netDebt,
      litigationFee: cleanLitigationFee,
      litigationFeeInPool,
      preservationFee: cleanPreservationFee,
      dayCountConvention,
      delayTerminated: settlement.delayTerminated,
      deductionStrategy,
      settlement,
      intervals
    };
  }
}

/**
 * 归一化贷款协议号/借据号：去除斜杠、反斜杠、连字符与所有空白
 * (回单借据号常写作 811032383950/002，附表协议号为 811032383950002，归一化后即可匹配)
 */
export function normalizeAgreementNo(raw?: string | null): string {
  if (!raw) return '';
  return String(raw).replace(/[\s/\\\-－—／]/g, '').trim();
}

/**
 * 分协议号计算的单笔贷款输入要素
 */
export interface AgreementLoanInput {
  /** 贷款协议号 (归一化格式) */
  agreementNo: string;
  /** 该协议贷款本金 (元) */
  principal: number;
  /** 该协议基准日前暂计利息 (元) */
  baseInterest?: number;
  /** 该协议基准日前暂计罚息+复利 (元) */
  basePenalty?: number;
  /** 该协议贷款年利率 (%) */
  annualRate?: number;
  /** 该协议罚息复利年利率 (%)，与 annualRate 同时存在时换算为上浮倍数 */
  penaltyRate?: number;
  /** 该协议截息日期 (YYYY-MM-DD) */
  cutoffDate?: string;
}

/**
 * 分协议号计算产物
 */
export interface AgreementCalcResult {
  agreementNo: string;
  params: CalculationParams;
  result: CalculationResult;
}

/**
 * 多协议案件分协议独立测算引擎：
 * 同一被告名下每笔贷款（协议号）使用各自的本金/息费/利率，并仅匹配归属该协议号的还款流水，
 * 独立执行完整的分段计息与 Waterfall 抵充后，再汇总为客户级合并结果。
 * 诉讼费/保全费为客户级合并债务，不参与各协议内部抵充，仅在合并层保留与结转。
 */
export function calculatePerAgreement(
  baseParams: CalculationParams,
  loans: AgreementLoanInput[],
  repayments: RepaymentRecord[]
): { perAgreement: AgreementCalcResult[]; merged: CalculationResult } {
  const calculator = new InterestCalculator();
  const perAgreement: AgreementCalcResult[] = [];

  for (const loan of loans) {
    const no = normalizeAgreementNo(loan.agreementNo);
    const matched = repayments.filter(r => normalizeAgreementNo(r.agreementNo) === no && no !== '');

    // 协议专属罚息倍数：附表同时载明协议年利率与罚息复利利率时按比值换算 (如 9.135/6.09 = 1.5)
    let penaltyMultiple = baseParams.penaltyMultiple;
    if (loan.penaltyRate && loan.annualRate) {
      penaltyMultiple = Math.round((loan.penaltyRate / loan.annualRate) * 10000) / 10000;
    }

    // 协议自载年利率的优先级高于全局计息模式：
    // 附表若已载明该协议执行年利率，则直接作为本协议固定利率，避免在 LPR/基准模式下被整体忽略。
    const hasOwnRate = Number.isFinite(loan.annualRate) && (loan.annualRate as number) > 0;

    const loanParams: CalculationParams = {
      ...baseParams,
      baseDate: loan.cutoffDate || baseParams.baseDate,
      rateMode: hasOwnRate ? 'FIXED' : baseParams.rateMode,
      principal: roundToFen(loan.principal),
      baseInterest: roundToFen(loan.baseInterest || 0),
      basePenalty: roundToFen(loan.basePenalty || 0),
      // 诉讼费/保全费为客户级合并债务，不在协议层抵充
      litigationFee: 0,
      preservationFee: 0,
      fixedRate: hasOwnRate ? (loan.annualRate as number) : baseParams.fixedRate,
      penaltyMultiple,
      // 附表二末列“罚息、复利年利率”为判决调整后的适用利率，直接采用
      penaltyRate: loan.penaltyRate,
      repayments: matched,
    };

    const loanResult = calculator.calculate(loanParams);

    // 标记分段与抵充分配记录归属协议号
    loanResult.intervals = loanResult.intervals.map(iv => ({ ...iv, agreementNo: no }));
    loanResult.settlement = {
      ...loanResult.settlement,
      allocations: loanResult.settlement.allocations.map(a => ({ ...a, agreementNo: no })),
    };

    perAgreement.push({ agreementNo: no, params: loanParams, result: loanResult });
  }

  const merged = mergeAgreementCalcResults(baseParams, perAgreement);
  return { perAgreement, merged };
}

/**
 * 将各协议独立测算结果汇总为客户级合并结果 (各协议结果逐项加总，诉讼/保全费在客户层结转)
 */
export function mergeAgreementCalcResults(
  baseParams: CalculationParams,
  perAgreement: AgreementCalcResult[]
): CalculationResult {
  const sum = (pick: (r: CalculationResult) => number) =>
    roundToFen(perAgreement.reduce((acc, item) => acc + (pick(item.result) || 0), 0));

  const cleanLitigationFee = roundToFen(baseParams.litigationFee || 0);
  const cleanPreservationFee = roundToFen(baseParams.preservationFee || 0);
  const litigationFeeInPool = baseParams.litigationFeeInPool !== false;
  const cleanLitigationFeeInPool = litigationFeeInPool ? cleanLitigationFee : 0;
  const clientFees = roundToFen(cleanLitigationFeeInPool + cleanPreservationFee);

  const firstSettlement = perAgreement[0].result.settlement;

  // 汇总分协议抵充分配流水（按日期排序）
  const allocations: RepaymentAllocationItem[] = perAgreement
    .flatMap(item => item.result.settlement.allocations)
    .sort((a, b) => a.date.localeCompare(b.date));

  // 各协议结清后的溢缴款，按法定清偿顺序（费用优先）抵充客户级诉讼费/保全费，
  // 剩余未抵部分才继续计入执行结欠净额。
  const agreementSurplus = sum(r => r.settlement.surplusTotal);
  const surplusAppliedToFee = roundToFen(Math.min(clientFees, agreementSurplus));
  const remainingFee = roundToFen(clientFees - surplusAppliedToFee);
  const allocatedFeeTotal = roundToFen(
    sum(r => r.settlement.allocatedFeeTotal) + surplusAppliedToFee
  );
  const netDebt = roundToFen(sum(r => r.netDebt) + remainingFee);
  const totalDebt = roundToFen(sum(r => r.totalDebt) + clientFees);

  const settlement: SettlementConfirmation = {
    ...firstSettlement,
    principalTarget: sum(r => r.settlement.principalTarget),
    litigationFeeTarget: cleanLitigationFee,
    preservationFeeTarget: cleanPreservationFee,
    totalFixedDebtTarget: roundToFen(sum(r => r.settlement.principalTarget) + clientFees),
    baseInterestTarget: sum(r => r.settlement.baseInterestTarget),
    basePenaltyTarget: sum(r => r.settlement.basePenaltyTarget),
    newPenaltyTarget: sum(r => r.settlement.newPenaltyTarget),
    newCompoundTarget: sum(r => r.settlement.newCompoundTarget),
    delayInterestTarget: sum(r => r.settlement.delayInterestTarget),
    totalDebtTarget: totalDebt,
    totalRepaid: sum(r => r.settlement.totalRepaid),
    allocatedFeeTotal,
    allocatedInterestTotal: sum(r => r.settlement.allocatedInterestTotal),
    allocatedPrincipalTotal: sum(r => r.settlement.allocatedPrincipalTotal),
    allocatedDelayTotal: sum(r => r.settlement.allocatedDelayTotal),
    surplusTotal: roundToFen(agreementSurplus - surplusAppliedToFee),
    remainingFee,
    remainingPrincipal: sum(r => r.settlement.remainingPrincipal),
    remainingInterest: sum(r => r.settlement.remainingInterest),
    remainingDelay: sum(r => r.settlement.remainingDelay),
    netDebtTotal: netDebt,
    isFullySettled: netDebt === 0 && remainingFee === 0,
    // 所有协议的迟延金基数均已熔断时才视为客户级熔断
    delayTerminated: perAgreement.every(item => item.result.settlement.delayTerminated),
    allocations,
  };

  const summaries: AgreementSummary[] = perAgreement.map(item => ({
    agreementNo: item.agreementNo,
    principalTarget: item.result.settlement.principalTarget,
    baseInterest: item.result.settlement.baseInterestTarget,
    basePenalty: item.result.settlement.basePenaltyTarget,
    newPenalty: item.result.newPenalty,
    newCompound: item.result.newCompound,
    delayInterest: item.result.delayInterest,
    totalRepaid: item.result.totalRepaid,
    totalDebt: item.result.totalDebt,
    netDebt: item.result.netDebt,
  }));

  return {
    totalDays: sum(r => r.totalDays),
    principal: sum(r => r.principal),
    newPenalty: sum(r => r.newPenalty),
    newCompound: sum(r => r.newCompound),
    delayInterest: sum(r => r.delayInterest),
    totalDebt,
    totalRepaid: sum(r => r.totalRepaid),
    totalRepaidPrincipal: sum(r => r.totalRepaidPrincipal),
    totalRepaidFee: allocatedFeeTotal,
    totalRepaidInterest: sum(r => r.totalRepaidInterest),
    totalRepaidDelay: sum(r => r.totalRepaidDelay),
    netDebt,
    litigationFee: cleanLitigationFee,
    litigationFeeInPool,
    preservationFee: cleanPreservationFee,
    dayCountConvention: baseParams.dayCountConvention || 'ACT_360',
    delayTerminated: settlement.delayTerminated,
    deductionStrategy: baseParams.deductionStrategy || 'LEGAL_EXPENSE_FIRST',
    perAgreement: summaries,
    settlement,
    intervals: perAgreement.flatMap(item => item.result.intervals),
  };
}
