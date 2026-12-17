import SwiftUI
import UIKit

/// 아이패드 넓은 배치(1.12.0) 공통.
/// 아이패드이면서 가로 크기 등급이 regular 일 때만 켠다 — 아이폰(맥스 가로 포함)은 늘 기존 배치.
/// 화면 분할·슬라이드 오버로 좁아지면(compact) 그 자리에서 아이폰 배치로 돌아간다.
enum IPadLayout {
    static var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
}

private struct WideIPadKey: EnvironmentKey { static let defaultValue = false }
/// 예약 목록에서 고른 예약을 오른쪽 칸으로 — 넓은 아이패드에서만 값이 있다(없으면 기존처럼 push).
private struct BookingSplitSelectKey: EnvironmentKey { static let defaultValue: ((BookingDetailTarget) -> Void)? = nil }

extension EnvironmentValues {
    /// 넓은 아이패드 배치 안인지
    var wideIPad: Bool {
        get { self[WideIPadKey.self] }
        set { self[WideIPadKey.self] = newValue }
    }
    var bookingSplitSelect: ((BookingDetailTarget) -> Void)? {
        get { self[BookingSplitSelectKey.self] }
        set { self[BookingSplitSelectKey.self] = newValue }
    }
}
