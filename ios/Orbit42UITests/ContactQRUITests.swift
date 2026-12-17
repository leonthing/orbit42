import XCTest

/// 연락 정보 + QR (1.11.0). 로컬 서버 필요:
/// TEST_RUNNER_DEMO_TOKEN(허용 계정), TEST_RUNNER_OTHER_TOKEN(목록 밖 계정), TEST_RUNNER_API_BASE, TEST_RUNNER_SHOT_DIR
final class ContactQRUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment

    private func launch(token: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let base = env["API_BASE"] { app.launchEnvironment["API_BASE"] = base }
        app.launch()
        let tab = app.tabBars.buttons["프로필"]
        XCTAssertTrue(tab.waitForExistence(timeout: 30))
        tab.tap()
        return app
    }

    private func shot(_ name: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
    }

    func test1_AllowedAccount() throws {
        guard let token = env["DEMO_TOKEN"] else { throw XCTSkip("DEMO_TOKEN 필요") }
        let app = launch(token: token)
        let qr = app.buttons["profileQRButton"]
        XCTAssertTrue(qr.waitForExistence(timeout: 20), "허용 계정: QR 버튼")
        shot("11_iOS_프로필")

        app.buttons["프로필 편집"].tap()
        let row = app.descendants(matching: .any)["contactInfoRow"].firstMatch
        for _ in 0..<6 where !(row.exists && row.isHittable) { app.swipeUp() }
        row.tap()

        let phone = app.textFields["contact.phone"]
        XCTAssertTrue(phone.waitForExistence(timeout: 10))
        phone.tap()
        phone.typeText("010-7777-1234")
        let sw = app.switches["contact.phone.show"]
        XCTAssertEqual(sw.value as? String, "0", "스위치 기본 꺼짐")
        sw.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        XCTAssertEqual(sw.value as? String, "1")
        shot("12_iOS_연락정보_편집")
        app.buttons["contactSave"].tap()

        // 저장 뒤 편집 시트로 돌아오고, 다시 열면 값이 그대로
        XCTAssertTrue(row.waitForExistence(timeout: 15))
        row.tap()
        XCTAssertTrue(phone.waitForExistence(timeout: 10))
        XCTAssertEqual(phone.value as? String, "010-7777-1234")
        XCTAssertEqual(app.switches["contact.phone.show"].value as? String, "1")

        // 비우기 → 공개도 꺼짐
        phone.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
        phone.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 20))
        XCTAssertEqual(app.switches["contact.phone.show"].value as? String, "0")
        app.buttons["contactSave"].tap()
        XCTAssertTrue(row.waitForExistence(timeout: 15))
        app.buttons["취소"].tap()

        XCTAssertTrue(qr.waitForExistence(timeout: 10))
        qr.tap()
        XCTAssertTrue(app.images["profileQRImage"].waitForExistence(timeout: 10))
        sleep(1)
        shot("13_iOS_QR")
        app.buttons["이미지 저장"].tap()
        XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: 10), "공유 시트")
    }

    func test2_OtherAccountSeesNothing() throws {
        guard let token = env["OTHER_TOKEN"] else { throw XCTSkip("OTHER_TOKEN 필요") }
        let app = launch(token: token)
        XCTAssertTrue(app.buttons["프로필 편집"].waitForExistence(timeout: 20))
        sleep(4)
        XCTAssertFalse(app.buttons["profileQRButton"].exists, "목록 밖: QR 없음")
        app.buttons["프로필 편집"].tap()
        for _ in 0..<4 { app.swipeUp() }
        XCTAssertFalse(app.descendants(matching: .any)["contactInfoRow"].exists, "목록 밖: 연락 정보 줄 없음")
    }
}
