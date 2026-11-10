import SwiftUI
import WidgetKit

/// Written by the app each time today's summary is read.
private let appGroup = "group.app.gloups.health"
private let dayKey = "day"
/// The app’s language, "en" or "fr", written at launch and whenever it changes in the settings.
private let languageKey = "language"

/// The widget’s words in the app’s language: the app can speak another one than the phone.
private struct Copy {
  let french: Bool

  static var current: Copy {
    let stored = UserDefaults(suiteName: appGroup)?.string(forKey: languageKey)
    let language = stored ?? Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "en"
    return Copy(french: language == "fr")
  }

  var locale: Locale { Locale(identifier: french ? "fr_FR" : "en_US") }
  var over: String { french ? "cal en plus" : "cal over" }
  var left: String { french ? "cal restantes" : "cal left" }
  var overLabel: String { french ? "en plus" : "over" }
  var leftLabel: String { french ? "restantes" : "left" }
  var overShort: String { french ? "cal trop" : "cal over" }
  var leftShort: String { french ? "cal reste" : "cal left" }
  var overShortLabel: String { french ? "en trop" : "over" }
  var goal: String { french ? "Objectif" : "Goal" }
  var openApp: String { french ? "Ouvre l'app pour ta journée" : "Open the app for your day" }
  var name: String { french ? "Ta journée" : "Your day" }
  var summary: String { french ? "Ce qu'il te reste à manger et ce que tu as bougé." : "What you have left to eat and what you moved." }
}

/// The app's tint and movement green, each in its light and dark value.
private let accent = dynamic(light: 0xE07A35, dark: 0xFF9A57)
private let green = dynamic(light: 0x34C759, dark: 0x30D158)
/// The second lap of the movement ring, a green apart from the first.
private let lap = dynamic(light: 0x1F9E45, dark: 0xA6F0B8)

private func dynamic(light: UInt32, dark: UInt32) -> Color {
  func colour(_ hex: UInt32) -> UIColor {
    UIColor(
      red: CGFloat((hex >> 16) & 0xFF) / 255,
      green: CGFloat((hex >> 8) & 0xFF) / 255,
      blue: CGFloat(hex & 0xFF) / 255,
      alpha: 1
    )
  }
  return Color(UIColor { $0.userInterfaceStyle == .dark ? colour(dark) : colour(light) })
}

struct DayEntry: TimelineEntry {
  let date: Date
  /// Nil when the app has not read today yet: yesterday's figures must not pass for today's.
  let day: Day?

  struct Day {
    let remaining: Int
    let budget: Int
    let eaten: Int
    let moved: Int
    let usual: Int
    let bonus: Int
  }
}

struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> DayEntry {
    DayEntry(date: Date(), day: .init(remaining: 356, budget: 1500, eaten: 1144, moved: 226, usual: 410, bonus: 0))
  }

  func getSnapshot(in context: Context, completion: @escaping (DayEntry) -> Void) {
    completion(context.isPreview ? placeholder(in: context) : read())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<DayEntry>) -> Void) {
    // Past midnight the stored day is yesterday's, so the widget asks again then.
    let midnight = Calendar.current.startOfDay(for: Date().addingTimeInterval(86_400))
    completion(Timeline(entries: [read()], policy: .after(midnight)))
  }

  private func read() -> DayEntry {
    guard
      let json = UserDefaults(suiteName: appGroup)?.string(forKey: dayKey),
      let data = json.data(using: .utf8),
      let stored = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let date = stored["date"] as? String,
      date == today()
    else { return DayEntry(date: Date(), day: nil) }

    func int(_ key: String) -> Int { (stored[key] as? NSNumber)?.intValue ?? 0 }
    return DayEntry(
      date: Date(),
      day: .init(
        remaining: int("remaining"),
        budget: int("budget"),
        eaten: int("eaten"),
        moved: int("moved"),
        usual: int("usual"),
        bonus: int("bonus")
      )
    )
  }

  private func today() -> String {
    let format = DateFormatter()
    // Fixed, so a phone set to another calendar or numbering system still writes the app's key.
    format.locale = Locale(identifier: "en_US_POSIX")
    format.calendar = Calendar(identifier: .gregorian)
    format.timeZone = .current
    format.dateFormat = "yyyy-MM-dd"
    return format.string(from: Date())
  }
}

private func kcal(_ value: Int) -> String {
  let format = NumberFormatter()
  format.numberStyle = .decimal
  format.locale = Copy.current.locale
  return format.string(from: NSNumber(value: value)) ?? String(value)
}

private struct Ring: View {
  let progress: Double
  let colour: Color
  let width: CGFloat

  var body: some View {
    ZStack {
      Circle().stroke(colour.opacity(0.18), lineWidth: width)
      // A zero-length arc would still draw its round cap as a lone dot.
      if progress > 0.005 {
        Circle()
          .trim(from: 0, to: min(1, progress))
          .stroke(colour, style: StrokeStyle(lineWidth: width, lineCap: .round))
          .rotationEffect(.degrees(-90))
      }
    }
  }
}

