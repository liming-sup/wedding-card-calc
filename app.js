// 화면 로직. 계산은 전부 src/calc.js 순수 함수로 하고, 이 파일은 입력·표시만 담당한다.
// 입력값은 메모리에만 있고 저장·전송하지 않는다.

import {
  computeCardDeduction, compareScenarios, compareSplit, optimizeItems, classifyItems,
  estimateTaxSaving, rankDesc, SPOUSES, SPOUSE_LABEL, SPOUSE_EMOJI, METHOD_LABEL, METHODS,
} from './src/calc.js';
import { getRules } from './src/taxRules.js';
import { parseManwon, formatInputManwon, formatWon, formatWonExact, comma } from './src/format.js';

const YEAR = 2026;
const rules = getRules(YEAR);
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ALL_METHODS = () => ({ credit: true, debit: true, cash: true });
let itemSeq = 1;

function personRaw() {
  return {
    salary: '', credit: '', debit: '', cash: '', culture: '', cultureMethod: 'credit', market: '', transit: '',
    children: 0, incomeType: 'wage', workFullYear: true, workStartMonth: 1,
  };
}
function freshState() {
  return {
    detail: false,
    p: { bride: personRaw(), groom: personRaw() },
    amount: '',
    splitOk: false,
    items: [],
    tax: { bride: { mode: 'none', rate: '15', base: '' }, groom: { mode: 'none', rate: '15', base: '' } },
  };
}
let state = freshState();

// ───────────── 입력 화면 만들기 ─────────────

const HINTS = {
  salary: '세후 연봉이 아니라 비과세 소득을 제외한 연간 근로소득 총급여를 입력하세요. (근로소득 원천징수영수증의 "총급여")',
  credit: '홈택스의 공제대상 일반 신용카드 사용분을 확인하세요. 전통시장·대중교통·문화체육 사용분은 빼고 넣어요.',
  debit: '소득공제 대상 일반 사용분을 입력하세요. 특별사용분(전통시장·대중교통·문화체육)은 중복 입력하지 마세요.',
  cash: '본인 명의(휴대폰 번호 등록)로 발급된 현금영수증 중 일반 사용분이에요.',
  culture: '도서·신문·공연·박물관·미술관·영화·수영장·체력단련장 사용분(총급여 7천만 원 이하만 30% 별도 공제). 7천만 원 초과면 결제수단별 일반 사용분으로 계산해요.',
  market: '전통시장 사용분(40%). 위 신용카드·체크카드 칸에 이미 넣었다면 거기서 빼 주세요.',
  transit: '버스·지하철·기차 등 대중교통 이용분(40%). 위 칸과 중복되지 않게 넣어 주세요.',
  children: '본인이 기본공제를 받는 20세 이하 직계비속(입양·위탁·재혼자 자녀 포함) 수예요. 맞벌이라면 한 자녀는 한 사람만 공제받아요. 결혼 전이면 보통 0명이에요.',
  incomeType: '근로소득이 전혀 없는 사업소득자는 연말정산 카드공제 대상이 아니에요.',
  work: '올해 중간에 입사했다면, 입사(근로제공) 기간 중 사용한 금액만 공제대상이에요. 입사 전 사용분은 빼고 입력하세요.',
};

function moneyField(s, key, label, opts = {}) {
  const id = `${s}-${key}`;
  return `
  <div class="field ${opts.detailOnly ? 'detail-only' : ''}">
    <label for="${id}">${label}<button type="button" class="info" data-hint="${id}-hint" aria-label="${esc(typeof label === 'string' ? label.replace(/<[^>]+>/g, '') : '')} 설명">ⓘ</button></label>
    <p class="hint" id="${id}-hint">${HINTS[opts.hint || key]}</p>
    <div class="money"><input id="${id}" data-s="${s}" data-k="${key}" type="text" inputmode="decimal" autocomplete="off" placeholder="0" /><span>만 원</span></div>
    <p class="field-help" id="${id}-help"></p>
  </div>`;
}

function seg(s, key, options, title, hintKey) {
  const name = `${s}-${key}`;
  return `
  <div class="field detail-only">
    <span class="lbl">${title}${hintKey ? `<button type="button" class="info" data-hint="${name}-hint" aria-label="${title} 설명">ⓘ</button>` : ''}</span>
    ${hintKey ? `<p class="hint" id="${name}-hint">${HINTS[hintKey]}</p>` : ''}
    <div class="seg" role="radiogroup" aria-label="${title}">
      ${options.map(([v, t]) => `<label><input type="radio" name="${name}" data-s="${s}" data-k="${key}" value="${v}" /><span>${t}</span></label>`).join('')}
    </div>
  </div>`;
}

