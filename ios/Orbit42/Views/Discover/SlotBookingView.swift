import SwiftUI

/// 타인 슬롯 예약 화면 — 슬롯 정보 + 장소 선택 + 날짜별 예약 가능 시간 + 예약 확인 시트.
struct SlotBookingView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(TabRouter.self) private var router
    @State private var viewModel: SlotBookingViewModel
    /// 예약 확인 시트에 올라간 옵션
    @State private var confirmingOption: BookingOption?
    @State private var reportedPick = false
    @State private var copied = false
    /// 내 예약 링크에서 누른 시간 — '이 시간 예약 안 받기' 확인용
    @State private var blockingOption: BookingOption?

    private let title: String

    init(username: String, slug: String, title: String = "예약") {
        _viewModel = State(initialValue: SlotBookingViewModel(username: username, slug: slug))
        self.title = title
    }

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            content
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $confirmingOption) { option in
            BookingConfirmSheet(viewModel: viewModel, option: option)
                .presentationDetents([.medium])
        }
        .alert(
            "안내",
            isPresented: Binding(
                get: { viewModel.actionMessage != nil },
                set: { if !$0 { viewModel.actionMessage = nil } }
            )
        ) {
            Button("확인", role: .cancel) {}
        } message: {
            Text(viewModel.actionMessage ?? "")
        }
        .confirmationDialog(
            blockingOption.map { "\(viewModel.selectedDayText ?? "") \($0.timeText)" } ?? "",
            isPresented: Binding(
                get: { blockingOption != nil },
                set: { if !$0 { blockingOption = nil } }
            ),
            titleVisibility: .visible,
            presenting: blockingOption
        ) { option in
            if option.closed {
                Button("다시 예약 받기") {
                    Task { await viewModel.setClosed(option, closed: false) }
                }
            } else {
                Button("이 시간 예약 안 받기", role: .destructive) {
                    Task { await viewModel.setClosed(option, closed: true) }
                }
            }
            Button("취소", role: .cancel) {}
        } message: { option in
            Text(option.closed
                 ? "게스트에게 이 시간이 다시 보여요."
                 : "게스트에게는 이 시간이 보이지 않아요. 언제든 다시 열 수 있어요.")
        }
        .task {
            await viewModel.load()
            #if DEBUG
            if let status = ProcessInfo.processInfo.environment["DEMO_BOOKED_STATUS"], viewModel.data != nil {
                viewModel.debugMarkBooked(status)
            }
            #endif
            // 방문 흐름 ② 예약 링크 열람 — 내 링크는 세지 않는다 (개선-32)
            if let slot = viewModel.data?.slot, !slot.isMine { Funnel.slotViewed(slotId: slot.id) }
        }
    }

    // MARK: - 상태별 콘텐츠

    @ViewBuilder
    private var content: some View {
        if let status = viewModel.bookedStatus {
            successView(confirmed: status == "confirmed")
                // 예약이 생겼을 때 앱 알림 권한을 묻는다(호스트가 대화를 남기면 알려 드리려고, 1.8.0)
                .task { await PushNotifications.shared.askIfNeeded() }
        } else if let data = viewModel.data {
            loaded(data)
        } else if viewModel.isLoading {
            VStack(spacing: 12) {
                ProgressView()
                    .tint(Theme.accent)
                Text("예약 링크를 불러오는 중이에요")
                    .font(.footnote)
                    .foregroundStyle(Theme.secondaryText)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if let message = viewModel.errorMessage {
            VStack(spacing: 12) {
                Image(systemName: "wifi.exclamationmark")
                    .font(.system(size: 32, weight: .light))
                    .foregroundStyle(Theme.secondaryText)
                Text(message)
                    .font(.subheadline)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Theme.secondaryText)
                Button {
                    Task { await viewModel.load(force: true) }
                } label: {
                    Text("다시 시도")
                        .font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 20)
                        .padding(.vertical, 10)
                        .background(Theme.surface, in: Capsule())
                }
            }
            .padding(.horizontal, 32)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            Color.clear
        }
    }

    private func loaded(_ data: SlotBookingResponse) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                slotInfo(data.slot)

                if let notice = data.auctionNotice {
                    noteCard(icon: "hammer", text: notice)
                } else {
                    if data.slot.locations.count > 1 {
                        locationPicker(data.slot.locations)
                    }
                    servicesSection(data)
                    paymentNotice(data)
                    optionsSection(data)
                }
            }
            .padding(16)
        }
        .refreshable {
            await viewModel.load(force: true)
        }
    }

    // MARK: - 슬롯 정보

    private func slotInfo(_ slot: BookableSlot) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(slot.title)
                .font(.title3.weight(.semibold))
                .foregroundStyle(Theme.primaryText)

            HStack(spacing: 6) {
                Image(systemName: "person.circle")
                    .font(.footnote)
                Text(slot.hostDisplayName)
                Text("@\(slot.hostUsername)")
                    .foregroundStyle(Theme.accentText)
            }
            .font(.footnote)
            .foregroundStyle(Theme.secondaryText)

            HStack(spacing: 8) {
                infoBadge(icon: "clock", text: slot.durationText)
                infoBadge(
                    icon: slot.priceCents == 0 && !slot.isAuction ? "gift" : "wonsign.circle",
                    text: slot.isAuction ? "경매" : slot.priceText
                )
                if slot.autoApprove {
                    infoBadge(icon: "bolt", text: "바로 확정")
                }
            }

            if let description = slot.description, !description.isEmpty {
                Text(description)
                    .font(.footnote)
                    .foregroundStyle(Theme.secondaryText)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    private func infoBadge(icon: String, text: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: icon)
                .font(.caption2)
            Text(text)
        }
        .font(.caption.weight(.medium))
        .foregroundStyle(Theme.primaryText.opacity(0.85))
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(Theme.fill(0.08), in: Capsule())
    }

    private func noteCard(icon: String, text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon)
                .font(.subheadline)
                .foregroundStyle(Theme.accentText)
            Text(text)
                .font(.footnote)
                .foregroundStyle(Theme.secondaryText)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
    }

    // MARK: - 장소 선택

    private func locationPicker(_ locations: [String]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("장소")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.secondaryText)
            Menu {
                ForEach(locations, id: \.self) { location in
                    Button {
                        Task { await viewModel.selectLocation(location) }
                    } label: {
                        if location == viewModel.selectedLocation {
                            Label(location, systemImage: "checkmark")
                        } else {
                            Text(location)
                        }
                    }
                }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "mappin.and.ellipse")
                        .font(.footnote)
                        .foregroundStyle(Theme.accentText)
                    Text(viewModel.selectedLocation ?? locations[0])
                        .font(.subheadline)
                        .foregroundStyle(Theme.primaryText)
                    Spacer(minLength: 0)
                    if viewModel.isReloadingOptions {
                        ProgressView()
                            .controlSize(.small)
                            .tint(Theme.accent)
                    } else {
                        Image(systemName: "chevron.up.chevron.down")
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 12)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
            }
            .disabled(viewModel.isReloadingOptions)
        }
    }

    // MARK: - 서비스 · 결제 안내

    @ViewBuilder
    private func servicesSection(_ data: SlotBookingResponse) -> some View {
        if let menus = data.menus, !menus.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text("함께 예약할 서비스")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)

                ForEach(menus) { menu in
                    Button {
                        if viewModel.selectedMenuIds.contains(menu.id) {
                            viewModel.selectedMenuIds.remove(menu.id)
                        } else {
                            viewModel.selectedMenuIds.insert(menu.id)
                        }
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: viewModel.selectedMenuIds.contains(menu.id)
                                  ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(viewModel.selectedMenuIds.contains(menu.id)
                                                 ? Theme.accent : Theme.secondaryText)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(menu.name)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(Theme.primaryText)
                                if let description = menu.description, !description.isEmpty {
                                    Text(description)
                                        .font(.caption)
                                        .foregroundStyle(Theme.secondaryText)
                                        .lineLimit(2)
                                        .multilineTextAlignment(.leading)
                                }
                            }
                            Spacer(minLength: 8)
                            Text(menu.priceText)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.accentText)
                        }
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    /// 유료 예약이면 결제 안내 — 앱에는 결제 모듈이 없다.
    @ViewBuilder
    private func paymentNotice(_ data: SlotBookingResponse) -> some View {
        let total = data.slot.priceCents / 100 + viewModel.selectedMenusTotalKrw
        if total > 0 {
            HStack(spacing: 10) {
                Image(systemName: "wonsign.circle")
                    .font(.subheadline)
                    .foregroundStyle(Theme.accentText)
                VStack(alignment: .leading, spacing: 2) {
                    Text("결제는 호스트 안내에 따라")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.primaryText)
                    Text("총 \(DiscoverFormat.priceText(cents: total * 100)) · 현장 또는 계좌이체로 호스트에게 직접 결제해요.")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                }
                Spacer(minLength: 0)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.accent.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
        }
    }

    // MARK: - 예약 가능 시간

    @ViewBuilder
    private func optionsSection(_ data: SlotBookingResponse) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("예약 가능 시간")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)
                Spacer()
                if data.slot.isMine && !data.options.isEmpty {
                    Text("시간을 눌러 닫거나 다시 열 수 있어요")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                }
            }

            if data.options.isEmpty {
                VStack(spacing: 8) {
                    Image(systemName: "calendar.badge.exclamationmark")
                        .font(.system(size: 28, weight: .light))
                        .foregroundStyle(Theme.secondaryText)
                    Text("지금은 예약 가능한 시간이 없어요")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Theme.primaryText)
                    Text(data.slot.isMine ? "오른쪽 위 '편집'에서 시간을 열어 보세요" : "나중에 다시 확인해보세요")
                        .font(.footnote)
                        .foregroundStyle(Theme.secondaryText)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 28)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
            } else {
                BookingMiniCalendar(viewModel: viewModel)

                if let dayText = viewModel.selectedDayText {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(dayText)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Theme.primaryText)
                        LazyVGrid(
                            columns: [GridItem(.adaptive(minimum: 76), spacing: 8)],
                            alignment: .leading,
                            spacing: 8
                        ) {
                            ForEach(viewModel.optionsForSelectedDay) { option in
                                timeChip(option)
                            }
                        }
                    }
                    .padding(.top, 4)
                }
            }
        }
        .opacity(viewModel.isReloadingOptions ? 0.4 : 1)
    }

    private func timeChip(_ option: BookingOption) -> some View {
        Button {
            if viewModel.data?.slot.isMine == true {
                // 내 예약 링크 — 본인은 예약할 수 없으니, 대신 이 시간을 닫거나 다시 연다.
                blockingOption = option
            } else {
                confirmingOption = option
                // 방문 흐름 ③ 시간 고름 — 이 화면에서 처음 고른 한 번만 (개선-32)
                if !reportedPick, let slotId = viewModel.data?.slot.id {
                    reportedPick = true
                    Funnel.timePicked(slotId: slotId)
                }
            }
        } label: {
            VStack(spacing: 2) {
                Text(option.timeText)
                    .font(.subheadline.weight(.semibold))
                    .strikethrough(option.closed)
                    .foregroundStyle(option.closed ? Theme.secondaryText : Theme.primaryText)
                if option.closed {
                    Text("예약 안 받음")
                        .font(.caption2)
                        .foregroundStyle(Theme.secondaryText)
                } else if option.remaining > 1 {
                    Text("\(option.remaining)자리")
                        .font(.caption2)
                        .foregroundStyle(Theme.secondaryText)
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
            .background(option.closed ? Theme.secondaryText.opacity(0.08) : Theme.surface, in: RoundedRectangle(cornerRadius: 10))
            .overlay(
                RoundedRectangle(cornerRadius: 10)
                    .strokeBorder(
                        option.closed ? Theme.secondaryText.opacity(0.3) : Theme.accent.opacity(0.4),
                        style: StrokeStyle(lineWidth: 1, dash: option.closed ? [4, 3] : [])
                    )
            )
        }
        .disabled(viewModel.isReloadingOptions)
    }

    // MARK: - 성공 화면

    private func successView(confirmed: Bool) -> some View {
        let payment = viewModel.bookedPayment
        let title = payment != nil
            ? "입금하시면 예약이 확정돼요"
            : (confirmed ? "예약이 확정됐어요" : "예약 요청을 보냈어요")
        let message = payment != nil
            ? "호스트가 입금을 확인하면 확정 알림을 보내드려요.\n기한이 지나면 예약은 자동으로 취소돼요."
            : (confirmed
                ? "예약 탭 > 내가 한 예약에서 확인할 수 있어요"
                : "호스트가 확인하면 확정돼요\n예약 탭 > 내가 한 예약에서 확인할 수 있어요")
        return ScrollView {
            VStack(spacing: 16) {
                Image(systemName: payment != nil ? "banknote" : (confirmed ? "checkmark.circle.fill" : "clock.badge.checkmark"))
                    .font(.system(size: 56, weight: .light))
                    .foregroundStyle(confirmed && payment == nil ? Color.green : Color.orange)
                Text(title)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Theme.primaryText)
                Text(message)
                    .font(.subheadline)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Theme.secondaryText)

                if let payment {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text("금액").foregroundStyle(Theme.secondaryText)
                            Spacer()
                            Text(PriceFormatter.won(payment.amountCents))
                                .fontWeight(.semibold)
                                .foregroundStyle(Theme.primaryText)
                        }
                        if let due = payment.dueText {
                            HStack {
                                Text("입금 기한").foregroundStyle(Theme.secondaryText)
                                Spacer()
                                Text(due).fontWeight(.semibold).foregroundStyle(.orange)
                            }
                        }
                        Text(payment.instructions)
                            .foregroundStyle(Theme.primaryText)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                            .background(Theme.fill(0.06), in: RoundedRectangle(cornerRadius: 10))
                        Button {
                            UIPasteboard.general.string = payment.instructions
                            copied = true
                        } label: {
                            Label(copied ? "복사했어요" : "입금 안내 복사", systemImage: copied ? "checkmark" : "doc.on.doc")
                                .font(.footnote.weight(.semibold))
                        }
                        .buttonStyle(.borderless)
                    }
                    .font(.subheadline)
                    .padding(14)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
                }

                Button {
                    dismiss()
                } label: {
                    Text("확인")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 40)
                        .padding(.vertical, 12)
                        .background(Theme.accent, in: Capsule())
                }
                .padding(.top, 8)

                // 나도 내 예약 링크 만들기 — 담담하게 한 줄 (1.6.0 ②)
                Button {
                    dismiss()
                    router.openNewBookingLink()
                } label: {
                    Text("나도 이런 예약 링크 만들기")
                        .font(.footnote)
                        .foregroundStyle(Theme.secondaryText)
                        .underline()
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("ownLinkFromBooking")
            }
            .padding(.horizontal, 32)
            .padding(.top, 60)
            .frame(maxWidth: .infinity)
        }
        .navigationBarBackButtonHidden(true)
    }
}

