/**
 * Largest upload, in MB. 4 by default because the hosted demo runs on Vercel, whose functions refuse requests over
 * 4.5 MB. When you run ClaimBack yourself, set NEXT_PUBLIC_MAX_UPLOAD_MB (for example 25) to read bigger scheme decks.
 */
export const MAX_UPLOAD_MB = Math.max(1, Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB) || 4);
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
