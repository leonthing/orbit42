import XCTest

/// 프로필 편집 '저장'(12/19) — 바뀐 것이 없으면 흐리고 안 눌림, 이름·연락 정보를 바꾸면 켜짐, 되돌리면 다시 흐림.
/// 웹 /edit('바뀐 내용이 없어요')·안드로이드와 같게. TEST_RUNNER_DEMO_TOKEN, API_BASE, SHOT_DIR(로컬 시드만)
final class EditProfileSaveStateUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private func shot(_ n: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(n).png"))
    }

    func testSaveDimmedUntilSomethingChanges() throws {
        guard let token = env["DEMO_TOKEN"] else { throw XCTSkip("DEMO_TOKEN 필요") }
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let b = env["API_BASE"] { app.launchEnvironment["API_BASE"] = b }
        app.launch()
        let profileTab = app.tabBars.buttons["프로필"].firstMatch
        XCTAssertTrue(profileTab.waitForExistence(timeout: 20)); profileTab.tap()
        let gear = app.buttons["설정"].firstMatch
        XCTAssertTrue(gear.waitForExistence(timeout: 20)); gear.tap()
        let edit = app.buttons["settings.editProfile"].firstMatch
        XCTAssertTrue(edit.waitForExistence(timeout: 10)); edit.tap();
        let save = app.buttons["저장"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 10))
        sleep(2)
        XCTAssertFalse(save.isEnabled, "바뀐 것 없음 → 흐림")
        shot("iOS_저장_바뀐것없음")

        let name = app.textFields.element(boundBy: 0)
        name.tap(); name.typeText("A")
        XCTAssertTrue(save.isEnabled, "이름 바꿈 → 켜짐")
        shot("iOS_저장_이름바꿈")
        name.typeText(XCUIKeyboardKey.delete.rawValue)
        XCTAssertFalse(save.isEnabled, "되돌림 → 다시 흐림")

        // 연락 정보 칸 하나만 바꿔도 '바뀜'
        if app.buttons["완료"].exists { app.buttons["완료"].tap() }   // 키보드 내림(가리면 끌어도 안 내려감)
        let w = app.windows.firstMatch
        let phone = app.textFields["contact.phone"]
        for _ in 0..<8 where !(phone.exists && phone.isHittable) {
            w.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8)).press(forDuration: 0.05, thenDragTo: w.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)))
        }
        XCTAssertTrue(phone.exists, "연락 정보 칸")
        phone.tap(); phone.typeText("010")
        XCTAssertTrue(save.isEnabled, "연락 정보 바꿈 → 켜짐")
        shot("iOS_저장_연락정보바꿈")
        phone.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3))
        XCTAssertFalse(save.isEnabled, "연락 정보 되돌림 → 다시 흐림")
    }
}
