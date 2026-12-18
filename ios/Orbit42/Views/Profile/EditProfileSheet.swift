import PhotosUI
import SwiftUI
import UIKit

/// 프로필 편집 시트 — 아바타 / 이름 / 소개(500자) / 생년월일 / 소셜 링크 / 관심사.
/// - 아바타: 선택 즉시 JPEG 리사이즈(긴 변 1024, 품질 0.85) 후
///   `POST /api/v1/me/avatar` 업로드, 제거는 `DELETE /api/v1/me/avatar`.
/// - 나머지: 저장 시 바뀐 필드만 `PATCH /api/v1/me` → 응답 user 로 AuthViewModel 갱신.
struct EditProfileSheet: View {
    @Environment(AuthViewModel.self) private var auth
    @Environment(\.dismiss) private var dismiss

    let user: User

    @State private var displayName: String
    @State private var bio: String
    @State private var hasBirthDate: Bool
    @State private var birthDate: Date
    /// 연락 정보 고치는 중인 값 — 허용 계정만(nil 이면 칸 없음)
    @State private var contactDraft: ContactInfo? = ContactStore.shared.info
    @State private var socialLinks: [String: String]
    @State private var interests: [String]
    @State private var newInterest = ""

    @State private var photoItem: PhotosPickerItem?
    @State private var isUploadingAvatar = false
    /// 공유(OG) 헤더 이미지
    @State private var sharePhotoItem: PhotosPickerItem?
    @State private var isUploadingShareImage = false
    @State private var isSaving = false
    @State private var errorMessage: String?

    private static let bioLimit = 500
    private static let interestsLimit = 10

