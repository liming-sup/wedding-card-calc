// 입력 파싱과 금액 표시. 부동소수점을 쓰지 않고 문자열로 만 원 → 원 변환.

export const MAX_MANWON = 1_000_000; // 100억 원

/**
 * "6,000" / "1500.5" 같은 만 원 단위 입력을 원 단위 정수로 바꾼다.
 * @returns {{won:number, error:string|null, warning:string|null}}
 */
export function parseManwon(raw) {
  if (raw === null || raw === undefined) return { won: 0, error: null, warning: null };
  let s = String(raw).replace(/[,\s]/g, '').replace(/만원?$/, '');
  if (s === '') return { won: 0, error: null, warning: null };
  if (/^-/.test(s)) return { won: 0, error: '음수는 입력할 수 없어요.', warning: null };
  if (!/^\d*\.?\d*$/.test(s) || s === '.') return { won: 0, error: '숫자만 입력해 주세요.', warning: null };
  let [intPart, frac = ''] = s.split('.');
  intPart = intPart.replace(/^0+(?=\d)/, '') || '0';
  if (intPart.length > 7 || Number(intPart) > MAX_MANWON) {
    return { won: 0, error: '100억 원(1,000,000만 원)보다 큰 금액은 입력할 수 없어요.', warning: null };
  }
  let warning = null;
  if (frac.length > 4) {
    warning = '1원 미만은 버렸어요.';
    frac = frac.slice(0, 4);
  }
  const won = Number(intPart) * 10_000 + Number(frac.padEnd(4, '0'));
  return { won, error: null, warning };
}

/** 입력창용: 정수부에 쉼표 */
export function formatInputManwon(raw) {
  const s = String(raw ?? '').replace(/[^\d.]/g, '');
  if (s === '') return '';
  const [i, ...rest] = s.split('.');
  const intFmt = (i.replace(/^0+(?=\d)/, '') || (rest.length ? '0' : '')).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rest.length ? `${intFmt}.${rest.join('').slice(0, 4)}` : intFmt;
}

export function comma(n) {
  return Math.trunc(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 원 → "1,500만 원" 또는 "1,234,567원" */
export function formatWon(won) {
  const n = Math.trunc(won || 0);
  if (n !== 0 && n % 10_000 === 0) return `${comma(n / 10_000)}만 원`;
  return `${comma(n)}원`;
}

/** 원 → 항상 원 단위 */
export function formatWonExact(won) {
  return `${comma(won || 0)}원`;
}

/** 원 → 만 원 단위 소수 1자리까지 (대략 표기용) */
export function formatManApprox(won) {
  const m = Math.round((won || 0) / 1000) / 10;
  return `${m.toLocaleString('ko-KR')}만 원`;
}