function personCard(s) {
  return `
  <div class="person ${s}">
    <h3>${SPOUSE_LABEL[s]} ${SPOUSE_EMOJI[s]}</h3>
    ${moneyField(s, 'salary', '2026년 예상 총급여')}
    ${moneyField(s, 'credit', '현재까지 공제대상 일반 신용카드')}
    ${moneyField(s, 'debit', '<span class="basic-only">현재까지 공제대상 일반 체크카드·현금영수증</span><span class="detail-inline">직불·체크카드 일반 사용분</span>')}
    ${moneyField(s, 'cash', '현금영수증 일반 사용분', { detailOnly: true })}
    <p class="inline-note" id="${s}-hidden-note" hidden></p>
    <p class="sub-title detail-only">특별사용분 · 기타</p>
    ${moneyField(s, 'culture', '적격 문화체육 사용분', { detailOnly: true })}
    <div class="field detail-only" id="${s}-culture-method-wrap" hidden>
      <span class="lbl">문화체육 결제수단 (총급여 7천만 원 초과라서 일반 사용분으로 계산)</span>
      <div class="seg">${METHODS.map((m) => `<label><input type="radio" name="${s}-cultureMethod" data-s="${s}" data-k="cultureMethod" value="${m}" /><span>${METHOD_LABEL[m]}</span></label>`).join('')}</div>
    </div>
    ${moneyField(s, 'market', '전통시장 사용분', { detailOnly: true })}
    ${moneyField(s, 'transit', '대중교통 사용분', { detailOnly: true })}
    ${seg(s, 'children', [[0, '0명'], [1, '1명'], [2, '2명 이상']], '공제대상 자녀 수', 'children')}
    ${seg(s, 'incomeType', [['wage', '근로소득만'], ['mixed', '근로+사업'], ['none', '근로소득 없음']], '소득 종류', 'incomeType')}
    ${seg(s, 'workFullYear', [['true', '1년 내내 근무'], ['false', '올해 중도 입사']], '2026년 근로제공기간', 'work')}
    <div class="field detail-only" id="${s}-month-wrap" hidden>
      <label for="${s}-workStartMonth">입사(근로 시작) 월</label>
      <select id="${s}-workStartMonth" data-s="${s}" data-k="workStartMonth">
        ${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}월</option>`).join('')}
      </select>
      <p class="field-help" id="${s}-month-help"></p>
    </div>
  </div>`;
}

function buildPeople() {
  $('#people').innerHTML = personCard('bride') + personCard('groom');
}

function buildTaxBox() {
  const person = (s) => `
    <div class="tax-person">
      <b>${SPOUSE_LABEL[s]} ${SPOUSE_EMOJI[s]}</b>
      <div class="seg" role="radiogroup" aria-label="${SPOUSE_LABEL[s]} 세율 정보">
        ${[['none', '모름'], ['marginal', '한계세율 선택'], ['base', '과세표준 입력']].map(([v, t]) => `<label><input type="radio" name="tax-${s}-mode" data-tax="${s}" data-tk="mode" value="${v}" /><span>${t}</span></label>`).join('')}
      </div>
      <div class="field" id="tax-${s}-rate-wrap" hidden>
        <label for="tax-${s}-rate">한계소득세율</label>
        <select id="tax-${s}-rate" data-tax="${s}" data-tk="rate">
          ${rules.marginalRateOptionsPct.map((r) => `<option value="${r}">${r}%</option>`).join('')}
        </select>
      </div>
      <div class="field" id="tax-${s}-base-wrap" hidden>
        <label for="tax-${s}-base">이번 결제 반영 전 예상 과세표준</label>
        <div class="money"><input id="tax-${s}-base" data-tax="${s}" data-tk="base" type="text" inputmode="decimal" autocomplete="off" placeholder="0" /><span>만 원</span></div>
        <p class="field-help" id="tax-${s}-base-help"></p>
      </div>
    </div>`;
  $('#tax-box').innerHTML = `
    <div class="inner">
      <p class="note">각자의 세율 정보를 넣으면 <b>세금 절감 효과 추정</b>을 보여드려요. 연봉만으로는 한계세율을 확정할 수 없어서 자동으로 정하지 않아요.</p>
      ${person('bride')}${person('groom')}
      <div id="tax-out"></div>
    </div>`;
}

function itemCard(it) {
  const id = it.id;
  return `
  <div class="item" data-item="${id}">
    <div class="item-grid">
      <div class="full"><label class="lbl" for="it-${id}-name">이름</label><input type="text" id="it-${id}-name" data-it="${id}" data-ik="name" value="${esc(it.name)}" maxlength="30" placeholder="예: 웨딩홀 잔금" /></div>
      <div class="full"><label class="lbl" for="it-${id}-amount">금액</label>
        <div class="money"><input id="it-${id}-amount" data-it="${id}" data-ik="amount" type="text" inputmode="decimal" autocomplete="off" value="${esc(formatInputManwon(it.amount))}" placeholder="0" /><span>만 원</span></div>
        <p class="field-help" id="it-${id}-amount-help"></p></div>
      <div><label class="lbl" for="it-${id}-year">실제 결제 연도</label>
        <select id="it-${id}-year" data-it="${id}" data-ik="year"><option value="2026" ${it.year === 2026 ? 'selected' : ''}>2026년</option><option value="2027" ${it.year !== 2026 ? 'selected' : ''}>2027년 이후</option></select></div>
      <div><label class="lbl" for="it-${id}-status">공제대상 여부</label>
        <select id="it-${id}-status" data-it="${id}" data-ik="status">
          <option value="ok" ${it.status === 'ok' ? 'selected' : ''}>공제대상 확인</option>
          <option value="unknown" ${it.status === 'unknown' ? 'selected' : ''}>확인 필요</option>
          <option value="excluded" ${it.status === 'excluded' ? 'selected' : ''}>공제 제외 항목</option>
        </select></div>
      <div class="full"><span class="lbl">업체가 받는 결제수단</span>
        <div class="methods">${METHODS.map((m) => `<label><input type="checkbox" data-it="${id}" data-ik="m-${m}" ${it.methods[m] ? 'checked' : ''} />${METHOD_LABEL[m]}</label>`).join('')}</div></div>
      <label class="check full"><input type="checkbox" data-it="${id}" data-ik="splittable" ${it.splittable ? 'checked' : ''} /> 부부 분할결제 가능 (업체 확인함)</label>
      <label class="check full"><input type="checkbox" data-it="${id}" data-ik="alreadyIncluded" ${it.alreadyIncluded ? 'checked' : ''} /> 이미 위 STEP 1 사용액에 포함된 금액이에요</label>
    </div>
    <div class="item-foot"><span id="it-${id}-badge"></span><button type="button" class="linkbtn" data-remove="${id}">삭제</button></div>
  </div>`;
}

function buildItems() {
  $('#items').innerHTML = state.items.map(itemCard).join('') || '<p class="note">결제 건을 추가해 주세요.</p>';
}

function newItem(name = '', amount = '') {
  return { id: itemSeq++, name, amount, year: 2026, status: 'ok', methods: ALL_METHODS(), splittable: false, alreadyIncluded: false };
}

// ───────────── 상태 → 입력창 동기화 ─────────────

function syncInputs() {
  document.body.classList.toggle('detail', state.detail);
  $('#btn-detail').textContent = state.detail ? '간단하게 계산하기로 돌아가기' : '🔍 더 정확하게 계산하기';
  $('#btn-detail').setAttribute('aria-expanded', String(state.detail));
  $('#pay-simple').hidden = state.detail;
  $('#pay-detail').hidden = !state.detail;
  for (const s of SPOUSES) {
    const p = state.p[s];
    for (const k of ['salary', 'credit', 'debit', 'cash', 'culture', 'market', 'transit']) $(`#${s}-${k}`).value = formatInputManwon(p[k]);
    for (const k of ['children', 'incomeType', 'workFullYear', 'cultureMethod']) {
      document.querySelectorAll(`input[name="${s}-${k}"]`).forEach((r) => (r.checked = r.value === String(p[k])));
    }
    $(`#${s}-workStartMonth`).value = String(p.workStartMonth);
    const t = state.tax[s];
    document.querySelectorAll(`input[name="tax-${s}-mode"]`).forEach((r) => (r.checked = r.value === t.mode));
    $(`#tax-${s}-rate`).value = t.rate;
    $(`#tax-${s}-base`).value = formatInputManwon(t.base);
  }
  $('#amount').value = formatInputManwon(state.amount);
  $('#split-ok').checked = state.splitOk;
  buildItems();
}

