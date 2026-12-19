import SwiftUI

/// 넓은 아이패드의 캘린더(1.12.0) — 왼쪽 주간 7일 시간표(또는 기존 월·하루 보기) | 오른쪽 패널.
/// 패널: 지금 답해야 할 것 → 오늘 할 일, 일정을 고르면 그 상세, 새 일정도 패널 안에서.
struct IPadCalendarView: View {
    let viewModel: CalendarViewModel
    @Environment(TabRouter.self) private var router
    @AppStorage("ipadCalendarMode") private var mode = "week"
    @State private var panel: PanelContent = .home
    /// 오른쪽 패널 접기(Leo 12/19) — 앱을 다시 열어도 그대로. 접어도 패널은 그대로 두고 폭만 0(불러온 예약·할 일·건수를 잃지 않게)
    @AppStorage("ipadPanelCollapsed") private var panelCollapsed = false
    @State private var answerCount = 0
    /// 끌어 옮기기(2단계): 참석자 있는 구글 일정은 확인 뒤, 옮긴 뒤엔 되돌리기
    @State private var pendingMove: Move?
    @State private var undoStack: [Move] = []
    @State private var toast: String?
    @State private var toastTask: Task<Void, Never>?
    @State private var moveError: String?
    /// 참석자 있는 구글 일정을 되돌릴 때도 알림이 가므로 확인
    @State private var pendingUndo: Move?

    struct Move: Identifiable {
        let event: CalendarEvent
        let fromStart: Date
        let fromEnd: Date
        let toStart: Date
        let toEnd: Date
        var notify = false
        let id = UUID()
    }

    enum PanelContent: Equatable {
        case home
        case event(CalendarEvent)
        /// 패널 안 일정 수정(연필) — 취소·저장하면 그 일정 상세로 돌아간다
        case edit(CalendarEvent)
        case add(Date?)

        static func == (a: PanelContent, b: PanelContent) -> Bool {
            switch (a, b) {
            case (.home, .home): return true
            case let (.event(x), .event(y)): return x.id == y.id && x.startAt == y.startAt
            case let (.edit(x), .edit(y)): return x.id == y.id
            case let (.add(x), .add(y)): return x == y
            default: return false
            }
        }
    }

    private var selectedEventId: String? {
        if case let .event(e) = panel { return e.id }
        if case let .edit(e) = panel { return e.id }
        return nil
    }

