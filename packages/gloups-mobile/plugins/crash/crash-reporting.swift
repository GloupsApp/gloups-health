// gloups-crash-reporting:start
// Started here, before React Native, so a crash of its own start is reported.
// A report is rebuilt from nothing before it is sent, one kept from an earlier
// launch too: no message, breadcrumb, screenshot, user or device survives.
#if !DEBUG
do {
  // Not RNSentrySDK.start, which crashes when the app holds no options file.
  let options = Sentry.Options()
  RNSentryStart.update(withReactDefaults: options)
  options.dsn = __DSN__
  options.releaseName = __RELEASE__
  options.sendDefaultPii = false
  options.sendClientReports = false
  options.enableAutoSessionTracking = false
  options.enableAutoPerformanceTracing = false
  options.enableCaptureFailedRequests = false
  options.enableSwizzling = false
  options.enableLogs = false
  options.enableMemoryIntrospection = false
  options.maxCacheItems = 20
  options.maxBreadcrumbs = 0
  options.maxAttachmentSize = 0
  options.attachScreenshot = false
  options.attachViewHierarchy = false
  options.beforeBreadcrumb = { _ in nil }
  options.beforeSend = { event in
    func identifier(_ value: String?) -> String? {
      guard let value, value.range(of: "^[A-Za-z0-9_.$:<>+~-]{1,160}$", options: .regularExpression) != nil else { return nil }
      return value
    }
    func filename(_ value: String?) -> String? {
      guard let value else { return nil }
      guard value.range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) == nil else { return nil }
      let name = ((value.components(separatedBy: CharacterSet(charactersIn: "?#")).first ?? "") as NSString).lastPathComponent
      return name.range(of: "^[A-Za-z0-9_.+-]{1,160}$", options: .regularExpression) != nil ? name : nil
    }
    func stacktrace(_ source: SentryStacktrace?) -> SentryStacktrace? {
      guard let source else { return nil }
      let frames = source.frames.suffix(100).map { original in
        let frame = Sentry.Frame()
        frame.fileName = filename(original.fileName)
        frame.function = identifier(original.function)
        frame.module = identifier(original.module)
        frame.package = filename(original.package)
        frame.platform = identifier(original.platform)
        frame.symbolAddress = original.symbolAddress
        frame.imageAddress = original.imageAddress
        frame.instructionAddress = original.instructionAddress
        frame.lineNumber = original.lineNumber
        frame.columnNumber = original.columnNumber
        frame.inApp = original.inApp
        return frame
      }
      return SentryStacktrace(frames: frames, registers: [:])
    }
    let clean = Sentry.Event(level: event.level)
    clean.eventId = event.eventId
    clean.timestamp = event.timestamp
    clean.platform = event.platform
    clean.releaseName = identifier(event.releaseName)
    clean.dist = identifier(event.dist)
    clean.environment = "production"
    clean.stacktrace = stacktrace(event.stacktrace)
    clean.exceptions = event.exceptions?.suffix(5).map { original in
      let exception = Sentry.Exception(value: nil, type: identifier(original.type) ?? "NativeError")
      exception.threadId = original.threadId
      exception.stacktrace = stacktrace(original.stacktrace)
      if let originalMechanism = original.mechanism {
        let mechanism = Sentry.Mechanism(type: identifier(originalMechanism.type) ?? "generic")
        mechanism.handled = originalMechanism.handled
        mechanism.synthetic = originalMechanism.synthetic
        exception.mechanism = mechanism
      }
      return exception
    }
    clean.threads = event.threads?.prefix(20).map { original in
      let thread = SentryThread(threadId: original.threadId)
      thread.crashed = original.crashed
      thread.current = original.current
      thread.isMain = original.isMain
      thread.stacktrace = stacktrace(original.stacktrace)
      return thread
    }
    clean.debugMeta = event.debugMeta?.map { original in
      let image = Sentry.DebugMeta()
      image.type = original.type
      image.debugID = original.debugID
      image.imageSize = original.imageSize
      image.imageAddress = original.imageAddress
      image.imageAddressRaw = original.imageAddressRaw
      if image.imageAddress == nil && original.imageAddressRaw > 0 {
        image.imageAddress = String(format: "0x%016llx", original.imageAddressRaw)
      }
      image.imageVmAddress = original.imageVmAddress
      image.imageVmAddressRaw = original.imageVmAddressRaw
      if image.imageVmAddress == nil && original.imageVmAddressRaw > 0 {
        image.imageVmAddress = String(format: "0x%016llx", original.imageVmAddressRaw)
      }
      image.codeFile = filename(original.codeFile)
      return image
    }
    return clean
  }
  // Leaves out what our JavaScript has already reported.
  RNSentryStart.update(withReactFinals: options)
  let rebuild = options.beforeSend
  options.beforeSendWithHint = { event, hint in
    hint.attachments = []
    return rebuild?(event)
  }
  RNSentryStart.start(options: options)
}
#endif
// gloups-crash-reporting:end