// ───────────── 계산 ─────────────

function parsePerson(s) {
  const raw = state.p[s];
  const errors = {};
  const person = { incomeType: raw.incomeType, children: Number(raw.children), cultureMethod: raw.cultureMethod };
  for (const k of ['salary', 'credit', 'debit', 'cash', 'culture', 'market', 'transit']) {
    const r = parseManwon(raw[k]);
    person[k] = r.won;
    if (r.error) errors[k] = r.error;
    else if (r.warning) errors[k] = r.warning;
  }
  return { person, errors };
}

function parseTax(s) {
  const t = state.tax[s];
  if (t.mode === 'marginal') return { mode: 'marginal', ratePct: Number(t.rate) };
  if (t.mode === 'base') {
    const r = parseManwon(t.base);
    if (r.error || r.won <= 0) return { mode: 'none', error: r.error };
    return { mode: 'base', base: r.won };
  }
  return { mode: 'none' };
}

function currentItems() {
  if (!state.detail) {
    return [{ id: 0, name: '결제 예정 금액', amount: parseManwon(state.amount).won, year: YEAR, status: 'ok', methods: ALL_METHODS(), splittable: state.splitOk, alreadyIncluded: false }];
  }
  return state.items.map((it) => ({ ...it, amount: parseManwon(it.amount).won }));
}

function compute() {
  const P = { bride: parsePerson('bride'), groom: parsePerson('groom') };
  const tax = { bride: parseTax('bride'), groom: parseTax('groom') };
  const items = currentItems();
  const cls = classifyItems(items, YEAR);
  const bride = P.bride.person;
  const groom = P.groom.person;
  const base = { bride: computeCardDeduction(bride, rules), groom: computeCardDeduction(groom, rules) };
  const scenarios = cls.total > 0 ? compareScenarios({ bride, groom, amount: cls.total, taxInfo: tax }, rules) : [];
  // 업체 결제수단 제약 (상세 모드)
  for (const sc of scenarios) {
    sc.unsupported = cls.included.filter((it) => !it.methods[sc.method]).map((it) => it.name || '이름 없는 결제');
  }
  const objective = tax.bride.mode !== 'none' && tax.groom.mode !== 'none' ? 'saving' : 'deduction';
  return { P, tax, items, cls, bride, groom, base, scenarios, objective };
}

const savingOf = (sc) => (sc.delta === 0 ? 0 : sc.saving ? sc.saving.total : null);

// ───────────── 결과 표시 ─────────────

function hasSpecial(p) {
  return p.culture > 0 || p.market > 0 || p.transit > 0;
}

const TOPIC = { bride: '신부는', groom: '신랑은' };

function personStatus(s, b, amount) {
  const name = SPOUSE_LABEL[s];
  const who = TOPIC[s];
  if (!b.eligible) {
    if (b.reason === 'NO_EARNED_INCOME') return `${who} 근로소득이 없어 <b>근로소득 연말정산 카드공제 대상이 아니에요</b>.`;
    return `${name}의 총급여를 넣으면 계산돼요.`;
  }
  const min = formatWon(b.minUsage);
  if (b.belowMinimum && b.shortfallToMinimum === 0) {
    return `${who} 공제대상 사용액이 딱 총급여 25%(최저사용금액 ${min})만큼이라, <b>이번 결제부터 바로 공제</b>가 시작돼요. 한도는 ${formatWon(b.limit)}이에요.`;
  }
  if (b.belowMinimum) {
    const gap = b.shortfallToMinimum;
    const after = gap >= amount
      ? `이번 결제(${formatWon(amount)})를 다 써도 기준을 넘지 못해 공제가 늘지 않아요.`
      : `${name} 명의로 결제하면 먼저 ${formatWon(gap)}이 기준을 채우는 데 쓰이고, 나머지부터 공제돼요.`;
    return `${who} 아직 총급여 25%(최저사용금액 ${min})까지 <b>${formatWon(gap)}</b> 남았어요. ${after}`;
  }
  if (b.deductible >= b.limit) {
    return `${who} 이미 일반 카드 소득공제 <b>한도(${formatWon(b.limit)})를 채웠어요</b>. 웨딩 결제 같은 일반 사용분을 더해도 공제가 늘지 않아요.`;
  }
  const room = b.limit - b.deductible;
  const needDebit = Math.ceil((room * 100) / rules.ratesPct.debit);
  const needCredit = Math.ceil((room * 100) / rules.ratesPct.credit);
  return `${who} 25% 기준을 넘었고 한도까지 <b>${formatWon(room)}</b> 여유가 있어요. 체크카드·현금영수증이면 약 ${formatWon(needDebit)}, 신용카드면 약 ${formatWon(needCredit)} 결제까지 공제가 늘어나요.`;
}

