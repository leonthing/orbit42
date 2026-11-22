import SwiftUI

/// 자산 탭 — "시간 = 돈"을 금융앱처럼 보여준다.
/// 시급 기준(월급/시급 입력)으로 내 1시간의 가치를 환산하고,
/// 이번 주 시간 사용을 수입/투자/소비/생활 버킷으로 분석한다.
struct AssetView: View {
    @Environment(TabRouter.self) private var router
    @Environment(AuthViewModel.self) private var auth
    @State private var viewModel = AssetViewModel()
    @State private var showingSettingsSheet = false
    @State private var showingGoalsSheet = false
    @State private var showingBucketMapSheet = false
    /// 기본 4장 아래 나머지 카드 펼침 (개선-37)
    @State private var showingMore = false
    /// '번 돈' 카드 주·월·년 — 다시 열어도 유지 (1.8.0)
    @AppStorage("assetEarnPeriod") private var earnPeriodRaw = EarnPeriod.month.rawValue

    var body: some View {
        NavigationStack {
            ZStack {
                Theme.background.ignoresSafeArea()
                content
                    .readableWidth()
            }
            .navigationTitle("리포트")
            .navigationBarTitleDisplayMode(.inline)
            .sheet(isPresented: $showingSettingsSheet) {
                AssetSettingsSheet(viewModel: viewModel)
            }
            .sheet(isPresented: $showingBucketMapSheet) {
                BucketMapSheet(viewModel: viewModel)
            }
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
            // 탭에 들어올 때마다 조용히 새로 계산 — 캘린더 용도·이벤트 분류를
            // 바꾼 뒤 자산 탭이 예전 숫자를 보여주는 혼란을 막는다.
            // (이미 요약이 있으면 그대로 보여주며 뒤에서 갱신)
            .task {
                await viewModel.load(force: viewModel.summary != nil)
                await viewModel.loadGoals()
            }
        }
    }

    // MARK: - 상태별 콘텐츠

    @ViewBuilder
    private var content: some View {
        if let summary = viewModel.summary {
            // 급여를 넣기 전에도 번 돈·판매 현황부터 보여 준다 — 급여 입력은 아래 선택 카드 (개선-37)
            loaded(summary)
        } else if viewModel.isLoading {
            ProgressView().tint(Theme.accent)
        } else if let message = viewModel.errorMessage {
            errorState(message)
        } else {
            Color.clear
        }
    }

    private func errorState(_ message: String) -> some View {
        VStack(spacing: 16) {
            Image(systemName: "wifi.slash")
                .font(.system(size: 36))
                .foregroundStyle(Theme.secondaryText)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(Theme.secondaryText)
                .multilineTextAlignment(.center)
            Button("다시 시도") {
                Task { await viewModel.load(force: true) }
            }
            .buttonStyle(.bordered)
            .tint(Theme.accentText)
        }
        .padding(32)
    }

    // MARK: - 본문

    private func loaded(_ summary: TimeAssetSummary) -> some View {
        ScrollView {
            VStack(spacing: 16) {
                // 기본 4장 — 이번 달 번 돈 · 판매 현황 · 지난주 리포트 · 별점 (개선-37)
                if let business = summary.business {
                    businessCard(business)
                    if let funnel = business.funnel {
                        funnelCard(funnel)
                    }
                }
                if let report = summary.report {
                    // 가입한 뒤 한 주를 다 채우기 전엔 가입 전 주를 보여 주지 않는다 (잃어버린 시간 118시간 같은 첫인상)
                    if signedUpBefore(report.weekStart) {
                        reportCard(report)
                    } else {
                        reportPlaceholder
                    }
                }
                // 완료 후 별점 모아 보기 (1.5.0 A, 나만 봄)
                RatingsCard()

                // 나머지는 '더 보기'로
                Button {
                    withAnimation { showingMore.toggle() }
                } label: {
                    HStack {
                        Text(showingMore ? "접기" : "더 보기")
                            .font(.subheadline.weight(.semibold))
                        Image(systemName: showingMore ? "chevron.up" : "chevron.down")
                            .font(.caption.weight(.semibold))
                    }
                    .foregroundStyle(Theme.accentText)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
                }
                .accessibilityIdentifier("reportMore")

                if showingMore {
                    if summary.incomeType == "freelance" {
                        freelanceHeader(summary)
                    } else if let hourly = summary.hourlyValueKrw {
                        headerCard(
                            title: "내 1시간",
                            hourly: hourly,
                            caption: nil,
                            conversions: summary.conversions
                        )
                    }
                    if let yearRemaining = summary.yearRemaining {
                        yearRemainingCard(yearRemaining)
                    }
                    // '목표'(캘린더 목표)와 '주간 목표'를 한 카드로
                    goalsCard(summary.goals, calendarGoals: viewModel.goals)
                    weekUsageCard(summary)
                    if let actions = summary.actions, !actions.isEmpty {
                        actionsCard(actions)
                    }
                    if summary.trend.count > 1 {
                        trendCard(summary.trend)
                    }
                    tradedCard(summary.traded)
                    if !summary.messages.isEmpty {
                        insightsCard(summary.messages)
                    }
                }

                // 급여 입력은 선택 — 아직 안 넣었으면 맨 아래에
                if summary.hourlyValueKrw == nil, summary.incomeType != "freelance" {
                    payInputCard
                }
            }
            .padding(16)
        }
        .refreshable { await viewModel.load(force: true) }
    }

