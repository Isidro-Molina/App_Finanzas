const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

const SCENE_MANIFEST = {
  UIApplicationSupportsMultipleScenes: false,
  UISceneConfigurations: {
    UIWindowSceneSessionRoleApplication: [
      {
        UISceneConfigurationName: 'Default Configuration',
        UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
      },
    ],
  },
};

function transformAppDelegate(contents) {
  let updated = contents;

  if (!updated.includes('ExpoReactNativeFactoryProvider')) {
    updated = updated.replace(
      /class AppDelegate:\s*ExpoAppDelegate\b/,
      'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider'
    );
  }

  updated = updated.replace(
    /\n?#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\n\s*factory\.startReactNative\([\s\S]*?launchOptions:\s*launchOptions\)\n#endif\n/,
    '\n'
  );

  if (!/class SceneDelegate\s*:\s*ExpoAppSceneDelegate/.test(updated)) {
    updated = `${updated.trimEnd()}\n\nclass SceneDelegate: ExpoAppSceneDelegate {}\n`;
  }

  return updated;
}

function withIosSceneDelegate(config) {
  config = withInfoPlist(config, (mod) => {
    if (!mod.modResults.UIApplicationSceneManifest) {
      mod.modResults.UIApplicationSceneManifest = SCENE_MANIFEST;
    }
    return mod;
  });

  config = withAppDelegate(config, (mod) => {
    if (mod.modResults.language === 'swift') {
      mod.modResults.contents = transformAppDelegate(mod.modResults.contents);
    }
    return mod;
  });

  return config;
}

withIosSceneDelegate.transformAppDelegate = transformAppDelegate;

module.exports = withIosSceneDelegate;
