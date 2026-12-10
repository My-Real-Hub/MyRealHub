export class RequestBodyTooLargeError extends Error {}

// Enforce the real byte limit even for chunked bodies or missing/false headers.
export async function readLimitedJson(request: Pick<Request, "headers" | "body">, maxBytes: number): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new RequestBodyTooLargeError("Request body is too large.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("Missing JSON body.");
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new RequestBodyTooLargeError("Request body is too large.");
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}
