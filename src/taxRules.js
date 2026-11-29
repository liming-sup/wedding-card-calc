// 귀속연도별 세법 상수. 다른 연도를 추가할 때는 이 객체에 새 키를 더하고,
// verified=false 인 연도는 화면에서 "확정값 아님"으로 처리한다.
// 금액 단위: 원(정수). 비율 단위: 퍼센트(정수).

export const TAX_RULES = {
  2026: {
    year: 2026,
    verified: true,
    // 조특법 제126조의2 / 2026 신용카드등 소득공제 신청서 ⑰-2
    minUsageRatePct: 25,
    // 신청서 ⑫~⑯
    ratesPct: { credit: 15, debit: 30, cash: 30, culture: 30, market: 40, transit: 40 },
    // "7천만원 이하" → salary <= 70,000,000 이 low 구간
    salaryThreshold: 70_000_000,
    // 신청서 작성방법 11 / 조특법 제126조의2 ⑩ (개정 2025.12.23.)
    // index = 부양자녀 수 (0, 1, 2명 이상)
    basicLimit: {
      low: [3_000_000, 3_500_000, 4_000_000],
      high: [2_500_000, 2_750_000, 3_000_000],
    },
    // 신청서 작성방법 13 (㉑-2)
    additionalLimit: { low: 3_000_000, high: 2_000_000 },
    // 소득세법 제55조 기본세율 (국세청 근로소득 세율 안내)
    // [과세표준 하한, 상한(이하), 세율%, 하한까지의 누적세액]
    incomeTaxBrackets: [
      [0, 14_000_000, 6, 0],
      [14_000_000, 50_000_000, 15, 840_000],
      [50_000_000, 88_000_000, 24, 6_240_000],
      [88_000_000, 150_000_000, 35, 15_360_000],
      [150_000_000, 300_000_000, 38, 37_060_000],
      [300_000_000, 500_000_000, 40, 94_060_000],
      [500_000_000, 1_000_000_000, 42, 174_060_000],
      [1_000_000_000, Infinity, 45, 384_060_000],
    ],
    marginalRateOptionsPct: [6, 15, 24, 35, 38, 40, 42, 45],
    localIncomeTaxPct: 10,
    sources: [
      {
        name: '조세특례제한법 제126조의2 제10항 (시행 2026.9.18., 개정 2025.12.23.)',
        url: 'https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1032251007',
      },
      {
        name: '신용카드등 소득공제 신청서 [별지 제74호의6서식] <개정 2026.3.20.>',
        url: 'https://law.go.kr/flDownload.do?flSeq=164579339',
      },
      {
        name: '국세청 근로소득 과세표준 및 세율',
        url: 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7873&mi=2227',
      },
      {
        name: '정책브리핑 「13월의 월급, 나는 얼마나 받을까?」 (2026.10.23.)',
        url: 'https://www.korea.kr/briefing/policyBriefingView.do?newsId=148974171',
      },
    ],
  },
};

export const DEFAULT_YEAR = 2026;

export function getRules(year = DEFAULT_YEAR) {
  const r = TAX_RULES[year];
  if (!r) throw new Error(`${year}년 귀속 세법은 아직 검증되지 않았습니다.`);
  return r;
}
