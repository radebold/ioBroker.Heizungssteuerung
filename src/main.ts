import * as utils from '@iobroker/adapter-core';

interface CalendarSourceConfig {
    enabled?: boolean;
    id?: string;
    name?: string;
    sourceType?: 'state' | 'ical';
    stateId?: string;
    icsUrl?: string;
}

interface HeatingRuleConfig {
    enabled?: boolean;
    calendarId?: string;
    field?: 'all' | 'title' | 'description' | 'location' | 'raw';
    compare?: 'contains' | 'equals' | 'startsWith' | 'endsWith' | 'regex';
    pattern?: string;
    targetValue?: string | number | boolean;
    priority?: number;
}

interface HeatingAdapterConfig {
    pollInterval?: number;
    calendarSourceType?: 'ical' | 'state';
    calendarId?: string;
    calendarName?: string;
    calendarStateId?: string;
    calendarIcsUrl?: string;
    dryRun?: boolean;
    targetState?: string;
    writeAck?: boolean;
    setDefaultWhenNoMatch?: boolean;
    defaultMode?: string | number | boolean;
    preStartMinutes?: number;
    postEndMinutes?: number;
    calendars?: CalendarSourceConfig[];
    rules?: HeatingRuleConfig[];
}

interface CalendarEvent {
    calendarId: string;
    calendarName: string;
    title: string;
    description: string;
    location: string;
    start?: Date;
    end?: Date;
    raw: string;
}

interface MatchResult {
    rule: HeatingRuleConfig;
    event: CalendarEvent;
    mode: string | number | boolean;
}

class Heizungsmodi extends utils.Adapter {
    private evaluationTimer?: NodeJS.Timeout;

    public constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({
            ...options,
            name: 'heizungsmodi',
        });

        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    private async onReady(): Promise<void> {
        await this.ensureRuntimeObjects();
        await this.setStateAsync('info.connection', { val: true, ack: true });
        await this.setStateAsync('result.dryRun', { val: this.getConfig().dryRun, ack: true });

        this.subscribeStates('control.forceEvaluation');
        this.subscribeConfiguredSourceStates();
        this.scheduleEvaluation();

        await this.evaluateHeatingMode('adapter-start');
    }

    private async onUnload(callback: () => void): Promise<void> {
        try {
            if (this.evaluationTimer) {
                clearInterval(this.evaluationTimer);
                this.evaluationTimer = undefined;
            }
            await this.setStateAsync('info.connection', { val: false, ack: true });
        } finally {
            callback();
        }
    }

    private async onStateChange(id: string, state: { val: unknown; ack: boolean } | null | undefined): Promise<void> {
        if (!state) {
            return;
        }

        if (id === `${this.namespace}.control.forceEvaluation` && state.val === true) {
            await this.setStateAsync('control.forceEvaluation', { val: false, ack: true });
            await this.evaluateHeatingMode('manual');
            return;
        }

        const sourceStateIds = this.getConfig()
            .calendars
            .filter(source => source.enabled && source.sourceType === 'state' && source.stateId)
            .map(source => source.stateId as string);

        if (sourceStateIds.includes(id)) {
            await this.evaluateHeatingMode(`state-change:${id}`);
        }
    }

    private getConfig(): Required<HeatingAdapterConfig> {
        const native = this.config as HeatingAdapterConfig;

        return {
            pollInterval: this.toNumber(native.pollInterval, 60),
            calendarSourceType: native.calendarSourceType === 'state' ? 'state' : 'ical',
            calendarId: this.toStringSafe(native.calendarId),
            calendarName: this.toStringSafe(native.calendarName),
            calendarStateId: this.toStringSafe(native.calendarStateId),
            calendarIcsUrl: this.toStringSafe(native.calendarIcsUrl),
            dryRun: native.dryRun !== false,
            targetState: this.toStringSafe(native.targetState),
            writeAck: native.writeAck === true,
            setDefaultWhenNoMatch: native.setDefaultWhenNoMatch === true,
            defaultMode: native.defaultMode ?? 'AUTOMATIK',
            preStartMinutes: Math.max(0, this.toNumber(native.preStartMinutes, 60)),
            postEndMinutes: Math.min(1440, Math.max(-1440, this.toNumber(native.postEndMinutes, 0))),
            calendars: this.getCalendarSources(native),
            rules: Array.isArray(native.rules) ? native.rules : [],
        };
    }

