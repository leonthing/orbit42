import SwiftUI
import UIKit

/// 하루 보기 일정 블록 색 (1.11.0 #5, 11/22 PO) — 웹 WeekCalendar `solidBg`·완료 모양과 같은 규칙.
/// - 진행 중: 캘린더 색을 흰 글자 대비 4.6:1 이 될 때까지 검정 쪽으로 5%씩 섞는다(밝은 노랑·초록 위 흰 글자가 2점대였다).
/// - 완료: 통째 반투명(0.55, 대비 2~3) 대신 바탕만 그 색 30% + 배경 70%, 글자는 진하게(라이트 = 캘린더 색 62% + 검정에서 4.5:1 까지 더 진하게, 다크 = 흰 80%).
enum BlockPalette {
    /// 진행 중 블록 바탕 — 흰 글자 4.6:1 이상
    static func solid(_ color: Color) -> Color {
        let (r, g, b) = rgb(color)
        var k: CGFloat = 0
        while k <= 0.9 + 0.0001 {
            let c = (r * (1 - k), g * (1 - k), b * (1 - k))
            // 웹과 같게 0~255 로 반올림한 값으로 잰다
            let q = (round(c.0 * 255) / 255, round(c.1 * 255) / 255, round(c.2 * 255) / 255)
            if 1.05 / (luminance(q) + 0.05) >= 4.6 { return Color(red: q.0, green: q.1, blue: q.2) }
            k += 0.05
        }
        return .black
    }

    /// 완료 블록 바탕 — solid 30% + 화면 배경 70% (라이트·다크 배경을 따라 섞는다)
    static func doneBackground(_ color: Color) -> Color {
        let s = rgb(solid(color))
        return Color(UIColor { trait in
            let bg = rgb(Theme.background, trait: trait)
            return UIColor(red: s.0 * 0.3 + bg.0 * 0.7, green: s.1 * 0.3 + bg.1 * 0.7, blue: s.2 * 0.3 + bg.2 * 0.7, alpha: 1)
        })
    }

    /// 완료 블록 글자 — 라이트: 캘린더 색 62% + 검정에서 시작해 완료 바탕 위 4.5:1 이 될 때까지 더 진하게
    /// (밝은 초록·주황은 62% 로는 3.2 정도였다), 다크: 흰 80%
    static func doneText(_ color: Color) -> Color {
        let c = rgb(color)
        let bgColor = doneBackground(color)
        return Color(UIColor { trait in
            if trait.userInterfaceStyle == .dark { return UIColor.white.withAlphaComponent(0.8) }
            let bg = rgb(bgColor, trait: trait)
            var f: CGFloat = 0.62
            while f > 0.05 {
                let t = (c.0 * f, c.1 * f, c.2 * f)
                if contrast(t, bg) >= 4.5 { return UIColor(red: t.0, green: t.1, blue: t.2, alpha: 1) }
                f -= 0.05
            }
            return .black
        })
    }

    // MARK: - 색 계산

    static func rgb(_ color: Color, trait: UITraitCollection = .current) -> (CGFloat, CGFloat, CGFloat) {
        let ui = UIColor(color).resolvedColor(with: trait)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        if !ui.getRed(&r, green: &g, blue: &b, alpha: &a) {
            var w: CGFloat = 0
            ui.getWhite(&w, alpha: &a)
            return (w, w, w)
        }
        return (min(max(r, 0), 1), min(max(g, 0), 1), min(max(b, 0), 1))
    }

    static func luminance(_ c: (CGFloat, CGFloat, CGFloat)) -> CGFloat {
        func f(_ v: CGFloat) -> CGFloat { v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        return 0.2126 * f(c.0) + 0.7152 * f(c.1) + 0.0722 * f(c.2)
    }

    static func contrast(_ a: (CGFloat, CGFloat, CGFloat), _ b: (CGFloat, CGFloat, CGFloat)) -> CGFloat {
        let la = luminance(a), lb = luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }
}
