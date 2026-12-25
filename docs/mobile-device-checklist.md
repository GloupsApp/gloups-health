# Device checklist for the mobile app

What no test and no simulator shows. Go through it on a real iPhone and a real
Android phone before a release that changes `src/native`, a plugin, a native
library or its version, and before the first release of the rebuilt app.

Use an internal build (`eas build --profile internal`) signed in to a synthetic
account. An internal build talks to production, so it writes there: never use the
account of a real person.

## Before submitting to the App Store

Review refused version 1.0 in November 2026 for figures with no source (guideline
1.4.1) and for a button that said "Allow" before the camera's question (5.1.1).
Go through this on an iPhone, and on an iPad since review uses one, in English
and in French.

- [ ] Every address in
      [`src/format/sources.ts`](../packages/gloups-mobile/src/format/sources.ts)
      opens in a browser, and its page still says what the app says. By hand:
      several of these sites answer a script with a check page.
- [ ] "Calculations and sources" is seen without searching, and opens, from
      Settings, the page of the daily goal, the last step of the set-up, the
      profile, a macro, a meal, a plate just read, a product, one of its
      nutrients, Progress, the week summary when it says "Try", the weight, a
      batch session and the coach. Each opens over the page it came from, and
      closes back to it.
- [ ] A product with an additive EFSA flags has a link to its opinion, which opens
      in the browser.
- [ ] In the coach, in large text (`accessibility-medium` and up), "An AI writes
      these answers" goes over the link to the sources, both at the start of the
      conversation, and the field stays in sight.
- [ ] In the last step of the set-up, the answers are still there once it is
      closed, and the link, the goal and Finish fit on a small iPhone, in large
      text too.
- [ ] In a profile with a change unsaved, it opens and closes with no question.
      Leaving the profile then still asks.
- [ ] A source opens in the browser, and VoiceOver says its name, its site and
      that it opens there.
- [ ] Delete the app and install it again. The first press on the camera shows
      the system's question at once, with no message of ours before it. Again for
      the scanner, after another reinstall.
- [ ] Refuse it. The page says that the camera is off and "Open settings" leads to
      Gloups in the settings. Turn it on there and come back: the picture shows.
- [ ] In the set-up, "Fill in from Health" is alone in its card and opens Health's
      own sheet. Refuse all of it, then open Settings > Watch and scale: note
      whether "Open settings" leads to what Gloups may read in Health.
- [ ] After Finish in the set-up, and after another goal is saved in the profile,
      Today never shows a goal but the new one, on a slow network too.
- [ ] While either is being saved, on a slow network, pick another goal: the page
      stays, with that goal still to be saved. Cancel in the profile, a few
      seconds after Save, asks nothing. With the network cut right after Finish,
      Today says that there is no connection, and offers to try again.
- [ ] Delete the app and install it again, minutes after the consent. No message
      says that the privacy policy changed.
- [ ] With the phone in English and on 24 hours, the reminders card and the
      settings both say 17:40 and 20:30. On 12 hours, both say 5:40 PM.
- [ ] In large text, the line under the daily goal of someone pregnant or
      breastfeeding is whole, on Today, where the goal comes from, and in the
      profile, and VoiceOver reads it.
- [ ] After a first meal, the reminders card has one button, "Continue", which the
      system's question follows. Left alone, it is gone once another tab was open.
- [ ] The system's questions give our reasons in the language of the phone. They
      are native, so only a new build changes them.
- [ ] The review notes say where to look: "Settings > Calculations and sources.
      Also on the daily goal, the last step of the set-up, each meal, each
      nutrient, each product, the week summary and the coach. No message of ours comes before the camera's
      question."
- [ ] If the free AI is used up during these checks, the app says that it comes back
      within a day or so, with no hour, and offers to ask again at once. The checks
      that need it may have to wait a day, and not for midnight UTC.

## On an iPhone

### Camera

- [ ] The camera shows a picture at once, in the orientation the phone is held.
- [ ] On an iPhone with a depth sensor, the distance band follows the phone, and
      a photo taken in the band is read with its distance.
- [ ] The shot closes into the log sheet, and foods appear as they are read.
- [ ] A barcode shows its card in the camera and in the scanner, with the haptic.
- [ ] A photo picked from a library with limited access.
- [ ] Leaving for another app and coming back leaves a live picture, not a black one.
- [ ] Once a photo is sent or retaken, and after signing out, no picture is left in
      the app's `Library/Caches/DepthCamera` (`xcrun devicectl device info files`).

### Accounts and the store

- [ ] Sign in with Apple, with the email hidden and then shown.
- [ ] Sign in with Google.
- [ ] The password is offered by the keychain, and saved for a new account.
- [ ] A purchase, a restore and "Manage my subscription", with a sandbox account.
      The paywall shows the price of the phone's own store.
- [ ] A session made by the build before this one opens this one signed in.

### Health, the widget and reminders

- [ ] The Health sheet appears once. Allowed: moved calories, steps and weight
      arrive, and a meal and a weigh-in written here show in Health.
- [ ] Deleting a meal removes it from Health. So does erasing the account, for
      all of them.