    private getCalendarSources(native: HeatingAdapterConfig): CalendarSourceConfig[] {
        const additionalCalendars = Array.isArray(native.calendars)
            ? native.calendars.filter(source => source && (this.toStringSafe(source.id).trim() || this.toStringSafe(source.icsUrl).trim() || this.toStringSafe(source.stateId).trim()))
            : [];

        const id = this.toStringSafe(native.calendarId).trim();
        if (!id) {
            return additionalCalendars;
        }

        const sourceType = native.calendarSourceType === 'state' ? 'state' : 'ical';
        const primaryCalendar: CalendarSourceConfig = {
            enabled: true,
            id,
            name: this.toStringSafe(native.calendarName).trim() || id,
            sourceType,
            stateId: this.toStringSafe(native.calendarStateId).trim(),
            icsUrl: this.toStringSafe(native.calendarIcsUrl).trim(),
        };

        return [primaryCalendar, ...additionalCalendars];
    }

    private subscribeConfiguredSourceStates(): void {
        const stateIds = this.getConfig()
            .calendars
            .filter(source => source.enabled && source.sourceType === 'state' && source.stateId)
            .map(source => source.stateId as string);

        for (const stateId of new Set(stateIds)) {
            this.subscribeForeignStates(stateId);
            this.log.debug(`Subscribed to calendar source state ${stateId}`);
        }
    }

    private scheduleEvaluation(): void {
        const intervalSeconds = Math.max(10, this.getConfig().pollInterval);
        this.evaluationTimer = setInterval(() => {
            void this.evaluateHeatingMode('timer');
        }, intervalSeconds * 1000);
    }

