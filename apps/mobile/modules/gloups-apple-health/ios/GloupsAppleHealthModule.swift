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

    AsyncFunction("requestMovementAccess") { (promise: Promise) in
      let types = Set<HKObjectType>(self.movementTypes.map { HKQuantityType($0.identifier) })
      self.store.requestAuthorization(toShare: [], read: types) { completed, _ in
        if completed {
          promise.resolve()
        } else {
          promise.reject("APPLE_HEALTH_REQUEST_FAILED", "Could not request Apple Health access")
        }
      }
    }.runOnQueue(.main)

    AsyncFunction("readMovement") { (startIso: String, endIso: String) async throws -> [[String: Any]] in
      let formatter = Self.isoFormatter()
      guard let start = formatter.date(from: startIso), let end = formatter.date(from: endIso) else {
        throw HealthReadError.invalidWindow
      }

      let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [])
      var records: [[String: Any]] = []

      for metric in self.movementTypes {
        let descriptor = HKSampleQueryDescriptor(
          predicates: [.quantitySample(type: HKQuantityType(metric.identifier), predicate: predicate)],
          sortDescriptors: [],
          limit: 4097
        )
        let samples: [HKQuantitySample]
        do {
          samples = try await descriptor.result(for: self.store)
        } catch {
          throw HealthReadError.readFailed
        }

        guard records.count + samples.count <= 4096 else {
          throw HealthReadError.tooManyRecords
        }

        records += samples.filter { $0.endDate > $0.startDate }.map { sample in
          var record = Self.observation(sample, formatter: formatter)
          record["kind"] = metric.kind
          record["unit"] = metric.unit
          record["value"] = sample.quantity.doubleValue(for: metric.healthUnit)
          return record
        }
      }

      return records
    }

    AsyncFunction("requestWorkoutAccess") { (promise: Promise) in
      self.store.requestAuthorization(toShare: [], read: [HKObjectType.workoutType()]) { completed, _ in
        if completed {
          promise.resolve()
        } else {
          promise.reject("APPLE_HEALTH_REQUEST_FAILED", "Could not request Apple Health access")
        }
      }
    }.runOnQueue(.main)

    AsyncFunction("readWorkouts") { (startIso: String, endIso: String) async throws -> [[String: Any]] in
      let formatter = Self.isoFormatter()
      guard let start = formatter.date(from: startIso), let end = formatter.date(from: endIso) else {
        throw HealthReadError.invalidWindow
      }

      let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
      let descriptor = HKSampleQueryDescriptor(predicates: [.workout(predicate)], sortDescriptors: [], limit: 257)
      let workouts: [HKWorkout]
      do {
        workouts = try await descriptor.result(for: self.store)
      } catch {
        throw HealthReadError.readFailed
      }

      guard workouts.count <= 256 else {
        throw HealthReadError.tooManyRecords
      }

      return workouts.filter { $0.endDate > $0.startDate }.map { workout in
        var record = Self.observation(workout, formatter: formatter)
        record["activity"] = Self.activity(workout.workoutActivityType)
        record["originalType"] = workout.workoutActivityType.rawValue
        record["distanceMeters"] = workout.totalDistance?.doubleValue(for: .meter()) as Any? ?? NSNull()
        let energy = workout.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()
        record["energyKcal"] = (energy ?? workout.totalEnergyBurned)?.doubleValue(for: .kilocalorie()) as Any? ?? NSNull()
        return record
      }
    }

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

        let formatter = Self.isoFormatter()
        let records = samples.filter { $0.endDate > $0.startDate }.map { sample in
          var record = Self.observation(sample, formatter: formatter)
          record["stage"] = Self.stage(sample.value)
          return record
        }
        promise.resolve(records)
      }

      self.store.execute(query)
    }
  }

  private enum HealthReadError: Error {
    case invalidWindow
    case readFailed
    case tooManyRecords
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
