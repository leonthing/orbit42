import SwiftUI
import UIKit

/// '프로필 공유' 하나 — 프로필 카드 한 장 + 링크 공유 · 인스타 스토리 · QR (웹 ProfileShareSheet 와 같은 구조).
struct ProfileShareSheet: View {
    enum Mode { case home, link, qr }

    @Environment(\.dismiss) private var dismiss
    let username: String
    let name: String
    let bio: String?
    let avatarURL: URL?

    @State private var mode: Mode = .home
    @State private var avatar: UIImage?
    @State private var showingStory = false
    @State private var copied = false

    private var urlString: String { "https://orbit42.org/\(username)" }
    private var qrOpen: Bool { ContactStore.shared.isOpen(for: username) }

    private var card: ProfileShareCard {
        ProfileShareCard(
            name: name, username: username, bio: bio, avatar: avatar,
            qr: mode == .qr ? StoryQR.image(for: urlString) : nil
        )
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    preview
                    HStack(spacing: 10) {
                        option("링크 공유", "link", id: "link", selected: mode == .link) { mode = .link }
                        option("인스타 스토리", "camera", id: "story", selected: false) { showingStory = true }
                        if qrOpen {
                            option("QR", "qrcode", id: "qr", selected: mode == .qr) { mode = .qr }
                        }
                    }
                    switch mode {
                    case .home:
                        EmptyView()
                    case .link:
                        HStack(spacing: 10) {
                            copyButton
                            action("다른 앱으로 공유", "square.and.arrow.up", id: "shareSystem") {
                                if let url = URL(string: urlString) {
                                    ShareSheet.shareMyLink(url, username: username)
                                }
                            }
                        }
                    case .qr:
                        HStack(spacing: 10) {
                            copyButton
                            action("이미지 저장", "square.and.arrow.down", id: "shareSaveImage") {
                                if let image = card.render() { ShareSheetPresenter.present(image) }
                            }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 24)
                .frame(maxWidth: 440)
                .frame(maxWidth: .infinity)
            }
            .background(Theme.background)
            .navigationTitle("프로필 공유")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("닫기") { dismiss() }
                }
            }
            .fullScreenCover(isPresented: $showingStory) {
                StoryComposerView(subject: .profile)
            }
            .task { await loadAvatar() }
            #if DEBUG
            .onChange(of: mode) { _, m in
                // 시안 확인용: 저장될 이미지를 그대로 파일로 남긴다.
                if m == .qr, let path = ProcessInfo.processInfo.environment["SHARE_CARD_EXPORT"],
                   let data = card.render()?.pngData() {
                    try? data.write(to: URL(fileURLWithPath: path))
                }
            }
            #endif
        }
    }

    private var preview: some View {
        let width: CGFloat = 310
        let scale = width / ProfileShareCard.size.width
        return card
            .scaleEffect(scale, anchor: .topLeading)
            .frame(width: width, height: ProfileShareCard.size.height * scale, alignment: .topLeading)
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            .shadow(color: .black.opacity(0.15), radius: 10, y: 4)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(mode == .qr ? "내 프로필 QR 카드" : "내 프로필 카드")
            .accessibilityIdentifier("shareCard")
    }

    private func option(_ title: String, _ symbol: String, id: String, selected: Bool, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            VStack(spacing: 7) {
                Image(systemName: symbol).font(.title3)
                Text(title).font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(selected ? Color.white : Theme.accentText)
            .frame(maxWidth: .infinity, minHeight: 66)
            .background(selected ? AnyShapeStyle(Theme.accent) : AnyShapeStyle(Theme.accentChip),
                        in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .accessibilityIdentifier("shareOption-\(id)")
    }

    private var copyButton: some View {
        action(copied ? "복사했어요" : "링크 복사", "link", id: "shareCopy") {
            UIPasteboard.general.string = urlString
            copied = true
        }
    }

    private func action(_ title: String, _ symbol: String, id: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            Label(title, systemImage: symbol)
                .font(.subheadline.weight(.semibold))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .foregroundStyle(Theme.primaryText)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
                .background(Theme.fill(0.08), in: Capsule())
        }
        .accessibilityIdentifier(id)
    }

    private func loadAvatar() async {
        guard avatar == nil, let avatarURL,
              let (data, _) = try? await URLSession.shared.data(from: avatarURL) else { return }
        avatar = UIImage(data: data)
    }
}

/// 공유 카드 1080×1350 — 화면 미리보기와 '이미지 저장'이 같은 뷰. 연락 정보는 받지도 않는다.
struct ProfileShareCard: View {
    static let size = CGSize(width: 1080, height: 1350)

    let name: String
    let username: String
    let bio: String?
    let avatar: UIImage?
    let qr: UIImage?

    var body: some View {
        let compact = qr != nil
        let av: CGFloat = compact ? 190 : 340
        VStack(spacing: 0) {
            Group {
                if let avatar {
                    Image(uiImage: avatar).resizable().scaledToFill()
                } else {
                    ZStack {
                        Color.white.opacity(0.18)
                        Text(String(name.prefix(1)).uppercased())
                            .font(.system(size: av * 0.44, weight: .heavy))
                    }
                }
            }
            .frame(width: av, height: av)
            .clipShape(Circle())
            .overlay(Circle().strokeBorder(Color.white.opacity(0.5), lineWidth: 6))

            Text(name)
                .font(.system(size: compact ? 58 : 80, weight: .heavy))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.6)
                .padding(.top, compact ? 24 : 52)
            Text("@\(username)")
                .font(.system(size: compact ? 32 : 40))
                .foregroundStyle(Color.white.opacity(0.72))
                .lineLimit(1)
                .padding(.top, 8)
            if let bio, !bio.isEmpty {
                Text(bio)
                    .font(.system(size: compact ? 31 : 40, weight: .semibold))
                    .foregroundStyle(Color.white.opacity(0.86))
                    .multilineTextAlignment(.center)
                    .lineLimit(compact ? 1 : 2)
                    .padding(.top, compact ? 14 : 34)
            }
            if let qr {
                Image(uiImage: qr)
                    .interpolation(.none)
                    .resizable()
                    .frame(width: 470, height: 470)
                    .padding(40)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 48, style: .continuous))
                    .padding(.top, 34)
            }
            Spacer(minLength: 0)
            Text("orbit42.org/\(username)")
                .font(.system(size: 32, weight: .semibold))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .padding(.horizontal, 36)
                .padding(.vertical, 16)
                .background(Color.white.opacity(0.14), in: Capsule())
            HStack(spacing: 14) {
                ZStack {
                    Circle().strokeBorder(Color.white, lineWidth: 6).frame(width: 40, height: 40)
                    Circle().fill(Color.white).frame(width: 12, height: 12)
                }
                Text("orbit42").font(.system(size: 38, weight: .heavy))
            }
            .padding(.top, 28)
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 90)
        .padding(.top, compact ? 76 : 150)
        .padding(.bottom, 60)
        .frame(width: Self.size.width, height: Self.size.height)
        .background(
            LinearGradient(
                colors: [Color(red: 0.388, green: 0.400, blue: 0.945), Color(red: 0.192, green: 0.180, blue: 0.506)],
                startPoint: .top, endPoint: .bottom
            )
        )
        .environment(\.colorScheme, .light)
    }

    @MainActor
    func render() -> UIImage? {
        let renderer = ImageRenderer(content: self)
        renderer.scale = 1
        renderer.isOpaque = true
        return renderer.uiImage
    }
}
