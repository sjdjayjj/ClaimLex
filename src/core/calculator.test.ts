import { describe, expect, it } from 'vitest';
import { InterestCalculator, calculatePerAgreement } from './calculator';
import { CalculationParams, RepaymentRecord } from './types';

const base: Omit<CalculationParams, 'principal' | 'repayments'> = {
  baseDate: '2023-01-01',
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