- [ ] A weigh-in from a scale arrives after the app comes to the front.
- [ ] The widget, small and on the lock screen: the figures of the day, then the
      empty day after midnight, in the language chosen in the app.
- [ ] A reminder arrives at its time, and opens the camera or the groceries,
      whether the app was closed or behind another. Again with the coach open:
      no "This screen couldn't be shown", for a `gloups://` link too.

### Feel

- [ ] The ring, the weight curve and the cooking drawing move without a skipped
      frame (Xcode, Instruments, Animation Hitches), on the oldest phone at hand.
- [ ] The coach, closed and opened again within five minutes, starts at the end
      of its conversation.
- [ ] On an iPhone, a food to correct in the log sheet stays above the keyboard,
      with no empty band under the meal.
- [ ] "Correct in a sentence" on a meal of the journal: the field and Recalculate
      both stand above the keyboard as it opens, on a small iPhone too.
- [ ] The haptic of a logged meal, of the shutter and of a barcode.
- [ ] A fling through a hundred past days shows no blank row.
- [ ] Swiping back, swiping a sheet away and dragging a row stay under the finger
      while an answer is being written.
- [ ] A start with no network, and one in airplane mode turned off afterwards:
      what waited is sent once.
- [ ] A session in the kitchen keeps the screen lit, and its timers are right
      after ten minutes locked.
- [ ] A timer that ends while another page of the app is open shows its banner and
      rings. A daily reminder that comes then stays silent.
- [ ] The phone rings when a timer ends while it is locked, and a tap on the alert
      opens the session. A step ticked off before rings no more, nor does a batch
      called off.

### VoiceOver

A simulator gives the names and the order, which the last pass compared. Only a
phone speaks.

- [ ] The coach's answer is read once it is whole, and each toast when it comes.
- [ ] Swiping up and down on the weight curve goes from one weigh-in to the next.
- [ ] The actions of a row (edit, delete) are offered, and work.
- [ ] A sheet takes the focus as it opens, and gives it back as it closes.
- [ ] The tab bar and "Add a meal" are reached from the end of a page.

### An iPhone before iOS 26

- [ ] "Add a meal" floats over the tab bar, and covers nothing at the end of a page.
- [ ] Buttons that are glass on iOS 26 are plain and readable.

## On an Android phone

- [ ] Everything above that Android has: the camera, Google, a purchase, a
      reminder, the speed of a fling.
- [ ] The field of the groceries and the drawer of the camera over the keyboard,
      with buttons and with gestures.
- [ ] The same two with the keyboard of another maker than Google.
- [ ] The camera refused once: the page offers "Continue", which asks again. It
      never asks by itself as the app comes back to the front. Refused twice, it
      offers "Open settings". Pick "Ask every time" there, then close the page and
      open it again: the system asks.
- [ ] Android 14 or later, on a phone never asked: the first timer starts at once,
      then come the question about notifications and "Ring on time?". "Continue"
      opens the system's screen for alarms. Back with a yes, the timer rings on
      time on a locked phone. The next timer asks nothing.
- [ ] Android 14 or later, after "Not now": an alert may come late by three
      quarters of the timer, 19 minutes for one of 25, as an emulator did. Note
      how late a real phone is. Several that come together then ring once. With
      the session open, each timer rings as it ends.
- [ ] Android 14 or later, with alarms allowed and a timer running: turn them off
      in the system's settings, which closes the app. Open it on Today and lock
      the phone. The timer still rings, only later. Until the app is opened, it
      does not.
- [ ] Android 13 or earlier: "Ring on time?" never comes, as the system allows
      alarms at install. The first timer rings on time on a locked phone.
- [ ] Android 16: three timers that end a minute apart, with the phone locked,
      ring three times.
- [ ] A reminder after a night with the phone asleep: the system may hold it back
      for up to an hour. With alarms allowed, as they are from the start on
      Android 13 or earlier, it comes at its time.
- [ ] Back closes a sheet, then goes to Today, then leaves the app.
- [ ] Rows leave and close the gap without a jump.
- [ ] TalkBack: a closed row hides its Edit and Delete, and offers them as actions.
- [ ] `adb logcat -s Gloups` says nothing at the start about React Native flags
      read before their override.
- [ ] The release bundle holds
      `BUNDLE-METADATA/com.android.tools.build.debugsymbols/`, with
      `libreactnative.so.dbg`.

## Crash reports

- [ ] With the app of `packages/gloups-mobile/test/crash/device`, each of its four
      buttons sends a report that its `ingest.ts` accepts. Again after an upgrade
      of `@sentry/react-native` or a change in `plugins/crash`.
- [ ] After `bun run symbols:upload`, a synthetic crash of the store build is
      readable in Sentry: function names, and the file of a JavaScript error.

## Upgrades

After an upgrade of Effect UI, React Native, Expo or react-native-screens, look
at each of these on a simulator and an emulator, in light and dark, with the text
at its normal size and at `accessibility-large`:

- the four tabs, scrolled until the bar shrinks and back;
- a pushed screen swiped back, a sheet swiped away, a sheet over a sheet;
- the profile left with a change unsaved, by its button and by a swipe;
- the coach with a long conversation, as the keyboard comes and goes;
- a change of language, then the names of the tabs with a screen reader.
