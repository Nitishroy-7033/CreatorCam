// Learn more: https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Expo turns inlineRequires off. Turning it on runs each module the first time it is used,
// not at app start, so code for the gallery, settings, sheets and players loads only when opened.
config.transformer.getTransformOptions = async () => ({
  transform: {
    experimentalImportSupport: true,
    inlineRequires: true,
  },
});

// Gradle keeps socket files in android/build/uds that Metro cannot read. Watching them
// crashes Metro with EACCES, so skip the native build folders.
config.resolver.blockList = [
  ...[].concat(config.resolver.blockList ?? []),
  /[\\/]android[\\/](build|app[\\/]build|\.gradle)[\\/].*/,
];

module.exports = config;