function render() {
  const c = compute();
  window.__lastCalc = c; // 디버그·테스트용 (네트워크 전송 없음)

  // 입력 도움말
  for (const s of SPOUSES) {
    const { person, errors } = c.P[s];
    for (const k of ['salary', 'credit', 'debit', 'cash', 'culture', 'market', 'transit']) {
      const help = $(`#${s}-${k}-help`);
      if (errors[k]) {
        help.textContent = errors[k];
        help.classList.toggle('err', !errors[k].includes('버렸'));
      } else {
        help.textContent = person[k] > 0 ? `= ${formatWon(person[k])}` : '';
        help.classList.remove('err');
      }
    }
    if (person.salary > 0) {
      $(`#${s}-salary-help`).textContent = `= ${formatWon(person.salary)} · 25% 기준 ${formatWon(Math.floor((person.salary * rules.minUsageRatePct) / 100))}`;
    }
    const high = person.salary > rules.salaryThreshold;
    $(`#${s}-culture-method-wrap`).hidden = !(high && person.culture > 0);
    $(`#${s}-month-wrap`).hidden = state.p[s].workFullYear !== false;
    $(`#${s}-month-help`).textContent = `${state.p[s].workStartMonth}월 입사 전 사용분은 빼고, 근로기간 중 사용한 공제대상 금액만 넣어 주세요. 총급여는 실제 받는 금액 기준이에요.`;
    const note = $(`#${s}-hidden-note`);
    const hiddenSpecial = !state.detail && (hasSpecial(person) || person.cash > 0 || person.children > 0 || person.incomeType !== 'wage');
    note.hidden = !hiddenSpecial;
    note.textContent = hiddenSpecial ? '※ 상세 입력값(특별사용분·자녀 등)도 계산에 반영 중이에요.' : '';
  }
  const amtR = parseManwon(state.amount);
  $('#amount-help').textContent = amtR.error ? amtR.error : amtR.won > 0 ? `= ${formatWon(amtR.won)}` : '';
  $('#amount-help').className = `field-help ${amtR.error ? 'err' : ''}`;
  for (const s of SPOUSES) {
    const t = state.tax[s];
    $(`#tax-${s}-rate-wrap`).hidden = t.mode !== 'marginal';
    $(`#tax-${s}-base-wrap`).hidden = t.mode !== 'base';
    const br = parseManwon(t.base);
    $(`#tax-${s}-base-help`).textContent = br.error || (br.won > 0 ? `= ${formatWon(br.won)}` : '');
  }
  if (state.detail) {
    for (const it of state.items) {
      const r = parseManwon(it.amount);
      const help = $(`#it-${it.id}-amount-help`);
      if (help) {
        help.textContent = r.error || (r.won > 0 ? `= ${formatWon(r.won)}` : '');
        help.className = `field-help ${r.error ? 'err' : ''}`;
      }
      const badge = $(`#it-${it.id}-badge`);
      if (badge) badge.innerHTML = itemBadge(it, r.won);
    }
  }

  renderResult(c);
}

function itemBadge(it, won) {
  if (won <= 0) return '';
  if (it.year !== YEAR) return '<span class="pill no">2027년 이후 · 이번 계산 제외</span>';
  if (it.status === 'excluded') return '<span class="pill no">공제 제외 · 계산 제외</span>';
  if (it.alreadyIncluded) return '<span class="pill no">이미 포함 · 중복 제외</span>';
  if (!it.methods.credit && !it.methods.debit && !it.methods.cash) return '<span class="pill no">카드·현금영수증 불가 · 계산 제외</span>';
  if (it.status === 'unknown') return '<span class="pill check">확인 필요 · 공제대상 가정</span>';
  return '<span class="pill ok">공제대상 · 계산 반영</span>';
}

const SKIP_LABEL = { YEAR: '2027년 이후 결제(2027년 귀속 세법 미검증)', EXCLUDED: '공제 제외 항목', ALREADY_INCLUDED: '이미 사용액에 포함(중복 방지)', NO_METHOD: '카드·현금영수증 결제 불가' };

