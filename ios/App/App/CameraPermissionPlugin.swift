import Foundation
import AVFoundation
import Photos
import UIKit
import Capacitor

/**
 * App-target camera bridge: permission + live preview + still capture.
 * Compiled into the iOS binary so Photo Mode does not depend on patched
 * node_modules plugins for the feed that actually shows on device.
 */
@objc(CameraPermissionPlugin)
public class CameraPermissionPlugin: CAPPlugin, CAPBridgedPlugin, AVCapturePhotoCaptureDelegate {
    public let identifier = "CameraPermissionPlugin"
    public let jsName = "CameraPermission"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "check", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPhotos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPhotos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkLibrary", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestLibrary", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listLibrary", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadLibraryAsset", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "savePhoto", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setWebViewOpaque", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startPreview", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopPreview", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "capture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "flip", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFlashMode", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setZoom", returnType: CAPPluginReturnPromise),
    ]

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "com.knockscout.camera.session")
    private var previewView: CameraPreviewHostView?
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var photoOutput = AVCapturePhotoOutput()
    private var currentPosition: AVCaptureDevice.Position = .back
    private var configuredPosition: AVCaptureDevice.Position?
    private var flashMode: AVCaptureDevice.FlashMode = .off
    private var captureCall: CAPPluginCall?
    private var running = false

    private func label(for status: AVAuthorizationStatus) -> String {
        switch status {
        case .authorized:
            return "granted"
        case .denied, .restricted:
            return "denied"
        case .notDetermined:
            return "prompt"
        @unknown default:
            return "prompt"
        }
    }

    @objc func check(_ call: CAPPluginCall) {
        let usage = Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") as? String
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        call.resolve([
            "camera": label(for: status),
            "hasUsageDescription": !(usage ?? "").isEmpty,
        ])
    }

    @objc func request(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let usage = Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") as? String
            if (usage ?? "").isEmpty {
                call.reject("NSCameraUsageDescription is missing from Info.plist")
                return
            }

            let status = AVCaptureDevice.authorizationStatus(for: .video)
            if status == .authorized {
                call.resolve(["camera": "granted", "hasUsageDescription": true])
                return
            }
            if status == .denied || status == .restricted {
                call.resolve(["camera": "denied", "hasUsageDescription": true])
                return
            }

            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async {
                    call.resolve([
                        "camera": granted ? "granted" : "denied",
                        "hasUsageDescription": true,
                    ])
                }
            }
        }
    }

    private func photosLabel(for status: PHAuthorizationStatus) -> String {
        switch status {
        case .authorized, .limited:
            return "granted"
        case .denied, .restricted:
            return "denied"
        case .notDetermined:
            return "prompt"
        @unknown default:
            return "prompt"
        }
    }

    private func photoAddStatus() -> PHAuthorizationStatus {
        if #available(iOS 14, *) {
            return PHPhotoLibrary.authorizationStatus(for: .addOnly)
        }
        return PHPhotoLibrary.authorizationStatus()
    }

    private func hasPhotoAddUsageDescription() -> Bool {
        let usage = Bundle.main.object(forInfoDictionaryKey: "NSPhotoLibraryAddUsageDescription") as? String
        return !(usage ?? "").isEmpty
    }

    /// Always request on the main thread while status is undetermined so iOS
    /// can show the system sheet. A background request is recorded as denied
    /// with no prompt.
    private func requestPhotoAddAccess(completion: @escaping (PHAuthorizationStatus) -> Void) {
        let status = photoAddStatus()
        if status != .notDetermined {
            completion(status)
            return
        }
        if #available(iOS 14, *) {
            PHPhotoLibrary.requestAuthorization(for: .addOnly) { next in
                DispatchQueue.main.async { completion(next) }
            }
        } else {
            PHPhotoLibrary.requestAuthorization { next in
                DispatchQueue.main.async { completion(next) }
            }
        }
    }

    private static func imageData(from path: String) -> Data? {
        if path.hasPrefix("data:") {
            guard let comma = path.range(of: ",") else { return nil }
            return Data(base64Encoded: String(path[comma.upperBound...]), options: [.ignoreUnknownCharacters])
        }
        if path.hasPrefix("file://"), let url = URL(string: path) {
            return try? Data(contentsOf: url)
        }
        if path.isEmpty { return nil }
        return Data(base64Encoded: path, options: [.ignoreUnknownCharacters])
    }

    @objc func checkPhotos(_ call: CAPPluginCall) {
        call.resolve([
            "photos": photosLabel(for: photoAddStatus()),
            "hasUsageDescription": hasPhotoAddUsageDescription(),
        ])
    }

    @objc func requestPhotos(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.requestPhotoAddAccess { status in
                call.resolve([
                    "photos": self.photosLabel(for: status),
                    "hasUsageDescription": self.hasPhotoAddUsageDescription(),
                ])
            }
        }
    }

    private func photoReadStatus() -> PHAuthorizationStatus {
        if #available(iOS 14, *) {
            return PHPhotoLibrary.authorizationStatus(for: .readWrite)
        }
        return PHPhotoLibrary.authorizationStatus()
    }

    private func hasPhotoLibraryUsageDescription() -> Bool {
        let usage = Bundle.main.object(forInfoDictionaryKey: "NSPhotoLibraryUsageDescription") as? String
        return !(usage ?? "").isEmpty
    }

    /// Full library read/write access for the in-app upload picker.
    private func requestPhotoLibraryAccess(completion: @escaping (PHAuthorizationStatus) -> Void) {
        let status = photoReadStatus()
        if status != .notDetermined {
            completion(status)
            return
        }
        if #available(iOS 14, *) {
            PHPhotoLibrary.requestAuthorization(for: .readWrite) { next in
                DispatchQueue.main.async { completion(next) }
            }
        } else {
            PHPhotoLibrary.requestAuthorization { next in
                DispatchQueue.main.async { completion(next) }
            }
        }
    }

    @objc func checkLibrary(_ call: CAPPluginCall) {
        call.resolve([
            "photos": photosLabel(for: photoReadStatus()),
            "hasUsageDescription": hasPhotoLibraryUsageDescription(),
        ])
    }

    @objc func requestLibrary(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.hasPhotoLibraryUsageDescription() else {
                call.reject("NSPhotoLibraryUsageDescription is missing from Info.plist")
                return
            }
            self.requestPhotoLibraryAccess { status in
                call.resolve([
                    "photos": self.photosLabel(for: status),
                    "hasUsageDescription": true,
                ])
            }
        }
    }

    @objc func listLibrary(_ call: CAPPluginCall) {
        let limit = max(1, min(call.getInt("limit") ?? 80, 200))
        DispatchQueue.global(qos: .userInitiated).async {
            let status = self.photoReadStatus()
            guard status == .authorized || status == .limited else {
                call.resolve([
                    "photos": self.photosLabel(for: status),
                    "items": [] as [Any],
                ])
                return
            }

            let options = PHFetchOptions()
            options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
            options.fetchLimit = limit
            let assets = PHAsset.fetchAssets(with: .image, options: options)
            let manager = PHImageManager.default()
            let requestOptions = PHImageRequestOptions()
            requestOptions.deliveryMode = .fastFormat
            requestOptions.resizeMode = .fast
            requestOptions.isNetworkAccessAllowed = true
            requestOptions.isSynchronous = true

            var items: [[String: Any]] = []
            assets.enumerateObjects { asset, _, _ in
                let target = CGSize(width: 240, height: 240)
                var thumbData: Data?
                manager.requestImage(
                    for: asset,
                    targetSize: target,
                    contentMode: .aspectFill,
                    options: requestOptions
                ) { image, _ in
                    guard let image else { return }
                    thumbData = image.jpegData(compressionQuality: 0.72)
                }
                guard let data = thumbData else { return }
                items.append([
                    "id": asset.localIdentifier,
                    "thumbDataUrl": "data:image/jpeg;base64,\(data.base64EncodedString())",
                    "width": asset.pixelWidth,
                    "height": asset.pixelHeight,
                ])
            }

            call.resolve([
                "photos": self.photosLabel(for: status),
                "items": items,
            ])
        }
    }

    @objc func loadLibraryAsset(_ call: CAPPluginCall) {
        guard let assetId = call.getString("id"), !assetId.isEmpty else {
            call.reject("Asset id is required")
            return
        }
        let quality = max(0.4, min(call.getFloat("quality") ?? 0.9, 1.0))
        DispatchQueue.global(qos: .userInitiated).async {
            let status = self.photoReadStatus()
            guard status == .authorized || status == .limited else {
                call.resolve([
                    "photos": self.photosLabel(for: status),
                    "dataUrl": NSNull(),
                ])
                return
            }

            let result = PHAsset.fetchAssets(withLocalIdentifiers: [assetId], options: nil)
            guard let asset = result.firstObject else {
                call.reject("Photo not found")
                return
            }

            let manager = PHImageManager.default()
            let options = PHImageRequestOptions()
            options.deliveryMode = .highQualityFormat
            options.resizeMode = .exact
            options.isNetworkAccessAllowed = true
            options.isSynchronous = true
            options.version = .current

            let maxEdge: CGFloat = 2400
            let scale = min(1, maxEdge / CGFloat(max(asset.pixelWidth, asset.pixelHeight)))
            let target = CGSize(
                width: CGFloat(asset.pixelWidth) * scale,
                height: CGFloat(asset.pixelHeight) * scale
            )

            var outData: Data?
            manager.requestImage(
                for: asset,
                targetSize: target,
                contentMode: .aspectFit,
                options: options
            ) { image, _ in
                guard let image else { return }
                outData = image.jpegData(compressionQuality: CGFloat(quality))
            }

            guard let data = outData else {
                call.reject("Could not load photo")
                return
            }
            call.resolve([
                "photos": "granted",
                "dataUrl": "data:image/jpeg;base64,\(data.base64EncodedString())",
            ])
        }
    }

    @objc func savePhoto(_ call: CAPPluginCall) {
        let data = call.getString("data") ?? call.getString("path") ?? ""
        DispatchQueue.main.async {
            guard self.hasPhotoAddUsageDescription() else {
                call.reject("NSPhotoLibraryAddUsageDescription is missing from Info.plist")
                return
            }
            guard let imageData = Self.imageData(from: data) else {
                call.reject("Invalid image data")
                return
            }
            self.requestPhotoAddAccess { status in
                if status == .denied || status == .restricted {
                    call.resolve(["photos": "denied", "saved": false])
                    return
                }
                guard status == .authorized || status == .limited else {
                    call.resolve(["photos": self.photosLabel(for: status), "saved": false])
                    return
                }
                PHPhotoLibrary.shared().performChanges({
                    let request = PHAssetCreationRequest.forAsset()
                    request.addResource(with: .photo, data: imageData, options: nil)
                }, completionHandler: { success, error in
                    DispatchQueue.main.async {
                        if success {
                            call.resolve(["photos": "granted", "saved": true])
                            return
                        }
                        call.reject(error?.localizedDescription ?? "Could not save to Photos")
                    }
                })
            }
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else {
                call.reject("Unable to open Settings")
                return
            }
            UIApplication.shared.open(url, options: [:]) { _ in
                call.resolve()
            }
        }
    }

    @objc func setWebViewOpaque(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let opaque = call.getBool("opaque") ?? true
            self.applyWebViewOpaque(opaque)
            call.resolve(["opaque": opaque])
        }
    }

    @objc func startPreview(_ call: CAPPluginCall) {
        let positionName = call.getString("position") ?? "rear"
        let position: AVCaptureDevice.Position = positionName == "front" ? .front : .back

        DispatchQueue.main.async {
            let status = AVCaptureDevice.authorizationStatus(for: .video)
            guard status == .authorized else {
                call.reject("Camera permission denied")
                return
            }
            // Show the preview layer immediately so the first frame appears
            // as soon as the session starts — do not wait for startRunning.
            self.applyWebViewOpaque(false)
            self.attachPreview()
            self.sessionQueue.async {
                do {
                    try self.configureSession(position: position)
                    if !self.session.isRunning {
                        self.session.startRunning()
                    }
                    DispatchQueue.main.async {
                        self.applyWebViewOpaque(false)
                        self.running = true
                        self.currentPosition = position
                        call.resolve(["camera": "granted"])
                    }
                } catch {
                    DispatchQueue.main.async {
                        call.reject(error.localizedDescription)
                    }
                }
            }
        }
    }

    @objc func stopPreview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.teardownPreview(restoreOpaque: call.getBool("restoreOpaque") ?? true)
            call.resolve()
        }
    }

    @objc func capture(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.running, self.photoOutput.connection(with: .video) != nil else {
                call.reject("Camera is not running")
                return
            }
            if self.captureCall != nil {
                call.reject("Capture already in progress")
                return
            }
            self.captureCall = call
            let settings = AVCapturePhotoSettings()
            if self.photoOutput.supportedFlashModes.contains(self.flashMode) {
                settings.flashMode = self.flashMode
            }
            self.photoOutput.capturePhoto(with: settings, delegate: self)
        }
    }

    @objc func flip(_ call: CAPPluginCall) {
        let next: AVCaptureDevice.Position = currentPosition == .back ? .front : .back
        sessionQueue.async {
            do {
                try self.configureSession(position: next)
                DispatchQueue.main.async {
                    self.previewLayer?.session = self.session
                    self.currentPosition = next
                    call.resolve(["position": next == .front ? "front" : "rear"])
                }
            } catch {
                DispatchQueue.main.async {
                    call.reject(error.localizedDescription)
                }
            }
        }
    }

    @objc func setFlashMode(_ call: CAPPluginCall) {
        let raw = (call.getString("flashMode") ?? "off").lowercased()
        switch raw {
        case "on", "auto":
            flashMode = raw == "on" ? .on : .auto
        default:
            flashMode = .off
        }
        call.resolve(["flashMode": raw])
    }

    @objc func setZoom(_ call: CAPPluginCall) {
        guard let factor = call.getFloat("factor") else {
            call.reject("factor is required")
            return
        }
        sessionQueue.async {
            guard let device = self.activeDevice() else {
                DispatchQueue.main.async { call.reject("No camera device") }
                return
            }
            do {
                try device.lockForConfiguration()
                let maxZoom = device.activeFormat.videoMaxZoomFactor
                device.videoZoomFactor = min(max(1, CGFloat(factor)), maxZoom)
                device.unlockForConfiguration()
                DispatchQueue.main.async { call.resolve(["factor": Double(device.videoZoomFactor)]) }
            } catch {
                DispatchQueue.main.async { call.reject(error.localizedDescription) }
            }
        }
    }

    public func photoOutput(
        _ output: AVCapturePhotoOutput,
        didFinishProcessingPhoto photo: AVCapturePhoto,
        error: Error?
    ) {
        let call = captureCall
        captureCall = nil
        if let error = error {
            call?.reject(error.localizedDescription)
            return
        }
        guard let data = photo.fileDataRepresentation() else {
            call?.reject("Failed to encode photo")
            return
        }
        call?.resolve(["value": data.base64EncodedString()])
    }

    private func configureSession(position: AVCaptureDevice.Position) throws {
        if configuredPosition == position, !session.inputs.isEmpty, session.isRunning {
            return
        }
        session.beginConfiguration()
        if session.canSetSessionPreset(.hd1920x1080) {
            session.sessionPreset = .hd1920x1080
        } else if session.canSetSessionPreset(.high) {
            session.sessionPreset = .high
        }

        for input in session.inputs {
            session.removeInput(input)
        }
        for output in session.outputs {
            session.removeOutput(output)
        }

        guard let device = Self.device(for: position) else {
            session.commitConfiguration()
            throw NSError(domain: "CameraPermission", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "No camera available",
            ])
        }
        let input = try AVCaptureDeviceInput(device: device)
        if session.canAddInput(input) {
            session.addInput(input)
        }
        if session.canAddOutput(photoOutput) {
            session.addOutput(photoOutput)
        }
        session.commitConfiguration()
        configuredPosition = position
    }

    private func attachPreview() {
        guard let webView = self.webView, let container = webView.superview else { return }
        if let host = previewView, previewLayer != nil {
            host.frame = container.bounds
            previewLayer?.frame = host.bounds
            container.insertSubview(host, belowSubview: webView)
            container.bringSubviewToFront(webView)
            return
        }
        previewView?.removeFromSuperview()

        let host = CameraPreviewHostView(frame: container.bounds)
        host.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        host.backgroundColor = .black
        host.isUserInteractionEnabled = false

        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        layer.frame = host.bounds
        if let connection = layer.connection, connection.isVideoOrientationSupported {
            connection.videoOrientation = .portrait
        }
        host.layer.insertSublayer(layer, at: 0)
        host.onLayout = { [weak layer, weak host] in
            guard let host = host else { return }
            layer?.frame = host.bounds
        }

        container.insertSubview(host, belowSubview: webView)
        container.bringSubviewToFront(webView)
        previewView = host
        previewLayer = layer
    }

    private func teardownPreview(restoreOpaque: Bool) {
        previewLayer?.removeFromSuperlayer()
        previewView?.removeFromSuperview()
        previewLayer = nil
        previewView = nil
        running = false
        configuredPosition = nil
        sessionQueue.async {
            if self.session.isRunning {
                self.session.stopRunning()
            }
        }
        if restoreOpaque {
            applyWebViewOpaque(true)
        }
    }

    private func applyWebViewOpaque(_ opaque: Bool) {
        let color = opaque ? UIColor.black : UIColor.clear
        webView?.isOpaque = opaque
        webView?.backgroundColor = color
        webView?.scrollView.isOpaque = opaque
        webView?.scrollView.backgroundColor = color
        if #available(iOS 15.0, *) {
            webView?.underPageBackgroundColor = color
        }
        webView?.superview?.backgroundColor = color
        webView?.window?.backgroundColor = color
        bridge?.viewController?.view.backgroundColor = color
        bridge?.viewController?.view.isOpaque = opaque
    }

    private func activeDevice() -> AVCaptureDevice? {
        session.inputs
            .compactMap { $0 as? AVCaptureDeviceInput }
            .map(\.device)
            .first
    }

    private static func device(for position: AVCaptureDevice.Position) -> AVCaptureDevice? {
        let types: [AVCaptureDevice.DeviceType] = [
            .builtInTripleCamera,
            .builtInDualWideCamera,
            .builtInDualCamera,
            .builtInWideAngleCamera,
        ]
        let session = AVCaptureDevice.DiscoverySession(
            deviceTypes: types,
            mediaType: .video,
            position: position
        )
        return session.devices.first ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
    }
}

private final class CameraPreviewHostView: UIView {
    var onLayout: (() -> Void)?

    override func layoutSubviews() {
        super.layoutSubviews()
        onLayout?()
    }
}
