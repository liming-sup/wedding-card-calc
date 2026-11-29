// 신용카드등 소득공제 순수 계산 함수 (2026 신청서 [별지 제74호의6서식] 산식).
// 모든 금액은 원 단위 정수. 중간 계산은 "원 × 10,000" 단위 정수로 해서 오차 없이 처리하고
// 공제가능금액(⑱)에서 원 미만을 버린다.

import { getRules } from './taxRules.js';

export const METHODS = ['credit', 'debit', 'cash'];
export const METHOD_LABEL = { credit: '신용카드', debit: '체크카드', cash: '현금영수증' };
export const SPOUSES = ['bride', 'groom'];
export const SPOUSE_LABEL = { bride: '신부', groom: '신랑' };
export const SPOUSE_EMOJI = { bride: '👰', groom: '🤵' };

const SCALE = 10_000; // 원 × 10,000

/** 한 사람의 입력 기본값 */
export function emptyPerson() {
  return {
    salary: 0, // 총급여
    incomeType: 'wage', // 'wage' 근로만 | 'mixed' 근로+사업 | 'none' 근로소득 없음
    children: 0, // 0, 1, 2(2명 이상)
    credit: 0, // 일반 신용카드
    debit: 0, // 일반 직불·체크·선불카드
    cash: 0, // 일반 현금영수증
    culture: 0, // 문화체육 사용분
    cultureMethod: 'credit', // 7천만 원 초과 시 재분류할 결제수단
    market: 0, // 전통시장
    transit: 0, // 대중교통
    workFullYear: true,
    workStartMonth: 1,
  };
}

function toWon(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), 10_000_000_000);
}

export function normalizePerson(p = {}) {
  const base = emptyPerson();
  const out = { ...base, ...p };
  for (const k of ['salary', 'credit', 'debit', 'cash', 'culture', 'market', 'transit']) out[k] = toWon(out[k]);
  const c = Math.floor(Number(out.children));
  out.children = Number.isFinite(c) ? Math.max(0, Math.min(2, c)) : 0;
  if (!['wage', 'mixed', 'none'].includes(out.incomeType)) out.incomeType = 'wage';
  if (!METHODS.includes(out.cultureMethod)) out.cultureMethod = 'credit';
  return out;
}

export function isLowSalary(salary, rules) {
  return salary <= rules.salaryThreshold;
}

/** ⑲ 기본 공제한도 */
export function getBasicLimit(salary, children, rules = getRules()) {
  const idx = Math.max(0, Math.min(2, Math.floor(Number(children) || 0)));
  return (isLowSalary(salary, rules) ? rules.basicLimit.low : rules.basicLimit.high)[idx];
}

/** ㉑-2 추가공제 한도 */
export function getAdditionalLimit(salary, rules = getRules()) {
  return isLowSalary(salary, rules) ? rules.additionalLimit.low : rules.additionalLimit.high;
}

/**
 * 한 사람의 연간 신용카드등 소득공제액 계산.
 * 신청서 ⑫~㉓ 항목을 그대로 돌려준다.
 */
