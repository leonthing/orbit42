import XCTest

/// 아이패드 일정 상세의 '지난 만남' 한 줄(1.12.0) — 둘러보기 예시 데이터(이메일은 example.com). 실계정 0.
/// 한 명(포트폴리오 리뷰 · 예시 게스트 B), 여러 명(클라이언트 미팅 · 3명), 없음(브랜드 시안 작업 · 줄 숨김).
final class IPadLastMeetingUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private func shot(_ n: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(n).png"))
    }

    private func open(_ app: XCUIApplication, _ title: String) -> Bool {
        let q = app.buttons.matching(NSPredicate(format: "identifier == 'ipad.event' AND label BEGINSWITH %@", title))
        for _ in 0..<2 {
            if q.firstMatch.waitForExistence(timeout: 3), let ev = q.allElementsBoundByIndex.first(where: { $0.isHittable }) ?? q.allElementsBoundByIndex.first {
                if !ev.isHittable { app.otherElements["ipad.weekGrid"].swipeUp() }
                ev.tap(); return true
            }
            app.buttons["다음 주"].tap(); sleep(2)
        }
        return false
    }

    /// 한 줄이 화면 아래에 걸리면 패널을 조금 올려 다 보이게
    private func reveal(_ app: XCUIApplication, _ el: XCUIElement) {
        let panelBottom = app.windows.firstMatch.frame.maxY - 40
        for _ in 0..<3 where el.frame.maxY > panelBottom {
            let start = el.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -200)))
        }
        sleep(1)
    }

    func testLastMeetingLine() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else { throw XCTSkip("아이패드 전용") }
        XCUIDevice.shared.orientation = .landscapeLeft
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_LOGGED_OUT"] = "1"
        app.launchEnvironment["BROWSE_HIDE_BANNER"] = "1"
        app.launch()
        let login = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "로그인")).firstMatch
        XCTAssertTrue(login.waitForExistence(timeout: 20)); login.tap()
        let b = app.buttons["browseStart"]; XCTAssertTrue(b.waitForExistence(timeout: 10))
        for _ in 0..<3 where !b.isHittable { app.swipeUp() }
        b.tap()
        XCTAssertTrue(app.buttons["ipad.today"].waitForExistence(timeout: 15))
        sleep(2)
        let line = app.descendants(matching: .any).matching(identifier: "lastMeetingLine").firstMatch

        // 없음 — 참석자 없는 오늘 일정: 줄이 아예 없다
        XCTAssertTrue(open(app, "브랜드 시안 작업"), "오늘 일정")
        XCTAssertTrue(app.navigationBars["일정"].waitForExistence(timeout: 5))
        sleep(3)
        XCTAssertFalse(line.exists, "맞는 사람이 없으면 줄 숨김")
        shot("가로_지난만남_3_없음")

        // 한 명
        XCTAssertTrue(open(app, "포트폴리오 리뷰"), "모레 일정")
        XCTAssertTrue(line.waitForExistence(timeout: 8), "한 명이면 한 줄")
        XCTAssertTrue(line.label.hasPrefix("지난 만남 · "), line.label)
        XCTAssertTrue(line.label.contains("포트폴리오 멘토링 60분(예시 게스트 B)"), line.label)
        XCTAssertFalse(line.label.contains("외"), line.label)
        reveal(app, line); shot("가로_지난만남_1_한명")

        // 여러 명 — 가장 최근 1명 + 외 n명
        XCTAssertTrue(open(app, "클라이언트 미팅"), "나흘 뒤 일정")
        let multi = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'lastMeetingLine' AND label CONTAINS %@", "외 2명")).firstMatch
        // 장소 지도가 있는 일정이라 한 줄이 패널 아래 — 화면에 들어와야 목록 줄이 생긴다
        let bar = app.navigationBars["일정"]
        _ = bar.waitForExistence(timeout: 5)
        for _ in 0..<4 where !multi.waitForExistence(timeout: 2) {
            let p = bar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 1)).withOffset(CGVector(dx: 0, dy: 450))
            p.press(forDuration: 0.05, thenDragTo: p.withOffset(CGVector(dx: 0, dy: -250)))
        }
        XCTAssertTrue(multi.waitForExistence(timeout: 4), "여러 명이면 외 n명")
        XCTAssertTrue(multi.label.contains("커피챗 30분(예시 게스트 A)"), multi.label)
        reveal(app, multi); shot("가로_지난만남_2_여러명")
    }
}
