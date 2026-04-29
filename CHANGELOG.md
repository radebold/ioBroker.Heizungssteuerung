# Changelog

## 0.5.3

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