export function computeCardDeduction(input, rules = getRules()) {
  const p = normalizePerson(input);
  const R = rules.ratesPct;

  if (p.incomeType === 'none') {
    return { eligible: false, reason: 'NO_EARNED_INCOME', final: 0, person: p };
  }
  if (p.salary <= 0) {
    return { eligible: false, reason: 'NO_SALARY', final: 0, person: p };
  }

  const low = isLowSalary(p.salary, rules);

  // 문화체육: 총급여 7천만 원 이하만 별도(⑨). 초과자는 결제수단별 일반 사용분에 포함(작성방법 12).
  let credit = p.credit;
  let debit = p.debit;
  let cash = p.cash;
  let culture = 0;
  let cultureReclassified = false;
  if (p.culture > 0) {
    if (low) culture = p.culture;
    else {
      cultureReclassified = true;
      if (p.cultureMethod === 'credit') credit += p.culture;
      else if (p.cultureMethod === 'debit') debit += p.culture;
      else cash += p.culture;
    }
  }
  const market = p.market;
  const transit = p.transit;
  const dc = debit + cash;

  // ⑫~⑯ (원×10,000 단위)
  const a12 = credit * R.credit * 100;
  const a13 = dc * R.debit * 100;
  const a14 = culture * R.culture * 100;
  const a15 = market * R.market * 100;
  const a16 = transit * R.transit * 100;
  const appliedSum = a12 + a13 + a14 + a15 + a16;

  // ⑰-2 최저사용금액 (원×100 단위로 정확히)
  const min100 = p.salary * rules.minUsageRatePct;
  const c100 = credit * 100;
  const g2_100 = (dc + culture) * 100; // 2순위 그룹 (⑦+⑧+⑨)

  // ⑰-3 공제제외금액 (원×10,000)
  let exclusion;
  let tier;
  if (c100 >= min100) {
    exclusion = min100 * R.credit;
    tier = 1;
  } else if (c100 + g2_100 >= min100) {
    exclusion = c100 * R.credit + (min100 - c100) * R.debit;
    tier = 2;
  } else {
    exclusion = c100 * R.credit + g2_100 * R.debit + (min100 - c100 - g2_100) * R.market;
    tier = 3;
  }

  const totalUsage = credit + dc + culture + market + transit;
  // ⑱ 공제가능금액 (원 미만 절사, 음수면 0)
  const deductible = Math.max(0, Math.floor((appliedSum - exclusion) / SCALE));
  const limit = getBasicLimit(p.salary, p.children, rules); // ⑲
  const general = Math.min(deductible, limit); // ⑳
  const specialApplied = Math.floor((a14 + a15 + a16) / SCALE); // ⑭+⑮+⑯
  const additionalPossible = deductible > limit ? Math.min(specialApplied, deductible - limit) : 0; // ㉑-1
  const additionalLimit = getAdditionalLimit(p.salary, rules); // ㉑-2
  const additional = Math.min(additionalPossible, additionalLimit); // ㉑-3 = ㉒
  const final = general + additional; // ㉓

  return {
    eligible: true,
    person: p,
    low,
    cultureReclassified,
    usage: { credit, debit, cash, culture, market, transit, total: totalUsage },
    applied: {
      credit: Math.floor(a12 / SCALE),
      debitCash: Math.floor(a13 / SCALE),
      culture: Math.floor(a14 / SCALE),
      market: Math.floor(a15 / SCALE),
      transit: Math.floor(a16 / SCALE),
    },
    minUsage: Math.floor(min100 / 100),
    minUsageExact100: min100,
    exclusion: Math.floor(exclusion / SCALE),
    exclusionTier: tier,
    belowMinimum: totalUsage * 100 <= min100,
    shortfallToMinimum: Math.max(0, Math.ceil((min100 - totalUsage * 100) / 100)),
    deductible,
    limit,
    general,
    specialApplied,
    additionalPossible,
    additionalLimit,
    additional,
    final,
    // 일반공제 한도까지 남은 여유 (공제가능금액 기준)
    generalRoom: Math.max(0, limit - deductible),
  };
}

/** 사람 입력에 결제수단별 금액을 더한 새 입력 */
export function addSpending(person, add = {}) {
  const p = normalizePerson(person);
  return normalizePerson({
    ...p,
    credit: p.credit + toWon(add.credit),
    debit: p.debit + toWon(add.debit),
    cash: p.cash + toWon(add.cash),
  });
}

/** 결제 전·후 공제액 차이 */
export function deltaFor(person, add, rules = getRules()) {
  const before = computeCardDeduction(person, rules);
  const after = computeCardDeduction(addSpending(person, add), rules);
  return { before, after, delta: after.final - before.final };
}