    private async ensureRuntimeObjects(): Promise<void> {
        await this.setObjectNotExistsAsync('info.connection', {
            type: 'state',
            common: {
                name: 'Adapter connection state',
                type: 'boolean',
                role: 'indicator.connected',
                read: true,
                write: false,
                def: false,
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('control.forceEvaluation', {
            type: 'state',
            common: {
                name: 'Force calendar evaluation',
                type: 'boolean',
                role: 'button',
                read: true,
                write: true,
                def: false,
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('result.currentMode', {
            type: 'state',
            common: {
                name: 'Current calculated heating mode',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('result.activeRule', {
            type: 'state',
            common: {
                name: 'Active rule',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('result.matchedEvent', {
            type: 'state',
            common: {
                name: 'Matched calendar event',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('result.lastEvaluation', {
            type: 'state',
            common: {
                name: 'Last evaluation timestamp',
                type: 'number',
                role: 'date',
                read: true,
                write: false,
                def: 0,
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('result.lastWrite', {
            type: 'state',
            common: {
                name: 'Last write result',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('result.dryRun', {
            type: 'state',
            common: {
                name: 'Dry-run mode active',
                type: 'boolean',
                role: 'indicator',
                read: true,
                write: false,
                def: true,
            },
            native: {},
        });

        await this.setObjectNotExistsAsync('result.lastError', {
            type: 'state',
            common: {
                name: 'Last error',
                type: 'string',
                role: 'text',
                read: true,
                write: false,
                def: '',
            },
            native: {},
        });
    }

    private async evaluateHeatingMode(trigger: string): Promise<void> {
        const config = this.getConfig();
        const now = new Date();

        try {
            await this.setStateChangedAsync('result.dryRun', { val: config.dryRun, ack: true });
            await this.setStateChangedAsync('result.lastEvaluation', { val: now.getTime(), ack: true });
            await this.setStateChangedAsync('result.lastError', { val: '', ack: true });

            const calendars = this.normalizeCalendars(config.calendars);
            const rules = this.normalizeRules(config.rules);

            if (!config.targetState) {
                const message = 'No target state configured. Evaluation skipped.';
                this.log.warn(message);
                await this.setStateChangedAsync('result.lastWrite', { val: message, ack: true });
                return;
            }

            if (!rules.length) {
                const message = 'No active rules configured. Evaluation skipped.';
                this.log.info(message);
                await this.setStateChangedAsync('result.lastWrite', { val: message, ack: true });
                return;
            }

            const eventsByCalendar = new Map<string, CalendarEvent[]>();
            for (const calendar of calendars.values()) {
                if (!this.isCalendarUsed(calendar.id as string, rules)) {
                    continue;
                }
                const events = await this.loadCalendarEvents(calendar, config, now);
                eventsByCalendar.set(calendar.id as string, events);
                this.log.debug(`Loaded ${events.length} active event(s) from calendar ${(calendar.name || calendar.id) as string}`);
            }

            const match = this.findMatch(rules, eventsByCalendar);
            let modeToWrite: string | number | boolean | undefined;
            let activeRule = '';
            let matchedEvent = '';

            if (match) {
                modeToWrite = match.mode;
                activeRule = this.describeRule(match.rule);
                matchedEvent = this.describeEvent(match.event);
            } else if (config.setDefaultWhenNoMatch) {
                modeToWrite = config.defaultMode;
                activeRule = 'default';
                matchedEvent = 'no matching active calendar entry';
            }

            await this.setStateChangedAsync('result.currentMode', { val: modeToWrite === undefined ? '' : String(modeToWrite), ack: true });
            await this.setStateChangedAsync('result.activeRule', { val: activeRule, ack: true });
            await this.setStateChangedAsync('result.matchedEvent', { val: matchedEvent, ack: true });

            if (modeToWrite === undefined) {
                const message = `No matching rule and default writing disabled. Trigger: ${trigger}`;
                this.log.debug(message);
                await this.setStateChangedAsync('result.lastWrite', { val: message, ack: true });
                return;
            }

            await this.writeHeatingMode(config.targetState, modeToWrite, config, trigger);
        } catch (error) {
            const message = this.errorToString(error);
            this.log.error(`Evaluation failed: ${message}`);
            await this.setStateChangedAsync('result.lastError', { val: message, ack: true });
        }
    }

    private normalizeCalendars(calendars: CalendarSourceConfig[]): Map<string, CalendarSourceConfig> {
        const normalized = new Map<string, CalendarSourceConfig>();

        for (const calendar of calendars) {
            if (!calendar.enabled) {
                continue;
            }

            const id = this.toStringSafe(calendar.id).trim();
            if (!id) {
                this.log.warn('Ignoring calendar source without Calendar ID');
                continue;
            }

            const sourceType = calendar.sourceType === 'ical' ? 'ical' : 'state';
            normalized.set(id, {
                ...calendar,
                id,
                sourceType,
                name: this.toStringSafe(calendar.name) || id,
            });
        }

        return normalized;
    }

    private normalizeRules(rules: HeatingRuleConfig[]): HeatingRuleConfig[] {
        return rules
            .filter(rule => rule.enabled !== false)
            .filter(rule => this.toStringSafe(rule.calendarId).trim() && this.toStringSafe(rule.pattern).trim())
            .sort((left, right) => this.toNumber(right.priority, 0) - this.toNumber(left.priority, 0));
    }

    private isCalendarUsed(calendarId: string, rules: HeatingRuleConfig[]): boolean {
        return rules.some(rule => this.toStringSafe(rule.calendarId).trim() === calendarId);
    }

    private async loadCalendarEvents(calendar: CalendarSourceConfig, config: Required<HeatingAdapterConfig>, now: Date): Promise<CalendarEvent[]> {
        if (calendar.sourceType === 'ical') {
            return this.loadIcalEvents(calendar, config, now);
        }

        return this.loadStateEvents(calendar, config, now);
    }

    private async loadStateEvents(calendar: CalendarSourceConfig, config: Required<HeatingAdapterConfig>, now: Date): Promise<CalendarEvent[]> {
        const stateId = this.toStringSafe(calendar.stateId).trim();
        if (!stateId) {
            this.log.warn(`Calendar ${calendar.id as string} is configured as state source but no stateId was set`);
            return [];
        }

        const state = await this.getForeignStateAsync(stateId);
        if (!state || state.val === null || state.val === undefined || state.val === '') {
            return [];
        }

        const parsedValue = this.parsePossibleJson(state.val);
        const events = this.extractEventsFromUnknown(parsedValue, calendar);
        return events.filter(event => this.isEventRelevantNow(event, config, now));
    }

    private async loadIcalEvents(calendar: CalendarSourceConfig, config: Required<HeatingAdapterConfig>, now: Date): Promise<CalendarEvent[]> {
        const url = this.toStringSafe(calendar.icsUrl).trim();
        if (!url) {
            this.log.warn(`Calendar ${calendar.id as string} is configured as iCal source but no URL was set`);
            return [];
        }

        const ical = require('node-ical') as {
            async: {
                fromURL: (url: string) => Promise<Record<string, unknown>>;
            };
        };

        const parsedCalendar = await ical.async.fromURL(url);
        const windowStart = new Date(now.getTime() - config.postEndMinutes * 60_000 - 60 * 60_000);
        const windowEnd = new Date(now.getTime() + Math.max(config.preStartMinutes, config.pollInterval / 60, 60) * 60_000 + 24 * 60 * 60_000);
        const events: CalendarEvent[] = [];

        for (const value of Object.values(parsedCalendar)) {
            const record = value as Record<string, unknown>;
            if (record.type !== 'VEVENT') {
                continue;
            }

            events.push(...this.expandIcalEvent(record, calendar, windowStart, windowEnd));
        }

        return events.filter(event => this.isEventRelevantNow(event, config, now));
    }

    private expandIcalEvent(record: Record<string, unknown>, calendar: CalendarSourceConfig, windowStart: Date, windowEnd: Date): CalendarEvent[] {
        const base = this.createEventFromObject(record, calendar);
        const rrule = record.rrule as { between?: (from: Date, to: Date, inc: boolean) => Date[] } | undefined;

        if (!rrule || typeof rrule.between !== 'function' || !base.start || !base.end) {
            return [base];
        }

        const duration = base.end.getTime() - base.start.getTime();
        const occurrences = rrule.between(windowStart, windowEnd, true);
        const exDates = this.getIcalExceptionDates(record);
        const expanded: CalendarEvent[] = [];

        for (const occurrenceStart of occurrences) {
            const occurrenceKey = this.dateKey(occurrenceStart);
            if (exDates.has(occurrenceKey)) {
                continue;
            }
            expanded.push({
                ...base,
                start: occurrenceStart,
                end: new Date(occurrenceStart.getTime() + duration),
            });
        }

        const recurrences = record.recurrences as Record<string, Record<string, unknown>> | undefined;
        if (recurrences && typeof recurrences === 'object') {
            for (const recurrence of Object.values(recurrences)) {
                const recurrenceEvent = this.createEventFromObject(recurrence, calendar);
                if (recurrenceEvent.start && recurrenceEvent.start >= windowStart && recurrenceEvent.start <= windowEnd) {
                    expanded.push(recurrenceEvent);
                }
            }
        }

        return expanded.length ? expanded : [base];
    }

    private getIcalExceptionDates(record: Record<string, unknown>): Set<string> {
        const result = new Set<string>();
        const exdate = record.exdate;

        if (!exdate || typeof exdate !== 'object') {
            return result;
        }

        for (const value of Object.values(exdate as Record<string, unknown>)) {
            const date = this.toDate(value);
            if (date) {
                result.add(this.dateKey(date));
            }
        }

        return result;
    }

    private extractEventsFromUnknown(value: unknown, calendar: CalendarSourceConfig): CalendarEvent[] {
        if (Array.isArray(value)) {
            return value.map(item => this.createEventFromObject(item, calendar));
        }

        if (value && typeof value === 'object') {
            const objectValue = value as Record<string, unknown>;
            for (const key of ['events', 'data', 'items', 'table', 'result']) {
                const maybeArray = objectValue[key];
                if (Array.isArray(maybeArray)) {
                    return maybeArray.map(item => this.createEventFromObject(item, calendar));
                }
            }

            return [this.createEventFromObject(objectValue, calendar)];
        }

        const text = this.stripHtml(this.toStringSafe(value));
        return [
            {
                calendarId: calendar.id as string,
                calendarName: this.toStringSafe(calendar.name) || (calendar.id as string),
                title: text,
                description: '',
                location: '',
                raw: text,
            },
        ];
    }

    private createEventFromObject(value: unknown, calendar: CalendarSourceConfig): CalendarEvent {
        if (!value || typeof value !== 'object') {
            const text = this.stripHtml(this.toStringSafe(value));
            return {
                calendarId: calendar.id as string,
                calendarName: this.toStringSafe(calendar.name) || (calendar.id as string),
                title: text,
                description: '',
                location: '',
                raw: text,
            };
        }

        const record = value as Record<string, unknown>;
        const title = this.firstString(record, ['summary', 'title', 'subject', 'name', 'event', 'text']);
        const description = this.firstString(record, ['description', 'desc', 'body', 'comment', 'message']);
        const location = this.firstString(record, ['location', 'place', 'where']);
        const start = this.firstDate(record, ['start', 'startDate', 'dateStart', 'begin', 'from', 'dtstart']);
        const end = this.firstDate(record, ['end', 'endDate', 'dateEnd', 'finish', 'to', 'dtend']);

        return {
            calendarId: calendar.id as string,
            calendarName: this.toStringSafe(calendar.name) || (calendar.id as string),
            title: this.stripHtml(title),
            description: this.stripHtml(description),
            location: this.stripHtml(location),
            start,
            end,
            raw: this.safeJsonStringify(record),
        };
    }

    private isEventRelevantNow(event: CalendarEvent, config: Required<HeatingAdapterConfig>, now: Date): boolean {
        const startWithBuffer = event.start ? new Date(event.start.getTime() - config.preStartMinutes * 60_000) : undefined;
        const endWithBuffer = event.end ? new Date(event.end.getTime() + config.postEndMinutes * 60_000) : undefined;

        if (!startWithBuffer && !endWithBuffer) {
            return true;
        }

        if (startWithBuffer && now < startWithBuffer) {
            return false;
        }

        if (endWithBuffer && now > endWithBuffer) {
            return false;
        }

        return true;
    }

    private findMatch(rules: HeatingRuleConfig[], eventsByCalendar: Map<string, CalendarEvent[]>): MatchResult | undefined {
        for (const rule of rules) {
            const calendarId = this.toStringSafe(rule.calendarId).trim();
            const events = eventsByCalendar.get(calendarId) ?? [];

            for (const event of events) {
                if (this.eventMatchesRule(event, rule)) {
                    return {
                        rule,
                        event,
                        mode: rule.targetValue ?? '',
                    };
                }
            }
        }

        return undefined;
    }

    private eventMatchesRule(event: CalendarEvent, rule: HeatingRuleConfig): boolean {
        const pattern = this.toStringSafe(rule.pattern).trim();
        if (!pattern) {
            return false;
        }

        const field = rule.field ?? 'all';
        const compare = rule.compare ?? 'contains';
        const text = this.getEventText(event, field);

        switch (compare) {
            case 'equals':
                return text.trim().toLocaleLowerCase() === pattern.toLocaleLowerCase();
            case 'startsWith':
                return text.trim().toLocaleLowerCase().startsWith(pattern.toLocaleLowerCase());
            case 'endsWith':
                return text.trim().toLocaleLowerCase().endsWith(pattern.toLocaleLowerCase());
            case 'regex':
                try {
                    return new RegExp(pattern, 'iu').test(text);
                } catch (error) {
                    this.log.warn(`Invalid RegEx "${pattern}": ${this.errorToString(error)}`);
                    return false;
                }
            case 'contains':
            default:
                return text.toLocaleLowerCase().includes(pattern.toLocaleLowerCase());
        }
    }

    private getEventText(event: CalendarEvent, field: HeatingRuleConfig['field']): string {
        switch (field) {
            case 'title':
                return event.title;
            case 'description':
                return event.description;
            case 'location':
                return event.location;
            case 'raw':
                return event.raw;
            case 'all':
            default:
                return [event.title, event.description, event.location, event.raw].filter(Boolean).join('\n');
        }
    }

    private async writeHeatingMode(
        targetStateId: string,
        requestedValue: string | number | boolean,
        config: Required<HeatingAdapterConfig>,
        trigger: string,
    ): Promise<void> {
        const targetObject = await this.getForeignObjectAsync(targetStateId);
        if (!targetObject || targetObject.type !== 'state') {
            const message = `Target state ${targetStateId} does not exist or is not a state.`;
            this.log.warn(message);
            await this.setStateChangedAsync('result.lastWrite', { val: message, ack: true });
            return;
        }

        const convertedValue = this.convertToTargetType(requestedValue, targetObject.common as Record<string, unknown>);
        const currentState = await this.getForeignStateAsync(targetStateId);
        const lastWriteText = `${config.dryRun ? 'DRY-RUN ' : ''}${targetStateId} <= ${String(convertedValue)} (requested: ${String(requestedValue)}, trigger: ${trigger})`;

        if (currentState && currentState.val === convertedValue) {
            await this.setStateChangedAsync('result.lastWrite', { val: `${lastWriteText}; already set`, ack: true });
            return;
        }

        if (config.dryRun) {
            this.log.info(lastWriteText);
            await this.setStateChangedAsync('result.lastWrite', { val: lastWriteText, ack: true });
            return;
        }

        await this.setForeignStateAsync(targetStateId, { val: convertedValue as string | number | boolean, ack: config.writeAck });
        this.log.info(lastWriteText);
        await this.setStateChangedAsync('result.lastWrite', { val: lastWriteText, ack: true });
    }

    private convertToTargetType(value: string | number | boolean, common: Record<string, unknown>): string | number | boolean {
        const targetType = this.toStringSafe(common.type);
        const states = common.states;
        const original = String(value).trim();

        if (states && typeof states === 'object') {
            const stateMap = states as Record<string, unknown>;

            if (Object.prototype.hasOwnProperty.call(stateMap, original)) {
                return this.convertPrimitive(original, targetType);
            }

            for (const [key, label] of Object.entries(stateMap)) {
                if (String(label).trim().toLocaleLowerCase() === original.toLocaleLowerCase()) {
                    return this.convertPrimitive(key, targetType);
                }
            }
        }

        return this.convertPrimitive(value, targetType);
    }

    private convertPrimitive(value: string | number | boolean, targetType: string): string | number | boolean {
        if (targetType === 'number') {
            const parsed = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
            if (Number.isFinite(parsed)) {
                return parsed;
            }
            this.log.warn(`Cannot convert "${String(value)}" to number. Writing as string fallback.`);
            return String(value);
        }

        if (targetType === 'boolean') {
            if (typeof value === 'boolean') {
                return value;
            }
            return ['true', '1', 'on', 'ein', 'ja', 'yes'].includes(String(value).trim().toLocaleLowerCase());
        }

        return String(value);
    }

    private parsePossibleJson(value: unknown): unknown {
        if (typeof value !== 'string') {
            return value;
        }

        const trimmed = value.trim();
        if (!trimmed) {
            return '';
        }

        if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
            try {
                return JSON.parse(trimmed) as unknown;
            } catch {
                return value;
            }
        }

        return value;
    }

    private firstString(record: Record<string, unknown>, keys: string[]): string {
        for (const key of keys) {
            const value = record[key];
            if (value !== undefined && value !== null && value !== '') {
                return this.toStringSafe(value);
            }
        }
        return '';
    }

    private firstDate(record: Record<string, unknown>, keys: string[]): Date | undefined {
        for (const key of keys) {
            const date = this.toDate(record[key]);
            if (date) {
                return date;
            }
        }
        return undefined;
    }

    private toDate(value: unknown): Date | undefined {
        if (!value) {
            return undefined;
        }

        if (value instanceof Date && !Number.isNaN(value.getTime())) {
            return value;
        }

        if (typeof value === 'number') {
            const date = new Date(value);
            return Number.isNaN(date.getTime()) ? undefined : date;
        }

        if (typeof value === 'string') {
            const date = new Date(value);
            return Number.isNaN(date.getTime()) ? undefined : date;
        }

        if (typeof value === 'object') {
            const record = value as Record<string, unknown>;
            for (const key of ['dateTime', 'date', 'value']) {
                const date = this.toDate(record[key]);
                if (date) {
                    return date;
                }
            }
        }

        return undefined;
    }

    private toNumber(value: unknown, fallback: number): number {
        const number = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(number) ? number : fallback;
    }

    private toStringSafe(value: unknown): string {
        if (value === undefined || value === null) {
            return '';
        }
        if (typeof value === 'string') {
            return value;
        }
        if (typeof value === 'number' || typeof value === 'boolean') {
            return String(value);
        }
        return this.safeJsonStringify(value);
    }

    private stripHtml(value: string): string {
        return value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    }

    private safeJsonStringify(value: unknown): string {
        try {
            return JSON.stringify(value);
        } catch {
            return String(value);
        }
    }

    private describeRule(rule: HeatingRuleConfig): string {
        return `${this.toStringSafe(rule.calendarId)}:${rule.field ?? 'all'} ${rule.compare ?? 'contains'} ${this.toStringSafe(rule.pattern)} => ${this.toStringSafe(rule.targetValue)}`;
    }

    private describeEvent(event: CalendarEvent): string {
        const start = event.start ? event.start.toISOString() : 'no-start';
        const end = event.end ? event.end.toISOString() : 'no-end';
        return `${event.calendarName}: ${event.title || event.description || event.location || 'event'} (${start} - ${end})`;
    }

    private dateKey(date: Date): string {
        return date.toISOString().slice(0, 19);
    }

    private errorToString(error: unknown): string {
        if (error instanceof Error) {
            return error.message;
        }
        return String(error);
    }
}

if (require.main !== module) {
    module.exports = (options: Partial<utils.AdapterOptions> | undefined): Heizungsmodi => new Heizungsmodi(options ?? {});
} else {
    void new Heizungsmodi();
}
