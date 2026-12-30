import PostHog from 'posthog-react-native';

const POSTHOG_API_KEY = (process.env.EXPO_PUBLIC_POSTHOG_API_KEY || '').trim();
const POSTHOG_HOST = (
  process.env.EXPO_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'
).trim();

let posthogClient: PostHog | null = null;

export function isPostHogConfigured(): boolean {
  return (
    POSTHOG_API_KEY.length > 0 &&
    !POSTHOG_API_KEY.startsWith('phc_placeholder') &&
    !POSTHOG_API_KEY.startsWith('tu-')
  );
}

export function getPostHogConfig() {
  return {
    apiKey: POSTHOG_API_KEY,
    host: POSTHOG_HOST,
    enabled: isPostHogConfigured(),
    options: {
      host: POSTHOG_HOST,
      // Desactivado por defecto (AUD3-08): en React Native maskAllTextInputs no enmascara <Text> con saldos/montos ni imágenes
      enableSessionReplay: false,
      sessionReplayConfig: {
        maskAllTextInputs: true,
        maskAllImages: true,
        captureLog: false,
        captureNetworkTelemetry: false,
      },
      captureAppLifecycleEvents: true,
    },
  };
}

export function setPostHogClient(client: PostHog | null) {
  posthogClient = client;
}

export function captureEvent(
  eventName: string,
  properties?: Record<string, string | number | boolean | null>,
) {
  if (!posthogClient || !isPostHogConfigured()) return;
  try {
    posthogClient.capture(eventName, properties);
  } catch {
    // Telemetría nunca debe interrumpir la experiencia de usuario
  }
}

export function identifyAnalyticsUser(
  userId: string,
  traits?: Record<string, string | number | boolean | null>,
) {
  if (!posthogClient || !isPostHogConfigured()) return;
  try {
    posthogClient.identify(userId, traits);
  } catch {
    // Silencioso
  }
}

export function resetAnalyticsUser() {
  if (!posthogClient || !isPostHogConfigured()) return;
  try {
    posthogClient.reset();
  } catch {
    // Silencioso
  }
}
