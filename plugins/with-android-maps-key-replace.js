// Config plugin: set the Google Maps Android API key meta-data WITH tools:replace.
//
// The QoreID SDK (com.qoreid:qoreid-sdk) declares
//   <meta-data android:name="com.google.android.geo.API_KEY"
//              android:value="@string/google_services_api_key" />
// in its library manifest. If the app declares the same meta-data with a different
// value (as react-native-maps' own plugin does), the manifest merger fails:
//   Attribute meta-data#com.google.android.geo.API_KEY@value ... is also present at
//   [com.qoreid:qoreid-sdk] ... Suggestion: add 'tools:replace="android:value"'.
//
// So this plugin OWNS the app-level meta-data: it writes the key and adds
// tools:replace="android:value" so the app value overrides the library's. Because it
// is the sole writer of this meta-data, react-native-maps must NOT also inject it
// (app.config.js passes the Android key here, not to the react-native-maps plugin).

const { withAndroidManifest } = require('@expo/config-plugins');

const META_NAME = 'com.google.android.geo.API_KEY';
const TOOLS_NS = 'http://schemas.android.com/tools';

module.exports = function withAndroidMapsKeyReplace(config, props = {}) {
  const apiKey = props.apiKey;

  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;

    // Ensure the tools namespace is declared on the <manifest> element.
    manifest.$ = manifest.$ || {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = TOOLS_NS;
    }

    const application = manifest.application && manifest.application[0];
    if (!application) {
      return cfg;
    }

    application['meta-data'] = application['meta-data'] || [];
    let item = application['meta-data'].find(
      (m) => m.$ && m.$['android:name'] === META_NAME
    );
    if (!item) {
      item = { $: { 'android:name': META_NAME } };
      application['meta-data'].push(item);
    }

    if (apiKey) {
      item.$['android:value'] = apiKey;
    }
    item.$['tools:replace'] = 'android:value';

    return cfg;
  });
};
