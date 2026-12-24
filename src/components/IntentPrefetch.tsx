"use client";
// 클릭 직전 미리 불러오기
// 메뉴·링크에 마우스를 올리거나(PC) 손가락이 닿는 순간(휴대폰) 다음 화면의 데이터까지 미리 받아 둔다.
// 클릭할 때는 이미 받아 둔 내용을 바로 보여 주므로, 서버 왕복(약 0.2~0.4초)을 기다리는 느낌이 줄어든다.
// - 기본 <Link> 미리 불러오기는 '불러오는 중' 화면까지만 받는다(데이터는 클릭 후 요청).
// - 미리 받은 내용은 next.config.ts 의 staleTimes.static(30초)까지만 쓰고, 그 뒤 클릭하면 새로 불러온다.
//   저장 후 router.refresh() 를 하면 미리 받은 내용도 모두 비워진다.
// - 파일 내려받기(/export, download 속성), 외부 주소, 같은 화면 안 이동(#)은 건드리지 않는다.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";

const FULL = "full" as PrefetchKind;   // 데이터까지 미리 받기 (PrefetchKind.FULL)

const SKIP = /\/export(\/|$|\?)|\/auth\/|^\/admin\/capture|^\/sample\/(capture|file|quote)(\/|$|\?)/;

export default function IntentPrefetch() {
  const router = useRouter();
  useEffect(() => {
    const done = new Map<string, number>();   // 같은 주소를 짧은 시간에 여러 번 요청하지 않도록
    const onIntent = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (!/^\/(admin|r|sample)(\/|$)/.test(url.pathname) || SKIP.test(url.pathname)) return;
      if (url.pathname === location.pathname && url.search === location.search) return;   // 지금 화면 (# 이동 포함)
      const href = url.pathname + url.search;
      const now = Date.now();
      if (now - (done.get(href) ?? 0) < 25_000) return;
      done.set(href, now);
      router.prefetch(href, { kind: FULL });
    };
    document.addEventListener("pointerover", onIntent, { passive: true });
    document.addEventListener("touchstart", onIntent, { passive: true });
    document.addEventListener("focusin", onIntent);
    return () => {
      document.removeEventListener("pointerover", onIntent);
      document.removeEventListener("touchstart", onIntent);
      document.removeEventListener("focusin", onIntent);
    };
  }, [router]);
  return null;
}
