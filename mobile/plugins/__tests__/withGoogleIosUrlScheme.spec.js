const withGoogleIosUrlScheme = require('../withGoogleIosUrlScheme');

describe('withGoogleIosUrlScheme plugin (AUD3-04)', () => {
  it('deriva el URL scheme invertido de un Client ID iOS válido', () => {
    expect(
      withGoogleIosUrlScheme.resolveGoogleReversedScheme(
        '123456-abcDEF.apps.googleusercontent.com',
      ),
    ).toBe('com.googleusercontent.apps.123456-abcDEF');
  });

  it('ignora placeholders o valores vacíos', () => {
    expect(withGoogleIosUrlScheme.resolveGoogleReversedScheme('')).toBeNull();
    expect(
      withGoogleIosUrlScheme.resolveGoogleReversedScheme(
        'REPLACE_ME.apps.googleusercontent.com',
      ),
    ).toBeNull();
  });
});
