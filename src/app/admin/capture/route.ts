// 직원 화면 캡쳐·광고 소재 이미지 열람: GET /admin/capture?p={captures 버킷 안 경로}
// 화면 HTML에는 만료되지 않는 이 주소만 넣고, 이미지를 불러오는 순간 로그인 세션으로 2분짜리 서명 주소를 만들어 이동시킨다.
// (예전에는 화면을 그릴 때 10분짜리 서명 주소를 넣어, 레포트 상세보기를 열어 둔 채 10분이 지나 다른 탭을 열면 이미지가 깨졌다)
// 담당 여부는 저장소 정책(RLS)이 로그인 세션으로 다시 확인한다. 권한이 없거나 없는 파일이면 404.
// 광고주 링크 화면은 이 주소를 쓰지 않고 report-capture 함수(토큰 확인)를 쓴다.
import { getStaff } from "@/lib/auth";
import { supabaseForStaff } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._\-\/가-힣]{1,200}\.(png|jpe?g|webp)$/;

export async function GET(req: Request) {
  const deny = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  const path = new URL(req.url).searchParams.get("p") ?? "";
  if (!PATH.test(path) || path.includes("..")) return deny(404);
  if (!(await getStaff())) return deny(401);
  const db = await supabaseForStaff();
  const { data, error } = await db.storage.from("captures").createSignedUrl(path, 120);
  if (error || !data?.signedUrl) return deny(404);
  return new Response(null, {
    status: 302,
    headers: { Location: data.signedUrl, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
