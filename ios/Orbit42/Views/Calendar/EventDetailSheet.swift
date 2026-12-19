import MapKit
import PhotosUI
import SwiftUI
import UIKit

/// 자산 분류 선택지 — 서버 버킷 키와 라벨/색 (자산 탭 팔레트와 동일, 하드코딩).
private enum AssetBucketChoice: String, CaseIterable, Identifiable {
    case earn, invest, spend, life

    var id: String { rawValue }

    var label: String {
        switch self {
        case .earn: return "수입"
        case .invest: return "투자"
        case .spend: return "소비"
        case .life: return "생활"
        }
    }

    var color: Color {
        switch self {
        case .earn: return Color(hexString: "#6366f1") ?? Theme.accent
        case .invest: return Color(hexString: "#22c55e") ?? Theme.accent
        case .spend: return Color(hexString: "#f59e0b") ?? Theme.accent
        case .life: return Color(hexString: "#64748b") ?? Theme.accent
        }
    }
}

/// 이벤트 상세 시트 — 수정/삭제 진입점 + 이벤트 단위 자산 분류.
/// 상단 왼쪽 X = 닫기, 오른쪽 펜 = 수정, '…' = 보관·삭제.
/// 수정: EditEventSheet(PATCH), 삭제: confirmationDialog → DELETE,
/// 자산 분류: PUT /api/v1/time-asset/event-bucket (선택 즉시 저장).
struct EventDetailSheet: View {
    @Environment(\.dismiss) private var systemDismiss
    /// 넓은 아이패드 패널(1.12.0) — '지난 만남' 한 줄. 아이폰에서는 쓰지 않는다
    @Environment(\.wideIPad) private var wideIPad
    @Environment(\.bookingCounterpart) private var bookingCounterpart
    @Environment(PeopleStore.self) private var peopleStore: PeopleStore?
    @State private var lastMeeting = LastMeetingModel()
    /// 아이패드 오른쪽 패널 안에서 열 때 — 닫기·삭제 뒤 패널을 비운다(시트가 아니라 dismiss 가 아무 일도 안 하므로)
    var onClose: (() -> Void)? = nil
    /// 아이패드 패널(1.12.0) — 연필을 누르면 시트 대신 패널 안에서 수정 화면으로
    var onEdit: (() -> Void)? = nil
    private func dismiss() { if let onClose { onClose() } else { systemDismiss() } }
    @Environment(TabRouter.self) private var router

    let viewModel: CalendarViewModel
    let event: CalendarEvent

    @State private var showingEdit = false
    @State private var showingDeleteConfirm = false
    @State private var isDeleting = false
    /// 썸네일 X 로 지우기 전에 한 번 묻는다 (개선-26)
    @State private var photoToDelete: String?
    @State private var errorMessage: String?

    /// 현재 표시 중인 자산 분류 (nil = 기본, 캘린더 용도 따름)
    @State private var selectedBucket: String?
    @State private var isSavingBucket = false
    @State private var bucketErrorMessage: String?

    /// 중요도 즉시 저장 중 (표시는 viewModel.current 가 낙관적으로 바꾸고 실패하면 되돌린다)
    @State private var isSavingImportance = false
    @State private var importanceErrorMessage: String?

    /// 일정별 실제 수익 기록 (nil = 자동 계산)
    @State private var earningKrw: Int?
    @State private var isSavingEarning = false
    @State private var showingEarningInput = false
    @State private var earningInputText = ""
    @State private var earningErrorMessage: String?

    /// '기록 더하기'를 눌러 펼침 (개선-36)
    @State private var showExtraRecords = false

    /// 시간 로그 (사진 + 공개 범위)
    @State private var post: EventPost?
    @State private var didLoadPost = false
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var isUploadingPhotos = false
    @State private var isSavingPostVisibility = false
    @State private var postErrorMessage: String?

    /// 참석자 (태그/초대)
    @State private var participants: [EventParticipant]?
    @State private var showingAddParticipant = false
    @State private var participantErrorMessage: String?
    /// 구글 일정의 참석자 — 여기서 추가하면 구글이 돌려준 목록으로 바로 바뀐다
    @State private var googleAttendees: [GoogleAttendee]
    /// 초대받은 일정의 응답 진행 상태
    @State private var isResponding = false

    /// 완료 체크(투두) — 시트가 든 event 는 스냅샷이므로 표시는 이 상태로 한다.
    @State private var isCompleted: Bool
    /// 보관 — 원본은 그대로 두고 표시만 바꾼다 (완료와 함께 켜지지 않는다)
    @State private var isArchived: Bool
    @State private var isSavingArchive = false
    @State private var isSavingCompletion = false
    /// 완료 후 별점 (1.5.0 A, 나만 본다)
    @State private var rating: Int?
    /// 다시 알림 (1.5.0 B)
    @State private var remindAt: Date?
    @State private var showingRemindPicker = false
    @State private var remindErrorMessage: String?
    @State private var completionErrorMessage: String?
    /// 후속·할 일 (1.9.0)
    @State private var showingFollowUpEvent = false
    @State private var showingAfterCompletion = false
    @State private var showingMemoTodo = false

    /// 완료 체크 초록 — 웹과 동일한 #22c55e
    private static let completedGreen = Color(hexString: "#22c55e") ?? .green

    init(viewModel: CalendarViewModel, event: CalendarEvent, onClose: (() -> Void)? = nil, onEdit: (() -> Void)? = nil) {
        self.viewModel = viewModel
        self.event = event
        self.onClose = onClose
        self.onEdit = onEdit
        _selectedBucket = State(initialValue: event.bucketOverride)
        _earningKrw = State(initialValue: event.earningKrw)
        _isCompleted = State(initialValue: event.completed)
        _isArchived = State(initialValue: viewModel.isArchived(event))
        _rating = State(initialValue: viewModel.current(event).rating)
        _remindAt = State(initialValue: viewModel.current(event).remindAt)
        _googleAttendees = State(initialValue: event.attendees)
    }

    /// 보기 전용으로 공유받은 캘린더의 일정은 수정·삭제를 숨긴다 (보관은 내 표시라 남긴다)
    private var calendarWritable: Bool {
        calendarInfo?.canEdit ?? true
    }

    /// 펜(수정) — 예약 일정은 예약에서 바꾸고, 남이 주최한 구글 일정은 구글이 수정을 막는다.
    private var canEdit: Bool {
        calendarWritable && !event.isBooking && !isGuestOfGoogleEvent
    }

    /// 삭제 — 예약 일정은 예약 취소로. 남이 주최한 구글 일정은 내 캘린더에서 빼는 동작이라 그대로 둔다.
    private var canDelete: Bool {
        calendarWritable && !event.isBooking
    }

    private var isGuestOfGoogleEvent: Bool {
        !event.canModifyGoogle
    }

    /// 예약 일정이면 그 예약 상세로 가는 길 — 내 예약 목록에 있는 것만
    private var bookingLink: (id: String, role: BookingRole)? {
        guard let id = event.bookingId, let raw = event.bookingRole else { return nil }
        return (id, raw == "host" ? .host : .guest)
    }

