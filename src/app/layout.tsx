import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import Nav from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "지역별 태양광 발전량 분석",
  description: "전국 시도별·시간별 태양광 발전량 추이와 내 발전소 비교",
  openGraph: { type: "website", locale: "ko_KR", siteName: "지역별 태양광 발전량", title: "지역별 태양광 발전량 분석", description: "전국 시도별·시간별 태양광 발전량 추이와 내 발전소 비교" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <header className="top"><div className="wrap"><Link className="brand" href="/">지역별 태양광 발전량</Link><Nav /></div></header>
        <main className="wrap">{children}</main>
        <footer className="wrap">
          <p>자료: 한국전력거래소 「지역별 시간별 태양광 발전량 정보」(공공데이터포털). 전력시장에 회원으로 가입한 발전소만 집계하며, 한전과 직접 거래하는 발전소와 자가용 설비는 빠져 있습니다.</p>
          <p>ESS 충·방전량이 섞여 있어 밤에도 발전량이 나타날 수 있습니다. 시간은 끝나는 시각 기준입니다(13시 = 12~13시).</p>
        </footer>
      </body>
    </html>
  );
}
