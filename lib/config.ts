// Central app configuration derived from environment variables.

// Production traffic goes through the Cloudflare-fronted custom domain. The old
// onrender.com origin is being retired, so it is no longer the fallback.
// Production builds should still set EXPO_PUBLIC_API_URL explicitly.
const DEFAULT_API_URL = 'https://api.ngtaskhub.com';

const rawApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();

if (!rawApiUrl && __DEV__) {
  console.warn(
    '[config] EXPO_PUBLIC_API_URL is not set, falling back to the deployed default. ' +
      'Create a .env file (see .env.example) to override.',
  );
}

// Normalize: strip any trailing slash so we can safely concatenate paths.
export const API_BASE_URL = (rawApiUrl || DEFAULT_API_URL).replace(/\/+$/, '');

// Google Sign-In: the OAuth *web* client ID. This MUST match the backend's
// GOOGLE_CLIENT_ID, since the backend verifies the ID token's audience against
// it. Empty until configured (native Google Sign-In needs a development build).
export const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || '';

// The OAuth *iOS* client ID (from the same Google Cloud project). Used by the
// native SDK on iOS. Its reversed form is also the app's URL scheme (configured
// via the google-signin config plugin in app.json).
export const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() || '';

// Temporarily hide Stellar funding and payout entry points without removing their integration.
export const STELLAR_WALLET_ENABLED: boolean = false;
