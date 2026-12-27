const fs = require("node:fs");
const path = require("node:path");

// Build-time configuration only. Never import this Node module into app code.
function validateApiUrl(value) {
  if (value === undefined || value === "") return;
  let url;
  try { url = new URL(value); } catch { /* Report only controlled configuration text. */ }
  if (!url || value !== value.trim() || !value.startsWith('https://') || url.protocol !== 'https:' ||
      !url.hostname || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error("EXPO_PUBLIC_BASE_URL must be an absolute HTTPS API origin without a path, credentials, query parameters, fragments, or surrounding whitespace.");
  }
}

// Guide 18: the notification hub is configured separately from the API origin.
function validateHubUrl(value) {
  if (value === undefined || value === "") return;
  let url;
  try { url = new URL(value); } catch { /* Report only controlled configuration text. */ }
  if (!url || value !== value.trim() || !value.startsWith('https://') || url.protocol !== 'https:' ||
      !url.hostname || url.username || url.password || url.search || url.hash || url.pathname === '/') {
    throw new Error("EXPO_PUBLIC_SIGNALR_URL must be an absolute HTTPS hub URL with its path (e.g. /hubs/notifications), without credentials, query parameters, fragments, or surrounding whitespace.");
  }
}

// Handoff 30: the public account deletion page. The app adds nothing to it, so no query is allowed.
function validateDeletionUrl(value) {
  if (value === undefined || value === "") return;
  let url;
  try { url = new URL(value); } catch { /* Report only controlled configuration text. */ }
  if (!url || value !== value.trim() || !value.startsWith('https://') || url.protocol !== 'https:' ||
      !url.hostname || url.username || url.password || url.search || url.hash || url.pathname === '/') {
    throw new Error("EXPO_PUBLIC_ACCOUNT_DELETION_URL must be an absolute HTTPS page URL (e.g. https://<public-web-host>/delete-account), without credentials, query parameters, fragments, or surrounding whitespace.");
  }
}

// Guide 23: Stripe returns to the HTTPS /billing page; with an origin set, Android App Links and
// iOS Universal Links open that page in the app. The hosting team publishes the verification
// files (/.well-known/assetlinks.json and apple-app-site-association) on that origin.
function appLinkHost(value) {
  if (value === undefined || value === "") return null;
  let url;
  try { url = new URL(value); } catch { /* Report only controlled configuration text. */ }
  if (!url || value !== value.trim() || url.protocol !== 'https:' || !url.hostname || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw new Error("APP_LINK_ORIGIN must be an absolute HTTPS origin without a path, credentials, query parameters, fragments, or surrounding whitespace.");
  }
  return url.hostname;
}

function resolveAppConfig(config, env, projectRoot) {
  const variant = env.APP_VARIANT === undefined ? "dev" : env.APP_VARIANT;
  if (!["dev", "preview", "production"].includes(variant)) {
    throw new Error("APP_VARIANT must be dev, preview, or production. Unset defaults to dev for local tooling.");
  }
  validateApiUrl(env.EXPO_PUBLIC_BASE_URL);
  validateHubUrl(env.EXPO_PUBLIC_SIGNALR_URL);
  validateDeletionUrl(env.EXPO_PUBLIC_ACCOUNT_DELETION_URL);
  const linkHost = appLinkHost(env.APP_LINK_ORIGIN);
  const isDev = variant === "dev";
  const devFile = "./google-services.dev.json";
  const googleServicesFile = env.GOOGLE_SERVICES_JSON ||
    (isDev && fs.existsSync(path.resolve(projectRoot, devFile)) ? devFile : config.android?.googleServicesFile);
  // Google Maps on Android needs a key; without one the native map crashes, so the app shows
  // a plain location panel instead (extra.androidMapsEnabled). iOS uses Apple Maps, no key.
  const mapsKey = (env.GOOGLE_MAPS_ANDROID_API_KEY ?? "").trim();

  return {
    ...config,
    name: isDev && !String(config.name).endsWith(" - Dev") ? `${config.name} - Dev` : config.name,
    ios: {
      ...config.ios,
      bundleIdentifier: isDev ? `${config.ios.bundleIdentifier}.dev` : config.ios.bundleIdentifier,
      ...(linkHost ? { associatedDomains: [...(config.ios.associatedDomains ?? []), `applinks:${linkHost}`] } : {}),
    },
    android: {
      ...config.android,
      package: isDev ? `${config.android.package}.dev` : config.android.package,
      googleServicesFile,
      ...(mapsKey ? { config: { ...config.android?.config, googleMaps: { apiKey: mapsKey } } } : {}),
      ...(linkHost ? {
        intentFilters: [...(config.android.intentFilters ?? []), {
          action: "VIEW",
          autoVerify: true,
          data: [{ scheme: "https", host: linkHost, pathPrefix: "/billing" }],
          category: ["BROWSABLE", "DEFAULT"],
        }],
      } : {}),
    },
    extra: { ...config.extra, appVariant: variant, androidMapsEnabled: Boolean(mapsKey) },
  };
}