/// The day's ring, as Activity draws its own: the tint for what was eaten,
/// a second lap past the objective, and movement nested inside.
private struct DayRings: View {
  let day: DayEntry.Day
  let outer: CGFloat
  let inner: CGFloat

  var body: some View {
    let eaten = day.budget > 0 ? Double(day.eaten) / Double(day.budget) : 0
    let moved = day.usual > 0 ? Double(day.moved) / Double(day.usual) : 0
    ZStack {
      Ring(progress: eaten, colour: accent, width: outer)
      if eaten > 1 {
        Circle()
          .trim(from: 0, to: min(1, eaten - 1))
          .stroke(accent, style: StrokeStyle(lineWidth: outer, lineCap: .round))
          .brightness(-0.15)
          .rotationEffect(.degrees(-90))
      }
      if day.usual > 0 {
        ZStack {
          Ring(progress: moved, colour: green, width: inner)
          if moved > 1 {
            Circle()
              .trim(from: 0, to: min(1, moved - 1))
              .stroke(lap, style: StrokeStyle(lineWidth: inner, lineCap: .round))
              .rotationEffect(.degrees(-90))
          }
        }
        .padding(outer + 3)
      }
    }
  }
}

struct GloupsWidgetView: View {
  let entry: DayEntry
  @Environment(\.widgetFamily) private var family
  private let copy = Copy.current

  var body: some View {
    if family == .accessoryCircular {
      lockScreen
    } else if let day = entry.day {
      VStack(alignment: .leading, spacing: 8) {
        ZStack {
          DayRings(day: day, outer: 12, inner: 9)
          VStack(spacing: 0) {
            Text(kcal(abs(day.remaining)))
              .font(.system(size: 22, weight: .bold, design: .rounded))
              .minimumScaleFactor(0.6)
              .lineLimit(1)
            Text(day.remaining < 0 ? copy.over : copy.left)
              .font(.system(size: 11, weight: .medium))
              .foregroundStyle(.secondary)
              .minimumScaleFactor(0.8)
              .lineLimit(1)
          }
          .accessibilityElement(children: .ignore)
          .accessibilityLabel("\(kcal(abs(day.remaining))) calories \(day.remaining < 0 ? copy.overLabel : copy.leftLabel)")
          .padding(.horizontal, day.usual > 0 ? 28 : 16)
        }
        // A stroke is drawn astride its path: half of the outer one would spill past the frame.
        .padding(6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        HStack {
          Text(copy.goal)
            .foregroundStyle(.secondary)
          Spacer(minLength: 4)
          HStack(spacing: 3) {
            Text(kcal(day.budget))
              .fontDesign(.rounded)
              .fontWeight(.semibold)
            Text("cal")
              .foregroundStyle(.secondary)
          }
        }
        .font(.system(size: 12))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(copy.goal), \(kcal(day.budget)) calories")
      }
    } else {
      VStack(spacing: 4) {
        Text("Gloups")
          .font(.system(size: 17, weight: .bold, design: .rounded))
          .foregroundStyle(accent)
        Text(copy.openApp)
          .font(.system(size: 12, weight: .medium))
          .foregroundStyle(.secondary)
          .multilineTextAlignment(.center)
      }
    }
  }

  /// On the lock screen the system tints everything: the ring and the figure are all that hold.
  @ViewBuilder private var lockScreen: some View {
    ZStack {
      AccessoryWidgetBackground()
      if let day = entry.day {
        Ring(progress: day.budget > 0 ? Double(day.eaten) / Double(day.budget) : 0, colour: .primary, width: 5)
          .widgetAccentable()
          .padding(3)
        VStack(spacing: -2) {
          Text(kcal(abs(day.remaining)))
            .font(.system(size: 14, weight: .bold, design: .rounded))
            .minimumScaleFactor(0.5)
            .lineLimit(1)
          Text(day.remaining < 0 ? copy.overShort : copy.leftShort)
            .font(.system(size: 9, weight: .medium))
            .foregroundStyle(.secondary)
            .minimumScaleFactor(0.8)
            .lineLimit(1)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(kcal(abs(day.remaining))) calories \(day.remaining < 0 ? copy.overShortLabel : copy.leftLabel)")
        .padding(.horizontal, 9)
      } else {
        Image(systemName: "fork.knife")
          .font(.system(size: 18, weight: .semibold))
      }
    }
  }
}

@main
struct GloupsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "GloupsWidget", provider: Provider()) { entry in
      GloupsWidgetView(entry: entry)
        .containerBackground(.background, for: .widget)
    }
    .configurationDisplayName(Copy.current.name)
    .description(Copy.current.summary)
    .supportedFamilies([.systemSmall, .accessoryCircular])
  }
}
