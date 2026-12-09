import { describe, expect, it } from 'vitest';
import { InterestCalculator, calculatePerAgreement } from './calculator';
import { CalculationParams, RepaymentRecord } from './types';

const base: Omit<CalculationParams, 'principal' | 'repayments'> = {
  // baseDate 为判决暂计日，计息自次日起算；取 2022-12-31 使区间恰为 360 天
  baseDate: '2022-12-31',
  endDate: '2024-01-01',
  baseInterest: 0,
  basePenalty: 0,
  rateMode: 'FIXED',
  lprTerm: '1Y',
  lprBp: 0,
  lprFloatRatio: 0,
  fixedRate: 6,
  penaltyMultiple: 1.5,
  compoundMode: 'NONE',
  delayInterestEnabled: false,
  dayCountConvention: '30_360',
  deductionStrategy: 'LEGAL_EXPENSE_FIRST',
  litigationFee: 1000,
  preservationFee: 500,
};

function repayment(id: string, agreementNo: string, date: string, totalAmount: number): RepaymentRecord {
  return {
    id,
    serialNo: id,
    date,
    principal: 0,
    interest: 0,
    penalty: 0,
    compound: 0,
    totalAmount,
    selected: true,
    agreementNo,
  };
}

describe('mergeAgreementCalcResults 溢缴款抵充客户级费用', () => {
  it('多协议结清后的溢缴款优先抵充诉讼费/保全费', () => {
    const { merged, perAgreement } = calculatePerAgreement(
      { ...base, principal: 0, repayments: [] },
      [
        { agreementNo: 'A1', principal: 10000, annualRate: 6 },
        { agreementNo: 'A2', principal: 20000, annualRate: 6 },
      ],
      [repayment('r1', 'A1', '2023-06-01', 10500), repayment('r2', 'A2', '2023-06-01', 21000)]
    );

    // 两协议结清后合计溢缴 375 元，应抵充 1500 元客户级费用
    const agreementSurplus = perAgreement.reduce((acc, p) => acc + p.result.settlement.surplusTotal, 0);
    expect(Math.round(agreementSurplus * 100) / 100).toBe(375);

    expect(merged.settlement.allocatedFeeTotal).toBe(375);
    expect(merged.totalRepaidFee).toBe(375);
    expect(merged.settlement.remainingFee).toBe(1125);
    expect(merged.settlement.surplusTotal).toBe(0);
    expect(merged.netDebt).toBe(1125);
    expect(merged.settlement.netDebtTotal).toBe(1125);
    expect(merged.settlement.isFullySettled).toBe(false);
  });

  it('单协议溢缴款在协议层即完成费用抵充（回归基线）', () => {
    const result = new InterestCalculator().calculate({
      ...base,
      principal: 10000,
      repayments: [repayment('r1', 'A1', '2023-06-01', 13000)],
    });

    expect(result.settlement.allocatedFeeTotal).toBe(1500);
    expect(result.totalRepaidFee).toBe(1500);
    expect(result.netDebt).toBe(0);
    expect(result.settlement.surplusTotal).toBe(1125);
  });
});

describe('compoundMode 模式差异', () => {
  it('INT_ONLY 仅对一般利息计复利，INT_AND_PENALTY 额外包含基准日前罚息', () => {
    const calc = (compoundMode: 'NONE' | 'INT_ONLY' | 'INT_AND_PENALTY') =>
      new InterestCalculator().calculate({
        ...base,
        compoundMode,
        baseInterest: 5000,
        basePenalty: 3000,
        principal: 10000,
        repayments: [],
      });

    expect(calc('NONE').newCompound).toBe(0);
    // 一般利息 5000 × 9% × 1 年
    expect(calc('INT_ONLY').newCompound).toBe(450);
    // (5000 + 3000) × 9% × 1 年
    expect(calc('INT_AND_PENALTY').newCompound).toBe(720);
    expect(calc('INT_ONLY').newCompound).not.toBe(calc('INT_AND_PENALTY').newCompound);
  });
});

