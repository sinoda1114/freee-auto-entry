import { expect, it } from "vitest";
import { POST } from "./route";

const NOTE = "https://syuccho-teate.sinoda.workers.dev";

const post = (p: string, origin = NOTE): Promise<Response> =>
  POST(
    new Request("https://example.test/expenses/travel/receive", {
      method: "POST",
      headers: { origin },
      body: new URLSearchParams({ p }),
    }),
  );

it("受け取った内容をタブに移すページを返す", async () => {
  const response = await post("eyJ2IjoxfQ");
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('"eyJ2IjoxfQ"');
});

it("出張手当ノート以外からは受け取らない", async () => {
  expect((await post("eyJ2IjoxfQ", "https://evil.example")).status).toBe(403);
});

it.each(['"</script><script>alert(1)//', "", "a b"])(
  "ページに埋め込めない文字は受け取らない: %j",
  async (p) => {
    expect((await post(p)).status).toBe(400);
  },
);