// MARK: - 미니 월 캘린더

/// 옵션이 존재하는 날짜만 선택할 수 있는 미니 월 캘린더.
/// 월 이동은 옵션이 존재하는 달 범위 안에서만 가능하다.
private struct BookingMiniCalendar: View {
    let viewModel: SlotBookingViewModel

    /// 헤더와 격자 모두 설정된 시작 요일을 따른다.
    private var calendar: Calendar { AppSettings.shared.calendar }

    var body: some View {
        VStack(spacing: 8) {
            monthHeader
            weekdayHeader
            monthGrid
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 12)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    // MARK: - 월 헤더

    private var monthHeader: some View {
        HStack {
            Button {
                withAnimation { viewModel.showPreviousMonth() }
            } label: {
                Image(systemName: "chevron.left")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(viewModel.canShowPreviousMonth ? Theme.accentText : Theme.secondaryText.opacity(0.4))
                    .frame(width: 40, height: 40)
            }
            .disabled(!viewModel.canShowPreviousMonth)
            .accessibilityLabel("이전 달")

            Spacer()

            Text(Self.monthTitleFormatter.string(from: viewModel.displayedMonth))
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.primaryText)

            Spacer()

            Button {
                withAnimation { viewModel.showNextMonth() }
            } label: {
                Image(systemName: "chevron.right")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(viewModel.canShowNextMonth ? Theme.accentText : Theme.secondaryText.opacity(0.4))
                    .frame(width: 40, height: 40)
            }
            .disabled(!viewModel.canShowNextMonth)
            .accessibilityLabel("다음 달")
        }
        .padding(.horizontal, 4)
    }

