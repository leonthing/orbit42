import SwiftUI

/// 설정 › 알림 (12/19 한 곳으로) — ① 일정 알림(이 기기) ② 아침 요약 ③ 받는 방법(메시지·예약, 서버 저장).
/// ①② 는 기기 로컬(AppSettings), ③ 은 유형별 인앱/이메일·앱 푸시 토글 — 바꾸면 즉시 PATCH, 실패하면 원복 + alert.
struct NotificationPrefsView: View {
    @State private var viewModel = NotificationPrefsViewModel()

    var body: some View {
        List {
            ReminderSettingsSections()
            serverSections
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .refreshable { await viewModel.load(force: true) }
        .navigationTitle("알림")
        .navigationBarTitleDisplayMode(.inline)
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
        .task { await viewModel.load() }
    }

    private static let serverHeader = "받는 방법 (메시지·예약)"
    private static let serverNote = "이 묶음은 계정에 저장돼 웹·다른 기기에도 같이 적용돼요. 바꾸면 바로 저장돼요."

    // MARK: - ③ 받는 방법 (서버)

    @ViewBuilder
    private var serverSections: some View {
        if let prefs = viewModel.prefs {
            prefSections(prefs)
        } else if let message = viewModel.errorMessage, !viewModel.isLoading {
            Section {
                VStack(spacing: 10) {
                    Text(message)
                        .font(.subheadline)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(Theme.secondaryText)
                    Button("다시 시도") { Task { await viewModel.load(force: true) } }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.accentText)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
            } header: {
                Text(Self.serverHeader)
            }
            .listRowBackground(Theme.surface)
        } else {
            Section {
                HStack(spacing: 8) {
                    ProgressView().tint(Theme.accent)
                    Text("알림 설정을 불러오는 중이에요")
                        .font(.footnote)
                        .foregroundStyle(Theme.secondaryText)
                }
                .frame(maxWidth: .infinity)
            } header: {
                Text(Self.serverHeader)
            }
            .listRowBackground(Theme.surface)
        }
    }

    @ViewBuilder
    private func prefSections(_ prefs: [NotificationPref]) -> some View {
        let pushPrefs = prefs.filter { $0.push != nil }
        if !pushPrefs.isEmpty {
            Section {
                ForEach(pushPrefs) { pref in
                    Toggle(isOn: channelBinding(pref, channel: "push")) {
                        Text("\(pref.label) 새 메시지")
                            .font(.subheadline)
                            .foregroundStyle(Theme.primaryText)
                    }
                    .tint(Theme.accent)
                    .accessibilityIdentifier("pushToggle-\(pref.type)")
                }
            } header: {
                Text(Self.serverHeader)
            } footer: {
                Text("앱 푸시 — 잠금 화면에는 \"새 메시지가 있어요\"만 보여요. 끄면 메일로 알려 드려요. 기기 설정에서 알림을 끄면 오지 않아요.")
                    .foregroundStyle(Theme.secondaryText)
            }
            .listRowBackground(Theme.surface)
        }
        Section {
            ForEach(prefs) { pref in
                prefRow(pref)
            }
        } header: {
            VStack(alignment: .leading, spacing: 6) {
                if pushPrefs.isEmpty { Text(Self.serverHeader) }
                HStack {
                    Text("알림 유형")
                    Spacer()
                    Text("인앱")
                        .frame(width: Self.toggleColumnWidth)
                    Text("이메일")
                        .frame(width: Self.toggleColumnWidth)
                }
            }
        } footer: {
            Text(Self.serverNote)
                .foregroundStyle(Theme.secondaryText)
        }
        .listRowBackground(Theme.surface)
    }

    private static let toggleColumnWidth: CGFloat = 60

    private func prefRow(_ pref: NotificationPref) -> some View {
        HStack(spacing: 8) {
            Text(pref.label)
                .font(.subheadline)
                .foregroundStyle(Theme.primaryText)
                .lineLimit(2)

            Spacer(minLength: 0)

            Toggle("", isOn: channelBinding(pref, channel: "inApp"))
                .labelsHidden()
                .tint(Theme.accent)
                .frame(width: Self.toggleColumnWidth)
                .accessibilityLabel("\(pref.label) 인앱 알림")

            Toggle("", isOn: channelBinding(pref, channel: "email"))
                .labelsHidden()
                .tint(Theme.accent)
                .frame(width: Self.toggleColumnWidth)
                .accessibilityLabel("\(pref.label) 이메일 알림")
        }
        .padding(.vertical, 2)
    }

    /// 토글 바인딩 — set 에서 즉시 PATCH (뷰모델이 낙관적 반영/원복을 담당)
    private func channelBinding(_ pref: NotificationPref, channel: String) -> Binding<Bool> {
        Binding(
            get: {
                let current = viewModel.prefs?.first { $0.type == pref.type }
                switch channel {
                case "inApp": return current?.inApp ?? pref.inApp
                case "push": return current?.push ?? pref.push ?? true
                default: return current?.email ?? pref.email
                }
            },
            set: { newValue in
                Task {
                    await viewModel.setEnabled(type: pref.type, channel: channel, enabled: newValue)
                }
            }
        )
    }
}

#Preview {
    NavigationStack {
        NotificationPrefsView()
    }
    .tint(Theme.accent)
}
