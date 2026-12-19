import XCTest

/// 넓은 아이패드 캘린더 — 오른쪽 패널 접기·펴기(Leo 12/19). 둘러보기 예시 데이터로, 실계정 0.
/// 접기 단추(sidebar.right)·접힌 상태 기억·접힌 채 일정 누르면 다시 열림·만들기도 열림·⌘⌥0·답해야 할 것 건수.
/// 아이패드 시뮬레이터에서만(아이폰은 건너뜀). TEST_RUNNER_SHOT_DIR 로 캡처.
final class IPadPanelCollapseUITests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private func shot(_ n: String) {
        guard let dir = env["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(n).png"))
    }
    private func browse(_ o: UIDeviceOrientation, requireToggle: Bool = true) throws -> XCUIApplication {
        guard UIDevice.current.userInterfaceIdiom == .pad else { throw XCTSkip("아이패드 전용") }
        XCUIDevice.shared.orientation = o
        let app = XCUIApplication()
        app.launchEnvironment["DEMO_LOGGED_OUT"] = "1"
        app.launchEnvironment["BROWSE_HIDE_BANNER"] = "1"
        app.launch()
        let login = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "로그인")).firstMatch
        XCTAssertTrue(login.waitForExistence(timeout: 20)); login.tap()
        let b = app.buttons["browseStart"]; XCTAssertTrue(b.waitForExistence(timeout: 10))
        for _ in 0..<3 where !b.isHittable { app.swipeUp() }
        b.tap()
        if requireToggle { XCTAssertTrue(app.buttons["ipad.panelToggle"].waitForExistence(timeout: 15), "접기 단추") } else { sleep(3) }
        // 앞 실행이 월 보기에서 멈췄으면 보기 방식이 남아 있다 — 늘 주간에서 시작
        if requireToggle, app.buttons["ipad.weekMode"].exists { app.buttons["ipad.weekMode"].tap(); sleep(1) }
        return app
    }

    private func toggle(_ app: XCUIApplication) -> XCUIElement { app.buttons["ipad.panelToggle"] }
    private func collapsed(_ app: XCUIApplication) -> Bool { toggle(app).label == "오른쪽 패널 펴기" }
    /// 패널이 화면에 보이는지 — 접히면 폭 0·접근성 숨김
    private func panelVisible(_ app: XCUIApplication) -> Bool {
        let a = app.staticTexts["지금 답해야 할 것"].firstMatch
        return a.exists && a.isHittable && a.frame.width > 20
    }
    private func set(_ app: XCUIApplication, collapsed want: Bool) {
        if collapsed(app) != want { toggle(app).tap(); sleep(1) }
        XCTAssertEqual(collapsed(app), want)
    }
    private func waitCollapsed(_ app: XCUIApplication, _ want: Bool) -> Bool {
        for _ in 0..<12 { if collapsed(app) == want { return true }; usleep(250_000) }
        print("KEY state stays collapsed=\(collapsed(app))")
        return false
    }

    /// 뒷정리 — 주간 보기로(보기 방식은 다음 실행·다른 시험에도 남는다)
    private func backToWeek(_ app: XCUIApplication) {
        for _ in 0..<3 where !app.buttons["ipad.monthMode"].exists && !app.buttons["ipad.more"].exists {
            if app.buttons["ipad.weekMode"].exists { app.buttons["ipad.weekMode"].tap() } else { tapTool(app, "ipad.weekMode", "주간 보기") }
            sleep(2)
        }
        XCTAssertTrue(app.buttons["ipad.monthMode"].exists || app.buttons["ipad.more"].exists, "주간 보기로 돌아옴")
    }

    /// 툴바 단추 — 좁은 칸(펼침)이면 '⋯' 메뉴 안에 있다
    private func tapTool(_ app: XCUIApplication, _ id: String, _ menuLabel: String) {
        let b = app.buttons[id]
        if b.exists && b.isHittable { b.tap(); return }
        let more = app.buttons["ipad.more"]
        XCTAssertTrue(more.waitForExistence(timeout: 3), "\(id) 도 ⋯ 도 없음")
        more.tap(); sleep(1)
        app.buttons[menuLabel].firstMatch.tap()
    }

    private func tapEvent(_ app: XCUIApplication) {
        let evs = app.buttons.matching(identifier: "ipad.event")
        if !evs.firstMatch.waitForExistence(timeout: 8) { shot("실패_일정없음"); XCTFail("시간표에 일정") }
        guard let ev = evs.allElementsBoundByIndex.first(where: { $0.isHittable }) else { return XCTFail("누를 수 있는 일정 없음") }
        ev.tap()
    }

    private func run(_ o: UIDeviceOrientation, _ tag: String) throws {
        var app = try browse(o)
        sleep(2)

        // 1) 펼침 → 접기: 패널이 사라지고 시간표가 넓어진다
        set(app, collapsed: false)
        XCTAssertTrue(panelVisible(app), "펼치면 패널이 보인다")
        // 시간표 칸의 내비게이션 막대 폭 = 시간표 폭
        let gridWide = app.navigationBars.firstMatch.frame.width
        sleep(1); shot("\(tag)_1_주간_펼침")
        set(app, collapsed: true)
        XCTAssertFalse(panelVisible(app), "접으면 패널이 안 보인다")
        XCTAssertGreaterThan(app.navigationBars.firstMatch.frame.width, gridWide + 200, "시간표가 패널 폭만큼 넓어진다")
        // 답해야 할 것 건수 — 둘러보기 예시에 승인 대기 예약이 있어 1 이상
        XCTAssertTrue((toggle(app).value as? String ?? "").contains("답해야 할 것"), "접힌 단추에 건수")
        shot("\(tag)_2_주간_접힘")

        // 2) 다시 열어도 접힌 채
        app.terminate()
        app = try browse(o)
        XCTAssertTrue(collapsed(app), "앱을 다시 열어도 접힌 상태 기억")
        XCTAssertFalse(panelVisible(app))

        // 3) 접힌 채 일정 누르면 패널이 열리고 그 상세
        tapEvent(app)
        XCTAssertTrue(app.navigationBars["일정"].waitForExistence(timeout: 5), "일정 상세가 패널에")
        XCTAssertFalse(collapsed(app), "패널이 다시 열린다"); XCTAssertTrue(panelVisible(app))
        XCTAssertEqual((toggle(app).value as? String) ?? "", "", "펼치면 건수 숨김")
        sleep(1); shot("\(tag)_3_접힌채_일정탭_열림")

        // 4) 월 보기에서도 단추 · ⌘⌥0 (새 일정 취소 직후엔 첫 키 한 번이 먹히는 기존 현상(⌘N 도 같음)이 있어 그 앞에서)
        tapTool(app, "ipad.monthMode", "월·하루 보기"); sleep(2)
        XCTAssertTrue(toggle(app).waitForExistence(timeout: 5), "월 보기에도 접기 단추")
        set(app, collapsed: true)
        XCTAssertFalse(panelVisible(app))
        sleep(1); shot("\(tag)_4_월_접힘")
        // ⌘⌥0 은 따로(test6) — 긴 흐름 안에서는 시뮬레이터가 키를 흘리거나 늦게 넣는다
        tapTool(app, "ipad.weekMode", "주간 보기"); sleep(1)

        // 5) 접힌 채 + 만들기 → 패널이 열리고 새 일정
        XCTAssertTrue(collapsed(app))
        tapTool(app, "ipad.addEvent", "일정 추가")
        XCTAssertTrue(app.navigationBars["새 일정"].waitForExistence(timeout: 5), "새 일정이 패널에")
        XCTAssertFalse(collapsed(app))
        sleep(1); shot("\(tag)_6_접힌채_만들기_열림")
        app.buttons["취소"].firstMatch.tap(); sleep(1)

        // 뒷정리: 주간·펼침으로
        set(app, collapsed: false)
        app.terminate()
    }

    func test1_Landscape() throws { try run(.landscapeLeft, "가로") }
    func test2_Portrait() throws { try run(.portrait, "세로") }

    /// 화면 나누기(½·⅓) — iPadOS 26 창 단추(초록 단추 꾹 누르기)의 배치 메뉴로. 창 크기는 다음 실행에도 남아 끝에 '채우기'로 되돌린다.
    private func arrange(_ app: XCUIApplication, _ item: String) {
        let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let controls = sb.buttons["window-controls:org.orbit42.app"]
        if !controls.waitForExistence(timeout: 2) {
            // 꽉 찬 창은 창 단추가 숨어 있어 — 오른쪽 아래 모서리를 끌어 한 번 줄이면 나타난다
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.993, dy: 0.993))
                .press(forDuration: 0.4, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.6, dy: 0.993)))
            sleep(2)
        }
        if controls.waitForExistence(timeout: 3) { controls.tap(); sleep(1) }
        let zoom = sb.buttons["Zoom-button"]
        guard zoom.waitForExistence(timeout: 3) else { return XCTFail("창 단추 없음") }
        zoom.press(forDuration: 1.2); sleep(1)
        let b = sb.buttons[item]
        guard b.waitForExistence(timeout: 3) else { return XCTFail("배치 메뉴 \(item) 없음") }
        b.tap(); sleep(3)
    }

    private func split(_ o: UIDeviceOrientation, _ item: String, _ tag: String) throws {
        let app = try browse(o, requireToggle: false)
        arrange(app, "채우기")
        set(app, collapsed: false)
        arrange(app, item)
        if item == "삼분면 정렬" {
            // 하위 메뉴가 뜨면 첫 칸(왼쪽 ⅓)
            let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")
            print("SPLIT thirdsMenu=\(sb.buttons.allElementsBoundByIndex.prefix(30).map { $0.label })")
        }
        let w = app.windows.firstMatch.frame.width
        print("SPLIT \(tag) now=\(app.windows.firstMatch.frame)")
        let t = app.buttons["ipad.panelToggle"]
        if t.waitForExistence(timeout: 3) {
            shot("\(tag)_\(Int(w))pt_펼침")
            t.tap(); sleep(1); XCTAssertFalse(panelVisible(app)); shot("\(tag)_\(Int(w))pt_접힘")
            tapEvent(app)
            XCTAssertTrue(app.navigationBars["일정"].waitForExistence(timeout: 5)); XCTAssertFalse(collapsed(app))
            shot("\(tag)_\(Int(w))pt_접힌채_일정탭_열림")
        } else {
            XCTAssertTrue(app.tabBars.firstMatch.exists, "좁으면 아이폰 배치(아래 탭)")
            shot("\(tag)_\(Int(w))pt_좁은폭_아이폰배치")
        }
        arrange(app, "채우기")
        print("SPLIT restored=\(app.windows.firstMatch.frame)")
        app.terminate()
    }

    /// ⌘⌥0 — 새로 켠 뒤, 확인마다 해 없는 ⌘T 로 키보드를 깨우고(시뮬레이터가 첫 키를 흘림) 누른다
    func test6_Shortcut() throws {
        let app = try browse(.landscapeLeft); sleep(2)
        set(app, collapsed: false)
        func press(_ want: Bool, _ what: String) {
            app.typeKey("t", modifierFlags: .command); sleep(1)
            app.typeKey("0", modifierFlags: [.command, .option])
            XCTAssertTrue(waitCollapsed(app, want), what)
        }
        press(true, "주간 · 접기"); press(false, "주간 · 펴기")
        tapEvent(app); XCTAssertTrue(app.navigationBars["일정"].waitForExistence(timeout: 5))
        press(true, "일정 상세 연 채 · 접기"); press(false, "일정 상세 연 채 · 펴기")
        tapTool(app, "ipad.monthMode", "월·하루 보기"); sleep(2)
        press(true, "월 · 접기"); press(false, "월 · 펴기")
        backToWeek(app)
        app.terminate()
    }

    func test3_SplitHalfLandscape() throws { try split(.landscapeLeft, "왼쪽", "분할½_가로") }
    func test4_SplitThirdLandscape() throws { try split(.landscapeLeft, "삼분면 정렬", "분할⅓_가로") }
    func test5_SplitHalfPortrait() throws { try split(.portrait, "왼쪽", "분할½_세로") }
}
