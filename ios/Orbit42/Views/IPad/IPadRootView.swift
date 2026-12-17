import SwiftUI

/// 넓은 아이패드의 바탕(1.12.0) — 왼쪽 사이드바(5개 + 내 캘린더 켜고 끄기) | 내용.
/// 가로가 넉넉하면 사이드바를 펼치고, 세로(좁음)에서는 아이콘만 있는 좁은 막대로 접는다. 둘 다 단추로 바꿀 수 있다.
struct IPadRootView: View {
    @Environment(TabRouter.self) private var router
    @Environment(PendingBookingsCounter.self) private var pendingBookings
    /// 캘린더 화면과 사이드바(캘린더 켜고 끄기)가 같이 쓴다
    @State private var calendarViewModel = CalendarViewModel()
    @State private var sidebarOpen: Bool?

    private struct Item: Identifiable {
        let tab: MainTabView.Tab
        let title: String
        let icon: String
        var id: MainTabView.Tab { tab }
    }

    private let items: [Item] = [
        Item(tab: .calendar, title: "캘린더", icon: "calendar"),
        Item(tab: .bookings, title: "예약", icon: "checkmark.circle"),
        Item(tab: .orbit, title: "오르빗", icon: "circle.dotted.circle"),
        Item(tab: .asset, title: "리포트", icon: "chart.bar"),
        Item(tab: .profile, title: "프로필", icon: "person.crop.circle"),
    ]

    var body: some View {
        GeometryReader { geo in
            let open = sidebarOpen ?? (geo.size.width >= 1100)
            HStack(spacing: 0) {
                if open { sidebar } else { rail }
                Divider()
                content
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .animation(.snappy(duration: 0.2), value: open)
            .environment(\.wideIPad, true)
            // 단축키: 검색 ⌘F — 오르빗 검색으로
            .background(
                Button("") { router.selection = .orbit }
                    .keyboardShortcut("f", modifiers: .command)
                    .opacity(0)
            )
            .onChange(of: geo.size.width >= 1100) { _, _ in sidebarOpen = nil }
        }
        .background(Theme.background)
    }

    @ViewBuilder
    private var content: some View {
        switch router.selection {
        case .calendar:
            IPadCalendarView(viewModel: calendarViewModel)
        case .bookings:
            BookingsTabView()
        case .orbit:
            readable(NavigationStack { SearchView() })
        case .asset:
            readable(AssetView())
        case .profile:
            readable(ProfileView())
        }
    }

    /// 오르빗·리포트·프로필 — 새 배치는 2차, 지금은 가운데 최대 폭만(탭마다 폭이 튀지 않게)
    private func readable(_ v: some View) -> some View {
        v.frame(maxWidth: 820).frame(maxWidth: .infinity).background(Theme.background)
    }

    // MARK: 펼친 사이드바

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Orbit42").font(.title3.weight(.bold)).foregroundStyle(Theme.primaryText)
                Spacer()
                Button { sidebarOpen = false } label: { Image(systemName: "sidebar.left") }
                    .accessibilityLabel("사이드바 접기")
                    .accessibilityIdentifier("ipad.sidebarToggle")
            }
            .padding(.horizontal, 16)
            .padding(.top, 14)
            .padding(.bottom, 10)

            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(items) { item in
                        Button { select(item.tab) } label: {
                            HStack(spacing: 12) {
                                Image(systemName: item.icon).frame(width: 22)
                                Text(item.title)
                                Spacer()
                                if item.tab == .bookings, pendingBookings.count > 0 {
                                    Text("\(pendingBookings.count)")
                                        .font(.caption.weight(.bold))
                                        .foregroundStyle(.white)
                                        .padding(.horizontal, 7).padding(.vertical, 2)
                                        .background(Color.red, in: Capsule())
                                }
                            }
                            .font(.body.weight(router.selection == item.tab ? .semibold : .regular))
                            .foregroundStyle(router.selection == item.tab ? Theme.accentText : Theme.primaryText)
                            .padding(.horizontal, 12)
                            .frame(minHeight: 44)
                            .background(router.selection == item.tab ? Theme.accentChip : Color.clear, in: RoundedRectangle(cornerRadius: 10))
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("ipad.sidebar.\(item.tab.rawValue)")
                    }

                    if router.selection == .calendar, !calendarViewModel.calendars.isEmpty {
                        Text("내 캘린더")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Theme.secondaryText)
                            .padding(.horizontal, 12)
                            .padding(.top, 20)
                            .padding(.bottom, 4)
                        ForEach(calendarViewModel.calendars) { info in
                            let on = calendarViewModel.isCalendarVisible(info.id)
                            Button { calendarViewModel.toggleCalendarVisibility(info.id) } label: {
                                HStack(spacing: 10) {
                                    RoundedRectangle(cornerRadius: 4)
                                        .fill(on ? (Color(hexString: info.color) ?? Theme.accent) : Color.clear)
                                        .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(Color(hexString: info.color) ?? Theme.accent, lineWidth: 2))
                                        .frame(width: 16, height: 16)
                                        .overlay { if on { Image(systemName: "checkmark").font(.system(size: 9, weight: .bold)).foregroundStyle(.white) } }
                                    Text(info.name).lineLimit(1).foregroundStyle(on ? Theme.primaryText : Theme.secondaryText)
                                    Spacer()
                                }
                                .font(.subheadline)
                                .padding(.horizontal, 12)
                                .frame(minHeight: 40)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("\(info.name) \(on ? "보이기" : "숨김")")
                        }
                    }
                }
                .padding(.horizontal, 8)
            }
        }
        .frame(width: 240)
        .background(Theme.surface.opacity(0.6))
    }

    // MARK: 접은 막대(아이콘만)

    private var rail: some View {
        VStack(spacing: 6) {
            Button { sidebarOpen = true } label: { Image(systemName: "sidebar.left").frame(width: 44, height: 44) }
                .accessibilityLabel("사이드바 펼치기")
                .accessibilityIdentifier("ipad.sidebarToggle")
                .padding(.top, 10)
            ForEach(items) { item in
                Button { select(item.tab) } label: {
                    VStack(spacing: 3) {
                        Image(systemName: item.icon).font(.system(size: 19))
                        Text(item.title).font(.system(size: 10, weight: .medium))
                    }
                    .foregroundStyle(router.selection == item.tab ? Theme.accentText : Theme.primaryText)
                    .frame(width: 60, height: 54)
                    .background(router.selection == item.tab ? Theme.accentChip : Color.clear, in: RoundedRectangle(cornerRadius: 10))
                    .overlay(alignment: .topTrailing) {
                        if item.tab == .bookings, pendingBookings.count > 0 {
                            Circle().fill(.red).frame(width: 8, height: 8).padding(8)
                        }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityLabel(item.title)
                .accessibilityIdentifier("ipad.sidebar.\(item.tab.rawValue)")
            }
            Spacer()
        }
        .frame(width: 72)
        .background(Theme.surface.opacity(0.6))
    }

    private func select(_ tab: MainTabView.Tab) {
        if tab == router.selection { router.reselect(tab) } else { router.selection = tab }
    }
}
