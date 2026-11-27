export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** 401/403: credentials or permissions are wrong. Retrying cannot fix it. */
export class AuthError extends HttpError {
  constructor(status: number, service: string) {
    super(status, `${service} 拒絕存取（HTTP ${status}）：請確認 token 是否有效、是否已將資料庫／專案分享給這個整合帳號。`);
    this.name = "AuthError";
  }
}

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  service?: string;
  sleep?: (ms: number) => Promise<void>;
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

/**
 * Calls `fn` and retries rate limits and transient server errors with
 * exponential backoff (honouring Retry-After). Auth errors fail fast.
 */
export async function withRetry(fn: () => Promise<Response>, opts: RetryOptions = {}): Promise<Response> {
  const { attempts = 3, baseDelayMs = 500, service = "API", sleep = defaultSleep } = opts;
  let last: Response | undefined;
  for (let i = 0; i < attempts; i++) {
    const res = await fn();
    if (res.ok) return res;
    if (res.status === 401 || res.status === 403) throw new AuthError(res.status, service);
    if (!RETRYABLE.has(res.status)) {
      throw new HttpError(res.status, `${service} 回應 HTTP ${res.status}：${(await res.text()).slice(0, 200)}`);
    }
    last = res;
    if (i < attempts - 1) {
      const retryAfter = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : baseDelayMs * 2 ** i);
    }
  }
  throw new HttpError(last!.status, `${service} 在 ${attempts} 次嘗試後仍失敗（HTTP ${last!.status}）`);
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
