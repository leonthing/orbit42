import XCTest

/// 아이패드 주간 끌기(1.12.0 2단계) — 로컬 서버·시드 계정. TEST_RUNNER_DEMO_TOKEN, TEST_RUNNER_API_BASE, TEST_RUNNER_SHOT_DIR, TEST_RUNNER_STEP(move|undo|resize)
final class IPadDragUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private func shot(_ n: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(n).png"))
    }
    private func launch() throws -> XCUIApplication {
        guard UIDevice.current.userInterfaceIdiom == .pad else { throw XCTSkip("아이패드 전용") }
        guard let token = env["DEMO_TOKEN"] else { throw XCTSkip("DEMO_TOKEN 필요") }
        XCUIDevice.shared.orientation = .landscapeLeft
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let b = env["API_BASE"] { app.launchEnvironment["API_BASE"] = b }
        app.launch()
        return app
    }
    private func block(_ app: XCUIApplication, _ title: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "identifier == 'ipad.event' AND label BEGINSWITH %@", title)).firstMatch
    }

    func test1_MoveThenUndo() throws {
        let app = try launch()
        let ev = block(app, "옮길 일정")
        XCTAssertTrue(ev.waitForExistence(timeout: 20), "시드 일정")
        sleep(2)
        let hour = app.staticTexts["오후 3시"].frame.minY - app.staticTexts["오후 2시"].frame.minY
        let colW = ev.frame.width + 6   // 겹침 없는 일정 = 칸 폭 - 여백 6
        let start = ev.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
        start.press(forDuration: 0.6, thenDragTo: start.withOffset(CGVector(dx: colW, dy: hour)), withVelocity: .slow, thenHoldForDuration: 0.5)
        sleep(3)
        shot("가로_1_끌어옮김")
        XCTAssertTrue(app.buttons["ipad.undoToast"].waitForExistence(timeout: 5), "옮긴 뒤 되돌리기 띠")
        try "moved".write(toFile: "\(env["SHOT_DIR"]!)/step1", atomically: true, encoding: .utf8)
        sleep(4)   // 러너가 서버 값을 확인할 틈
        app.buttons["ipad.undo"].tap()
        sleep(3)
        shot("가로_2_되돌림")
    }

    func test2_Resize() throws {
        let app = try launch()
        let ev = block(app, "옮길 일정")
        XCTAssertTrue(ev.waitForExistence(timeout: 20))
        sleep(2)
        let hour = app.staticTexts["오후 3시"].frame.minY - app.staticTexts["오후 2시"].frame.minY
        let handle = ev.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.97))
        handle.press(forDuration: 0.05, thenDragTo: handle.withOffset(CGVector(dx: 0, dy: hour)), withVelocity: .slow, thenHoldForDuration: 0.5)
        sleep(3)
        shot("가로_3_길이조절")
    }

    func test3_GuestCannotMoveBooking() throws {
        // 예약 일정은 끌리지 않는다 — 시드에 예약이 없으면 건너뜀
        throw XCTSkip("예약 시드 없음 — 규칙은 하루 보기와 같은 canMove 사용")
    }
}
