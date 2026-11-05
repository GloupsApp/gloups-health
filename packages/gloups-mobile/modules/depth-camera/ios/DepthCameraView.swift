import AVFoundation
import ExpoModulesCore
import QuartzCore

/// What the sensor last read at the centre of the frame.
private struct Reading {
  let distanceCm: Double
  let frameWidthCm: Double
  let time: CFTimeInterval
}

/// The plate camera: the LiDAR device when the phone has one, the ordinary back
/// camera otherwise, which still shoots and reads barcodes but measures nothing.
class DepthCameraView: ExpoView, AVCaptureDepthDataOutputDelegate, AVCaptureMetadataOutputObjectsDelegate, AVCapturePhotoCaptureDelegate {
  let onBarcode = EventDispatcher()
  let onDistance = EventDispatcher()

  private static let distanceInterval: CFTimeInterval = 0.5
  private static let barcodeInterval: CFTimeInterval = 1
  /// Older than this and the phone has moved since: the shot carries no measurement.
  private static let readingLifetime: CFTimeInterval = 1
  /// The API refuses a whole upload past these, so a wider reading is dropped here.
  private static let maxDistanceCm = 300.0
  private static let maxFrameWidthCm = 200.0
  /// Off: on iOS 27.3 beta the LiDAR device turns the picture black while depth keeps flowing,
  /// and every camera on the phone stays black until it restarts. Turn on once a release proves it.
  private static let usesLidar = false
  private static let maxPhotoWidth: Int32 = 4032

  private let session = AVCaptureSession()
  private let sessionQueue = DispatchQueue(label: "app.gloups.depth-camera.session")
  private let depthQueue = DispatchQueue(label: "app.gloups.depth-camera.depth")
  private let photoOutput = AVCapturePhotoOutput()
  private let depthOutput = AVCaptureDepthDataOutput()
  private let metadataOutput = AVCaptureMetadataOutput()
  private let previewLayer: AVCaptureVideoPreviewLayer

  private let lock = NSLock()
  private var reading: Reading?
  private var pendingShot: Promise?
  private var shotReading: Reading?

  private var configured = false
  /// Frame width per unit of distance, for depth frames that bring no calibration.
  private var fallbackWidthRatio = 0.0
  private var lastDistanceEvent: CFTimeInterval = 0
  private var lastBarcode: String?
  private var lastBarcodeTime: CFTimeInterval = 0

  required init(appContext: AppContext? = nil) {
    previewLayer = AVCaptureVideoPreviewLayer(session: session)
    super.init(appContext: appContext)
    clipsToBounds = true
    previewLayer.videoGravity = .resizeAspectFill
    layer.addSublayer(previewLayer)
  }

  deinit {
    let session = session
    sessionQueue.async { session.stopRunning() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    previewLayer.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    let visible = window != nil
    sessionQueue.async { [weak self] in
      guard let self else { return }
      if visible {
        self.configureIfNeeded()
        if self.configured && !self.session.isRunning { self.session.startRunning() }
      } else if self.session.isRunning {
        self.session.stopRunning()
      }
    }
  }

  func takePicture(_ promise: Promise) {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      guard self.configured, self.session.isRunning else {
        promise.reject("ERR_DEPTH_CAMERA_UNAVAILABLE", "The camera is not running")
        return
      }

      self.lock.lock()
      guard self.pendingShot == nil else {
        self.lock.unlock()
        promise.reject("ERR_DEPTH_CAMERA_BUSY", "A photo is already being taken")
        return
      }
      self.pendingShot = promise
      // Read at the shutter, not when the file is ready: the phone may have moved by then.
      self.shotReading = self.reading.flatMap {
        CACurrentMediaTime() - $0.time <= Self.readingLifetime ? $0 : nil
      }
      self.lock.unlock()

      if let connection = self.photoOutput.connection(with: .video) {
        Self.holdPortrait(connection)
      }
      let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
      settings.maxPhotoDimensions = self.photoOutput.maxPhotoDimensions
      self.photoOutput.capturePhoto(with: settings, delegate: self)
    }
  }

