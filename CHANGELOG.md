# Changelog

## 0.6.5 (2026-04-30)

- Switch adapter to ioBroker `schedule` mode to reduce permanent RAM usage.
- Remove the internal polling timer; the adapter evaluates the calendar once per scheduled start and stops again.
- Add Admin UI hint explaining that the rhythm is configured via the ioBroker instance schedule.

## 0.6.4 (2026-04-29)

- Fix TypeScript build for GitHub URL installation.
- Keep simplified one-calendar configuration.

## 0.6.3 (2026-04-29)

- Simplified calendar configuration to one direct Google/iCal URL.
- Calendar URL is no longer marked as encrypted in JSON-Config so it remains readable/editable in the Admin form.
- Allows negative end offset values, e.g. `-60` to end the matching mode 60 minutes before the event ends.

## 0.6.2 (2026-04-29)

- Added predefined Stiebel ISG operating modes: 0 NOTBETRIEB, 1 BEREITSCHAFT, 3 TAGBETRIEB, 4 ABSENKBETRIEB, 5 WARMWASSER, 11 AUTOMATIK, 14 HANDBETRIEB.
- Default target state set to `stiebel-isg.0.Start.val39`.
- Rule target value and default mode are dropdowns instead of free text.

## 0.6.1 (2026-04-29)

- Simplified calendar configuration for direct Google iCal usage.

## 0.6.0 (2026-04-29)

- Rename adapter to `heizungsmodi` to avoid conflict with the existing public `heizungssteuerung` adapter.

## 0.5.0 (2026-04-29)

- Initial TypeScript version.
