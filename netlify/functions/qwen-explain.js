import { handleQwenRequest } from "../../src/modules/ai/server/qwen-handler.ts";

// Netlify Functions v1 handler + esbuild bundler (see netlify.toml).
// Avoid v2 default export / `export const config` here because v2 uses NFT,
// whose pnpm symlinks fail on Windows, and v2 config is ignored by v1 handlers.
export async function handler(event) {
  try {
    const method = event.httpMethod;
    const headers = new Headers();
    for (const [name, value] of Object.entries(event.headers || {})) {
      if (value != null) headers.set(name, value);
    }
    const request = new Request(event.rawUrl, {
      method,
      headers,
      ...(method === "GET" || method === "HEAD" ? {} : {
        body: event.isBase64Encoded
          ? Buffer.from(event.body || "", "base64")
          : event.body || "",
      }),
    });
    const response = await handleQwenRequest(request, process.env);
    return {
      statusCode: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    };
  } catch {
    return {
      statusCode: 500,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
      body: '{"error":"function_error"}',
    };
  }
}
