import { timingSafeEqual } from "node:crypto";

function tokensMatch(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}

export function previewCheckUnauthorized(
  request: Request,
): Response | null {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "preview") {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const expectedToken = process.env.CLAUDE_WIF_CHECK_TOKEN?.trim();
  if (!expectedToken) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  const actualToken = authHeader.startsWith(prefix)
    ? authHeader.slice(prefix.length)
    : "";
  if (!tokensMatch(actualToken, expectedToken)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  return null;
}
