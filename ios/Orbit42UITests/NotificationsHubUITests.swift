import XCTest

/// 설정 › 알림 한 곳(12/19) — 둘러보기로: 세 묶음 순서, 캘린더 설정의 링크 줄, 링크로 같은 화면. SHOT_DIR 이 있으면 캡처.
final class NotificationsHubUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private var app: XCUIApplication!

    private func shot(_ n: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(n).png"))
    }

    private func openSettings() {
        app = XCUIApplication()
        app.launchEnvironment["DEMO_LOGGED_OUT"] = "1"
        app.launchEnvironment["BROWSE_HIDE_BANNER"] = "1"
        if env["LANDSCAPE"] == "1" { XCUIDevice.shared.orientation = .landscapeLeft }
        app.launch()
        let loginLink = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "로그인")).firstMatch
        XCTAssertTrue(loginLink.waitForExistence(timeout: 15)); loginLink.tap()
        XCTAssertTrue(app.buttons["browseStart"].waitForExistence(timeout: 10)); app.buttons["browseStart"].tap()
        let profileTab = app.tabBars.buttons["프로필"].firstMatch
        if profileTab.waitForExistence(timeout: 10) { profileTab.tap() } else { app.buttons["프로필"].firstMatch.tap() }
        let gear = app.buttons["설정"].firstMatch
        XCTAssertTrue(gear.waitForExistence(timeout: 20)); gear.tap()
    }

    /// 화면 가운데를 끌어 올림(swipeUp 은 유휴 대기로 멈출 수 있음)
    private func dragUp() {
        let w = app.windows.firstMatch
        w.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).press(forDuration: 0.05, thenDragTo: w.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25)))
        sleep(1)
    }

    func testHubHasThreeGroupsInOrder() throws {
        openSettings()
        let row = app.buttons["settings.notifications"].firstMatch
        for _ in 0..<4 where !row.isHittable { dragUp() }
        row.tap()
        XCTAssertTrue(app.navigationBars["알림"].waitForExistence(timeout: 10), "설정 › 알림 화면")
        XCTAssertTrue(app.switches["Orbit42 일정 알림"].waitForExistence(timeout: 5), "① 일정 알림")
        XCTAssertTrue(app.staticTexts["일정 알림 (이 기기)"].exists)
        XCTAssertTrue(app.switches["morningSummaryToggle"].exists, "② 아침 요약")
        sleep(1); shot("iPhone_설정알림_1위")
        let server = app.staticTexts["받는 방법 (메시지·예약)"]
        XCTAssertTrue(server.waitForExistence(timeout: 5), "③ 받는 방법")
        let morning = app.staticTexts["아침 요약"].firstMatch
        if morning.exists { XCTAssertLessThan(morning.frame.minY, server.frame.minY, "아침 요약이 받는 방법보다 위") }
        XCTAssertTrue(app.switches["pushToggle-direct_message"].exists, "③ 맨 위 앱 푸시(1:1 대화)")
        XCTAssertTrue(app.switches["pushToggle-booking_message"].exists, "③ 앱 푸시(예약 대화)")
        dragUp()
        XCTAssertTrue(app.staticTexts["받은 예약·요청"].exists, "새 이름")
        sleep(1); shot("iPhone_설정알림_2가운데")
        dragUp(); dragUp(); dragUp()
        sleep(1); shot("iPhone_설정알림_3아래")
    }

    func testCalendarSettingsKeepsOnlyLink() throws {
        openSettings()
        app.staticTexts["내 캘린더"].firstMatch.tap()
        let link = app.buttons["calendarSettings.notificationsLink"].firstMatch
        for _ in 0..<6 where !(link.exists && link.isHittable) { dragUp() }
        XCTAssertTrue(link.exists, "캘린더 설정에 알림 링크 줄")
        XCTAssertFalse(app.switches["morningSummaryToggle"].exists, "캘린더 설정에서 아침 요약 칸은 빠짐")
        XCTAssertFalse(app.switches["Orbit42 일정 알림"].exists, "캘린더 설정에서 일정 알림 칸은 빠짐")
        sleep(1); shot("iPhone_캘린더설정_알림링크")
        link.tap()
        XCTAssertTrue(app.navigationBars["알림"].waitForExistence(timeout: 10), "링크로 같은 알림 화면")
    }
}
