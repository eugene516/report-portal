"use client";
// 샘플 견적서: 인쇄 창 열기 (다운로드 = 인쇄 창에서 'PDF로 저장')
import { useEffect } from "react";

export default function AutoPrint({ button = false }: { button?: boolean }) {
  useEffect(() => { if (!button) { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); } }, [button]);
  if (!button) return null;
  return <button className="btn sm primary" onClick={() => window.print()} title="인쇄 창에서 대상을 'PDF로 저장'으로 고르세요">⤓ PDF로 저장</button>;
}
