"""모바일(390px) 브라우저 동작 테스트. 사용: python tests/ui_test.py [스크린샷 폴더]"""
import sys, threading, http.server, functools, os, re
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else None
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
handler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

fails = []
def check(name, cond):
    print(("✔ " if cond else "✖ ") + name)
    if not cond: fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', headless=True)
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    errors, requests = [], []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.on("request", lambda r: requests.append(r.url))
    pg.goto(URL)
    check("초기 화면: 결과 안내 문구", "결제 예정 금액을 넣으면" in pg.inner_text("#result"))

    # 숫자 입력 + 실시간 결과 (테스트 H)
    pg.fill("#bride-salary", "6000"); pg.fill("#bride-credit", "1500")
    pg.fill("#groom-salary", "8000"); pg.fill("#groom-credit", "3700")
    pg.fill("#amount", "1500")
    check("쉼표 자동 표시", pg.input_value("#bride-salary") == "6,000")
    check("만 원 표시", "6,000만 원" in pg.inner_text("#bride-salary-help"))
    res = pg.inner_text("#result")
    check("H: 신부 체크카드 추천", "신부 체크카드 추천!" in res)
    check("H: +300만 원", pg.inner_text("[data-testid=top-delta]") == "+300만 원")
    check("H: 현금영수증 공동 1순위 안내", "공동 1순위" in res)
    check("H: 신랑 한도 채움 이유", "한도(250만 원)를 채웠어요" in res)
    check("결과표 6행", pg.locator(".bar-row").count() == 6)
    check("환급액 아님 안내", "환급액이 아니에요" in res)
    if OUT: pg.screenshot(path=f"{OUT}/mobile_result.png", full_page=True)

    # 세금 절감 추정
    pg.click("#opt-tax summary")
    pg.check("input[name=tax-bride-mode][value=marginal]", force=True)
    pg.select_option("#tax-bride-rate", "15")
    check("H: 세금 절감 효과 차이 495,000원", pg.inner_text("[data-testid=tax-diff]") == "495,000원")

    # 분할결제
    pg.check("#split-ok")
    pg.click("#opt-split summary")
    sp = pg.inner_text("#split-box")
    check("분할 비교 표시", "100% : 0%" in sp and "전수 비교" in sp)

    # 실시간 변경: 신랑 연봉 낮추면 결과 바뀜
    pg.fill("#groom-credit", "2000")
    check("실시간 변경", "신랑" in pg.inner_text(".reasons") and "한도(250만 원)를 채웠어요" not in pg.inner_text(".reasons"))

    # 잘못된 입력
    pg.fill("#bride-credit", "abc")
    check("숫자 아닌 값 에러", "숫자만" in pg.inner_text("#bride-credit-help"))
    pg.fill("#bride-credit", "-5")
    check("음수 에러", "음수" in pg.inner_text("#bride-credit-help"))
    pg.fill("#bride-credit", "1500")

    # 상세 모드
    pg.click("#btn-detail")
    check("상세 입력 표시", pg.is_visible("#bride-market") and pg.is_visible("#items"))
    pg.fill("#bride-market", "1000")
    pg.click("#btn-add-item")
    ids = pg.eval_on_selector_all("[data-item]", "els => els.map(e => e.dataset.item)")
    last = ids[-1]
    pg.fill(f"#it-{last}-name", "스드메 잔금"); pg.fill(f"#it-{last}-amount", "250")
    pg.check(f"[data-it='{last}'][data-ik=alreadyIncluded]")
    check("중복 포함 건 제외 배지", "중복 제외" in pg.inner_text(f"#it-{last}-badge"))
    check("제외 건 안내", "이미 사용액에 포함" in pg.inner_text("#result"))
    pg.select_option(f"#it-{last}-year", "2027")
    check("2027 결제 제외", "2027년 이후" in pg.inner_text(f"#it-{last}-badge"))
    if OUT: pg.screenshot(path=f"{OUT}/mobile_detail.png", full_page=True)

    # 근로소득 없음
    pg.check("input[name=bride-incomeType][value=none]", force=True)
    check("L: 근로소득 없음 안내", "공제 대상이 아니" in pg.inner_text("#result") or "대상이 아니에요" in pg.inner_text("#result"))

    # 가로 스크롤 없음
    sw = pg.evaluate("document.documentElement.scrollWidth")
    check(f"390px 가로 넘침 없음 (scrollWidth={sw})", sw <= 390)

    # 초기화
    pg.click("#btn-reset")
    check("초기화", pg.input_value("#bride-salary") == "" and "결제 예정 금액을 넣으면" in pg.inner_text("#result"))
    # 데모
    pg.click("#btn-demo")
    check("데모 데이터", "신부 체크카드 추천!" in pg.inner_text("#result"))
    if OUT:
        pg.evaluate("window.scrollTo(0,0)")
        pg.screenshot(path=f"{OUT}/mobile_top.png")

    ext = [u for u in requests if not u.startswith(URL.rsplit('/',1)[0]) and not u.startswith("data:")]
    check(f"외부 요청 없음 {ext}", not ext)
    check(f"URL에 개인정보 없음 ({pg.url})", "?" not in pg.url and "#" not in pg.url)
    check(f"콘솔 에러 없음 {errors}", not errors)
    b.close()

srv.shutdown()
print(f"\n{'실패 ' + str(len(fails)) + '개' if fails else '모두 통과'}")
sys.exit(1 if fails else 0)
