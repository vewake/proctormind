/**
 * Tiny client-side fetch helper. All API routes return JSON; errors are `{ error: string }`.
 *
 *   const { user } = await api<{ user: UserView }>("/api/auth/me");
 *   await api("/api/interviews", { method: "POST", body: { mode: "oa" } });
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Opts = Omit<RequestInit, "body"> & { body?: unknown };

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const { body, headers, ...rest } = opts;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(path, {
    ...rest,
    method: rest.method ?? (body !== undefined ? "POST" : "GET"),
    headers: isForm ? headers : { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? safeParse(text) : null;
  if (!res.ok) {
    const msg =
      data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : res.statusText;
    throw new ApiError(res.status, msg || `Request failed (${res.status})`);
  }
  return data as T;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
