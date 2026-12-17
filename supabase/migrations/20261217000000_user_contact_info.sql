-- 프로필 연락 정보 4칸(웹사이트·전화·이메일·주소) + 칸마다 공개 스위치(기본 꺼짐). 추가만.
-- users 와 따로 둔다: users 를 읽는 기존 화면·/api/v1 응답에 값이 섞이지 않게.
-- 서버 전용 표 — 읽고 쓰는 것은 service_role 뿐(공개 여부 판정은 lib/contact-info-server).
create table if not exists public.user_contact_info (
  user_id      uuid primary key references public.users(id) on delete cascade,
  website      text check (char_length(website) <= 300),
  phone        text check (char_length(phone) <= 40),
  email        text check (char_length(email) <= 254),
  address      text check (char_length(address) <= 300),
  show_website boolean not null default false,
  show_phone   boolean not null default false,
  show_email   boolean not null default false,
  show_address boolean not null default false,
  updated_at   timestamptz not null default now()
);

alter table public.user_contact_info enable row level security;
revoke all on table public.user_contact_info from public, anon, authenticated;
grant select, insert, update, delete on table public.user_contact_info to service_role;
