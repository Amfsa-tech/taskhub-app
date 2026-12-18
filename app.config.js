// Keep app.json as the source of app identifiers and platform configuration.
// EAS supplies EAS_BUILD_PROFILE; TestFlight, store and preview builds use production APNs.
module.exports = ({ config }) => {
  const mode = process.env.EAS_BUILD_PROFILE === 'development' ? 'development' : 'production';
  return {
    ...config,
    plugins: [...(config.plugins || []), ['expo-location', { locationWhenInUsePermission: 'Allow TaskHub to use your location for parcel pickup and live delivery tracking.', locationAlwaysAndWhenInUsePermission: 'Allow TaskHub to share your location with the sender during an active delivery, including when using maps or when the screen is locked.', isIosBackgroundLocationEnabled: true, isAndroidBackgroundLocationEnabled: true, isAndroidForegroundServiceEnabled: true }]],
    extra: { ...config.extra, googleMaps: { android: Boolean(process.env.GOOGLE_MAPS_ANDROID_API_KEY), ios: Boolean(process.env.GOOGLE_MAPS_IOS_API_KEY) } },
    android: {
      ...config.android,
      ...(process.env.GOOGLE_MAPS_ANDROID_API_KEY ? { config: { ...config.android?.config, googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY } } } : {}),
      ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
    },
    ios: {
      ...config.ios,
      ...(process.env.GOOGLE_MAPS_IOS_API_KEY ? { config: { ...config.ios?.config, googleMapsApiKey: process.env.GOOGLE_MAPS_IOS_API_KEY } } : {}),
      entitlements: { ...config.ios?.entitlements, 'aps-environment': mode },
    },
  };
};