    // MARK: - 요일 헤더 (시작 요일은 설정을 따름)

    private var weekdayHeader: some View {
        let settings = AppSettings.shared
        return HStack(spacing: 0) {
            ForEach(Array(settings.weekdaySymbols.enumerated()), id: \.offset) { index, symbol in
                Text(symbol)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(weekdayColor(weekday: settings.weekdayIndex(atColumn: index)))
                    .frame(maxWidth: .infinity)
            }
        }
        .padding(.horizontal, 4)
    }

    /// weekday: 0=일 … 6=토
    private func weekdayColor(weekday: Int) -> Color {
        switch weekday {
        case 0: return Color(red: 0.94, green: 0.45, blue: 0.45)   // 일
        case 6: return Color(red: 0.45, green: 0.62, blue: 0.94)   // 토
        default: return Theme.secondaryText
        }
    }

    // MARK: - 월 그리드

    private var monthGrid: some View {
        let availableDays = viewModel.availableDays
        let selectedDay = viewModel.selectedDay
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 2) {
            ForEach(Array(monthDays.enumerated()), id: \.offset) { _, day in
                if let day {
                    dayCell(
                        day,
                        isAvailable: availableDays.contains(day),
                        isSelected: selectedDay.map { calendar.isDate(day, inSameDayAs: $0) } ?? false
                    )
                } else {
                    Color.clear.frame(height: 40)
                }
            }
        }
        .padding(.horizontal, 4)
    }

    private func dayCell(_ day: Date, isAvailable: Bool, isSelected: Bool) -> some View {
        Button {
            viewModel.selectDay(day)
        } label: {
            VStack(spacing: 2) {
                Text("\(calendar.component(.day, from: day))")
                    .font(.callout.weight(isSelected ? .semibold : .regular))
                    .foregroundStyle(isAvailable ? Theme.primaryText : Theme.secondaryText.opacity(0.45))
                    .frame(width: 32, height: 32)
                    .background {
                        if isSelected {
                            Circle().fill(Theme.accent)
                        }
                    }

                Circle()
                    .fill(isAvailable && !isSelected ? Theme.accent : .clear)
                    .frame(width: 4.5, height: 4.5)
            }
            .frame(maxWidth: .infinity)
            .frame(height: 40)
        }
        .buttonStyle(.plain)
        .disabled(!isAvailable)
    }

    /// 표시 중인 달의 셀 배열 — 앞뒤를 nil 로 패딩해 7의 배수를 맞춘다.
    private var monthDays: [Date?] {
        let first = viewModel.displayedMonth
        guard let range = calendar.range(of: .day, in: .month, for: first) else { return [] }
        let leading = calendar.leadingBlankDays(forMonthContaining: first)
        var days: [Date?] = Array(repeating: nil, count: leading)
        for offset in 0..<range.count {
            days.append(calendar.date(byAdding: .day, value: offset, to: first))
        }
        while days.count % 7 != 0 { days.append(nil) }
        return days
    }

    /// "2026년 7월"
    private static let monthTitleFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "ko_KR")
        formatter.dateFormat = "yyyy년 M월"
        formatter.timeZone = .current
        return formatter
    }()
}

