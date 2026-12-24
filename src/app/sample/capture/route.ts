// 샘플 레포트 캡쳐 이미지: sample-data 함수가 샘플 광고주 캡쳐인지 확인하고 서명 주소로 이동시킨다
import { SAMPLE_FN } from "@/lib/linkRpc";
import { relayRedirect } from "@/lib/sample";

export const dynamic = "force-dynamic";
const PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._\-\/가-힣]{1,200}\.(png|jpe?g|webp)$/;

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams.get("p") ?? "";
  if (!PATH.test(p) || p.includes("..")) return new Response(null, { status: 404 });
  return relayRedirect(`${SAMPLE_FN()}?capture=${encodeURIComponent(p)}`);
}
