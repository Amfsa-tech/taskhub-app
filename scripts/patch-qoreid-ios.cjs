const fs = require('node:fs');
const path = require('node:path');

/** QoreID 3's stock plugin replaces Expo's iOS window/scene startup. Present
 * its capture controller modally instead, preserving Expo, links and sign-in. */
function patchQoreIdIos(source) {
  if (source.includes('// TaskHub: modal KYC presentation')) return source;
  const start = source.indexOf('   private func controller()');
  const end = source.lastIndexOf('\n}');
  if (start < 0 || end < start || !source.includes('self.controller()?.pushViewController(vc, animated: false)')) {
    throw new Error('QoreID native source changed. Review the TaskHub iOS compatibility adapter before building.');
  }
  source = source.slice(0, start) + '   private func controller() -> UIViewController? {\n        return RCTPresentedViewController()\n    }\n' + source.slice(end);
  return source.replace('public class RCTRNQoreIdSdk: NSObject {', 'public class RCTRNQoreIdSdk: NSObject {\n    private weak var captureNavigation: UINavigationController?')
    .replace('self.controller()?.pushViewController(vc, animated: false)',
    '// TaskHub: modal KYC presentation\n                let navigation = UINavigationController(rootViewController: vc)\n                self.captureNavigation = navigation\n                navigation.setNavigationBarHidden(true, animated: false)\n                navigation.modalPresentationStyle = .fullScreen\n                self.controller()?.present(navigation, animated: true) {\n                    self.emitOnResult(["event": "CAPTURE_READY"])\n                }')
    .replaceAll('self.controller()?.popViewController(animated: false)', 'self.captureNavigation?.dismiss(animated: true)')
    .replace('self.emitOnResult(payload)\n            }\n', 'self.emitOnResult(payload)\n                self.captureNavigation?.dismiss(animated: true)\n            }\n');
}


// RN QoreID 3 leaves its binary pods unbounded. Releases 2.0.2+ require
// Swift 6.4 / Xcode 27, which is incompatible with Expo 54's app lifecycle.
function pinQoreIdPods(source) {
  const pinned = "s.dependency 'QoreIDSDK', '2.0.1'\n  s.dependency 'QoreIDSDKDependencies', '1.0.8'";
  if (source.includes(pinned)) return source;
  if (!source.includes("s.dependency 'QoreIDSDK'\n")) {
    throw new Error('QoreID podspec changed. Review native SDK compatibility before building.');
  }
  return source.replace("s.dependency 'QoreIDSDK'", pinned);
}

function applyQoreIdIosPatch() {
  const pkg = require.resolve('@qore-id/react-native-qoreid-sdk/package.json');
  const file = path.join(path.dirname(pkg), 'ios/RCTRNQoreIdSdk.swift');
  const original = fs.readFileSync(file, 'utf8');
  const patched = patchQoreIdIos(original);
  if (patched !== original) fs.writeFileSync(file, patched);
  const podspec = path.join(path.dirname(pkg), 'RNQoreIdSdk.podspec');
  const originalPods = fs.readFileSync(podspec, 'utf8');
  const patchedPods = pinQoreIdPods(originalPods);
  if (patchedPods !== originalPods) fs.writeFileSync(podspec, patchedPods);
}

// Apply before local/EAS fingerprints are calculated, rather than during prebuild.
if (require.main === module) applyQoreIdIosPatch();
module.exports = { patchQoreIdIos, pinQoreIdPods, applyQoreIdIosPatch };