    private func openBooking() {
        guard let link = bookingLink else { return }
        dismiss()
        router.openBooking(id: link.id, role: link.role)
    }

    /// 구글 일정은 주최자만 참석자를 추가할 수 있다 (구글 이벤트에 attendee 로 들어가 초대 메일이 간다).
    private var canAddParticipants: Bool {
        !event.isGoogle || event.isOrganizer
    }

    private var calendar: Calendar { CalendarViewModel.calendar }

    private var calendarInfo: CalendarInfo? {
        guard let calendarId = event.calendarId else { return nil }
        return viewModel.calendars.first { $0.id == calendarId }
    }

    /// 이미 적어 둔 분류·수익·사진이 있으면 접지 않는다
    private var hasExtraRecords: Bool {
        selectedBucket != nil || earningKrw != nil || (post?.imageUrls.isEmpty == false)
    }

    var body: some View {
        NavigationStack {
            List {
                if event.isInvite {
                    inviteSections
                } else {
                Section {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(event.title)
                                .font(.title3.weight(.semibold))
                                .foregroundStyle(Theme.primaryText)
                                .strikethrough(isCompleted)
                            if isCompleted {
                                Image(systemName: "checkmark.circle.fill")
                                    .font(.subheadline)
                                    .foregroundStyle(Self.completedGreen)
                                    .accessibilityLabel("완료됨")
                            }
                            if isArchived {
                                ArchivedTag()
                            }
                            if event.isGoogle {
                                Text("Google")
                                    .font(.caption2.weight(.medium))
                                    .foregroundStyle(Theme.secondaryText)
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Theme.fill(0.08), in: Capsule())
                            }
                        }

                        Label {
                            Text(dateTimeText)
                                .font(.subheadline)
                                .foregroundStyle(Theme.secondaryText)
                        } icon: {
                            Image(systemName: "clock")
                                .font(.subheadline)
                                .foregroundStyle(Theme.secondaryText)
                        }

                        if event.isRecurring {
                            RepeatSummaryLabel(event: event, viewModel: viewModel)
                        }

                        if let calendarInfo {
                            Label {
                                Text(calendarInfo.name)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.secondaryText)
                            } icon: {
                                Circle()
                                    .fill(calendarInfo.displayColor)
                                    .frame(width: 10, height: 10)
                            }
                        }

                        if let location = event.location, !location.isEmpty {
                            Label {
                                Text(location)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.secondaryText)
                            } icon: {
                                Image(systemName: "mappin.and.ellipse")
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.secondaryText)
                            }
                        }