    var body: some View {
        GeometryReader { geo in
            let panelWidth: CGFloat = geo.size.width >= 1000 ? 360 : 320
            // 시간표 칸이 좁으면(½ 분할·11" 세로, 패널 펼침) 툴바 단추가 시스템 '…'로 다 숨어 접기 단추까지 안 보인다 → 접기 단추만 두고 나머지는 우리 '⋯' 메뉴로
            let narrow = geo.size.width - (panelCollapsed ? 0 : panelWidth) < 520
            HStack(spacing: 0) {
                Group {
                    if mode == "week" {
                        NavigationStack {
                            WeekGridView(
                                viewModel: viewModel,
                                selectedEventId: selectedEventId,
                                onOpen: { openPanel(.event($0)) },
                                onAdd: { openPanel(.add($0)) },
                                onMonthMode: { mode = "calendar" },
                                canMove: Self.canMove(_:in:),
                                onMove: { e, s, en in request(Move(event: e, fromStart: e.startAt, fromEnd: e.endAt, toStart: s, toEnd: en)) },
                                canUndo: !undoStack.isEmpty,
                                onUndo: undo,
                                panelToggle: panelToggle(narrow: narrow)
                            )
                        }
                    } else {
                        CalendarView(
                            viewModel: viewModel,
                            onOpen: { openPanel(.event($0)) },
                            onAdd: { openPanel(.add($0)) },
                            onWeekMode: { mode = "week" },
                            panelToggle: panelToggle(narrow: narrow)
                        )
                    }
                }
                .frame(maxWidth: .infinity)
                if !panelCollapsed { Divider() }
                IPadSidePanel(viewModel: viewModel, content: $panel, answerCount: $answerCount)
                    .frame(width: panelWidth)
                    .frame(width: panelCollapsed ? 0 : panelWidth, alignment: .leading)
                    .clipped()
                    .allowsHitTesting(!panelCollapsed)
                    .accessibilityHidden(panelCollapsed)
            }
        }
        // ⌘⌥0 오른쪽 패널 접기·펴기 — 앱 메뉴 명령(IPadPanelCommands)으로. 화면 안 단추에 달면 일정 상세가 열려 있을 때
        // 키가 거기서 막혀 안 먹었다(12/19 실측). 메뉴 명령은 이 화면이 떠 있을 때만 켜진다.
        .focusedSceneValue(\.ipadPanelToggle, PanelCommand(collapsed: panelCollapsed, toggle: togglePanel))
        .overlay(alignment: .bottom) {
            if let toast {
                HStack(spacing: 14) {
                    Text(toast).font(.subheadline.weight(.semibold)).foregroundStyle(.white)
                    if !undoStack.isEmpty {
                        Button("되돌리기", action: undo).font(.subheadline.weight(.bold)).foregroundStyle(Color(hexString: "#a5b4fc") ?? .white)
                            .accessibilityIdentifier("ipad.undoToast")
                    }
                }
                .padding(.horizontal, 18).padding(.vertical, 12)
                .background(Color.black.opacity(0.85), in: Capsule())
                .padding(.bottom, 24)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .alert(
            "일정을 옮길까요?",
            isPresented: Binding(get: { pendingMove != nil }, set: { if !$0 { pendingMove = nil } }),
            presenting: pendingMove
        ) { move in
            Button("취소", role: .cancel) {}
            Button("바꾸기") { var m = move; m.notify = true; perform(m) }
        } message: { move in
            Text("\(DayTimelineView.dateTimeLabel(move.toStart, move.toEnd))로 바꿔요. 참석자분들께 Google 캘린더 변경 알림을 보내 드려요.")
        }
        .alert(
            "되돌릴까요?",
            isPresented: Binding(get: { pendingUndo != nil }, set: { if !$0 { pendingUndo = nil } }),
            presenting: pendingUndo
        ) { move in
            Button("취소", role: .cancel) {}
            Button("되돌리기") { revert(move) }
        } message: { move in
            Text("\(DayTimelineView.dateTimeLabel(move.fromStart, move.fromEnd))로 되돌려요. 참석자분들께 Google 캘린더 변경 알림이 한 번 더 가요.")
        }
        .alert("시간을 바꾸지 못했어요", isPresented: Binding(get: { moveError != nil }, set: { if !$0 { moveError = nil } })) {
            Button("확인", role: .cancel) { moveError = nil }
        } message: { Text(moveError ?? "") }
        .onChange(of: router.calendarEventRequest) { _, request in
            guard let request else { return }
            viewModel.select(date: request.date)
            Task {
                await viewModel.loadDisplayedMonth()
                if let e = viewModel.events(on: request.date).first(where: { $0.id == request.eventId }) { openPanel(.event(e)) }
                router.calendarEventRequest = nil
            }
        }
        .onChange(of: router.calendarDateRequest) { _, date in
            guard let date, mode == "week" else { return }
            viewModel.select(date: date)
            router.calendarDateRequest = nil
        }
    }
}

extension IPadCalendarView {
    private func panelToggle(narrow: Bool) -> PanelToggle {
        PanelToggle(collapsed: panelCollapsed, count: answerCount, narrow: narrow, toggle: togglePanel)
    }

    private func togglePanel() {
        withAnimation(.snappy(duration: 0.25)) { panelCollapsed.toggle() }
    }

    /// 일정 열기·만들기 — 패널이 접혀 있으면 펴서 보여 준다(누르고 아무 반응이 없지 않게)
    private func openPanel(_ content: PanelContent) {
        panel = content
        if panelCollapsed { withAnimation(.snappy(duration: 0.25)) { panelCollapsed = false } }
    }

    /// 하루 보기와 같은 규칙 — 초대·예약 일정, 남이 주최한 구글 일정, 보기 전용 캘린더는 끌 수 없다
    static func canMove(_ event: CalendarEvent, in calendars: [CalendarInfo]) -> Bool {
        if event.isInvite || event.isBooking || event.allDay { return false }
        if !event.canModifyGoogle { return false }
        if let id = event.calendarId, let info = calendars.first(where: { $0.id == id }), !info.canEdit { return false }
        return true
    }

    private func request(_ move: Move) {
        guard move.toStart != move.fromStart || move.toEnd != move.fromEnd, move.toEnd > move.toStart else { return }
        if move.event.isGoogle && move.event.attendees.contains(where: { !$0.isSelf }) { pendingMove = move } else { perform(move) }
    }

    private func perform(_ move: Move) {
        Task {
            do {
                try await viewModel.retimeEvent(move.event, start: move.toStart, end: move.toEnd, notifyAttendees: move.notify)
                undoStack.append(move)
                if undoStack.count > 10 { undoStack.removeFirst() }
                let sameLength = move.toEnd.timeIntervalSince(move.toStart) == move.fromEnd.timeIntervalSince(move.fromStart)
                show(sameLength ? "\(DayTimelineView.dateTimeLabel(move.toStart, move.toEnd))로 옮겼어요" : "\(WeekGridView.shortTime(move.toEnd, calendar: CalendarViewModel.calendar))까지로 바꿨어요")
            } catch let e as APIError {
                moveError = e.errorDescription
            } catch {
                moveError = "잠시 후 다시 시도해 주세요."
            }
        }
    }

    /// 마지막 변경부터 하나씩 되돌린다(⌘Z·안내 띠). 참석자 알림이 가는 일정이면 옮길 때처럼 먼저 묻는다.
    private func undo() {
        guard let last = undoStack.popLast() else { return }
        if last.notify { pendingUndo = last } else { revert(last) }
    }

    /// 서버의 지금 값을 다시 읽어 '옮긴 직후 값' 그대로일 때만 되돌린다 — 그 사이 다른 기기·웹에서 고치거나 지웠으면 덮어쓰지 않는다.
    private func revert(_ last: Move) {
        Task {
            var moved = last.event
            moved.startAt = last.toStart
            moved.endAt = last.toEnd
            await viewModel.reloadMonth(around: moved)
            await viewModel.prefetchMonth(containing: last.toStart)
            guard let now = viewModel.events(on: last.toStart).first(where: { $0.id == last.event.id }),
                  now.startAt == last.toStart, now.endAt == last.toEnd else {
                show("다른 곳에서 바뀌어 되돌릴 수 없어요")
                return
            }
            do {
                try await viewModel.retimeEvent(now, start: last.fromStart, end: last.fromEnd, notifyAttendees: last.notify)
                show("되돌렸어요")
            } catch let e as APIError {
                moveError = e.errorDescription
            } catch {
                moveError = "잠시 후 다시 시도해 주세요."
            }
        }
    }

    private func show(_ text: String) {
        toastTask?.cancel()
        withAnimation(.snappy) { toast = text }
        toastTask = Task {
            try? await Task.sleep(nanoseconds: 5_000_000_000)
            if !Task.isCancelled { withAnimation(.snappy) { toast = nil } }
        }
    }
}

// MARK: - 주간 7일 시간표

struct WeekGridView: View {
    let viewModel: CalendarViewModel
    let selectedEventId: String?
    let onOpen: (CalendarEvent) -> Void
    let onAdd: (Date?) -> Void
    let onMonthMode: () -> Void
    var canMove: (CalendarEvent, [CalendarInfo]) -> Bool = { _, _ in false }
    var onMove: (CalendarEvent, Date, Date) -> Void = { _, _, _ in }
    var canUndo = false
    var onUndo: () -> Void = {}
    var panelToggle: PanelToggle?

    /// 끄는 중인 일정 — 옮기기(꾹 눌러 끌기) 또는 길이(아래 끝 끌기)
    private struct DragInfo { let id: String; var dx: CGFloat; var dy: CGFloat; let resize: Bool }
    @State private var drag: DragInfo?

    /// 한 화면에 약 12시간(오전 8시~오후 8시)이 보이게 — 시간표 칸 높이에서 정한다
    @State private var hourHeight: CGFloat = 52
    /// 시간 높이를 정한 칸 크기 — 같은 폭에서 높이가 줄면(패널에서 글을 쓸 때 키보드) 시간 높이를 그대로 둔다.
    /// 줄였다 되돌리면 같은 스크롤 위치에서 다른 시간이 보이게 밀린다(12/18). 폭이 바뀌면(회전·화면 나누기) 다시 잰다.
    @State private var sizedFor: CGSize = .zero
    private let gutter: CGFloat = 52
    private var calendar: Calendar { CalendarViewModel.calendar }

    private var days: [Date] {
        let start = calendar.dateInterval(of: .weekOfYear, for: viewModel.selectedDate)?.start ?? viewModel.selectedDate
        return (0..<7).compactMap { calendar.date(byAdding: .day, value: $0, to: start) }
    }

    var body: some View {
        SwiftUI.TimelineView(.periodic(from: .now, by: 60)) { context in
            let now = context.date
            VStack(spacing: 0) {
                nextUp(now: now)
                header(now: now)
                allDayRow
                Divider()
                grid(now: now)
            }
        }
        .background(Theme.background)
        .toolbarBackground(Theme.background, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button("오늘") { viewModel.select(date: Date()) }
                    .keyboardShortcut("t", modifiers: .command)
                    .accessibilityIdentifier("ipad.today")
            }
            ToolbarItemGroup(placement: .topBarLeading) {
                Button { shift(-7) } label: { Image(systemName: "chevron.left") }
                    .keyboardShortcut(.leftArrow, modifiers: .command)
                    .accessibilityLabel("이전 주")
                Button { shift(7) } label: { Image(systemName: "chevron.right") }
                    .keyboardShortcut(.rightArrow, modifiers: .command)
                    .accessibilityLabel("다음 주")
            }
            if let panelToggle, panelToggle.narrow {
                // 좁은 칸 — 접기 단추 + ⋯(일정 추가·되돌리기·월·하루 보기). ⌘N·⌘Z 는 아래 숨은 단추로
                // 한 항목(HStack)으로 묶어야 시스템이 둘을 갈라 접기 단추만 '…'로 보내지 않는다
                ToolbarItem(placement: .topBarTrailing) {
                    HStack(spacing: 14) {
                        Menu {
                            Button("일정 추가", systemImage: "plus") { onAdd(nil) }
                            Button("되돌리기", systemImage: "arrow.uturn.backward", action: onUndo).disabled(!canUndo)
                            Button("월·하루 보기", systemImage: "calendar", action: onMonthMode)
                        } label: { Image(systemName: "ellipsis") }
                        .accessibilityLabel("더 보기")
                        .accessibilityIdentifier("ipad.more")
                        PanelToggleButton(toggle: panelToggle)
                    }
                }
            } else {
            ToolbarItem(placement: .topBarTrailing) {
                Button(action: onUndo) { Image(systemName: "arrow.uturn.backward") }
                    .keyboardShortcut("z", modifiers: .command)
                    .disabled(!canUndo)
                    .accessibilityLabel("되돌리기")
                    .accessibilityIdentifier("ipad.undo")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button(action: onMonthMode) { Image(systemName: "calendar") }
                    .accessibilityLabel("월·하루 보기")
                    .accessibilityIdentifier("ipad.monthMode")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button { onAdd(nil) } label: { Image(systemName: "plus") }
                    .keyboardShortcut("n", modifiers: .command)
                    .accessibilityLabel("일정 추가")
                    .accessibilityIdentifier("ipad.addEvent")
            }
            if let panelToggle {
                ToolbarItem(placement: .topBarTrailing) { PanelToggleButton(toggle: panelToggle) }
            }
            }
        }
        .background {
            if panelToggle?.narrow == true {
                Group {
                    Button("") { onAdd(nil) }.keyboardShortcut("n", modifiers: .command)
                    Button("", action: onUndo).keyboardShortcut("z", modifiers: .command).disabled(!canUndo)
                }
                .opacity(0).accessibilityHidden(true)
            }
        }
        .task(id: days.first) {
            await viewModel.loadDisplayedMonth()
            if let first = days.first { await viewModel.prefetchMonth(containing: first) }
            if let last = days.last { await viewModel.prefetchMonth(containing: last) }
        }
        .accessibilityIdentifier("ipad.weekGrid")
    }

    /// '12월 13–19일' · 달이 바뀌면 '12월 28일 – 1월 3일' · 해가 바뀌는 주만 연도
    private var title: String {
        guard let a = days.first, let b = days.last else { return "캘린더" }
        let ya = calendar.component(.year, from: a), yb = calendar.component(.year, from: b)
        let ma = calendar.component(.month, from: a), mb = calendar.component(.month, from: b)
        let da = calendar.component(.day, from: a), db = calendar.component(.day, from: b)
        if ya != yb { return "\(ya)년 \(ma)월 \(da)일 – \(yb)년 \(mb)월 \(db)일" }
        if ma != mb { return "\(ma)월 \(da)일 – \(mb)월 \(db)일" }
        return "\(ma)월 \(da)–\(db)일"
    }

    private func shift(_ days: Int) {
        if let d = calendar.date(byAdding: .day, value: days, to: viewModel.selectedDate) { viewModel.select(date: d) }
    }

    // MARK: 맨 위 — 다음 일정까지 n분

    @ViewBuilder
    private func nextUp(now: Date) -> some View {
        let today = calendar.startOfDay(for: now)
        let upcoming = (0..<3)
            .compactMap { calendar.date(byAdding: .day, value: $0, to: today) }
            .flatMap { viewModel.events(on: $0) }
            .filter { !$0.allDay && !$0.completed && $0.endAt > now }
            .sorted { $0.startAt < $1.startAt }
        if let e = upcoming.first {
            let ongoing = e.startAt <= now
            let minutes = Int((ongoing ? e.endAt : e.startAt).timeIntervalSince(now) / 60)
            let when = Self.whenText(e.startAt, now: now, minutes: minutes, calendar: calendar)
            Button { onOpen(e) } label: {
                HStack(spacing: 8) {
                    Image(systemName: ongoing ? "dot.radiowaves.left.and.right" : "clock")
                    Text(ongoing ? "지금 · \(e.title)" : "다음 일정 \(when) · \(e.title)")
                        .lineLimit(1)
                    if ongoing { Text("\(Self.duration(minutes)) 남음").foregroundStyle(Theme.secondaryText) }
                    Spacer()
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.accentText)
                .padding(.horizontal, 16)
                .frame(height: 38)
                .background(Theme.accentChip)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("ipad.nextUp")
        }
    }

    /// 2시간 안이면 'n분 뒤', 오늘이면 '오후 3:00', 내일이면 '내일 오전 10:00', 그 뒤면 '12월 19일 (토) 오후 3:00'
    static func whenText(_ start: Date, now: Date, minutes: Int, calendar: Calendar) -> String {
        if minutes < 120 { return minutes < 1 ? "곧" : "\(minutes)분 뒤" }
        let f = DateFormatter(); f.locale = Locale(identifier: "ko_KR"); f.timeZone = calendar.timeZone
        f.dateFormat = "a h:mm"
        if calendar.isDate(start, inSameDayAs: now) { return f.string(from: start) }
        if let t = calendar.date(byAdding: .day, value: 1, to: now), calendar.isDate(start, inSameDayAs: t) { return "내일 \(f.string(from: start))" }
        f.dateFormat = "M월 d일 (E) a h:mm"
        return f.string(from: start)
    }

    static func duration(_ m: Int) -> String {
        if m < 1 { return "곧" }
        if m < 60 { return "\(m)분" }
        let h = m / 60, r = m % 60
        if h >= 24 { return "\(h / 24)일" }
        return r == 0 ? "\(h)시간" : "\(h)시간 \(r)분"
    }

    // MARK: 요일 머리

    private func header(now: Date) -> some View {
        HStack(spacing: 0) {
            Color.clear.frame(width: gutter, height: 1)
            ForEach(days, id: \.self) { day in
                let isToday = calendar.isDate(day, inSameDayAs: now)
                let weekday = calendar.component(.weekday, from: day)
                Button { viewModel.select(date: day) } label: {
                    VStack(spacing: 2) {
                        Text(WeekStart.absoluteSymbols[weekday - 1])
                            .font(.caption.weight(.medium))
                            .foregroundStyle(isToday ? Theme.accentText : weekday == 1 ? Color.red.opacity(0.8) : Theme.secondaryText)
                        Text("\(calendar.component(.day, from: day))")
                            .font(.title3.weight(isToday ? .bold : .regular))
                            .foregroundStyle(isToday ? Color.white : Theme.primaryText)
                            .frame(width: 34, height: 34)
                            .background(isToday ? Theme.accent : Color.clear, in: Circle())
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier(isToday ? "ipad.week.today" : "ipad.week.day")
            }
        }
    }

    // MARK: 종일

    @ViewBuilder
    private var allDayRow: some View {
        let perDay = days.map { day in viewModel.events(on: day).filter(\.allDay) }
        if perDay.contains(where: { !$0.isEmpty }) {
            HStack(alignment: .top, spacing: 0) {
                Text("종일").font(.caption2).foregroundStyle(Theme.secondaryText).frame(width: gutter)
                ForEach(Array(days.enumerated()), id: \.offset) { i, _ in
                    VStack(spacing: 2) {
                        ForEach(perDay[i].prefix(3)) { e in
                            Button { onOpen(e) } label: {
                                Text(e.title)
                                    .font(.caption2.weight(.semibold))
                                    .lineLimit(1)
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 4).padding(.vertical, 2)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(e.displayColor(in: viewModel.calendars).opacity(e.completed ? 0.45 : 1), in: RoundedRectangle(cornerRadius: 4))
                            }
                            .buttonStyle(.plain)
                        }
                        if perDay[i].count > 3 {
                            Text("+\(perDay[i].count - 3)").font(.caption2).foregroundStyle(Theme.secondaryText)
                        }
                    }
                    .padding(.horizontal, 2)
                    .frame(maxWidth: .infinity, alignment: .top)
                }
            }
            .padding(.vertical, 4)
        }
    }

    // MARK: 시간표

    private func grid(now: Date) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                ZStack(alignment: .topLeading) {
                    hourLines
                    HStack(spacing: 0) {
                        Color.clear.frame(width: gutter)
                        ForEach(days, id: \.self) { day in
                            dayColumn(day, now: now)
                        }
                    }
                    // 스크롤 위치 표지(정시마다)
                    VStack(spacing: 0) {
                        ForEach(0..<24, id: \.self) { h in Color.clear.frame(height: hourHeight).id("h\(h)") }
                    }
                }
                .frame(height: hourHeight * 24)
                .padding(.bottom, 12)
            }
            .background(GeometryReader { g in
                Color.clear
                    .onAppear { fitHours(to: g.size) }
                    .onChange(of: g.size) { _, size in fitHours(to: size) }
            })
            .task(id: days.first) {
                // 그려진 뒤에 — 이번 주면 '오늘 첫 일정'과 '지금-2시간' 중 이른 쪽, 아니면 그 주 첫 일정(없으면 오전 8시)
                try? await Task.sleep(nanoseconds: 250_000_000)
                let timed: (Date) -> [CalendarEvent] = { viewModel.events(on: $0).filter { !$0.allDay } }
                var h: Int
                if days.contains(where: { calendar.isDate($0, inSameDayAs: now) }) {
                    h = max(calendar.component(.hour, from: now) - 2, 0)
                    if let first = timed(now).first { h = min(h, calendar.component(.hour, from: first.startAt)) }
                } else {
                    h = days.flatMap(timed).map { calendar.component(.hour, from: $0.startAt) }.min() ?? 8
                }
                proxy.scrollTo("h\(min(h, 12))", anchor: .top)
            }
        }
    }

