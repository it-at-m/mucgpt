import { greetingTranslations, type GreetingCategory, type SeasonalEventCategory, type TimeOfDayCategory, type WeekdayCategory } from "../i18n.greetings";

export interface GreetingSelection {
    category: GreetingCategory;
    index: number;
}

interface StoredGreetingState extends GreetingSelection {
    contextKey: string;
}

export const GREETING_STORAGE_KEY = "mucgpt_chat_greeting_v1";

const JANUARY = 0;
const DECEMBER = 11;

export function getTimeOfDayBucket(date: Date): TimeOfDayCategory | null {
    const hour = date.getHours();
    if (hour >= 6 && hour < 10) return "morning";
    if (hour >= 11 && hour < 14) return "midday";
    if (hour >= 14 && hour < 17) return "afternoon";
    if (hour >= 17 && hour < 22) return "evening";
    if (hour >= 22 || hour < 6) return "night";
    return null;
}

export function getWeekdayCategory(date: Date): WeekdayCategory | null {
    const day = date.getDay();
    if (day === 1) return "monday";
    if (day === 5) return "friday";
    return null;
}

export function getSeasonalEvent(date: Date): SeasonalEventCategory | null {
    const month = date.getMonth();
    const day = date.getDate();

    if (month === DECEMBER && day >= 15 && day <= 26) {
        return "event_christmas";
    }
    if (month === DECEMBER && day >= 27) {
        return "event_new_years_eve";
    }
    if (month === JANUARY && day <= 7) {
        return "event_new_year";
    }

    return null;
}

interface WeightedCategory {
    category: GreetingCategory;
    weight: number;
}

export function getWeightedCategories(date: Date): WeightedCategory[] {
    const timeOfDay = getTimeOfDayBucket(date);
    const weekday = getWeekdayCategory(date);
    const event = getSeasonalEvent(date);

    const candidates: WeightedCategory[] = [];
    if (event) {
        candidates.push({ category: event, weight: 45 });
        if (timeOfDay) {
            candidates.push({ category: timeOfDay, weight: 30 });
        }
        if (weekday) {
            candidates.push({ category: weekday, weight: 10 });
        }
        candidates.push({ category: "general", weight: 15 });
    } else {
        if (timeOfDay) {
            candidates.push({ category: timeOfDay, weight: 45 });
        }
        if (weekday) {
            candidates.push({ category: weekday, weight: 20 });
        }
        candidates.push({ category: "general", weight: 35 });
    }
    return candidates;
}

function getCategoryCount(category: GreetingCategory): number {
    return greetingTranslations.DE[category].named.length;
}

function isStoredGreetingState(value: Partial<StoredGreetingState>): value is StoredGreetingState {
    const { category, index, contextKey } = value;
    if (typeof contextKey !== "string" || typeof category !== "string" || typeof index !== "number" || !Number.isInteger(index)) {
        return false;
    }
    const entry = greetingTranslations.DE[category];
    return Boolean(entry) && index >= 0 && index < entry.named.length;
}

function buildContextKey(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    const bucket = getTimeOfDayBucket(date) ?? "none";
    const event = getSeasonalEvent(date) ?? "none";
    return `${y}-${m}-${d}|${bucket}|${event}`;
}

function pickGreetingSelection(date: Date, random: () => number): GreetingSelection {
    const weightedCategories = getWeightedCategories(date);
    const entries: Array<GreetingSelection & { weight: number }> = [];

    for (const { category, weight } of weightedCategories) {
        const count = getCategoryCount(category);
        const perItemWeight = weight / count;
        for (let index = 0; index < count; index++) {
            entries.push({ category, index, weight: perItemWeight });
        }
    }

    const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
    let threshold = random() * totalWeight;
    for (const entry of entries) {
        threshold -= entry.weight;
        if (threshold < 0) {
            return { category: entry.category, index: entry.index };
        }
    }

    // Floating-point rounding can leave a tiny remainder after the last entry.
    const last = entries[entries.length - 1];
    return { category: last.category, index: last.index };
}

function getDefaultStorage(): Storage | null {
    try {
        return sessionStorage;
    } catch {
        return null;
    }
}

function readStoredGreeting(storage: Storage | null): StoredGreetingState | null {
    try {
        const parsed = JSON.parse(storage?.getItem(GREETING_STORAGE_KEY) ?? "null") as Partial<StoredGreetingState> | null;
        return parsed && isStoredGreetingState(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function writeStoredGreeting(storage: Storage | null, state: StoredGreetingState): void {
    try {
        storage?.setItem(GREETING_STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Without storage (privacy mode, quota, disabled) the greeting is simply picked again for each new chat.
    }
}

/**
 * Resolves a greeting that stays stable within the current session as long as the
 * date, time-of-day bucket, and seasonal event remain unchanged, so switching
 * between chats does not reshuffle it.
 */
export function resolveSessionGreeting(
    date: Date = new Date(),
    storage: Storage | null = getDefaultStorage(),
    random: () => number = Math.random
): GreetingSelection {
    const contextKey = buildContextKey(date);
    const stored = readStoredGreeting(storage);

    if (stored && stored.contextKey === contextKey) {
        return { category: stored.category, index: stored.index };
    }

    const next = pickGreetingSelection(date, random);
    writeStoredGreeting(storage, { ...next, contextKey });
    return next;
}

export function getGreetingTranslationKey(selection: GreetingSelection, hasUsername: boolean): string {
    const variant = hasUsername ? "named" : "nameless";
    return `greetings.${selection.category}.${variant}.${selection.index}`;
}
