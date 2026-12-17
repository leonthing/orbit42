import SwiftUI

/// 남의 공개 연락 정보 — GET /api/v1/users/{u}/contact (공개를 켠 칸만, 주소 없음, 그 밖은 {})
struct PublicContact: Decodable, Equatable {
    var website: String?
    var phone: String?
    var email: String?
}

/// 프로필 아이콘 하나 — 소셜 링크 또는 공개한 연락 정보(웹사이트·전화·이메일)
struct ProfileIconItem: Identifiable {
    enum Glyph { case social(SocialLinkKind), symbol(String) }
    let id: String
    let label: String
    let glyph: Glyph
    let url: URL

    static func contacts(website: String?, phone: String?, email: String?) -> [ProfileIconItem] {
        var out: [ProfileIconItem] = []
        if let w = website?.trimmingCharacters(in: .whitespaces), !w.isEmpty,
           let url = URL(string: w.contains("://") ? w : "https://\(w)"), ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
            out.append(.init(id: "contact.website", label: "웹사이트", glyph: .symbol("globe"), url: url))
        }
        if let p = phone, case let digits = p.filter({ $0.isNumber || $0 == "+" }), digits.count >= 3,
           let url = URL(string: "tel:\(digits)") {
            out.append(.init(id: "contact.phone", label: "전화", glyph: .symbol("phone"), url: url))
        }
        if let e = email?.trimmingCharacters(in: .whitespaces), e.contains("@"),
           let enc = e.addingPercentEncoding(withAllowedCharacters: .urlUserAllowed), let url = URL(string: "mailto:\(enc)") {
            out.append(.init(id: "contact.email", label: "이메일", glyph: .symbol("envelope"), url: url))
        }
        return out
    }

    static func socials(_ links: [SocialLinkItem]) -> [ProfileIconItem] {
        links.map { .init(id: "social.\($0.kind.rawValue)", label: $0.kind.label, glyph: .social($0.kind), url: $0.url) }
    }
}

/// 소셜 링크 줄 + 연락 아이콘. 한 줄에 7개까지, 넘으면 두 줄로 고르게(8개면 4+4) — 웹과 같은 규칙.
struct ProfileIconRow: View {
    let items: [ProfileIconItem]
    @Environment(\.openURL) private var openURL

    var body: some View {
        let rows: [[ProfileIconItem]] = items.count > 7
            ? [Array(items.prefix((items.count + 1) / 2)), Array(items.dropFirst((items.count + 1) / 2))]
            : [items]
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                HStack(spacing: 10) {
                    ForEach(row) { item in
                        Button { openURL(item.url) } label: {
                            Group {
                                switch item.glyph {
                                case .social(let kind): SocialIcon(kind: kind, size: 18)
                                case .symbol(let name): Image(systemName: name).font(.system(size: 16, weight: .semibold)).foregroundStyle(Color.primary) // 소셜 아이콘과 같은 색
                                }
                            }
                            .foregroundStyle(Theme.accentText)
                            .frame(width: 34, height: 34)
                            .background(Theme.fill(0.08), in: Circle())
                        }
                        .accessibilityLabel(item.label)
                        .accessibilityIdentifier(item.id)
                    }
                }
            }
        }
    }
}
