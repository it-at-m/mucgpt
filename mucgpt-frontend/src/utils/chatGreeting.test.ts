import { describe, expect, it } from "vitest";

import { greetingTranslations, type GreetingCategory, type SupportedGreetingLocale } from "../i18n.greetings";
import {
    GREETING_STORAGE_KEY,
    getGreetingTranslationKey,
    getSeasonalEvent,
    getTimeOfDayBucket,
    getWeekdayCategory,
    getWeightedCategories,
    resolveSessionGreeting
} from "./chatGreeting";

function createMemoryStorage(): Storage {
    const store = new Map<string, string>();
    return {
        get length() {
            return store.size;
        },
        clear: () => store.clear(),
        getItem: key => store.get(key) ?? null,
        key: index => Array.from(store.keys())[index] ?? null,
        removeItem: key => {
            store.delete(key);
        },
        setItem: (key, value) => {
            store.set(key, value);
        }
    };
}

describe("chatGreeting", () => {
    it("maps hours to time-of-day buckets and allows gaps without a time bucket", () => {
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 6, 0))).toBe("morning");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 9, 59))).toBe("morning");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 10, 0))).toBeNull();
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 10, 59))).toBeNull();
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 11, 0))).toBe("midday");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 13, 59))).toBe("midday");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 14, 0))).toBe("afternoon");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 16, 59))).toBe("afternoon");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 17, 0))).toBe("evening");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 21, 59))).toBe("evening");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 22, 0))).toBe("night");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 0, 30))).toBe("night");
        expect(getTimeOfDayBucket(new Date(2026, 4, 10, 5, 59))).toBe("night");
    });

    it("detects Monday and Friday only as weekday categories", () => {
        // 2026-05-11 is Monday, 2026-05-15 is Friday
        expect(getWeekdayCategory(new Date(2026, 4, 11, 10, 0))).toBe("monday");
        expect(getWeekdayCategory(new Date(2026, 4, 12, 10, 0))).toBeNull();
        expect(getWeekdayCategory(new Date(2026, 4, 13, 10, 0))).toBeNull();
        expect(getWeekdayCategory(new Date(2026, 4, 14, 10, 0))).toBeNull();
        expect(getWeekdayCategory(new Date(2026, 4, 15, 10, 0))).toBe("friday");
        expect(getWeekdayCategory(new Date(2026, 4, 16, 10, 0))).toBeNull();
    });

    it("detects seasonal events for Christmas, New Year's Eve, and New Year", () => {
        expect(getSeasonalEvent(new Date(2026, 11, 14))).toBeNull();
        expect(getSeasonalEvent(new Date(2026, 11, 15))).toBe("event_christmas");
        expect(getSeasonalEvent(new Date(2026, 11, 24))).toBe("event_christmas");
        expect(getSeasonalEvent(new Date(2026, 11, 26))).toBe("event_christmas");
        expect(getSeasonalEvent(new Date(2026, 11, 27))).toBe("event_new_years_eve");
        expect(getSeasonalEvent(new Date(2026, 11, 31))).toBe("event_new_years_eve");
        expect(getSeasonalEvent(new Date(2026, 0, 1))).toBe("event_new_year");
        expect(getSeasonalEvent(new Date(2026, 0, 7))).toBe("event_new_year");
        expect(getSeasonalEvent(new Date(2026, 0, 8))).toBeNull();
    });

    it("omits time-of-day from candidates when no time bucket matches", () => {
        const categories = getWeightedCategories(new Date(2026, 4, 12, 10, 30)).map(c => c.category);
        expect(categories).toEqual(["general"]);
    });

    it("includes seasonal event in weighted candidates when active", () => {
        const categories = getWeightedCategories(new Date(2026, 11, 21, 15, 0)).map(c => c.category);
        expect(categories).toContain("event_christmas");
        expect(categories).toContain("afternoon");
        expect(categories).toContain("monday");
        expect(categories).toContain("general");
    });

    it("keeps the same greeting within one context and picks again once the context changes", () => {
        const storage = createMemoryStorage();
        const morning = new Date(2026, 4, 12, 9, 0);

        const first = resolveSessionGreeting(morning, storage, () => 0.1);
        const laterInSameBucket = resolveSessionGreeting(new Date(2026, 4, 12, 9, 45), storage, () => 0.9);
        expect(laterInSameBucket).toEqual(first);

        const midday = resolveSessionGreeting(new Date(2026, 4, 12, 12, 0), storage, () => 0.9);
        expect(midday).not.toEqual(first);
        expect(JSON.parse(storage.getItem(GREETING_STORAGE_KEY) ?? "{}").contextKey).toContain("midday");
    });

    it("has matching translation keys and counts across all supported locales", () => {
        const locales: SupportedGreetingLocale[] = ["DE", "EN", "BA", "FR", "UK"];
        const categories = Object.keys(greetingTranslations.DE) as GreetingCategory[];

        for (const category of categories) {
            const expectedCount = greetingTranslations.DE[category].named.length;
            expect(expectedCount).toBeGreaterThan(0);

            for (const locale of locales) {
                const variantSet = greetingTranslations[locale][category];
                expect(variantSet.named.length).toBe(expectedCount);
                expect(variantSet.nameless.length).toBe(expectedCount);
                for (let i = 0; i < expectedCount; i++) {
                    expect(variantSet.named[i].includes("{{user}}")).toBe(greetingTranslations.DE[category].named[i].includes("{{user}}"));
                }
                for (const text of variantSet.nameless) {
                    expect(text).not.toContain("{{user}}");
                }
            }
        }
    });

    it("builds translation keys for the named and nameless variants", () => {
        const selection = { category: "event_christmas" as const, index: 0 };
        expect(getGreetingTranslationKey(selection, true)).toBe("greetings.event_christmas.named.0");
        expect(getGreetingTranslationKey(selection, false)).toBe("greetings.event_christmas.nameless.0");
    });
});
