# Changelog

### 0.5.1

- Fixed ioBroker install metadata by moving runtime states from `objects` to `instanceObjects`.
- Added `common.licenseInformation`.
- Disabled automatic instance start after creation; configure first, then enable.

## 0.5.0 (2026-04-29)

- Initial TypeScript adapter for calendar based heating mode control.
- Added JSON Config based admin UI.
- Added calendar source configuration for ioBroker states and Google/iCal URLs.
- Added state object selector/search fields for source and target states.
- Added rule based comparison engine and dry-run mode.