/** 내림차순 정렬 + 공동 순위 (1,1,3 방식) */
export function rankDesc(list, key) {
  const sorted = list
    .map((x, i) => ({ x, i }))
    .sort((a, b) => key(b.x) - key(a.x) || a.i - b.i)
    .map((o) => o.x);
  return sorted.map((x) => {
    const v = key(x);
    const rank = 1 + sorted.filter((y) => key(y) > v).length;
    const tied = sorted.filter((y) => key(y) === v).length > 1;
    return { ...x, rank, tied };
  });
}

// ───────────── 세금 절감 추정 ─────────────

/** 산출세액 (소득세법 제55조 기본세율, 원 미만 절사) */
export function incomeTaxOnBase(base, rules = getRules()) {
  const b = Math.max(0, Math.floor(Number(base) || 0));
  for (const [lo, hi, rate, acc] of rules.incomeTaxBrackets) {
    if (b <= hi) return acc + Math.floor(((b - lo) * rate) / 100);
  }
  return 0;
}

/**
 * 추가 소득공제 → 세금 절감 효과 추정.
 * taxInfo: {mode:'none'} | {mode:'marginal', ratePct} | {mode:'base', base}
 * 결정세액·기납부세액을 모르므로 확정 환급액이 아니다.
 */
export function estimateTaxSaving(deduction, taxInfo, rules = getRules()) {
  const d = Math.max(0, Math.floor(Number(deduction) || 0));
  if (!taxInfo || taxInfo.mode === 'none') return null;
  let incomeTax;
  if (taxInfo.mode === 'marginal') {
    const r = Number(taxInfo.ratePct);
    if (!rules.marginalRateOptionsPct.includes(r)) return null;
    incomeTax = Math.floor((d * r) / 100);
  } else if (taxInfo.mode === 'base') {
    const base = Math.max(0, Math.floor(Number(taxInfo.base) || 0));
    if (base <= 0) return null;
    incomeTax = incomeTaxOnBase(base, rules) - incomeTaxOnBase(Math.max(0, base - d), rules);
  } else return null;
  const localTax = Math.floor((incomeTax * rules.localIncomeTaxPct) / 100);
  return { mode: taxInfo.mode, incomeTax, localTax, total: incomeTax + localTax };
}

// ───────────── 시나리오 비교 ─────────────

/**
 * 6가지 결제 시나리오 비교 (한 사람이 한 결제수단으로 전액 결제).
 * @returns 추가 공제액 내림차순 + 공동순위
 */
export function compareScenarios({ bride, groom, amount, taxInfo = {} }, rules = getRules()) {
  const amt = toWon(amount);
  const people = { bride, groom };
  const list = [];
  for (const s of SPOUSES) {
    for (const m of METHODS) {
      const r = deltaFor(people[s], { [m]: amt }, rules);
      const saving = r.before.eligible ? estimateTaxSaving(r.delta, taxInfo[s], rules) : null;
      list.push({
        id: `${s}-${m}`,
        spouse: s,
        method: m,
        label: `${SPOUSE_LABEL[s]} ${m === 'cash' ? '명의 현금영수증' : METHOD_LABEL[m]}`,
        amount: amt,
        delta: r.delta,
        before: r.before,
        after: r.after,
        saving,
      });
    }
  }
  return rankDesc(list, (x) => x.delta);
}

// ───────────── 분할결제 최적화 ─────────────

function bucketsOf(methods) {
  const b = [];
  if (methods.credit) b.push('credit');
  if (methods.debit) b.push('debit');
  else if (methods.cash) b.push('cash');
  return b; // 체크카드와 현금영수증은 공제율·차감순위가 같아 계산상 동일 → 하나만 탐색
}

