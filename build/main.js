"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const utils = __importStar(require("@iobroker/adapter-core"));
class Heizungsmodi extends utils.Adapter {
    constructor(options = {}) {
        super({
            ...options,
            name: 'heizungsmodi',
        });
        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }
    async onReady() {
        try {
            await this.ensureRuntimeObjects();
            await this.setStateAsync('info.connection', { val: true, ack: true });
            await this.setStateAsync('result.dryRun', { val: this.getConfig().dryRun, ack: true });
            await this.evaluateHeatingMode('scheduled-start');
        }
        finally {
            await this.finishScheduledRun();
        }
    }
    async onUnload(callback) {
        try {
            await this.setStateAsync('info.connection', { val: false, ack: true });
        }
        finally {
            callback();
        }
    }
    async finishScheduledRun() {
        await this.setStateAsync('info.connection', { val: false, ack: true });
        this.log.debug('Scheduled evaluation finished. Stopping adapter until next cron start.');
        const adapterWithTerminate = this;
        if (typeof adapterWithTerminate.terminate === 'function') {
            adapterWithTerminate.terminate('Scheduled evaluation finished', 0);
            return;
        }
        setTimeout(() => process.exit(0), 250);
    }
    async onStateChange(id, state) {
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
            .map(source => source.stateId);
        if (sourceStateIds.includes(id)) {
            await this.evaluateHeatingMode(`state-change:${id}`);
        }
    }
    getConfig() {
        const native = this.config;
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
    getCalendarSources(native) {
        const additionalCalendars = Array.isArray(native.calendars)
            ? native.calendars.filter(source => source && (this.toStringSafe(source.id).trim() || this.toStringSafe(source.icsUrl).trim() || this.toStringSafe(source.stateId).trim()))
            : [];
        const id = this.toStringSafe(native.calendarId).trim();
        if (!id) {
            return additionalCalendars;
        }
        const sourceType = native.calendarSourceType === 'state' ? 'state' : 'ical';
        const primaryCalendar = {
            enabled: true,
            id,
            name: this.toStringSafe(native.calendarName).trim() || id,
            sourceType,
            stateId: this.toStringSafe(native.calendarStateId).trim(),
            icsUrl: this.toStringSafe(native.calendarIcsUrl).trim(),
        };
        return [primaryCalendar, ...additionalCalendars];
    }
    subscribeConfiguredSourceStates() {
        const stateIds = this.getConfig()
            .calendars
            .filter(source => source.enabled && source.sourceType === 'state' && source.stateId)
            .map(source => source.stateId);
        for (const stateId of new Set(stateIds)) {
            this.subscribeForeignStates(stateId);
            this.log.debug(`Subscribed to calendar source state ${stateId}`);
        }
    }
    scheduleEvaluation() {
        const intervalSeconds = Math.max(10, this.getConfig().pollInterval);
        this.evaluationTimer = setInterval(() => {
            void this.evaluateHeatingMode('timer');
        }, intervalSeconds * 1000);
    }
    async ensureRuntimeObjects() {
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
    async evaluateHeatingMode(trigger) {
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
            const eventsByCalendar = new Map();
            for (const calendar of calendars.values()) {
                if (!this.isCalendarUsed(calendar.id, rules)) {
                    continue;
                }
                const events = await this.loadCalendarEvents(calendar, config, now);
                eventsByCalendar.set(calendar.id, events);
                this.log.debug(`Loaded ${events.length} active event(s) from calendar ${(calendar.name || calendar.id)}`);
            }
            const match = this.findMatch(rules, eventsByCalendar);
            let modeToWrite;
            let activeRule = '';
            let matchedEvent = '';
            if (match) {
                modeToWrite = match.mode;
                activeRule = this.describeRule(match.rule);
                matchedEvent = this.describeEvent(match.event);
            }
            else if (config.setDefaultWhenNoMatch) {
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
        }
        catch (error) {
            const message = this.errorToString(error);
            this.log.error(`Evaluation failed: ${message}`);
            await this.setStateChangedAsync('result.lastError', { val: message, ack: true });
        }
    }
    normalizeCalendars(calendars) {
        const normalized = new Map();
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
    normalizeRules(rules) {
        return rules
            .filter(rule => rule.enabled !== false)
            .filter(rule => this.toStringSafe(rule.calendarId).trim() && this.toStringSafe(rule.pattern).trim())
            .sort((left, right) => this.toNumber(right.priority, 0) - this.toNumber(left.priority, 0));
    }
    isCalendarUsed(calendarId, rules) {
        return rules.some(rule => this.toStringSafe(rule.calendarId).trim() === calendarId);
    }
    async loadCalendarEvents(calendar, config, now) {
        if (calendar.sourceType === 'ical') {
            return this.loadIcalEvents(calendar, config, now);
        }
        return this.loadStateEvents(calendar, config, now);
    }
    async loadStateEvents(calendar, config, now) {
        const stateId = this.toStringSafe(calendar.stateId).trim();
        if (!stateId) {
            this.log.warn(`Calendar ${calendar.id} is configured as state source but no stateId was set`);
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
    async loadIcalEvents(calendar, config, now) {
        const url = this.toStringSafe(calendar.icsUrl).trim();
        if (!url) {
            this.log.warn(`Calendar ${calendar.id} is configured as iCal source but no URL was set`);
            return [];
        }
        const ical = require('node-ical');
        const parsedCalendar = await ical.async.fromURL(url);
        const windowStart = new Date(now.getTime() - config.postEndMinutes * 60000 - 60 * 60000);
        const windowEnd = new Date(now.getTime() + Math.max(config.preStartMinutes, config.pollInterval / 60, 60) * 60000 + 24 * 60 * 60000);
        const events = [];
        for (const value of Object.values(parsedCalendar)) {
            const record = value;
            if (record.type !== 'VEVENT') {
                continue;
            }
            events.push(...this.expandIcalEvent(record, calendar, windowStart, windowEnd));
        }
        return events.filter(event => this.isEventRelevantNow(event, config, now));
    }
    expandIcalEvent(record, calendar, windowStart, windowEnd) {
        const base = this.createEventFromObject(record, calendar);
        const rrule = record.rrule;
        if (!rrule || typeof rrule.between !== 'function' || !base.start || !base.end) {
            return [base];
        }
        const duration = base.end.getTime() - base.start.getTime();
        const occurrences = rrule.between(windowStart, windowEnd, true);
        const exDates = this.getIcalExceptionDates(record);
        const expanded = [];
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
        const recurrences = record.recurrences;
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
    getIcalExceptionDates(record) {
        const result = new Set();
        const exdate = record.exdate;
        if (!exdate || typeof exdate !== 'object') {
            return result;
        }
        for (const value of Object.values(exdate)) {
            const date = this.toDate(value);
            if (date) {
                result.add(this.dateKey(date));
            }
        }
        return result;
    }
    extractEventsFromUnknown(value, calendar) {
        if (Array.isArray(value)) {
            return value.map(item => this.createEventFromObject(item, calendar));
        }
        if (value && typeof value === 'object') {
            const objectValue = value;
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
                calendarId: calendar.id,
                calendarName: this.toStringSafe(calendar.name) || calendar.id,
                title: text,
                description: '',
                location: '',
                raw: text,
            },
        ];
    }
    createEventFromObject(value, calendar) {
        if (!value || typeof value !== 'object') {
            const text = this.stripHtml(this.toStringSafe(value));
            return {
                calendarId: calendar.id,
                calendarName: this.toStringSafe(calendar.name) || calendar.id,
                title: text,
                description: '',
                location: '',
                raw: text,
            };
        }
        const record = value;
        const title = this.firstString(record, ['summary', 'title', 'subject', 'name', 'event', 'text']);
        const description = this.firstString(record, ['description', 'desc', 'body', 'comment', 'message']);
        const location = this.firstString(record, ['location', 'place', 'where']);
        const start = this.firstDate(record, ['start', 'startDate', 'dateStart', 'begin', 'from', 'dtstart']);
        const end = this.firstDate(record, ['end', 'endDate', 'dateEnd', 'finish', 'to', 'dtend']);
        return {
            calendarId: calendar.id,
            calendarName: this.toStringSafe(calendar.name) || calendar.id,
            title: this.stripHtml(title),
            description: this.stripHtml(description),
            location: this.stripHtml(location),
            start,
            end,
            raw: this.safeJsonStringify(record),
        };
    }
    isEventRelevantNow(event, config, now) {
        const startWithBuffer = event.start ? new Date(event.start.getTime() - config.preStartMinutes * 60000) : undefined;
        const endWithBuffer = event.end ? new Date(event.end.getTime() + config.postEndMinutes * 60000) : undefined;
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
    findMatch(rules, eventsByCalendar) {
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
    eventMatchesRule(event, rule) {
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
                }
                catch (error) {
                    this.log.warn(`Invalid RegEx "${pattern}": ${this.errorToString(error)}`);
                    return false;
                }
            case 'contains':
            default:
                return text.toLocaleLowerCase().includes(pattern.toLocaleLowerCase());
        }
    }
    getEventText(event, field) {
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
    async writeHeatingMode(targetStateId, requestedValue, config, trigger) {
        const targetObject = await this.getForeignObjectAsync(targetStateId);
        if (!targetObject || targetObject.type !== 'state') {
            const message = `Target state ${targetStateId} does not exist or is not a state.`;
            this.log.warn(message);
            await this.setStateChangedAsync('result.lastWrite', { val: message, ack: true });
            return;
        }
        const convertedValue = this.convertToTargetType(requestedValue, targetObject.common);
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
        await this.setForeignStateAsync(targetStateId, { val: convertedValue, ack: config.writeAck });
        this.log.info(lastWriteText);
        await this.setStateChangedAsync('result.lastWrite', { val: lastWriteText, ack: true });
    }
    convertToTargetType(value, common) {
        const targetType = this.toStringSafe(common.type);
        const states = common.states;
        const original = String(value).trim();
        if (states && typeof states === 'object') {
            const stateMap = states;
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
    convertPrimitive(value, targetType) {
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
    parsePossibleJson(value) {
        if (typeof value !== 'string') {
            return value;
        }
        const trimmed = value.trim();
        if (!trimmed) {
            return '';
        }
        if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
            try {
                return JSON.parse(trimmed);
            }
            catch {
                return value;
            }
        }
        return value;
    }
    firstString(record, keys) {
        for (const key of keys) {
            const value = record[key];
            if (value !== undefined && value !== null && value !== '') {
                return this.toStringSafe(value);
            }
        }
        return '';
    }
    firstDate(record, keys) {
        for (const key of keys) {
            const date = this.toDate(record[key]);
            if (date) {
                return date;
            }
        }
        return undefined;
    }
    toDate(value) {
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
            const record = value;
            for (const key of ['dateTime', 'date', 'value']) {
                const date = this.toDate(record[key]);
                if (date) {
                    return date;
                }
            }
        }
        return undefined;
    }
    toNumber(value, fallback) {
        const number = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(number) ? number : fallback;
    }
    toStringSafe(value) {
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
    stripHtml(value) {
        return value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    }
    safeJsonStringify(value) {
        try {
            return JSON.stringify(value);
        }
        catch {
            return String(value);
        }
    }
    describeRule(rule) {
        return `${this.toStringSafe(rule.calendarId)}:${rule.field ?? 'all'} ${rule.compare ?? 'contains'} ${this.toStringSafe(rule.pattern)} => ${this.toStringSafe(rule.targetValue)}`;
    }
    describeEvent(event) {
        const start = event.start ? event.start.toISOString() : 'no-start';
        const end = event.end ? event.end.toISOString() : 'no-end';
        return `${event.calendarName}: ${event.title || event.description || event.location || 'event'} (${start} - ${end})`;
    }
    dateKey(date) {
        return date.toISOString().slice(0, 19);
    }
    errorToString(error) {
        if (error instanceof Error) {
            return error.message;
        }
        return String(error);
    }
}
if (require.main !== module) {
    module.exports = (options) => new Heizungsmodi(options ?? {});
}
else {
    void new Heizungsmodi();
}
//# sourceMappingURL=main.js.map