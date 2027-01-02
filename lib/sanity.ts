import { createClient, SanityClient } from "@sanity/client";

export const SANITY_PROJECT_ID =
  process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || "ua97268i";

export const SANITY_DATASET =
  process.env.NEXT_PUBLIC_SANITY_DATASET || "production";

export const SANITY_STATE_DOC_ID = "careergyan_state_v1";

export function hasSanityStorage(): boolean {
  return Boolean(
    SANITY_PROJECT_ID && SANITY_DATASET && process.env.SANITY_API_TOKEN
  );
}

let cachedClient: SanityClient | null = null;

export function getSanityWriteClient(): SanityClient {
  if (!cachedClient) {
    cachedClient = createClient({
      projectId: SANITY_PROJECT_ID,
      dataset: SANITY_DATASET,
      apiVersion: "2025-01-01",
      token: process.env.SANITY_API_TOKEN,
      useCdn: false,
    });
  }
  return cachedClient;
}
