"use client";

export class ApiError extends Error {
  constructor(
    message: string,
    public needsPasscode = false,
  ) {
    super(message);
  }
}

const PASSCODE_KEY = "claimback.passcode";

export function getPasscode(): string | null {
  try {
    return localStorage.getItem(PASSCODE_KEY);
  } catch {
    return null;
  }
}

export function setPasscode(value: string) {
  try {
    localStorage.setItem(PASSCODE_KEY, value);
  } catch {
    // storage blocked: the passcode only lasts for this page
  }
  sessionPasscode = value;
}

let sessionPasscode: string | null = null;

export async function postForm<T>(url: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: form, headers: headers() });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as { error?: string; needsPasscode?: boolean } | null;
  if (!res.ok) throw new ApiError(json?.error ?? `The server returned an error (${res.status}).`, json?.needsPasscode === true);
  return json as T;
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const passcode = sessionPasscode ?? getPasscode();
  return passcode ? { ...extra, "x-demo-passcode": passcode } : extra;
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: JSON.stringify(body), headers: headers({ "Content-Type": "application/json" }) });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as { error?: string; needsPasscode?: boolean } | null;
  if (!res.ok) throw new ApiError(json?.error ?? `The server returned an error (${res.status}).`, json?.needsPasscode === true);
  return json as T;
}

/** Posts a form and reads a stream of JSON lines: progress events, then one "done" or "error" line. */
export async function postStream<T, P>(url: string, form: FormData, onProgress: (p: P) => void): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: form, headers: headers() });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.");
  }
  if (!res.ok || !res.body) {
    const json = (await res.json().catch(() => null)) as { error?: string; needsPasscode?: boolean } | null;
    throw new ApiError(json?.error ?? `The server returned an error (${res.status}).`, json?.needsPasscode === true);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line) as { type: string; data?: T; error?: string } & P;
      if (msg.type === "progress") onProgress(msg);
      else if (msg.type === "done") return msg.data as T;
      else if (msg.type === "error") throw new ApiError(msg.error ?? "Something went wrong.");
    }
    if (done) break;
  }
  throw new ApiError("The connection closed before the answer arrived. Try again.");
}

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  txt: "text/plain",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export async function sampleFile(name: string): Promise<File> {
  const res = await fetch(`/samples/${name}`);
  if (!res.ok) throw new ApiError(`Sample ${name} is missing.`);
  const blob = await res.blob();
  return new File([blob], name.split("/").pop() ?? name, { type: TYPES[name.split(".").pop() ?? ""] ?? blob.type });
}
