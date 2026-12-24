// 샘플 레포트 파일 검수 원고: ?id={파일 ID}[&download=파일이름]
// sample-data 함수가 샘플로 고른 원고(유형별 4건)의 파일인지 확인하고 서명 주소로 이동시킨다
import { SAMPLE_FN } from "@/lib/linkRpc";
import { relayRedirect } from "@/lib/sample";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const id = sp.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response(null, { status: 404 });
  const dl = sp.get("download");
  return relayRedirect(`${SAMPLE_FN()}?file=${id}${dl ? `&download=${encodeURIComponent(dl.slice(0, 200))}` : ""}`);
}