function configurationWarnings(config, env, projectRoot) {
  const warnings = [];
  if (!env.EXPO_PUBLIC_BASE_URL) {
    warnings.push("EXPO_PUBLIC_BASE_URL is unset; backend-dependent features remain disabled. Supply an approved URL locally or in the selected EAS environment.");
  }
  // The DEV API has a known deletion page (utility/accountDeletion.ts); any other backend needs its own.
  if (env.EXPO_PUBLIC_BASE_URL && !env.EXPO_PUBLIC_ACCOUNT_DELETION_URL && new URL(env.EXPO_PUBLIC_BASE_URL).hostname !== "dev-api-sp.auete.store") {
    warnings.push("EXPO_PUBLIC_ACCOUNT_DELETION_URL is unset; Delete account and data can't open its page. The stores require it for a public release.");
  }
  if (!env.EXPO_PUBLIC_SIGNALR_URL) {
    warnings.push("EXPO_PUBLIC_SIGNALR_URL is unset; live updates are off and screens refresh over HTTP only.");
  }
  if (!config.extra?.androidMapsEnabled) {
    warnings.push("GOOGLE_MAPS_ANDROID_API_KEY is unset; Android builds show a location panel instead of the map.");
  }
  if (!config.android?.googleServicesFile || !fs.existsSync(path.resolve(projectRoot, config.android.googleServicesFile))) {
    warnings.push("Android Firebase input is missing. Config inspection and JavaScript exports can continue; native Android builds require a matching google-services file. See README.");
  }
  return warnings;
}

function nativeConfigurationErrors(config, env, projectRoot, platform, { easProfile, packageJson } = {}) {
  const errors = [];
  if (!["android", "ios"].includes(platform)) return ["Native configuration validation requires platform android or ios."];
  if (easProfile) {
    if (env.APP_VARIANT !== easProfile.env?.APP_VARIANT) {
      errors.push("APP_VARIANT must explicitly match the selected eas.json build profile.");
    }
    if (["preview", "production"].includes(config.extra.appVariant) && !env.EXPO_PUBLIC_BASE_URL) {
      errors.push("EXPO_PUBLIC_BASE_URL is required for EAS preview/production builds. Configure it in the selected EAS environment; no API host is supplied by this repository.");
    }
    if (easProfile.developmentClient && !packageJson?.dependencies?.["expo-dev-client"]) {
      errors.push("The development profile requires expo-dev-client, which is not installed. Approve its installation separately before using this profile; the dev profile remains a standalone internal build.");
    }
  }
  if (platform === "android") {
    const file = config.android?.googleServicesFile;
    let googleServices;
    try {
      if (!file) throw new Error();
      googleServices = JSON.parse(fs.readFileSync(path.resolve(projectRoot, file), "utf8"));
    } catch {
      errors.push("Android Firebase configuration is missing, unreadable, or invalid JSON. Supply GOOGLE_SERVICES_JSON or the existing google-services file for this variant.");
      return errors;
    }
    const clients = Array.isArray(googleServices?.client) ? googleServices.client : [];
    if (!clients.some(client => client?.client_info?.android_client_info?.package_name === config.android.package)) {
      errors.push(`Android Firebase package mismatch: the selected file must contain a client for ${config.android.package}. Supply a matching file from the existing Firebase project owner.`);
    }
  }
  return errors;
}

module.exports = { resolveAppConfig, configurationWarnings, nativeConfigurationErrors };
