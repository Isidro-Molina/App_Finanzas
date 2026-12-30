const { withInfoPlist } = require('expo/config-plugins');

function resolveGoogleReversedScheme(iosClientId) {
  const trimmed = typeof iosClientId === 'string' ? iosClientId.trim() : '';
  const suffix = '.apps.googleusercontent.com';
  if (!trimmed || !trimmed.endsWith(suffix)) {
    return null;
  }
  const prefix = trimmed.slice(0, -suffix.length);
  if (!prefix || prefix.includes('REPLACE') || prefix.includes('tu-')) {
    return null;
  }
  return `com.googleusercontent.apps.${prefix}`;
}

function withGoogleIosUrlScheme(config) {
  return withInfoPlist(config, (mod) => {
    const scheme = resolveGoogleReversedScheme(
      process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
    );
    if (!scheme) {
      return mod;
    }

    const urlTypes = Array.isArray(mod.modResults.CFBundleURLTypes)
      ? [...mod.modResults.CFBundleURLTypes]
      : [];

    const alreadyPresent = urlTypes.some(
      (entry) =>
        Array.isArray(entry?.CFBundleURLSchemes) &&
        entry.CFBundleURLSchemes.includes(scheme)
    );

    if (!alreadyPresent) {
      if (urlTypes.length > 0 && Array.isArray(urlTypes[0].CFBundleURLSchemes)) {
        urlTypes[0] = {
          ...urlTypes[0],
          CFBundleURLSchemes: [...urlTypes[0].CFBundleURLSchemes, scheme],
        };
      } else {
        urlTypes.push({ CFBundleURLSchemes: [scheme] });
      }
      mod.modResults.CFBundleURLTypes = urlTypes;
    }

    return mod;
  });
}

withGoogleIosUrlScheme.resolveGoogleReversedScheme =
  resolveGoogleReversedScheme;

module.exports = withGoogleIosUrlScheme;
