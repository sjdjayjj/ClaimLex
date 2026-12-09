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

describe('张伟平 37422 号案 · 附表三判决口径回归', () => {
  it('附表三取数 + 9.135% + 复利归零 + 实际天数/360 + 诉讼费含保全费，结欠净额应为 3998.03', () => {
    const repayment = (
      id: string,
      date: string,
      principal: number,
      penalty: number,
      compound: number,
      totalAmount: number
    ): RepaymentRecord => ({
      id,
      serialNo: id,
      date,
      principal,
      interest: 0,
      penalty,
      compound,
      totalAmount,
      selected: true,
      agreementNo: '811032162866001',
    });

    const result = new InterestCalculator().calculate({
      // 附表三罚息、复利暂计日 2021-09-23，新发生息费自次日起算
      baseDate: '2021-09-23',
      endDate: '2026-12-08',
      principal: 40223.09,
      // 附表三：尚欠利息 0.00、尚欠罚息 2959.93、尚欠复利 0.00
      baseInterest: 0,
      basePenalty: 2959.93,
      rateMode: 'FIXED',
      fixedRate: 6.09,
      lprTerm: '1Y',
      lprBp: 0,
      lprFloatRatio: 0,
      penaltyMultiple: 1.5,
      // 附表三：罚息、复利年利率 9.135%
      penaltyRate: 9.135,
      // 判决核定尚欠复利 0.00，复利以尚欠利息为基数，尚欠利息为 0，故不计复利
      compoundMode: 'NONE',
      delayInterestEnabled: true,
      // 生效日 2022-02-08 + 十日届满 2022-02-18，迟延金自届满次日起算
      executionDueDate: '2022-02-19',
      dayCountConvention: 'ACT_360',
      deductionStrategy: 'LEGAL_EXPENSE_FIRST',
      // 附表三“诉讼费（含保全费）被告负担”977.44，不得再单列保全费 490.98
      litigationFee: 977.44,
      litigationFeeInPool: true,
      preservationFee: 0,
      repayments: [
        // 回单 C1200123500014：40000 冲本 + 11624 冲罚息
        repayment('C1200123500014', '2024-08-21', 40000, 11624, 0, 51624),
        // 回单 AE410238029836：200 冲罚息
        repayment('AE410238029836', '2026-12-01', 0, 200, 0, 200),
        // 回单 AE610251290526：200 冲本
        repayment('AE610251290526', '2026-12-01', 200, 0, 0, 200),
        // 回单 AT530253930773：23.09 冲本 + 1878.99 冲罚息 + 3589.03 回单列复利
        repayment('AT530253930773', '2026-12-01', 23.09, 1878.99, 3589.03, 5491.11),
      ],
    });

    // 2021-09-24 → 2026-12-08 实际天数
    expect(result.totalDays).toBe(1901);
    // 1062 天 @40223.09 + 832 天 @223.09
    expect(result.newPenalty).toBe(10886.52);
    expect(result.newCompound).toBe(0);
    // 914 天 @40223.09 + 832 天 @223.09
    expect(result.delayInterest).toBe(6466.16);
    expect(result.totalDebt).toBe(61513.14);
    expect(result.totalRepaid).toBe(57515.11);
    // 判决口径结欠净额（与律师表差额 977.44 系律师表漏加诉讼费）
    expect(result.netDebt).toBe(3998.03);

    expect(result.litigationFee).toBe(977.44);
    expect(result.preservationFee).toBe(0);
    expect(result.settlement.remainingPrincipal).toBe(0);
    expect(result.settlement.remainingFee).toBe(0);
    expect(result.settlement.remainingInterest).toBe(0);
    expect(result.settlement.remainingDelay).toBe(3998.03);

    // 罚息按实际天数计算：2021-09-24→2022-02-19 共 148 天 + 2022-02-19→2024-08-21 共 914 天 + 2024-08-21→2026-12-01 共 832 天
    const penaltyIntervals = result.intervals.filter(iv => iv.principal > 0);
    expect(penaltyIntervals.map(iv => iv.days)).toEqual([148, 914, 832]);
    expect(penaltyIntervals.reduce((sum, iv) => sum + iv.days, 0)).toBe(1894);
    // 迟延金自 2022-02-19 起算，不得按届满当日 2022-02-18 多计 1 天
    const delayIntervals = result.intervals.filter(iv => (iv.delayDays || 0) > 0);
    expect(delayIntervals.map(iv => iv.delayDays)).toEqual([914, 832]);
    // 回单原始分类优先：2024-08-21 40000 冲本 + 11624 冲罚息；AE6102 的 200 为冲本而非冲息
    const allocA = result.settlement.allocations.find(a => a.serialNo === 'C1200123500014')!;
    expect(allocA.allocatedPrincipal).toBe(40000);
    expect(allocA.allocatedPenalty).toBe(11624);
    expect(allocA.allocatedCompound).toBe(0);
    const allocAE6102 = result.settlement.allocations.find(a => a.serialNo === 'AE610251290526')!;
    expect(allocAE6102.allocatedPrincipal).toBe(200);
    expect(allocAE6102.allocatedInterest).toBe(0);
    const allocAE4102 = result.settlement.allocations.find(a => a.serialNo === 'AE410238029836')!;
    expect(allocAE4102.allocatedPenalty).toBe(200);
    // 附表三罚息、复利年利率 9.135%，不得用 6.09%×1.5 反推为 9.1368%
    result.intervals.forEach(iv => expect(iv.penaltyRate).toBe(9.135));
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
