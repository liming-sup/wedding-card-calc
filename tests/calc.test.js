import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCardDeduction, getBasicLimit, compareScenarios, compareSplit, optimizeItems,
  classifyItems, estimateTaxSaving, incomeTaxOnBase, deltaFor,
} from '../src/calc.js';
import { parseManwon, formatWon, formatInputManwon } from '../src/format.js';

const fin = (p) => computeCardDeduction(p).final;

test('A: 25% 기준 미충족 → 0', () => {
  const r = computeCardDeduction({ salary: 50_000_000, credit: 10_000_000 });
  assert.equal(r.final, 0);
  assert.equal(r.minUsage, 12_500_000);
  assert.equal(r.belowMinimum, true);
});

test('B: 25% 기준 정확히 일치 → 0', () => {
  assert.equal(fin({ salary: 50_000_000, credit: 12_500_000 }), 0);
});

test('C: 차감 순서 (신용카드 먼저) → 2,250,000', () => {
  const r = computeCardDeduction({ salary: 50_000_000, credit: 10_000_000, debit: 10_000_000 });
  assert.equal(r.exclusion, 2_250_000);
  assert.equal(r.final, 2_250_000);
  assert.equal(r.exclusionTier, 2);
});

test('D: 기본 공제한도 300만', () => {
  assert.equal(fin({ salary: 60_000_000, credit: 15_000_000, debit: 15_000_000 }), 3_000_000);
});

test('E: 고소득자 기본한도 250만', () => {
  const r = computeCardDeduction({ salary: 80_000_000, credit: 37_000_000 });
  assert.equal(r.deductible, 2_550_000);
  assert.equal(r.final, 2_500_000);
});

test('F: 전통시장 추가공제 → 5,125,000', () => {
  const r = computeCardDeduction({ salary: 50_000_000, credit: 20_000_000, market: 10_000_000 });
  assert.equal(r.general, 3_000_000);
  assert.equal(r.additional, 2_125_000);
  assert.equal(r.final, 5_125_000);
});

test('F-2: 추가공제는 추가한도(300만)와 특별사용분 공제액을 넘지 않음', () => {
  const r = computeCardDeduction({ salary: 50_000_000, credit: 100_000_000, market: 20_000_000 });
  assert.equal(r.additional, 3_000_000);
  assert.equal(r.final, 6_000_000);
  const r2 = computeCardDeduction({ salary: 50_000_000, credit: 60_000_000, transit: 1_000_000 });
  assert.equal(r2.additional, 400_000); // 대중교통 100만×40%
});

test('F-3: 최저사용금액이 전통시장까지 차감되는 경우(3순위)', () => {
  // 총급여 4천 → 최저 1,000만. 신용 200 + 체크 300 + 시장 1,000
  const r = computeCardDeduction({ salary: 40_000_000, credit: 2_000_000, debit: 3_000_000, market: 10_000_000 });
  assert.equal(r.exclusionTier, 3);
  // 적용액 30+90+400=520만, 제외 30+90+(500×40%=200)=320만 → 200만
  assert.equal(r.final, 2_000_000);
});

test('G: 2026 자녀 한도 경계 (7천 이하/초과)', () => {
  assert.deepEqual([0, 1, 2].map((c) => getBasicLimit(70_000_000, c)), [3_000_000, 3_500_000, 4_000_000]);
  assert.deepEqual([0, 1, 2].map((c) => getBasicLimit(70_000_001, c)), [2_500_000, 2_750_000, 3_000_000]);
  assert.equal(getBasicLimit(70_000_000, 5), 4_000_000); // 2명 이상
  // 실제 공제액으로도 확인
  assert.equal(fin({ salary: 70_000_000, children: 1, debit: 60_000_000 }), 3_500_000);
  assert.equal(fin({ salary: 70_000_001, children: 2, debit: 60_000_000 }), 3_000_000);
});

