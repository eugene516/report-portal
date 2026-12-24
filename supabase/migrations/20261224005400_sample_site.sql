-- 샘플 사이트 (로그인 없이 다른 업체에 보여 주는 광고주 화면 예시)
-- - 별도 Vercel 프로젝트(SAMPLE_MODE=1)가 서버 비밀값 SAMPLE_TOKEN 으로 서울청명안과 리포트를 읽는다.
-- - 리포트 · 광고 · 캡쳐는 기존 report_* 함수 그대로 (일반 광고주 링크 토큰과 같은 방식)
-- - 파일 검수는 링크 토큰으로 원고를 읽을 수 없으므로, 라벨이 '샘플 사이트'인 토큰에만
--   유형별 원고 4건(검수 요청된 것)을 돌려주는 읽기 함수를 둔다. 작성 중 원고 · 담당자 이름은 내보내지 않는다.
-- - 끄려면: 광고주 설정 화면에서 '샘플 사이트' 링크를 폐기하면 샘플 사이트 전체가 바로 막힌다.

-- 1) 샘플 사이트 전용 링크: client_access_tokens 에 label '샘플 사이트', expires_at null 인 행 1개.
--    토큰 원문은 Vercel 비밀값 SAMPLE_TOKEN 에만 두고, 해시 행은 저장소에 남기지 않도록 DB에 따로 넣었다(2026-12-24).
--    토큰을 바꾸려면: 새 토큰을 만들어 그 sha256 해시로 행을 넣고, 기존 '샘플 사이트' 행은 광고주 설정에서 폐기한다.

-- 2) 샘플 토큰 → 광고주 ID (라벨이 '샘플 사이트'이고 폐기되지 않은 것만)
create or replace function public.sample_token_client(p_token text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select t.client_id
    from public.client_access_tokens t
   where p_token is not null and length(p_token) >= 32
     and t.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and t.label = '샘플 사이트'
     and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > now())
   limit 1;
$$;
revoke all on function public.sample_token_client(text) from public, anon, authenticated;

-- 샘플로 보여 줄 원고: 검수 요청된(작성 중 제외) 원고가 있는 가장 최근 달, 유형별 제목순 4건
create or replace function public.sample_review_ids(p_client uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  with m as (
    select max(period) p from public.review_items
     where client_id = p_client and status <> 'draft' and period >= '2026-11'
  ), ranked as (
    select i.id, row_number() over (partition by i.kind order by i.title collate "C") rn
      from public.review_items i, m
     where i.client_id = p_client and i.status <> 'draft' and i.period = m.p
  )
  select id from ranked where rn <= 4;
$$;
revoke all on function public.sample_review_ids(uuid) from public, anon, authenticated;

-- 3) 샘플 파일 검수 목록 (원고 · 지금 버전 파일 · 검수 기록). 저장 경로는 내보내지 않는다
create or replace function public.sample_review(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_client uuid := public.sample_token_client(p_token);
begin
  if v_client is null then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'client_id', i.client_id, 'kind', i.kind, 'period', i.period, 'title', i.title, 'status', i.status,
      'version', i.version, 'requested_at', i.requested_at, 'approved_version', i.approved_version, 'approved_at', i.approved_at, 'created_at', i.created_at,
      'files', coalesce((select jsonb_agg(jsonb_build_object(
          'id', f.id, 'item_id', f.item_id, 'version', f.version, 'file_name', f.file_name, 'mime_type', f.mime_type,
          'size_bytes', f.size_bytes, 'sort', f.sort, 'edited_at', f.edited_at, 'edit_count', f.edit_count) order by f.sort, f.created_at)
        from public.review_files f where f.item_id = i.id and f.version = i.version), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(jsonb_build_object(
          'id', e.id, 'item_id', e.item_id, 'version', e.version, 'action', e.action, 'comment', e.comment,
          'actor_kind', e.actor_kind, 'created_at', e.created_at, 'file_id', e.file_id, 'reply_to', e.reply_to) order by e.created_at desc)
        from public.review_events e where e.item_id = i.id), '[]'::jsonb)
    ) order by i.kind, i.title)
    from public.review_items i
   where i.id in (select public.sample_review_ids(v_client))
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.sample_review(text) from public;
grant execute on function public.sample_review(text) to anon;

-- 4) 샘플 원고 파일 → 저장 경로 (sample-review-file 함수가 서비스 롤로만 호출, 샘플 원고의 지금 버전 파일만)
create or replace function public.sample_review_file(p_token text, p_file uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select f.storage_path
    from public.review_files f
    join public.review_items i on i.id = f.item_id and f.version = i.version
   where f.id = p_file
     and i.client_id = public.sample_token_client(p_token)
     and i.id in (select public.sample_review_ids(i.client_id));
$$;
revoke all on function public.sample_review_file(text, uuid) from public, anon, authenticated;
grant execute on function public.sample_review_file(text, uuid) to service_role;
