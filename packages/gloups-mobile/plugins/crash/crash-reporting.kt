// gloups-crash-reporting:start
// Started here, before React Native, so a crash of its own start is reported.
// A report is rebuilt from nothing before it is sent, one kept from an earlier
// launch too: no message, breadcrumb, screenshot, user or device survives.
if (!BuildConfig.DEBUG) {
io.sentry.react.RNSentrySDK.init(this) { options ->
  options.dsn = __DSN__
  options.release = __RELEASE__
  // R8 renames the classes: this names the mapping that gives them back.
  options.proguardUuid = __BUILD__
  options.isSendDefaultPii = false
  options.isSendClientReports = false
  options.isEnableAutoSessionTracking = false
  options.maxCacheItems = 20
  options.maxQueueSize = 10
  options.maxBreadcrumbs = 0
  options.maxAttachmentSize = 0
  options.isAttachScreenshot = false
  options.isAttachViewHierarchy = false
  options.setBeforeBreadcrumb { _, _ -> null }
  options.setBeforeSend { event, hint ->
    hint.clearAttachments()
    fun identifier(value: String?): String? = value?.takeIf { it.matches(Regex("^[A-Za-z0-9_.$:<>+~-]{1,160}$")) }
    fun filename(value: String?): String? = value?.takeUnless { it.startsWith("http://", ignoreCase = true) || it.startsWith("https://", ignoreCase = true) }?.substringBefore('?')?.substringBefore('#')?.substringAfterLast('/')?.substringAfterLast('\\')?.takeIf { it.matches(Regex("^[A-Za-z0-9_.+-]{1,160}$")) }
    fun stacktrace(source: io.sentry.protocol.SentryStackTrace?): io.sentry.protocol.SentryStackTrace? = source?.let {
      io.sentry.protocol.SentryStackTrace(it.frames?.takeLast(100)?.map { original ->
        io.sentry.protocol.SentryStackFrame().apply {
          filename = filename(original.filename)
          function = identifier(original.function)
          module = identifier(original.module)
          setPackage(filename(original.getPackage()))
          platform = identifier(original.platform)
          imageAddr = original.imageAddr
          instructionAddr = original.instructionAddr
          symbolAddr = original.symbolAddr
          lineno = original.lineno
          colno = original.colno
          isInApp = original.isInApp
        }
      })
    }
    io.sentry.SentryEvent(event.timestamp).apply {
      eventId = event.eventId
      level = event.level
      platform = event.platform
      release = identifier(event.release)
      dist = identifier(event.dist)
      environment = "production"
      exceptions = event.exceptions?.takeLast(5)?.map { original ->
        io.sentry.protocol.SentryException().apply {
          type = identifier(original.type) ?: "NativeError"
          threadId = original.threadId
          stacktrace = stacktrace(original.stacktrace)
          mechanism = original.mechanism?.let { originalMechanism ->
            io.sentry.protocol.Mechanism().apply {
              type = identifier(originalMechanism.type) ?: "generic"
              isHandled = originalMechanism.isHandled
              synthetic = originalMechanism.synthetic
            }
          }
        }
      }
      threads = event.threads?.take(20)?.map { original ->
        io.sentry.protocol.SentryThread().apply {
          id = original.id
          isCrashed = original.isCrashed
          isCurrent = original.isCurrent
          isMain = original.isMain
          stacktrace = stacktrace(original.stacktrace)
        }
      }
      debugMeta = event.debugMeta?.let { originalMeta ->
        io.sentry.protocol.DebugMeta().apply {
          images = originalMeta.images?.map { original ->
            io.sentry.protocol.DebugImage().apply {
              type = original.type
              debugId = original.debugId
              uuid = original.uuid
              codeId = original.codeId
              imageAddr = original.imageAddr
              imageSize = original.imageSize
              arch = original.arch
              codeFile = filename(original.codeFile)
              debugFile = filename(original.debugFile)
            }
          }
        }
      }
    }
  }
}
}
// gloups-crash-reporting:end