// MARK: - 예약 확인 시트

/// 선택한 시간 + 메시지(선택) + "예약하기".
private struct BookingConfirmSheet: View {
    @Environment(\.dismiss) private var dismiss

    let viewModel: SlotBookingViewModel
    let option: BookingOption

    @State private var message = ""
    /// 예약 실패 안내 — 시트 위에서는 부모의 alert 가 뜨지 못하므로 인라인으로 보여준다.
    @State private var errorText: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        if let slot = viewModel.data?.slot {
                            Text(slot.title)
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Theme.primaryText)
                        }
                        Label(
                            DiscoverFormat.dateTime.string(from: option.startAt),
                            systemImage: "calendar"
                        )
                        .font(.footnote)
                        .foregroundStyle(Theme.accentText)
                        if let location = viewModel.selectedLocation {
                            Label(location, systemImage: "mappin.and.ellipse")
                                .font(.footnote)
                                .foregroundStyle(Theme.secondaryText)
                        }
                    }
                    .padding(.vertical, 4)
                }
                .listRowBackground(Theme.surface)

                Section {
                    TextField("메시지 (선택)", text: $message, axis: .vertical)
                        .lineLimit(3...6)
                        .foregroundStyle(Theme.primaryText)
                } footer: {
                    Text("호스트에게 전할 말을 남길 수 있어요")
                        .foregroundStyle(Theme.secondaryText)
                }
                .listRowBackground(Theme.surface)

                if let errorText {
                    Section {
                        Text(errorText)
                            .font(.footnote)
                            .foregroundStyle(.red)
                    }
                    .listRowBackground(Theme.surface)
                }

                Section {
                    Button {
                        book()
                    } label: {
                        if viewModel.isBooking {
                            ProgressView()
                                .tint(Theme.accent)
                                .frame(maxWidth: .infinity)
                        } else {
                            Text("예약하기")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.accentText)
                                .frame(maxWidth: .infinity)
                        }
                    }
                    .disabled(viewModel.isBooking)
                }
                .listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("예약 확인")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("취소") { dismiss() }
                        .disabled(viewModel.isBooking)
                }
            }
            .interactiveDismissDisabled(viewModel.isBooking)
        }
    }

    private func book() {
        errorText = nil
        Task {
            if await viewModel.book(option: option, message: message) {
                dismiss()
            } else {
                errorText = viewModel.actionMessage ?? "예약하지 못했어요. 네트워크를 확인해 주세요."
                viewModel.actionMessage = nil
            }
        }
    }
}

#Preview {
    NavigationStack {
        SlotBookingView(username: "leo", slug: "coffee")
    }
    .tint(Theme.accent)
}
