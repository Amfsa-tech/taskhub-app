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


function applyQoreIdIosPatch() {
  const pkg = require.resolve('@qore-id/react-native-qoreid-sdk/package.json');
  const file = path.join(path.dirname(pkg), 'ios/RCTRNQoreIdSdk.swift');
  const original = fs.readFileSync(file, 'utf8');
  const patched = patchQoreIdIos(original);
  if (patched !== original) fs.writeFileSync(file, patched);
}

// Apply before local/EAS fingerprints are calculated, rather than during prebuild.
if (require.main === module) applyQoreIdIosPatch();
module.exports = { patchQoreIdIos, applyQoreIdIosPatch };
