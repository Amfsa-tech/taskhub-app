import { qoreidPhone, qoreidSessionToken, QOREID_REQUEST_ERROR } from '@/lib/qoreid-input';
import { Platform } from 'react-native';
import type { NinKycSession } from './api/kyc';

export type KycProvider = 'qoreid' | 'didit';
export type CaptureResult = 'completed' | 'cancelled';
type NativeSession = Partial<NinKycSession> & { sessionToken?: string; session_token?: string; url?: string };

/** Didit's documented hosted URL contains the same SDK session token. This
 * supports existing backend sessions without changing the web app or backend. */
export function diditSessionToken(session: { sessionToken?: string; session_token?: string; url?: string }): string {
  const token = session.sessionToken || session.session_token;
  if (token?.trim()) return token.trim();
  try {
    const url = new URL(session.url ?? '');
    const match = url.pathname.match(/^\/session\/([a-zA-Z0-9_-]+)\/?$/);
    if (url.protocol === 'https:' && url.hostname === 'verify.didit.me' && !url.port && !url.username && !url.password && match) return match[1];
  } catch { /* Invalid provider response: never launch with a URL or API key. */ }
  throw new Error('This verification session is not compatible with the mobile SDK. Please contact support.');
}

/** Load before requesting a session, so an older app binary cannot create an
 * orphan verification record. No SDK module is imported during app startup. */
export function prepareNativeKyc(provider: KycProvider) {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') throw new Error('Identity capture is available in the iOS and Android apps.');
  let qore: typeof import('@qore-id/react-native-qoreid-sdk').QoreIdSdk | undefined;
  let didit: typeof import('@didit-protocol/sdk-react-native') | undefined;
  try {
    if (provider === 'qoreid') {
      // Static require lets Metro bundle the SDK, while loading only on demand.
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- Older binaries must not crash at startup.
      qore = require('@qore-id/react-native-qoreid-sdk').QoreIdSdk;
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- Older binaries must not crash at startup.
      didit = require('@didit-protocol/sdk-react-native');
    }
  } catch {
    throw new Error('Please install the latest TaskHub app build to use in-app identity verification.');
  }
  let cleanup = () => {};
  return {
    dispose: () => cleanup(),
    async launch(session: NativeSession, applicant?: { firstName?: string; middleName?: string; lastName?: string; email?: string; phoneNumber?: string }): Promise<CaptureResult> {
      if (didit) {
        const result = await didit.startVerification(diditSessionToken(session), { loggingEnabled: false, closeOnComplete: true });
        if (result.type === 'failed') throw new Error('Identity capture could not finish. Check your connection and camera permissions, then try again.');
        return result.type === 'completed' ? 'completed' : 'cancelled';
      }
      const input = session as NinKycSession;
      const sessionToken = qoreidSessionToken(input);
      return new Promise((resolve, reject) => {
        let settled = false;
        let unsubscribe = () => {};
        let timer: ReturnType<typeof setTimeout>;
        const finish = (result?: CaptureResult, error?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          unsubscribe();
          if (error) reject(error); else resolve(result ?? 'cancelled');
        };
        cleanup = () => finish('cancelled');
        const preparationMs = Math.min(180_000, Math.max(30_000, typeof input.preparationTimeoutMs === 'number' && Number.isFinite(input.preparationTimeoutMs) ? input.preparationTimeoutMs : 90_000));
        timer = setTimeout(() => finish(undefined, new Error('Verification timed out during preparation. Please try again.')), preparationMs);
        try {
          unsubscribe = qore!.events((event) => {
            // The iOS compatibility adapter signals when its modal is visible.
            // Never let a preparation deadline interrupt document/selfie capture.
            if (String(event.event) === 'CAPTURE_READY') { clearTimeout(timer); return; }
            // Android emits SESSION_RESULT when capture initializes. iOS emits
            // it for a terminal PendingResult: both still require backend approval.
            if (event.event === 'SESSION_RESULT') {
              clearTimeout(timer);
              if (Platform.OS === 'ios') finish('completed');
            }
            else if (event.event === 'SUCCESS_RESULT') finish('completed');
            else if (event.event === 'ERROR_RESULT') {
              if (/cancel|abandon/i.test(event.code ?? '')) finish('cancelled');
              else finish(undefined, new Error(/request data|session|token/i.test(`${event.message || ''} ${event.code || ''}`) ? QOREID_REQUEST_ERROR : 'NIN capture could not finish. Check your connection and camera permissions, then try again.'));
            }
          });
          qore!.launch({ sessionToken, ...(applicant ? { applicantData: {
            firstName: applicant.firstName?.trim(), lastName: applicant.lastName?.trim(),
            // QoreID compares first/last exactly; a one-word first name plus the middle name keeps the NIN match.
            ...(applicant.middleName?.trim() ? { middleName: applicant.middleName.trim() } : {}),
            email: applicant.email?.trim(), phoneNumber: qoreidPhone(applicant.phoneNumber),
          } } : {}) });
        } catch { finish(undefined, new Error('The identity verification SDK could not open. Please try again.')); }
      });
    },
  };
}
