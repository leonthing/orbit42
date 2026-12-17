"use client";

import { useState } from "react";
import { saveProfileEdit } from "./edit-actions";
import { useToast } from "@/components/Toast";
import { CONTACT_KEYS, CONTACT_LABEL, type ContactForm, type ContactKey } from "@/lib/contact-info";
import { CUSTOM_LINKS_MAX, CUSTOM_LINK_TITLE_MAX, type CustomLink } from "@/lib/custom-links";
import type { SocialLinks, Education, Experience } from "@/lib/auth";
import { buttonClasses } from "@/components/PendingButton";

const SOCIAL_FIELDS: { key: keyof SocialLinks; label: string; placeholder: string; icon: React.ReactNode }[] = [
  {
    key: "instagram",
    label: "Instagram",
    placeholder: "instagram username",
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
      </svg>
    ),
  },
  {
    key: "x",
    label: "X (Twitter)",
    placeholder: "x username",
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    ),
  },
  {
    key: "youtube",
    label: "YouTube",
    placeholder: "youtube channel URL or @handle",
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
      </svg>
    ),
  },
  {
    key: "facebook",
    label: "Facebook",
    placeholder: "facebook username or page URL",
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
      </svg>
    ),
  },
  {
    key: "linkedin",
    label: "LinkedIn",
    placeholder: "linkedin username or profile URL",
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
      </svg>
    ),
  },
];

const EMPTY_EDU: Education = { school: "", degree: "", field: "", startYear: "", endYear: "" };
const EMPTY_EXP: Experience = {
  company: "",
  role: "",
  description: "",
  startYear: "",
  endYear: "",
  current: false,
};

const CONTACT_INPUT: Record<ContactKey, { type: string; placeholder: string; max: number }> = {
  website: { type: "text", placeholder: "https://example.com", max: 300 },
  phone: { type: "tel", placeholder: "010-0000-0000", max: 40 },
  email: { type: "email", placeholder: "hello@example.com", max: 254 },
  address: { type: "text", placeholder: "서울시 …", max: 300 },
};
const NOTICE = "로그아웃한 사람 누구나 볼 수 있어요(차단한 사람 포함)";

/**
 * 프로필 편집(12/17 정리) — 남에게 보이는 내 것을 한 화면에, 저장 버튼 하나로.
 * 사진·테마는 고르는 즉시 저장(children 으로 받는 칸). 생년월일·아이디·이메일·가입일은 설정 › 계정으로 옮겼다.
 */
