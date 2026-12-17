import XCTest

/// 연락 정보 + QR (1.11.0). 로컬 서버 필요:
/// TEST_RUNNER_DEMO_TOKEN(허용 계정), TEST_RUNNER_OTHER_TOKEN(목록 밖 계정), TEST_RUNNER_API_BASE, TEST_RUNNER_SHOT_DIR
final class ContactQRUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment

    private func launch(token: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let p = env["SHARE_CARD_EXPORT"] { app.launchEnvironment["SHARE_CARD_EXPORT"] = p }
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
        let share = app.buttons["profileShareButton"]
        XCTAssertTrue(share.waitForExistence(timeout: 20), "프로필 공유 버튼")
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

        XCTAssertTrue(share.waitForExistence(timeout: 10))
        share.tap()
        let qr = app.buttons["shareOption-qr"]
        XCTAssertTrue(qr.waitForExistence(timeout: 10), "허용 계정: QR 선택지")
        sleep(3)
        shot("iOS_1_시트_첫화면")
        app.buttons["shareOption-link"].tap()
        XCTAssertTrue(app.buttons["shareCopy"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["shareSystem"].exists)
        sleep(1)
        shot("iOS_2_링크공유")
        app.buttons["shareSystem"].tap()
        XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: 10), "링크 → 시스템 공유")
        let close = app.buttons["header.closeButton"].firstMatch
        if close.waitForExistence(timeout: 3) { close.tap() } else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap() }
        sleep(2)
        app.buttons["shareOption-story"].tap()
        XCTAssertTrue(app.navigationBars["스토리 이미지"].waitForExistence(timeout: 10), "인스타 → 기존 스토리 작성기")
        sleep(4)
        shot("iOS_3_인스타스토리")
        app.navigationBars["스토리 이미지"].buttons["닫기"].tap()
        sleep(1)
        qr.tap()
        sleep(2)
        shot("iOS_4_QR")
        app.buttons["shareSaveImage"].tap()
        XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: 10), "공유 시트")
    }

    func test2_OtherAccountSeesNothing() throws {
        guard let token = env["OTHER_TOKEN"] else { throw XCTSkip("OTHER_TOKEN 필요") }
        let app = launch(token: token)
        XCTAssertTrue(app.buttons["프로필 편집"].waitForExistence(timeout: 20))
        sleep(4)
        app.buttons["profileShareButton"].tap()
        XCTAssertTrue(app.buttons["shareOption-link"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["shareOption-story"].exists, "꺼진 계정: 인스타 그대로")
        XCTAssertFalse(app.buttons["shareOption-qr"].exists, "꺼진 계정: QR 없음")
        sleep(3)
        shot("iOS_5_QR꺼진계정")
        app.buttons["닫기"].tap()
        sleep(1)
        app.buttons["프로필 편집"].tap()
        for _ in 0..<4 { app.swipeUp() }
        XCTAssertFalse(app.descendants(matching: .any)["contactInfoRow"].exists, "목록 밖: 연락 정보 줄 없음")
    }
}
