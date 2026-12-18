import XCTest

/// 아이패드 패널 안 일정 수정(1.12.0) — 연필을 누르면 시트가 아니라 오른쪽 패널이 수정 화면이 되고,
/// 취소하면 그 일정 상세로, 저장하면 새 제목의 상세로 돌아온다. 로컬 서버·시드('옮길 일정').
/// TEST_RUNNER_DEMO_TOKEN, TEST_RUNNER_API_BASE, TEST_RUNNER_SHOT_DIR
final class IPadPanelEditUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private func shot(_ n: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(n).png"))
    }

    func testEditInsidePanel() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else { throw XCTSkip("아이패드 전용") }
        guard let token = env["DEMO_TOKEN"] else { throw XCTSkip("DEMO_TOKEN 필요") }
        XCUIDevice.shared.orientation = .landscapeLeft
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let b = env["API_BASE"] { app.launchEnvironment["API_BASE"] = b }
        app.launch()

        let ev = app.buttons.matching(NSPredicate(format: "identifier == 'ipad.event' AND label BEGINSWITH %@", "옮길 일정")).firstMatch
        XCTAssertTrue(ev.waitForExistence(timeout: 20), "시드 일정")
        sleep(1)
        let twoPM = app.staticTexts["오후 2시"]
        let y0 = twoPM.frame.minY
        ev.tap()
        let pencil = app.buttons["수정"]
        XCTAssertTrue(pencil.waitForExistence(timeout: 5), "패널 상세의 연필")
        pencil.tap()

        // 시트가 아니라 패널 안 — 수정 화면이 패널 틀 안에 있고, 주간 보기는 그대로 보인다
        let title = app.textFields["제목"]
        XCTAssertTrue(title.waitForExistence(timeout: 5), "수정 화면")
        XCTAssertTrue(app.navigationBars["일정 수정"].exists)
        XCTAssertGreaterThan(title.frame.minX, ev.frame.maxX, "수정 화면이 주간 칸 오른쪽 패널 안")
        XCTAssertTrue(ev.isHittable, "주간 보기 그대로(시트에 가리지 않음)")
        sleep(1)
        shot("가로_패널수정_1_열림")

        // 취소 → 그 일정 상세로
        app.buttons["취소"].tap()
        XCTAssertTrue(pencil.waitForExistence(timeout: 5), "취소하면 상세로")

        // 저장 → 새 제목의 상세로
        pencil.tap()
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        title.tap()
        let old = (title.value as? String) ?? ""
        title.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count + 2))
        title.typeText("패널에서 고친 일정")
        app.navigationBars["일정 수정"].buttons["저장"].tap()
        XCTAssertTrue(pencil.waitForExistence(timeout: 10), "저장하면 상세로")
        XCTAssertTrue(app.staticTexts["패널에서 고친 일정"].waitForExistence(timeout: 5), "상세에 새 제목")
        let renamed = app.buttons.matching(NSPredicate(format: "identifier == 'ipad.event' AND label BEGINSWITH %@", "패널에서 고친 일정")).firstMatch
        XCTAssertTrue(renamed.waitForExistence(timeout: 5), "주간 칸에도 새 제목")
        sleep(1)
        XCTAssertEqual(twoPM.frame.minY, y0, accuracy: 2, "글을 쓰고 저장해도 주간 칸 스크롤 위치 그대로")
        sleep(1)
        shot("가로_패널수정_2_저장뒤상세")
    }
}