test('H: 부부 비교 메인 데모 (릴스용)', () => {
  const bride = { salary: 60_000_000, credit: 15_000_000 };
  const groom = { salary: 80_000_000, credit: 37_000_000 };
  const res = compareScenarios({
    bride, groom, amount: 15_000_000,
    taxInfo: { bride: { mode: 'marginal', ratePct: 15 } },
  });
  const by = Object.fromEntries(res.map((r) => [r.id, r]));
  assert.equal(by['bride-debit'].delta, 3_000_000);
  assert.equal(by['bride-cash'].delta, 3_000_000);
  assert.equal(by['bride-credit'].delta, 2_250_000);
  assert.equal(by['groom-debit'].delta, 0);
  assert.equal(by['groom-credit'].delta, 0);
  assert.equal(by['groom-cash'].delta, 0);
  // 1순위: 신부 체크카드 (현금영수증과 공동 1순위)
  assert.equal(res[0].id, 'bride-debit');
  assert.equal(res[0].rank, 1);
  assert.equal(res[0].tied, true);
  assert.equal(res[1].id, 'bride-cash');
  assert.equal(res[1].rank, 1);
  assert.equal(by['bride-credit'].rank, 3);
  assert.equal(by['groom-debit'].rank, 4);
  // 세금 절감 효과 추정: 300만 × 15% × 1.1 = 495,000
  assert.equal(by['bride-debit'].saving.total, 495_000);
  assert.equal(by['bride-debit'].saving.incomeTax, 450_000);
  assert.equal(by['bride-debit'].saving.total - 0, 495_000); // 신랑 체크카드 0과의 차이
  // 분할 탐색: 신부 쪽 체크로 1,000만 원이면 한도가 차고, 그 이상은 의미 없음
  const sp = compareSplit({ bride, groom, amount: 15_000_000 });
  assert.equal(sp.best.deduction, 3_000_000);
  assert.equal(sp.best.brideMethod, 'debit');
});

test('I: 양쪽 모두 일반 한도를 채운 경우 추가공제 0', () => {
  const res = compareScenarios({
    bride: { salary: 60_000_000, credit: 40_000_000 },
    groom: { salary: 80_000_000, credit: 60_000_000 },
    amount: 15_000_000,
  });
  for (const r of res) assert.equal(r.delta, 0);
  assert.ok(res.every((r) => r.rank === 1 && r.tied));
});

test('J: 이미 사용액에 포함된 잔금은 다시 더하지 않음', () => {
  const items = [
    { name: '웨딩홀 잔금', amount: 15_000_000, year: 2026, status: 'ok', alreadyIncluded: true, methods: { credit: true, debit: true, cash: true } },
    { name: '스드메', amount: 2_500_000, year: 2026, status: 'ok', alreadyIncluded: false, methods: { credit: true, debit: true, cash: true } },
    { name: '2027 본식', amount: 1_000_000, year: 2027, status: 'ok', methods: { credit: true } },
    { name: '상품권', amount: 500_000, year: 2026, status: 'excluded', methods: { credit: true } },
  ];
  const c = classifyItems(items);
  assert.equal(c.total, 2_500_000);
  assert.deepEqual(c.skipped.map((s) => s.reason), ['ALREADY_INCLUDED', 'YEAR', 'EXCLUDED']);
  // 한 결제가 신랑·신부 양쪽에 동시에 들어가지 않음
  const opt = optimizeItems({
    bride: { salary: 60_000_000, credit: 15_000_000 },
    groom: { salary: 80_000_000, credit: 37_000_000 },
    items: c.included,
  });
  const sum = opt.plan.flatMap((p) => p.parts).reduce((a, b) => a + b.amount, 0);
  assert.equal(sum, 2_500_000);
});

test('K: 자녀 수 변경 시 한도 변경', () => {
  const p = { salary: 50_000_000, debit: 50_000_000 };
  assert.equal(fin({ ...p, children: 0 }), 3_000_000);
  assert.equal(fin({ ...p, children: 1 }), 3_500_000);
  assert.equal(fin({ ...p, children: 2 }), 4_000_000);
  const h = { salary: 90_000_000, debit: 50_000_000 };
  assert.equal(fin({ ...h, children: 0 }), 2_500_000);
  assert.equal(fin({ ...h, children: 1 }), 2_750_000);
  assert.equal(fin({ ...h, children: 2 }), 3_000_000);
});

test('L: 근로소득 없으면 공제액 생성 안 함', () => {
  const r = computeCardDeduction({ salary: 50_000_000, incomeType: 'none', debit: 30_000_000 });
  assert.equal(r.eligible, false);
  assert.equal(r.final, 0);
  const d = deltaFor({ incomeType: 'none', salary: 50_000_000 }, { debit: 30_000_000 });
  assert.equal(d.delta, 0);
  const res = compareScenarios({ bride: { incomeType: 'none' }, groom: { salary: 0 }, amount: 10_000_000 });
  assert.ok(res.every((x) => x.delta === 0));
});

