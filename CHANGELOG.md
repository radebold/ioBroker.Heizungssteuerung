# Changelog

## 0.6.4 (2026-04-29)

- Simplified calendar configuration to one direct Google/iCal URL.
- Removed confusing display name, source type, calendar state and additional calendar table from the Admin UI.
- Calendar URL is no longer marked as encrypted in JSON-Config so it remains readable/editable in the Admin form.
- Allows negative end offset values, e.g. -60 to end the matching mode 60 minutes before the event ends.

## 0.6.2 (2026-04-29)

- Added predefined Stiebel ISG operating modes: 0 NOTBETRIEB, 1 BEREITSCHAFT, 3 TAGBETRIEB, 4 ABSENKBETRIEB, 5 WARMWASSER, 11 AUTOMATIK, 14 HANDBETRIEB.
- Default target state set to `stiebel-isg.0.Start.val39` for this custom adapter.
- Rule target value and default mode are now dropdowns instead of free text.

# Changelog

## 0.6.0

* Fixed GitHub URL installation compatibility for ioBroker Admin/Katze.
* Re-enabled npm `prepare` build for Git installs.
* Adjusted `.gitignore` so `build/` can be committed when installing from GitHub URL.

## 0.5.2

* Improved GitHub installation compatibility by removing the npm `prepare` lifecycle script.
* Added legacy `common.title` fallback while keeping `titleLang`.
* Runtime states remain declared as `instanceObjects`.

## 0.5.1

* Fix installation metadata: runtime states are now declared as instanceObjects.
* Added license information metadata.
* Adapter instance is disabled by default until configured.

## 0.5.0

* Initial TypeScript version.
* JSON Config admin UI.
* Calendar source and rule tables.
* Dry-run and runtime result states.
