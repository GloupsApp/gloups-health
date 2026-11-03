import ExpoModulesCore
import Foundation
import HealthKit

public final class GloupsAppleHealthModule: Module {
  private let store = HKHealthStore()

  private struct MovementType {
    let identifier: HKQuantityTypeIdentifier
    let kind: String
    let unit: String
    let healthUnit: HKUnit
  }

  private let movementTypes = [
    MovementType(identifier: .stepCount, kind: "steps", unit: "count", healthUnit: .count()),
    MovementType(identifier: .activeEnergyBurned, kind: "active_energy", unit: "kcal", healthUnit: .kilocalorie()),
    MovementType(identifier: .appleExerciseTime, kind: "exercise", unit: "minutes", healthUnit: .minute()),
  ]

  public func definition() -> ModuleDefinition {
    Name("GloupsAppleHealth")

    Function("isAvailable") {
      HKHealthStore.isHealthDataAvailable() &&
        Bundle.main.object(forInfoDictionaryKey: "NSHealthShareUsageDescription") is String
    }

    AsyncFunction("requestAccess") { (streams: [String], promise: Promise) in
      let types = Set<HKObjectType>(streams.compactMap { stream in
        switch stream {
        case "sleep": return HKCategoryType(.sleepAnalysis)
        case "workout": return HKObjectType.workoutType()
        default: return self.movementTypes.first { $0.kind == stream }.map { HKQuantityType($0.identifier) }
        }
      })
      self.store.requestAuthorization(toShare: [], read: types) { completed, _ in
        if completed {
          promise.resolve()
        } else {
          promise.reject("APPLE_HEALTH_REQUEST_FAILED", "Could not request Apple Health access")
        }
      }
    }.runOnQueue(.main)

    AsyncFunction("readChanges") { (stream: String, since: String, encoded: String?, recovering: Bool) async throws -> [String: Any] in
      let formatter = Self.isoFormatter()
      guard let start = formatter.date(from: since) else {
        throw HealthReadError.invalidWindow
      }

      let anchor: HKQueryAnchor?
      if let encoded {
        guard
          let data = Data(base64Encoded: encoded),
          let decoded = try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
        else {
          return ["state": "expired"]
        }
        anchor = decoded
      } else {
        anchor = nil
      }

      do {
        switch stream {
        case "sleep":
          let predicate = HKQuery.predicateForSamples(withStart: start, end: nil, options: .strictEndDate)
          return try await self.changes(
            predicate: .categorySample(type: HKCategoryType(.sleepAnalysis), predicate: predicate),
            anchor: anchor, limit: recovering ? 1200 : 200, recovering: recovering
          ) { sample in
            var record = Self.observation(sample, formatter: formatter)
            record["stage"] = Self.stage(sample.value)
            return record
          }
        case "workout":
          let predicate = HKQuery.predicateForSamples(withStart: start, end: nil, options: .strictStartDate)
          return try await self.changes(
            predicate: .workout(predicate),
            anchor: anchor, limit: recovering ? 256 : 200, recovering: recovering
          ) { workout in
            var record = Self.observation(workout, formatter: formatter)
            record["activity"] = Self.activity(workout.workoutActivityType)
            record["originalType"] = workout.workoutActivityType.rawValue
            record["distanceMeters"] = workout.totalDistance?.doubleValue(for: .meter()) as Any? ?? NSNull()
            let energy = workout.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()
            record["energyKcal"] = (energy ?? workout.totalEnergyBurned)?.doubleValue(for: .kilocalorie()) as Any? ?? NSNull()
            return record
          }
        default:
          guard let metric = self.movementTypes.first(where: { $0.kind == stream }) else {
            throw HealthReadError.readFailed
          }

          let predicate = HKQuery.predicateForSamples(withStart: start, end: nil, options: [])
          return try await self.changes(
            predicate: .quantitySample(type: HKQuantityType(metric.identifier), predicate: predicate),
            anchor: anchor, limit: recovering ? 4096 : 200, recovering: recovering
          ) { sample in
            var record = Self.observation(sample, formatter: formatter)
            record["kind"] = metric.kind
            record["unit"] = metric.unit
            record["value"] = sample.quantity.doubleValue(for: metric.healthUnit)
            return record
          }
        }
      } catch let error as HKError where anchor != nil && error.code == .errorInvalidArgument {
        return ["state": "expired"]
      } catch {
        throw HealthReadError.readFailed
      }
    }
  }

  private enum HealthReadError: Error {
    case invalidWindow
    case readFailed
  }

  private func changes<Sample: HKSample>(
    predicate: HKSamplePredicate<Sample>,
    anchor: HKQueryAnchor?,
    limit: Int,
    recovering: Bool,
    project: (Sample) -> [String: Any]
  ) async throws -> [String: Any] {
    let query = HKAnchoredObjectQueryDescriptor(predicates: [predicate], anchor: anchor, limit: limit)
    let result = try await query.result(for: store)
    let hasMore = result.addedSamples.count + result.deletedObjects.count >= limit
    if recovering && hasMore {
      throw HealthReadError.readFailed
    }

    let data = try NSKeyedArchiver.archivedData(withRootObject: result.newAnchor, requiringSecureCoding: true)
    return [
      "state": "changes",
      "anchor": data.base64EncodedString(),
      "added": result.addedSamples.filter { $0.endDate > $0.startDate }.map(project),
      "removed": result.deletedObjects.map { $0.uuid.uuidString.lowercased() },
      "hasMore": hasMore,
    ]
  }

  private static func isoFormatter() -> ISO8601DateFormatter {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
  }

  private static func observation(_ sample: HKSample, formatter: ISO8601DateFormatter) -> [String: Any] {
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
      "startsAt": formatter.string(from: sample.startDate),
      "timeZone": timeZone?.identifier as Any? ?? NSNull(),
    ]
  }

  private static func activity(_ type: HKWorkoutActivityType) -> String {
    switch type {
    case .cycling: return "cycling"
    case .hiking: return "hiking"
    case .running: return "running"
    case .functionalStrengthTraining, .traditionalStrengthTraining: return "strength"
    case .swimming: return "swimming"
    case .walking: return "walking"
    case .yoga: return "yoga"
    default: return "other"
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
