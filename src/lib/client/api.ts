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
  const passcode = sessionPasscode ?? getPasscode();
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: form, headers: passcode ? { "x-demo-passcode": passcode } : {} });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as { error?: string; needsPasscode?: boolean } | null;
  if (!res.ok) throw new ApiError(json?.error ?? `The server returned an error (${res.status}).`, json?.needsPasscode === true);
  return json as T;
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
  return new File([blob], name, { type: TYPES[name.split(".").pop() ?? ""] ?? blob.type });
}