test('M: 입력값 안전 처리', () => {
  assert.equal(parseManwon('').won, 0);
  assert.equal(parseManwon(null).won, 0);
  assert.equal(parseManwon('6000').won, 60_000_000);
  assert.equal(parseManwon('6,000').won, 60_000_000);
  assert.equal(parseManwon('1500만원').won, 15_000_000);
  assert.equal(parseManwon('0.5').won, 5_000);
  assert.equal(parseManwon('12.34567').won, 123_456);
  assert.ok(parseManwon('12.34567').warning);
  assert.ok(parseManwon('-100').error);
  assert.equal(parseManwon('-100').won, 0);
  assert.ok(parseManwon('abc').error);
  assert.ok(parseManwon('1e5').error);
  assert.ok(parseManwon('.').error);
  assert.ok(parseManwon('99999999999').error);
  assert.equal(parseManwon('1000000').won, 10_000_000_000);
  // 계산 함수도 이상값에 안전
  assert.equal(computeCardDeduction({ salary: -1, credit: NaN }).final, 0);
  assert.equal(computeCardDeduction({ salary: 'abc' }).eligible, false);
  const big = computeCardDeduction({ salary: 1e10, credit: 1e10, debit: 1e10, market: 1e10 });
  assert.ok(Number.isSafeInteger(big.final));
  assert.equal(computeCardDeduction({ salary: 50_000_000.7, credit: 20_000_000.9 }).final, 1_125_000);
  assert.equal(formatWon(60_000_000), '6,000만 원');
  assert.equal(formatWon(1_234_567), '1,234,567원');
  assert.equal(formatInputManwon('6000'), '6,000');
  assert.equal(formatInputManwon('01500.5'), '1,500.5');
});

test('문화체육: 7천 초과자는 결제수단별 일반 사용분으로', () => {
  const low = computeCardDeduction({ salary: 60_000_000, credit: 15_000_000, culture: 1_000_000 });
  assert.equal(low.applied.culture, 300_000);
  const high = computeCardDeduction({ salary: 80_000_000, credit: 20_000_000, culture: 1_000_000, cultureMethod: 'credit' });
  assert.equal(high.cultureReclassified, true);
  assert.equal(high.applied.culture, 0);
  assert.equal(high.final, 150_000); // (2,100-2,000)×15%
  assert.equal(high.additional, 0);
});

test('누진세율 정밀 추정: 구간 경계를 넘을 때', () => {
  assert.equal(incomeTaxOnBase(14_000_000), 840_000);
  assert.equal(incomeTaxOnBase(50_000_000), 6_240_000);
  assert.equal(incomeTaxOnBase(20_000_000), 1_740_000);
  // 과세표준 1,500만 → 공제 300만 → 1,200만: 100만×15% + 200만×6% = 27만
  const s = estimateTaxSaving(3_000_000, { mode: 'base', base: 15_000_000 });
  assert.equal(s.incomeTax, 270_000);
  assert.equal(s.total, 297_000);
  assert.equal(estimateTaxSaving(1_000_000, { mode: 'none' }), null);
  assert.equal(estimateTaxSaving(1_000_000, { mode: 'marginal', ratePct: 7 }), null);
});

test('여러 건 최적화: 한도 때문에 건별 독립선택이 최적이 아닐 수 있음', () => {
  const bride = { salary: 60_000_000, credit: 15_000_000 };
  const groom = { salary: 50_000_000, credit: 12_500_000 };
  const all = { credit: true, debit: true, cash: true };
  const items = [
    { id: 1, name: '웨딩홀', amount: 15_000_000, methods: { credit: true }, splittable: false },
    { id: 2, name: '스드메', amount: 10_000_000, methods: all, splittable: false },
  ];
  const opt = optimizeItems({ bride, groom, items });
  assert.equal(opt.exhaustive, true);
  // 신부 한도 300만, 신랑 한도 300만. 웨딩홀(신용) 1,500만 → 225만, 스드메(체크) 1,000만 → 300만
  assert.equal(opt.result.deduction, 5_250_000);
  // 전수비교 결과는 단일 시나리오 최고값 이상
  const single = Math.max(...compareScenarios({ bride, groom, amount: 25_000_000 }).map((r) => r.delta));
  assert.ok(opt.result.deduction >= single);
});

test('근사 탐색으로 전환돼도 결과가 일관됨', () => {
  const all = { credit: true, debit: true, cash: true };
  const items = Array.from({ length: 6 }, (_, i) => ({ id: i, name: `항목${i}`, amount: 3_000_000, methods: all, splittable: true }));
  const args = { bride: { salary: 60_000_000, credit: 15_000_000 }, groom: { salary: 50_000_000, credit: 12_500_000 }, items };
  const approx = optimizeItems({ ...args, maxCombos: 1000 });
  assert.equal(approx.exhaustive, false);
  assert.equal(approx.result.deduction, 5_400_000); // 신부 300만 + 신랑 (1,800-1000)... 상한 확인
});