function renderResult(c) {
  const box = $('#result');
  const extras = $('#extras');
  const { scenarios, cls, base } = c;
  const head = `<div class="step-head"><span class="step-no">STEP 3</span><h2>계산 결과가 나왔어요!</h2></div>`;

  const bothIneligible = !base.bride.eligible && !base.groom.eligible;
  if (cls.total <= 0 || bothIneligible) {
    let msg = '결제 예정 금액을 넣으면 결과가 바로 나와요 💌';
    if (base.bride.reason === 'NO_EARNED_INCOME' && base.groom.reason === 'NO_EARNED_INCOME') msg = '두 분 모두 근로소득이 없으면 근로소득 연말정산 카드 소득공제 대상이 아니에요.';
    else if (bothIneligible && cls.total > 0) msg = '신랑·신부 총급여를 넣어 주세요.';
    else if (cls.skipped.length && cls.total <= 0) msg = '2026년 계산에 넣을 수 있는 결제 건이 없어요.' + skippedHtml(cls);
    box.innerHTML = `${head}<p class="empty">${msg}</p>`;
    extras.hidden = true;
    return;
  }
  extras.hidden = false;

  // 추천: 업체가 받는 결제수단으로 전 건 결제 가능한 시나리오 중 1순위
  const feasible = scenarios.filter((s) => s.unsupported.length === 0 && s.before.eligible);
  const ranked = rankDesc(feasible.map(({ rank, tied, ...r }) => r), (x) => x.delta);
  const top = ranked[0];
  const tiedTop = ranked.filter((r) => top && r.rank === 1);
  const maxDelta = Math.max(1, ...scenarios.map((s) => s.delta));
  const special = !state.detail;
  const anyAssumed = cls.included.some((i) => i.assumed);

  let recoHtml;
  if (!top) {
    recoHtml = `<div class="reco"><p class="title">한 가지 방법으로 전부 결제할 수 없어요</p><p class="tie">업체별 결제수단이 달라요. 아래 '분할결제 비교'에서 건별 최적 조합을 확인해 주세요.</p></div>`;
  } else if (top.delta <= 0) {
    recoHtml = `<div class="reco"><div class="who">🤍</div><p class="title">어느 쪽으로 결제해도<br/>추가 소득공제가 없어요</p>
      <p class="tie">두 분 모두 25% 기준에 못 미치거나 이미 공제한도를 채웠어요. 이럴 땐 <b>카드 할인·포인트·무이자 할부</b> 혜택이 큰 쪽으로 결제하세요.</p></div>`;
  } else {
    const others = tiedTop.slice(1).map((t) => t.label);
    recoHtml = `<div class="reco">
      <div class="who">${SPOUSE_EMOJI[top.spouse]}</div>
      <p class="title ${top.spouse}">${esc(top.label)} 추천!</p>
      ${others.length ? `<p class="tie">${others.map(esc).join(', ')}도 공제액이 같아요 (공동 1순위)</p>` : ''}
      <p class="amount-label">추가 소득공제 예상액</p>
      <p class="amount" data-testid="top-delta">+${formatWon(top.delta)}</p>
      <p class="tie">${formatWon(cls.total)}을 ${esc(top.label)}로 결제할 때 · 소득공제 기준 순위</p>
    </div>`;
  }

  const accuracy = [];
  if (special) accuracy.push('전통시장·대중교통·문화체육 같은 <b>특별사용분은 넣지 않은 일반 사용분 기준</b> 예상치예요. 정확한 최종 공제액은 \'더 정확하게 계산하기\'에서 확인하세요.');
  if (anyAssumed) accuracy.push('공제대상 여부가 <b>\'확인 필요\'</b>인 결제가 공제대상이라고 가정한 시뮬레이션이 포함돼 있어요.');
  accuracy.push('소득공제액은 <b>환급액이 아니에요</b>. 실제 세금 감소액은 세율·납부세액에 따라 달라요.');

  const bars = scenarios.map((s) => {
    const w = Math.round((s.delta / maxDelta) * 100);
    const isTop = top && top.delta > 0 && s.delta === top.delta && s.unsupported.length === 0;
    const sub = [];
    if (!s.before.eligible) sub.push(s.before.reason === 'NO_EARNED_INCOME' ? '근로소득 없음 · 공제 대상 아님' : '총급여 미입력');
    if (s.unsupported.length) sub.push(`⚠ ${s.unsupported.map(esc).join(', ')}: 이 결제수단 불가`);
    return `<div class="bar-row ${isTop ? 'top' : ''}" data-scenario="${s.id}">
      <div class="bar-top"><span><span class="rank">${s.rank}위${s.tied ? '(공동)' : ''}</span>${esc(s.label)}</span><span class="val">+${formatWon(s.delta)}</span></div>
      <div class="bar-track" role="img" aria-label="${esc(s.label)} 추가 소득공제 ${formatWon(s.delta)}"><div class="bar-fill ${s.spouse}" style="width:${w}%"></div></div>
      ${sub.length ? `<div class="bar-sub">${sub.join(' · ')}</div>` : ''}
    </div>`;
  }).join('');

  const reasons = SPOUSES.map((s) => `<p>${SPOUSE_EMOJI[s]} ${personStatus(s, base[s], cls.total)}</p>`).join('');
  let conclusion = '';
  if (top && top.delta > 0) {
    const other = top.spouse === 'bride' ? 'groom' : 'bride';
    const otherBest = Math.max(0, ...scenarios.filter((x) => x.spouse === other).map((x) => x.delta));
    conclusion = otherBest < top.delta
      ? `<p>👉 그래서 이번 결제는 <b>${SPOUSE_LABEL[top.spouse]} 명의</b>로 할 때 소득공제액이 ${formatWon(top.delta - otherBest)} 더 커요.</p>`
      : `<p>👉 두 분 중 누구 명의로 해도 최대 공제액이 같아요.</p>`;
    if (top.method !== 'credit') conclusion += `<p>같은 사람이라면 체크카드·현금영수증(30%)이 신용카드(15%)보다 공제가 같거나 커요.</p>`;
  }
  const warns = [];
  for (const s of SPOUSES) {
    const p = c.P[s].person;
    if (p.incomeType === 'mixed') warns.push(`${SPOUSE_LABEL[s]}: 근로소득과 사업소득이 함께 있으면 종합소득세 신고 때 세금 효과가 달라질 수 있어 절세 추정이 더 복잡해요.`);
    if (base[s].cultureReclassified) warns.push(`${SPOUSE_LABEL[s]}: 총급여 7천만 원 초과라 문화체육 사용분은 ${METHOD_LABEL[p.cultureMethod]} 일반 사용분으로 계산했어요.`);
    if (state.p[s].workFullYear === false) warns.push(`${SPOUSE_LABEL[s]}: 중도 입사자는 ${state.p[s].workStartMonth}월 이후 근로기간 중 사용분만 공제대상이에요.`);
    if (p.children > 0) warns.push(`${SPOUSE_LABEL[s]}: 자녀 ${p.children === 2 ? '2명 이상' : '1명'} 한도를 적용했어요. 그 자녀를 본인이 기본공제받는 경우에만 해당해요.`);
  }

  box.innerHTML = `${head}
    ${recoHtml}
    <div class="accuracy ${special || anyAssumed ? 'warn' : ''}">${accuracy.map((a) => `<div>• ${a}</div>`).join('')}</div>
    <div class="step-head" style="margin-top:18px"><span class="step-no">STEP 4</span><h2>6가지 결제 방법 비교</h2></div>
    <p class="note">추가 소득공제 예상액이 큰 순서예요. (세금 절감액 순위와 다를 수 있어요)</p>
    <div class="chart">${bars}</div>
    <div class="reasons"><h3>💬 추천 이유</h3>${reasons}${conclusion}</div>
    ${warns.length ? `<div class="warnbox">${warns.map((w) => `<div>• ${esc(w)}</div>`).join('')}</div>` : ''}
    ${cls.skipped.length ? skippedHtml(cls) : ''}`;

  renderTax(c, top);
  renderSplit(c, top);
  renderBasis(c, top);
}

