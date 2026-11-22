import SwiftUI
import UIKit

/// orbit42 팔레트 — 라이트/다크 적응형.
/// 다크가 기본 디자인이고, 라이트는 같은 위계(배경 < 표면 < 텍스트)를 뒤집어 얻는다.
enum Theme {
    private static func dynamic(light: UIColor, dark: UIColor) -> Color {
        Color(UIColor { trait in
            trait.userInterfaceStyle == .dark ? dark : light
        })
    }

    /// 배경 — 다크 #1a1a1f / 라이트 systemGroupedBackground 톤
    static let background = dynamic(
        light: UIColor(red: 0.95, green: 0.95, blue: 0.97, alpha: 1),
        dark: UIColor(red: 0x1A / 255, green: 0x1A / 255, blue: 0x1F / 255, alpha: 1)
    )
    /// 카드/입력 필드 표면 — 다크 #25252c / 라이트 흰색
    static let surface = dynamic(
        light: .white,
        dark: UIColor(red: 0x25 / 255, green: 0x25 / 255, blue: 0x2C / 255, alpha: 1)
    )
    /// 액센트 인디고 — 라이트 #4f46e5(흰 글자 6.3:1) / 다크 #6366f1. 웹 브랜드 색(globals.css --n-500)과 같다(1.11.0 #2, 11/22 PO).
    /// 예전엔 양쪽 #6366f1 이라 라이트에서 흰 글자 4.47:1 로 AA 에 조금 모자랐다.
    static let accent = dynamic(
        light: UIColor(red: 0x4F / 255, green: 0x46 / 255, blue: 0xE5 / 255, alpha: 1),
        dark: UIColor(red: 0x63 / 255, green: 0x66 / 255, blue: 0xF1 / 255, alpha: 1)
    )
    /// 글자·아이콘용 액센트(1.11.0 2차, 11/22 PO) — 라이트는 accent 와 같은 #4f46e5(변화 0), 다크는 #818cf8(웹 다크 --n-400 링크·강조 글자와 같다).
    /// 다크 #6366f1 은 배경 3.88·카드 3.41·목록 줄 3.12 라 작은 글자 4.5 에 못 미쳤다 → #818cf8 은 5.81·5.10·4.67.
    /// 버튼·선택된 날 원처럼 '바탕'에 흰 글자를 얹는 곳은 그대로 accent(#6366f1)를 쓴다 — #818cf8 위 흰 글자는 약 2.9.
    static let accentText = dynamic(
        light: UIColor(red: 0x4F / 255, green: 0x46 / 255, blue: 0xE5 / 255, alpha: 1),
        dark: UIColor(red: 0x81 / 255, green: 0x8C / 255, blue: 0xF8 / 255, alpha: 1)
    )
    /// 액센트 칩 바탕(1.11.0 2차, 11/22 PO) — 라이트는 예전 accent 15% 그대로, 다크만 #6366f1 10%.
    /// 다크 15% 위 accentText 는 카드 위 4.34 라 모자랐다 → 10% 에서 카드 4.58·배경 5.24 (12% 는 4.496 으로 0.004 모자람).
    static let accentChip = dynamic(
        light: UIColor(red: 0x4F / 255, green: 0x46 / 255, blue: 0xE5 / 255, alpha: 0.15),
        dark: UIColor(red: 0x63 / 255, green: 0x66 / 255, blue: 0xF1 / 255, alpha: 0.10)
    )
    /// 완료 후 만족도 하트 (1.5.2) — 중요 일정의 체크 자리 별과 헷갈리지 않게 별 대신 하트, 시스템 분홍
    static let satisfaction = Color.pink
    /// 본문 텍스트 — 다크 흰색 / 라이트 진회색
    static let primaryText = dynamic(
        light: UIColor(red: 0.09, green: 0.09, blue: 0.11, alpha: 1),
        dark: .white
    )
    /// 보조 텍스트
    static let secondaryText = dynamic(
        light: UIColor.black.withAlphaComponent(0.5),
        dark: UIColor.white.withAlphaComponent(0.55)
    )

    /// 기존 `Color.white.opacity(x)` 자리 — 은은한 채움/구분선.
    /// 다크에서는 흰색 기반, 라이트에서는 검정 기반으로 뒤집는다.
    static func fill(_ opacity: Double) -> Color {
        dynamic(
            light: UIColor.black.withAlphaComponent(opacity),
            dark: UIColor.white.withAlphaComponent(opacity)
        )
    }
}
