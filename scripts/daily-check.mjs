// 매일 오전 9시 30분 지표 점검 (ego-browser) — 이 PC가 켜져 있고 ego 브라우저에 리포트 포털이 로그인되어 있어야 한다
//   1) DB 에서 이번 달 점검 대상을 모은다: 블로그 원고 · 플레이스 키워드 · 카페/당근 게시글(이번 달·지난달 게시중)
//   2) ego-browser 로 네이버 검색 · 게시글 · 리포트 포털 화면을 확인한다 (scripts/daily-check-round.mjs)
//   3) 결과를 DB 에 저장한다: blog_rank_results · place_rank_results · cafe_posts(삭제 여부 · 현재 조회/댓글)
//   4) 기록: G:\공유 드라이브\15. 회사 자체 PJT\report-portal\collection-scripts\daily-check\{날짜}\ (입력 · 결과 · 요약)
//   5) 정리: 플레이스 · 기타 노출 캡쳐는 광고주 · 키워드 · 달마다 가장 최근 한 장만 남기고 자동 삭제 (순위 기록은 유지)
// 실행: node scripts/daily-check.mjs            (예약: Windows 작업 "ReportPortal-DailyCheck" 매일 09:30, scripts/schedule-tasks.ps1)
//       node scripts/daily-check.mjs --dry      (대상만 확인, 브라우저 실행 · 저장 안 함)
// 네이버 광고 성과는 Supabase 예약 작업(매일 09:00)이 따로 수집한다.
import { execFileSync, execSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { APP, json, kst, kstDate, sql } from "./lib/db.mjs";
import { blogPostsThisMonth, keywordFromTitle, roundKey } from "./lib/channels.mjs";

const SITE = "https://report-portal-rho.vercel.app";
const ROOT = "G:\\공유 드라이브\\15. 회사 자체 PJT\\report-portal\\collection-scripts\\daily-check";
const day = kstDate();
const dir = join(ROOT, day);
mkdirSync(dir, { recursive: true });
const log = (m) => { const line = `[${kst().toISOString().slice(11, 19)}] ${m}`; console.log(line); appendFileSync(join(dir, "summary.txt"), line + "\n", "utf8"); };
// 처리 안 된 오류도 요약 기록에 남긴다 (예약 실행은 콘솔 출력이 남지 않음)
process.on("uncaughtException", (e) => { try { log(`오류로 중단: ${String(e?.message ?? e).slice(0, 500)}`); } finally { process.exit(1); } });
const period = day.slice(0, 7);
// period · prevPeriod 는 이 스크립트가 만든 YYYY-MM 값이라 SQL 에 바로 넣는다
const prevPeriod = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);

// 0) 자동 수집 채널 · 블로그 새 글 (RSS, 브라우저 없이) ---------------------------------------
const sources = sql(`select s.client_id as client, s.kind, s.url, c.name from public.client_sources s join public.clients c on c.id = s.client_id order by c.name, s.kind`);
for (const s of sources.filter((x) => x.kind === "blog")) {
  try {
    const posts = await blogPostsThisMonth(s.url, period);
    // 이미 등록된 글(주소의 글 번호가 같은 글)은 건너뛴다. 이번 달 글이 없으면 아무것도 넣지 않는다
    const added = sql(`
      insert into public.blog_posts (client_id, period, keyword, title, url, post_type, published_on, sort)
      select '${s.client}'::uuid, '${period}', x->>'keyword', x->>'title', x->>'url', '일반', (x->>'publishedOn')::date, 100 + (row_number() over (order by x->>'publishedOn'))::int
        from jsonb_array_elements(${json(posts.map((p) => ({ ...p, keyword: keywordFromTitle(p.title) })))}) x
       where not exists (select 1 from public.blog_posts b where b.client_id = '${s.client}'::uuid and b.url ~ ('/' || (x->>'postId') || '($|[/?#])'))
      returning id`);
    log(`${s.name} 블로그: 이번 달 글 ${posts.length}개 · 새로 등록 ${added.length}개`);
  } catch (e) { log(`${s.name} 블로그 RSS 오류: ${String(e).slice(0, 120)}`); }
}