                        if let travel = event.travelMin, travel > 0 {
                            Label {
                                Text("이동 시간 \(TravelTime.text(travel))")
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.secondaryText)
                            } icon: {
                                Image(systemName: "car")
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.secondaryText)
                            }
                        }
                    }
                    .padding(.vertical, 4)
                }
                .listRowBackground(Theme.surface)

                // 다시 알림을 걸어 둔 일정 — 위쪽에 한 줄 + 취소
                if let remindAt, remindAt > Date() {
                    Section {
                        HStack {
                            Label("\(RemindLater.label(remindAt)) 다시 알림", systemImage: "bell.badge")
                                .font(.subheadline)
                                .foregroundStyle(Theme.primaryText)
                            Spacer()
                            Button("취소") { setRemind(nil) }
                                .font(.subheadline)
                                .foregroundStyle(Theme.accentText)
                                .buttonStyle(.plain)
                        }
                    }
                    .listRowBackground(Theme.surface)
                }

                // 완료 체크는 스크롤 없이 보이게 위로 (1.5.0 A) + 완료한 일정은 별점
                completionSection

                // 후속 일정·할 일 (1.9.0) — 켜졌을 때만, 초대 대기 일정은 빼고
                if DmStore.shared.open && !event.isInvite && !BrowseMode.shared.active {
                    FollowUpSection(event: event) { showingFollowUpEvent = true }
                }

                editNoticeSection

                locationMapSection

                // 참석자는 구글·애플 캘린더처럼 시간·장소 바로 아래
                participantsSection

                if wideIPad, let line = lastMeeting.line {
                    Section {
                        Label(line, systemImage: "clock.arrow.circlepath")
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel(line)
                            .accessibilityIdentifier("lastMeetingLine")
                    }
                    .listRowBackground(Theme.surface)
                }

                if let description = event.description, !description.isEmpty {
                    Section("메모") {
                        Text(description)
                            .font(.subheadline)
                            .foregroundStyle(Theme.primaryText.opacity(0.85))
                        // "-" 줄 → 할 일 (1.9.0). 메모 자체는 고치지 않는다
                        let bullets = MemoBullets.lines(description)
                        if DmStore.shared.open && !bullets.isEmpty && !event.isInvite {
                            Button {
                                showingMemoTodo = true
                            } label: {
                                Label("할 일로 바꾸기 (\(bullets.count))", systemImage: "checklist")
                                    .font(.subheadline)
                            }
                            .accessibilityIdentifier("memo.toTodo")
                        }
                    }
                    .listRowBackground(Theme.surface)
                }

                // 중요도 — 수정 화면을 열지 않고 바로 (개선-21). 수정 화면을 못 여는 일정은 여기도 없음
                if canEdit {
                    importanceSection
                }

                // 자산 분류·수익 기록·시간 로그는 '기록 더하기' 한 줄 안에 — 값이 있으면 펼쳐 둔다 (개선-36, 숨기기만)
                if showExtraRecords || hasExtraRecords {
                    Section {
                        Menu {
                            Picker("자산 분류", selection: bucketSelection) {
                                Text("기본 (캘린더 용도)")
                                    .tag(nil as String?)
                                ForEach(AssetBucketChoice.allCases) { choice in
                                    HStack(spacing: 6) {
                                        Circle()
                                            .fill(choice.color)
                                            .frame(width: 8, height: 8)
                                        Text(choice.label)
                                    }
                                    .tag(choice.rawValue as String?)
                                }
                            }
                        } label: {
                            HStack {
                                Text("자산 분류")
                                    .foregroundStyle(Theme.primaryText)
                                Spacer()
                                if isSavingBucket {
                                    ProgressView()
                                        .tint(Theme.secondaryText)
                                } else {
                                    HStack(spacing: 6) {
                                        if let choice = currentBucketChoice {
                                            Circle()
                                                .fill(choice.color)
                                                .frame(width: 8, height: 8)
                                            Text(choice.label)
                                        } else {
                                            Text("기본 (캘린더 용도)")
                                        }
                                        Image(systemName: "chevron.up.chevron.down")
                                            .font(.caption2)
                                    }
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.secondaryText)
                                }
                            }
                        }
                        .disabled(isSavingBucket || isDeleting)
                        .alert("분류를 저장하지 못했어요", isPresented: showBucketErrorAlert) {
                            Button("확인", role: .cancel) { bucketErrorMessage = nil }
                        } message: {
                            Text(bucketErrorMessage ?? "")
                        }
                    } footer: {
                        Text("리포트 탭 분석에서 이 일정만 다른 분류로 계산돼요.")
                    }
                    .listRowBackground(Theme.surface)

                    // 수익 기록 — 앞으로 있을 일정에도 (일정 추가·수정의 '금액'과 같은 값)
                    earningSection

                    timelogSection
                } else {
                    Section {
                        Button {
                            withAnimation { showExtraRecords = true }
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "plus.circle")
                                    .foregroundStyle(Theme.accentText)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("기록 더하기")
                                        .foregroundStyle(Theme.primaryText)
                                    Text("자산 분류 · 금액 · 사진")
                                        .font(.caption)
                                        .foregroundStyle(Theme.secondaryText)
                                }
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Theme.secondaryText)
                            }
                        }
                        .accessibilityIdentifier("addRecords")
                    }
                    .listRowBackground(Theme.surface)
                }

                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("일정")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                    }
                    .accessibilityLabel("닫기")
                    .disabled(isDeleting)
                }
                if !event.isInvite {
                    ToolbarItemGroup(placement: .primaryAction) {
                        if isDeleting || isSavingArchive {
                            ProgressView().tint(Theme.secondaryText)
                        }
                        if canEdit {
                            Button { if let onEdit { onEdit() } else { showingEdit = true } } label: {
                                Image(systemName: "pencil")
                            }
                            .accessibilityLabel("수정")
                            .disabled(isDeleting)
                        }
                        Menu {
                            Menu {
                                Button("1주 뒤 · \(RemindLater.label(RemindLater.oneWeek()))") { setRemind(RemindLater.oneWeek()) }
                                Button("한 달 뒤 · \(RemindLater.label(RemindLater.oneMonth()))") { setRemind(RemindLater.oneMonth()) }
                                Button("날짜 고르기…") { showingRemindPicker = true }
                            } label: {
                                Label("다시 알림", systemImage: "bell.badge")
                            }
                            Button {
                                toggleArchive()
                            } label: {
                                Label(isArchived ? "보관 해제" : "보관",
                                      systemImage: isArchived ? "archivebox.fill" : "archivebox")
                            }
                            .disabled(isSavingArchive)
                            if bookingLink != nil {
                                Button { openBooking() } label: {
                                    Label("예약에서 관리", systemImage: "calendar.badge.clock")
                                }
                            }
                            if canDelete {
                                Button(role: .destructive) {
                                    showingDeleteConfirm = true
                                } label: {
                                    Label(isGuestOfGoogleEvent ? "내 캘린더에서 빼기" : "삭제",
                                          systemImage: isGuestOfGoogleEvent ? "calendar.badge.minus" : "trash")
                                }
                            }
                        } label: {
                            Image(systemName: "ellipsis")
                        }
                        .accessibilityLabel("더 보기")
                        .disabled(isDeleting)
                    }
                }
            }
            .confirmationDialog(
                isGuestOfGoogleEvent ? "내 캘린더에서 뺄까요?" : (isRecurringOwn ? "반복 일정 삭제" : "이 일정을 삭제할까요?"),
                isPresented: $showingDeleteConfirm,
                titleVisibility: .visible
            ) {
                if isRecurringOwn {
                    // 반복 회차 — 범위를 고른다 (구글은 이후 모두 없음)
                    Button("이 일정만", role: .destructive) { deleteEvent(scope: .this) }
                    if !event.isGoogle {
                        Button("이후 모두", role: .destructive) { deleteEvent(scope: .following) }
                    }
                    Button("모두", role: .destructive) { deleteEvent(scope: .all) }
                } else {
                    // 초대받은 구글 일정은 지워도 내 캘린더에서만 빠지고 주최자 쪽엔 불참으로 남는다 (실측)
                    Button(isGuestOfGoogleEvent ? "빼기" : "삭제", role: .destructive) { deleteEvent() }
                }
                Button("취소", role: .cancel) {}
            } message: {
                // 실측: sendUpdates 없이 지워도 구글이 주최자에게 '거절함' 메일을 보낸다
                if isGuestOfGoogleEvent {
                    Text("주최자에게 불참 알림 메일이 가요.")
                } else if let note = deleteNote {
                    Text(note)
                }
            }
            .alert("삭제하지 못했어요", isPresented: showErrorAlert) {
                Button("확인", role: .cancel) { errorMessage = nil }
            } message: {
                Text(errorMessage ?? "")
            }
            .sheet(isPresented: $showingRemindPicker) {
                RemindDatePickerSheet { date in setRemind(date) }
            }
            .alert("다시 알림을 저장하지 못했어요", isPresented: Binding(
                get: { remindErrorMessage != nil },
                set: { if !$0 { remindErrorMessage = nil } }
            )) {
                Button("확인", role: .cancel) { remindErrorMessage = nil }
            } message: {
                Text(remindErrorMessage ?? "")
            }
            .sheet(isPresented: $showingFollowUpEvent) {
                // 후속 일정: 제목 "후속: 원래 제목", 같은 캘린더·장소. 날짜는 고르게(기본은 오늘 다음 정시)
                AddEventSheet(
                    viewModel: viewModel,
                    defaultDate: Date(),
                    initialTitle: "후속: \(event.title)",
                    initialCalendarId: event.calendarId,
                    initialLocation: event.location,
                    followUpOf: event.id
                )
            }
            .sheet(isPresented: $showingAfterCompletion) {
                AddTodoSheet(mode: .afterCompletion, sourceKey: event.id, onAddFollowUpEvent: {
                    // 시트가 내려간 뒤 일정 만들기를 연다
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { showingFollowUpEvent = true }
                })
            }
            .sheet(isPresented: $showingMemoTodo) {
                MemoTodoSheet(sourceKey: event.id, candidates: MemoBullets.lines(event.description))
            }
            .sheet(isPresented: $showingEdit) {
                EditEventSheet(viewModel: viewModel, event: event) {
                    // 수정 성공 → 상세 시트까지 닫는다 (표시 중인 이벤트가 낡은 상태이므로)
                    dismiss()
                }
            }
            .sheet(isPresented: $showingAddParticipant) {
                ParticipantAddSheet(
                    mode: event.isGoogle
                        ? .attachGoogle(eventId: event.id, snapshot: participantSnapshot)
                        : .attach(eventId: event.id, snapshot: participantSnapshot),
                    onUpdated: { updated in
                        participants = updated
                    },
                    onGoogleUpdated: { updated in
                        googleAttendees = updated
                        // 달력 캐시의 이 일정도 새 참석자로 — 다시 열었을 때 옛 목록이 보이지 않게
                        Task { await viewModel.reloadMonth(around: event) }
                    }
                )
            }
            .task {
                guard !event.isInvite, participants == nil else { return }
                if let response: ParticipantsResponse = try? await APIClient.shared.get(
                    "/api/v1/calendar/events/\(event.id)/participants"
                ) {
                    participants = response.participants
                }
            }
            .task(id: lastMeetingKeys) {
                guard wideIPad, let keys = lastMeetingKeys, let peopleStore else { return }
                await lastMeeting.load(event: event, keys: keys, people: peopleStore)
            }
            .interactiveDismissDisabled(isDeleting)
        }
    }

    /// 지난 만남을 찾을 사람 — 참석자를 받은 뒤에(초대받은 일정은 참석자 없이 구글 참석자만)
    private var lastMeetingKeys: LastMeeting.Keys? {
        guard wideIPad, event.isInvite || participants != nil else { return nil }
        let counterpart = event.bookingId.flatMap { bookingCounterpart?($0) }
        let k = LastMeeting.keys(event: event, participants: participants, counterpart: counterpart)
        return k.isEmpty ? nil : k
    }

    @ViewBuilder
    private var completionSection: some View {
                Section {
                    Button {
                        toggleCompletion()
                    } label: {
                        HStack {
                            Label {
                                Text(isCompleted ? "완료 해제" : "완료로 표시")
                            } icon: {
                                Image(systemName: isCompleted ? "checkmark.circle.fill" : "checkmark.circle")
                                    .foregroundStyle(isCompleted ? Self.completedGreen : Theme.accentText)
                            }
                            Spacer()
                            if isSavingCompletion {
                                ProgressView()
                                    .tint(Theme.secondaryText)
                            }
                        }
                    }
                    .disabled(isSavingCompletion || isDeleting)
                    .alert("상태를 저장하지 못했어요", isPresented: showCompletionErrorAlert) {
                        Button("확인", role: .cancel) { completionErrorMessage = nil }
                    } message: {
                        Text(completionErrorMessage ?? "")
                    }
                    if isCompleted {
                        ratingRow
                    }
                }
                .listRowBackground(Theme.surface)
    }

    /// 만족도(하트) 1~5 — 같은 하트를 다시 누르면 지운다. 나만 본다.
    private var ratingRow: some View {
        HStack(spacing: 4) {
            Text("만족도")
                .foregroundStyle(Theme.primaryText)
            Spacer()
            ForEach(1...5, id: \.self) { n in
                Button {
                    setRating(rating == n ? nil : n)
                } label: {
                    Image(systemName: n <= (rating ?? 0) ? "heart.fill" : "heart")
                        .font(.system(size: 20))
                        .foregroundStyle(Theme.satisfaction)
                        .frame(width: 32, height: 32)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("하트 \(n)개")
            }
        }
    }

    /// 다시 알림 걸기·취소 — 권한이 아직 없으면 이때 묻는다
    private func setRemind(_ date: Date?) {
        let previous = remindAt
        remindAt = date
        Task {
            do {
                try await viewModel.setRemindAt(event, date)
                if date != nil { await EventReminders.shared.requestAuthorizationIfNeeded() }
            } catch {
                remindAt = previous
                remindErrorMessage = "잠시 후 다시 시도해 주세요."
            }
        }
    }

    private func setRating(_ value: Int?) {
        let previous = rating
        rating = value
        Task {
            do {
                try await viewModel.setRating(event, value)
            } catch {
                rating = previous
                completionErrorMessage = "만족도를 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    /// 수정할 수 없는 일정에서 왜 펜이 없는지 + 예약 일정은 예약으로 가는 한 줄
    @ViewBuilder
    private var editNoticeSection: some View {
        if event.isBooking {
            Section {
                if bookingLink != nil {
                    Button { openBooking() } label: {
                        HStack {
                            Label("예약에서 관리", systemImage: "calendar.badge.clock")
                                .foregroundStyle(Theme.accentText)
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.secondaryText)
                        }
                    }
                }
            } footer: {
                Text("예약에서 생긴 일정이라 시간 변경과 취소는 예약에서 해요.")
            }
            .listRowBackground(Theme.surface)
        } else if isGuestOfGoogleEvent {
            Section {
                Label("초대받은 일정이라 시간·내용·참석자는 주최자만 바꿀 수 있어요", systemImage: "lock")
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
            }
            .listRowBackground(Theme.surface)
        }
    }

    private var showErrorAlert: Binding<Bool> {
        Binding(
            get: { errorMessage != nil },
            set: { if !$0 { errorMessage = nil } }
        )
    }

    private var showBucketErrorAlert: Binding<Bool> {
        Binding(
            get: { bucketErrorMessage != nil },
            set: { if !$0 { bucketErrorMessage = nil } }
        )
    }

    private var showCompletionErrorAlert: Binding<Bool> {
        Binding(
            get: { completionErrorMessage != nil },
            set: { if !$0 { completionErrorMessage = nil } }
        )
    }

    // MARK: - 보관

    private func toggleArchive() {
        guard !isSavingArchive else { return }
        let newValue = !isArchived
        let previousCompleted = isCompleted
        isArchived = newValue
        if newValue { isCompleted = false }
        isSavingArchive = true
        Task {
            defer { isSavingArchive = false }
            do {
                try await viewModel.setArchived(event, archived: newValue)
            } catch {
                isArchived = !newValue
                isCompleted = previousCompleted
                completionErrorMessage = (error as? APIError)?.errorDescription
                    ?? "보관 상태를 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    // MARK: - 완료 체크

    /// 시트 표시를 낙관적으로 뒤집고 저장한다. 뷰모델이 월 캐시를 함께 갱신하므로
    /// 목록 행도 즉시 반영되고, 실패하면 둘 다 원복된다.
    private func toggleCompletion() {
        guard !isSavingCompletion else { return }
        let newValue = !isCompleted
        let wasArchived = isArchived
        isCompleted = newValue
        // 완료로 체크하면 보관은 풀린다 (상태는 하나).
        if newValue { isArchived = false }
        isSavingCompletion = true
        Task {
            defer { isSavingCompletion = false }
            do {
                try await viewModel.setCompletion(event, completed: newValue)
                // 완료로 표시한 직후 "후속으로 할 일이 있나요?" (1.9.0, 설정에서 끔). 완료 해제 때는 묻지 않는다
                if newValue && AppSettings.shared.askFollowUp && DmStore.shared.open && !BrowseMode.shared.active {
                    showingAfterCompletion = true
                }
            } catch let apiError as APIError {
                isCompleted = !newValue
                isArchived = wasArchived
                completionErrorMessage = apiError.errorDescription
            } catch {
                isCompleted = !newValue
                isArchived = wasArchived
                completionErrorMessage = "완료 상태를 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    // MARK: - 중요도

    private var importanceSection: some View {
        let importance = viewModel.current(event).importance
        return Section {
            Menu {
                Picker("중요도", selection: importanceSelection) {
                    ForEach(EventImportance.allCases) { level in
                        if level == .high {
                            Label(level.label, systemImage: "star").tag(level)
                        } else {
                            Text(level.label).tag(level)
                        }
                    }
                }
            } label: {
                HStack {
                    Text("중요도")
                        .foregroundStyle(Theme.primaryText)
                    Spacer()
                    if isSavingImportance {
                        ProgressView()
                            .tint(Theme.secondaryText)
                    } else {
                        HStack(spacing: 6) {
                            if importance == .high {
                                Image(systemName: "star")
                                    .font(.caption.weight(.semibold))
                            }
                            Text(importance.label)
                            Image(systemName: "chevron.up.chevron.down")
                                .font(.caption2)
                        }
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                    }
                }
            }
            .accessibilityIdentifier("detail.importance")
            .disabled(isSavingImportance || isDeleting)
            .alert("중요도를 저장하지 못했어요", isPresented: showImportanceErrorAlert) {
                Button("확인", role: .cancel) { importanceErrorMessage = nil }
            } message: {
                Text(importanceErrorMessage ?? "")
            }
        } footer: {
            if let reminderText {
                Text(reminderText)
            }
        }
        .listRowBackground(Theme.surface)
    }

    /// 이 일정이 실제로 울릴 알림 — 직접 고른 알림이 없으면 중요함은 30·10분 전 (EditEventSheet 기본값 문구와 같은 규칙)
    private var reminderText: String? {
        let current = viewModel.current(event)
        guard !event.allDay else { return nil }
        if let minutes = current.reminderMinutes {
            return "알림: \(ReminderOption(rawValue: minutes)?.label ?? "\(minutes)분 전")"
        }
        if current.importance == .high { return "알림: 30분·10분 전 (중요함 기본값)" }
        let settings = AppSettings.shared
        let on = event.isGoogle ? settings.notifyGoogleEvents : settings.notifyOrbitEvents
        return on ? "알림: \(settings.defaultReminder.label) (기본값)" : "알림: 없음 (기본값)"
    }

    private var importanceSelection: Binding<EventImportance> {
        Binding(
            get: { viewModel.current(event).importance },
            set: { setImportance($0) }
        )
    }

    private var showImportanceErrorAlert: Binding<Bool> {
        Binding(
            get: { importanceErrorMessage != nil },
            set: { if !$0 { importanceErrorMessage = nil } }
        )
    }

    /// 고르면 바로 저장 — 뷰모델이 화면(하루 보기 별 포함)에 먼저 반영하고 실패하면 되돌린다
    private func setImportance(_ newValue: EventImportance) {
        guard newValue != viewModel.current(event).importance, !isSavingImportance else { return }
        isSavingImportance = true
        Task {
            defer { isSavingImportance = false }
            do {
                try await viewModel.setImportance(event, newValue)
            } catch let apiError as APIError {
                importanceErrorMessage = apiError.errorDescription
            } catch {
                importanceErrorMessage = "중요도를 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    // MARK: - 자산 분류

    private var currentBucketChoice: AssetBucketChoice? {
        selectedBucket.flatMap(AssetBucketChoice.init(rawValue:))
    }

    private var bucketSelection: Binding<String?> {
        Binding(
            get: { selectedBucket },
            set: { setBucket($0) }
        )
    }

    /// 선택 즉시 저장. 성공하면 표시를 유지하고(월 캐시는 뷰모델이 무효화·새로고침),
    /// 실패하면 이전 값으로 원복 후 alert 를 띄운다.
    private func setBucket(_ newValue: String?) {
        guard newValue != selectedBucket, !isSavingBucket else { return }
        let previous = selectedBucket
        selectedBucket = newValue
        isSavingBucket = true
        Task {
            defer { isSavingBucket = false }
            do {
                try await viewModel.setEventBucket(event, bucket: newValue)
            } catch let apiError as APIError {
                selectedBucket = previous
                bucketErrorMessage = apiError.errorDescription
            } catch {
                selectedBucket = previous
                bucketErrorMessage = "분류를 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    // MARK: - 수익 기록

    private var earningSection: some View {
        Section {
            Button {
                earningInputText = EarningField.text(for: earningKrw)
                showingEarningInput = true
            } label: {
                HStack {
                    Text("금액")
                        .foregroundStyle(Theme.primaryText)
                    Spacer()
                    if isSavingEarning {
                        ProgressView()
                            .tint(Theme.secondaryText)
                    } else {
                        Text(earningValueText)
                            .font(.subheadline)
                            .foregroundStyle(earningKrw != nil ? Theme.accentText : Theme.secondaryText)
                    }
                }
            }
            .disabled(isSavingEarning || isDeleting)
            .alert("이 일정으로 번 금액", isPresented: $showingEarningInput) {
                TextField("금액 (원)", text: EarningField.displayBinding($earningInputText))
                    .keyboardType(.numberPad)
                    .accessibilityIdentifier("detailEarningInput")
                Button("저장") { saveEarning() }
                if earningKrw != nil {
                    Button("기록 해제", role: .destructive) { setEarning(nil) }
                }
                Button("취소", role: .cancel) {}
            } message: {
                Text("실제 번 금액을 기록하면 리포트 탭 수입 계산에 시급 대신 이 금액이 쓰여요.")
            }
            .alert("수익을 저장하지 못했어요", isPresented: showEarningErrorAlert) {
                Button("확인", role: .cancel) { earningErrorMessage = nil }
            } message: {
                Text(earningErrorMessage ?? "")
            }
        } footer: {
            if earningKrw != nil {
                Text("리포트 '일정에 기록한 돈'에 더해져요. 나만 볼 수 있어요.")
            } else if isEarnBucketEvent {
                Text("수입으로 분류된 일정은 시급×시간으로 자동 계산돼요. 실제 금액이 다르면 직접 기록해 주세요.")
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var showEarningErrorAlert: Binding<Bool> {
        Binding(
            get: { earningErrorMessage != nil },
            set: { if !$0 { earningErrorMessage = nil } }
        )
    }

    private static let wonFormatter: NumberFormatter = {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.locale = Locale(identifier: "ko_KR")
        return formatter
    }()

    /// 행 우측 표시 — 수동 기록 > 자동 환산 > 안내.
    private var earningValueText: String {
        if let earningKrw {
            return "₩\(Self.wonFormatter.string(from: NSNumber(value: earningKrw)) ?? "\(earningKrw)")"
        }
        if let auto = event.autoValueKrw {
            return "자동 ₩\(Self.wonFormatter.string(from: NSNumber(value: auto)) ?? "\(auto)")"
        }
        return "자동 (시급 기준)"
    }

    /// 수입 분류 일정 — 직접 고른 분류가 수입이거나, 기본(캘린더 용도)이 업무·수익인 캘린더
    /// (기본 용도→분류 표와 같음. 사용자가 표를 바꿨으면 리포트 설정과 다를 수 있다)
    private var isEarnBucketEvent: Bool {
        if let selectedBucket { return selectedBucket == "earn" }
        return ["work", "income"].contains(calendarInfo?.purpose ?? "")
    }

    private func saveEarning() {
        guard let amount = EarningField.parse(earningInputText), amount >= 0 else {
            earningErrorMessage = "숫자만 입력해 주세요."
            return
        }
        setEarning(amount)
    }

    private func setEarning(_ amount: Int?) {
        guard !isSavingEarning else { return }
        let previous = earningKrw
        earningKrw = amount
        isSavingEarning = true
        Task {
            defer { isSavingEarning = false }
            do {
                try await viewModel.setEventEarning(event, amountKrw: amount)
            } catch let apiError as APIError {
                earningKrw = previous
                earningErrorMessage = apiError.errorDescription
            } catch {
                earningKrw = previous
                earningErrorMessage = "수익을 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    // MARK: - 위치 지도

    /// 좌표가 있는 위치만 지도로 표시. 탭하면 애플 지도로 연다.
    @ViewBuilder
    private var locationMapSection: some View {
        if let lat = event.locationLat, let lng = event.locationLng {
            let coordinate = CLLocationCoordinate2D(latitude: lat, longitude: lng)
            Section {
                Map(initialPosition: .region(
                    MKCoordinateRegion(
                        center: coordinate,
                        span: MKCoordinateSpan(latitudeDelta: 0.01, longitudeDelta: 0.01)
                    )
                )) {
                    Marker(event.location ?? event.title, coordinate: coordinate)
                        .tint(Theme.accent)
                }
                .frame(height: 150)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .listRowInsets(EdgeInsets(top: 6, leading: 6, bottom: 6, trailing: 6))
                .allowsHitTesting(false)

                Button {
                    openInMaps(coordinate: coordinate)
                } label: {
                    Label("지도 앱에서 열기", systemImage: "arrow.triangle.turn.up.right.diamond")
                        .foregroundStyle(Theme.accentText)
                }
            }
            .listRowBackground(Theme.surface)
        }
    }

    private func openInMaps(coordinate: CLLocationCoordinate2D) {
        let placemark = MKPlacemark(coordinate: coordinate)
        let item = MKMapItem(placemark: placemark)
        item.name = event.location ?? event.title
        item.openInMaps()
    }

    // MARK: - 초대받은 일정 (수락/거절)

    @ViewBuilder
    private var inviteSections: some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(event.title)
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(Theme.primaryText)
                    Text(event.inviteStatus == "accepted" ? "참여 중" : "초대")
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(Theme.accentText)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Theme.accentChip, in: Capsule())
                }
                Label {
                    Text(dateTimeText)
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                } icon: {
                    Image(systemName: "clock")
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                }
                if let location = event.location, !location.isEmpty {
                    Label {
                        Text(location)
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                    } icon: {
                        Image(systemName: "mappin.and.ellipse")
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                    }
                }
                if let inviter = event.inviterName {
                    Label {
                        Text("\(inviter)님의 초대")
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                    } icon: {
                        Image(systemName: "person")
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                    }
                }
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(Theme.surface)

        if let description = event.description, !description.isEmpty {
            Section("메모") {
                Text(description)
                    .font(.subheadline)
                    .foregroundStyle(Theme.primaryText.opacity(0.85))
            }
            .listRowBackground(Theme.surface)
        }

        Section {
            if event.inviteStatus == "accepted" {
                Label("수락한 일정이에요", systemImage: "checkmark.circle.fill")
                    .foregroundStyle(.green)
                Button(role: .destructive) {
                    respondToInvite("declined")
                } label: {
                    inviteButtonLabel("거절로 변경", systemImage: "xmark.circle")
                }
                .disabled(isResponding)
            } else {
                Button {
                    respondToInvite("accepted")
                } label: {
                    inviteButtonLabel("수락", systemImage: "checkmark.circle")
                }
                .disabled(isResponding)
                Button(role: .destructive) {
                    respondToInvite("declined")
                } label: {
                    inviteButtonLabel("거절", systemImage: "xmark.circle")
                }
                .disabled(isResponding)
            }
            if let errorMessage {
                Text(errorMessage)
                    .font(.footnote)
                    .foregroundStyle(.red)
            }
        } footer: {
            Text("수락하면 캘린더에 계속 표시되고, 거절하면 목록에서 사라져요.")
        }
        .listRowBackground(Theme.surface)
    }

    private func inviteButtonLabel(_ title: String, systemImage: String) -> some View {
        HStack {
            Label(title, systemImage: systemImage)
            Spacer()
            if isResponding {
                ProgressView().tint(Theme.secondaryText)
            }
        }
    }

    private func respondToInvite(_ status: String) {
        guard let inviteId = event.inviteId, !isResponding else { return }
        errorMessage = nil
        isResponding = true
        Task {
            defer { isResponding = false }
            do {
                struct RespondRequest: Encodable { let status: String }
                let _: AckResponse = try await APIClient.shared.post(
                    "/api/v1/participations/\(inviteId)",
                    body: RespondRequest(status: status)
                )
                await viewModel.reloadMonth(around: event)
                dismiss()
            } catch let apiError as APIError {
                errorMessage = apiError.errorDescription
            } catch {
                errorMessage = "응답을 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    // MARK: - 시간 로그 (사진 + 공개 범위)

    private var timelogSection: some View {
        Section {
            if let post, !post.imageUrls.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(post.imageUrls, id: \.self) { url in
                            AsyncImage(url: URL(string: url)) { phase in
                                if let image = phase.image {
                                    image.resizable().scaledToFill()
                                } else {
                                    ZStack {
                                        Theme.fill(0.05)
                                        ProgressView().tint(Theme.secondaryText)
                                    }
                                }
                            }
                            .frame(width: 64, height: 64)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .overlay(alignment: .topTrailing) {
                                ThumbnailRemoveButton(accessibilityLabel: "사진 삭제") {
                                    photoToDelete = url
                                }
                            }
                            .contextMenu {
                                Button(role: .destructive) {
                                    deletePhoto(url)
                                } label: {
                                    Label("사진 삭제", systemImage: "trash")
                                }
                            }
                        }
                    }
                }
                .listRowSeparator(.hidden)
            }

            Color.clear
                .frame(height: 0)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                .confirmationDialog(
                    "이 사진을 삭제할까요?",
                    isPresented: Binding(get: { photoToDelete != nil }, set: { if !$0 { photoToDelete = nil } }),
                    titleVisibility: .visible,
                    presenting: photoToDelete
                ) { url in
                    Button("삭제", role: .destructive) { deletePhoto(url) }
                    Button("돌아가기", role: .cancel) {}
                }

            PhotosPicker(
                selection: $photoItems,
                maxSelectionCount: 10,
                matching: .images
            ) {
                HStack {
                    Label(post?.imageUrls.isEmpty == false ? "사진 추가" : "사진 붙이기",
                          systemImage: "photo.badge.plus")
                        .foregroundStyle(Theme.accentText)
                    Spacer()
                    if isUploadingPhotos {
                        ProgressView().tint(Theme.secondaryText)
                    }
                }
            }
            .disabled(isUploadingPhotos)
            .onChange(of: photoItems) { _, newItems in
                if !newItems.isEmpty { uploadPhotos(newItems) }
            }

            if post != nil {
                Menu {
                    Picker("공개 범위", selection: visibilitySelection) {
                        ForEach(TimelogVisibility.allCases) { choice in
                            Label(choice.label, systemImage: choice.systemImage)
                                .tag(choice.rawValue)
                        }
                    }
                } label: {
                    HStack {
                        Text("공개 범위")
                            .foregroundStyle(Theme.primaryText)
                        Spacer()
                        if isSavingPostVisibility {
                            ProgressView().tint(Theme.secondaryText)
                        } else {
                            HStack(spacing: 6) {
                                let choice = TimelogVisibility(rawValue: post?.visibility ?? "") ?? .followers
                                Image(systemName: choice.systemImage)
                                    .font(.caption)
                                Text(choice.label)
                                Image(systemName: "chevron.up.chevron.down")
                                    .font(.caption2)
                            }
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                        }
                    }
                }
                .disabled(isSavingPostVisibility)
            }

            if let postErrorMessage {
                Text(postErrorMessage)
                    .font(.footnote)
                    .foregroundStyle(.red)
            }
        } header: {
            Text("시간 로그")
        } footer: {
            Text("사진을 붙이면 이 일정이 시간 기록이 돼요. 팔로워·전체 공개면 프로필의 시간 로그에 보여요.")
        }
        .listRowBackground(Theme.surface)
        .task {
            guard !didLoadPost else { return }
            didLoadPost = true
            if let response: EventPostResponse = try? await APIClient.shared.get(
                "/api/v1/calendar/events/\(event.id)/post"
            ) {
                post = response.post
            }
        }
    }

    /// 일정 스냅샷 — 포스트 생성/갱신 시 서버에 함께 보낸다.
    private var postSnapshotFields: [String: String] {
        [
            "title": event.title,
            "startAt": event.allDay
                ? APIDateParser.encodeDateOnly(event.startAt)
                : APIDateParser.encodeDateTime(event.startAt),
            "endAt": event.allDay
                ? APIDateParser.encodeDateOnly(event.endAt)
                : APIDateParser.encodeDateTime(event.endAt),
            "allDay": event.allDay ? "true" : "false",
        ]
    }

    private var visibilitySelection: Binding<String> {
        Binding(
            get: { post?.visibility ?? TimelogVisibility.followers.rawValue },
            set: { setPostVisibility($0) }
        )
    }

    private func uploadPhotos(_ items: [PhotosPickerItem]) {
        postErrorMessage = nil
        isUploadingPhotos = true
        Task {
            defer {
                isUploadingPhotos = false
                photoItems = []
            }
            for item in items {
                guard let raw = try? await item.loadTransferable(type: Data.self),
                      let jpeg = Self.resizedJPEG(from: raw)
                else { continue }
                do {
                    let response: EventPostResponse = try await APIClient.shared.upload(
                        "/api/v1/calendar/events/\(event.id)/post",
                        fileData: jpeg,
                        fieldName: "files",
                        fileName: "photo.jpg",
                        mimeType: "image/jpeg",
                        fields: postSnapshotFields
                    )
                    post = response.post
                } catch let apiError as APIError {
                    postErrorMessage = apiError.errorDescription
                    return
                } catch {
                    postErrorMessage = "사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요."
                    return
                }
            }
        }
    }

    private func setPostVisibility(_ newValue: String) {
        guard newValue != post?.visibility, !isSavingPostVisibility else { return }
        postErrorMessage = nil
        isSavingPostVisibility = true
        Task {
            defer { isSavingPostVisibility = false }
            do {
                let response: EventPostResponse = try await APIClient.shared.put(
                    "/api/v1/calendar/events/\(event.id)/post",
                    body: UpdateEventPostRequest(
                        title: event.title,
                        startAt: postSnapshotFields["startAt"] ?? "",
                        endAt: postSnapshotFields["endAt"],
                        allDay: event.allDay,
                        visibility: newValue
                    )
                )
                post = response.post
            } catch {
                postErrorMessage = "공개 범위를 저장하지 못했어요."
            }
        }
    }

    private func deletePhoto(_ url: String) {
        postErrorMessage = nil
        Task {
            var allowed = CharacterSet.urlQueryAllowed
            allowed.remove(charactersIn: "&=+?#/:")
            let encoded = url.addingPercentEncoding(withAllowedCharacters: allowed) ?? url
            do {
                let response: EventPostResponse = try await APIClient.shared.delete(
                    "/api/v1/calendar/events/\(event.id)/post?imageUrl=\(encoded)"
                )
                post = response.post
            } catch {
                postErrorMessage = "사진을 삭제하지 못했어요."
            }
        }
    }

    /// 긴 변 1600px, JPEG 85% (시간 로그는 프로필 그리드에도 쓰여 조금 크게).
    private static func resizedJPEG(from data: Data, maxDimension: CGFloat = 1600) -> Data? {
        guard let image = UIImage(data: data) else { return nil }
        let longest = max(image.size.width, image.size.height)
        guard longest > maxDimension else { return image.jpegData(compressionQuality: 0.85) }
        let scale = maxDimension / longest
        let newSize = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let renderer = UIGraphicsImageRenderer(size: newSize)
        let resized = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: newSize))
        }
        return resized.jpegData(compressionQuality: 0.85)
    }

    // MARK: - 참석자 (태그/초대)

    private var participantsSection: some View {
        Section {
            // 구글 캘린더에서 초대한 참석자 (읽기 전용)
            ForEach(googleAttendees) { attendee in
                googleAttendeeRow(attendee)
            }
            if let participants, !participants.isEmpty {
                ForEach(participants) { participant in
                    HStack(spacing: 10) {
                        DiscoverAvatar(
                            url: participant.avatarUrl.flatMap(URL.init(string:)),
                            name: participant.label,
                            size: 30
                        )
                        Text(participant.label)
                            .font(.subheadline)
                            .foregroundStyle(Theme.primaryText)
                            .lineLimit(1)
                        Spacer()
                        Text(participant.statusLabel)
                            .font(.caption)
                            .foregroundStyle(
                                participant.status == "accepted"
                                    ? .green
                                    : participant.status == "declined"
                                        ? .orange
                                        : Theme.secondaryText
                            )
                        // 꾹 눌러야만 되던 초대 취소를 보이는 메뉴로도 (개선-26) — 참석자를 추가할 수 있는 사람만
                        if canAddParticipants {
                            Menu {
                                Button(role: .destructive) {
                                    removeParticipant(participant)
                                } label: {
                                    Label("초대 취소", systemImage: "person.badge.minus")
                                }
                            } label: {
                                Image(systemName: "ellipsis.circle")
                                    .foregroundStyle(Theme.secondaryText)
                                    .frame(width: 30, height: 30)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel("\(participant.label) 더 보기")
                        }
                    }
                    .contextMenu {
                        Button(role: .destructive) {
                            removeParticipant(participant)
                        } label: {
                            Label("초대 취소", systemImage: "trash")
                        }
                    }
                }
            }

            if canAddParticipants {
                Button {
                    showingAddParticipant = true
                } label: {
                    Label("참석자 추가", systemImage: "person.badge.plus")
                        .foregroundStyle(Theme.accentText)
                }
            } else if !isGuestOfGoogleEvent {
                // 초대받은 구글 일정은 위의 한 줄 안내(editNoticeSection)가 대신한다
                Label("주최자만 참석자를 추가할 수 있어요", systemImage: "lock")
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
            }

            if let participantErrorMessage {
                Text(participantErrorMessage)
                    .font(.footnote)
                    .foregroundStyle(.red)
            }
        } header: {
            Text("참석자")
        } footer: {
            if !isGuestOfGoogleEvent {
                Text(event.isGoogle
                     ? (event.isOrganizer
                        ? "Google 캘린더 일정이라 추가한 사람은 Google 일정 참석자로 들어가고, Google이 초대 메일을 보내요."
                        : "Google 캘린더에서 초대받은 일정이라 여기서는 참석자를 보기만 해요.")
                     : "orbit42 사용자를 태그하거나 이메일로 초대할 수 있어요. 태그하면 상대 캘린더에도 이 일정이 보여요.")
            }
        }
        .listRowBackground(Theme.surface)
        // 주의: sheet/task 를 이 Section 에 붙이면 목록 리빌드 때 시트가 바로
        // 닫히는 문제가 있어 최상위(NavigationStack)에 붙인다.
    }

    @ViewBuilder
    private func googleAttendeeRow(_ attendee: GoogleAttendee) -> some View {
        let row = HStack(spacing: 10) {
            DiscoverAvatar(url: nil, name: attendee.label, size: 30)
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 6) {
                    Text(attendee.label + (attendee.isSelf ? " (나)" : ""))
                        .font(.subheadline)
                        .foregroundStyle(Theme.primaryText)
                        .lineLimit(1)
                    Text("Google")
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(Theme.secondaryText)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Theme.fill(0.08), in: Capsule())
                }
                if attendee.organizer || attendee.label != attendee.email {
                    Text(attendee.organizer ? "주최자" + (attendee.label != attendee.email ? " · \(attendee.email)" : "") : attendee.email)
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                        .lineLimit(1)
                }
            }
            Spacer()
            responseIcon(attendee.response)
        }
        if let username = attendee.username, !attendee.isSelf {
            NavigationLink { PersonProfileView(username: username) } label: { row }
        } else {
            row
        }
    }

    /// 응답 상태 — 수락 ✓ · 거절 ✕ · 미정 ? · 미응답 ○
    private func responseIcon(_ response: String) -> some View {
        let (symbol, color, label): (String, Color, String) = switch response {
        case "accepted": ("checkmark.circle.fill", .green, "수락")
        case "declined": ("xmark.circle.fill", .orange, "거절")
        case "tentative": ("questionmark.circle.fill", Theme.secondaryText, "미정")
        default: ("circle", Theme.secondaryText, "미응답")
        }
        return Image(systemName: symbol)
            .foregroundStyle(color)
            .accessibilityLabel(label)
    }

    /// 참석자 초대에 함께 보내는 일정 스냅샷 (장소·메모 포함 — 초대 메일용).
    var participantSnapshot: ParticipantEventSnapshot {
        ParticipantEventSnapshot(event: event)
    }

    private func removeParticipant(_ participant: EventParticipant) {
        participantErrorMessage = nil
        Task {
            do {
                let response: ParticipantsResponse = try await APIClient.shared.delete(
                    "/api/v1/calendar/events/\(event.id)/participants?participantId=\(participant.id)"
                )
                participants = response.participants
            } catch {
                participantErrorMessage = "초대를 취소하지 못했어요."
            }
        }
    }

    // MARK: - 삭제

    /// 내가 지울 수 있는 반복 회차 (초대받은 구글 일정은 '빼기'라 범위를 묻지 않는다)
    private var isRecurringOwn: Bool { event.isRecurring && !isGuestOfGoogleEvent }

    /// 지우기 창의 안내 — 구글 '이후 모두' 없음, 참석자에게 따로 메일을 보내지 않음
    private var deleteNote: String? {
        var lines: [String] = []
        if isRecurringOwn, event.isGoogle { lines.append("이후 모두는 Google 캘린더 앱에서 해 주세요.") }
        if event.isGoogle, event.attendees.contains(where: { !$0.isSelf }) {
            lines.append("참석자에게 따로 알림 메일은 보내지 않아요.")
        }
        return lines.isEmpty ? nil : lines.joined(separator: "\n")
    }

    private func deleteEvent(scope: RecurrenceScope? = nil) {
        isDeleting = true
        Task {
            defer { isDeleting = false }
            do {
                try await viewModel.deleteEvent(event, scope: scope)
                dismiss()
            } catch let apiError as APIError {
                errorMessage = apiError.errorDescription
            } catch {
                errorMessage = "일정을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    // MARK: - 날짜/시간 표시

    private var dateTimeText: String {
        let start = event.startAt
        let end = event.effectiveEnd(calendar: calendar)
        if event.allDay {
            if calendar.isDate(start, inSameDayAs: end) {
                return "\(Self.dayFormatter.string(from: start)) · 종일"
            }
            return "\(Self.dayFormatter.string(from: start)) – \(Self.dayFormatter.string(from: end)) · 종일"
        }
        if calendar.isDate(start, inSameDayAs: event.endAt) {
            let startTime = Self.timeFormatter.string(from: start)
            let endTime = Self.timeFormatter.string(from: event.endAt)
            return "\(Self.dayFormatter.string(from: start)) · \(startTime) – \(endTime)"
        }
        return "\(Self.dayTimeFormatter.string(from: start)) – \(Self.dayTimeFormatter.string(from: event.endAt))"
    }

    /// "2026년 7월 26일 (일)"
    private static let dayFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "ko_KR")
        formatter.dateFormat = "yyyy년 M월 d일 (E)"
        return formatter
    }()

    /// "오전 9:00"
    private static let timeFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "ko_KR")
        formatter.dateFormat = "a h:mm"
        return formatter
    }()

    /// "7월 26일 (일) 오전 9:00"
    private static let dayTimeFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "ko_KR")
        formatter.dateFormat = "M월 d일 (E) a h:mm"
        return formatter
    }()
}


/// 상세의 반복 한 줄 — "매주 월·수 · 6회", 기념일이면 "3주년"
private struct RepeatSummaryLabel: View {
    let event: CalendarEvent
    let viewModel: CalendarViewModel
    @State private var summary: String?

    var body: some View {
        Label {
            HStack(spacing: 6) {
                Text(summary ?? "반복")
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
                if let years = event.anniversaryYears {
                    AnniversaryBadge(years: years)
                }
            }
        } icon: {
            Image(systemName: "repeat")
                .font(.subheadline)
                .foregroundStyle(Theme.secondaryText)
        }
        .task {
            guard summary == nil, let info = await viewModel.seriesInfo(event) else { return }
            summary = RepeatRule(rrule: info.rrule, isAnniversary: info.isAnniversary)?.summary(start: event.startAt) ?? "반복"
        }
    }
}