function makeEvaluator(bride, groom, taxInfo, objective, rules) {
  const base = {
    bride: computeCardDeduction(bride, rules),
    groom: computeCardDeduction(groom, rules),
  };
  const people = { bride, groom };
  return function evaluate(adds) {
    const res = {};
    let deduction = 0;
    let saving = 0;
    for (const s of SPOUSES) {
      const after = computeCardDeduction(addSpending(people[s], adds[s]), rules);
      const delta = base[s].eligible ? after.final - base[s].final : 0;
      const sv = estimateTaxSaving(delta, taxInfo[s], rules);
      res[s] = { delta, saving: sv };
      deduction += delta;
      saving += sv ? sv.total : 0;
    }
    return { ...res, deduction, saving, score: objective === 'saving' ? saving : deduction };
  };
}

/**
 * 결제 1건을 부부가 나눠 낼 때 비율별 비교.
 * - 10% 간격 표 (각 비율에서 각자 가장 유리한 결제수단 선택)
 * - stepWon 간격 정밀 전수 탐색 (기본 1만 원)
 */
export function compareSplit(
  { bride, groom, amount, methods = { credit: true, debit: true, cash: true }, taxInfo = {}, objective = 'deduction', stepWon = 10_000 },
  rules = getRules(),
) {
  const amt = toWon(amount);
  const buckets = bucketsOf(methods);
  const evaluate = makeEvaluator(bride, groom, taxInfo, objective, rules);
  if (!buckets.length || amt <= 0) return { rows: [], best: null, step: stepWon, exhaustive: true };

  const bestAt = (brideAmt) => {
    const groomAmt = amt - brideAmt;
    let best = null;
    for (const bb of brideAmt > 0 ? buckets : [buckets[0]]) {
      for (const gb of groomAmt > 0 ? buckets : [buckets[0]]) {
        const ev = evaluate({ bride: { [bb]: brideAmt }, groom: { [gb]: groomAmt } });
        if (!best || ev.score > best.score) {
          best = { brideAmt, groomAmt, brideMethod: brideAmt > 0 ? bb : null, groomMethod: groomAmt > 0 ? gb : null, ...ev };
        }
      }
    }
    return best;
  };

  const rows = [];
  for (let k = 10; k >= 0; k--) {
    const brideAmt = Math.round((amt * k) / 10);
    rows.push({ bridePct: k * 10, ...bestAt(brideAmt) });
  }

  // 정밀 탐색: 최대 20,000 구간으로 제한
  let step = Math.max(1, Math.floor(stepWon));
  if (amt / step > 20_000) step = Math.ceil(amt / 20_000 / 10_000) * 10_000;
  let best = null;
  for (let b = 0; ; b += step) {
    const brideAmt = Math.min(b, amt);
    const cand = bestAt(brideAmt);
    // 동점이면 한 사람에게 몰아주는(나누지 않는) 쪽 → 그다음 신부 비중이 큰 쪽 우선
    const unsplit = (c) => (c.brideAmt === 0 || c.groomAmt === 0 ? 1 : 0);
    if (!best || cand.score > best.score || (cand.score === best.score && unsplit(cand) > unsplit(best))) best = cand;
    if (brideAmt >= amt) break;
  }
  return { rows, best, step, exhaustive: true };
}

/**
 * 여러 결제 건 전체 최적 배분.
 * items: [{id, name, amount, splittable, methods:{credit,debit,cash}}]
 * 조합 수가 maxCombos 이하이면 전수 비교, 넘으면 좌표 하강 근사 탐색.
 */
