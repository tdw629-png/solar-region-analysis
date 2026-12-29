import type { NextConfig } from "next";

// 모든 데이터는 브라우저가 Supabase에서 직접 읽으므로 정적 파일로 내보낸다(Vercel, GitHub Pages 모두 가능).
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const config: NextConfig = { output: "export", trailingSlash: true, basePath };
export default config;
