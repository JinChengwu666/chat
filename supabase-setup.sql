-- ============================================================
-- 大廳聊天室：Supabase 建表（免費方案即可，不用綁卡）
-- 用法：Supabase 專案左側「SQL Editor」→ 貼上整份 → 按 Run。
-- 只需執行一次；重複執行也安全（不會刪掉既有聊天紀錄）。
-- ============================================================
-- ⚠️ 資安升級後注意：這份會把 anon 讀寫 messages 的政策加回來。
-- 平常不要重跑；若因復原而重跑，修好後務必再重跑
-- security-upgrade.sql 與 security-lock.sql 重新鎖定。

-- 聊天紀錄＋狀態通知都存在這張表
create table if not exists public.messages (
  id         bigint generated always as identity primary key,
  msg_id     text unique,                 -- 前端產生的去重編號
  client_id  text not null,               -- 發話者的瀏覽器識別碼
  name       text not null,               -- 暱稱
  text       text not null default '',    -- 訊息內容
  kind       text not null default 'chat'
             check (kind in ('chat', 'sticker', 'status')),
  sticker    text,                        -- 貼圖編號（kind=sticker 時）
  status     text,                        -- 狀態編號（kind=status 時）
  color      text,                        -- 頭像顏色（衣服色）
  created_at timestamptz not null default now()
);

create index if not exists messages_created_at_idx
  on public.messages (created_at desc);

-- 開啟 Row Level Security，只給 anon（網頁用的公開金鑰）讀＋新增。
-- 沒有 update / delete 權限：網頁端改不了、刪不了別人的紀錄；
-- 要清理紀錄請登入 Supabase 後台的 Table Editor 操作。
alter table public.messages enable row level security;

drop policy if exists "anon can read messages" on public.messages;
create policy "anon can read messages"
  on public.messages for select to anon using (true);

drop policy if exists "anon can insert messages" on public.messages;
create policy "anon can insert messages"
  on public.messages for insert to anon with check (true);

-- Realtime：新訊息即時推給所有在線的人（已加入時自動跳過）
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception
  when duplicate_object then null;
end $$;
