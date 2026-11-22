import XCTest

/// 1.11.0 #1 — 종일 일정의 날짜만 바꿔 저장해도 종일로 남는지.
/// 실행: 로컬 서버 + TEST_RUNNER_DEMO_TOKEN, TEST_RUNNER_API_BASE, TEST_RUNNER_EDIT_DATE(yyyy-MM-dd, 종일 일정 있는 날),
///       TEST_RUNNER_EDIT_TITLE(종일 일정 제목), TEST_RUNNER_EDIT_TO_DAY(옮길 날의 '일' 숫자, 같은 달)
/// 서버 행(all_day·시작·끝)은 바깥 스크립트가 확인한다.
final class AllDayDateOnlyUITests: XCTestCase {
    func testMoveAllDayDateOnly() throws {
        let env = ProcessInfo.processInfo.environment
        guard let token = env["DEMO_TOKEN"], let date = env["EDIT_DATE"], let title = env["EDIT_TITLE"], let toDay = env["EDIT_TO_DAY"] else {
            throw XCTSkip("DEMO_TOKEN·EDIT_DATE·EDIT_TITLE·EDIT_TO_DAY 필요")
        }
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let base = env["API_BASE"] { app.launchEnvironment["API_BASE"] = base }
        app.launch()
        app.open(URL(string: "orbit42://calendar?date=\(date)")!)

        let ev = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", title)).firstMatch
        XCTAssertTrue(ev.waitForExistence(timeout: 20), "종일 일정이 안 보임")
        ev.tap()
        let edit = app.buttons["수정"].firstMatch
        XCTAssertTrue(edit.waitForExistence(timeout: 10), "수정 버튼 없음")
        edit.tap()

        // 종일 토글은 켜진 그대로, '시작' 날짜만 바꾼다
        let startPicker = app.datePickers.firstMatch
        XCTAssertTrue(startPicker.waitForExistence(timeout: 10), "시작 날짜 칸 없음")
        attach(app, "1-edit-before")
        startPicker.tap()
        let day = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", " \(toDay)일")).firstMatch
        let dayEn = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", " \(toDay),")).firstMatch
        if day.waitForExistence(timeout: 5) { day.tap() } else {
            XCTAssertTrue(dayEn.waitForExistence(timeout: 5), "달력에서 \(toDay)일을 못 찾음")
            dayEn.tap()
        }
        // 달력 팝오버 닫기
        // (가운데를 누르면 아래 '중요도' 단추가 눌린다 — 시트 제목을 눌러 닫는다)
        let sheetTitle = app.staticTexts["일정 수정"].firstMatch
        XCTAssertTrue(sheetTitle.exists, "시트 제목 없음")
        sheetTitle.tap()
        sleep(1)
        attach(app, "2-edit-after")
        for (i, p) in app.datePickers.allElementsBoundByIndex.enumerated() { print("PICKER \(i) \(p.label) = \(p.value ?? "")") }
        app.buttons["저장"].firstMatch.tap()
        sleep(4)
        attach(app, "3-saved")
        print("STEP saved")
    }

    /// 종일 토글만 바꿔 저장(끄기 또는 켜기). TEST_RUNNER_TOGGLE_DATE·TOGGLE_TITLE
    func testToggleAllDay() throws {
        let env = ProcessInfo.processInfo.environment
        guard let token = env["DEMO_TOKEN"], let date = env["TOGGLE_DATE"], let title = env["TOGGLE_TITLE"] else {
            throw XCTSkip("DEMO_TOKEN·TOGGLE_DATE·TOGGLE_TITLE 필요")
        }
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_TOKEN"] = token
        if let base = env["API_BASE"] { app.launchEnvironment["API_BASE"] = base }
        app.launch()
        app.open(URL(string: "orbit42://calendar?date=\(date)")!)
        let ev = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", title)).firstMatch
        XCTAssertTrue(ev.waitForExistence(timeout: 20), "일정이 안 보임")
        // 시간 일정이 0시 쪽에 있으면 화면 밖 — 위로 끌어 올린다
        for _ in 0..<4 where !ev.isHittable { app.swipeDown() }
        ev.tap()
        let edit = app.buttons["수정"].firstMatch
        XCTAssertTrue(edit.waitForExistence(timeout: 10), "수정 버튼 없음")
        edit.tap()
        let toggle = app.switches["종일"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 10), "종일 토글 없음")
        print("TOGGLE before \(toggle.value ?? "")")
        attach(app, "t1-before")
        toggle.switches.firstMatch.exists ? toggle.switches.firstMatch.tap() : toggle.tap()
        sleep(1)
        print("TOGGLE after \(toggle.value ?? "")")
        for (i, p) in app.datePickers.allElementsBoundByIndex.enumerated() { print("PICKER \(i) \(p.label) = \(p.value ?? "")") }
        attach(app, "t2-after")
        app.buttons["저장"].firstMatch.tap()
        sleep(4)
        attach(app, "t3-saved")
        print("STEP saved")
    }

    private func attach(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }
}
