// Keep app.json as the source of app identifiers and platform configuration.
// EAS supplies EAS_BUILD_PROFILE; TestFlight, store and preview builds use production APNs.
module.exports = ({ config }) => {
  const mode = process.env.EAS_BUILD_PROFILE === 'development' ? 'development' : 'production';
  return {
    ...config,
    android: {
      ...config.android,
      ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
    },
    ios: {
      ...config.ios,
      entitlements: { ...config.ios?.entitlements, 'aps-environment': mode },
    },
    plugins: (config.plugins ?? []).map((plugin) =>
      Array.isArray(plugin) && plugin[0] === 'onesignal-expo-plugin'
        ? [plugin[0], { ...plugin[1], mode }]
        : plugin,
    ),
  };
};