  // MARK: - Session

  private func configureIfNeeded() {
    guard !configured, AVCaptureDevice.authorizationStatus(for: .video) == .authorized else { return }

    let lidar = Self.usesLidar ? AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back) : nil
    guard
      let device = lidar ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
      let input = try? AVCaptureDeviceInput(device: device)
    else { return }

    session.beginConfiguration()
    defer { session.commitConfiguration() }

    if lidar == nil { session.sessionPreset = .photo }
    guard session.canAddInput(input), session.canAddOutput(photoOutput) else { return }
    session.addInput(input)
    session.addOutput(photoOutput)

    if session.canAddOutput(metadataOutput) {
      session.addOutput(metadataOutput)
      metadataOutput.setMetadataObjectsDelegate(self, queue: .main)
      // AVFoundation reports a UPC-A as an EAN-13 with a leading zero.
      metadataOutput.metadataObjectTypes = [.ean13, .ean8, .upce].filter {
        metadataOutput.availableMetadataObjectTypes.contains($0)
      }
    }

    if lidar != nil { configureDepth(device) }

    // 12 MP: analysis needs no more, and on iOS 27.3 beta a 48 MP capture comes back black.
    let sizes = device.activeFormat.supportedMaxPhotoDimensions
    if let largest = sizes.last(where: { $0.width <= Self.maxPhotoWidth }) ?? sizes.first {
      photoOutput.maxPhotoDimensions = largest
    }
    configured = true