export function ProfileEditForm({
  displayName: initialDisplayName,
  bio: initialBio,
  socialLinks: initialSocialLinks,
  education: initialEducation,
  experience: initialExperience,
  interests: initialInterests,
  contact: initialContact,
  customLinks: initialLinks,
  themeSlot,
}: {
  displayName: string;
  bio: string;
  socialLinks: SocialLinks;
  education: Education[];
  experience: Experience[];
  interests: string[];
  /** 연락 정보 — 허용 목록 밖이면 null(칸 없음) */
  contact: ContactForm | null;
  customLinks: CustomLink[];
  themeSlot: React.ReactNode;
}) {
  const toast = useToast();
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [contact, setContact] = useState<ContactForm | null>(initialContact);
  const [links, setLinks] = useState<CustomLink[]>(initialLinks);
  const [bad, setBad] = useState<{ field: string; msg: string } | null>(null);
  const [bio, setBio] = useState(initialBio);
  const [socialLinks, setSocialLinks] = useState<SocialLinks>(initialSocialLinks);
  const [education, setEducation] = useState<Education[]>(initialEducation);
  const [experience, setExperience] = useState<Experience[]>(initialExperience);
  const [interests, setInterests] = useState<string[]>(initialInterests);
  const [interestInput, setInterestInput] = useState("");
  const [profileMsg, setProfileMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);


  const hasChanges =
    displayName !== initialDisplayName ||
    JSON.stringify(contact) !== JSON.stringify(initialContact) ||
    JSON.stringify(links) !== JSON.stringify(initialLinks) ||
    bio !== initialBio ||
    JSON.stringify(socialLinks) !== JSON.stringify(initialSocialLinks) ||
    JSON.stringify(education) !== JSON.stringify(initialEducation) ||
    JSON.stringify(experience) !== JSON.stringify(initialExperience) ||
    JSON.stringify(interests) !== JSON.stringify(initialInterests);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileLoading(true);
    setProfileMsg(null);
    const cleanedEdu = education.filter((e) => e.school.trim());
    const cleanedExp = experience.filter((e) => e.company.trim());
    const result = await saveProfileEdit({
      displayName,
      bio,
      socialLinks,
      education: cleanedEdu,
      experience: cleanedExp,
      interests,
      contact,
      links: links.filter((l) => l.title.trim() || l.url.trim()),
    });
    setProfileLoading(false);
    if ("error" in result) {
      setBad(result.field ? { field: result.field, msg: result.error } : null);
      if (result.field) document.getElementById(`edit-${result.field}`)?.focus();
      setProfileMsg({ type: "error", text: result.error });
      toast.error(result.error);
      return;
    }
    setBad(null);
    setProfileMsg(null);
    toast.success("프로필을 저장했어요");
    window.location.reload();
  };

  function addEducation() {
    setEducation((prev) => [...prev, { ...EMPTY_EDU }]);
  }

  function updateEducation(index: number, field: keyof Education, value: string) {
    setEducation((prev) => prev.map((e, i) => (i === index ? { ...e, [field]: value } : e)));
  }

  function removeEducation(index: number) {
    setEducation((prev) => prev.filter((_, i) => i !== index));
  }

  function addExperience() {
    setExperience((prev) => [...prev, { ...EMPTY_EXP }]);
  }

  function updateExperience(
    index: number,
    field: keyof Experience,
    value: string | boolean,
  ) {
    setExperience((prev) =>
      prev.map((e, i) => (i === index ? { ...e, [field]: value } : e)),
    );
  }

  function removeExperience(index: number) {
    setExperience((prev) => prev.filter((_, i) => i !== index));
  }

  function addInterest() {
    const val = interestInput.trim();
    if (val && !interests.includes(val)) {
      setInterests((prev) => [...prev, val]);
    }
    setInterestInput("");
  }

  function removeInterest(tag: string) {
    setInterests((prev) => prev.filter((t) => t !== tag));
  }

  const inputClass = "w-full rounded-lg border border-charcoal-700 bg-charcoal-800/50 px-4 py-2.5 text-sm text-charcoal-100 focus:border-navy-400 focus:outline-none focus:ring-1 focus:ring-navy-400/50";

  return (
    <form onSubmit={handleProfileSave} className="w-full min-w-0 space-y-8 max-md:pb-44" noValidate>
      {/* 휴대폰: 고정된 저장 바·탭 막대 아래로 칸이 숨지 않게 — 초점·스크롤이 그 높이만큼 위에서 멈춘다 */}
      <style>{`@media (max-width: 767px){main{scroll-padding-bottom:11rem}}`}</style>
      {/* Profile Section */}
      <section className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/40">
        <div className="border-b border-charcoal-800/40 px-5 py-3">
          <h2 className="text-sm font-semibold text-charcoal-200">기본</h2>
        </div>
        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-charcoal-400">이름</label>
            <input id="edit-displayName" type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} />
          </div>

          {/* 시작하기 체크리스트가 이 입력으로 바로 보내기 위한 앵커.
              소개는 "프로필" 이 아니라 이 폼(계정 섹션) 안에 있어서, 앵커가
              없으면 사용자가 어디를 채워야 하는지 알 수 없다. */}
          <div id="bio" className="scroll-mt-16">
            <label className="mb-1.5 block text-xs font-medium text-charcoal-400">소개</label>
            <input type="text" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="나를 소개하는 한 마디" className={inputClass} />
          </div>

        </div>
      </section>

      {/* Interests Section */}
      <section className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/40">
        <div className="border-b border-charcoal-800/40 px-5 py-3">
          <h2 className="text-sm font-semibold text-charcoal-200">관심사</h2>
        </div>
        <div className="space-y-3 p-5">
          <div className="flex gap-2">
            <input
              type="text"
              value={interestInput}
              onChange={(e) => setInterestInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addInterest();
                }
              }}
              placeholder="관심사를 입력하고 Enter"
              className={`${inputClass} flex-1`}
            />
            <button
              type="button"
              onClick={addInterest}
              className={buttonClasses({ variant: "secondary", size: "md" })}
            >
              추가
            </button>
          </div>
          {interests.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {interests.map((tag) => (
                <span
                  key={tag}
                  className="flex items-center gap-1 rounded-full bg-navy-500/15 px-3 py-1 text-xs font-medium text-navy-400 max-md:py-2.5"
                >
                  {tag}
                  <button
                    type="button"
                    onClick={() => removeInterest(tag)}
                    aria-label={`${tag} 빼기`}
                    // 칩 크기는 그대로, 누르는 영역만 44px 가까이(보이지 않는 가장자리)
                    className="relative z-10 ml-0.5 text-navy-400/60 before:absolute before:-inset-x-[18px] before:-inset-y-[13px] before:content-[''] hover:text-navy-400"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          
        </div>
      </section>


      <h2 className="-mb-4 px-1 text-sm font-semibold text-charcoal-200">링크와 연락처</h2>
      {/* SNS Section */}
      <section className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/40">
        <div className="border-b border-charcoal-800/40 px-5 py-3">
          <h2 className="text-sm font-semibold text-charcoal-200">소셜 링크</h2>
        </div>
        <div className="space-y-3 p-5">
          {SOCIAL_FIELDS.map((field) => (
            <div key={field.key} className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-charcoal-800/50 text-charcoal-400">
                {field.icon}
              </div>
              <div className="flex-1">
                <input
                  type="text"
                  value={socialLinks[field.key] || ""}
                  onChange={(e) =>
                    setSocialLinks((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  placeholder={field.placeholder}
                  className="w-full rounded-lg border border-charcoal-700 bg-charcoal-800/50 px-3 py-2 text-sm text-charcoal-100 placeholder:text-charcoal-600 focus:border-navy-400 focus:outline-none focus:ring-1 focus:ring-navy-400/50 max-md:min-h-11"
                />
              </div>
            </div>
          ))}
          
        </div>
      </section>

      {/* 연락 정보 — 허용 목록 계정만 */}
      {contact && (
        <section id="contact" className="scroll-mt-16 rounded-xl border border-charcoal-800/60 bg-charcoal-900/40" data-testid="contactInfoForm">
          <div className="border-b border-charcoal-800/40 px-5 py-3">
            <h2 className="text-sm font-semibold text-charcoal-200">연락 정보</h2>
            <p className="mt-1 text-xs leading-relaxed text-charcoal-500">
              &lsquo;프로필에 공개&rsquo;를 켠 칸만 공개 프로필에 보여요. 웹사이트·전화·이메일은 아이콘으로 나와요. 로그인 이메일과는 별개예요.
            </p>
          </div>
          <div className="space-y-2 p-5 pt-3">
            {CONTACT_KEYS.map((k) => {
              const f = contact[k];
              const set = (patch: Partial<typeof f>) => setContact((c) => (c ? { ...c, [k]: { ...c[k], ...patch } } : c));
              const fid = `contact.${k}`;
              return (
                <div key={k}>
                  <div className="flex min-h-11 items-center justify-between">
                    <label htmlFor={`edit-${fid}`} className="text-xs font-medium text-charcoal-400">{CONTACT_LABEL[k]}</label>
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-charcoal-400">
                      프로필에 공개
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={`${CONTACT_LABEL[k]} 프로필에 공개`}
                        checked={f.show}
                        disabled={!f.value.trim()}
                        onChange={(e) => set({ show: e.target.checked })}
                        className="relative h-6 w-10 cursor-pointer appearance-none rounded-full bg-charcoal-700/60 transition-colors before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-navy-500 checked:before:translate-x-4 disabled:cursor-default disabled:opacity-40"
                      />
                    </label>
                  </div>
                  <input
                    id={`edit-${fid}`}
                    type={CONTACT_INPUT[k].type}
                    value={f.value}
                    maxLength={CONTACT_INPUT[k].max}
                    placeholder={CONTACT_INPUT[k].placeholder}
                    autoComplete="off"
                    aria-invalid={bad?.field === fid || undefined}
                    onChange={(e) => {
                      if (bad?.field === fid) setBad(null);
                      set(e.target.value.trim() ? { value: e.target.value } : { value: e.target.value, show: false });
                    }}
                    className={inputClass}
                  />
                  {bad?.field === fid && (
                    <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400" data-testid={`contactError-${k}`}>{bad.msg}</p>
                  )}
                  {f.show && <p className="mt-1 text-xs text-charcoal-500">{NOTICE}</p>}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {/* Education Section */}
      <section className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/40">
        <div className="flex items-center justify-between border-b border-charcoal-800/40 px-5 py-3">
          <h2 className="text-sm font-semibold text-charcoal-200">학력</h2>
          <button
            type="button"
            onClick={addEducation}
            className="text-xs font-medium text-navy-400 hover:text-navy-300 max-md:-my-3 max-md:min-h-11 max-md:px-2"
          >
            + 추가
          </button>
        </div>
        <div className="space-y-4 p-5">
          {education.length === 0 ? (
            <p className="text-sm text-charcoal-500">등록된 학력이 없습니다</p>
          ) : (
            education.map((edu, i) => (
              <div key={i} className="space-y-2 rounded-lg border border-charcoal-800/40 bg-charcoal-800/20 p-4">
                <div className="flex items-start justify-between">
                  <span className="text-xs font-medium text-charcoal-500">학력 {i + 1}</span>
                  <button
                    type="button"
                    onClick={() => removeEducation(i)}
                    className="text-xs text-charcoal-500 hover:text-red-400"
                  >
                    삭제
                  </button>
                </div>
                <input
                  type="text"
                  value={edu.school}
                  onChange={(e) => updateEducation(i, "school", e.target.value)}
                  placeholder="학교명 *"
                  className={inputClass}
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={edu.degree || ""}
                    onChange={(e) => updateEducation(i, "degree", e.target.value)}
                    placeholder="학위 (학사, 석사 등)"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={edu.field || ""}
                    onChange={(e) => updateEducation(i, "field", e.target.value)}
                    placeholder="전공"
                    className={inputClass}
                  />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={edu.startYear || ""}
                    onChange={(e) => updateEducation(i, "startYear", e.target.value)}
                    placeholder="입학년도 (예: 2015)"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={edu.endYear || ""}
                    onChange={(e) => updateEducation(i, "endYear", e.target.value)}
                    placeholder="졸업년도 (예: 2019)"
                    className={inputClass}
                  />
                </div>
              </div>
            ))
          )}
          
        </div>
      </section>

      {/* Experience Section */}
      <section className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/40">
        <div className="flex items-center justify-between border-b border-charcoal-800/40 px-5 py-3">
          <h2 className="text-sm font-semibold text-charcoal-200">경력</h2>
          <button
            type="button"
            onClick={addExperience}
            className="text-xs font-medium text-navy-400 hover:text-navy-300 max-md:-my-3 max-md:min-h-11 max-md:px-2"
          >
            + 추가
          </button>
        </div>
        <div className="space-y-4 p-5">
          {experience.length === 0 ? (
            <p className="text-sm text-charcoal-500">등록된 경력이 없습니다</p>
          ) : (
            experience.map((exp, i) => (
              <div
                key={i}
                className="space-y-2 rounded-lg border border-charcoal-800/40 bg-charcoal-800/20 p-4"
              >
                <div className="flex items-start justify-between">
                  <span className="text-xs font-medium text-charcoal-500">경력 {i + 1}</span>
                  <button
                    type="button"
                    onClick={() => removeExperience(i)}
                    className="text-xs text-charcoal-500 hover:text-red-400"
                  >
                    삭제
                  </button>
                </div>
                <input
                  type="text"
                  value={exp.company}
                  onChange={(e) => updateExperience(i, "company", e.target.value)}
                  placeholder="회사/조직 *"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={exp.role || ""}
                  onChange={(e) => updateExperience(i, "role", e.target.value)}
                  placeholder="직무 (예: 프로덕트 매니저)"
                  className={inputClass}
                />
                <textarea
                  value={exp.description || ""}
                  onChange={(e) => updateExperience(i, "description", e.target.value)}
                  placeholder="주요 성과나 업무 (선택)"
                  rows={2}
                  className={`${inputClass} resize-none`}
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={exp.startYear || ""}
                    onChange={(e) => updateExperience(i, "startYear", e.target.value)}
                    placeholder="시작 (예: 2020)"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={exp.endYear || ""}
                    onChange={(e) => updateExperience(i, "endYear", e.target.value)}
                    placeholder="종료 (예: 2023)"
                    disabled={!!exp.current}
                    className={`${inputClass} disabled:opacity-40`}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-charcoal-400">
                  <input
                    type="checkbox"
                    checked={!!exp.current}
                    onChange={(e) => {
                      updateExperience(i, "current", e.target.checked);
                      if (e.target.checked) updateExperience(i, "endYear", "");
                    }}
                    className="h-3.5 w-3.5 accent-navy-400"
                  />
                  현재 재직 중
                </label>
              </div>
            ))
          )}
          
        </div>
      </section>


      {/* 공개 페이지 꾸미기 — 테마(고르면 바로 저장) + 링크 페이지 버튼(아래 저장) */}
      <section id="page-style" className="scroll-mt-16 space-y-4">
        <h2 className="px-1 text-sm font-semibold text-charcoal-200">공개 페이지 꾸미기</h2>
        {themeSlot}
        <div className="rounded-xl border border-charcoal-800/60 bg-charcoal-900/40" data-testid="customLinksEditor">
          <div className="border-b border-charcoal-800/40 px-5 py-3">
            <h3 className="text-sm font-semibold text-charcoal-200">링크 페이지 버튼</h3>
            <p className="mt-1 text-xs text-charcoal-500">공개 링크 페이지에 버튼으로 보여요. 최대 {CUSTOM_LINKS_MAX}개, http(s) 주소만.</p>
          </div>
          <div className="space-y-3 p-5">
            {links.map((l, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input
                  aria-label={`버튼 ${i + 1} 이름`}
                  value={l.title}
                  maxLength={CUSTOM_LINK_TITLE_MAX}
                  placeholder="버튼 이름"
                  onChange={(e) => setLinks((p) => p.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                  className={`${inputClass} min-w-0 flex-[1_1_8rem]`}
                />
                <input
                  aria-label={`버튼 ${i + 1} 주소`}
                  value={l.url}
                  placeholder="https://"
                  inputMode="url"
                  onChange={(e) => setLinks((p) => p.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
                  className={`${inputClass} min-w-0 flex-[2_1_12rem]`}
                />
                <div className="flex shrink-0">
                  <button type="button" aria-label="위로" disabled={i === 0} onClick={() => setLinks((p) => { const n = [...p]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })} className="min-h-11 min-w-11 text-charcoal-400 disabled:opacity-30">↑</button>
                  <button type="button" aria-label="아래로" disabled={i === links.length - 1} onClick={() => setLinks((p) => { const n = [...p]; [n[i], n[i + 1]] = [n[i + 1], n[i]]; return n; })} className="min-h-11 min-w-11 text-charcoal-400 disabled:opacity-30">↓</button>
                  <button type="button" aria-label="지우기" onClick={() => setLinks((p) => p.filter((_, j) => j !== i))} className="min-h-11 min-w-11 text-red-500">×</button>
                </div>
              </div>
            ))}
            {bad?.field === "links" && <p id="edit-links" role="alert" tabIndex={-1} className="text-xs text-red-600 dark:text-red-400">{bad.msg}</p>}
            {links.length < CUSTOM_LINKS_MAX && (
              <button type="button" onClick={() => setLinks((p) => [...p, { title: "", url: "" }])} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                + 버튼 추가
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 저장 바 — 화면 폭, 바탕 있음, 휴대폰은 탭 막대 바로 위에 고정(입력을 가리지 않게 폼 아래 여백을 같은 높이만큼) */}
      <div
        className="fixed inset-x-0 z-20 border-t border-charcoal-800/40 bg-[rgb(var(--bg-base))] px-4 py-2.5 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:sticky md:inset-x-auto md:bottom-0 md:-mx-1 md:rounded-t-xl md:px-3"
        data-testid="profileEditBar"
      >
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <p role="status" className={`min-w-0 flex-1 truncate text-xs ${profileMsg?.type === "error" ? "text-red-600 dark:text-red-400" : "text-charcoal-500"}`}>
            {profileLoading ? "저장하는 중이에요…" : profileMsg?.type === "error" ? profileMsg.text : hasChanges ? "바뀐 내용이 있어요" : "바뀐 내용이 없어요"}
          </p>
          <button type="submit" disabled={profileLoading || !hasChanges} className={`${buttonClasses({ variant: "primary", size: "md" })} shrink-0 disabled:opacity-40`} data-testid="profileEditSave">
            {profileLoading ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>

    </form>
  );
}