describe('陈凤英 30552 号案 · 判决附表二口径回归', () => {
  it('附表二取数 + 12% + 回单分项抵充 + 诉讼费不入池，结欠净额应为 54285.51', () => {
    const result = new InterestCalculator().calculate({
      baseDate: '2026-05-28',
      endDate: '2026-12-08',
      principal: 43857.08,
      baseInterest: 2023.20,
      // 附表二：拖欠罚息 6887.86 + 拖欠复利 322.76
      basePenalty: 7210.62,
      rateMode: 'FIXED',
      fixedRate: 8.18,
      lprTerm: '1Y',
      lprBp: 0,
      lprFloatRatio: 0,
      penaltyMultiple: 1.5,
      // 判决将罚息、复利年利率下调为 12%
      penaltyRate: 12,
      // 判决明确不支持对罚息计收复利
      compoundMode: 'INT_ONLY',
      delayInterestEnabled: true,
      executionDueDate: '2026-10-23',
      dayCountConvention: '30_360',
      deductionStrategy: 'LEGAL_EXPENSE_FIRST',
      litigationFee: 1030.46,
      // 判决写明诉讼费由法院退还原告、被告向法院缴纳
      litigationFeeInPool: false,
      preservationFee: 0,
      repayments: [
        {
          id: 'r1',
          serialNo: 'AT6101*****635',
          date: '2026-08-21',
          principal: 1118.55,
          interest: 0,
          penalty: 865.89,
          compound: 15.56,
          totalAmount: 2000,
          selected: true,
          agreementNo: '811032503836001',
        },
      ],
    });

    expect(result.totalDays).toBe(189);
    expect(result.newPenalty).toBe(2723.10);
    expect(result.newCompound).toBe(127.46);
    expect(result.delayInterest).toBe(344.05);
    expect(result.totalDebt).toBe(56285.51);
    expect(result.netDebt).toBe(54285.51);

    expect(result.litigationFee).toBe(1030.46);
    expect(result.litigationFeeInPool).toBe(false);
    expect(result.settlement.allocatedFeeTotal).toBe(0);
    expect(result.settlement.allocatedPrincipalTotal).toBe(1118.55);
    expect(result.settlement.allocatedInterestTotal).toBe(881.45);
    expect(result.settlement.remainingPrincipal).toBe(42738.53);
    expect(result.settlement.remainingInterest).toBe(11202.93);
    expect(result.settlement.remainingDelay).toBe(344.05);
    expect(result.settlement.remainingFee).toBe(0);

    // 复利基数应全程锁定为尚欠利息 2023.20，不得并入新发生罚息
    result.intervals.forEach(iv => {
      expect(iv.compoundBase).toBe(2023.20);
    });
    // 迟延金金额按 46 天计算，天数列同步展示 46
    expect(result.intervals[2].delayDays).toBe(46);
    expect(result.intervals[2].delayBase).toBe(42738.53);
  });
});

describe('LPR 模式下分协议 annualRate', () => {
  it('协议自载年利率视为该协议固定执行利率，不再被全局 LPR 模式忽略', () => {
    const { perAgreement, merged } = calculatePerAgreement(
      {
        ...base,
        rateMode: 'LPR',
        fixedRate: undefined,
        lprBp: 0,
        lprFloatRatio: 0,
        principal: 0,
        litigationFee: 0,
        preservationFee: 0,
        repayments: [],
      },
      [
        { agreementNo: 'A1', principal: 10000, annualRate: 7.18 },
        { agreementNo: 'A2', principal: 10000, annualRate: 6.09 },
      ],
      []
    );

    // 年利率 7.18% 罚息上浮 1.5 倍 = 10.77%，满 360 天
    expect(perAgreement[0].result.newPenalty).toBe(1077);
    expect(perAgreement[1].result.newPenalty).toBe(913.5);
    expect(merged.newPenalty).toBe(1990.5);
    expect(perAgreement[0].params.rateMode).toBe('FIXED');
    expect(perAgreement[1].params.rateMode).toBe('FIXED');
  });
});
