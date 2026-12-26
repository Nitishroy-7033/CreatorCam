const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// creator-camera: short CMake object paths';

// Ninja from the Android SDK fails on Windows when an object file path passes
// 260 characters. This makes CMake replace long folder names with a short hash.
module.exports = function withShortCmakePaths(config) {
  return withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(MARKER)) {
      mod.modResults.contents += `
${MARKER}
android {
    defaultConfig {
        externalNativeBuild {
            cmake {
                arguments "-DCMAKE_OBJECT_PATH_MAX=200"
            }
        }
    }
}
`;
    }
    return mod;
  });
};
