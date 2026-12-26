import UIKit
import Capacitor

/**
 * Subclass so App-target plugins can be registered.
 * SPM plugins auto-register via capacitor.config.json; local Swift plugins do not.
 */
class AppViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(CameraPermissionPlugin())
    }
}