    DispatchQueue.main.async { [weak self] in
      if let connection = self?.previewLayer.connection { Self.holdPortrait(connection) }
    }
  }

  private func configureDepth(_ device: AVCaptureDevice) {
    let format = device.formats
      .filter { !$0.supportedDepthDataFormats.isEmpty && !$0.isVideoBinned }
      .filter {
        let size = CMVideoFormatDescriptionGetDimensions($0.formatDescription)
        return size.width >= 1920 && size.width * 3 == size.height * 4
      }
      .min {
        CMVideoFormatDescriptionGetDimensions($0.formatDescription).width
          < CMVideoFormatDescriptionGetDimensions($1.formatDescription).width
      }
    guard
      let format,
      let depthFormat = format.supportedDepthDataFormats.last(where: {
        let type = CMFormatDescriptionGetMediaSubType($0.formatDescription)
        return type == kCVPixelFormatType_DepthFloat32 || type == kCVPixelFormatType_DepthFloat16
      }),
      session.canAddOutput(depthOutput),
      (try? device.lockForConfiguration()) != nil
    else { return }

    device.activeFormat = format
    device.activeDepthDataFormat = depthFormat
    device.unlockForConfiguration()

    session.addOutput(depthOutput)
    depthOutput.isFilteringEnabled = true
    depthOutput.setDelegate(self, callbackQueue: depthQueue)

    let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
    let halfAngle = Double(format.videoFieldOfView) * .pi / 360
    fallbackWidthRatio = 2 * tan(halfAngle) * Double(size.height) / Double(size.width)
  }

  private static func holdPortrait(_ connection: AVCaptureConnection) {
    if #available(iOS 17.0, *) {
      if connection.isVideoRotationAngleSupported(90) { connection.videoRotationAngle = 90 }
    } else if connection.isVideoOrientationSupported {
      connection.videoOrientation = .portrait
    }
  }

  // MARK: - Depth

  func depthDataOutput(
    _ output: AVCaptureDepthDataOutput,
    didOutput depthData: AVDepthData,
    timestamp: CMTime,
    connection: AVCaptureConnection
  ) {
    guard let metres = Self.centreDistance(in: depthData) else {
      lock.lock()
      reading = nil
      lock.unlock()
      return
    }

    let distanceCm = metres * 100
    let frameWidthCm = distanceCm * widthRatio(of: depthData)
    let now = CACurrentMediaTime()
    let valid = distanceCm <= Self.maxDistanceCm && frameWidthCm > 0 && frameWidthCm <= Self.maxFrameWidthCm

    lock.lock()
    reading = valid ? Reading(distanceCm: distanceCm, frameWidthCm: frameWidthCm, time: now) : nil
    lock.unlock()

    guard now - lastDistanceEvent >= Self.distanceInterval else { return }
    lastDistanceEvent = now
    DispatchQueue.main.async { [weak self] in
      self?.onDistance(["distanceCm": distanceCm])
    }
  }

  /// The median of a small window around the centre, in metres: one stray pixel must not move it.
  private static func centreDistance(in depthData: AVDepthData) -> Double? {
    let depth = depthData.depthDataType == kCVPixelFormatType_DepthFloat32
      ? depthData
      : depthData.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32)
    let map = depth.depthDataMap

    CVPixelBufferLockBaseAddress(map, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(map) else { return nil }

    let width = CVPixelBufferGetWidth(map)
    let height = CVPixelBufferGetHeight(map)
    let rowBytes = CVPixelBufferGetBytesPerRow(map)
    let half = max(2, min(width, height) / 20)

    var values: [Float32] = []
    values.reserveCapacity((2 * half + 1) * (2 * half + 1))
    for y in (height / 2 - half)...(height / 2 + half) {
      let row = base.advanced(by: y * rowBytes).assumingMemoryBound(to: Float32.self)
      for x in (width / 2 - half)...(width / 2 + half) {
        let value = row[x]
        if value.isFinite && value > 0 { values.append(value) }
      }
    }

    // Mostly holes means the sensor is not seeing the plate at all.
    guard values.count * 2 >= (2 * half + 1) * (2 * half + 1) else { return nil }
    values.sort()
    return Double(values[values.count / 2])
  }

  /// Frame width per unit of distance. The sensor is landscape and the photo portrait,
  /// so the photo's width is the sensor's height, turned into a length by the focal length.
  private func widthRatio(of depthData: AVDepthData) -> Double {
    guard let calibration = depthData.cameraCalibrationData else { return fallbackWidthRatio }
    let focalLengthPixels = Double(calibration.intrinsicMatrix.columns.1.y)
    guard focalLengthPixels > 0 else { return fallbackWidthRatio }
    return Double(calibration.intrinsicMatrixReferenceDimensions.height) / focalLengthPixels
  }

  // MARK: - Barcodes

  func metadataOutput(
    _ output: AVCaptureMetadataOutput,
    didOutput metadataObjects: [AVMetadataObject],
    from connection: AVCaptureConnection
  ) {
    guard
      let code = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
      let data = code.stringValue
    else { return }

    let now = CACurrentMediaTime()
    guard data != lastBarcode || now - lastBarcodeTime >= Self.barcodeInterval else { return }
    lastBarcode = data
    lastBarcodeTime = now
    onBarcode(["data": data])
  }

  // MARK: - Photo

  func photoOutput(
    _ output: AVCapturePhotoOutput,
    didFinishProcessingPhoto photo: AVCapturePhoto,
    error: Error?
  ) {
    lock.lock()
    let promise = pendingShot
    let shot = shotReading
    pendingShot = nil
    shotReading = nil
    lock.unlock()
    guard let promise else { return }

    if let error {
      promise.reject("ERR_DEPTH_CAMERA_CAPTURE", error.localizedDescription)
      return
    }
    guard let data = photo.fileDataRepresentation() else {
      promise.reject("ERR_DEPTH_CAMERA_CAPTURE", "The photo came back empty")
      return
    }

    do {
      // The caches directory, not tmp: expo-file-system and the image manipulator read it.
      let caches = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      let folder = caches.appendingPathComponent("DepthCamera", isDirectory: true)
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      let file = folder.appendingPathComponent("\(UUID().uuidString).jpg")
      try data.write(to: file, options: .atomic)

      let depth: Any = shot.map { ["distanceCm": $0.distanceCm, "frameWidthCm": $0.frameWidthCm] } ?? NSNull()
      promise.resolve(["uri": file.absoluteString, "depth": depth])
    } catch {
      promise.reject("ERR_DEPTH_CAMERA_CAPTURE", error.localizedDescription)
    }
  }
}
