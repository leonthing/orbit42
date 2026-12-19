import SwiftUI

/// 넓은 아이패드 캘린더의 오른쪽 패널(1.12.0).
/// 맨 위 '지금 답해야 할 것'(늘 보임) → 아래는 오늘 할 일, 일정을 고르면 그 상세, 새 일정이면 만들기 화면.
struct IPadSidePanel: View {
    let viewModel: CalendarViewModel
    @Binding var content: IPadCalendarView.PanelContent
    /// '지금 답해야 할 것' 건수 — 패널을 접었을 때 툴바 단추에 작은 숫자로(12/19)
    var answerCount: Binding<Int> = .constant(0)
    @Environment(TabRouter.self) private var router
    @State private var bookings = BookingsViewModel()
    @State private var todos: [TodoItem] = []
    @State private var todosLoaded = false
    @State private var answersExpanded = true
    @State private var newTodo = ""
    @State private var addingTodo = false
    @FocusState private var todoFocused: Bool

    private var calendar: Calendar { CalendarViewModel.calendar }

    var body: some View {
        VStack(spacing: 0) {
            answers
            Divider()
            switch content {
            case .home:
                ScrollView { todayTodos.padding(16) }
            case let .event(e):
                EventDetailSheet(viewModel: viewModel, event: viewModel.current(e), onClose: { content = .home },
                                 onEdit: { content = .edit(viewModel.current(e)) })
                    .id(e.id)
                    .environment(\.bookingCounterpart, bookingCounterpart)
                    .accessibilityIdentifier("ipad.panel.event")
            case let .edit(e):
                // 시트 대신 패널 안에서 수정(1.12.0). 취소·저장 → 그 일정 상세(저장 뒤 새 값, 캘린더를 옮겨 id 가 바뀌면 처음 화면)
                EditEventSheet(viewModel: viewModel, event: e, onClose: { content = .event(viewModel.current(e)) }) {
                    content = .event(viewModel.current(e))
                }
                .id("edit-" + e.id)
                .accessibilityIdentifier("ipad.panel.edit")
            case let .add(start):
                AddEventSheet(
                    viewModel: viewModel,
                    defaultDate: start.map { calendar.startOfDay(for: $0) } ?? viewModel.selectedDate,
                    defaultStart: start,
                    onClose: { content = .home }
                )
                .id(start)
                .accessibilityIdentifier("ipad.panel.add")
            }
        }
        .background(Theme.background)
        .task { await bookings.load() }
        .task { await loadTodos() }
        .onReceive(NotificationCenter.default.publisher(for: PendingBookingsCounter.didLoad)) { _ in
            Task { await bookings.load(force: true) }
        }
        .onChange(of: content) { _, c in
            // 일정이 지워졌는데 패널이 그 일정을 들고 있으면 비운다
            if case let .event(e) = c, !viewModel.events(on: e.startAt).contains(where: { $0.id == e.id }), viewModel.hasMonthData(for: e.startAt) {
                content = .home
            }
        }
        .onChange(of: answerItems.count, initial: true) { _, n in answerCount.wrappedValue = n }
        .accessibilityIdentifier("ipad.panel")
    }

    /// 예약 일정의 상대 — '지난 만남' 한 줄이 쓴다(받은 예약은 손님 이메일·username, 내가 한 예약은 호스트 username)
    private func bookingCounterpart(_ id: String) -> LastMeeting.Counterpart? {
        if let h = bookings.data?.host.first(where: { $0.id == id }) { return .init(email: h.guestEmail, username: h.guestUsername) }
        if let g = bookings.data?.guest.first(where: { $0.id == id }) { return .init(email: nil, username: g.hostUsername) }
        return nil
    }

    // MARK: 지금 답해야 할 것

    private struct Answer: Identifiable {
        let id: String
        let icon: String
        let tint: Color
        let title: String
        let sub: String
        let action: () -> Void
    }