function skippedHtml(cls) {
  return `<div class="warnbox">계산에서 뺀 결제: ${cls.skipped.map((s) => `${esc(s.name || '이름 없음')} ${formatWon(s.amount)}(${SKIP_LABEL[s.reason]})`).join(', ')}</div>`;
}

function renderTax(c, top) {
  const out = $('#tax-out');
  const anyTax = SPOUSES.some((s) => c.tax[s].mode !== 'none');
  const rows = c.scenarios.map((s) => {
    const sv = savingOf(s);
    return `<tr><td>${esc(s.label)}</td><td>${formatWonExact(s.delta)}</td><td>${sv === null ? '세율 정보 없음' : formatWonExact(sv)}</td></tr>`;
  }).join('');
  let compare = '';
  const known = c.scenarios.filter((s) => savingOf(s) !== null);
  if (anyTax && top && top.delta > 0) {
    const same = c.scenarios.find((s) => s.spouse !== top.spouse && s.method === top.method);
    const a = savingOf(top);
    const b = same ? savingOf(same) : null;
    if (a !== null && b !== null) {
      compare = `<p class="note"><b>${esc(top.label)}</b>와 <b>${esc(same.label)}</b>의 세금 절감 효과 추정 차이: <b data-testid="tax-diff">${formatWonExact(a - b)}</b> (지방소득세 10% 포함, 확정 환급액 아님)</p>`;
    }
  }
  let bestSaving = '';
  if (c.objective === 'saving' && known.length === c.scenarios.length) {
    const r = rankDesc(c.scenarios.filter((s) => s.unsupported.length === 0).map(({ rank, tied, ...x }) => x), savingOf);
    if (r[0]) bestSaving = `<p class="note">세금 절감 효과 추정 기준 1순위: <b>${r.filter((x) => x.rank === 1).map((x) => esc(x.label)).join(', ')}</b></p>`;
  } else if (anyTax) {
    bestSaving = '<p class="note">한 분의 세율 정보만 있어서 세금 절감 효과 기준 순위는 정하지 않았어요.</p>';
  }
  out.innerHTML = `
    <div class="table-wrap"><table><thead><tr><th>결제 방법</th><th>추가 소득공제</th><th>세금 절감 추정</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${compare}${bestSaving}
    <p class="tiny">• 한계세율 방식: 추가 소득공제 × 세율 × 1.1(지방소득세)로 단순 추정해요. 실제 결정세액·환급액을 보장하지 않아요.<br/>
    • 과세표준 방식: 국세청 기본세율표(6~45%)로 공제 전후 산출세액 차이를 계산하고, 구간 경계를 넘으면 구간별 세율을 그대로 적용해요.<br/>
    • 근로소득세액공제·자녀세액공제 등 다른 세액공제로 결정세액이 이미 작다면 실제 절세액은 이보다 적거나 0일 수 있어요. 이미 낸 세금 정보 없이는 환급액을 확정할 수 없어요.</p>`;
}

function renderSplit(c, top) {
  const box = $('#split-box');
  const taxInfo = c.tax;
  const objLabel = c.objective === 'saving' ? '세금 절감 효과 추정' : '추가 소득공제';
  const val = (ev) => (c.objective === 'saving' ? ev.saving : ev.deduction);
  const splitItems = c.cls.included.filter((i) => i.splittable);
  const useOptimizer = state.detail && (c.cls.included.length > 1 || splitItems.length > 0);

  if (!state.detail) {
    if (!state.splitOk) {
      box.innerHTML = `<div class="inner"><p class="note">업체에 부부 분할결제가 되는지 먼저 확인해 주세요. STEP 2에서 '분할결제 가능' 체크하면 신부·신랑 비율별로 비교해 드려요.</p></div>`;
      return;
    }
    const sp = compareSplit({ bride: c.bride, groom: c.groom, amount: c.cls.total, taxInfo, objective: c.objective }, rules);
    const fmtSide = (amt, m) => (amt > 0 ? `${formatWon(amt)}<br/><span class="tiny">${METHOD_LABEL[m]}</span>` : '-');
    const rows = sp.rows.map((r) => `<tr class="${val(r) === val(sp.best) ? 'best' : ''}"><td>${r.bridePct}% : ${100 - r.bridePct}%</td><td>${fmtSide(r.brideAmt, r.brideMethod)}</td><td>${fmtSide(r.groomAmt, r.groomMethod)}</td><td>${formatWonExact(val(r))}</td></tr>`).join('');
    const b = sp.best;
    const plan = [b.brideAmt > 0 ? `신부 ${METHOD_LABEL[b.brideMethod]} ${formatWon(b.brideAmt)}` : null, b.groomAmt > 0 ? `신랑 ${METHOD_LABEL[b.groomMethod]} ${formatWon(b.groomAmt)}` : null].filter(Boolean).join(' + ');
    const gain = top ? val(b) - (c.objective === 'saving' ? savingOf(top) ?? 0 : top.delta) : 0;
    box.innerHTML = `<div class="inner">
      <p class="note">신부 : 신랑 비율 (10% 간격, 각자 가장 유리한 결제수단 기준) · 기준: ${objLabel}</p>
      <div class="table-wrap"><table><thead><tr><th>신부:신랑</th><th>신부</th><th>신랑</th><th>${objLabel}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note">🔎 <b>${formatWon(sp.step)} 간격 전수 비교</b> 최적: <b>${plan}</b> → ${objLabel} <b>${formatWonExact(val(b))}</b>${gain > 0 ? ` (한 사람 결제보다 +${formatWonExact(gain)})` : ' (한 사람 결제와 같거나 그 이하라 나눌 필요 없어요)'}</p>
      <p class="tiny">체크카드와 현금영수증은 공제율과 차감 순서가 같아 계산 결과가 같아요.</p>
    </div>`;
    return;
  }

  if (!useOptimizer) {
    box.innerHTML = `<div class="inner"><p class="note">결제 건마다 '부부 분할결제 가능'을 체크하거나 결제 건을 2개 이상 넣으면 전체 조합을 비교해 드려요.</p></div>`;
    return;
  }
  const opt = optimizeItems({ bride: c.bride, groom: c.groom, items: c.cls.included, taxInfo, objective: c.objective }, rules);
  if (!opt.result) {
    box.innerHTML = `<div class="inner"><p class="note">비교할 수 있는 결제 건이 없어요.</p></div>`;
    return;
  }
  const lines = opt.plan.map((p) => `<tr><td>${esc(p.item.name || '이름 없음')}<br/><span class="tiny">${formatWon(p.item.amount)}</span></td><td>${p.parts.filter((x) => x.amount > 0).map((x) => `${SPOUSE_LABEL[x.spouse]} ${METHOD_LABEL[x.method]} ${formatWon(x.amount)}`).join('<br/>')}</td></tr>`).join('');
  const bestUniform = top ? (c.objective === 'saving' ? savingOf(top) ?? 0 : top.delta) : 0;
  box.innerHTML = `<div class="inner">
    <p class="note">모든 결제 건을 <b>합쳐서</b> 공제한도·25% 기준을 반영해 비교했어요. 건별로 따로 고르면 한도 때문에 최적이 아닐 수 있어요.</p>
    <div class="table-wrap"><table><thead><tr><th>결제 건</th><th>추천 결제</th></tr></thead><tbody>${lines}</tbody></table></div>
    <p class="note">전체 ${objLabel}: <b>${formatWonExact(val(opt.result))}</b>${top ? ` (한 가지 방법으로 전부 결제 시 최대 ${formatWonExact(bestUniform)})` : ''}</p>
    <p class="tiny">${opt.exhaustive ? `정확한 전수 비교 (${comma(opt.evaluated)}가지 조합, 분할은 10% 간격)` : `조합이 너무 많아(${comma(opt.combos)}가지) <b>근사 탐색</b>(좌표 하강)으로 찾은 결과예요. 실제 최적과 다를 수 있어요.`}</p>
  </div>`;
}

