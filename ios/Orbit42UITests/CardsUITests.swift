import XCTest

/// 명함 1차 — 허용 계정에만 진입점, 합성 명함(가짜 이름) 인식 → 확인 화면.
/// 로컬 서버(CARDS_PREVIEW_USER_IDS=leokim) + 토큰: TEST_RUNNER_CARDS_A(허용), TEST_RUNNER_CARDS_B(비허용), TEST_RUNNER_CARD_FILES, TEST_RUNNER_SHOT_DIR
final class CardsUITests: XCTestCase {
    private var env: [String: String] { ProcessInfo.processInfo.environment }

    private func launch(_ token: String, extra: [String: String] = [:]) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["API_BASE"] = env["CARDS_BASE"] ?? "http://localhost:3000"
        app.launchEnvironment["DEMO_TOKEN"] = token
        for (k, v) in extra { app.launchEnvironment[k] = v }
        app.launch()
        return app
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        if let dir = env["SHOT_DIR"] {
            try? app.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    private func openSettings(_ app: XCUIApplication) {
        let tab = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", "프로필")).firstMatch
        XCTAssertTrue(tab.waitForExistence(timeout: 30))
        tab.tap()
        let gear = app.navigationBars.buttons["설정"].firstMatch
        XCTAssertTrue(gear.waitForExistence(timeout: 10))
        gear.tap()
    }

    /// 1.11.0 검수 캡처 — 일반 계정(진입점 없음) / 허용 계정(진입점·연결 전 안내·빈 상태 미리보기)
    func test0_AccessCaptures() throws {
        let other = launch(try XCTUnwrap(env["CARDS_B"]))
        openSettings(other)
        XCTAssertTrue(other.buttons["settings.google"].waitForExistence(timeout: 15))
        sleep(3)
        XCTAssertFalse(other.buttons["settings.cards"].exists, "허용 아닌 계정에 진입점이 보임")
        shot(other, "b-settings-no-entry")
        other.terminate()

        let app = launch(try XCTUnwrap(env["CARDS_A"]))
        openSettings(app)
        XCTAssertTrue(app.buttons["settings.cards"].waitForExistence(timeout: 15), "허용 계정에 진입점 없음")
        sleep(1)
        shot(app, "a-settings-entry")
        app.buttons["settings.cards"].tap()
        XCTAssertTrue(app.buttons["cardsConnect"].waitForExistence(timeout: 15), "연결 버튼 없음")
        sleep(1)
        shot(app, "a-home-not-connected")
        app.terminate()

        // 빈 상태 — 구글 연결 없이 데모 모드(DEMO_CARD_FILES)로 미리보기
        let demo = launch(try XCTUnwrap(env["CARDS_A"]), extra: ["DEMO_CARD_FILES": try XCTUnwrap(env["CARD_FILES"])])
        openSettings(demo)
        XCTAssertTrue(demo.buttons["settings.cards"].waitForExistence(timeout: 15))
        demo.buttons["settings.cards"].tap()
        XCTAssertTrue(demo.staticTexts["cardsEmpty"].waitForExistence(timeout: 15), "빈 상태 문구 없음")
        sleep(1)
        shot(demo, "a-home-empty-preview")
    }

    func test1_EntryOnlyForAllowed() throws {
        let other = launch(try XCTUnwrap(env["CARDS_B"]))
        openSettings(other)
        XCTAssertTrue(other.buttons["settings.google"].waitForExistence(timeout: 15))
        sleep(3)
        XCTAssertFalse(other.buttons["settings.cards"].exists, "허용 아닌 계정에 진입점이 보임")
        other.terminate()

        let app = launch(try XCTUnwrap(env["CARDS_A"]))
        openSettings(app)
        XCTAssertTrue(app.buttons["settings.cards"].waitForExistence(timeout: 15), "허용 계정에 진입점 없음")
        app.buttons["settings.cards"].tap()
        XCTAssertTrue(app.buttons["cardsConnect"].waitForExistence(timeout: 15), "연결 버튼 없음")
        sleep(1)
        shot(app, "c-1-home-not-connected")
    }

    func test2_RecognizeToConfirm() throws {
        let app = launch(try XCTUnwrap(env["CARDS_A"]), extra: ["DEMO_CARD_FILES": try XCTUnwrap(env["CARD_FILES"])])
        openSettings(app)
        XCTAssertTrue(app.buttons["settings.cards"].waitForExistence(timeout: 15))
        app.buttons["settings.cards"].tap()
        let scan = app.buttons["cardsScan"]
        XCTAssertTrue(scan.waitForExistence(timeout: 15))
        scan.tap()
        let name = app.textFields["cardName"]
        XCTAssertTrue(name.waitForExistence(timeout: 30), "확인 화면 없음")
        XCTAssertFalse((name.value as? String ?? "").isEmpty, "이름 인식 안 됨")
        sleep(3)
        shot(app, "c-2-confirm-top")
        // 저장은 같은 사람 찾기가 끝나고 방법을 골라야만 — 연결 전이면 막혀 있어야 한다
        XCTAssertFalse(app.buttons["cardSave"].isEnabled, "찾기 전인데 저장이 열림")
        // 연결 전 → 확인 화면 안에서 바로 연결하기 버튼
        app.swipeUp()
        XCTAssertTrue(app.buttons["cardConnectInline"].waitForExistence(timeout: 15), "확인 화면에 연결하기 버튼 없음")
        // 앞뒤 공백 없음
        let addr = app.textFields["cardAddress"].value as? String ?? ""
        XCTAssertEqual(addr, addr.trimmingCharacters(in: .whitespaces), "주소 앞뒤 공백")
        XCTAssertFalse(addr.isEmpty)
        sleep(1)
        shot(app, "c-3-confirm-bottom")
    }
}