    private var answerItems: [Answer] {
        var out: [Answer] = []
        let f = DateFormatter(); f.locale = Locale(identifier: "ko_KR"); f.timeZone = calendar.timeZone; f.dateFormat = "M월 d일 (E) a h:mm"
        for b in bookings.data?.host ?? [] where b.status != .canceled && b.status != .completed {
            if b.status == .pending {
                out.append(Answer(id: "p\(b.id)", icon: "hourglass", tint: .orange, title: "\(b.guestName) · \(b.slotTitle)", sub: "승인 대기 · \(f.string(from: b.scheduledAt))") {
                    router.openBooking(id: b.id, role: .host)
                })
            } else if b.payment?.isAwaiting == true {
                out.append(Answer(id: "w\(b.id)", icon: "wonsign.circle", tint: .orange, title: "\(b.guestName) · \(b.slotTitle)", sub: "입금 확인 대기 · \(f.string(from: b.scheduledAt))") {
                    router.openBooking(id: b.id, role: .host)
                })
            }
            if let r = b.reschedule, !r.byMe {
                out.append(Answer(id: "r\(b.id)", icon: "arrow.triangle.2.circlepath", tint: Theme.accent, title: "\(b.guestName) · 시간 변경 제안", sub: "\(f.string(from: r.startAt))로") {
                    router.openBooking(id: b.id, role: .host)
                })
            }
        }
        for b in bookings.data?.guest ?? [] {
            if let r = b.reschedule, !r.byMe, b.status != .canceled {
                out.append(Answer(id: "g\(b.id)", icon: "arrow.triangle.2.circlepath", tint: Theme.accent, title: "\(b.slotTitle) · 시간 변경 제안", sub: "\(f.string(from: r.startAt))로") {
                    router.openBooking(id: b.id, role: .guest)
                })
            }
        }
        for t in bookings.data?.receivedTimeRequests ?? [] {
            out.append(Answer(id: "t\(t.id)", icon: "clock.badge.questionmark", tint: Theme.accent, title: "\(t.requester?.displayName ?? t.requester?.username ?? "누군가") · 시간 요청", sub: "\(t.durationMin)분") {
                router.selection = .bookings
                router.bookingsSectionRequest = "received"
            })
        }
        out.append(contentsOf: overlaps())
        return out
    }

    /// 오늘부터 7일 안에 시간이 겹치는 일정 둘
    private func overlaps() -> [Answer] {
        let today = calendar.startOfDay(for: Date())
        var out: [Answer] = []
        var seen = Set<String>()
        let f = DateFormatter(); f.locale = Locale(identifier: "ko_KR"); f.timeZone = calendar.timeZone; f.dateFormat = "M월 d일 (E)"
        for d in 0..<7 {
            guard let day = calendar.date(byAdding: .day, value: d, to: today) else { continue }
            let list = viewModel.events(on: day).filter { !$0.allDay && !$0.completed && $0.endAt > Date() }
            for i in list.indices {
                for j in list.indices where j > i {
                    let a = list[i], b = list[j]
                    guard a.startAt < b.endAt, b.startAt < a.endAt, !seen.contains(a.id + b.id) else { continue }
                    seen.insert(a.id + b.id)
                    out.append(Answer(id: "o\(a.id)\(b.id)", icon: "exclamationmark.triangle", tint: .red, title: "겹친 일정 · \(a.title) / \(b.title)", sub: f.string(from: day)) {
                        content = .event(a)
                    })
                }
            }
        }
        return out
    }