function basisTable(label, b) {
  if (!b.eligible) return `<p class="note">${label}: ${b.reason === 'NO_EARNED_INCOME' ? '근로소득 없음 → 계산 대상 아님' : '총급여 미입력'}</p>`;
  const r = (k, v) => `<tr><td>${k}</td><td>${formatWonExact(v)}</td></tr>`;
  return `<p class="note"><b>${label}</b></p><div class="table-wrap"><table><tbody>
    ${r('⑥ 신용카드', b.usage.credit)}${r('⑦+⑧ 체크·현금영수증', b.usage.debit + b.usage.cash)}${r('⑨ 문화체육', b.usage.culture)}${r('⑩ 전통시장', b.usage.market)}${r('⑪ 대중교통', b.usage.transit)}
    ${r('⑫ 신용카드 ×15%', b.applied.credit)}${r('⑬ 체크·현금 ×30%', b.applied.debitCash)}${r('⑭ 문화체육 ×30%', b.applied.culture)}${r('⑮ 전통시장 ×40%', b.applied.market)}${r('⑯ 대중교통 ×40%', b.applied.transit)}
    ${r('⑰-2 최저사용금액(총급여×25%)', b.minUsage)}${r(`⑰-3 공제제외금액 (${b.exclusionTier}순위까지 차감)`, b.exclusion)}
    ${r('⑱ 공제가능금액', b.deductible)}${r('⑲ 기본 공제한도', b.limit)}${r('⑳ 일반공제금액', b.general)}
    ${r('㉑-1 추가공제 가능금액', b.additionalPossible)}${r('㉑-2 추가공제 한도', b.additionalLimit)}${r('㉒ 추가공제금액', b.additional)}
    <tr class="best"><td>㉓ 최종 공제금액</td><td>${formatWonExact(b.final)}</td></tr>
  </tbody></table></div>`;
}

function renderBasis(c, top) {
  const parts = [];
  for (const s of SPOUSES) {
    parts.push(basisTable(`${SPOUSE_LABEL[s]} — 현재(결제 전)`, c.base[s]));
    if (top && top.spouse === s) parts.push(basisTable(`${SPOUSE_LABEL[s]} — ${top.label}로 ${formatWon(top.amount)} 결제 후`, top.after));
  }
  $('#basis-box').innerHTML = `<div class="inner">
    <p class="tiny">2026년 「신용카드등 소득공제 신청서」(별지 제74호의6서식, 2026.3.20. 개정) 산식 그대로예요.<br/>
    ⑰-3: 신용카드 ≥ 최저사용금액 → 최저×15% / 신용+체크·현금·문화 ≥ 최저 → 신용×15% + (최저−신용)×30% / 그 외 → 신용×15% + (체크·현금·문화)×30% + 나머지×40%<br/>
    ㉒ 추가공제 = min(⑱−⑲, ⑭+⑮+⑯, ㉑-2 추가한도). 원 미만은 버려요.</p>
    ${parts.join('')}</div>`;
}

// ───────────── 복사·초기화·데모 ─────────────

function resultText() {
  const c = compute();
  if (c.cls.total <= 0) return '';
  const lines = ['[신랑신부 카드 소득공제 계산 결과 · 2026년 귀속]', `결제 예정 금액: ${formatWon(c.cls.total)}`, ''];
  for (const s of c.scenarios) {
    const sv = savingOf(s);
    lines.push(`${s.rank}위${s.tied ? '(공동)' : ''} ${s.label}: 추가 소득공제 +${formatWon(s.delta)}${sv !== null && sv > 0 ? ` / 세금 절감 추정 ${formatWonExact(sv)}` : ''}`);
  }
  lines.push('', '※ 소득공제 예상액이며 환급액이 아니에요. 실제 공제액은 연말정산 결과에 따라 달라질 수 있어요.', '결혼 준비도 똑똑하게, 리밍과 함께 🤍 @wedding_liming');
  return lines.join('\n');
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.textContent = ''), 2500);
}

