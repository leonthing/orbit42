import CoreImage.CIFilterBuiltins
import SwiftUI
import UIKit

/// 프로필 연락 정보 + QR (1.11.0) — 서버 허용 목록 계정에만 열린다.
/// 서버: GET/PUT /api/v1/me/contact. 404 를 포함해 읽기에 실패하면 진입점을 그리지 않는다.
struct ContactField: Codable, Equatable {
    var value: String
    var show: Bool
}

struct ContactInfo: Codable, Equatable {
    var website: ContactField
    var phone: ContactField
    var email: ContactField
    var address: ContactField
}

@MainActor
@Observable
final class ContactStore {
    static let shared = ContactStore()
    private(set) var owner: String?
    private(set) var info: ContactInfo?

    func isOpen(for username: String) -> Bool { owner == username && info != nil }

    func refresh(for username: String) async {
        if owner != username {
            owner = username
            info = nil
        }
        guard !BrowseGate.isOn else { return }
        do {
            let loaded: ContactInfo = try await APIClient.shared.get("/api/v1/me/contact")
            if owner == username { info = loaded }
        } catch let error as APIError {
            if case .server(_, 404) = error, owner == username { info = nil }
        } catch {
            // 연결 문제면 마지막 상태 그대로
        }
    }

    func save(_ draft: ContactInfo) async throws {
        info = try await APIClient.shared.put("/api/v1/me/contact", body: draft)
    }
}

// MARK: - 편집

struct ContactInfoView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var draft: ContactInfo
    @State private var isSaving = false
    @State private var errorMessage: String?

    init(initial: ContactInfo) {
        _draft = State(initialValue: initial)
    }

    var body: some View {
        Form {
            row("웹사이트", "https://example.com", \.website, keyboard: .URL, id: "website")
            row("전화번호", "010-0000-0000", \.phone, keyboard: .phonePad, id: "phone")
            row("이메일", "hello@example.com", \.email, keyboard: .emailAddress, id: "email")
            row("주소", "서울시 …", \.address, keyboard: .default, id: "address")
            Section {
                if let errorMessage {
                    Text(errorMessage)
                        .font(.footnote)
                        .foregroundStyle(.red)
                        .accessibilityIdentifier("contactError")
                }
            } footer: {
                Text("'프로필에 공개'를 켠 칸만 내 공개 프로필에 보이고, 로그아웃한 사람 누구나 볼 수 있어요(차단한 사람 포함). 로그인 이메일과는 별개예요.")
                    .foregroundStyle(Theme.secondaryText)
            }
            .listRowBackground(Theme.surface)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .navigationTitle("연락 정보")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                if isSaving {
                    ProgressView().tint(Theme.accent)
                } else {
                    Button("저장") { save() }
                        .fontWeight(.semibold)
                        .accessibilityIdentifier("contactSave")
                }
            }
        }
        .interactiveDismissDisabled(isSaving)
    }

    private func row(
        _ label: String, _ placeholder: String,
        _ path: WritableKeyPath<ContactInfo, ContactField>,
        keyboard: UIKeyboardType, id: String
    ) -> some View {
        let value = Binding(
            get: { draft[keyPath: path].value },
            set: { new in
                draft[keyPath: path].value = new
                if new.trimmingCharacters(in: .whitespaces).isEmpty { draft[keyPath: path].show = false }
            }
        )
        let show = Binding(get: { draft[keyPath: path].show }, set: { draft[keyPath: path].show = $0 })
        return Section {
            TextField(placeholder, text: value)
                .keyboardType(keyboard)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .foregroundStyle(Theme.primaryText)
                .accessibilityIdentifier("contact.\(id)")
            Toggle("프로필에 공개", isOn: show)
                .tint(Theme.accent)
                .disabled(value.wrappedValue.trimmingCharacters(in: .whitespaces).isEmpty)
                .accessibilityIdentifier("contact.\(id).show")
        } header: {
            Text(label)
        } footer: {
            if show.wrappedValue {
                Text("로그아웃한 사람 누구나 볼 수 있어요(차단한 사람 포함)")
                    .foregroundStyle(Theme.secondaryText)
                    .accessibilityIdentifier("contact.\(id).notice")
            }
        }
        .listRowBackground(Theme.surface)
    }

    private func save() {
        errorMessage = nil
        isSaving = true
        Task {
            defer { isSaving = false }
            do {
                try await ContactStore.shared.save(draft)
                dismiss()
            } catch let apiError as APIError {
                errorMessage = apiError.errorDescription
            } catch {
                errorMessage = "저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }
}

// MARK: - QR

/// 내 프로필 QR — 담는 것은 프로필 주소뿐(연락 정보는 굽지 않는다).
struct ProfileQRView: View {
    @Environment(\.dismiss) private var dismiss
    let username: String
    let name: String
    @State private var copied = false
    @State private var shareImage: UIImage?

    private var urlString: String { "https://orbit42.org/\(username)" }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if let qr = StoryQR.image(for: urlString) {
                        Image(uiImage: qr)
                            .interpolation(.none)
                            .resizable()
                            .scaledToFit()
                            .padding(28)
                            .background(Color.white, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                            .frame(maxWidth: 320)
                            .accessibilityLabel("내 프로필 QR 코드")
                            .accessibilityIdentifier("profileQRImage")
                    }
                    VStack(spacing: 4) {
                        Text(name)
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(Theme.primaryText)
                        Text("orbit42.org/\(username)")
                            .font(.footnote)
                            .foregroundStyle(Theme.secondaryText)
                    }
                    HStack(spacing: 10) {
                        action(copied ? "복사했어요" : "링크 복사", "link") {
                            UIPasteboard.general.string = urlString
                            copied = true
                        }
                        if let shareImage {
                            action("이미지 저장", "square.and.arrow.down") {
                                ShareSheetPresenter.present(shareImage)
                            }
                        }
                    }
                    .padding(.top, 4)
                }
                .padding(24)
                .frame(maxWidth: .infinity)
            }
            .background(Theme.background)
            .navigationTitle("내 QR")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("닫기") { dismiss() }
                }
            }
            .task { shareImage = renderCard() }
        }
    }

    private func action(_ title: String, _ symbol: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            Label(title, systemImage: symbol)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.primaryText)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
                .background(Theme.fill(0.08), in: Capsule())
        }
    }

    @MainActor
    private func renderCard() -> UIImage? {
        guard let qr = StoryQR.image(for: urlString) else { return nil }
        let card = VStack(spacing: 24) {
            Image(uiImage: qr).interpolation(.none).resizable().frame(width: 880, height: 880)
            Text(name).font(.system(size: 56, weight: .semibold)).foregroundStyle(.black)
            Text("orbit42.org/\(username)").font(.system(size: 38)).foregroundStyle(.gray)
        }
        .frame(width: 1080, height: 1260)
        .background(Color.white)
        let renderer = ImageRenderer(content: card)
        renderer.scale = 1
        renderer.isOpaque = true
        return renderer.uiImage
    }
}

/// QR 시트 위에서 공유 시트를 연다(이미지 저장·메시지·AirDrop).
@MainActor
enum ShareSheetPresenter {
    static func present(_ image: UIImage) {
        let scene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        var top = scene?.windows.first { $0.isKeyWindow }?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        guard let top else { return }
        let vc = UIActivityViewController(activityItems: [image], applicationActivities: nil)
        vc.popoverPresentationController?.sourceView = top.view
        vc.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
        top.present(vc, animated: true)
    }
}
