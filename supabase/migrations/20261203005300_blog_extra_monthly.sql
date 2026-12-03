-- 블로그 추가 키워드를 달마다 바꿀 수 있게: 지난 달 리포트는 그 달 마지막 점검 때의 추가 키워드를 보여 준다 (나머지는 그대로)
CREATE OR REPLACE FUNCTION public._report_content(p_client uuid, p_period text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'period', p_period,
    'periods', coalesce((select jsonb_agg(p order by p desc) from (
        select period p from public.blog_posts where client_id = p_client union
        select period from public.cafe_posts where client_id = p_client union
        select period from public.cardnews_rounds where client_id = p_client union
        select period from public.web_columns where client_id = p_client) x), '[]'::jsonb),
    'services', coalesce((select jsonb_object_agg(service, jsonb_build_object('target', monthly_target)) from public.client_services where client_id = p_client), '{}'::jsonb),
    'blog', coalesce((select jsonb_agg(jsonb_build_object(
        'id', b.id, 'keyword', b.keyword, 'title', b.title, 'url', b.url, 'type', b.post_type, 'publishedOn', b.published_on,
        'rank', (select jsonb_build_object('main', r.main_rank, 'blogTab', r.blog_tab_rank, 'mainOther', r.main_other, 'tabOther', r.tab_other, 'at', r.collected_at)
                   from public.blog_rank_results r where r.client_id = p_client and r.keyword = b.keyword
                    and r.collected_at < (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month') at time zone 'Asia/Seoul'
                  order by r.collected_at desc limit 1)) order by b.sort, b.created_at)
        from public.blog_posts b where b.client_id = p_client and b.period = p_period), '[]'::jsonb),
    'keywords', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', k.kind, 'keyword', k.keyword, 'important', k.important,
        'blogRank', case when k.kind = 'blog_extra' then (select jsonb_build_object('main', r.main_rank, 'blogTab', r.blog_tab_rank, 'at', r.collected_at)
                   from public.blog_rank_results r where r.client_id = p_client and r.keyword = k.keyword
                    and r.collected_at < (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month') at time zone 'Asia/Seoul' order by r.collected_at desc limit 1) end,
        'place', case when k.kind in ('place', 'place_ad') then (select jsonb_build_object('rank', r.rank, 'adRank', r.ad_rank, 'adPage', r.ad_page, 'page', r.page, 'capture', r.capture_path, 'adCapture', r.ad_capture_path, 'at', r.collected_at)
                   from public.place_rank_results r where r.client_id = p_client and r.keyword = k.keyword
                    and r.collected_at < (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month') at time zone 'Asia/Seoul' order by r.collected_at desc limit 1) end,
        'exposure', case when k.kind in ('aeo', 'etc') then (select jsonb_build_object('homepage', r.homepage_rank, 'aiShown', r.ai_shown, 'aiMention', r.ai_mention, 'powerlink', r.powerlink_rank, 'capture', r.capture_path, 'at', r.collected_at)
                   from public.exposure_results r where r.client_id = p_client and r.keyword = k.keyword
                    and r.collected_at < (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month') at time zone 'Asia/Seoul' order by r.collected_at desc limit 1) end
      ) order by k.kind, k.important desc, k.sort, k.keyword) from public.tracked_keywords k where k.client_id = p_client and (
        case when k.kind <> 'blog_extra' then k.active
             -- 블로그 추가 키워드는 달마다 순위 높은 것으로 바뀐다: 지난 달 리포트는 그 달 마지막 점검 때 쓰던 키워드를 그대로 보여 준다
             when p_period >= to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM') then k.active
             else coalesce((
               with last as (
                 select max(r.collected_at) at from public.blog_rank_results r
                  where r.client_id = p_client and r.method = 'ego-browser 매일 점검'
                    and r.keyword in (select t.keyword from public.tracked_keywords t where t.client_id = p_client and t.kind = 'blog_extra')
                    and r.collected_at >= to_date(p_period || '-01', 'YYYY-MM-DD') at time zone 'Asia/Seoul'
                    and r.collected_at < (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month') at time zone 'Asia/Seoul')
               select case when last.at is null then k.active
                           else exists (select 1 from public.blog_rank_results r where r.client_id = p_client and r.keyword = k.keyword
                                          and r.method = 'ego-browser 매일 점검' and r.collected_at > last.at - interval '12 hours' and r.collected_at <= last.at) end
                 from last), k.active)
        end)), '[]'::jsonb),
    'cafe', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'channel', c.channel, 'postedOn', c.posted_on, 'cafe', c.cafe_name, 'url', c.url, 'title', c.title, 'views', c.views, 'comments', c.comments,
        'basis', c.stats_basis, 'status', c.status, 'note', c.note, 'capture', c.capture_path, 'captureSource', c.capture_source,
        'capturedAt', c.captured_at, 'currentViews', c.current_views, 'currentComments', c.current_comments) order by c.sort, c.posted_on)
        from public.cafe_posts c where c.client_id = p_client and c.period = p_period), '[]'::jsonb),
    'cardnews', coalesce((select jsonb_agg(jsonb_build_object(
        'round', r.round_no, 'postedOn', r.posted_on, 'topic', r.topic,
        'links', coalesce((select jsonb_agg(jsonb_build_object('media', l.media, 'url', l.url)) from public.cardnews_links l where l.round_id = r.id), '[]'::jsonb)) order by r.round_no)
        from public.cardnews_rounds r where r.client_id = p_client and r.period = p_period), '[]'::jsonb),
    'columns', coalesce((select jsonb_agg(jsonb_build_object('title', w.title, 'url', w.url, 'publishedOn', w.published_on) order by w.sort)
        from public.web_columns w where w.client_id = p_client and w.period = p_period), '[]'::jsonb),
    'aeo', coalesce((select jsonb_agg(jsonb_build_object('keyword', a.keyword, 'source', a.source, 'mentioned', a.mentioned))
        from public.aeo_checks a where a.client_id = p_client and a.period = p_period), '[]'::jsonb)
  );
$function$;
revoke execute on function public._report_content(uuid, text) from public, anon, authenticated;