async function copyResult() {
  const text = resultText();
  if (!text) return toast('먼저 금액을 입력해 주세요.');
  try {
    await navigator.clipboard.writeText(text);
    toast('결과를 복사했어요!');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('결과를 복사했어요!'); } catch { toast('복사에 실패했어요.'); }
    ta.remove();
  }
}

function reset() {
  state = freshState();
  syncInputs();
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function loadDemo() {
  state = freshState();
  state.p.bride.salary = '6000';
  state.p.bride.credit = '1500';
  state.p.groom.salary = '8000';
  state.p.groom.credit = '3700';
  state.amount = '1500';
  state.tax.bride = { mode: 'marginal', rate: '15', base: '' };
  state.items = [newItem('웨딩홀 잔금', '1500')];
  syncInputs();
  render();
}

// ───────────── 이벤트 ─────────────

function formatLive(el) {
  const before = el.value;
  const caret = el.selectionStart ?? before.length;
  const digitsBefore = before.slice(0, caret).replace(/[^\d.]/g, '').length;
  const next = /[^\d.,\s]/.test(before) ? before : formatInputManwon(before);
  if (next !== before) {
    el.value = next;
    let pos = 0;
    let count = 0;
    while (pos < next.length && count < digitsBefore) {
      if (/[\d.]/.test(next[pos])) count++;
      pos++;
    }
    try { el.setSelectionRange(pos, pos); } catch { /* 일부 브라우저 */ }
  }
  return el.value;
}

function onPeopleInput(e) {
  const el = e.target;
  const s = el.dataset.s;
  const k = el.dataset.k;
  if (!s || !k) return;
  const p = state.p[s];
  if (el.type === 'radio') {
    if (k === 'children') p.children = Number(el.value);
    else if (k === 'workFullYear') p.workFullYear = el.value === 'true';
    else p[k] = el.value;
  } else if (el.tagName === 'SELECT') p[k] = Number(el.value);
  else p[k] = formatLive(el).replace(/,/g, '');
  render();
}

function onTaxInput(e) {
  const el = e.target;
  const s = el.dataset.tax;
  if (!s) return;
  const k = el.dataset.tk;
  if (k === 'base') state.tax[s].base = formatLive(el).replace(/,/g, '');
  else state.tax[s][k] = el.value;
  render();
}

function onItemInput(e) {
  const el = e.target;
  const id = Number(el.dataset.it);
  const it = state.items.find((x) => x.id === id);
  if (!it) return;
  const k = el.dataset.ik;
  if (k === 'amount') it.amount = formatLive(el).replace(/,/g, '');
  else if (k === 'name') it.name = el.value;
  else if (k === 'year') it.year = Number(el.value);
  else if (k === 'status') it.status = el.value;
  else if (k.startsWith('m-')) it.methods[k.slice(2)] = el.checked;
  else it[k] = el.checked;
  render();
}

function toggleDetail() {
  state.detail = !state.detail;
  if (state.detail && state.items.length === 0) {
    state.items.push(newItem('웨딩 잔금', state.amount));
    state.items[0].splittable = state.splitOk;
  }
  if (!state.detail) {
    // 간단 모드: 체크카드 칸 하나로 합치고, 결제 건은 계산 대상 합계로
    for (const s of SPOUSES) {
      const p = state.p[s];
      const sum = parseManwon(p.debit).won + parseManwon(p.cash).won;
      if (parseManwon(p.cash).won > 0) {
        p.debit = String(sum / 10_000);
        p.cash = '';
      }
    }
    const cls = classifyItems(currentItemsDetail(), YEAR);
    if (cls.total > 0) state.amount = String(cls.total / 10_000);
    state.splitOk = state.items.some((i) => i.splittable);
  }
  syncInputs();
  render();
  if (state.detail) $('#people').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function currentItemsDetail() {
  return state.items.map((it) => ({ ...it, amount: parseManwon(it.amount).won }));
}

function init() {
  buildPeople();
  buildTaxBox();
  $('#sources').innerHTML = '검증한 공식 자료: ' + rules.sources.map((s) => `<a href="${s.url}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>`).join(' · ');

  $('#people').addEventListener('input', onPeopleInput);
  $('#people').addEventListener('change', (e) => { if (e.target.type === 'radio' || e.target.tagName === 'SELECT') onPeopleInput(e); });
  document.addEventListener('click', (e) => {
    const h = e.target.closest('[data-hint]');
    if (h) {
      const el = document.getElementById(h.dataset.hint);
      if (el) el.classList.toggle('open');
    }
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      state.items = state.items.filter((x) => x.id !== Number(rm.dataset.remove));
      buildItems();
      render();
    }
  });
  $('#tax-box').addEventListener('input', onTaxInput);
  $('#tax-box').addEventListener('change', (e) => { if (e.target.type === 'radio' || e.target.tagName === 'SELECT') onTaxInput(e); });
  $('#items').addEventListener('input', onItemInput);
  $('#items').addEventListener('change', (e) => { if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') onItemInput(e); });
  $('#amount').addEventListener('input', (e) => { state.amount = formatLive(e.target).replace(/,/g, ''); render(); });
  $('#split-ok').addEventListener('change', (e) => { state.splitOk = e.target.checked; render(); });
  $('#btn-add-item').addEventListener('click', () => { state.items.push(newItem()); buildItems(); render(); });
  $('#btn-detail').addEventListener('click', toggleDetail);
  $('#btn-demo').addEventListener('click', loadDemo);
  $('#btn-reset').addEventListener('click', reset);
  $('#btn-reset2').addEventListener('click', reset);
  $('#btn-copy').addEventListener('click', copyResult);

  syncInputs();
  render();
}

init();