    private static let birthDateFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd"
        formatter.locale = Locale(identifier: "en_US_POSIX")
        return formatter
    }()

    init(user: User) {
        self.user = user
        _displayName = State(initialValue: user.displayName ?? "")
        _bio = State(initialValue: user.bio ?? "")
        let parsedBirth = user.birthDate.flatMap { Self.birthDateFormatter.date(from: $0) }
        _hasBirthDate = State(initialValue: parsedBirth != nil)
        _birthDate = State(
            initialValue: parsedBirth
                ?? Calendar.current.date(from: DateComponents(year: 1990, month: 1, day: 1))
                ?? Date()
        )
        _socialLinks = State(initialValue: user.socialLinks ?? [:])
        _interests = State(initialValue: user.interests ?? [])
    }

    /// 아바타 업로드/제거 후에는 auth.user 가 최신이므로 그쪽을 우선한다.
    private var currentUser: User { auth.user ?? user }

    private var isBusy: Bool { isSaving || isUploadingAvatar }

    private var canSave: Bool {
        !displayName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isBusy && hasChanges
    }

    var body: some View {
        NavigationStack {
            Form {
                // 12/17 정리: 남에게 보이는 내 것만 — 생년월일은 설정 › 계정으로
                avatarSection
                shareHeaderSection
                nameSection
                bioSection
                interestsSection
                socialLinksSection
                contactSection
                pageStyleSection

                if let errorMessage {
                    Section {
                        Text(errorMessage)
                            .font(.footnote)
                            .foregroundStyle(.red)
                    }
                    .listRowBackground(Theme.surface)
                }
            }
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.background)
            .navigationTitle("프로필 편집")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                // 전화번호 키패드에는 return 이 없다 — 키보드 위 '완료'로 내린다
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("완료") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
                        .accessibilityIdentifier("keyboardDone")
                }
                ToolbarItem(placement: .cancellationAction) {
                    Button("취소") { dismiss() }
                        .disabled(isSaving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    if isSaving {
                        ProgressView()
                            .tint(Theme.accent)
                    } else {
                        Button("저장") { save() }
                            .fontWeight(.semibold)
                            .disabled(!canSave)
                    }
                }
            }
            .onChange(of: bio) { _, newValue in
                if newValue.count > Self.bioLimit {
                    bio = String(newValue.prefix(Self.bioLimit))
                }
            }
            .onChange(of: photoItem) { _, newItem in
                if let newItem {
                    uploadAvatar(newItem)
                }
            }
            .interactiveDismissDisabled(isBusy)
        }
    }

    // MARK: - 아바타

    private var avatarSection: some View {
        Section("프로필 사진") {
            HStack(spacing: 16) {
                avatarImage
                VStack(alignment: .leading, spacing: 10) {
                    PhotosPicker(selection: $photoItem, matching: .images) {
                        Label("사진 변경", systemImage: "photo")
                            .font(.subheadline)
                    }
                    .disabled(isBusy)

                    if currentUser.avatarURL != nil {
                        Button(role: .destructive) {
                            removeAvatar()
                        } label: {
                            Label("사진 제거", systemImage: "trash")
                                .font(.subheadline)
                        }
                        .disabled(isBusy)
                    }
                }
                Spacer()
                if isUploadingAvatar {
                    ProgressView()
                        .tint(Theme.accent)
                }
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(Theme.surface)
    }

    private var avatarImage: some View {
        AsyncImage(url: currentUser.avatarURL) { phase in
            if let image = phase.image {
                image.resizable().scaledToFill()
            } else {
                ZStack {
                    Theme.accent.opacity(0.25)
                    Text(String(currentUser.preferredName.prefix(1)).uppercased())
                        .font(.title2.weight(.semibold))
                        .foregroundStyle(Theme.accent)
                }
            }
        }
        .frame(width: 64, height: 64)
        .clipShape(Circle())
    }

    // MARK: - 공유 헤더 이미지 (OG)

    private var shareHeaderSection: some View {
        Section {
            if let urlString = currentUser.shareImageUrl, let url = URL(string: urlString) {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        ZStack {
                            Theme.fill(0.05)
                            ProgressView().tint(Theme.secondaryText)
                        }
                    }
                }
                .frame(maxWidth: .infinity)
                .frame(height: 120)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .listRowSeparator(.hidden)
            }

            PhotosPicker(selection: $sharePhotoItem, matching: .images) {
                HStack {
                    Label(
                        currentUser.shareImageUrl == nil ? "이미지 선택" : "이미지 바꾸기",
                        systemImage: "photo.badge.plus"
                    )
                    .foregroundStyle(Theme.accentText)
                    Spacer()
                    if isUploadingShareImage {
                        ProgressView().tint(Theme.secondaryText)
                    }
                }
            }
            .disabled(isUploadingShareImage)
            .onChange(of: sharePhotoItem) { _, newItem in
                if let newItem { uploadShareImage(newItem) }
            }

            if currentUser.shareImageUrl != nil {
                Button(role: .destructive) {
                    removeShareImage()
                } label: {
                    Label("기본 카드로 되돌리기", systemImage: "arrow.uturn.backward")
                }
                .disabled(isUploadingShareImage)
            }
        } header: {
            Text("공유 헤더 이미지")
        } footer: {
            Text("프로필 링크를 공유할 때(카톡·문자 미리보기) 나오는 이미지예요. 설정하지 않으면 자동 명함 카드가 나가요. 가로 1200×630 비율을 권장해요.")
        }
        .listRowBackground(Theme.surface)
    }

    private func uploadShareImage(_ item: PhotosPickerItem) {
        errorMessage = nil
        isUploadingShareImage = true
        Task {
            defer {
                isUploadingShareImage = false
                sharePhotoItem = nil
            }
            do {
                guard let rawData = try await item.loadTransferable(type: Data.self),
                      let jpegData = Self.resizedJPEG(from: rawData, maxDimension: 1600)
                else {
                    errorMessage = "이미지를 불러오지 못했어요. 다른 사진을 골라 주세요."
                    return
                }
                struct ShareImageResponse: Decodable { let ok: Bool?; let shareImageUrl: String? }
                let _: ShareImageResponse = try await APIClient.shared.upload(
                    "/api/v1/me/share-image",
                    fileData: jpegData,
                    fieldName: "file",
                    fileName: "share.jpg",
                    mimeType: "image/jpeg"
                )
                let response: MeResponse = try await APIClient.shared.get("/api/v1/me")
                auth.updateUser(response.user)
            } catch let apiError as APIError {
                errorMessage = apiError.errorDescription
            } catch {
                errorMessage = "이미지를 올리지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    private func removeShareImage() {
        errorMessage = nil
        isUploadingShareImage = true
        Task {
            defer { isUploadingShareImage = false }
            do {
                let _: AckResponse = try await APIClient.shared.delete("/api/v1/me/share-image")
                let response: MeResponse = try await APIClient.shared.get("/api/v1/me")
                auth.updateUser(response.user)
            } catch {
                errorMessage = "이미지를 제거하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    // MARK: - 이름 / 소개

    private var nameSection: some View {
        Section("이름") {
            TextField("이름", text: $displayName)
                .foregroundStyle(Theme.primaryText)
        }
        .listRowBackground(Theme.surface)
    }

    private var bioSection: some View {
        Section {
            TextEditor(text: $bio)
                .frame(minHeight: 120)
                .foregroundStyle(Theme.primaryText)
                .scrollContentBackground(.hidden)
        } header: {
            Text("소개")
        } footer: {
            Text("\(bio.count)/\(Self.bioLimit)")
                .frame(maxWidth: .infinity, alignment: .trailing)
                .foregroundStyle(Theme.secondaryText)
        }
        .listRowBackground(Theme.surface)
    }

    // MARK: - 생년월일

    private var birthDateSection: some View {
        Section {
            Toggle("생년월일 등록", isOn: $hasBirthDate)
                .tint(Theme.accent)
            if hasBirthDate {
                DatePicker("생년월일", selection: $birthDate, displayedComponents: .date)
                    .tint(Theme.accent) // 고른 날 원·흰 글자 — 진한 액센트 그대로(1.11.0 2차)
                    .foregroundStyle(Theme.primaryText)
            }
        } header: {
            Text("생년월일")
        } footer: {
            Text("생년월일은 Life Calendar 기능에 쓰여요.")
                .foregroundStyle(Theme.secondaryText)
        }
        .listRowBackground(Theme.surface)
    }

    // MARK: - 연락 정보 (서버 허용 계정만 — 404면 칸 자체가 없다). 12/17: 하위 화면 대신 여기서, 저장도 같이

    @ViewBuilder
    private var contactSection: some View {
        if contactDraft != nil, ContactStore.shared.isOpen(for: user.username) {
            contactRow("웹사이트", "https://example.com", \.website, keyboard: .URL, id: "website")
            contactRow("전화번호", "010-0000-0000", \.phone, keyboard: .phonePad, id: "phone")
            contactRow("이메일", "hello@example.com", \.email, keyboard: .emailAddress, id: "email")
            contactRow("주소", "서울시 …", \.address, keyboard: .default, id: "address")
        }
    }

    private func contactRow(_ label: String, _ placeholder: String, _ path: WritableKeyPath<ContactInfo, ContactField>, keyboard: UIKeyboardType, id: String) -> some View {
        let value = Binding(
            get: { contactDraft?[keyPath: path].value ?? "" },
            set: { new in
                contactDraft?[keyPath: path].value = new
                if new.trimmingCharacters(in: .whitespaces).isEmpty { contactDraft?[keyPath: path].show = false }
            }
        )
        let show = Binding(get: { contactDraft?[keyPath: path].show ?? false }, set: { contactDraft?[keyPath: path].show = $0 })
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
            Text(id == "website" ? "연락 정보 · \(label)" : label)
        } footer: {
            if show.wrappedValue {
                Text("로그아웃한 사람 누구나 볼 수 있어요(차단한 사람 포함)")
                    .foregroundStyle(Theme.secondaryText)
            }
        }
        .listRowBackground(Theme.surface)
    }

    // MARK: - 공개 페이지 꾸미기 (12/17 설정에서 옮김)

    private var pageStyleSection: some View {
        Section {
            NavigationLink {
                LinkThemeView()
            } label: {
                Label("공개 링크 테마", systemImage: "paintpalette").foregroundStyle(Theme.primaryText)
            }
            NavigationLink {
                CustomLinksView()
            } label: {
                Label("링크 페이지 버튼", systemImage: "link").foregroundStyle(Theme.primaryText)
            }
        } header: {
            Text("공개 페이지 꾸미기")
        } footer: {
            Text("링크를 받은 사람이 보는 내 공개 페이지의 색과 버튼이에요. 고르거나 저장하면 바로 반영돼요.")
                .foregroundStyle(Theme.secondaryText)
        }
        .listRowBackground(Theme.surface)
    }

    // MARK: - 소셜 링크

    private var socialLinksSection: some View {
        Section {
            ForEach(SocialLinkKind.allCases) { kind in
                HStack(spacing: 12) {
                    Text(kind.label)
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                        .frame(width: 72, alignment: .leading)
                    TextField(kind.placeholder, text: socialLinkBinding(kind))
                        .foregroundStyle(Theme.primaryText)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(.subheadline)
                }
            }
        } header: {
            Text("소셜 링크")
        } footer: {
            Text("프로필에 아이콘으로 보이는 링크예요.")
                .foregroundStyle(Theme.secondaryText)
        }
        .listRowBackground(Theme.surface)
    }

    private func socialLinkBinding(_ kind: SocialLinkKind) -> Binding<String> {
        Binding(
            get: { socialLinks[kind.rawValue] ?? "" },
            set: { socialLinks[kind.rawValue] = $0 }
        )
    }

    // MARK: - 관심사

    private var interestsSection: some View {
        Section {
            ForEach(interests, id: \.self) { interest in
                HStack {
                    Text(interest)
                        .foregroundStyle(Theme.primaryText)
                    Spacer()
                    Button {
                        interests.removeAll { $0 == interest }
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(Theme.secondaryText)
                    }
                    .buttonStyle(.borderless)
                }
            }

            if interests.count < Self.interestsLimit {
                HStack(spacing: 12) {
                    TextField("관심사 추가 (예: 커피, 스타트업)", text: $newInterest)
                        .foregroundStyle(Theme.primaryText)
                        .onSubmit { addInterest() }
                    Button("추가") { addInterest() }
                        .disabled(
                            newInterest.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                        )
                        .buttonStyle(.borderless)
                        .fontWeight(.semibold)
                }
            }
        } header: {
            Text("관심사")
        } footer: {
            Text("\(interests.count)/\(Self.interestsLimit)")
                .frame(maxWidth: .infinity, alignment: .trailing)
                .foregroundStyle(Theme.secondaryText)
        }
        .listRowBackground(Theme.surface)
    }

    private func addInterest() {
        let trimmed = newInterest.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              interests.count < Self.interestsLimit,
              !interests.contains(trimmed)
        else { return }
        interests.append(trimmed)
        newInterest = ""
    }

    // MARK: - 아바타 업로드/제거

    private func uploadAvatar(_ item: PhotosPickerItem) {
        errorMessage = nil
        isUploadingAvatar = true
        Task {
            defer {
                isUploadingAvatar = false
                photoItem = nil
            }
            do {
                guard let rawData = try await item.loadTransferable(type: Data.self),
                      let jpegData = Self.resizedJPEG(from: rawData)
                else {
                    errorMessage = "이미지를 불러오지 못했어요. 다른 사진을 골라 주세요."
                    return
                }
                let _: AvatarUploadResponse = try await APIClient.shared.upload(
                    "/api/v1/me/avatar",
                    fileData: jpegData,
                    fieldName: "avatar",
                    fileName: "avatar.jpg",
                    mimeType: "image/jpeg"
                )
                let response: MeResponse = try await APIClient.shared.get("/api/v1/me")
                auth.updateUser(response.user)
            } catch let apiError as APIError {
                errorMessage = apiError.errorDescription
            } catch {
                errorMessage = "사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    private func removeAvatar() {
        errorMessage = nil
        isUploadingAvatar = true
        Task {
            defer { isUploadingAvatar = false }
            do {
                let _: AckResponse = try await APIClient.shared.delete("/api/v1/me/avatar")
                let response: MeResponse = try await APIClient.shared.get("/api/v1/me")
                auth.updateUser(response.user)
            } catch let apiError as APIError {
                errorMessage = apiError.errorDescription
            } catch {
                errorMessage = "사진을 제거하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }

    /// JPEG 리사이즈 — 최대 긴 변 1024px, 품질 0.85. (서버 3MB 제한 대응)
    private static func resizedJPEG(
        from data: Data,
        maxDimension: CGFloat = 1024,
        quality: CGFloat = 0.85
    ) -> Data? {
        guard let image = UIImage(data: data) else { return nil }
        let longest = max(image.size.width, image.size.height)
        guard longest > 0 else { return nil }
        let scale = min(1, maxDimension / longest)
        let targetSize = CGSize(
            width: (image.size.width * scale).rounded(),
            height: (image.size.height * scale).rounded()
        )
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
        let resized = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
        return resized.jpegData(compressionQuality: quality)
    }

    // MARK: - 저장 (바뀐 필드만 PATCH)

    /// 바뀐 칸만 담은 요청 — 저장 단추를 흐리게 할지(바뀐 것 없음)와 PATCH 본문에 같이 쓴다(웹 /edit·안드로이드와 같게)
    private var pendingRequest: UpdateProfileRequest {
        var request = UpdateProfileRequest()

        let trimmedName = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedName != (user.displayName ?? "") {
            request.displayName = trimmedName
        }

        let trimmedBio = bio.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedBio != (user.bio ?? "") {
            request.bio = trimmedBio
        }

        var cleanedLinks: [String: String] = [:]
        for kind in SocialLinkKind.allCases {
            let value = (socialLinks[kind.rawValue] ?? "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !value.isEmpty {
                cleanedLinks[kind.rawValue] = value
            }
        }
        if cleanedLinks != (user.socialLinks ?? [:]) {
            request.socialLinks = cleanedLinks
        }

        if interests != (user.interests ?? []) {
            request.interests = interests
        }
        return request
    }

    private var contactChanged: Bool { contactDraft != nil && contactDraft != ContactStore.shared.info }

    private var hasChanges: Bool { !pendingRequest.isEmpty || contactChanged }

    private func save() {
        errorMessage = nil
        let request = pendingRequest
        let contactChanged = contactChanged
        guard !request.isEmpty || contactChanged else {
            dismiss()
            return
        }

        isSaving = true
        Task {
            defer { isSaving = false }
            var profileSaved = false
            do {
                if !request.isEmpty {
                    let response: MeResponse = try await APIClient.shared.patch(
                        "/api/v1/me",
                        body: request
                    )
                    auth.updateUser(response.user)
                    profileSaved = true
                }
                if contactChanged, let draft = contactDraft {
                    try await ContactStore.shared.save(draft)
                }
                dismiss()
            } catch let apiError as APIError {
                let reason = apiError.errorDescription ?? "잠시 후 다시 시도해 주세요."
                errorMessage = profileSaved ? "연락 정보만 저장하지 못했어요. 나머지는 저장됐어요. \(reason)" : reason
            } catch {
                errorMessage = "프로필을 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
            }
        }
    }
}

#Preview {
    EditProfileSheet(
        user: User(
            username: "leo",
            displayName: "Leo Kim",
            email: "leo@example.com",
            avatarUrl: nil,
            emailVerified: true,
            bio: "시간을 파는 사람",
            birthDate: "1990-01-01",
            socialLinks: ["instagram": "https://instagram.com/leo"],
            interests: ["커피", "스타트업"]
        )
    )
    .environment(AuthViewModel())
    .tint(Theme.accent)
}