    /// 급여(월급·시급) 입력 — 넣으면 내 1시간의 가치·시간 사용을 돈으로 환산해 보여 준다 (선택)
    private var payInputCard: some View {
        Button {
            showingSettingsSheet = true
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "wonsign.circle")
                    .font(.title2)
                    .foregroundStyle(Theme.accent)
                VStack(alignment: .leading, spacing: 3) {
                    Text("내 1시간의 가치 알아보기")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.primaryText)
                    Text("월급이나 시급을 넣으면 시간 사용을 돈으로 환산해 보여 드려요 · 선택")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 4)
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)
            }
            .padding(16)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("payInputCard")
    }

    private func card<Content: View>(
        @ViewBuilder _ content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 12, content: content)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Theme.surface)
            .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    // MARK: 1. 헤더 — 내 1시간 / 내 실효 시급

    /// 프리랜서 헤더 — 실효 시급이 계산됐으면 근거 캡션과 함께, 아직이면 안내 카드.
    @ViewBuilder
    private func freelanceHeader(_ summary: TimeAssetSummary) -> some View {
        if let hourly = summary.hourlyValueKrw {
            headerCard(
                title: "내 실효 시급",
                hourly: hourly,
                caption: freelanceCaption(summary.freelance),
                conversions: summary.conversions
            )
        } else {
            freelanceEmptyHeaderCard
        }
    }

    /// "최근 3개월 수입 ₩18,000,000 ÷ 수입 120시간"
    private func freelanceCaption(_ freelance: TimeAssetFreelance?) -> String? {
        guard let freelance else { return nil }
        return "최근 \(freelance.months.count)개월 수입 \(AssetFormat.won(freelance.totalKrw))"
            + " ÷ 수입 \(AssetFormat.hours(freelance.earnHours))시간"
    }

    /// 프리랜서 전환은 됐지만 수입 시간이 부족해 아직 실효 시급이 없는 상태.
    private var freelanceEmptyHeaderCard: some View {
        card {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("내 실효 시급")
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                    Text("아직 계산할 수 없어요")
                        .font(.title3.weight(.bold))
                        .foregroundStyle(Theme.primaryText)
                    Text("월 수입과 수입 시간을 기록하면 실효 시급이 나와요")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer()
                settingsButton
            }
        }
    }

    private var settingsButton: some View {
        Button {
            showingSettingsSheet = true
        } label: {
            Image(systemName: "pencil")
                .foregroundStyle(Theme.secondaryText)
                .padding(8)
                .background(Theme.background.opacity(0.6))
                .clipShape(Circle())
        }
        .accessibilityLabel("자산 설정")
    }

    private func headerCard(
        title: String,
        hourly: Int,
        caption: String?,
        conversions: TimeAssetConversions?
    ) -> some View {
        card {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(title)
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                    Text(AssetFormat.won(hourly))
                        .font(.system(size: 34, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(Theme.primaryText)
                    if let caption {
                        Text(caption)
                            .font(.caption)
                            .monospacedDigit()
                            .foregroundStyle(Theme.secondaryText)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer()
                settingsButton
            }

            if let conv = conversions {
                Divider().overlay(Theme.fill(0.08))
                LazyVGrid(
                    columns: [GridItem(.flexible()), GridItem(.flexible())],
                    spacing: 12
                ) {
                    conversionCell("하루 (8시간)", conv.day)
                    conversionCell("주 (40시간)", conv.week)
                    conversionCell("월 (209시간)", conv.month)
                    conversionCell("연", conv.year)
                }
            }
        }
    }

    private func conversionCell(_ label: String, _ value: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.caption)
                .foregroundStyle(Theme.secondaryText)
            Text(AssetFormat.won(value))
                .font(.callout.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(Theme.primaryText)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: 2. 이번 주 시간 사용

    private func weekUsageCard(_ summary: TimeAssetSummary) -> some View {
        card {
            HStack {
                Text("이번 주 시간 사용")
                    .font(.headline)
                    .foregroundStyle(Theme.primaryText)
                Spacer()
                Button {
                    showingBucketMapSheet = true
                } label: {
                    Label("분류 설정", systemImage: "slider.horizontal.3")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(Theme.secondaryText)
                }
                .accessibilityLabel("시간 분류 설정")
            }

            // 버킷 비율 가로 스택 바
            if summary.scheduledHours > 0 {
                GeometryReader { geo in
                    HStack(spacing: 2) {
                        ForEach(summary.buckets.filter { $0.hours > 0 }) { bucket in
                            bucket.swiftUIColor
                                .frame(width: max(4, geo.size.width * bucket.ratio))
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 5))
                }
                .frame(height: 10)
            }

            VStack(spacing: 10) {
                ForEach(summary.buckets) { bucket in
                    HStack(spacing: 8) {
                        Circle()
                            .fill(bucket.swiftUIColor)
                            .frame(width: 8, height: 8)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(bucket.label)
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Theme.primaryText)
                            Text(bucket.description)
                                .font(.caption2)
                                .foregroundStyle(Theme.secondaryText)
                        }
                        Spacer()
                        VStack(alignment: .trailing, spacing: 1) {
                            HStack(spacing: 6) {
                                Text("\(AssetFormat.hours(bucket.hours))시간")
                                    .font(.subheadline.weight(.semibold))
                                    .monospacedDigit()
                                    .foregroundStyle(Theme.primaryText)
                                Text(AssetFormat.percent(bucket.ratio))
                                    .font(.caption)
                                    .monospacedDigit()
                                    .foregroundStyle(Theme.secondaryText)
                            }
                            if let value = bucket.valueKrw, bucket.hours > 0 {
                                Text(AssetFormat.won(value))
                                    .font(.caption)
                                    .monospacedDigit()
                                    .foregroundStyle(bucket.swiftUIColor)
                            }
                        }
                    }
                    .opacity(bucket.hours > 0 ? 1 : 0.45)
                }
            }

            Text(weekUsageCaption(summary))
                .font(.caption)
                .foregroundStyle(Theme.secondaryText)
        }
    }

    /// 수면 시간이 내려오면 "기록 · 수면(설정) · 그 외 미기록", 구 응답이면 기존 문구.
    private func weekUsageCaption(_ summary: TimeAssetSummary) -> String {
        let recorded = AssetFormat.hours(summary.scheduledHours)
        let unrecorded = AssetFormat.hours(summary.unrecordedHours)
        guard let sleepWeek = summary.sleepHoursPerWeek else {
            return "기록 \(recorded)시간 · 미기록(수면 등) \(unrecorded)시간"
        }
        let sleepPerDay = AssetFormat.hours(summary.sleepHoursPerDay ?? sleepWeek / 7)
        return "기록 \(recorded)시간 · 수면(설정 \(sleepPerDay)시간/일) \(AssetFormat.hours(sleepWeek))시간 · 그 외 미기록 \(unrecorded)시간"
    }

    // MARK: 1.0 시간 비즈니스 — 실제 번 돈

    /// 세 갈래 색 — 앱에 이미 쓰는 색(강조 · 소비 · 생활 버킷)
    static let bookedColor = Theme.accent
    static let manualColor = Color(hexString: "#f59e0b") ?? .orange
    static let salaryColor = Color(hexString: "#64748b") ?? .gray

    private func businessCard(_ business: TimeAssetBusiness) -> some View {
        // 옛 서버(periods 없음)는 월 보기만, 세 갈래 없이 예전 모습
        let period = business.periods == nil ? .month : (EarnPeriod(rawValue: earnPeriodRaw) ?? .month)
        let stat = business.view(period)
        let hasPeriods = business.periods != nil
        return VStack(alignment: .leading, spacing: 10) {
            if hasPeriods {
                Picker("기간", selection: $earnPeriodRaw) {
                    ForEach(EarnPeriod.allCases) { p in
                        Text(p.label).tag(p.rawValue)
                    }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("earnPeriodPicker")
            }

            Text(period.title)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.secondaryText)

            if hasPeriods {
                // 급여는 화면에 있는 동안 1초마다 조금씩 올라간다
                SwiftUI.TimelineView(.periodic(from: .now, by: 1)) { context in
                    let live = Int((business.salary?.accruedSinceAsOf(now: context.date) ?? 0).rounded())
                    VStack(alignment: .leading, spacing: 10) {
                        Text(AssetFormat.won(stat.totalKrw + live))
                            .font(.system(size: 30, weight: .bold))
                            .foregroundStyle(Theme.primaryText)
                            .monospacedDigit()
                            .contentTransition(.numericText())
                            .accessibilityIdentifier("earnTotal")
                        VStack(alignment: .leading, spacing: 4) {
                            earnLine(Self.bookedColor, "Orbit 예약으로 번 돈", stat.bookedKrw)
                            earnLine(Self.manualColor, "일정에 기록한 돈", stat.manualKrw)
                            salaryLine(business.salary, amount: stat.salaryKrw + live)
                        }
                    }
                }
            } else {
                Text(AssetFormat.won(stat.totalKrw))
                    .font(.system(size: 30, weight: .bold))
                    .foregroundStyle(Theme.primaryText)
                    .monospacedDigit()
                if stat.totalKrw > 0 {
                    Text("예약 링크 거래 \(AssetFormat.won(stat.bookedKrw)) · 직접 기록 \(AssetFormat.won(stat.manualKrw))")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                } else {
                    Text("예약 링크 판매와 일정 수익 기록이 여기에 쌓여요.")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                }
            }

            // 미니 바 차트 — 세 갈래를 쌓는다. 0은 얇은 선, 0이 아니면 최소 높이로 작은 금액도 보이게
            // 진행 중인 기간은 '예상 한 달(주)치' 외곽선까지 같은 눈금에 들어가게
            let maxKrw = max(stat.trend.map(\.expectedKrw).max() ?? 0, 1)
            HStack(alignment: .bottom, spacing: stat.trend.count > 8 ? 4 : 8) {
                ForEach(stat.trend) { bar in
                    let isCurrent = bar.key == stat.current || (period == .year && bar.key == business.monthLabel)
                    VStack(spacing: 4) {
                        stackedBar(bar, height: Self.barHeight(bar.krw, max: maxKrw), stacked: hasPeriods)
                            .opacity(isCurrent ? 1 : 0.45)
                            .frame(height: Self.barHeight(bar.expectedKrw, max: maxKrw), alignment: .bottom)
                            .overlay {
                                // 진행 중: 기간이 끝나면 쌓일 급여까지 흐린 점선 외곽선 (숫자는 쌓인 만큼만)
                                if hasPeriods, bar.salaryExpectedKrw != nil, bar.expectedKrw > bar.krw {
                                    RoundedRectangle(cornerRadius: 3)
                                        .strokeBorder(Self.salaryColor.opacity(0.7), style: StrokeStyle(lineWidth: 1, dash: [3, 2]))
                                        .accessibilityIdentifier("expectedOutline")
                                }
                            }
                        Text(period.barLabel(bar.key))
                            .font(.system(size: 9, weight: isCurrent ? .semibold : .regular))
                            .foregroundStyle(isCurrent ? Theme.primaryText : Theme.secondaryText)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(period.barLabel(bar.key)) \(AssetFormat.won(bar.krw))")
                }
            }
            .frame(height: 62)
            .padding(.top, 4)

            // 점선 막대가 있을 때만 범례 한 줄
            if hasPeriods, stat.trend.contains(where: { $0.salaryExpectedKrw != nil && $0.expectedKrw > $0.krw }) {
                Text(period == .week ? "점선: 이번 주 끝까지 쌓일 급여" : "점선: 이번 달 끝까지 쌓일 급여")
                    .font(.caption2)
                    .foregroundStyle(Theme.secondaryText)
                    .accessibilityIdentifier("expectedLegend")
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    private func earnLine(_ color: Color, _ label: String, _ krw: Int) -> some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(label)
            Spacer(minLength: 8)
            Text(AssetFormat.won(krw))
                .monospacedDigit()
                .foregroundStyle(Theme.primaryText)
        }
        .font(.caption)
        .foregroundStyle(Theme.secondaryText)
    }

    @ViewBuilder
    private func salaryLine(_ salary: TimeAssetBusiness.Salary?, amount: Int) -> some View {
        if salary?.monthlyKrw != nil {
            earnLine(Self.salaryColor, "급여로 쌓인 돈", amount)
                .contentTransition(.numericText())
        } else {
            Button {
                showingSettingsSheet = true
            } label: {
                HStack(spacing: 6) {
                    Circle().fill(Self.salaryColor).frame(width: 7, height: 7)
                    Text("급여로 쌓인 돈")
                    Spacer(minLength: 8)
                    Text(salary?.status == "freelance" ? "월급·시급을 설정하면 자동으로 쌓여요" : "급여 설정하면 자동으로 쌓여요")
                        .foregroundStyle(Theme.accentText)
                    Image(systemName: "chevron.right").font(.caption2).foregroundStyle(Theme.accentText)
                }
                .font(.caption)
                .foregroundStyle(Theme.secondaryText)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("salarySetup")
        }
    }

    /// 아래부터 급여 · 일정 기록 · Orbit 예약 순으로 쌓는다 (0인 갈래는 빠짐)
    @ViewBuilder
    private func stackedBar(_ bar: TimeAssetBusiness.PeriodStat.Bar, height: CGFloat, stacked: Bool) -> some View {
        if !stacked || bar.krw <= 0 {
            RoundedRectangle(cornerRadius: 3)
                .fill(bar.krw > 0 ? Self.bookedColor : Theme.fill(0.15))
                .frame(height: height)
        } else {
            let parts: [(Int, Color)] = [
                (bar.bookedKrw, Self.bookedColor),
                (bar.manualKrw, Self.manualColor),
                (bar.salaryKrw, Self.salaryColor),
            ].filter { $0.0 > 0 }
            VStack(spacing: 1) {
                ForEach(parts.indices, id: \.self) { i in
                    Rectangle()
                        .fill(parts[i].1)
                        .frame(height: max(2, (height - CGFloat(parts.count - 1)) * CGFloat(parts[i].0) / CGFloat(bar.krw)))
                }
            }
            .frame(height: height, alignment: .bottom)
            .clipShape(RoundedRectangle(cornerRadius: 3))
        }
    }

    /// 0 → 3pt 선, 0보다 크면 최소 12pt (가장 큰 막대 대비 아주 작아도 0과 구분), 최대 44pt
    static func barHeight(_ krw: Int, max maxKrw: Int) -> CGFloat {
        guard krw > 0 else { return 3 }
        return Swift.max(12, 44 * CGFloat(krw) / CGFloat(Swift.max(maxKrw, 1)))
    }

    // MARK: 1.1 이번 주 판매 현황

    private func funnelCard(_ funnel: TimeAssetFunnel) -> some View {
        let totalHours = funnel.openHours + funnel.bookedHours
        let soldRatio = totalHours > 0 ? funnel.bookedHours / totalHours : 0
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("이번 주 판매 현황")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)
                Spacer()
                Text("\(AssetFormat.percent(soldRatio)) 판매")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(soldRatio > 0 ? .green : Theme.secondaryText)
            }

            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.fill(0.08))
                    Capsule()
                        .fill(Color.green)
                        .frame(width: max(soldRatio > 0 ? 4 : 0, proxy.size.width * soldRatio))
                }
            }
            .frame(height: 6)

            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("열린 시간")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                    Text("\(AssetFormat.hours(funnel.openHours))시간")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.primaryText)
                        .monospacedDigit()
                }
                Spacer()
                VStack(alignment: .leading, spacing: 2) {
                    Text("예약됨")
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                    Text("\(AssetFormat.hours(funnel.bookedHours))시간 · \(AssetFormat.won(funnel.bookedKrw))")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.primaryText)
                        .monospacedDigit()
                }
            }

            if funnel.unsoldValueKrw > 0 {
                HStack {
                    Text("아직 안 팔린 시간 \(AssetFormat.won(funnel.unsoldValueKrw))어치")
                        .font(.caption)
                        .foregroundStyle(.orange)
                    Spacer()
                    Button {
                        router.selection = .profile
                    } label: {
                        Text("프로필 공유")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.accentText)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(Theme.accent.opacity(0.15), in: Capsule())
                    }
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    // MARK: 1.4 목표 캘린더 진행

    private func calendarGoalsList(_ goals: [CalendarGoal]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(goals) { goal in
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(goal.displayColor)
                            .frame(width: 8, height: 8)
                        Text(goal.title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Theme.primaryText)
                            .lineLimit(1)
                        if goal.achieved {
                            Image(systemName: "checkmark.seal.fill")
                                .font(.caption)
                                .foregroundStyle(.green)
                        }
                        Spacer(minLength: 0)
                        if let deadlineText = goal.deadlineText {
                            Text(deadlineText)
                                .font(.caption.weight(.medium))
                                .foregroundStyle(
                                    (goal.daysLeft ?? 1) < 0 ? .orange : Theme.secondaryText
                                )
                        }
                    }

                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text("\(AssetFormat.hours(goal.spentHours))시간")
                            .font(.title3.weight(.bold))
                            .foregroundStyle(Theme.primaryText)
                            .monospacedDigit()
                        if let target = goal.targetHours {
                            Text("/ \(AssetFormat.hours(target))시간")
                                .font(.subheadline)
                                .foregroundStyle(Theme.secondaryText)
                                .monospacedDigit()
                        }
                        Spacer(minLength: 0)
                        if let ratio = goal.ratio {
                            Text(AssetFormat.percent(ratio))
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(goal.achieved ? .green : Theme.accentText)
                                .monospacedDigit()
                        }
                    }

                    if let ratio = goal.ratio {
                        GeometryReader { proxy in
                            ZStack(alignment: .leading) {
                                Capsule().fill(Theme.fill(0.08))
                                Capsule()
                                    .fill(goal.achieved ? Color.green : goal.displayColor)
                                    .frame(width: max(4, proxy.size.width * ratio))
                            }
                        }
                        .frame(height: 6)
                    }

                    Text(goalCaption(goal))
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)

                    if goal.achieved {
                        Button {
                            Task { await viewModel.archiveGoal(goal) }
                        } label: {
                            Text("목표 달성 · 아카이브하기")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.green)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(Color.green.opacity(0.15), in: Capsule())
                        }
                        .padding(.top, 2)
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.fill(0.04), in: RoundedRectangle(cornerRadius: 12))
            }
        }
    }

    /// 페이스 안내 — 남은 기한 안에 목표를 채우려면 주당 몇 시간이 필요한지.
    private func goalCaption(_ goal: CalendarGoal) -> String {
        if goal.achieved { return "목표를 채웠어요. 축하해요!" }
        if let needed = goal.neededWeeklyHours, needed > 0 {
            let pace = goal.weeklyPaceHours ?? 0
            let status = pace >= needed ? "지금 속도면 충분해요" : "지금보다 조금 더 필요해요"
            return "주 \(AssetFormat.hours(needed))시간이면 기한 내 달성 · 현재 주 \(AssetFormat.hours(pace))시간 — \(status)"
        }
        if let remaining = goal.remainingHours, remaining > 0 {
            return "\(AssetFormat.hours(remaining))시간 남았어요 · 현재 주 \(AssetFormat.hours(goal.weeklyPaceHours ?? 0))시간 페이스"
        }
        return "이 캘린더에 쌓인 시간이에요 · 주 \(AssetFormat.hours(goal.weeklyPaceHours ?? 0))시간 페이스"
    }

    // MARK: 1.5 남은 시간 자산

    /// 큰 금액 축약 — 1억 이상은 "₩9.7억", 1만 이상은 "₩3,200만".
    private func compactWon(_ value: Int) -> String {
        if value >= 100_000_000 {
            let eok = Double(value) / 100_000_000
            return eok >= 100 ? "₩\(Int(eok.rounded()))억" : "₩\(String(format: "%.1f", eok))억"
        }
        if value >= 10_000_000 {
            return "₩\(AssetFormat.grouped(value / 10_000))만"
        }
        return AssetFormat.won(value)
    }

    private func yearRemainingCard(_ year: TimeAssetYearRemaining) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("올해 남은 시간")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.secondaryText)
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("약 \(AssetFormat.grouped(year.remainingAwakeHours))시간")
                    .font(.title2.weight(.bold))
                    .foregroundStyle(Theme.primaryText)
                    .monospacedDigit()
                if let value = year.remainingValueKrw {
                    Text("≈ \(compactWon(value))")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.accentText)
                }
            }
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.fill(0.08))
                    Capsule()
                        .fill(Theme.accent)
                        .frame(width: max(4, proxy.size.width * year.progressRatio))
                }
            }
            .frame(height: 5)
            Text("\(String(year.year))년이 \(Int(year.progressRatio * 100))% 지났어요 · 수면 제외 — 남은 시간을 어디에 쓸지가 올해의 자산을 정해요.")
                .font(.caption)
                .foregroundStyle(Theme.secondaryText)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    // MARK: 1.6 지난주 리포트

    /// 그 주가 시작되기 전에 가입했는지 — 가입일을 모르면(옛 서버) 그대로 보여 준다
    private func signedUpBefore(_ weekStartISO: String) -> Bool {
        guard let raw = auth.user?.createdAt, let created = AssetFormat.weekStartDate(raw),
              let weekStart = AssetFormat.weekStartDate(weekStartISO) else { return true }
        return created <= weekStart
    }

    private var reportPlaceholder: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("지난주 리포트")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.secondaryText)
            Text("첫 주가 지나면 지난주 리포트가 여기 생겨요")
                .font(.subheadline)
                .foregroundStyle(Theme.primaryText)
            Text("한 주 동안의 투자 시간·수입을 지난주와 견줘서 보여 드려요.")
                .font(.caption)
                .foregroundStyle(Theme.secondaryText)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
        .accessibilityIdentifier("reportPlaceholder")
    }

    private func reportCard(_ report: TimeAssetWeeklyReport) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("지난주 리포트")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)
                Spacer()
                Text(AssetFormat.weekRangeLabel(report.weekStart))
                    .font(.caption)
                    .foregroundStyle(Theme.secondaryText)
            }

            if let earned = report.earnedKrw {
                reportRow(
                    label: "수입",
                    value: AssetFormat.won(earned),
                    delta: report.deltaEarnedKrw.map { d in
                        (text: "\(d >= 0 ? "+" : "−")\(AssetFormat.won(abs(d)))", positiveIsGood: true, raw: d)
                    }
                )
            }
            reportRow(
                label: "투자 시간",
                value: "\(AssetFormat.hours(report.investHours))시간",
                delta: (
                    text: "\(report.deltaInvestHours >= 0 ? "+" : "−")\(AssetFormat.hours(abs(report.deltaInvestHours)))시간",
                    positiveIsGood: true,
                    raw: report.deltaInvestHours == 0 ? 0 : (report.deltaInvestHours > 0 ? 1 : -1)
                )
            )
            reportRow(
                label: "잃어버린 시간",
                value: "\(AssetFormat.hours(report.lostHours))시간",
                delta: (
                    text: "\(report.deltaLostHours >= 0 ? "+" : "−")\(AssetFormat.hours(abs(report.deltaLostHours)))시간",
                    positiveIsGood: false,
                    raw: report.deltaLostHours == 0 ? 0 : (report.deltaLostHours > 0 ? 1 : -1)
                )
            )
        }
        .padding(16)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    private func reportRow(
        label: String,
        value: String,
        delta: (text: String, positiveIsGood: Bool, raw: Int)?
    ) -> some View {
        HStack {
            Text(label)
                .font(.subheadline)
                .foregroundStyle(Theme.secondaryText)
            Spacer()
            Text(value)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.primaryText)
                .monospacedDigit()
            if let delta, delta.raw != 0 {
                let improved = (delta.raw > 0) == delta.positiveIsGood
                Text(delta.text)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(improved ? .green : .orange)
                    .monospacedDigit()
            }
        }
    }

    // MARK: 1.7 주간 목표

    @ViewBuilder
    /// 목표 — 이번 주 수입·투자 시간 목표 + 캘린더 목표(목표 시간)를 한 카드에 (개선-37)
    private func goalsCard(_ goals: TimeAssetGoals?, calendarGoals: [CalendarGoal]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("목표")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)
                Spacer()
                Button {
                    showingGoalsSheet = true
                } label: {
                    Text(goals == nil ? "목표 설정" : "수정")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Theme.accentText)
                }
            }

            if let goals {
                if let target = goals.earnKrw, target > 0 {
                    goalGauge(
                        label: "수입",
                        progressText: "\(AssetFormat.won(goals.progressEarnKrw)) / \(AssetFormat.won(target))",
                        ratio: min(1, Double(goals.progressEarnKrw) / Double(target))
                    )
                }
                if let target = goals.investHours, target > 0 {
                    goalGauge(
                        label: "투자 시간",
                        progressText: "\(AssetFormat.hours(goals.progressInvestHours)) / \(AssetFormat.hours(target))시간",
                        ratio: min(1, goals.progressInvestHours / target)
                    )
                }
            } else if calendarGoals.isEmpty {
                Text("이번 주 수입·투자 시간 목표를 정하면 진행률이 여기 표시돼요.")
                    .font(.footnote)
                    .foregroundStyle(Theme.secondaryText)
            }
            if !calendarGoals.isEmpty {
                calendarGoalsList(calendarGoals)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
        .sheet(isPresented: $showingGoalsSheet) {
            WeeklyGoalsSheet(viewModel: viewModel)
        }
    }

    private func goalGauge(label: String, progressText: String, ratio: Double) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text(label)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(Theme.primaryText)
                Spacer()
                Text(progressText)
                    .font(.caption)
                    .foregroundStyle(Theme.secondaryText)
                    .monospacedDigit()
            }
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.fill(0.08))
                    Capsule()
                        .fill(ratio >= 1 ? Color.green : Theme.accent)
                        .frame(width: max(4, proxy.size.width * ratio))
                }
            }
            .frame(height: 6)
        }
    }

    // MARK: 2.5 행동 추천 — 진단을 다음 행동으로

    private func actionsCard(_ actions: [TimeAssetAction]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("이렇게 활용해 보세요")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.secondaryText)

            ForEach(actions) { action in
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        Image(systemName: action.systemImage)
                            .font(.subheadline)
                            .foregroundStyle(Theme.accentText)
                        Text(action.title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Theme.primaryText)
                    }
                    Text(action.body)
                        .font(.footnote)
                        .foregroundStyle(Theme.secondaryText)
                        .fixedSize(horizontal: false, vertical: true)
                    Button {
                        perform(action)
                    } label: {
                        Text(action.ctaLabel)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Theme.accentText)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 7)
                            .background(Theme.accent.opacity(0.15), in: Capsule())
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.fill(0.04), in: RoundedRectangle(cornerRadius: 12))
            }
        }
        .padding(16)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
    }

    /// 추천 카드 CTA — 대상 탭/시트로 이동.
    private func perform(_ action: TimeAssetAction) {
        switch action.target {
        case "slots":
            router.bookingsSectionRequest = "links"
            router.selection = .bookings
        case "calendar":
            router.selection = .calendar
        case "profile":
            router.selection = .profile
        case "asset-settings":
            showingSettingsSheet = true
        default:
            break
        }
    }

    // MARK: 3. 4주 추이

    private func trendCard(_ trend: [TimeAssetTrendWeek]) -> some View {
        card {
            Text("4주 추이")
                .font(.headline)
                .foregroundStyle(Theme.primaryText)

            let maxTotal = max(trend.map(\.totalHours).max() ?? 1, 1)
            HStack(alignment: .bottom, spacing: 16) {
                ForEach(trend) { week in
                    VStack(spacing: 6) {
                        VStack(spacing: 0) {
                            Spacer(minLength: 0)
                            // 서버 버킷 순서(수입→투자→소비→생활)를 색으로 누적
                            ForEach(bucketOrder, id: \.key) { meta in
                                let hours = week.hoursByBucket[meta.key] ?? 0
                                if hours > 0 {
                                    meta.color
                                        .frame(height: max(2, 110 * hours / maxTotal))
                                }
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .frame(height: 110, alignment: .bottom)
                        .clipShape(RoundedRectangle(cornerRadius: 4))

                        Text(AssetFormat.weekLabel(week.weekStart))
                            .font(.caption2)
                            .monospacedDigit()
                            .foregroundStyle(Theme.secondaryText)
                    }
                }
            }
        }
    }

    private var bucketOrder: [(key: String, color: Color)] {
        let colors = Dictionary(
            uniqueKeysWithValues: (viewModel.summary?.buckets ?? []).map {
                ($0.key, $0.swiftUIColor)
            }
        )
        return ["earn", "invest", "spend", "life"].map {
            ($0, colors[$0] ?? Theme.accent)
        }
    }

    // MARK: 4. 시간 거래

    private func tradedCard(_ traded: TimeAssetTraded) -> some View {
        card {
            Text("시간 거래")
                .font(.headline)
                .foregroundStyle(Theme.primaryText)
            HStack(spacing: 0) {
                tradedCell("판매된 시간", "\(AssetFormat.hours(traded.totalHours))시간")
                tradedCell("누적 거래액", AssetFormat.won(traded.totalKrw))
                tradedCell("예약", "\(traded.totalBookings)건")
            }
            if let implied = traded.impliedHourlyKrw {
                Divider().overlay(Theme.fill(0.08))
                HStack {
                    Text("판매 단가")
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                    Spacer()
                    Text("\(AssetFormat.won(implied))/시간")
                        .font(.subheadline.weight(.semibold))
                        .monospacedDigit()
                        .foregroundStyle(Theme.primaryText)
                    if let ratio = traded.vsIncomeRatio {
                        Text("내 시급의 \(String(format: "%.1f", ratio))배")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.accentText)
                    }
                }
            }
        }
    }

    private func tradedCell(_ label: String, _ value: String) -> some View {
        VStack(spacing: 3) {
            Text(label)
                .font(.caption)
                .foregroundStyle(Theme.secondaryText)
            Text(value)
                .font(.callout.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(Theme.primaryText)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: 5. 인사이트

    private func insightsCard(_ messages: [String]) -> some View {
        card {
            Text("인사이트")
                .font(.headline)
                .foregroundStyle(Theme.primaryText)
            ForEach(messages, id: \.self) { message in
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "lightbulb.fill")
                        .font(.footnote)
                        .foregroundStyle(Color(red: 0xF5 / 255, green: 0x9E / 255, blue: 0x0B / 255))
                        .padding(.top, 2)
                    Text(message)
                        .font(.subheadline)
                        .foregroundStyle(Theme.primaryText.opacity(0.9))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }
}

#Preview {
    AssetView()
        .tint(Theme.accent)
}
