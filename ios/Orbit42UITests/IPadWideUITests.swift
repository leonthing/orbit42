import XCTest

/// 넓은 아이패드 배치(1.12.0) — 둘러보기 예시 데이터로 사이드바·주간 시간표·오른쪽 패널·예약 2단. 실계정 0.
/// 아이패드 시뮬레이터에서만 의미가 있다(아이폰은 건너뜀). TEST_RUNNER_SHOT_DIR 로 캡처.
final class IPadWideUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private func shot(_ n: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(n).png"))
    }
    private func browse(_ o: UIDeviceOrientation) throws -> XCUIApplication {
        guard UIDevice.current.userInterfaceIdiom == .pad else { throw XCTSkip("아이패드 전용") }
        XCUIDevice.shared.orientation = o
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_LOGGED_OUT"] = "1"
        app.launchEnvironment["BROWSE_HIDE_BANNER"] = "1"
        app.launch()
        let login = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "로그인")).firstMatch
        XCTAssertTrue(login.waitForExistence(timeout: 20)); login.tap()
        let b = app.buttons["browseStart"]; XCTAssertTrue(b.waitForExistence(timeout: 10))
        for _ in 0..<3 where !b.isHittable { app.swipeUp() }
        b.tap()
        return app
    }

    /// 툴바 단추 — 시간표 칸이 좁으면(11" 세로 등, 패널 펼침) '⋯' 메뉴 안에 있다(12/19)
    private func tapTool(_ app: XCUIApplication, _ id: String, _ menuLabel: String) {
        let b = app.buttons[id]
        if b.exists && b.isHittable { b.tap(); return }
        let more = app.buttons["ipad.more"]
        XCTAssertTrue(more.waitForExistence(timeout: 3), "\(id) 도 ⋯ 도 없음")
        more.tap(); sleep(1)
        app.buttons[menuLabel].firstMatch.tap()
    }

    private func run(_ o: UIDeviceOrientation, _ tag: String) throws {
        let app = try browse(o)
        XCTAssertTrue(app.otherElements["ipad.weekGrid"].waitForExistence(timeout: 15) || app.scrollViews.firstMatch.waitForExistence(timeout: 5), "주간 시간표")
        XCTAssertTrue(app.buttons["ipad.sidebarToggle"].exists, "사이드바")
        XCTAssertFalse(app.tabBars.firstMatch.exists && app.tabBars.buttons["캘린더"].isHittable, "아래 탭 막대 없음")
        sleep(2); shot("\(tag)_1_캘린더_주간")
        let evs = app.buttons.matching(identifier: "ipad.event")
        _ = evs.firstMatch.waitForExistence(timeout: 5)
        if let ev = evs.allElementsBoundByIndex.first(where: { $0.isHittable }) { ev.tap() }
        XCTAssertTrue(app.otherElements["ipad.panel.event"].waitForExistence(timeout: 5) || app.navigationBars["일정"].waitForExistence(timeout: 3), "일정 상세가 패널에")
        sleep(1); shot("\(tag)_2_일정상세_패널")
        tapTool(app, "ipad.addEvent", "일정 추가"); sleep(2); shot("\(tag)_3_새일정_패널")
        app.buttons["취소"].firstMatch.tap(); sleep(1)
        tapTool(app, "ipad.monthMode", "월·하루 보기"); sleep(2); shot("\(tag)_4_월보기")
        tapTool(app, "ipad.weekMode", "주간 보기"); sleep(1)
        app.buttons["ipad.sidebar.bookings"].tap(); sleep(3)
        let card = app.staticTexts["커피챗 30분"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 8)); card.tap(); sleep(3)
        XCTAssertFalse(app.staticTexts["예약을 골라 주세요"].exists, "예약 상세가 오른쪽 칸에")
        XCTAssertTrue(app.staticTexts["커피챗 30분"].firstMatch.exists, "목록은 그대로")
        shot("\(tag)_5_예약_2단")
        app.buttons["ipad.sidebar.orbit"].tap(); sleep(2); shot("\(tag)_6_오르빗")
        app.buttons["ipad.sidebar.asset"].tap(); sleep(2); shot("\(tag)_7_리포트")
        app.buttons["ipad.sidebar.profile"].tap(); sleep(2); shot("\(tag)_8_프로필")
        app.terminate()
    }

    func test1_Landscape() throws { try run(.landscapeLeft, "가로") }
    func test2_Portrait() throws { try run(.portrait, "세로") }
}
