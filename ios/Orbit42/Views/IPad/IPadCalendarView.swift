import SwiftUI

/// 넓은 아이패드의 캘린더(1.12.0) — 왼쪽 주간 7일 시간표(또는 기존 월·하루 보기) | 오른쪽 패널.
/// 패널: 지금 답해야 할 것 → 오늘 할 일, 일정을 고르면 그 상세, 새 일정도 패널 안에서.
struct IPadCalendarView: View {
    let viewModel: CalendarViewModel
    @Environment(TabRouter.self) private var router
    @AppStorage("ipadCalendarMode") private var mode = "week"
    @State private var panel: PanelContent = .home

    enum PanelContent: Equatable {
        case home
        case event(CalendarEvent)
        case add(Date?)

        static func == (a: PanelContent, b: PanelContent) -> Bool {
            switch (a, b) {
            case (.home, .home): return true
            case let (.event(x), .event(y)): return x.id == y.id && x.startAt == y.startAt
            case let (.add(x), .add(y)): return x == y
            default: return false
            }
        }
    }

    private var selectedEventId: String? {
        if case let .event(e) = panel { return e.id }
        return nil
    }

    var body: some View {
        GeometryReader { geo in
            let panelWidth: CGFloat = geo.size.width >= 1000 ? 360 : 320
            HStack(spacing: 0) {
                Group {
                    if mode == "week" {
                        NavigationStack {
                            WeekGridView(
                                viewModel: viewModel,
                                selectedEventId: selectedEventId,
                                onOpen: { panel = .event($0) },
                                onAdd: { panel = .add($0) },
                                onMonthMode: { mode = "calendar" }
                            )
                        }
                    } else {
                        CalendarView(
                            viewModel: viewModel,
                            onOpen: { panel = .event($0) },
                            onAdd: { panel = .add($0) },
                            onWeekMode: { mode = "week" }
                        )
                    }
                }
                .frame(maxWidth: .infinity)
                Divider()
                IPadSidePanel(viewModel: viewModel, content: $panel)
                    .frame(width: panelWidth)
            }
        }
        .onChange(of: router.calendarEventRequest) { _, request in
            guard let request else { return }
            viewModel.select(date: request.date)
            Task {
                await viewModel.loadDisplayedMonth()
                if let e = viewModel.events(on: request.date).first(where: { $0.id == request.eventId }) { panel = .event(e) }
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

// MARK: - 주간 7일 시간표

struct WeekGridView: View {
    let viewModel: CalendarViewModel
    let selectedEventId: String?
    let onOpen: (CalendarEvent) -> Void
    let onAdd: (Date?) -> Void
    let onMonthMode: () -> Void

    /// 한 화면에 약 12시간(오전 8시~오후 8시)이 보이게 — 시간표 칸 높이에서 정한다
    @State private var hourHeight: CGFloat = 52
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
                    .onAppear { hourHeight = max(34, (g.size.height - 12) / 12) }
                    .onChange(of: g.size.height) { _, h in hourHeight = max(34, (h - 12) / 12) }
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
                    eventBlock(item.event, selected: item.event.id == selectedEventId)
                        .frame(width: max(w - 2, 10), height: max(item.height(hourHeight), 18))
                        .offset(x: 2 + w * CGFloat(item.column), y: item.top(hourHeight))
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
    }

    private func eventBlock(_ e: CalendarEvent, selected: Bool) -> some View {
        let color = e.displayColor(in: viewModel.calendars)
        return Button { onOpen(e) } label: {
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
        }
        .buttonStyle(.plain)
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