// 1) 대상 ---------------------------------------------------------------------------------
const blog = sql(`select b.client_id as client, b.keyword, b.url from public.blog_posts b where b.period = '${period}' order by b.client_id, b.sort`)
  .map((b) => { const m = b.url.match(/blog\.naver\.com\/([^/?#]+)\/(\d+)/); return m ? { ...b, account: m[1], post: m[2] } : null; })
  .filter(Boolean);
// 블로그 추가 노출 키워드: 특정 원고 없이 광고주 블로그의 글 중 가장 높은 순위를 기록한다 (post "0" = 일치하는 원고 없음 → 같은 블로그 다른 글 순위로 잡힘)
const blogExtra = sql(`select k.client_id as client, k.keyword, s.url as src from public.tracked_keywords k
                         join public.client_sources s on s.client_id = k.client_id and s.kind = 'blog'
                        where k.kind = 'blog_extra' and k.active order by k.client_id, k.sort`)
  .map((k) => { const m = k.src.match(/blog\.naver\.com\/([^/?#]+)/); return m ? { client: k.client, keyword: k.keyword, url: null, account: m[1], post: "0" } : null; })
  .filter(Boolean);
// 블로그 추가 키워드 교체 후보 (매주 월요일 · 매월 1일, 또는 --pick-extra):
//   지난 두 달 블로그 원고 키워드의 주제("청량리안과의원 비문증" → "비문증")에 광고주 지역(원고 지역 + 광고주 지역)을 붙인 검색어를
//   함께 확인하고, 저장 단계에서 순위가 높은 것(EXTRA_MAX_RANK위 안)으로 추가 키워드를 바꾼다
//   - 이번 달 원고 주제(발행된 원고 + 파일 검수의 이번 달 '주제 · 키워드' 엑셀)와 겹치는 검색어는 쓰지 않는다
//   - 순위 안에 드는 것이 모자라면 개수를 억지로 채우지 않는다 (순위 밖 · 낮은 순위 키워드는 빼기)
const EXTRA_MAX_CAND = 50, EXTRA_MAX_RANK = 30, EXTRA_COUNT = 15;   // 추가 키워드는 15개 정도로 맞춘다
const pickExtra = process.argv.includes("--pick-extra") || kst().getUTCDay() === 1 || day.endsWith("-01");
const extraCand = [];
const extraBlocked = new Map();   // 광고주 → 이번 달 원고 주제 단어 (공백 없이)
const HOSP = /^(.+?)(안과의원|안과|의원|병원|클리닉|한의원|치과)$/;
const topicOf = (kw) => String(kw ?? "").trim().split(/\s+/).slice(1).join(" ");   // 첫 단어(지역+병원) 뒤가 주제
const blockedBy = (client, q) => { const s = q.replace(/\s+/g, ""); return [...(extraBlocked.get(client) ?? [])].find((t) => s.includes(t)) ?? null; };
async function plannedKeywords(client) {
  // 파일 검수 '주제 · 키워드' 이번 달 엑셀(지금 버전)의 '키워드' 열
  const [f] = sql(`select f.storage_path from public.review_items i join public.review_files f on f.item_id = i.id and f.version = i.version
                    where i.client_id = '${client}' and i.kind = 'keyword' and i.period = '${period}' and f.file_name ~* '[.]xlsx$' order by f.created_at desc limit 1`);
  if (!f) return [];
  const local = join(dir, "keyword-plan.xlsx");
  try {
    execFileSync(process.execPath, [join(APP, "node_modules/supabase/dist/supabase.js"), "storage", "cp", "--linked", "--experimental", "--workdir", APP, `ss:///reviews/${f.storage_path}`, "./keyword-plan.xlsx"], { cwd: dir, stdio: "ignore" });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(local);
    const out = [];
    for (const ws of wb.worksheets) {
      let col = 0;
      ws.eachRow((row) => {
        if (!col) { row.eachCell((c, i) => { if (String(c.text).trim() === "키워드") col = i; }); return; }
        const v = String(row.getCell(col).text ?? "").trim();
        if (v) out.push(v);
      });
    }
    return out;
  } catch (e) { log(`이번 달 키워드 엑셀을 읽지 못했습니다: ${String(e.message ?? e).slice(0, 120)}`); return []; }
  finally { rmSync(local, { force: true }); }
}
if (pickExtra) {
  const owners = [...new Map(blogExtra.map((k) => [k.client, k])).values()];
  for (const o of owners) {
    const [cl] = sql(`select area from public.clients where id = '${o.client}'`);
    const areas = String(cl?.area ?? "").split(/[·,/]|\s{2,}/).map((x) => x.trim().split(/\s+/).pop()).filter((x) => x && x.length >= 2);
    // 이번 달 원고 주제 → 겹치는 검색어 제외 (주제의 첫 단어 기준: "백내장 수술 후 관리" → 백내장)
    const thisMonth = [...sql(`select keyword from public.blog_posts where client_id = '${o.client}' and period = '${period}'`).map((x) => x.keyword), ...(await plannedKeywords(o.client))];
    extraBlocked.set(o.client, new Set(thisMonth.map((k) => topicOf(k).split(/\s+/)[0]).filter((t) => t && t.length >= 2)));
    // 후보 주제: 지난 두 달 원고
    const kws = sql(`select keyword from public.blog_posts where client_id = '${o.client}' and period in ('${prevPeriod}', to_char(to_date('${prevPeriod}-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM')) order by period desc, sort`).map((x) => x.keyword);
    const have = new Set(blogExtra.filter((k) => k.client === o.client).map((k) => k.keyword));
    // 주제마다 지역을 붙인 검색어 목록 → 주제를 돌아가며 하나씩 뽑아 모든 주제가 고르게 들어가게
    const lists = kws.map((kw) => {
      const w = kw.trim().split(/\s+/);
      const m = w[0]?.match(HOSP);
      const topic = w.slice(1).join(" ");
      return topic ? [m?.[1], ...areas].filter(Boolean).map((region) => `${region} ${topic}`) : [];
    });
    const seen = new Set();
    for (let i = 0; seen.size < EXTRA_MAX_CAND && lists.some((l) => l[i]); i++) {
      for (const l of lists) {
        const q = l[i];
        if (!q || have.has(q) || seen.has(q) || seen.size >= EXTRA_MAX_CAND || blockedBy(o.client, q)) continue;
        seen.add(q);
        extraCand.push({ client: o.client, keyword: q, url: null, account: o.account, post: "0", candidate: true });
      }
    }
    if (extraBlocked.get(o.client).size) log(`블로그 추가 키워드: 이번 달 원고 주제 제외 (${[...extraBlocked.get(o.client)].join(", ")})`);
  }
}
// 기타 노출: 기타 · AEO 키워드를 합쳐 한 번씩 (홈페이지 주소는 '홈페이지 칼럼' 수집 채널의 도메인)
// 저장 테이블(exposure_results)이 아직 DB에 없으면 건너뛴다
const hasExposure = sql(`select to_regclass('public.exposure_results') is not null as ok`)[0]?.ok === true;
const exposure = !hasExposure ? [] : sql(`select distinct on (k.client_id, k.keyword) k.client_id as client, k.keyword, c.name,
                             (select regexp_replace(substring(s.url from '^https?://([^/]+)'), '^www\\.', '') from public.client_sources s where s.client_id = k.client_id and s.kind = 'column' limit 1) as domain
                        from public.tracked_keywords k join public.clients c on c.id = k.client_id
                       where k.kind in ('aeo', 'etc') and k.active order by k.client_id, k.keyword`)
  .map((x, i) => ({ ...x, idx: i + 1 }));
// 플레이스 순위 키워드 + 플레이스 광고 전용 키워드(place_ad: 첫 페이지 광고 자리 순위만, 캡쳐 없음). 같은 키워드는 순위 키워드로 한 번만
const place = sql(`select k.client_id as client, k.keyword, c.name as "placeName", k.kind = 'place_ad' as "adOnly",
                           row_number() over (partition by k.client_id order by k.kind = 'place_ad', k.important desc, k.sort, k.keyword) as idx
                      from public.tracked_keywords k join public.clients c on c.id = k.client_id
                     where k.active and (k.kind = 'place' or (k.kind = 'place_ad' and not exists (
                             select 1 from public.tracked_keywords x where x.client_id = k.client_id and x.kind = 'place' and x.active and x.keyword = k.keyword)))
                     order by c.name, idx`);
const cafe = sql(`select p.id, p.url from public.cafe_posts p where p.status = '게시중' and p.period in ('${period}', '${prevPeriod}') order by p.posted_on`);
const first = sql(`select id from public.clients order by name limit 1`)[0];
// 광고주가 하나도 안 읽히면 DB 조회 실패(부팅 직후 네트워크 · CLI 로그인 등): 빈 점검으로 끝내지 않고 실패로 남긴다
if (!first) { log("DB 조회 실패: 광고주 목록을 읽지 못했습니다. 네트워크 · Supabase CLI 로그인을 확인한 뒤 다시 실행하세요."); process.exit(1); }
const portal = [["대시보드", "/admin"], ["광고주 현황", "/admin/clients"], ["업무 확인", "/admin/tasks"], ...(first ? [["광고주 리포트", `/admin/clients/${first.id}`]] : [])];
const captureDir = join(dir, "captures").replace(/\\/g, "/");
mkdirSync(captureDir, { recursive: true });
// --only=place 처럼 일부만 다시 확인할 수 있다 (blog · place · exposure · cafe · channels · portal)
const only = process.argv.find((x) => x.startsWith("--only="))?.slice(7).split(",");
const pick = (k, v) => (!only || only.includes(k) ? v : []);
const job = { site: SITE, period, blog: pick("blog", [...blog, ...blogExtra, ...extraCand]), place: pick("place", place), exposure: pick("exposure", exposure), cafe: pick("cafe", cafe), portal: pick("portal", portal), captureDir, sources: pick("channels", sources.filter((x) => x.kind !== "blog")) };
const input = join(dir, "input.json"), output = join(dir, "result.json");
writeFileSync(input, JSON.stringify(job, null, 1), "utf8");
log(`대상: 블로그 ${blog.length} · 추가 키워드 ${blogExtra.length}${extraCand.length ? ` (교체 후보 ${extraCand.length})` : ""} · 기타 노출 ${exposure.length} · 플레이스 ${place.length} · 게시글 ${cafe.length} · 화면 ${portal.length}`);
if (process.argv.includes("--dry")) process.exit(0);

// 2) ego-browser 실행 ----------------------------------------------------------------------
const launcher = join(dir, "run.mjs");
writeFileSync(launcher, `globalThis.__RP_CHECK = ${JSON.stringify({ input, output })};\nawait import(${JSON.stringify(pathToFileURL(join(APP, "scripts/daily-check-round.mjs")).href)});\n`, "utf8");
try {
  // ego-browser 는 .cmd 라 셸로 실행한다. 경로는 URL 인코딩되어 공백·따옴표가 없다
  // PC를 켠 직후 예약 실행은 PATH 에 ego-browser 가 아직 없을 수 있다 → 설치 경로가 있으면 그 경로로
  const egoExe = join(process.env.USERPROFILE ?? "", ".local", "share", "ego", "active_version_dir", "ego-browser.exe");
  const ego = existsSync(egoExe) ? `"${egoExe}"` : "ego-browser";
  const out = execSync(`${ego} nodejs -e "await import('${pathToFileURL(launcher).href}')"`, { encoding: "utf8", timeout: 50 * 60_000, maxBuffer: 16 * 1024 * 1024 });
  log(out.trim().split(/\r?\n/).filter((l) => l.trim()).slice(-1)[0] ?? "");
} catch (e) {
  log(`브라우저 점검 중단: ${String(e.message ?? e).slice(0, 300)}`);
}
if (!existsSync(output)) { log("결과 파일이 없어 저장을 건너뜁니다."); process.exit(1); }
const r = JSON.parse(readFileSync(output, "utf8"));
// 추가 노출 키워드(url 없음): 같은 블로그 글 중 최고 순위를 순위 · 링크로 옮긴다
const extraRes = (r.blog ?? []).filter((b) => !b.url).map((b) => ({ ...b, url: b.mainOther?.url ?? b.tabOther?.url ?? null, main: b.mainOther?.rank ?? null, blogTab: b.tabOther?.rank ?? null, mainOther: null, tabOther: null }));
const candKeys = new Set(extraCand.map((c) => `${c.client}|${c.keyword}`));
const candRes = extraRes.filter((b) => candKeys.has(`${b.client}|${b.keyword}`));
r.blog = [...(r.blog ?? []).filter((b) => b.url), ...extraRes.filter((b) => !candKeys.has(`${b.client}|${b.keyword}`))];
if (candRes.length) sql(`
  insert into public.blog_rank_results (client_id, keyword, post_url, main_rank, blog_tab_rank, main_other, tab_other, collected_at, method)
  select (x->>'client')::uuid, x->>'keyword', x->>'url', (x->>'main')::int, (x->>'blogTab')::int, null, null, (x->>'at')::timestamptz, 'ego-browser 추가 키워드 후보'
    from jsonb_array_elements(${json(candRes)}) x`);
// 추가 키워드 교체: 지금 키워드 + 후보 중 순위(네이버 메인 · 블로그 탭 중 높은 쪽)가 높은 순으로 같은 개수만큼
if (candRes.length) {
  const score = (b) => Math.min(b.main ?? Infinity, b.blogTab ?? Infinity);
  for (const client of new Set(candRes.map((b) => b.client))) {
    const cur = blogExtra.filter((k) => k.client === client).map((k) => k.keyword);
    const all = [...extraRes.filter((b) => b.client === client)].sort((a, b) => score(a) - score(b) || (cur.includes(b.keyword) ? 1 : 0) - (cur.includes(a.keyword) ? 1 : 0));
    // EXTRA_MAX_RANK위 안 · 이번 달 원고 주제와 안 겹치는 것만, EXTRA_COUNT개까지. 모자라도 낮은 순위로 채우지 않는다
    const chosen = all.filter((b) => score(b) <= EXTRA_MAX_RANK && !blockedBy(client, b.keyword)).slice(0, EXTRA_COUNT).map((b) => b.keyword);
    if (!chosen.length) { log(`블로그 추가 키워드: ${EXTRA_MAX_RANK}위 안에 드는 후보가 없어 그대로 둡니다`); continue; }
    const out = cur.filter((k) => !chosen.includes(k)), inn = chosen.filter((k) => !cur.includes(k));
    if (!out.length && !inn.length) { log(`블로그 추가 키워드: 후보 ${candRes.filter((b) => b.client === client).length}개 확인 · 바꿀 키워드 없음`); continue; }
    // 뺀 키워드는 지우지 않고 끈다 (지난 달 리포트 · 순위 기록은 그대로)
    sql(`update public.tracked_keywords set active = false where client_id = '${client}' and kind = 'blog_extra' and active
           and not (keyword = any(array(select jsonb_array_elements_text(${json(chosen)}))))`);
    sql(`
      insert into public.tracked_keywords (client_id, kind, keyword, sort, active)
      select '${client}', 'blog_extra', x.k, x.i::int - 1, true from jsonb_array_elements_text(${json(chosen)}) with ordinality x(k, i)
      on conflict (client_id, kind, keyword) do update set active = true, sort = excluded.sort`);
    log(`블로그 추가 키워드 교체: 뺌 ${out.join(", ")} → 추가 ${inn.map((k) => `${k}(${score(all.find((b) => b.keyword === k))}위)`).join(", ")}`);
  }
}

// 3) 저장 ----------------------------------------------------------------------------------
if (r.blog?.length) sql(`
  insert into public.blog_rank_results (client_id, keyword, post_url, main_rank, blog_tab_rank, main_other, tab_other, collected_at, method)
  select (x->>'client')::uuid, x->>'keyword', x->>'url', (x->>'main')::int, (x->>'blogTab')::int, x->'mainOther', x->'tabOther', (x->>'at')::timestamptz, 'ego-browser 매일 점검'
    from jsonb_array_elements(${json(r.blog)}) x`);
// 플레이스 캡쳐 → 비공개 저장소 captures/{광고주}/place/{시각}/{번호}.jpg (CLI 로그인으로 업로드)
const stampDir = kst().toISOString().slice(0, 16).replace("T", "_").replace(":", "");
const upload = (file, dest) => execFileSync(process.execPath, [join(APP, "node_modules/supabase/dist/supabase.js"), "storage", "cp", "--linked", "--experimental", "--workdir", APP, "--content-type", "image/jpeg", "./" + basename(file), `ss:///captures/${dest}`], { cwd: dirname(file), stdio: "ignore" });
for (const p of r.place ?? []) {
  p.adCapturePath = null;
  if (p.adCapture && existsSync(p.adCapture)) {
    const dest = `${p.client}/place-ad/${stampDir}/${String(p.idx).padStart(2, "0")}.jpg`;
    try { upload(p.adCapture, dest); p.adCapturePath = dest; } catch { log(`광고 캡쳐 업로드 실패: ${p.keyword}`); }
  }
  if (!p.capture || !existsSync(p.capture)) { p.capturePath = null; continue; }
  const dest = `${p.client}/place/${stampDir}/${String(p.idx).padStart(2, "0")}.jpg`;
  try {
    // 원본은 상대 경로로 넘긴다 (CLI 가 "G:" 같은 드라이브 문자를 원격 주소로 오해함)
    execFileSync(process.execPath, [join(APP, "node_modules/supabase/dist/supabase.js"), "storage", "cp", "--linked", "--experimental", "--workdir", APP, "--content-type", "image/jpeg", "./" + basename(p.capture), `ss:///captures/${dest}`], { cwd: dirname(p.capture), stdio: "ignore" });
    p.capturePath = dest;
  } catch { p.capturePath = null; log(`캡쳐 업로드 실패: ${p.keyword}`); }
}
// 광고 페이지(ad_page) 칸이 아직 없으면(마이그레이션 전) 빼고 저장한다
const hasAdPage = sql(`select 1 as ok from information_schema.columns where table_schema = 'public' and table_name = 'place_rank_results' and column_name = 'ad_page'`).length > 0;
if (r.place?.length) sql(`
  insert into public.place_rank_results (client_id, keyword, rank, ad_rank, ${hasAdPage ? "ad_page, " : ""}page, capture_path, ad_capture_path, collected_at, method)
  select (x->>'client')::uuid, x->>'keyword', (x->>'rank')::int, (x->>'adRank')::int, ${hasAdPage ? "(x->>'adPage')::int, " : ""}(x->>'page')::int, x->>'capturePath', x->>'adCapturePath', (x->>'at')::timestamptz, 'ego-browser 매일 점검'
    from jsonb_array_elements(${json(r.place.filter((p) => !p.noBlock))}) x`);
// 기타 노출 캡쳐 → captures/{광고주}/exposure/{시각}/{번호}.jpg
for (const x of r.exposure ?? []) {
  x.capturePath = null;
  if (!x.capture || !existsSync(x.capture)) continue;
  const dest = `${x.client}/exposure/${stampDir}/${String(x.idx).padStart(2, "0")}.jpg`;
  try { upload(x.capture, dest); x.capturePath = dest; } catch { log(`기타 노출 캡쳐 업로드 실패: ${x.keyword}`); }
}
if (r.exposure?.length) sql(`
  insert into public.exposure_results (client_id, keyword, homepage_rank, ai_shown, ai_mention, powerlink_rank, capture_path, collected_at, method)
  select (x->>'client')::uuid, x->>'keyword', (x->>'homepage')::int, coalesce((x->>'aiShown')::boolean, false), coalesce((x->>'aiMention')::boolean, false), (x->>'powerlink')::int, x->>'capturePath', (x->>'at')::timestamptz, 'ego-browser 매일 점검'
    from jsonb_array_elements(${json(r.exposure)}) x`);
if (r.cafe?.length) sql(`
  update public.cafe_posts p
     set status = case when (x->>'deleted')::boolean then '삭제됨' else p.status end,
         current_views = coalesce((x->>'views')::int, p.current_views),
         current_comments = coalesce((x->>'comments')::int, p.current_comments),
         checked_at = (x->>'at')::timestamptz
    from jsonb_array_elements(${json(r.cafe)}) x
   where p.id = (x->>'id')::uuid`);

// 홈페이지 칼럼: 이번 달 글 중 아직 없는 것만 (주소의 idx 로 비교)
if (r.columns?.length) {
  const n = sql(`
    insert into public.web_columns (client_id, period, title, url, published_on, sort)
    select (x->>'client')::uuid, '${period}', x->>'title', x->>'url', (x->>'date')::date, 100 + (row_number() over (order by x->>'date'))::int
      from jsonb_array_elements(${json(r.columns)}) x
     where not exists (select 1 from public.web_columns w where w.client_id = (x->>'client')::uuid and substring(w.url from 'idx=(\\d+)') = substring(x->>'url' from 'idx=(\\d+)'))
    returning id`).length;
  log(`홈페이지 칼럼: 이번 달 ${r.columns.length}개 · 새로 등록 ${n}개`);
}
// SNS 소식 → 카드뉴스 회차 (같은 제목이면 한 회차, 채널별 링크). 이미 있는 링크는 건너뛴다
if (r.sns?.length) {
  const groups = new Map();
  for (const p of r.sns) {
    const key = `${p.client}|${roundKey(p.title) || p.url}`;
    const g = groups.get(key) ?? { client: p.client, key: roundKey(p.title) || p.url, title: p.title, date: p.date, links: [] };
    if (p.date < g.date) g.date = p.date;
    if (p.media === "인스타그램" || !g.title) g.title = p.title || g.title;
    g.links.push({ media: p.media, url: p.url });
    groups.set(key, g);
  }
  // 카카오채널은 사진만 올린 글에 "2026년 11월 11일의 소식" 같은 제목을 붙인다.
  // 이런 글은 같은 광고주 · 같은 날 제목이 있는 회차가 하나뿐이면 그 회차에 합친다 (같은 카드뉴스를 채널마다 올린 것)
  const generic = (t) => !t || /^(\d{4}년\s*)?\d{1,2}월\s*\d{1,2}일(의)?\s*소식$/.test(t.trim());
  for (const [k, g] of groups) {
    if (!generic(g.title)) continue;
    const same = [...groups.values()].filter((o) => o !== g && o.client === g.client && o.date === g.date && !generic(o.title));
    if (same.length !== 1) continue;
    same[0].links.push(...g.links);
    groups.delete(k);
  }
  const list = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date));
  sql(`
    do $do$
    declare g jsonb; v_round uuid; v_no int;
    begin
      for g in select * from jsonb_array_elements(${json(list)}) loop
        select id into v_round from public.cardnews_rounds
         where client_id = (g->>'client')::uuid and period = '${period}'
           and (auto_key = g->>'key' or exists (select 1 from public.cardnews_links l, jsonb_array_elements(g->'links') k where l.round_id = cardnews_rounds.id and l.url = k->>'url'))
         limit 1;
        if v_round is null then
          select coalesce(max(round_no), 0) + 1 into v_no from public.cardnews_rounds where client_id = (g->>'client')::uuid and period = '${period}';
          insert into public.cardnews_rounds (client_id, period, round_no, posted_on, topic, auto_key)
          values ((g->>'client')::uuid, '${period}', v_no, (g->>'date')::date, nullif(g->>'title', ''), g->>'key') returning id into v_round;
        end if;
        insert into public.cardnews_links (round_id, client_id, media, url)
        select v_round, (g->>'client')::uuid, k->>'media', k->>'url' from jsonb_array_elements(g->'links') k
         where not exists (select 1 from public.cardnews_links l where l.client_id = (g->>'client')::uuid and l.url = k->>'url');
      end loop;
    end $do$`);
  log(`SNS 소식: 이번 달 게시물 ${r.sns.length}개 · 회차 ${list.length}개로 정리`);
}

// 4) 요약 ----------------------------------------------------------------------------------
const deleted = (r.cafe ?? []).filter((c) => c.deleted).length;
const ranked = (r.blog ?? []).filter((b) => !extraRes.includes(b) && (b.main != null || b.blogTab != null)).length;
log(`블로그 추가 키워드: ${extraRes.length}개 중 노출 ${extraRes.filter((b) => b.main != null || b.blogTab != null).length}개`);
const shownPlace = (r.place ?? []).filter((p) => p.rank != null).length;   // 정상 노출 키워드 수
const shots = (r.place ?? []).filter((p) => p.capturePath).length;
const adShots = (r.place ?? []).filter((p) => p.adCapturePath).length;
log(`저장: 블로그 ${r.blog?.length ?? 0}건(노출 ${ranked}) · 플레이스 ${r.place?.length ?? 0}건(정상 노출 ${shownPlace} · 캡쳐 ${shots} · 광고 노출 캡쳐 ${adShots}) · 게시글 ${r.cafe?.length ?? 0}건(삭제 감지 ${deleted})`);
if (r.exposure?.length) {
  const ex = r.exposure;
  log(`기타 노출: ${ex.length}개 · 홈페이지 ${ex.filter((x) => x.homepage != null).length} · AI 브리핑 언급 ${ex.filter((x) => x.aiMention).length}(브리핑 표시 ${ex.filter((x) => x.aiShown).length}) · 파워링크 ${ex.filter((x) => x.powerlink != null).length} · 캡쳐 ${ex.filter((x) => x.capturePath).length}`);
}
for (const p of r.portal ?? []) log(`화면 ${p.name}: ${p.ok ? "정상" : `확인 필요 (${p.note})`}`);
for (const e of r.errors ?? []) log(`오류: ${e}`);
if (r.portal?.some((p) => p.note === "로그인이 풀려 있음")) log("※ ego 브라우저에서 리포트 포털에 다시 로그인해 주세요.");

// 5) 정리: 플레이스 캡쳐(정상 노출 · 광고 노출)는 광고주 · 키워드 · 달마다 가장 최근 한 장만 남긴다 -------------------
// 리포트는 그 달 마지막 점검 캡쳐만 보여 주므로, 더 최근 캡쳐가 생긴 이전 캡쳐는 지우고 기록의 캡쳐 경로만 비운다(순위 기록은 유지).
// 이 PC 기록 폴더의 캡쳐 사본({날짜}/captures)은 저장소에 올라가 있으므로 다음 날 지운다. 게시글(카페) 캡쳐는 지우지 않는다.
const old = sql(`
  with r as (
    select client_id, keyword, collected_at, 'place' as kind, capture_path as path from public.place_rank_results where capture_path is not null
    union all
    select client_id, keyword, collected_at, 'ad', ad_capture_path from public.place_rank_results where ad_capture_path is not null
    ${hasExposure ? "union all select client_id, keyword, collected_at, 'exposure', capture_path from public.exposure_results where capture_path is not null" : ""}),
  ranked as (
    select path, row_number() over (partition by client_id, keyword, kind, to_char(collected_at at time zone 'Asia/Seoul', 'YYYY-MM') order by collected_at desc) as rn from r)
  select distinct path from ranked where rn > 1 and path not in (select path from ranked where rn = 1) order by path limit 2000`).map((o) => o.path);
const removed = [];
for (let i = 0; i < old.length; i += 50) {
  const chunk = old.slice(i, i + 50);
  try {
    execFileSync(process.execPath, [join(APP, "node_modules/supabase/dist/supabase.js"), "storage", "rm", "--linked", "--experimental", "--yes", "--workdir", APP, ...chunk.map((n) => `ss:///captures/${n}`)], { cwd: APP, stdio: "ignore" });
    removed.push(...chunk);
  } catch { log(`이전 캡쳐 삭제 실패: ${chunk.length}장 (다음 점검 때 다시 시도)`); }
}
if (removed.length) sql(`
  update public.place_rank_results set capture_path = null where capture_path = any(select jsonb_array_elements_text(${json(removed)}));
  update public.place_rank_results set ad_capture_path = null where ad_capture_path = any(select jsonb_array_elements_text(${json(removed)}));
  ${hasExposure ? `update public.exposure_results set capture_path = null where capture_path = any(select jsonb_array_elements_text(${json(removed)}));` : ""}`);
let oldDirs = 0;
for (const d of readdirSync(ROOT)) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < day && existsSync(join(ROOT, d, "captures"))) { rmSync(join(ROOT, d, "captures"), { recursive: true, force: true }); oldDirs++; }
}
if (removed.length || oldDirs) log(`정리: 이전 캡쳐 ${removed.length}장 삭제(달마다 최근 한 장 유지) · 기록 폴더 캡쳐 사본 ${oldDirs}일치 삭제`);
