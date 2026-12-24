import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Vercel の関数は glibc 環境で動くため、musl 用と wasm 用のネイティブバイナリは使われない。
  // 同梱するとデプロイごとに Function Storage（無料枠 10GB）を消費するので除外する。
  outputFileTracingExcludes: {
    "/*": [
      "**/node_modules/@libsql/linux-x64-musl/**",
      "**/node_modules/@img/*linuxmusl*/**",
      "**/node_modules/@img/sharp-wasm32/**",
    ],
  },
  experimental: {
    // TypeScript 7 は JS Compiler API がないため CLI 経由で型チェックする
    useTypeScriptCli: true,
    optimizePackageImports: ["@heroui/react"],
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
    // 領収書写真の Server Action アップロード用（Vercel 上限は約 4.5MB）
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
