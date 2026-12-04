-- ذكّر غرف: schema
create table if not exists public.rooms(
  id text primary key, title text not null, rules text not null default '',
  enabled boolean not null default true, sort int not null default 0);
create table if not exists public.members(
  uid uuid primary key, name text not null default 'ضيف',
  banned boolean not null default false, last_tap timestamptz not null default now(),
  last_msg timestamptz not null default 'epoch', created_at timestamptz not null default now());
create table if not exists public.counters(
  room_id text primary key references public.rooms(id), total bigint not null default 0);
create table if not exists public.messages(
  id bigserial primary key, room_id text not null references public.rooms(id),
  uid uuid not null, name text not null, body text not null,
  hidden boolean not null default false, created_at timestamptz not null default now());
create index if not exists messages_room_idx on public.messages(room_id, id desc);
create table if not exists public.reports(
  id bigserial primary key, message_id bigint not null references public.messages(id) on delete cascade,
  reporter uuid not null, created_at timestamptz not null default now(),
  unique(message_id, reporter));
create table if not exists public.banned_words(word text primary key);

alter table public.rooms enable row level security;
alter table public.members enable row level security;
alter table public.counters enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.banned_words enable row level security;

revoke all on public.rooms, public.members, public.counters, public.messages, public.reports, public.banned_words from anon, authenticated;
grant select on public.rooms, public.counters, public.messages to authenticated;
drop policy if exists rooms_read on public.rooms; create policy rooms_read on public.rooms for select to authenticated using (true);
drop policy if exists counters_read on public.counters; create policy counters_read on public.counters for select to authenticated using (true);
drop policy if exists messages_read on public.messages; create policy messages_read on public.messages for select to authenticated using (not hidden);

create or replace function public.norm(t text) returns text language sql immutable as $$
  select regexp_replace(
    translate(regexp_replace(lower(coalesce(t,'')), '[\u064B-\u065F\u0670\u0640]', '', 'g'),
      'أإآىةؤئ', 'ااايهوي'),
    '[^a-z0-9\u0621-\u064A ]', ' ', 'g')
$$;

create or replace function public.is_clean(t text) returns boolean language plpgsql stable as $$
declare n text := public.norm(t); raw text := lower(coalesce(t,'')); w text; tok text[];
begin
  if raw ~ '(https?:|www\.|\.(com|net|org|me|io|co|app|xyz|info|ly|gl)\y|t\.me|wa\.me|@|\d{7,})' then return false; end if;
  tok := regexp_split_to_array(n, '\s+');
  for w in select word from public.banned_words loop
    if length(w) <= 3 then
      if w = any(tok) then return false; end if;
    else
      if position(w in n) > 0 or position(w in replace(n,' ','')) > 0 then return false; end if;
    end if;
  end loop;
  return true;
end $$;

create or replace function public.me() returns public.members language plpgsql security definer set search_path=public as $$
declare m public.members;
begin
  if auth.uid() is null then raise exception 'auth'; end if;
  insert into public.members(uid) values (auth.uid()) on conflict do nothing;
  select * into m from public.members where uid = auth.uid();
  return m;
end $$;

create or replace function public.set_name(p_name text) returns text language plpgsql security definer set search_path=public as $$
declare n text := btrim(regexp_replace(coalesce(p_name,''), '\s+', ' ', 'g'));
begin
  perform public.me();
  if length(n) < 2 or length(n) > 20 then raise exception 'bad_name'; end if;
  if not public.is_clean(n) then raise exception 'not_allowed'; end if;
  update public.members set name = n where uid = auth.uid();
  return n;
end $$;

