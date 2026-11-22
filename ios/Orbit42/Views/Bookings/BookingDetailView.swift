import SwiftUI

/// 예약을 보는 입장 — 받은 예약(host) / 내가 한 예약(guest).
enum BookingRole {
    case host
    case guest
}

/// `navigationDestination(item:)` 로 상세를 push 하기 위한 대상.
struct BookingDetailTarget: Identifiable, Hashable {
    let id: String
    let role: BookingRole
}

/// 예약 상세 — 목록(받은 예약/내가 한 예약) 카드를 탭하면 push 된다.
/// 목록 뷰모델을 그대로 들고 id 로 매번 다시 찾아 표시하므로,
/// 여기서 수락/거절/취소하면 목록 새로고침 결과가 이 화면에도 바로 반영된다.
struct BookingDetailView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(AuthViewModel.self) private var auth

    let viewModel: BookingsViewModel
    let bookingId: String
    /// 이 예약을 어느 쪽 입장에서 보는지 (받은 예약 / 내가 한 예약)
    let role: BookingRole

    @State private var showingCancelConfirm = false
    @State private var showingReschedule = false
    @State private var copiedToast: String?
    @State private var showingArchiveConfirm = false
    @State private var showingDeleteConfirm = false
    /// 예약 대화 화면 (1.8.0)
    @State private var showingChat = false
    @Environment(TabRouter.self) private var router

    private var hostBooking: HostBooking? {
        guard role == .host else { return nil }
        return viewModel.data?.host.first { $0.id == bookingId }
            ?? viewModel.archived?.host.first { $0.id == bookingId }
    }

    private var guestBooking: GuestBooking? {
        guard role == .guest else { return nil }
        return viewModel.data?.guest.first { $0.id == bookingId }
            ?? viewModel.archived?.guest.first { $0.id == bookingId }
    }

    private var isActing: Bool { viewModel.actingIds.contains(bookingId) }

    /// 보관함에 든 예약인지 (지금 목록이 아니라 보관함에서 찾은 경우)
    private var isArchived: Bool {
        let inArchive = role == .host
            ? viewModel.archived?.host.contains { $0.id == bookingId }
            : viewModel.archived?.guest.contains { $0.id == bookingId }
        return inArchive == true
    }

    /// 끝난 예약(지난 시간·취소·완료)만 보관·삭제할 수 있다 — 서버 규칙과 같다.
    private func isFinished(_ detail: Detail) -> Bool {
        detail.status == .canceled || detail.status == .completed || detail.end < Date()
    }

    /// 목록이 로드된 상태에서 이 예약이 사라졌으면 false.
    private var stillExists: Bool { viewModel.data == nil || detail != nil }

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            if let detail {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        summaryCard(detail)
                        if let proposal = detail.reschedule {
                            rescheduleBanner(proposal, detail: detail)
                        }
                        if let payment = detail.payment {
                            paymentCard(payment, detail: detail)
                        }
                        counterpartCard(detail)
                        if !BrowseMode.shared.active {
                            chatCard(detail)
                        }
                        if role == .host, let email = detail.guestEmail, !email.isEmpty {
                            contactCard(email: email)
                        }
                        if let location = detail.location, !location.isEmpty {
                            infoCard(title: "장소", icon: "mappin.and.ellipse") {
                                Text(location)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.primaryText)
                            }
                        }
                        if !detail.menus.isEmpty {
                            menusCard(detail.menus)
                        }
                        if let message = detail.message, !message.isEmpty {
                            infoCard(title: "메모", icon: "text.bubble") {
                                Text(message)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.primaryText)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }
                        slotLink(detail)
                        actions(detail)
                    }
                    .padding(16)
                    .readableWidth()
                }
                .refreshable { await viewModel.load(force: true) }
            } else {
                // 목록에서 사라진 예약(삭제 등) — 잠깐 비었다가 닫힌다.
                ProgressView().tint(Theme.accent)
            }
        }
        .navigationTitle("예약 상세")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(isPresented: $showingChat) {
            BookingChatView(bookingId: bookingId, otherName: detail?.counterpartName ?? "상대")
        }
        .task {
            // 알림(?chat=)에서 들어오면 대화까지 바로 연다
            if router.bookingChatRequest == bookingId {
                router.bookingChatRequest = nil
                showingChat = true
            }
        }
        // 밀기·꾹 누르기로만 되던 보관·삭제를 보이는 곳에도 (개선-26)
        .toolbar {
            if let detail, isFinished(detail) {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        if isArchived {
                            Button {
                                Task { await viewModel.unarchive([bookingId]) }
                            } label: {
                                Label("보관함에서 되돌리기", systemImage: "arrow.uturn.backward")
                            }
                        } else {
                            Button {
                                showingArchiveConfirm = true
                            } label: {
                                Label("보관", systemImage: "archivebox")
                            }
                        }
                        Button(role: .destructive) {
                            showingDeleteConfirm = true
                        } label: {
                            Label("삭제", systemImage: "trash")
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .disabled(isActing)
                    .accessibilityLabel("더 보기")
                    .accessibilityIdentifier("bookingDetailMore")
                }
            }
        }
        .confirmationDialog("이 예약을 보관할까요?", isPresented: $showingArchiveConfirm, titleVisibility: .visible) {
            Button("보관") {
                Task { await viewModel.archive([bookingId]) }
            }
            Button("돌아가기", role: .cancel) {}
        } message: {
            Text("보관함에서 언제든 다시 꺼낼 수 있어요.")
        }
        .confirmationDialog("이 예약을 목록에서 삭제할까요?", isPresented: $showingDeleteConfirm, titleVisibility: .visible) {
            Button("삭제", role: .destructive) {
                Task { await viewModel.deleteBookings([bookingId]) }
            }
            Button("돌아가기", role: .cancel) {}
        } message: {
            Text("내 목록에서만 사라지고 상대방의 기록은 유지돼요.")
        }
        .confirmationDialog(
            "이 예약을 취소할까요?",
            isPresented: $showingCancelConfirm,
            titleVisibility: .visible
        ) {
            Button("예약 취소", role: .destructive) {
                Task { await viewModel.act(.cancelMine, on: bookingId) }
            }
            Button("돌아가기", role: .cancel) {}
        } message: {
            Text(detail.map { "\($0.title) · \($0.dayText) \($0.timeRangeText)" } ?? "")
        }
        .sheet(isPresented: $showingReschedule) {
            if let detail {
                RescheduleSheet(
                    viewModel: viewModel,
                    bookingId: bookingId,
                    role: role,
                    currentStart: detail.start,
                    hostUsername: detail.slotUsername,
                    slotSlug: detail.slotSlug
                )
            }
        }
        // 삭제 등으로 목록에서 빠지면 상세도 닫는다.
        .onChange(of: stillExists) { _, exists in
            if !exists { dismiss() }
        }
    }

    // MARK: - 카드

    private func summaryCard(_ detail: Detail) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 8) {
                Text(detail.title)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Theme.primaryText)
                Spacer(minLength: 0)
                Text(detail.statusText)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(detail.statusColor)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(detail.statusColor.opacity(0.15), in: Capsule())
            }

            Divider().overlay(Theme.fill(0.08))

            HStack(spacing: 8) {
                Image(systemName: "calendar")
                    .font(.footnote)
                    .foregroundStyle(Theme.secondaryText)
                Text(detail.dayText)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Theme.primaryText)
            }
            HStack(spacing: 8) {
                Image(systemName: "clock")
                    .font(.footnote)
                    .foregroundStyle(Theme.secondaryText)
                Text(detail.timeRangeText)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Theme.primaryText)
                Text(detail.durationText)
                    .font(.caption)
                    .foregroundStyle(Theme.secondaryText)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
    }

    /// 대기 중인 시간 변경 제안 — 내가 보낸 것이면 대기 안내, 받은 것이면 수락/거절.
    private func rescheduleBanner(
        _ proposal: BookingReschedule,
        detail: Detail
    ) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(
                proposal.byMe
                    ? "변경 제안을 보냈어요"
                    : (role == .host ? "게스트가 시간 변경을 제안했어요" : "호스트가 시간 변경을 제안했어요"),
                systemImage: "clock.arrow.circlepath"
            )
            .font(.caption.weight(.semibold))
            .foregroundStyle(Theme.accentText)

            HStack(spacing: 8) {
                Text(BookingDateFormatter.dateTime.string(from: detail.start))
                    .font(.footnote)
                    .foregroundStyle(Theme.secondaryText)
                    .strikethrough()
                Image(systemName: "arrow.right")
                    .font(.caption2)
                    .foregroundStyle(Theme.secondaryText)
                Text(proposal.whenText)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.primaryText)
            }

            if let note = proposal.note, !note.isEmpty {
                Text(note)
                    .font(.footnote)
                    .foregroundStyle(Theme.secondaryText)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            if proposal.byMe {
                Text(role == .host
                     ? "게스트가 수락하시면 예약과 캘린더가 함께 옮겨져요."
                     : "호스트가 수락하시면 예약과 캘린더가 함께 옮겨져요.")
                    .font(.caption)
                    .foregroundStyle(Theme.secondaryText)
                actionButton("제안 취소", prominent: false) {
                    Task {
                        await viewModel.respondToReschedule(
                            bookingId: bookingId, action: .withdraw
                        )
                    }
                }
            } else {
                HStack(spacing: 8) {
                    actionButton("수락", prominent: true) {
                        Task {
                            await viewModel.respondToReschedule(
                                bookingId: bookingId, action: .accept
                            )
                        }
                    }
                    actionButton("거절", prominent: false) {
                        Task {
                            await viewModel.respondToReschedule(
                                bookingId: bookingId, action: .decline
                            )
                        }
                    }
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.accent.opacity(0.1), in: RoundedRectangle(cornerRadius: 14))
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .strokeBorder(Theme.accent.opacity(0.35), lineWidth: 1)
        )
    }

    /// 예약 대화 칸 — 누르면 대화 화면, 안 읽은 메시지 수 표시 (1.8.0)
    private func chatCard(_ detail: Detail) -> some View {
        let unread = BookingChatUnread.shared.count(for: bookingId)
        return Button {
            showingChat = true
        } label: {
            HStack(spacing: 10) {
                Image(systemName: "bubble.left.and.bubble.right")
                    .font(.title3)
                    .foregroundStyle(Theme.accent)
                VStack(alignment: .leading, spacing: 2) {
                    Text("대화")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Theme.primaryText)
                    Text(role == .host ? "장소·준비물을 \(detail.counterpartName)님에게 알려 주세요" : "호스트에게 궁금한 점을 물어보세요")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                if unread > 0 {
                    Text("\(unread)")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 7).padding(.vertical, 2)
                        .background(.red, in: Capsule())
                        .accessibilityLabel("안 읽은 메시지 \(unread)개")
                }
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)
            }
            .padding(14)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("bookingChatCard")
    }

    @ViewBuilder
    private func counterpartCard(_ detail: Detail) -> some View {
        let content = HStack(spacing: 10) {
            Image(systemName: "person.crop.circle")
                .font(.title3)
                .foregroundStyle(Theme.accent)
            VStack(alignment: .leading, spacing: 2) {
                Text(detail.counterpartLabel)
                    .font(.caption)
                    .foregroundStyle(Theme.secondaryText)
                Text(detail.counterpartName)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Theme.primaryText)
            }
            Spacer(minLength: 0)
            if detail.counterpartUsername != nil {
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))

        if let username = detail.counterpartUsername {
            NavigationLink { PersonProfileView(username: username) } label: { content }
                .buttonStyle(.plain)
        } else {
            content
        }
    }

    /// 계좌이체 — 호스트는 입금 대기/확인 상태를, 게스트는 금액·기한·입금 안내를 본다.
    private func paymentCard(_ payment: BookingPayment, detail: Detail) -> some View {
        infoCard(title: payment.isPaid ? "입금 확인됨" : "입금 대기", icon: payment.isPaid ? "checkmark.seal" : "banknote") {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("금액")
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                    Spacer()
                    Text(PriceFormatter.won(detail.priceCents))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.primaryText)
                }
                if payment.isAwaiting, let due = payment.dueText {
                    HStack {
                        Text("입금 기한")
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                        Spacer()
                        Text(due)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.orange)
                    }
                }
                if payment.isAwaiting {
                    if role == .guest, let instructions = payment.instructions, !instructions.isEmpty {
                        Text(instructions)
                            .font(.subheadline)
                            .foregroundStyle(Theme.primaryText)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                            .background(Theme.fill(0.06), in: RoundedRectangle(cornerRadius: 10))
                        Button {
                            UIPasteboard.general.string = instructions
                            copiedToast = "입금 안내를 복사했어요"
                        } label: {
                            Label("입금 안내 복사", systemImage: "doc.on.doc")
                                .font(.footnote.weight(.semibold))
                        }
                        .buttonStyle(.borderless)
                        Text("호스트가 입금을 확인하면 예약이 확정돼요. 기한이 지나면 자동으로 취소돼요.")
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                    } else if role == .host {
                        Text("입금을 확인했다면 아래 \"입금 확인하고 확정\"을 눌러주세요. 기한까지 확인되지 않으면 자동으로 취소되고 시간이 다시 열려요.")
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                    }
                }
            }
        }
        .alert(copiedToast ?? "", isPresented: Binding(get: { copiedToast != nil }, set: { if !$0 { copiedToast = nil } })) {
            Button("확인", role: .cancel) {}
        }
    }

    /// 회원이 아닌 게스트에게 연락 — 메일 또는 주소 복사.
    private func contactCard(email: String) -> some View {
        infoCard(title: "게스트 연락처", icon: "envelope") {
            HStack(spacing: 8) {
                Text(email)
                    .font(.subheadline)
                    .foregroundStyle(Theme.primaryText)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .textSelection(.enabled)
                Spacer(minLength: 8)
                if let url = URL(string: "mailto:\(email)") {
                    Link(destination: url) {
                        Label("메일", systemImage: "paperplane")
                            .font(.footnote.weight(.semibold))
                    }
                }
                Button {
                    UIPasteboard.general.string = email
                    copiedToast = "이메일 주소를 복사했어요"
                } label: {
                    Image(systemName: "doc.on.doc")
                        .font(.footnote)
                }
                .buttonStyle(.borderless)
                .accessibilityLabel("이메일 복사")
            }
        }
    }

    private func menusCard(_ menus: [BookingMenu]) -> some View {
        infoCard(title: "선택한 메뉴", icon: "fork.knife") {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(menus.enumerated()), id: \.offset) { _, menu in
                    HStack {
                        Text(menu.name)
                            .font(.subheadline)
                            .foregroundStyle(Theme.primaryText)
                        Spacer(minLength: 8)
                        Text(DiscoverFormat.priceText(cents: menu.priceCents))
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                    }
                }
                if menus.count > 1 {
                    Divider().overlay(Theme.fill(0.08))
                    HStack {
                        Text("합계")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Theme.primaryText)
                        Spacer()
                        Text(DiscoverFormat.priceText(
                            cents: menus.reduce(0) { $0 + $1.priceCents }
                        ))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.accentText)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func slotLink(_ detail: Detail) -> some View {
        if let username = detail.slotUsername, let slug = detail.slotSlug {
            NavigationLink {
                SlotBookingView(username: username, slug: slug)
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "clock.badge.checkmark")
                        .font(.footnote)
                    Text("예약 링크 보기")
                        .font(.subheadline.weight(.medium))
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Theme.secondaryText)
                }
                .foregroundStyle(Theme.accentText)
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
            }
            .buttonStyle(.plain)
        }
    }

    private func infoCard<Content: View>(
        title: String,
        icon: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(title, systemImage: icon)
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.secondaryText)
            content()
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
    }

    // MARK: - 액션

    /// 시간 변경을 걸 수 있는 예약인지 — 아직 안 지났고 진행 중인 것만.
    private func canReschedule(_ detail: Detail) -> Bool {
        (detail.status == .pending || detail.status == .confirmed)
            && detail.start > Date()
    }

    @ViewBuilder
    private func actions(_ detail: Detail) -> some View {
        VStack(spacing: 8) {
            if canReschedule(detail) {
                // 이미 대기 중인 제안이 있으면 새 제안이 그걸 덮어쓴다.
                let hasProposal = detail.reschedule != nil
                actionButton(
                    hasProposal
                        ? "다른 시간 제안"
                        : (role == .host ? "시간 변경 제안" : "시간 변경"),
                    prominent: false,
                    tint: Theme.accent
                ) {
                    showingReschedule = true
                }
            }
            if role == .host {
                // 끝 시각이 지난 예약은 취소·거절하지 않는다 — 보관·삭제는 오른쪽 위 ⋯ (개선-31)
                if detail.status == .pending, detail.end > Date() {
                    HStack(spacing: 8) {
                        actionButton(detail.payment?.isAwaiting == true ? "입금 확인하고 확정" : "수락", prominent: true) {
                            Task { await viewModel.act(.confirm, on: bookingId) }
                        }
                        actionButton("거절", prominent: false) {
                            Task { await viewModel.act(.cancel, on: bookingId) }
                        }
                    }
                } else if detail.status == .confirmed, detail.end < Date() {
                    actionButton("완료 처리", prominent: true) {
                        Task { await viewModel.act(.complete, on: bookingId) }
                    }
                } else if detail.status == .confirmed {
                    actionButton("예약 취소", prominent: false) {
                        Task { await viewModel.act(.cancel, on: bookingId) }
                    }
                }
            } else if detail.status == .pending || detail.status == .confirmed, detail.end > Date() {
                actionButton("예약 취소", prominent: false) {
                    showingCancelConfirm = true
                }
            }
        }
        .padding(.top, 2)
    }

    /// - Parameter tint: 보조 버튼의 글자색. 기본은 파괴적 동작(취소/거절)을 뜻하는 빨강.
    private func actionButton(
        _ title: String,
        prominent: Bool,
        tint: Color? = nil,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(prominent ? Color.white : (tint ?? Color.red.opacity(0.9)))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
                .background(
                    prominent ? AnyShapeStyle(Theme.accent) : AnyShapeStyle(Theme.fill(0.08)),
                    in: Capsule()
                )
        }
        .buttonStyle(.plain)
        .disabled(isActing)
        .opacity(isActing ? 0.5 : 1)
    }

    // MARK: - 표시 모델 (host/guest 공통)

    private struct Detail {
        let title: String
        let status: BookingStatus?
        let statusText: String
        let statusColor: Color
        let start: Date
        let end: Date
        let counterpartLabel: String
        let counterpartName: String
        let counterpartUsername: String?
        let location: String?
        let message: String?
        let menus: [BookingMenu]
        let slotUsername: String?
        let slotSlug: String?
        let reschedule: BookingReschedule?
        let payment: BookingPayment?
        let priceCents: Int
        let guestEmail: String?

        var dayText: String { DiscoverFormat.dayHeader.string(from: start) }

        var timeRangeText: String {
            let from = BookingDateFormatter.time.string(from: start)
            let to = BookingDateFormatter.time.string(from: end)
            return "\(from) – \(to)"
        }

        var durationText: String {
            let minutes = max(0, Int(end.timeIntervalSince(start) / 60))
            if minutes >= 60 {
                let hours = minutes / 60
                let rest = minutes % 60
                return rest == 0 ? "(\(hours)시간)" : "(\(hours)시간 \(rest)분)"
            }
            return "(\(minutes)분)"
        }
    }

    private var detail: Detail? {
        if let booking = hostBooking {
            return Detail(
                title: booking.slotTitle,
                status: booking.status,
                statusText: booking.badgeText,
                statusColor: booking.badgeColor,
                start: booking.scheduledAt,
                end: booking.scheduledEndAt,
                counterpartLabel: "게스트",
                counterpartName: booking.guestName,
                counterpartUsername: booking.guestUsername,
                location: booking.locationDetail,
                message: booking.message,
                menus: booking.menus,
                // 받은 예약의 슬롯은 내 슬롯이다.
                slotUsername: auth.user?.username,
                slotSlug: booking.slotSlug,
                reschedule: booking.reschedule,
                payment: booking.payment,
                priceCents: booking.priceCents,
                guestEmail: booking.guestEmail
            )
        }
        if let booking = guestBooking {
            return Detail(
                title: booking.slotTitle,
                status: booking.status,
                statusText: booking.badgeText,
                statusColor: booking.badgeColor,
                start: booking.scheduledAt,
                end: booking.scheduledEndAt,
                counterpartLabel: "호스트",
                counterpartName: booking.hostName,
                counterpartUsername: booking.hostUsername,
                location: booking.locationDetail,
                message: booking.message,
                menus: booking.menus,
                slotUsername: booking.hostUsername,
                slotSlug: booking.slotSlug,
                reschedule: booking.reschedule,
                payment: booking.payment,
                priceCents: booking.priceCents,
                guestEmail: nil
            )
        }
        return nil
    }
}
