import { describe, expect, test } from "bun:test";

import {
    shouldAutoOpenJellyfinOnLaunch,
    shouldOpenJellyfinLibrary
} from "./launch";

describe("Jellyfin sidebar launch", () => {
    test("uses the current idle player instead of creating another window", () => {
        expect(shouldOpenJellyfinLibrary({
            windowReady: false,
            windowClosed: false,
            windowLoaded: false,
            mediaPath: ""
        })).toBe(true);
    });

    test("waits for an existing window or media load", () => {
        expect(shouldOpenJellyfinLibrary({
            windowReady: false,
            windowClosed: false,
            windowLoaded: true,
            mediaPath: ""
        })).toBe(false);
        expect(shouldOpenJellyfinLibrary({
            windowReady: false,
            windowClosed: false,
            windowLoaded: false,
            mediaPath: "https://example.test/video.mp4"
        })).toBe(false);
    });

    test("reuses a player whose previous window has closed", () => {
        expect(shouldOpenJellyfinLibrary({
            windowReady: false,
            windowClosed: true,
            windowLoaded: true,
            mediaPath: "https://example.test/previous-video.mp4"
        })).toBe(true);
    });

    test("auto-opens on launch only when enabled and the player is idle", () => {
        expect(shouldAutoOpenJellyfinOnLaunch({
            enabled: true,
            windowReady: false,
            windowClosed: false,
            windowLoaded: false,
            mediaPath: ""
        })).toBe(true);

        expect(shouldAutoOpenJellyfinOnLaunch({
            enabled: false,
            windowReady: false,
            windowClosed: false,
            windowLoaded: false,
            mediaPath: ""
        })).toBe(false);

        expect(shouldAutoOpenJellyfinOnLaunch({
            enabled: true,
            windowReady: false,
            windowClosed: false,
            windowLoaded: false,
            mediaPath: "/Users/example/movie.mkv"
        })).toBe(false);

        expect(shouldAutoOpenJellyfinOnLaunch({
            enabled: true,
            windowReady: false,
            windowClosed: false,
            windowLoaded: true,
            mediaPath: ""
        })).toBe(false);

        expect(shouldAutoOpenJellyfinOnLaunch({
            enabled: true,
            windowReady: false,
            windowClosed: true,
            windowLoaded: false,
            mediaPath: ""
        })).toBe(false);
    });
});
