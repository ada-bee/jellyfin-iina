export interface SidebarLaunchState {
    windowReady: boolean;
    windowClosed: boolean;
    windowLoaded: boolean;
    mediaPath: string;
}

export interface AutoOpenOnLaunchState extends SidebarLaunchState {
    enabled: boolean;
}

export function shouldOpenJellyfinLibrary(state: SidebarLaunchState): boolean {
    return !state.windowReady
        && (state.windowClosed || (!state.windowLoaded && !state.mediaPath));
}

export function shouldAutoOpenJellyfinOnLaunch(state: AutoOpenOnLaunchState): boolean {
    return state.enabled
        && !state.windowReady
        && !state.windowClosed
        && !state.windowLoaded
        && !state.mediaPath;
}
