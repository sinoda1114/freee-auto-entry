# freee-auto-entry — プロジェクト指示

freee-auto-entry（`freee-auto-entry.vercel.app`）の AI 向けプロジェクト指示。

## 運用ルール（HOW）の正本

このプロジェクトの開発フロー（worktree / PR / push 前の 1 段ゲート `/ai-review` / デプロイ規律 / GitHub 正本 / Issue・Project タスク管理 / 供給網デフォルト）の要点は **本リポの `notes/`** にある（リポと一緒に travel する。Codex / Cursor もここを読む）。
詳細な挙動規律は `~/.claude/CLAUDE.md` グローバルが正本で、自分の端末の全 PJ に自動適用される。notes/ はその要約であり、食い違ったらグローバルを正とする。
**ここには挙動の再説明を書かない**（重複・ドリフト防止）。このファイルは**このプロジェクト固有の値だけ**を持つ。

- 開発フロー詳細: `notes/dev-workflow-multiagent.md`
- タスク管理詳細: `notes/task-management-issue-workflow.md`

## このプロジェクト固有の値

| 項目 | 値 |
|---|---|
| リポ実体 dir（統合＋デプロイ専用・ここで機能開発しない） | `~/dev/freee` |
| GitHub | `sinoda1114/freee-auto-entry` |
| デプロイ基盤 | Vercel（git 駆動・feature push = Preview / main マージ = Production） |
| 本番 URL | https://freee-auto-entry.vercel.app |
| 独自ドメイン | freee-auto-entry.vercel.app |
| 絶対 URL の env | `NEXT_PUBLIC_SITE_URL`（=`https://freee-auto-entry.vercel.app`・ハードコード禁止） |
| タスク正本 | GitHub Issue / Project「freee-auto-entry Tasks」(#7) |

## 役割境界（このプロジェクト）

<!-- 担当エージェント/領域を列挙して、担当外ファイルを触らない境界にする。例:
| 領域 | 担当 |
|---|---|
| UI / 配色 / 画面 | ui-feature |
| 認証 / 課金 | auth-billing |
| データ取得 | data-squad |
| 法務 / SEO / インフラ | legal-seo-infra |
| 整合監督・レビュー（実装しない） | reviewer |
-->

## スタック

Next.js（App Router / TypeScript / Tailwind CSS）。`create-next-app` で生成した雛形をベースにしている。

<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.
<!-- END:nextjs-agent-rules -->

## dev 規律

- dev サーバ起動中にビルド成果物を消したり本番ビルドを実行しない（壊れる）。dev は 1 つ。
- AI 検証は `tsc` / `eslint` / `test` で行う（手動確認をユーザーに丸投げしない）。
- `.env.local` は触らない・中身を出力しない（本番 env は Vercel ダッシュボードが正本）。
- シークレット（API キー・トークン）はログ / 出力に出さない。必要なら redact する。

## テストの絞り込み実行（Vitest）

- 作業中の確認は、影響を受けるテストだけに絞ってよい。
  - `npx vitest run --changed`: 未コミットの変更が影響するテスト
  - `npx vitest run --changed origin/HEAD`: 既定ブランチとの差分が影響するテスト
  - Vitest 5.1 以上のみ: `npx vitest run --since-last-run`（前回実行以降の変更と前回の失敗。実験的機能。4.x 以下では `Unknown option` で止まる）
- push 前・CI では絞らず全件を流す。