    /// 보이는 높이에 12시간쯤 들어가게(최소 34pt). 같은 폭에서 줄어드는 높이는 따르지 않는다.
    private func fitHours(to size: CGSize) {
        guard size.height > 0 else { return }
        if size.width == sizedFor.width, size.height <= sizedFor.height { return }
        sizedFor = size
        hourHeight = max(34, (size.height - 12) / 12)
    }

    private var hourLines: some View {
        VStack(spacing: 0) {
            ForEach(0..<24, id: \.self) { h in
                HStack(alignment: .top, spacing: 0) {
                    Text(h == 0 ? "" : Self.hourLabel(h))
                        .font(.caption2)
                        .foregroundStyle(Theme.secondaryText)
                        .frame(width: gutter - 6, alignment: .trailing)
                        .offset(y: -7)
                    Rectangle().fill(Theme.fill(0.1)).frame(height: 0.5).padding(.leading, 6)
                }
                .frame(height: hourHeight, alignment: .top)
            }
        }
    }

    static func hourLabel(_ h: Int) -> String {
        h < 12 ? "오전 \(h)시" : h == 12 ? "오후 12시" : "오후 \(h - 12)시"
    }

    private func dayColumn(_ day: Date, now: Date) -> some View {
        let isToday = calendar.isDate(day, inSameDayAs: now)
        let timed = viewModel.events(on: day).filter { !$0.allDay }
        let placed = Self.layout(timed, day: day, calendar: calendar)
        return GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                // 빈 칸 누르기 → 그 시각(30분 단위)으로 새 일정
                Rectangle()
                    .fill(isToday ? Theme.accent.opacity(0.06) : Color.clear)
                    .contentShape(Rectangle())
                    .onTapGesture(coordinateSpace: .local) { p in
                        let minutes = Int((p.y / hourHeight * 60) / 30) * 30
                        onAdd(calendar.date(byAdding: .minute, value: minutes, to: calendar.startOfDay(for: day)))
                    }
                Rectangle().fill(Theme.fill(0.08)).frame(width: 0.5).frame(maxHeight: .infinity)
                ForEach(placed, id: \.event.id) { item in
                    let w = (geo.size.width - 4) / CGFloat(item.columns)
                    let d = drag?.id == item.event.id ? drag : nil
                    let snapY = d.map { Self.snap($0.dy, hourHeight) } ?? 0
                    let snapX = d.map { $0.resize ? 0 : (($0.dx / geo.size.width).rounded() * geo.size.width) } ?? 0
                    let baseH = max(item.height(hourHeight), 18)
                    eventBlock(item.event, selected: item.event.id == selectedEventId, columnWidth: geo.size.width)
                        .frame(width: max(w - 2, 10), height: d?.resize == true ? max(baseH + snapY, hourHeight / 4) : baseH)
                        .offset(x: 2 + w * CGFloat(item.column) + snapX, y: item.top(hourHeight) + (d?.resize == true ? 0 : snapY))
                        .zIndex(d == nil ? 0 : 2)
                        .shadow(color: .black.opacity(d == nil ? 0 : 0.25), radius: 8, y: 4)
                }
                if isToday {
                    let y = CGFloat(calendar.dateComponents([.minute], from: calendar.startOfDay(for: now), to: now).minute ?? 0) / 60 * hourHeight
                    ZStack(alignment: .leading) {
                        Rectangle().fill(Color.red).frame(height: 1.5)
                        Circle().fill(Color.red).frame(width: 8, height: 8).offset(x: -4)
                    }
                    .offset(y: y - 0.75)
                    .allowsHitTesting(false)
                    .accessibilityIdentifier("ipad.nowLine")
                }
            }
        }
        .frame(maxWidth: .infinity)
        .zIndex(viewModel.events(on: day).contains { $0.id == drag?.id } ? 1 : 0)
    }

    /// 15분 단위로 맞춘 세로 이동량
    static func snap(_ dy: CGFloat, _ hh: CGFloat) -> CGFloat { (dy / hh * 4).rounded() * hh / 4 }

    private func commitDrag(_ e: CalendarEvent, _ d: DragInfo, columnWidth: CGFloat) {
        let cal = calendar
        let minutes = Int((d.dy / hourHeight * 4).rounded()) * 15
        if d.resize {
            guard let end = cal.date(byAdding: .minute, value: minutes, to: e.endAt), end.timeIntervalSince(e.startAt) >= 15 * 60 else { return }
            onMove(e, e.startAt, end)
        } else {
            let days = Int((d.dx / columnWidth).rounded())
            guard let s0 = cal.date(byAdding: .day, value: days, to: e.startAt),
                  let s = cal.date(byAdding: .minute, value: minutes, to: s0) else { return }
            onMove(e, s, s.addingTimeInterval(e.endAt.timeIntervalSince(e.startAt)))
        }
    }

    private func eventBlock(_ e: CalendarEvent, selected: Bool, columnWidth: CGFloat) -> some View {
        let color = e.displayColor(in: viewModel.calendars)
        let movable = canMove(e, viewModel.calendars)
        return eventLabel(e, color: color, selected: selected)
            .contentShape(Rectangle())
            .onTapGesture { onOpen(e) }
            .gesture(
                LongPressGesture(minimumDuration: 0.3)
                    .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .global))   // 움직이는 칸 기준이면 이동량이 절반만 잡힌다
                    .onChanged { v in
                        guard movable, case let .second(true, dragValue) = v, let g = dragValue else { return }
                        drag = DragInfo(id: e.id, dx: g.translation.width, dy: g.translation.height, resize: false)
                    }
                    .onEnded { v in
                        defer { drag = nil }
                        guard movable, case let .second(true, dragValue) = v, let g = dragValue else { return }
                        commitDrag(e, DragInfo(id: e.id, dx: g.translation.width, dy: g.translation.height, resize: false), columnWidth: columnWidth)
                    },
                including: movable ? .all : .subviews
            )
            .overlay(alignment: .bottom) {
                if movable {
                    // 아래 끝을 끌면 길이만
                    Capsule().fill(Color.white.opacity(0.7)).frame(width: 18, height: 4).padding(.bottom, 3)
                        .frame(maxWidth: .infinity, minHeight: 14, alignment: .bottom)
                        .contentShape(Rectangle())
                        .highPriorityGesture(
                            DragGesture(minimumDistance: 2, coordinateSpace: .global)
                                .onChanged { g in drag = DragInfo(id: e.id, dx: 0, dy: g.translation.height, resize: true) }
                                .onEnded { g in
                                    defer { drag = nil }
                                    commitDrag(e, DragInfo(id: e.id, dx: 0, dy: g.translation.height, resize: true), columnWidth: columnWidth)
                                }
                        )
                        .accessibilityLabel("길이 조절")
                        .accessibilityIdentifier("ipad.event.resize")
                }
            }
    }

    private func eventLabel(_ e: CalendarEvent, color: Color, selected: Bool) -> some View {
        // 단추가 아니라 보기 — 누르기(열기)·꾹 눌러 끌기(옮기기)는 eventBlock 의 제스처가 맡는다
        VStack(alignment: .leading, spacing: 1) {
                Text(e.title)
                    .font(.caption.weight(.semibold))
                    .strikethrough(e.completed)
                    .lineLimit(3)
                Text(Self.shortTime(e.startAt, calendar: calendar))
                    .font(.caption2)
                    .lineLimit(1)
                    .opacity(0.85)
            }
            .foregroundStyle(e.completed ? Theme.secondaryText : Color.white)
            .padding(.horizontal, 5).padding(.vertical, 3)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(e.completed ? color.opacity(0.18) : color, in: RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(selected ? Theme.primaryText : Color.clear, lineWidth: 2))
            .clipShape(RoundedRectangle(cornerRadius: 6))
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("\(e.title), \(Self.timeRange(e, calendar: calendar))")
        .accessibilityIdentifier("ipad.event")
    }

    static func shortTime(_ d: Date, calendar: Calendar) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "ko_KR"); f.timeZone = calendar.timeZone; f.dateFormat = "h:mm"
        return f.string(from: d)
    }

    static func timeRange(_ e: CalendarEvent, calendar: Calendar) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "ko_KR"); f.timeZone = calendar.timeZone; f.dateFormat = "a h:mm"
        return "\(f.string(from: e.startAt)) – \(f.string(from: e.endAt))"
    }

    // MARK: 겹치는 일정 나란히

    struct Placed {
        let event: CalendarEvent
        let startMin: Int
        let endMin: Int
        var column: Int
        var columns: Int
        func top(_ hh: CGFloat) -> CGFloat { CGFloat(startMin) / 60 * hh }
        func height(_ hh: CGFloat) -> CGFloat { CGFloat(endMin - startMin) / 60 * hh - 1 }
    }

    /// 이 날 안의 분(0~1440)으로 자르고, 겹치는 무리마다 빈 칸에 차례로 놓는다.
    static func layout(_ events: [CalendarEvent], day: Date, calendar: Calendar) -> [Placed] {
        let dayStart = calendar.startOfDay(for: day)
        func m(_ d: Date) -> Int { Int(d.timeIntervalSince(dayStart) / 60) }
        var items = events.map { e -> Placed in
            let s = max(0, min(1440, m(e.startAt)))
            let en = max(s + 15, min(1440, m(e.endAt)))
            return Placed(event: e, startMin: s, endMin: en, column: 0, columns: 1)
        }.sorted { ($0.startMin, -$0.endMin) < ($1.startMin, -$1.endMin) }
        var result: [Placed] = []
        var group: [Int] = []
        var groupEnd = -1
        var colEnds: [Int] = []
        func flush() {
            let n = max(colEnds.count, 1)
            for i in group { result[i].columns = n }
            group = []; colEnds = []; groupEnd = -1
        }
        for var it in items {
            if it.startMin >= groupEnd, !group.isEmpty { flush() }
            if let free = colEnds.firstIndex(where: { $0 <= it.startMin }) {
                it.column = free; colEnds[free] = it.endMin
            } else {
                it.column = colEnds.count; colEnds.append(it.endMin)
            }
            groupEnd = max(groupEnd, it.endMin)
            result.append(it); group.append(result.count - 1)
        }
        flush()
        items = result
        return items
    }
}

