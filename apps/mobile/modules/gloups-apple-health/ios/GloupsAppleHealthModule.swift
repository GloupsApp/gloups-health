import ExpoModulesCore
import Foundation
import HealthKit

public final class GloupsAppleHealthModule: Module {
  private let store = HKHealthStore()

  public func definition() -> ModuleDefinition {
    Name("GloupsAppleHealth")

    Function("isAvailable") {
      HKHealthStore.isHealthDataAvailable()
    }

    AsyncFunction("requestSleepAccess") { (promise: Promise) in
      let sleep = HKCategoryType(.sleepAnalysis)
      self.store.requestAuthorization(toShare: [], read: [sleep]) { completed, _ in
        if completed {
          promise.resolve()
        } else {
          promise.reject("APPLE_HEALTH_REQUEST_FAILED", "Could not request Apple Health access")
        }
      }
    }.runOnQueue(.main)

    AsyncFunction("readRecentSleep") { (promise: Promise) in
      let end = Date()
      let start = end.addingTimeInterval(-7 * 24 * 60 * 60)
      let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictEndDate)
      let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
      let query = HKSampleQuery(
        sampleType: HKCategoryType(.sleepAnalysis),
        predicate: predicate,
        limit: 1201,
        sortDescriptors: [sort]
      ) { _, results, error in
        guard error == nil, let samples = results as? [HKCategorySample], samples.count <= 1200 else {
          promise.reject("APPLE_HEALTH_READ_FAILED", "Could not read recent Apple Health sleep")
          return
        }

        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let records = samples.filter { $0.endDate > $0.startDate }.map { sample -> [String: Any] in
          let revision = sample.sourceRevision
          let timeZone = (sample.metadata?[HKMetadataKeyTimeZone] as? String).flatMap(TimeZone.init(identifier:))
          return [
            "endsAt": formatter.string(from: sample.endDate),
            "id": sample.uuid.uuidString.lowercased(),
            "recordedAt": NSNull(),
            "source": [
              "id": revision.source.bundleIdentifier,
              "name": revision.source.name,
              "productType": revision.productType as Any? ?? NSNull(),
            ],
            "stage": Self.stage(sample.value),
            "startsAt": formatter.string(from: sample.startDate),
            "timeZone": timeZone?.identifier as Any? ?? NSNull(),
          ]
        }
        promise.resolve(records)
      }

      self.store.execute(query)
    }
  }

  private static func stage(_ value: Int) -> String {
    switch HKCategoryValueSleepAnalysis(rawValue: value) {
    case .inBed: return "in_bed"
    case .awake: return "awake"
    case .asleepUnspecified: return "asleep"
    case .asleepCore: return "core"
    case .asleepDeep: return "deep"
    case .asleepREM: return "rem"
    default: return "unknown"
    }
  }
}
