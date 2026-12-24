// Keep app.json as the source of app identifiers and platform configuration.
// EAS supplies EAS_BUILD_PROFILE; TestFlight, store and preview builds use production APNs.
module.exports = ({ config }) => {
  const mode = process.env.EAS_BUILD_PROFILE === 'development' ? 'development' : 'production';
  return {
    ...config,
    plugins: [
      ...(config.plugins || []),
      ['expo-location', { locationWhenInUsePermission: 'Allow TaskHub to use your location for parcel pickup and live delivery tracking.', locationAlwaysAndWhenInUsePermission: 'Allow TaskHub to share your location with the sender during an active delivery, including when using maps or when the screen is locked.', isIosBackgroundLocationEnabled: true, isAndroidBackgroundLocationEnabled: true, isAndroidForegroundServiceEnabled: true }],
      // react-native-maps >=1.26 ships its own config plugin. It wires the
      // Google Maps SDK into the iOS AppDelegate + Info.plist (GMSApiKey) and the
      // Android manifest meta-data, and pulls in the Google Maps pods so the iOS
      // build compiles under static frameworks. Keys come from EAS env vars.
      // Expo runs AndroidManifest mods in REVERSE plugin order, so this must be listed
      // BEFORE react-native-maps to execute AFTER it. with-android-maps-key-replace owns
      // the Android com.google.android.geo.API_KEY meta-data: it writes the key and adds
      // tools:replace so the app value overrides the one QoreID's SDK manifest declares
      // (otherwise the manifest merger fails). react-native-maps is therefore given only
      // the iOS key (AppDelegate + GMSApiKey), not the Android one.
      ['./plugins/with-android-maps-key-replace', { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY }],
      ['react-native-maps', { iosGoogleMapsApiKey: process.env.GOOGLE_MAPS_IOS_API_KEY }],
    ],
    extra: { ...config.extra, googleMaps: { android: Boolean(process.env.GOOGLE_MAPS_ANDROID_API_KEY), ios: Boolean(process.env.GOOGLE_MAPS_IOS_API_KEY) } },
    android: {
      ...config.android,
      // Google Maps Android API key is set by the react-native-maps plugin.
      // google-services.json comes from app.json (./google-services.json, committed) on
      // BOTH local machines and EAS, so the fingerprint runtime version matches. Do NOT
      // override it with the GOOGLE_SERVICES_JSON EAS secret: that file diverged from the
      // committed one, which caused an expo-updates runtime-version mismatch that failed
      // every Android production build in the Configure expo-updates phase.
    },
    ios: {
      ...config.ios,
      // Google Maps iOS API key (GMSApiKey) is now set by the react-native-maps plugin.
      entitlements: { ...config.ios?.entitlements, 'aps-environment': mode },
    },
  };
};