    private var answers: some View {
        let items = answerItems
        return VStack(alignment: .leading, spacing: 8) {
            Button { withAnimation(.snappy) { answersExpanded.toggle() } } label: {
                HStack {
                    Text("지금 답해야 할 것").font(.headline).foregroundStyle(Theme.primaryText)
                    if !items.isEmpty {
                        Text("\(items.count)").font(.caption.weight(.bold)).foregroundStyle(.white)
                            .padding(.horizontal, 7).padding(.vertical, 2).background(Color.red, in: Capsule())
                    }
                    Spacer()
                    Image(systemName: answersExpanded ? "chevron.up" : "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Theme.secondaryText)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("ipad.answers")
            if answersExpanded {
                if items.isEmpty {
                    Text(bookings.data == nil ? "불러오는 중이에요" : "답할 것이 없어요")
                        .font(.subheadline).foregroundStyle(Theme.secondaryText)
                } else {
                    VStack(spacing: 6) {
                        ForEach(items.prefix(content == .home ? 6 : 3)) { a in
                            Button(action: a.action) {
                                HStack(spacing: 10) {
                                    Image(systemName: a.icon).foregroundStyle(a.tint).frame(width: 22)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(a.title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.primaryText).lineLimit(1)
                                        Text(a.sub).font(.caption).foregroundStyle(Theme.secondaryText).lineLimit(1)
                                    }
                                    Spacer(minLength: 0)
                                    Image(systemName: "chevron.right").font(.caption2.weight(.semibold)).foregroundStyle(Theme.secondaryText)
                                }
                                .padding(.horizontal, 12).padding(.vertical, 9)
                                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                            }
                            .buttonStyle(.plain)
                        }
                        if items.count > (content == .home ? 6 : 3) {
                            Text("외 \(items.count - (content == .home ? 6 : 3))개").font(.caption).foregroundStyle(Theme.secondaryText)
                        }
                    }
                }
            }
        }
        .padding(16)
    }

    // MARK: 오늘 할 일

    private var todayTodos: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("오늘 할 일").font(.headline).foregroundStyle(Theme.primaryText)
                Spacer()
                Button { addingTodo = true; todoFocused = true } label: { Label("할 일", systemImage: "plus") }
                    .font(.subheadline.weight(.semibold))
                    .accessibilityIdentifier("ipad.addTodo")
            }
            if addingTodo {
                TextField("할 일 적고 return", text: $newTodo)
                    .focused($todoFocused)
                    .submitLabel(.done)
                    .padding(10)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 10))
                    .onSubmit { addTodo() }
            }
            if !todosLoaded {
                ProgressView().frame(maxWidth: .infinity)
            } else if todos.isEmpty {
                Text("오늘 할 일이 없어요").font(.subheadline).foregroundStyle(Theme.secondaryText)
            } else {
                ForEach(todos) { t in
                    Button { toggle(t) } label: {
                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: t.done ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(t.done ? Color.green : Theme.secondaryText)
                                .font(.title3)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(t.title).strikethrough(t.done).foregroundStyle(t.done ? Theme.secondaryText : Theme.primaryText)
                                if let s = t.sourceTitle { Text(s).font(.caption).foregroundStyle(Theme.secondaryText).lineLimit(1) }
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.vertical, 6)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(t.title) \(t.done ? "완료" : "안 함")")
                    .accessibilityIdentifier("ipad.todo")
                }
            }
            Text("일정을 누르면 여기에 상세가 열려요. 시간표의 빈 칸이나 위의 +를 누르면 새 일정을 만들어요.")
                .font(.caption).foregroundStyle(Theme.secondaryText).padding(.top, 12)
        }
    }

    private func loadTodos() async {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = calendar.timeZone; f.dateFormat = "yyyy-MM-dd"
        if let r: TodoDayResponse = try? await APIClient.shared.get("/api/v1/todos?view=day&date=\(f.string(from: Date()))") {
            todos = r.todos
        }
        todosLoaded = true
    }

    private func addTodo() {
        let title = newTodo.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty else { addingTodo = false; return }
        newTodo = ""
        Task {
            if let made = try? await TodoAPI.create([title], due: calendar.startOfDay(for: Date()), sourceKey: nil) {
                todos.append(contentsOf: made)
            }
            todoFocused = true
        }
    }

    private func toggle(_ t: TodoItem) {
        guard let i = todos.firstIndex(of: t) else { return }
        todos[i].done.toggle()
        Task {
            do { _ = try await TodoAPI.update(t.id, TodoPatch(done: !t.done)) }
            catch { if let k = todos.firstIndex(where: { $0.id == t.id }) { todos[k].done = t.done } }
        }
    }
}
