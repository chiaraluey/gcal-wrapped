# Calendar Wrapped

Spotify Wrapped, but for your Google Calendar. Animated story slides about your year: hours booked, your busiest day, peak hour, top people, top genres, back-to-back streaks, habits, and a calendar personality, plus a shareable image.

**Try it:** https://chiaraluey.github.io/gcal-wrapped/

Everything runs in the browser. Your calendar file is never uploaded anywhere.

## Use it

1. Open [Google Calendar export](https://calendar.google.com/calendar/u/0/r/settings/export) and click **Export**. A `.zip` downloads.
2. Open the site and drop the `.zip` (or any `.ics` files) on the page.
3. Pick calendars and a year, then tap through.

Add `?demo` to the URL to see it with sample data, and `?mute` to start without music.

## How it works

- `core.js` parses ICS (including recurring events: RRULE, EXDATE, moved instances, time zones), unzips Google's export with the browser's `DecompressionStream`, and computes the stats.
- `app.js` is the story player: slide transitions, canvas backgrounds, a small Web Audio beat, and the share image.
- No build step. Serve the folder with any static server, e.g. `python3 -m http.server`.
