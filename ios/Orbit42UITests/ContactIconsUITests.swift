import XCTest

/// 공개 연락 아이콘 (1.11.0). TEST_RUNNER_DEMO_TOKEN(주인, 소셜 5 + 연락 3 공개), TEST_RUNNER_OTHER_TOKEN(방문자),
/// TEST_RUNNER_OWNER_NAME, TEST_RUNNER_API_BASE, TEST_RUNNER_SHOT_DIR
final class ContactIconsUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment

    private func launch(_ token: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let base = env["API_BASE"] { app.launchEnvironment["API_BASE"] = base }
        app.launch()
        return app
    }
    private func shot(_ name: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
    }
    private func assertIcons(_ app: XCUIApplication, _ who: String) {
        for id in ["contact.website", "contact.phone", "contact.email"] {
            XCTAssertTrue(app.buttons[id].waitForExistence(timeout: 15), "\(who): \(id)")
        }
        let first = app.buttons["social.instagram"].frame.minY, last = app.buttons["contact.email"].frame.minY
        XCTAssertGreaterThan(last, first + 20, "\(who): 8개는 두 줄")
        XCTAssertEqual(app.buttons["social.facebook"].frame.minY, app.buttons["social.instagram"].frame.minY, "\(who): 첫 줄 4개")
        XCTAssertEqual(app.buttons["social.linkedin"].frame.minY, last, "\(who): 둘째 줄 4개")
    }

    func test1_Owner() throws {
        let app = launch(try XCTUnwrap(env["DEMO_TOKEN"]))
        let tab = app.tabBars.buttons["프로필"]
        XCTAssertTrue(tab.waitForExistence(timeout: 30)); tab.tap()
        assertIcons(app, "내 프로필")
        sleep(1); shot("iOS_내프로필_아이콘8")
    }

    func test2_Visitor() throws {
        let app = launch(try XCTUnwrap(env["OTHER_TOKEN"]))
        let target = try XCTUnwrap(env["OWNER_NAME"])
        let tab = app.tabBars.buttons["오르빗"]
        XCTAssertTrue(tab.waitForExistence(timeout: 30)); tab.tap()
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap(); field.typeText(target)
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", target)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 15)); row.tap()
        assertIcons(app, "남의 프로필")
        sleep(1); shot("iOS_남의프로필_아이콘8")
    }

    func test3_VisitorHiddenWhenOff() throws {
        // 러너가 공개를 모두 끈 뒤 실행 — 아이콘 0
        guard env["EXPECT_NONE"] == "1" else { throw XCTSkip("EXPECT_NONE 단계에서만") }
        let app = launch(try XCTUnwrap(env["OTHER_TOKEN"]))
        let target = try XCTUnwrap(env["OWNER_NAME"])
        app.tabBars.buttons["오르빗"].tap()
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10)); field.tap(); field.typeText(target)
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", target)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 15)); row.tap()
        XCTAssertTrue(app.buttons["social.instagram"].waitForExistence(timeout: 15))
        sleep(3)
        XCTAssertFalse(app.buttons["contact.website"].exists || app.buttons["contact.phone"].exists || app.buttons["contact.email"].exists, "꺼진 칸 아이콘 0")
    }
}
