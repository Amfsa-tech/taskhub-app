const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * react-native-maps' AIRMap framework module includes a non-modular React-Core
 * header (RCTComponent.h). Under `use_frameworks! :static` (required by the
 * Firebase and Google Sign-In pods) Clang treats that as an error because of
 * -Werror=non-modular-include-in-framework-module, failing the iOS build.
 *
 * This plugin adds a Podfile post_install hook that allows non-modular includes
 * in framework modules for every pod target, which is the standard workaround
 * for react-native-maps + static frameworks.
 */
const SETTING = 'CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES';

const INJECTION = `
    # Added by with-ios-nonmodular-headers: react-native-maps + use_frameworks static.
    installer.pods_project.targets.each do |__thtarget|
      __thtarget.build_configurations.each do |__thconfig|
        __thconfig.build_settings['${SETTING}'] = 'YES'
      end
    end`;

module.exports = function withIosNonModularHeaders(config) {
  return withDangerousMod(config, [
    'ios',
    (cfg) => {
      const podfilePath = path.join(cfg.modRequest.platformProjectRoot, 'Podfile');
      let contents = fs.readFileSync(podfilePath, 'utf8');

      // Idempotent: skip if we've already injected our setting.
      if (contents.includes(SETTING)) {
        return cfg;
      }

      const marker = 'post_install do |installer|';
      if (!contents.includes(marker)) {
        throw new Error(
          '[with-ios-nonmodular-headers] Could not find a `post_install do |installer|` block in the Podfile; aborting so the build does not silently ship without the fix.',
        );
      }

      contents = contents.replace(marker, `${marker}${INJECTION}`);
      fs.writeFileSync(podfilePath, contents);
      return cfg;
    },
  ]);
};
