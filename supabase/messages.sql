-- StoneFinder messages — stage 1: database + security
-- Run once in Supabase SQL Editor.
--
-- Design goals:
-- - one conversation per listing + contacting user;
-- - conversation survives listing deletion;
-- - text only, max 2000 characters;
-- - clients can read only their own conversations/messages;
-- - all writes go through small SECURITY DEFINER functions;
-- - no Realtime dependency.

begin;

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.listings(id) on delete set null,
  listing_owner_user_id uuid not null references auth.users(id) on delete cascade,
  participant_user_id uuid not null references auth.users(id) on delete cascade,
  listing_title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint conversations_different_users_check
    check (listing_owner_user_id <> participant_user_id),
  constraint conversations_listing_title_check
    check (char_length(btrim(listing_title)) between 1 and 300)
);

-- A listing can have one dialog with each contacting user.
-- NULL listing_id is allowed after the original listing is deleted.
create unique index if not exists conversations_listing_participant_uidx
  on public.conversations(listing_id, participant_user_id)
  where listing_id is not null;

create index if not exists conversations_owner_updated_idx
  on public.conversations(listing_owner_user_id, updated_at desc);

create index if not exists conversations_participant_updated_idx
  on public.conversations(participant_user_id, updated_at desc);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,

  constraint messages_different_users_check
    check (sender_user_id <> recipient_user_id),
  constraint messages_body_check
    check (char_length(btrim(body)) between 1 and 2000)
);

create index if not exists messages_conversation_created_idx
  on public.messages(conversation_id, created_at desc);

create index if not exists messages_recipient_unread_idx
  on public.messages(recipient_user_id, created_at desc)
  where read_at is null;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

-- Read access: only the two participants.
drop policy if exists "Participants can read conversations"
  on public.conversations;
create policy "Participants can read conversations"
  on public.conversations
  for select
  to authenticated
  using (
    auth.uid() = listing_owner_user_id
    or auth.uid() = participant_user_id
  );

drop policy if exists "Participants can read messages"
  on public.messages;
create policy "Participants can read messages"
  on public.messages
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.conversations c
      where c.id = messages.conversation_id
        and (
          c.listing_owner_user_id = auth.uid()
          or c.participant_user_id = auth.uid()
        )
    )
  );

-- Browser clients never write directly to these tables.
-- Writes go through the functions below, which validate auth.uid().
revoke all on table public.conversations from anon;
revoke all on table public.messages from anon;

revoke insert, update, delete on table public.conversations from authenticated;
revoke insert, update, delete on table public.messages from authenticated;

grant select on table public.conversations to authenticated;
grant select on table public.messages to authenticated;

-- Keep the conversation list ordered by the latest message automatically.
create or replace function public.touch_conversation_after_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.conversations
  set updated_at = new.created_at
  where id = new.conversation_id;

  return new;
end;
$$;

revoke all on function public.touch_conversation_after_message() from public;

drop trigger if exists messages_touch_conversation
  on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row
  execute function public.touch_conversation_after_message();

-- Starts a conversation and sends its first message atomically.
-- If this user already has a conversation for the listing, it is reused.
create or replace function public.start_conversation(
  p_listing_id uuid,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_owner_user_id uuid;
  v_listing_title text;
  v_conversation_id uuid;
  v_body text := btrim(coalesce(p_body, ''));
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if char_length(v_body) < 1 or char_length(v_body) > 2000 then
    raise exception 'Message must contain 1 to 2000 characters';
  end if;

  select
    l.user_id,
    left(
      concat_ws(
        ' ',
        nullif(btrim(l.manufacturer), ''),
        nullif(btrim(l.decor), '')
      ),
      300
    )
  into
    v_owner_user_id,
    v_listing_title
  from public.listings l
  where l.id = p_listing_id
    and l.status = 'ACTIVE';

  if not found then
    raise exception 'Listing not found or inactive';
  end if;

  if v_owner_user_id = v_user_id then
    raise exception 'Cannot start a conversation with yourself';
  end if;

  if v_listing_title is null or btrim(v_listing_title) = '' then
    v_listing_title := 'Оголошення';
  end if;

  insert into public.conversations (
    listing_id,
    listing_owner_user_id,
    participant_user_id,
    listing_title
  )
  values (
    p_listing_id,
    v_owner_user_id,
    v_user_id,
    v_listing_title
  )
  on conflict (listing_id, participant_user_id)
    where listing_id is not null
  do update
    set listing_title = excluded.listing_title
  returning id into v_conversation_id;

  insert into public.messages (
    conversation_id,
    sender_user_id,
    recipient_user_id,
    body
  )
  values (
    v_conversation_id,
    v_user_id,
    v_owner_user_id,
    v_body
  );

  return v_conversation_id;
end;
$$;

revoke all on function public.start_conversation(uuid, text) from public;
grant execute on function public.start_conversation(uuid, text) to authenticated;

-- Sends a message in an existing conversation.
-- Either participant can reply; the recipient is derived server-side.
create or replace function public.send_message(
  p_conversation_id uuid,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_owner_user_id uuid;
  v_participant_user_id uuid;
  v_recipient_user_id uuid;
  v_message_id uuid;
  v_body text := btrim(coalesce(p_body, ''));
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if char_length(v_body) < 1 or char_length(v_body) > 2000 then
    raise exception 'Message must contain 1 to 2000 characters';
  end if;

  select
    c.listing_owner_user_id,
    c.participant_user_id
  into
    v_owner_user_id,
    v_participant_user_id
  from public.conversations c
  where c.id = p_conversation_id;

  if not found then
    raise exception 'Conversation not found';
  end if;

  if v_user_id = v_owner_user_id then
    v_recipient_user_id := v_participant_user_id;
  elsif v_user_id = v_participant_user_id then
    v_recipient_user_id := v_owner_user_id;
  else
    raise exception 'Access denied';
  end if;

  insert into public.messages (
    conversation_id,
    sender_user_id,
    recipient_user_id,
    body
  )
  values (
    p_conversation_id,
    v_user_id,
    v_recipient_user_id,
    v_body
  )
  returning id into v_message_id;

  return v_message_id;
end;
$$;

revoke all on function public.send_message(uuid, text) from public;
grant execute on function public.send_message(uuid, text) to authenticated;

-- Marks all unread messages addressed to the current user in one conversation.
create or replace function public.mark_conversation_read(
  p_conversation_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_participant boolean;
  v_updated integer;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select exists (
    select 1
    from public.conversations c
    where c.id = p_conversation_id
      and (
        c.listing_owner_user_id = v_user_id
        or c.participant_user_id = v_user_id
      )
  )
  into v_is_participant;

  if not v_is_participant then
    raise exception 'Conversation not found or access denied';
  end if;

  update public.messages
  set read_at = now()
  where conversation_id = p_conversation_id
    and recipient_user_id = v_user_id
    and read_at is null;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.mark_conversation_read(uuid) from public;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

commit;
