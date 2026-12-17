import XCTest

/// 프로필 편집·설정 정리(1.12.0) — 설정에서 옮긴 항목이 없어지고 새 자리에 있는지. TEST_RUNNER_DEMO_TOKEN, API_BASE, SHOT_DIR
final class SettingsReorgUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private func shot(_ n: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(n).png"))
    }
    func testSettingsAndAccount() throws {
        guard let token = env["DEMO_TOKEN"] else { throw XCTSkip("DEMO_TOKEN 필요") }
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let b = env["API_BASE"] { app.launchEnvironment["API_BASE"] = b }
        app.launch()
        app.tabBars.buttons["프로필"].tap()
        let gear = app.buttons["gearshape"].exists ? app.buttons["gearshape"] : app.buttons["설정"]
        XCTAssertTrue(gear.waitForExistence(timeout: 20)); gear.tap()
        XCTAssertTrue(app.buttons["settings.editProfile"].waitForExistence(timeout: 10), "설정 맨 위 프로필 편집")
        sleep(1); shot("iOS_정리_설정_위")
        app.swipeUp(); sleep(1); shot("iOS_정리_설정_아래")
        XCTAssertFalse(app.staticTexts["공개 링크 테마"].exists, "설정에서 공개 링크 테마 빠짐")
        XCTAssertFalse(app.staticTexts["링크 페이지 버튼"].exists, "설정에서 링크 페이지 버튼 빠짐")
        app.swipeDown(); app.swipeDown()
        XCTAssertTrue(app.buttons["settings.workHours"].exists || app.staticTexts["근무시간"].exists, "근무시간이 설정에")
        app.buttons.matching(NSPredicate(format: "label == %@", "계정")).firstMatch.tap()
        XCTAssertTrue(app.switches["생년월일 등록"].waitForExistence(timeout: 10), "생년월일이 계정에")
        sleep(1); shot("iOS_정리_계정_생년월일")
    }
}
