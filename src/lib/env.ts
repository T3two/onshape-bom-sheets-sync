import { AppStatusResponse } from "./types";

export interface OnshapeConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  oauthUrl: string;
  apiBaseUrl: string;
}

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

function readEnv(key: string): string | undefined {
  const value = process.env[key];
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getOnshapeConfig(): OnshapeConfig | null {
  const clientId = readEnv("ONSHAPE_CLIENT_ID");
  const clientSecret = readEnv("ONSHAPE_CLIENT_SECRET");
  const redirectUri = readEnv("ONSHAPE_REDIRECT_URI");
  if (!clientId || !clientSecret || !redirectUri) {
    return null;
  }
  return {
    clientId,
    clientSecret,
    redirectUri,
    oauthUrl: (readEnv("ONSHAPE_OAUTH_URL") ?? "https://oauth.onshape.com").replace(/\/+$/, ""),
    apiBaseUrl: (readEnv("ONSHAPE_API_BASE_URL") ?? "https://cad.onshape.com").replace(/\/+$/, ""),
  };
}

export function getGoogleConfig(): GoogleConfig | null {
  const clientId = readEnv("GOOGLE_CLIENT_ID");
  const clientSecret = readEnv("GOOGLE_CLIENT_SECRET");
  const redirectUri = readEnv("GOOGLE_REDIRECT_URI");
  if (!clientId || !clientSecret || !redirectUri) {
    return null;
  }
  return { clientId, clientSecret, redirectUri };
}

export function getSessionSecret(): string | null {
  return readEnv("SESSION_SECRET") ?? readEnv("NEXTAUTH_SECRET") ?? null;
}

export function isDemoModeAllowed(): boolean {
  if (readEnv("ENABLE_DEMO_MODE") === "true") return true;
  return process.env.NODE_ENV !== "production";
}

export function getMissingEnvVars(vars: string[]): string[] {
  return vars.filter((name) => !readEnv(name));
}

export function getConfigStatus(): Omit<AppStatusResponse, "onshape" | "google"> & {
  onshape: Omit<AppStatusResponse["onshape"], "connected" | "user">;
  google: Omit<AppStatusResponse["google"], "connected" | "user">;
} {
  const onshapeMissing = getMissingEnvVars([
    "ONSHAPE_CLIENT_ID",
    "ONSHAPE_CLIENT_SECRET",
    "ONSHAPE_REDIRECT_URI",
  ]);
  const googleMissing = getMissingEnvVars([
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URI",
  ]);
  const sessionSecret = getSessionSecret();

  return {
    onshape: {
      configured: onshapeMissing.length === 0,
      missingEnvVars: onshapeMissing,
    },
    google: {
      configured: googleMissing.length === 0,
      missingEnvVars: googleMissing,
    },
    sessionConfigured: Boolean(sessionSecret && sessionSecret.length >= 16),
    demoModeAllowed: isDemoModeAllowed(),
  };
}

export function getAppBaseUrl(requestUrl: string): string {
  try {
    const parsed = new URL(requestUrl);
    return parsed.origin;
  } catch {
    return "http://localhost:3000";
  }
}