// MARK: - 오른쪽 패널 접기·펴기 단추(12/19)

struct PanelToggle {
    let collapsed: Bool
    /// '지금 답해야 할 것' 건수 — 접혀 있을 때만 단추에 표시, 0이면 숨김
    let count: Int
    /// 시간표 칸이 좁음 — 툴바는 접기 단추 + '⋯' 메뉴만
    var narrow = false
    let toggle: () -> Void
}

struct PanelToggleButton: View {
    let toggle: PanelToggle

    var body: some View {
        Button(action: toggle.toggle) {
            Image(systemName: "sidebar.right")
                .overlay(alignment: .topTrailing) {
                    if toggle.collapsed && toggle.count > 0 {
                        Text(toggle.count > 99 ? "99+" : "\(toggle.count)")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 4)
                            .frame(minWidth: 16, minHeight: 16)
                            .background(Color.red, in: Capsule())
                            .offset(x: 10, y: -8)
                            .accessibilityIdentifier("ipad.panelToggle.badge")
                    }
                }
        }
        .accessibilityLabel(toggle.collapsed ? "오른쪽 패널 펴기" : "오른쪽 패널 접기")
        .accessibilityValue(toggle.collapsed && toggle.count > 0 ? "답해야 할 것 \(toggle.count)개" : "")
        .accessibilityIdentifier("ipad.panelToggle")
    }
}

// MARK: - ⌘⌥0 — 앱 메뉴 명령(아이패드 메뉴 막대·⌘ 길게 누르기 목록에도 보인다)

struct PanelCommand {
    let collapsed: Bool
    let toggle: () -> Void
}

private struct PanelCommandKey: FocusedValueKey { typealias Value = PanelCommand }

extension FocusedValues {
    /// 넓은 아이패드 캘린더가 떠 있을 때만 값이 있다
    var ipadPanelToggle: PanelCommand? {
        get { self[PanelCommandKey.self] }
        set { self[PanelCommandKey.self] = newValue }
    }
}

struct IPadPanelCommands: Commands {
    @FocusedValue(\.ipadPanelToggle) private var panel

    var body: some Commands {
        CommandGroup(after: .sidebar) {
            Button(panel?.collapsed == true ? "오른쪽 패널 펴기" : "오른쪽 패널 접기") { panel?.toggle() }
                .keyboardShortcut("0", modifiers: [.command, .option])
                .disabled(panel == nil)
        }
    }
}