export function optimizeItems(
  { bride, groom, items, taxInfo = {}, objective = 'deduction', maxCombos = 200_000 },
  rules = getRules(),
) {
  const evaluate = makeEvaluator(bride, groom, taxInfo, objective, rules);
  const valid = items.filter((it) => toWon(it.amount) > 0 && bucketsOf(it.methods || {}).length);

  const choicesFor = (it) => {
    const amt = toWon(it.amount);
    const bks = bucketsOf(it.methods);
    const out = [];
    for (const s of SPOUSES) for (const b of bks) out.push({ parts: [{ spouse: s, method: b, amount: amt }] });
    if (it.splittable) {
      for (let k = 1; k <= 9; k++) {
        const ba = Math.round((amt * k) / 10);
        for (const bb of bks) for (const gb of bks)
          out.push({ pct: k * 10, parts: [{ spouse: 'bride', method: bb, amount: ba }, { spouse: 'groom', method: gb, amount: amt - ba }] });
      }
    }
    return out;
  };
  const choiceLists = valid.map(choicesFor);

  const evalPick = (pick) => {
    const adds = { bride: { credit: 0, debit: 0, cash: 0 }, groom: { credit: 0, debit: 0, cash: 0 } };
    pick.forEach((ci, i) => {
      for (const part of choiceLists[i][ci].parts) adds[part.spouse][part.method] += part.amount;
    });
    return evaluate(adds);
  };

  let combos = 1;
  for (const cl of choiceLists) combos *= cl.length;

  let bestPick = null;
  let bestEv = null;
  let exhaustive = combos <= maxCombos;
  let evaluated = 0;
  const better = (ev, pick) => {
    if (!bestEv || ev.score > bestEv.score) return true;
    if (ev.score === bestEv.score) {
      // 동점이면 분할 건수가 적은 쪽
      const splits = (pk) => pk.filter((ci, i) => choiceLists[i][ci].parts.length > 1).length;
      return splits(pick) < splits(bestPick);
    }
    return false;
  };

  if (valid.length === 0) return { exhaustive: true, evaluated: 0, combos: 0, plan: [], result: null };

  if (exhaustive) {
    const pick = new Array(valid.length).fill(0);
    for (;;) {
      const ev = evalPick(pick);
      evaluated++;
      if (better(ev, pick)) {
        bestEv = ev;
        bestPick = pick.slice();
      }
      let i = 0;
      while (i < pick.length) {
        pick[i]++;
        if (pick[i] < choiceLists[i].length) break;
        pick[i] = 0;
        i++;
      }
      if (i === pick.length) break;
    }
  } else {
    // 시작점: 전 건을 같은 사람·같은 수단으로 (가능한 조합마다)
    const starts = [];
    for (let c = 0; c < 4; c++) starts.push(choiceLists.map((cl) => Math.min(c, cl.length - 1)));
    for (const start of starts) {
      const pick = start.slice();
      let cur = evalPick(pick);
      evaluated++;
      for (let round = 0; round < 50; round++) {
        let improved = false;
        for (let i = 0; i < pick.length; i++) {
          for (let ci = 0; ci < choiceLists[i].length; ci++) {
            if (ci === pick[i]) continue;
            const old = pick[i];
            pick[i] = ci;
            const ev = evalPick(pick);
            evaluated++;
            if (ev.score > cur.score) {
              cur = ev;
              improved = true;
            } else pick[i] = old;
          }
        }
        if (!improved) break;
      }
      if (better(cur, pick)) {
        bestEv = cur;
        bestPick = pick.slice();
      }
    }
  }

  const plan = valid.map((it, i) => ({ item: it, ...choiceLists[i][bestPick[i]] }));
  return { exhaustive, evaluated, combos, plan, result: bestEv };
}

/**
 * 결제 예정 항목 분류: 2026 귀속 계산에 넣을 것과 뺄 것.
 * item: {name, amount, year, status:'ok'|'unknown'|'excluded', alreadyIncluded, methods, splittable}
 */
export function classifyItems(items, year = 2026) {
  const included = [];
  const skipped = [];
  for (const it of items) {
    const amount = toWon(it.amount);
    if (amount <= 0) continue;
    let reason = null;
    if (Number(it.year) !== year) reason = 'YEAR';
    else if (it.status === 'excluded') reason = 'EXCLUDED';
    else if (it.alreadyIncluded) reason = 'ALREADY_INCLUDED';
    else if (!bucketsOf(it.methods || {}).length) reason = 'NO_METHOD';
    if (reason) skipped.push({ ...it, amount, reason });
    else included.push({ ...it, amount, assumed: it.status !== 'ok' });
  }
  return { included, skipped, total: included.reduce((a, b) => a + b.amount, 0) };
}
