import SwiftUI

/// 넓은 아이패드 일정 상세의 '지난 만남' 한 줄(1.12.0).
/// 서버·v1 그대로 — 이미 있는 응답만 쓴다:
///  · 이 일정의 사람: 구글 참석자 이메일(event.attendees), Orbit42 참석자(/participants 의 이메일·username), 예약 상대(예약 목록의 손님 이메일·username, 호스트 username)
///  · 관계 궤도: GET /api/v1/people(이메일·회원 username), 사람별 GET /api/v1/people/{id} 의 past
/// 맞추는 기준은 이메일 정확 일치(대소문자 무시)와 username 뿐 — 이름·제목으로 짐작하지 않는다.
enum LastMeeting {
    struct Keys: Equatable {
        var emails: Set<String> = []
        var usernames: Set<String> = []
        var isEmpty: Bool { emails.isEmpty && usernames.isEmpty }
        mutating func add(email: String?, username: String?) {
            if let e = email?.trimmingCharacters(in: .whitespaces).lowercased(), !e.isEmpty { emails.insert(e) }
            if let u = username?.trimmingCharacters(in: .whitespaces).lowercased(), !u.isEmpty { usernames.insert(u) }
        }
    }

    /// 예약 일정의 상대 — 넓은 아이패드 패널이 예약 목록에서 채워 준다(없으면 예약 상대는 빼고 맞춘다)
    struct Counterpart { let email: String?; let username: String? }

    static func keys(event: CalendarEvent, participants: [EventParticipant]?, counterpart: Counterpart?) -> Keys {
        var k = Keys()
        for a in event.attendees where !a.isSelf { k.add(email: a.email, username: a.username) }
        for p in participants ?? [] { k.add(email: p.email, username: p.username) }
        if let counterpart { k.add(email: counterpart.email, username: counterpart.username) }
        return k
    }

    static func matches(_ c: Contact, _ k: Keys) -> Bool {
        if let e = c.email?.lowercased(), k.emails.contains(e) { return true }
        if let u = c.member?.username.lowercased(), k.usernames.contains(u) { return true }
        return false
    }

    struct Found { let name: String; let date: Date; let title: String? }

    /// 이 일정보다 앞선 가장 최근 만남(같은 시각 = 이 일정 자신은 뺀다)
    static func latest(before start: Date, in past: [ContactMeeting]) -> (Date, String?)? {
        past.compactMap { m -> (Date, String?)? in
            guard let d = m.startDate, d < start.addingTimeInterval(-60) else { return nil }
            return (d, m.title)
        }.max { $0.0 < $1.0 }
    }

    static func text(_ best: Found, others: Int, eventStart: Date) -> String {
        let cal = Calendar(identifier: .gregorian)
        let f = DateFormatter()
        f.locale = Locale(identifier: "ko_KR")
        f.timeZone = .current
        f.dateFormat = cal.component(.year, from: best.date) == cal.component(.year, from: eventStart) ? "M월 d일" : "yyyy년 M월 d일"
        let title = best.title?.trimmingCharacters(in: .whitespaces).nilIfEmpty
        var s = "지난 만남 · \(f.string(from: best.date)) \(title ?? "")(\(best.name))"
        if title == nil { s = "지난 만남 · \(f.string(from: best.date)) (\(best.name))" }
        if others > 0 { s += " 외 \(others)명" }
        return s
    }
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}

private struct BookingCounterpartKey: EnvironmentKey {
    static let defaultValue: ((String) -> LastMeeting.Counterpart?)? = nil
}

extension EnvironmentValues {
    /// 예약 id → 상대(손님 이메일·username 또는 호스트 username). 넓은 아이패드 패널에서만 값이 있다.
    var bookingCounterpart: ((String) -> LastMeeting.Counterpart?)? {
        get { self[BookingCounterpartKey.self] }
        set { self[BookingCounterpartKey.self] = newValue }
    }
}

/// 상세 패널의 한 줄. 맞는 사람이 없거나 앞선 만남이 없거나 받기에 실패하면 아무것도 그리지 않는다.
/// 사람별 상세는 이 일정을 연 동안 최대 3명, 한 번씩만 부른다(뷰가 일정마다 새로 만들어져 캐시도 일정마다).
@MainActor
@Observable
final class LastMeetingModel {
    private(set) var line: String?
    private var details: [String: ContactDetailResponse] = [:]
    private var failed: Set<String> = []
    private var lastKeys: LastMeeting.Keys?

    func load(event: CalendarEvent, keys: LastMeeting.Keys, people: PeopleStore) async {
        guard !keys.isEmpty, keys != lastKeys else { return }
        lastKeys = keys
        if people.data == nil { await people.reload() }
        let candidates = (people.people + people.archived).filter { LastMeeting.matches($0, keys) }
        guard !candidates.isEmpty else { line = nil; return }
        // 최근에 만난 사람부터 3명만 자세히 본다
        let ordered = candidates.sorted {
            ($0.lastMetAt.flatMap(APIDateParser.parse) ?? .distantPast) > ($1.lastMetAt.flatMap(APIDateParser.parse) ?? .distantPast)
        }
        var found: [LastMeeting.Found] = []
        for c in ordered.prefix(3) {
            if failed.contains(c.id) { continue }
            if details[c.id] == nil {
                do { details[c.id] = try await people.detail(c.id) } catch { failed.insert(c.id); continue }
            }
            guard let d = details[c.id], let (date, title) = LastMeeting.latest(before: event.startAt, in: d.past) else { continue }
            found.append(.init(name: c.name, date: date, title: title))
        }
        // 3명 밖은 목록의 마지막 만남 날짜로만 센다(이 일정보다 앞선 것)
        let beyond = ordered.dropFirst(3).filter {
            ($0.lastMetAt.flatMap(APIDateParser.parse)).map { $0 < event.startAt.addingTimeInterval(-60) } ?? false
        }.count
        guard let best = found.max(by: { $0.date < $1.date }) else { line = nil; return }
        line = LastMeeting.text(best, others: found.count - 1 + beyond, eventStart: event.startAt)
    }
}
