# ioBroker.heizungsmodi

Calendar based heating mode control for ioBroker.

The adapter evaluates Google Calendar/iCal entries or ioBroker calendar states and writes the configured operating mode to a target state, for example the operating mode state of a heating or heat pump adapter.

## Features

- TypeScript adapter structure
- JSON Config admin UI for ioBroker Admin 6+
- Calendar source table with:
  - ioBroker state source, for example from an existing iCal/Google Calendar adapter
  - private Google Calendar iCal URL source
- State selector/search field for ioBroker state IDs via JSON Config `objectId`
- Rule table with configurable comparisons:
  - contains
  - equals
  - starts with
  - ends with
  - regular expression
- Priority based rule evaluation
- Target value mapping for enum states: if the target state defines `common.states`, a label such as `AUTOMATIK` can be mapped to the matching enum key automatically
- Dry-run mode enabled by default
- Manual evaluation button under `heizungsmodi.0.control.forceEvaluation`

## Typical setup

1. Install the adapter.
2. Keep **Dry-run** enabled.
3. Configure the target state for the heating operating mode.
4. Add a calendar source:
   - `source = ioBroker state`: select the state with the object ID search field.
   - `source = Google/iCal URL`: paste the private iCal URL from Google Calendar.
5. Add rules, for example:

| Calendar ID | Field | Comparison | Search text | Heating mode/value | Priority |
|---|---|---|---|---|---:|
| home | title | contains | Urlaub | ABSENKBETRIEB | 200 |
| home | title | contains | Homeoffice | TAGBETRIEB | 100 |
| home | all | contains | Warmwasser | WARMWASSER | 100 |

6. Check the result states under `heizungsmodi.0.result.*`.
7. Disable **Dry-run** only after the result is correct.

## Values for the heating mode

The adapter writes the configured rule value to the selected target state. If the target state is numeric and defines enum states, labels can be used directly. Example:

```json
"states": {
  "0": "AUTOMATIK",
  "1": "BEREITSCHAFT",
  "2": "TAGBETRIEB"
}
```

If the rule value is `TAGBETRIEB`, the adapter writes `2` to the numeric target state.

## Calendar source behavior

### ioBroker state source

The adapter can read text, JSON objects or JSON arrays from a configured state. For JSON entries it checks common fields such as `title`, `summary`, `description`, `location`, `start` and `end`. If no start/end can be found, the entry is treated as currently relevant.

### Google/iCal URL source

The adapter downloads the iCal feed and evaluates active events. Recurring events are expanded when `node-ical` provides an RRULE object.

## Important safety note

Heating modess can have real consequences. Keep dry-run enabled until you have verified the rules and target state mapping. Prefer writing to a command/control state, not to a read-only status state.

## Development

```bash
npm install
npm run build
npm test
```

Useful checks before publishing:

```bash
npm run lint
npm run test:package
npm pack --dry-run
```

For repository admission, run the official adapter checker after pushing the repository.

## Changelog
### 0.6.0

* Fixed ioBroker install metadata (`instanceObjects`).
* Added license metadata for repository checks.
* Instances are disabled by default until configured.


### 0.5.0

- Initial TypeScript version
- JSON Config admin UI
- Calendar source and rule tables
- Dry-run and runtime result states

## License

MIT


### Stiebel ISG operating modes

This custom build contains predefined operating modes for the target state `stiebel-isg.0.Start.val39`:

| Value | Mode |
|---:|---|
| 0 | NOTBETRIEB |
| 1 | BEREITSCHAFT |
| 3 | TAGBETRIEB |
| 4 | ABSENKBETRIEB |
| 5 | WARMWASSER |
| 11 | AUTOMATIK |
| 14 | HANDBETRIEB |

The adapter writes the numeric value expected by the target state.

## RAM-saving scheduled mode

Since version 0.6.5 the adapter runs in ioBroker `schedule` mode. It does not stay alive permanently. It starts according to the instance schedule, evaluates the calendar once, writes the operating mode if required, and stops again. Configure the rhythm in the instance schedule.
