"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [["/", "발전량 분석"], ["/my/", "내 발전 비교"], ["/guide/", "데이터 안내"], ["/admin/", "관리자"]] as const;

export default function Nav() {
  const path = usePathname().replace(/\/?$/, "/");
  return (
    <nav aria-label="주 메뉴">
      {LINKS.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}