create or replace function public.tap(p_room text, p_n int) returns bigint language plpgsql security definer set search_path=public as $$
declare m public.members; secs numeric; allowed int; t bigint;
begin
  m := public.me();
  if m.banned then raise exception 'banned'; end if;
  if not exists(select 1 from public.rooms where id=p_room and enabled) then raise exception 'room_off'; end if;
  secs := greatest(extract(epoch from (now()-m.last_tap)), 0.3);
  allowed := least(greatest(p_n,0), ceil(secs*8)::int, 30);
  if allowed <= 0 then select total into t from public.counters where room_id=p_room; return t; end if;
  update public.members set last_tap = now() where uid = auth.uid();
  update public.counters set total = total + allowed where room_id = p_room returning total into t;
  return t;
end $$;

create or replace function public.send_message(p_room text, p_body text) returns bigint language plpgsql security definer set search_path=public as $$
declare m public.members; b text := btrim(regexp_replace(coalesce(p_body,''), '\s+', ' ', 'g')); id bigint; recent int;
begin
  m := public.me();
  if m.banned then raise exception 'banned'; end if;
  if not exists(select 1 from public.rooms where rooms.id=p_room and enabled) then raise exception 'room_off'; end if;
  if length(b) < 1 or length(b) > 200 then raise exception 'bad_len'; end if;
  if now() - m.last_msg < interval '2 seconds' then raise exception 'slow_down'; end if;
  select count(*) into recent from public.messages where uid=auth.uid() and created_at > now() - interval '1 minute';
  if recent >= 12 then raise exception 'slow_down'; end if;
  if not public.is_clean(b) then raise exception 'not_allowed'; end if;
  update public.members set last_msg = now() where uid = auth.uid();
  insert into public.messages(room_id, uid, name, body) values (p_room, auth.uid(), m.name, b) returning messages.id into id;
  delete from public.messages where room_id = p_room and messages.id < (select min(x.id) from (select messages.id from public.messages where room_id=p_room order by messages.id desc limit 300) x);
  return id;
end $$;

create or replace function public.report_message(p_id bigint) returns void language plpgsql security definer set search_path=public as $$
declare c int;
begin
  perform public.me();
  insert into public.reports(message_id, reporter) values (p_id, auth.uid()) on conflict do nothing;
  select count(*) into c from public.reports where message_id = p_id;
  if c >= 3 then update public.messages set hidden = true where id = p_id; end if;
end $$;

revoke all on function public.me(), public.set_name(text), public.tap(text,int), public.send_message(text,text), public.report_message(bigint) from public, anon;
grant execute on function public.me(), public.set_name(text), public.tap(text,int), public.send_message(text,text), public.report_message(bigint) to authenticated;
revoke all on function public.is_clean(text), public.norm(text) from public, anon, authenticated;

insert into public.rooms(id,title,rules,sort) values
 ('subhan','سبحان الله وبحمده','ذكر جماعي هادئ. كلام طيب بس. ممنوع الروابط والأرقام والإساءة.',1),
 ('istighfar','استغفار','استغفر معانا. كلام طيب بس. ممنوع الروابط والأرقام والإساءة.',2),
 ('salah','صلاة على النبي ﷺ','صلّ على النبي ﷺ. كلام طيب بس. ممنوع الروابط والأرقام والإساءة.',3),
 ('morning','أذكار الصباح','أذكار الصباح معًا. كلام طيب بس. ممنوع الروابط والأرقام والإساءة.',4)
on conflict (id) do nothing;
insert into public.counters(room_id) select id from public.rooms on conflict do nothing;

insert into public.banned_words(word) values
 ('كس'),('زب'),('نيك'),('طيز'),('خول'),('عرص'),('وسخ'),('قحبه'),('شرموط'),('شرموطه'),('متناك'),('منيوك'),('كسم'),('كسك'),('كسمك'),('ابن الكلب'),('ابن الوسخه'),('ابن الشرموطه'),('ابنالكلب'),('سكس'),('بورن'),('احا'),('ايري'),('امك'),('يلعن'),('لعنه'),('لعن'),('غبي'),('زانيه'),('زنا'),('fuck'),('shit'),('porn'),('sex'),('bitch')
on conflict do nothing;

alter publication supabase_realtime add table public.counters, public.messages;
