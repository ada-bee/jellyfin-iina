(() => {
  // src/jellyfin/messages.ts
  var MESSAGE_NAMES = {
    AuthUpdated: "authUpdated",
    AuthCleared: "authCleared",
    CredentialRequest: "credentialRequest",
    CredentialResponse: "credentialResponse",
    PlayItem: "playItem",
    QueueItem: "queueItem",
    BackdropContext: "backdropContext",
    SidebarVisibilityChanged: "sidebarVisibilityChanged",
    RefreshSidebar: "refreshSidebar",
    SidebarPreferences: "sidebarPreferences",
    OverlayBackdrops: "overlayBackdrops",
    OverlaySkipButton: "overlaySkipButton",
    SkipSegment: "skipSegment"
  };

  // src/overlay/eligibility.ts
  var JELLYFIN_SIDEBAR_NAME = "plugin:xyz.brbc.jellyfin";
  function isJellyfinSidebarOpen(reportedSidebar, trackedOpen) {
    if (reportedSidebar === null || reportedSidebar === undefined) {
      return trackedOpen;
    }
    return reportedSidebar === JELLYFIN_SIDEBAR_NAME;
  }
  function isJellyfinLibraryHost(mediaPath, libraryHostUrl) {
    const actualPath = normalizeFilePath(mediaPath);
    const expectedPath = normalizeFilePath(libraryHostUrl);
    if (!actualPath || !expectedPath) {
      return false;
    }
    return actualPath === expectedPath;
  }
  function resolveBackdropMode(state) {
    if (!state.jellyfinSidebarOpen || !state.previewsEnabled) {
      return "hidden";
    }
    if (isJellyfinLibraryHost(state.mediaPath, state.libraryHostUrl)) {
      return "browse";
    }
    if (state.jellyfinPlaybackActive && state.playbackPaused) {
      return "paused";
    }
    return "hidden";
  }
  function normalizeFilePath(path) {
    const withoutScheme = path.trim().replace(/^file:\/\//, "");
    try {
      return decodeURIComponent(withoutScheme);
    } catch {
      return withoutScheme;
    }
  }

  // src/shared/constants.ts
  var CLIENT_NAME = "IINA Jellyfin Plugin";
  var DEVICE_NAME = "IINA";
  var TICKS_PER_SECOND = 1e7;
  var TICKS_PER_MINUTE = TICKS_PER_SECOND * 60;
  var DEBUG_LOGS = false;
  // Info.json
  var Info_default = {
    name: "Jellyfin",
    identifier: "xyz.brbc.jellyfin",
    version: "3.0.0",
    ghRepo: "ada-bee/jellyfin-iina",
    ghVersion: 9,
    description: "Browse and play media from your Jellyfin server",
    author: {
      name: "ada-bee"
    },
    entry: "dist/main.js",
    globalEntry: "dist/global.js",
    sidebarTab: {
      name: "Jellyfin"
    },
    preferencesPage: "ui/preferences.html",
    preferenceDefaults: {
      skipSegmentsEnabled: true,
      autoplayNextEpisodeEnabled: true,
      backdropPreviewsEnabled: true,
      preferEpisodeImagesInNextUp: false,
      openOnLaunchEnabled: false
    },
    permissions: [
      "network-request",
      "show-alert",
      "file-system",
      "video-overlay"
    ],
    allowedDomains: ["*"]
  };

  // src/jellyfin/version.ts
  var CLIENT_VERSION = Info_default.version;
  // src/adapters/iina/constants.ts
  var SHOW_SIDEBAR_DELAY_MS = 300;
  var OPEN_ON_LAUNCH_DELAY_MS = 250;
  var JELLYFIN_LIBRARY_TITLE = "Jellyfin";
  var JELLYFIN_LIBRARY_HOST_URL = "av://lavfi:color@jellyfin=c=0x202020,fps=1,scale=s=1920x1080,setsar=1";
  var RESUME_SEEK_DELAY_MS = 1000;
  var PROGRESS_REPORT_INTERVAL_MS = 1e4;
  var PLAYBACK_TICK_INTERVAL_MS = 1000;
  var EOF_WATCH_THRESHOLD_SECONDS = 0.5;
  var SKIP_SEGMENT_POLL_INTERVAL_MS = 500;
  var SKIP_SEGMENT_PREF_KEY = "skipSegmentsEnabled";
  var AUTOPLAY_NEXT_PREF_KEY = "autoplayNextEpisodeEnabled";
  var BACKDROP_PREVIEWS_PREF_KEY = "backdropPreviewsEnabled";
  var PREFER_EPISODE_IMAGES_IN_NEXT_UP_PREF_KEY = "preferEpisodeImagesInNextUp";
  var OPEN_ON_LAUNCH_PREF_KEY = "openOnLaunchEnabled";

  // src/adapters/iina/clock.ts
  class IinaClock {
    setInterval(callback, intervalMs) {
      return setInterval(callback, intervalMs);
    }
    clearInterval(handle) {
      clearInterval(handle);
    }
    setTimeout(callback, delayMs) {
      return setTimeout(callback, delayMs);
    }
    clearTimeout(handle) {
      clearTimeout(handle);
    }
  }

  // src/playback/tracks.ts
  function resolveJellyfinTrackSelection(trackList, externalSubtitles, fallback) {
    if (!trackList || trackList.length === 0) {
      return fallback;
    }
    const audioTrack = findPrimarySelectedTrack(trackList, "audio");
    const subtitleTrack = findPrimarySelectedTrack(trackList, "sub");
    return {
      audioStreamIndex: getInternalStreamIndex(audioTrack),
      subtitleStreamIndex: getSubtitleStreamIndex(subtitleTrack, externalSubtitles)
    };
  }
  function resolveMpvTrackIds(trackList, externalSubtitles, selection) {
    return {
      audioTrackId: findMpvTrackId(trackList, "audio", selection.audioStreamIndex, externalSubtitles),
      subtitleTrackId: findMpvTrackId(trackList, "sub", selection.subtitleStreamIndex, externalSubtitles)
    };
  }
  function findMpvTrackId(trackList, type, streamIndex, externalSubtitles) {
    if (streamIndex === undefined) {
      return;
    }
    if (streamIndex === null || streamIndex < 0) {
      return null;
    }
    const externalTrack = externalSubtitles.find((track) => track.index === streamIndex);
    const track = trackList.find((candidate) => candidate.type === type && (externalTrack ? matchesExternalTrack(candidate, externalTrack) : !candidate.external && candidate["ff-index"] === streamIndex));
    return typeof track?.id === "number" ? track.id : undefined;
  }
  function findPrimarySelectedTrack(trackList, type) {
    return trackList.find((track) => track.type === type && track.selected === true && (track["main-selection"] === undefined || track["main-selection"] === 0)) || null;
  }
  function getInternalStreamIndex(track) {
    return track && typeof track["ff-index"] === "number" ? track["ff-index"] : null;
  }
  function getSubtitleStreamIndex(track, externalSubtitles) {
    if (!track) {
      return null;
    }
    if (!track.external) {
      return getInternalStreamIndex(track);
    }
    return externalSubtitles.find((subtitle) => matchesExternalTrack(track, subtitle))?.index ?? null;
  }
  function matchesExternalTrack(track, subtitle) {
    const filename = track["external-filename"];
    return Boolean(track.external && filename && (filename === subtitle.localPath || filename === subtitle.url));
  }

  // src/playback/title.ts
  function sanitizeMediaTitle(title) {
    return String(title).replace(/[\n\r,=]/g, " ");
  }

  // src/jellyfin/auth.ts
  function buildMediaBrowserAuthorizationHeader(options) {
    const parts = [
      `Client="${escapeHeaderValue(options.clientName)}"`,
      `Device="${escapeHeaderValue(options.deviceName)}"`,
      `DeviceId="${escapeHeaderValue(options.deviceId)}"`,
      `Version="${escapeHeaderValue(options.version)}"`
    ];
    if (options.token) {
      parts.push(`Token="${escapeHeaderValue(options.token)}"`);
    }
    return `MediaBrowser ${parts.join(", ")}`;
  }
  function escapeHeaderValue(value) {
    if (/[\r\n]/.test(value)) {
      throw new Error("Invalid Jellyfin authentication header.");
    }
    return encodeURIComponent(value);
  }

  // src/jellyfin/url.ts
  function isHttpsUrl(url) {
    return parseHttpsUrl(url) !== null;
  }
  function normalizeServerUrl(url) {
    return url.trim().replace(/\/+$/, "");
  }
  function resolveDeliveryUrl(serverUrl, deliveryUrl) {
    const server = parseServerUrl(serverUrl);
    if (!server || hasUnsafeCharacters(deliveryUrl)) {
      return "";
    }
    const delivery = deliveryUrl.trim();
    if (!delivery || delivery.startsWith("//")) {
      return "";
    }
    if (/^[a-z][a-z\d+.-]*:/i.test(delivery)) {
      return serializeDeliveryUrl(parseHttpsUrl(delivery));
    }
    const path = `/${delivery.replace(/^\//, "")}`;
    const prefix = isWithinBasePath(path.split(/[?#]/, 1)[0], server.path) ? "" : server.path;
    return serializeDeliveryUrl(parseHttpsUrl(`${server.origin}${prefix}${path}`));
  }
  function isSameServerUrl(serverUrl, url) {
    const server = parseServerUrl(serverUrl);
    const candidate = parseHttpsUrl(url);
    return server !== null && candidate !== null && server.origin === candidate.origin && isWithinBasePath(candidate.path, server.path);
  }
  function parseServerUrl(url) {
    const parsed = parseHttpsUrl(normalizeServerUrl(url));
    if (!parsed || parsed.hasSuffix || hasUnsafeCharacters(url)) {
      return null;
    }
    return { ...parsed, path: parsed.path.replace(/\/+$/, "") };
  }
  function parseHttpsUrl(url) {
    if (hasUnsafeCharacters(url)) {
      return null;
    }
    const match = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(url.trim());
    if (!match) {
      return null;
    }
    const authority = normalizeAuthority(match[1]);
    const path = match[2] || "/";
    if (!authority || !hasSafePath(path)) {
      return null;
    }
    return {
      origin: `https://${authority}`,
      path,
      query: (match[3] || "").slice(1),
      hasSuffix: Boolean(match[3] || match[4])
    };
  }
  function normalizeAuthority(authority) {
    const match = /^(\[[\da-f:.]+\]|[a-z\d._-]+)(?::(\d+))?$/i.exec(authority);
    if (!match) {
      return "";
    }
    const port = match[2] === undefined ? 443 : Number(match[2]);
    if (!Number.isInteger(port) || port > 65535) {
      return "";
    }
    return match[1].toLowerCase() + (port === 443 ? "" : `:${port}`);
  }
  function hasUnsafeCharacters(value) {
    return /[\u0000-\u001f\u007f\\]/.test(value);
  }
  function hasSafePath(path) {
    if (!path.startsWith("/") || /[\u0000-\u0020\u007f\\]/.test(path) || /%(?:2f|5c|3f|23)/i.test(path)) {
      return false;
    }
    try {
      const decoded = decodeURIComponent(path);
      return !hasUnsafeCharacters(decoded) && !/(?:^|\/)\.{1,2}(?:[\/;]|$)/.test(decoded) && !/%[\da-f]{2}/i.test(decoded);
    } catch (_) {
      return false;
    }
  }
  function isWithinBasePath(path, basePath) {
    return !basePath || path === basePath || path.startsWith(`${basePath}/`);
  }
  function serializeDeliveryUrl(url) {
    if (!url) {
      return "";
    }
    const query = url.query.split("&").filter(keepQueryParameter).join("&");
    return `${url.origin}${url.path}${query ? `?${query}` : ""}`;
  }
  function keepQueryParameter(parameter) {
    try {
      const name = decodeURIComponent(parameter.split("=", 1)[0]).toLowerCase();
      return !["api_key", "apikey", "access_token", "x-emby-token"].includes(name);
    } catch (_) {
      return false;
    }
  }

  // src/adapters/iina/mediaAuthentication.ts
  function mediaRequestHeaders(playback, url) {
    if (!isSameServerUrl(playback.serverUrl, url)) {
      return {};
    }
    return {
      Authorization: buildMediaBrowserAuthorizationHeader({
        clientName: CLIENT_NAME,
        deviceName: DEVICE_NAME,
        deviceId: playback.deviceId,
        version: CLIENT_VERSION,
        token: playback.accessToken
      })
    };
  }
  function escapeMpvOption(value) {
    let bytes = 0;
    for (const character of value) {
      const code = character.codePointAt(0) || 0;
      bytes += utf8Length(code);
    }
    return `%${bytes}%${value}`;
  }
  function utf8Length(code) {
    if (code <= 127)
      return 1;
    if (code <= 2047)
      return 2;
    return code <= 65535 ? 3 : 4;
  }
  function escapeMpvListItem(value) {
    return value.replace(/,/g, "\\,");
  }

  // src/adapters/iina/externalSubtitles.ts
  class IinaExternalSubtitles {
    logger;
    generation = 0;
    loadState = null;
    files = new Set;
    instanceId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    constructor(logger) {
      this.logger = logger;
    }
    load(playback) {
      this.clear();
      const state = {
        generation: this.generation,
        playback,
        mediaPath: iina.mpv.getString("path") || "",
        initialSid: currentSubtitleId(),
        selectedIndex: playback.subtitleStreamIndex,
        pending: new Set(playback.externalSubtitles.map((track) => track.index)),
        tracks: playback.externalSubtitles.map((track) => ({ ...track, localPath: undefined }))
      };
      this.loadState = state;
      for (const track of state.tracks) {
        this.downloadTrack(state, track);
      }
    }
    clear() {
      this.generation += 1;
      this.loadState = null;
      for (const path of this.files) {
        this.removeFile(path);
      }
      this.files.clear();
    }
    tracks(playback) {
      return this.loadState?.playback === playback ? this.loadState.tracks : playback.externalSubtitles;
    }
    pendingSelection(playback) {
      const state = this.loadState;
      if (state?.playback !== playback || typeof state.selectedIndex !== "number") {
        return;
      }
      return state.pending.has(state.selectedIndex) && this.selectionUnchanged(state) ? state.selectedIndex : undefined;
    }
    async downloadTrack(state, track) {
      const path = this.temporaryPath(state, track);
      try {
        await iina.http.download(track.url, path, {
          method: "GET",
          headers: mediaRequestHeaders(state.playback, track.url),
          params: {},
          data: {}
        });
        if (!this.isCurrent(state)) {
          this.removeFile(path);
          return;
        }
        this.files.add(path);
        this.addTrack(state, track, path);
      } catch {
        this.removeFile(path);
        if (this.isCurrent(state)) {
          this.logger.error(`Jellyfin: Failed to load subtitle track ${track.index}.`);
        }
      } finally {
        state.pending.delete(track.index);
      }
    }
    addTrack(state, track, path) {
      const localPath = iina.utils.resolvePath(path);
      if (!localPath || !iina.file.exists(path)) {
        throw new Error("Subtitle download did not create a local file.");
      }
      const select = track.index === state.selectedIndex && this.selectionUnchanged(state);
      const previousSid = currentSubtitleId();
      track.localPath = localPath;
      iina.mpv.command("sub-add", [
        localPath,
        select ? "select" : "auto",
        track.title,
        track.language
      ]);
      if (!select) {
        iina.mpv.set("sid", previousSid);
      }
      const tracks = iina.mpv.getNative("track-list");
      if (!tracks?.some((candidate) => candidate["external-filename"] === localPath)) {
        track.localPath = undefined;
        throw new Error("The player could not read the subtitle file.");
      }
    }
    isCurrent(state) {
      return state.generation === this.generation && iina.mpv.getString("path") === state.mediaPath;
    }
    selectionUnchanged(state) {
      return currentSubtitleId() === state.initialSid;
    }
    temporaryPath(state, track) {
      const match = track.url.match(/\.([a-z0-9]+)(?:[?#]|$)/i);
      const format = match?.[1]?.toLowerCase() || "srt";
      const extension = format === "pgssub" ? "sup" : format;
      return `@tmp/jellyfin-${this.instanceId}-${state.generation}-${track.index}.${extension}`;
    }
    removeFile(path) {
      this.files.delete(path);
      try {
        if (iina.file.exists(path))
          iina.file.delete(path);
      } catch {
        this.logger.error("Jellyfin: Failed to remove a temporary subtitle file.");
      }
    }
  }
  function currentSubtitleId() {
    return iina.mpv.getString("sid") || "no";
  }

  // src/adapters/iina/player.ts
  class IinaPlayer {
    logger;
    subtitles;
    constructor(logger) {
      this.logger = logger;
      this.subtitles = new IinaExternalSubtitles(logger);
    }
    getPath() {
      return iina.mpv.getString("path") || "";
    }
    getPositionSeconds() {
      return iina.mpv.getNumber("time-pos") || 0;
    }
    getDurationSeconds() {
      return iina.mpv.getNumber("duration") || 0;
    }
    isPaused() {
      return iina.mpv.getFlag("pause");
    }
    isEofReached() {
      return iina.mpv.getFlag("eof-reached");
    }
    pause() {
      iina.core.pause();
    }
    getPlaylist() {
      const playlist = iina.mpv.getNative("playlist");
      return Array.isArray(playlist) ? playlist : [];
    }
    getTrackSelection(playback) {
      const trackList = iina.mpv.getNative("track-list");
      const selection = resolveJellyfinTrackSelection(Array.isArray(trackList) ? trackList : null, this.subtitles.tracks(playback), {
        audioStreamIndex: playback.audioStreamIndex ?? null,
        subtitleStreamIndex: playback.subtitleStreamIndex ?? null
      });
      return {
        ...selection,
        subtitleStreamIndex: this.subtitles.pendingSelection(playback) ?? selection.subtitleStreamIndex
      };
    }
    loadReplacement(handoff, title) {
      iina.mpv.command("loadfile", buildLoadArguments(handoff, "replace", title));
    }
    loadNext(handoff, title) {
      iina.mpv.command("loadfile", buildLoadArguments(handoff, "insert-next", title));
    }
    loadAppend(handoff, title) {
      iina.mpv.command("loadfile", buildLoadArguments(handoff, "append", title));
    }
    removePlaylistEntry(index) {
      iina.mpv.command("playlist-remove", [String(index)]);
    }
    setWindowTitle(title) {
      if (!title) {
        return;
      }
      const safeTitle = sanitizeMediaTitle(title);
      const mpvWithSetString = iina.mpv;
      if (typeof mpvWithSetString.setString === "function") {
        mpvWithSetString.setString("force-media-title", safeTitle);
      } else {
        iina.mpv.set("force-media-title", safeTitle);
      }
      this.logger.debug("Jellyfin: Set window title to", safeTitle);
    }
    seek(seconds) {
      iina.mpv.set("time-pos", seconds);
    }
    loadExternalSubtitles(playback) {
      this.subtitles.load(playback);
    }
    clearExternalSubtitles() {
      this.subtitles.clear();
    }
    applyTrackSelection(playback) {
      const trackList = iina.mpv.getNative("track-list");
      const trackIds = resolveMpvTrackIds(Array.isArray(trackList) ? trackList : [], this.subtitles.tracks(playback), playback);
      applyMpvTrackId("aid", trackIds.audioTrackId);
      applyMpvTrackId("sid", trackIds.subtitleTrackId);
    }
    open(url) {
      iina.core.open(url);
    }
  }
  function applyMpvTrackId(property, trackId) {
    if (trackId !== undefined) {
      iina.mpv.set(property, trackId === null ? "no" : trackId);
    }
  }
  function buildLoadArguments(handoff, mode, title) {
    if (!isSameServerUrl(handoff.serverUrl, handoff.url)) {
      throw new Error("Jellyfin playback must use the configured HTTPS server.");
    }
    const headers = mediaRequestHeaders(handoff, handoff.url);
    const headerList = Object.entries(headers).map(([key, value]) => escapeMpvListItem(`${key}: ${value}`)).join(",");
    const options = [`http-header-fields=${escapeMpvOption(headerList)}`];
    if (title)
      options.push(`force-media-title=${escapeMpvOption(sanitizeMediaTitle(title))}`);
    return [handoff.url, mode, "-1", options.join(",")];
  }

  // src/adapters/iina/preferences.ts
  class IinaPlaybackPreferences {
    autoplayKey;
    skipSegmentsKey;
    constructor(autoplayKey, skipSegmentsKey) {
      this.autoplayKey = autoplayKey;
      this.skipSegmentsKey = skipSegmentsKey;
    }
    autoplayNextEpisodeEnabled() {
      return preferenceEnabledByDefault(this.autoplayKey);
    }
    skipSegmentsEnabled() {
      return preferenceEnabledByDefault(this.skipSegmentsKey);
    }
  }
  function preferenceEnabledByDefault(key) {
    const value = iina.preferences.get(key);
    return value === undefined || value === null ? true : Boolean(value);
  }

  // src/playback/segments.ts
  function normalizeSegments(segments, runtimeTicks, fallbackDurationSeconds) {
    const runtimeSeconds = runtimeTicks > 0 ? runtimeTicks / TICKS_PER_SECOND : 0;
    const resolvedRuntime = runtimeSeconds || Math.max(0, fallbackDurationSeconds);
    return segments.flatMap((segment) => {
      const type = segment.Type === "Intro" || segment.Type === "Outro" ? segment.Type : null;
      if (!type) {
        return [];
      }
      let startSeconds = typeof segment.StartTicks === "number" ? segment.StartTicks / TICKS_PER_SECOND : null;
      let endSeconds = typeof segment.EndTicks === "number" ? segment.EndTicks / TICKS_PER_SECOND : null;
      if (type === "Intro" && startSeconds === null && endSeconds !== null) {
        startSeconds = 0;
      }
      if (type === "Outro" && endSeconds === null && resolvedRuntime > 0) {
        endSeconds = resolvedRuntime;
      }
      return [{ type, startSeconds, endSeconds }];
    });
  }
  function getActiveSegment(positionSeconds, segments) {
    const activeSegments = segments.filter((segment) => segment.startSeconds !== null && segment.endSeconds !== null && positionSeconds >= segment.startSeconds && positionSeconds < segment.endSeconds);
    return activeSegments.find((segment) => segment.type === "Intro") || activeSegments[0] || null;
  }
  function shouldShowSkipOverlay(segment) {
    return Boolean(segment && segment.startSeconds !== null && segment.endSeconds !== null && segment.endSeconds > segment.startSeconds);
  }

  // src/playback/controller.ts
  class PlaybackController {
    dependencies;
    model = {
      active: null,
      handoffs: new Map,
      requestedUrl: "",
      loadingUrl: "",
      resumeTimer: null,
      playbackTimer: null,
      playbackTickCount: 0,
      segmentTimer: null,
      skipEnabled: true,
      skipVisible: false,
      skipLabel: "",
      activeSkipSegment: null
    };
    constructor(dependencies) {
      this.dependencies = dependencies;
      dependencies.view.setSkipHandler(() => this.skipActiveSegment());
    }
    play(request) {
      const handoff = this.validateRequest(request);
      if (!handoff) {
        return;
      }
      this.registerPendingHandoff(request, true);
      this.model.requestedUrl = handoff.url;
      this.model.loadingUrl = "";
      this.dependencies.logger.debug("Jellyfin: Playing requested stream");
      this.stopActivePlayback("replacement requested");
      this.dependencies.player.clearExternalSubtitles();
      try {
        this.dependencies.player.loadReplacement(handoff, request.title || "");
        this.dependencies.view.hideSidebar();
      } catch (error) {
        this.logFailure("load playback", error);
        this.clearPlaybackState("playback command failed");
        this.handleNoNextEpisode("playback command failed");
      }
    }
    queue(request) {
      const handoff = this.validateRequest(request);
      if (!handoff) {
        return;
      }
      this.registerPendingHandoff(request, false);
      this.dependencies.player.loadAppend(handoff, request.title || "");
      this.dependencies.logger.debug("Jellyfin: Queued requested stream");
    }
    openLibrary() {
      try {
        this.dependencies.player.setWindowTitle(this.dependencies.config.libraryTitle);
        this.dependencies.player.open(this.dependencies.config.libraryHostUrl);
        return true;
      } catch (error) {
        this.logFailure("open library", error);
        return false;
      }
    }
    onStartFile(path = this.dependencies.player.getPath()) {
      this.dependencies.player.clearExternalSubtitles();
      this.model.loadingUrl = this.model.handoffs.has(path) ? path : "";
      this.prunePendingHandoffs();
    }
    onFileLoaded() {
      const path = this.dependencies.player.getPath();
      if (!path) {
        return;
      }
      this.model.loadingUrl = "";
      if (this.model.requestedUrl === path) {
        this.model.requestedUrl = "";
      }
      if (this.dependencies.config.isLibraryHost(path)) {
        this.dependencies.logger.debug("Jellyfin: Library host loaded, showing sidebar");
        this.dependencies.player.setWindowTitle(this.dependencies.config.libraryTitle);
        this.clearPlaybackState("library host loaded");
        this.pauseLibraryHost();
        this.dependencies.view.showSidebar();
        this.dependencies.view.refreshSidebar();
        return;
      }
      const pending = this.takeHandoff(path);
      if (!pending) {
        this.stopActivePlayback("non-Jellyfin file loaded");
        this.prunePendingHandoffs();
        return;
      }
      try {
        const playback = buildPlaybackSession(pending.handoff);
        if (!isHttpsUrl(playback.serverUrl)) {
          this.dependencies.logger.error("Jellyfin: Skipping HTTP playback reporting");
          this.clearPlaybackState("invalid Jellyfin server URL");
          return;
        }
        this.startPlaybackSession(playback, pending);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.dependencies.logger.debug("Jellyfin: Playback setup error:", message);
        this.clearPlaybackState("invalid Jellyfin handoff");
      }
    }
    onEndFile() {
      const active = this.model.active;
      const loadingUrl = this.model.loadingUrl;
      this.model.loadingUrl = "";
      if (!active) {
        this.handleLoadFailure(loadingUrl);
        return;
      }
      this.dependencies.logger.debug("Jellyfin: Playback ended");
      this.stopActivePlayback("end of playback");
      if (!this.hasQueuedPlayback(active.url)) {
        this.handleNoNextEpisode("end of playback");
      }
    }
    handleLoadFailure(url) {
      if (!url || this.model.requestedUrl && this.model.requestedUrl !== url) {
        return;
      }
      this.model.requestedUrl = "";
      if (!this.hasQueuedPlayback(url)) {
        this.handleNoNextEpisode("stream failed before file load");
      }
    }
    onPauseChanged() {
      if (this.dependencies.config.isLibraryHost(this.dependencies.player.getPath())) {
        this.pauseLibraryHost();
        return;
      }
      if (!this.model.active) {
        return;
      }
      this.updateLastKnownPosition();
      this.reportProgress();
    }
    onTrackChanged() {
      const active = this.model.active;
      if (!active) {
        return;
      }
      this.syncTrackSelection(active);
      if (active.reportingStarted) {
        this.reportProgress();
      }
    }
    onWindowClose() {
      this.clearPlaybackState("window close");
    }
    onAuthCleared() {
      const hasPlayback = Boolean(this.model.active || this.model.loadingUrl || this.model.requestedUrl);
      const playlist = this.dependencies.player.getPlaylist();
      const jellyfinUrls = new Set(this.model.handoffs.keys());
      this.clearPlaybackState("authentication cleared");
      for (let index = playlist.length - 1;index >= 0; index -= 1) {
        if (jellyfinUrls.has(playlist[index].filename)) {
          this.dependencies.player.removePlaylistEntry(index);
        }
      }
      if (hasPlayback) {
        this.handleNoNextEpisode("authentication cleared");
      }
    }
    pauseLibraryHost() {
      if (this.dependencies.player.isPaused()) {
        return;
      }
      this.dependencies.logger.debug("Jellyfin: Pausing library host");
      this.dependencies.player.pause();
    }
    validateRequest(request) {
      const handoff = request?.playback;
      if (!handoff?.url) {
        return null;
      }
      if (!isHttpsUrl(handoff.url) || !isHttpsUrl(handoff.serverUrl)) {
        this.dependencies.view.showHttpsAlert();
        return null;
      }
      return handoff;
    }
    registerPendingHandoff(request, resetPlaylist) {
      this.model.handoffs.set(request.playback.url, {
        handoff: request.playback,
        title: request.title || "",
        resumeSeconds: request.resumeSeconds || 0,
        resetPlaylist
      });
    }
    startPlaybackSession(session, pending) {
      this.dependencies.logger.debug("Jellyfin: Detected Jellyfin stream, starting playback reporting");
      this.stopActivePlayback("new Jellyfin file loaded");
      this.stopSegmentRuntime();
      const active = {
        url: pending.handoff.url,
        session,
        lastKnownPositionTicks: 0,
        reportingStarted: false,
        segments: []
      };
      this.model.active = active;
      this.dependencies.view.setActiveBackdropItem(session.seriesId || session.itemId);
      this.activateResume(active, pending.resumeSeconds);
      this.startPlaybackTick();
      if (pending.title) {
        this.dependencies.player.setWindowTitle(pending.title);
      }
      this.dependencies.player.loadExternalSubtitles(session);
      this.dependencies.player.applyTrackSelection(session);
      active.reportingStarted = true;
      this.reportStart(active);
      this.startSegmentPolling(active);
      if (pending.resetPlaylist) {
        this.prunePlaylistToCurrentEntry();
      }
      if (session.isEpisode && this.dependencies.preferences.autoplayNextEpisodeEnabled()) {
        this.requestAutoplay(active);
      }
    }
    async reportStart(active) {
      this.syncTrackSelection(active);
      this.dependencies.logger.debug("Jellyfin: Reporting playback start");
      try {
        await this.dependencies.api.reportStart(active.session, this.getPositionTicks());
      } catch (error) {
        this.logFailure("report playback start", error);
      }
    }
    async reportProgress() {
      const active = this.model.active;
      if (!active) {
        return;
      }
      this.syncTrackSelection(active);
      try {
        await this.dependencies.api.reportProgress(active.session, this.getPositionTicks(), this.dependencies.player.isPaused());
      } catch (error) {
        this.logFailure("report playback progress", error);
      }
    }
    async reportStopped(active, positionTicks) {
      this.dependencies.logger.debug("Jellyfin: Reporting playback stopped at position:", positionTicks / this.dependencies.config.ticksPerSecond);
      try {
        await this.dependencies.api.reportStopped(active.session, positionTicks);
      } catch (error) {
        this.logFailure("report playback stopped", error);
      }
    }
    startPlaybackTick() {
      this.stopPlaybackTick();
      this.model.playbackTimer = this.dependencies.clock.setInterval(() => this.onPlaybackTick(), this.dependencies.config.playbackTickIntervalMs);
    }
    onPlaybackTick() {
      const active = this.model.active;
      if (!active) {
        return;
      }
      this.updateLastKnownPosition();
      this.model.playbackTickCount += 1;
      const reportEvery = Math.max(1, this.dependencies.config.progressReportIntervalMs / this.dependencies.config.playbackTickIntervalMs);
      if (this.model.playbackTickCount >= reportEvery) {
        this.model.playbackTickCount = 0;
        this.reportProgress();
      }
      if (this.hasQueuedPlayback(active.url)) {
        return;
      }
      const duration = this.dependencies.player.getDurationSeconds();
      const position = this.dependencies.player.getPositionSeconds();
      if (!duration || duration <= 0 || !Number.isFinite(position)) {
        return;
      }
      if (duration - position > this.dependencies.config.eofWatchThresholdSeconds) {
        return;
      }
      if (!this.dependencies.player.isPaused() && !this.dependencies.player.isEofReached()) {
        return;
      }
      this.dependencies.logger.debug("Jellyfin: Playback reached EOF (tick)");
      this.stopActivePlayback("EOF tick");
      this.handleNoNextEpisode("eof tick");
    }
    stopPlaybackTick() {
      if (this.model.playbackTimer === null) {
        return;
      }
      this.dependencies.clock.clearInterval(this.model.playbackTimer);
      this.model.playbackTimer = null;
    }
    stopActivePlayback(reason) {
      const active = this.model.active;
      if (!active) {
        return null;
      }
      const currentPosition = this.getPositionTicks();
      if (currentPosition > 0) {
        active.lastKnownPositionTicks = currentPosition;
      }
      const positionTicks = currentPosition || active.lastKnownPositionTicks || 0;
      this.model.active = null;
      this.dependencies.player.clearExternalSubtitles();
      this.dependencies.view.clearActiveBackdropItem();
      this.dependencies.logger.debug(`Jellyfin: Stopping playback (${reason})`);
      this.cancelResume();
      this.resetPlaybackRuntime();
      this.reportStopped(active, positionTicks);
      return active;
    }
    clearPlaybackState(reason) {
      if (this.model.active || this.model.handoffs.size > 0) {
        this.dependencies.logger.debug(`Jellyfin: Clearing playback state (${reason})`);
      }
      this.stopActivePlayback(reason);
      this.cancelResume();
      this.resetPlaybackRuntime();
      this.model.handoffs.clear();
      this.model.requestedUrl = "";
      this.model.loadingUrl = "";
      this.dependencies.player.clearExternalSubtitles();
    }
    resetPlaybackRuntime() {
      this.stopPlaybackTick();
      this.stopSegmentRuntime();
      this.model.playbackTickCount = 0;
    }
    updateLastKnownPosition() {
      const active = this.model.active;
      const positionTicks = this.getPositionTicks();
      if (active && positionTicks > 0) {
        active.lastKnownPositionTicks = positionTicks;
      }
    }
    getPositionTicks() {
      return Math.floor((this.dependencies.player.getPositionSeconds() || 0) * this.dependencies.config.ticksPerSecond);
    }
    activateResume(active, seconds) {
      this.cancelResume();
      if (!Number.isFinite(seconds) || seconds <= 0) {
        return;
      }
      this.model.resumeTimer = this.dependencies.clock.setTimeout(() => {
        this.model.resumeTimer = null;
        if (this.model.active === active) {
          this.dependencies.player.seek(seconds);
        }
      }, this.dependencies.config.resumeSeekDelayMs);
      this.dependencies.logger.debug("Jellyfin: Will resume matching session after file load");
    }
    cancelResume() {
      if (this.model.resumeTimer !== null) {
        this.dependencies.clock.clearTimeout(this.model.resumeTimer);
        this.model.resumeTimer = null;
      }
    }
    async requestAutoplay(active) {
      try {
        const result = await this.dependencies.api.resolveNextEpisode(active.session);
        if (this.model.active !== active) {
          return;
        }
        if (result) {
          this.queueNextEpisode(result.handoff, result.title);
        }
      } catch (error) {
        this.logFailure("autoplay lookup", error);
      }
    }
    queueNextEpisode(handoff, title) {
      try {
        const playlist = this.dependencies.player.getPlaylist();
        const currentIndex = findCurrentPlaylistIndex(playlist);
        if (currentIndex !== -1) {
          const nextUrl = playlist[currentIndex + 1]?.filename || "";
          const nextItemId = this.model.handoffs.get(nextUrl)?.handoff.itemId || "";
          if (nextItemId && nextItemId === handoff.itemId) {
            return;
          }
        }
        this.model.handoffs.set(handoff.url, {
          handoff,
          title,
          resumeSeconds: 0,
          resetPlaylist: false
        });
        this.dependencies.player.loadNext(handoff, title);
        this.dependencies.logger.debug("Jellyfin: Queued next episode");
      } catch (error) {
        this.logFailure("queue next episode", error);
      }
    }
    prunePlaylistToCurrentEntry() {
      const playlist = this.dependencies.player.getPlaylist();
      const currentIndex = findCurrentPlaylistIndex(playlist);
      if (currentIndex === -1) {
        return;
      }
      for (let index = playlist.length - 1;index >= 0; index -= 1) {
        if (index !== currentIndex) {
          this.dependencies.player.removePlaylistEntry(index);
        }
      }
    }
    startSegmentPolling(active) {
      this.stopSegmentRuntime();
      this.model.skipEnabled = this.dependencies.preferences.skipSegmentsEnabled();
      if (this.model.skipEnabled) {
        this.requestSegments(active);
      }
      this.model.segmentTimer = this.dependencies.clock.setInterval(() => this.onSegmentTick(active), this.dependencies.config.skipSegmentPollIntervalMs);
    }
    onSegmentTick(active) {
      if (this.model.active !== active) {
        return;
      }
      this.refreshSkipPreference(active);
      if (!this.model.skipEnabled) {
        this.hideSkipOverlay();
        return;
      }
      const segment = getActiveSegment(this.dependencies.player.getPositionSeconds(), active.segments);
      if (!shouldShowSkipOverlay(segment)) {
        this.hideSkipOverlay();
        return;
      }
      this.model.activeSkipSegment = segment;
      this.showSkipOverlay(getSkipLabel(segment));
    }
    refreshSkipPreference(active) {
      const enabled = this.dependencies.preferences.skipSegmentsEnabled();
      if (enabled === this.model.skipEnabled) {
        return;
      }
      this.model.skipEnabled = enabled;
      if (!enabled) {
        this.hideSkipOverlay();
      } else {
        this.requestSegments(active);
      }
    }
    async requestSegments(active) {
      if (!active.session.isEpisode) {
        active.segments = [];
        return;
      }
      try {
        const segments = await this.dependencies.api.getSegments(active.session);
        if (this.model.active === active) {
          active.segments = resolveSegmentDuration(segments, this.dependencies.player.getDurationSeconds());
        }
      } catch (error) {
        if (this.model.active === active) {
          active.segments = [];
        }
        this.logFailure("fetch media segments", error);
      }
    }
    stopSegmentRuntime() {
      if (this.model.segmentTimer !== null) {
        this.dependencies.clock.clearInterval(this.model.segmentTimer);
        this.model.segmentTimer = null;
      }
      this.hideSkipOverlay();
      this.model.activeSkipSegment = null;
      if (this.model.active) {
        this.model.active.segments = [];
      }
    }
    skipActiveSegment() {
      const target = this.model.activeSkipSegment?.endSeconds;
      if (typeof target === "number" && target > 0) {
        this.dependencies.player.seek(Math.max(0, target + 0.5));
      }
      this.hideSkipOverlay();
    }
    showSkipOverlay(label) {
      if (this.model.skipVisible && label === this.model.skipLabel) {
        return;
      }
      this.model.skipLabel = label;
      this.dependencies.view.showSkipButton(label);
      this.model.skipVisible = true;
    }
    hideSkipOverlay() {
      if (!this.model.skipVisible) {
        this.model.activeSkipSegment = null;
        return;
      }
      this.dependencies.view.hideSkipButton();
      this.model.skipVisible = false;
      this.model.skipLabel = "";
      this.model.activeSkipSegment = null;
    }
    syncTrackSelection(active) {
      const selection = this.dependencies.player.getTrackSelection(active.session);
      active.session.audioStreamIndex = selection.audioStreamIndex;
      active.session.subtitleStreamIndex = selection.subtitleStreamIndex;
    }
    takeHandoff(url) {
      const pending = this.model.handoffs.get(url) || null;
      if (pending) {
        this.model.handoffs.set(url, { ...pending, resumeSeconds: 0, resetPlaylist: false });
      }
      return pending;
    }
    prunePendingHandoffs() {
      const queuedUrls = new Set(this.dependencies.player.getPlaylist().map((entry) => entry.filename));
      for (const url of this.model.handoffs.keys()) {
        if (!queuedUrls.has(url) && url !== this.model.requestedUrl) {
          this.model.handoffs.delete(url);
        }
      }
    }
    hasQueuedPlayback(endedUrl) {
      const playlist = this.dependencies.player.getPlaylist();
      const endedIndex = playlist.findIndex((entry) => entry.filename === endedUrl);
      const currentIndex = findCurrentPlaylistIndex(playlist);
      if (currentIndex !== -1 && currentIndex !== endedIndex) {
        return true;
      }
      return endedIndex !== -1 && playlist.slice(endedIndex + 1).some((entry) => Boolean(entry.filename));
    }
    handleNoNextEpisode(reason) {
      this.dependencies.logger.debug("Jellyfin: No next episode:", reason);
      this.openLibrary();
      this.dependencies.view.showSidebar();
      this.dependencies.view.refreshSidebar();
    }
    logFailure(action, error) {
      const message = error instanceof Error ? error.message : String(error);
      this.dependencies.logger.error(`Jellyfin: Failed to ${action}: ${message}`);
    }
  }
  function buildPlaybackSession(handoff) {
    const { url: _url, ...context } = handoff;
    return {
      ...context,
      isEpisode: Boolean(context.seriesId || context.episodeIndex !== null && context.episodeIndex !== undefined)
    };
  }
  function findCurrentPlaylistIndex(playlist) {
    return playlist.findIndex((entry) => Boolean(entry && (entry.current || entry.playing)));
  }
  function getSkipLabel(segment) {
    if (segment?.type === "Intro") {
      return "Skip Intro";
    }
    if (segment?.type === "Outro") {
      return "Skip Credits";
    }
    return "Skip";
  }
  function resolveSegmentDuration(segments, durationSeconds) {
    if (!durationSeconds || durationSeconds <= 0) {
      return segments;
    }
    return segments.map((segment) => segment.type === "Outro" && segment.endSeconds === null ? { ...segment, endSeconds: durationSeconds } : segment);
  }

  // src/overlay/presentation.ts
  function resolveBackdropSources(mode, activeItemId, browseItemIds, browseOverrideItemId) {
    if (mode === "paused") {
      return {
        itemIds: activeItemId ? [activeItemId] : [],
        overrideItemId: ""
      };
    }
    if (mode === "browse") {
      return {
        itemIds: browseItemIds,
        overrideItemId: browseOverrideItemId
      };
    }
    return { itemIds: [], overrideItemId: "" };
  }

  // src/jellyfin/images.ts
  function buildJellyfinImageUrl(options) {
    if (!options.serverUrl || !options.itemId) {
      return "";
    }
    const baseUrl = normalizeServerUrl(options.serverUrl);
    const imageType = options.imageType || "Primary";
    const imageIndex = options.imageIndex === undefined ? "" : `/${options.imageIndex}`;
    const endpoint = `${baseUrl}/Items/${encodeURIComponent(options.itemId)}` + `/Images/${encodeURIComponent(imageType)}${imageIndex}`;
    const query = [
      `maxWidth=${encodeURIComponent(String(options.maxWidth || 120))}`,
      "quality=90"
    ];
    if (options.imageTag) {
      query.push(`tag=${encodeURIComponent(options.imageTag)}`);
    }
    return `${endpoint}?${query.join("&")}`;
  }

  // src/jellyfin/session.ts
  var authState = null;
  function updateAuthState(payload) {
    authState = {
      ...payload,
      serverUrl: normalizeServerUrl(payload.serverUrl)
    };
    return authState;
  }
  function clearAuthState() {
    authState = null;
  }
  function getAuthState() {
    return authState;
  }

  // src/adapters/iina/mediaOverlay.ts
  var { event, overlay } = iina;
  var OVERLAY_HIDE_DELAY_MS = 450;
  var initialized = false;
  var overlayReady = false;
  var backdropMode = "hidden";
  var activeBackdropItemId = "";
  var playlistItemIds = [];
  var overrideItemId = "";
  var sidebarWidth = 0;
  var skipButtonLabel = "";
  var skipSegmentHandler = null;
  var overlayHideTimer = null;
  function clearOverlayHideTimer() {
    if (!overlayHideTimer) {
      return;
    }
    clearTimeout(overlayHideTimer);
    overlayHideTimer = null;
  }
  function scheduleOverlayHide() {
    clearOverlayHideTimer();
    overlayHideTimer = setTimeout(() => {
      overlayHideTimer = null;
      overlay.hide();
    }, OVERLAY_HIDE_DELAY_MS);
  }
  function syncOverlay() {
    if (!overlayReady) {
      return;
    }
    const sources = resolveBackdropSources(backdropMode, activeBackdropItemId, playlistItemIds, overrideItemId);
    const playlistUrls = sources.itemIds.map(buildBackdropUrl).filter(Boolean);
    const overrideUrl = sources.overrideItemId ? buildBackdropUrl(sources.overrideItemId) : "";
    const backdropEligible = backdropMode !== "hidden";
    const shouldShowOverlay = backdropEligible && (playlistUrls.length > 0 || overrideUrl) || Boolean(skipButtonLabel);
    if (shouldShowOverlay) {
      clearOverlayHideTimer();
      overlay.show();
    }
    overlay.postMessage(MESSAGE_NAMES.OverlayBackdrops, {
      playlistUrls,
      overrideUrl,
      eligible: backdropEligible,
      sidebarWidth
    });
    overlay.postMessage(MESSAGE_NAMES.OverlaySkipButton, {
      label: skipButtonLabel
    });
    overlay.setClickable(Boolean(skipButtonLabel));
    if (!shouldShowOverlay) {
      scheduleOverlayHide();
    }
  }
  function initializeMediaOverlay() {
    if (initialized) {
      return;
    }
    initialized = true;
    event.on("iina.plugin-overlay-loaded", () => {
      overlayReady = true;
      overlay.onMessage(MESSAGE_NAMES.SkipSegment, () => {
        skipSegmentHandler?.();
      });
      syncOverlay();
    });
    event.on("iina.window-will-close", clearOverlayHideTimer);
  }
  function loadMediaOverlay() {
    clearOverlayHideTimer();
    overlayReady = false;
    overlay.loadFile("ui/overlay.html");
  }
  function setBackdropPresentation(mode, itemId) {
    if (backdropMode === mode && activeBackdropItemId === itemId) {
      return;
    }
    backdropMode = mode;
    activeBackdropItemId = itemId;
    syncOverlay();
  }
  function setSidebarWidth(width) {
    const nextWidth = typeof width === "number" && Number.isFinite(width) ? Math.max(0, width) : 0;
    if (sidebarWidth === nextWidth) {
      return;
    }
    sidebarWidth = nextWidth;
    syncOverlay();
  }
  function setBackdropContext(payload) {
    playlistItemIds = Array.from(new Set((payload?.itemIds || []).filter((itemId) => typeof itemId === "string" && Boolean(itemId))));
    overrideItemId = typeof payload?.overrideItemId === "string" ? payload.overrideItemId : "";
    syncOverlay();
  }
  function clearBackdropContext() {
    playlistItemIds = [];
    overrideItemId = "";
    syncOverlay();
  }
  function refreshMediaOverlay() {
    syncOverlay();
  }
  function buildBackdropUrl(itemId) {
    const authState = getAuthState();
    if (!authState) {
      return "";
    }
    return buildJellyfinImageUrl({
      serverUrl: authState.serverUrl,
      accessToken: authState.accessToken,
      itemId,
      imageType: "Backdrop",
      imageIndex: 0,
      maxWidth: 1920
    });
  }
  function showSkipButton(label) {
    skipButtonLabel = label;
    syncOverlay();
  }
  function hideSkipButton() {
    skipButtonLabel = "";
    syncOverlay();
  }
  function setSkipSegmentHandler(handler) {
    skipSegmentHandler = handler;
  }

  // src/playback/episodeOrder.ts
  function hasIndex(item) {
    return typeof item.IndexNumber === "number" && Number.isFinite(item.IndexNumber);
  }
  function sortByIndex(items) {
    return [...items].sort((a, b) => {
      if (!hasIndex(a)) {
        return hasIndex(b) ? 1 : 0;
      }
      if (!hasIndex(b)) {
        return -1;
      }
      return a.IndexNumber - b.IndexNumber;
    });
  }
  function findNextEpisodeInSeason(episodes, currentEpisodeIndex) {
    return sortByIndex(episodes).find((episode) => hasIndex(episode) && episode.IndexNumber > currentEpisodeIndex) || null;
  }
  function findFirstEpisodeInSeason(episodes) {
    return sortByIndex(episodes)[0] || null;
  }
  function getFollowingSeasons(seasons, currentSeasonId) {
    const sortedSeasons = sortByIndex(seasons);
    const currentIndex = sortedSeasons.findIndex((season) => season.Id === currentSeasonId);
    return currentIndex === -1 ? [] : sortedSeasons.slice(currentIndex + 1);
  }

  // src/jellyfin/deviceProfile.ts
  var IINA_DEVICE_PROFILE = {
    MaxStreamingBitrate: 2147483647,
    MaxStaticBitrate: 2147483647,
    MusicStreamingTranscodingBitrate: 2147483647,
    DirectPlayProfiles: [
      { Container: "", Type: "Video" },
      { Container: "", Type: "Audio" }
    ],
    TranscodingProfiles: [],
    ContainerProfiles: [],
    CodecProfiles: [],
    SubtitleProfiles: [
      { Format: "srt", Method: "External" },
      { Format: "ass", Method: "External" },
      { Format: "ssa", Method: "External" },
      { Format: "vtt", Method: "External" },
      { Format: "srt", Method: "Embed" },
      { Format: "subrip", Method: "Embed" },
      { Format: "ass", Method: "Embed" },
      { Format: "ssa", Method: "Embed" },
      { Format: "webvtt", Method: "Embed" },
      { Format: "mov_text", Method: "Embed" },
      { Format: "pgssub", Method: "Embed" },
      { Format: "dvdsub", Method: "Embed" },
      { Format: "dvbsub", Method: "Embed" }
    ]
  };

  // src/playback/negotiation.ts
  var EPISODE_TITLE_SEPARATOR = " • ";
  function buildJellyfinStreamUrl(options) {
    if (!options.serverUrl || !options.itemId) {
      return "";
    }
    const baseUrl = normalizeServerUrl(options.serverUrl);
    const mediaSourceId = options.mediaSourceId || options.itemId;
    const params = {
      Static: "true",
      mediaSourceId,
      playSessionId: options.playSessionId || ""
    };
    const queryString = buildQueryString(params);
    return resolveDeliveryUrl(baseUrl, `/Videos/${encodeURIComponent(options.itemId)}/stream?${queryString}`);
  }
  function buildPlaybackInfoRequest(userId, deviceProfile, selection = {}) {
    return {
      UserId: userId,
      MediaSourceId: selection.mediaSourceId,
      AudioStreamIndex: selection.audioStreamIndex,
      SubtitleStreamIndex: selection.subtitleStreamIndex === null ? -1 : selection.subtitleStreamIndex,
      DeviceProfile: deviceProfile,
      EnableDirectPlay: true,
      EnableDirectStream: false,
      EnableTranscoding: false,
      AllowVideoStreamCopy: true,
      AllowAudioStreamCopy: true
    };
  }
  function selectPlayableMediaSource(playbackInfo, mediaSourceId) {
    const sources = playbackInfo.MediaSources || [];
    const mediaSource = mediaSourceId ? sources.find((source) => source.Id === mediaSourceId) : sources.find(isPlayableMediaSource);
    if (mediaSource && isPlayableMediaSource(mediaSource)) {
      return mediaSource;
    }
    if (mediaSourceId && !mediaSource) {
      throw new Error("Jellyfin did not provide the selected media source.");
    }
    const errorCode = playbackInfo.ErrorCode ? ` (${playbackInfo.ErrorCode})` : "";
    throw new Error(`Jellyfin cannot direct play this item${errorCode}. ` + "Check the user's playback permissions and the server's bitrate limit, or choose another version. " + "Transcoding will be supported in 3.1.0.");
  }
  function isPlayableMediaSource(source) {
    return Boolean(source.Id) && source.SupportsDirectPlay === true;
  }
  function buildPlaybackHandoff(playbackInfo, options) {
    const playSessionId = playbackInfo.PlaySessionId || "";
    if (!playSessionId) {
      throw new Error("Jellyfin did not provide a playback session.");
    }
    const mediaSource = selectPlayableMediaSource(playbackInfo, options.mediaSourceId);
    const mediaSourceId = mediaSource.Id || "";
    const url = buildJellyfinStreamUrl({ ...options, mediaSourceId, playSessionId });
    if (!url) {
      throw new Error("Jellyfin returned incomplete playback information.");
    }
    const audioStreamIndex = options.audioStreamIndex === undefined ? mediaSource.DefaultAudioStreamIndex : options.audioStreamIndex;
    const subtitleStreamIndex = normalizeSubtitleStreamIndex(options.subtitleStreamIndex === undefined ? mediaSource.DefaultSubtitleStreamIndex : options.subtitleStreamIndex);
    return {
      url,
      serverUrl: normalizeServerUrl(options.serverUrl),
      accessToken: options.accessToken,
      deviceId: options.deviceId,
      userId: options.userId,
      itemId: options.itemId,
      mediaSourceId,
      playSessionId,
      runtimeTicks: mediaSource.RunTimeTicks || options.runtimeTicks || 0,
      playMethod: "DirectPlay",
      audioStreamIndex,
      subtitleStreamIndex,
      externalSubtitles: buildExternalSubtitleTracks(mediaSource, options.serverUrl, options.itemId, subtitleStreamIndex),
      seriesId: options.seriesId,
      seasonId: options.seasonId,
      episodeIndex: options.episodeIndex
    };
  }
  function normalizeSubtitleStreamIndex(index) {
    return index === -1 ? null : index;
  }
  function buildExternalSubtitleTracks(mediaSource, serverUrl, itemId, selectedStreamIndex = mediaSource.DefaultSubtitleStreamIndex) {
    return (mediaSource.MediaStreams || []).filter(isExternalSubtitleStream).map((stream) => buildExternalSubtitleTrack(stream, selectedStreamIndex, serverUrl, itemId, mediaSource.Id || "")).filter((track) => track !== null);
  }
  function isExternalSubtitleStream(stream) {
    return stream.Type === "Subtitle" && (stream.IsExternal === true || stream.DeliveryMethod === "External") && typeof stream.Index === "number" && stream.Index >= 0;
  }
  function buildExternalSubtitleTrack(stream, defaultSubtitleStreamIndex, serverUrl, itemId, mediaSourceId) {
    const index = stream.Index;
    const deliveryUrl = stream.DeliveryUrl || buildSubtitleDeliveryPath(stream, itemId, mediaSourceId);
    if (index === undefined || !deliveryUrl) {
      return null;
    }
    const url = resolveDeliveryUrl(serverUrl, deliveryUrl);
    if (!url) {
      return null;
    }
    return {
      index,
      url,
      title: stream.DisplayTitle || stream.Title || stream.Language || `Subtitle ${index}`,
      language: stream.Language || "",
      isDefault: defaultSubtitleStreamIndex === index,
      isForced: Boolean(stream.IsForced),
      isHearingImpaired: Boolean(stream.IsHearingImpaired)
    };
  }
  function buildSubtitleDeliveryPath(stream, itemId, mediaSourceId) {
    if (!itemId || !mediaSourceId) {
      return "";
    }
    const format = getSubtitleFormat(stream);
    if (!format) {
      return "";
    }
    return `/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}` + `/Subtitles/${stream.Index}/Stream.${format}`;
  }
  function getSubtitleFormat(stream) {
    if (/\.mks$/i.test(stream.Path || "")) {
      return "mks";
    }
    const codec = (stream.Codec || "").toLowerCase();
    const formats = {
      ass: "ass",
      ssa: "ssa",
      srt: "srt",
      subrip: "srt",
      vtt: "vtt",
      webvtt: "vtt",
      pgssub: "pgssub",
      hdmv_pgs_subtitle: "pgssub",
      sup: "pgssub"
    };
    if (formats[codec]) {
      return formats[codec];
    }
    if (stream.IsTextSubtitleStream === false) {
      return "";
    }
    return "srt";
  }
  function buildJellyfinWindowTitle(item, fallbackName) {
    if (!item) {
      return fallbackName || "";
    }
    const name = item.Name || fallbackName || "";
    if (item.Type === "Episode") {
      return buildEpisodeWindowTitle(item, name);
    }
    if (item.Type === "Movie") {
      return buildMovieWindowTitle(item, name);
    }
    return name;
  }
  function buildEpisodeWindowTitle(item, name) {
    const episodeCode = `S${formatTitleIndex(item.ParentIndexNumber)}E${formatTitleIndex(item.IndexNumber)}`;
    return [item.SeriesName || "", episodeCode, name].filter(Boolean).join(EPISODE_TITLE_SEPARATOR);
  }
  function buildMovieWindowTitle(item, name) {
    const year = item.ProductionYear ? ` (${item.ProductionYear})` : "";
    return `${name}${year}`;
  }
  function formatTitleIndex(index) {
    return index === null || index === undefined ? "00" : String(index).padStart(2, "0");
  }
  function buildQueryString(params) {
    const parts = [];
    Object.keys(params).forEach((key) => {
      const value = params[key];
      if (value === undefined || value === null) {
        return;
      }
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    });
    return parts.join("&");
  }

  // src/jellyfin/fields.ts
  var FIELDS_EPISODES = "Overview,MediaSources,UserData,RunTimeTicks,SeriesName,ParentIndexNumber,IndexNumber,SeriesId,SeasonId";
  var FIELDS_SEASONS = "Overview,UserData,RunTimeTicks,IndexNumber";
  var ITEM_DETAILS_FIELDS = "Overview,Taglines,Genres,MediaSources,UserData,RunTimeTicks,OfficialRating,ProductionYear,PremiereDate,EndDate,Status,RecursiveItemCount,ChildCount,ParentIndexNumber,IndexNumber,SeriesName,SeriesId,SeasonId,ParentId,Type,Name";

  // src/adapters/iina/autoplayResolver.ts
  function createAutoplayResolver(port) {
    return async function resolveAutoplayNextEpisode(playback) {
      if (!hasPlaybackContext(playback)) {
        return null;
      }
      const itemDetails = await fetchItemDetails(port, playback, playback.itemId);
      if (!itemDetails || itemDetails.Type !== "Episode") {
        return null;
      }
      const location = resolveEpisodeLocation(playback, itemDetails);
      if (!location) {
        return null;
      }
      const nextEpisode = await resolveSequentialNextEpisode(port, playback, location);
      if (!nextEpisode?.Id || nextEpisode.Id === playback.itemId) {
        return null;
      }
      return buildAutoplayStream(port, playback, nextEpisode.Id, {
        seriesId: nextEpisode.SeriesId || location.seriesId,
        seasonId: nextEpisode.SeasonId || nextEpisode.ParentId || location.seasonId,
        episodeIndex: nextEpisode.IndexNumber ?? undefined
      });
    };
  }
  function resolveEpisodeLocation(playback, item) {
    const seriesId = playback.seriesId || item.SeriesId || "";
    const seasonId = playback.seasonId || item.SeasonId || item.ParentId || "";
    const episodeIndex = Number.parseInt(String(playback.episodeIndex ?? item.IndexNumber), 10);
    if (!seriesId || !seasonId || Number.isNaN(episodeIndex)) {
      return null;
    }
    return { seriesId, seasonId, episodeIndex };
  }
  async function fetchItemDetails(port, playback, itemId) {
    return port.requestJson(playback, {
      method: "GET",
      endpoint: `/Items/${encodeURIComponent(itemId)}`,
      query: {
        userId: playback.userId,
        fields: ITEM_DETAILS_FIELDS
      }
    });
  }
  async function fetchEpisodes(port, playback, seriesId, seasonId) {
    const result = await port.requestJson(playback, {
      method: "GET",
      endpoint: `/Shows/${encodeURIComponent(seriesId)}/Episodes`,
      query: {
        userId: playback.userId,
        seasonId,
        fields: FIELDS_EPISODES
      }
    });
    return (result?.Items || []).filter((item) => item.Type === "Episode");
  }
  async function fetchSeasons(port, playback, seriesId) {
    const result = await port.requestJson(playback, {
      method: "GET",
      endpoint: `/Shows/${encodeURIComponent(seriesId)}/Seasons`,
      query: {
        userId: playback.userId,
        fields: FIELDS_SEASONS
      }
    });
    return result?.Items || [];
  }
  async function resolveSequentialNextEpisode(port, playback, location) {
    const nextEpisode = findNextEpisodeInSeason(await fetchEpisodes(port, playback, location.seriesId, location.seasonId), location.episodeIndex);
    if (nextEpisode) {
      return nextEpisode;
    }
    const seasons = await fetchSeasons(port, playback, location.seriesId);
    for (const nextSeason of getFollowingSeasons(seasons, location.seasonId)) {
      const firstEpisode = await findFirstEpisodeInNextSeason(port, playback, location.seriesId, nextSeason);
      if (firstEpisode) {
        return firstEpisode;
      }
    }
    return null;
  }
  async function findFirstEpisodeInNextSeason(port, playback, seriesId, season) {
    if (!season.Id) {
      return null;
    }
    return findFirstEpisodeInSeason(await fetchEpisodes(port, playback, seriesId, season.Id));
  }
  async function buildAutoplayStream(port, playback, itemId, context) {
    const playbackInfo = await port.requestJson(playback, {
      method: "POST",
      endpoint: `/Items/${encodeURIComponent(itemId)}/PlaybackInfo`,
      body: buildPlaybackInfoRequest(playback.userId, IINA_DEVICE_PROFILE)
    });
    if (!playbackInfo) {
      throw new Error("Missing playback info");
    }
    const itemDetails = await fetchItemDetails(port, playback, itemId);
    return {
      handoff: buildPlaybackHandoff(playbackInfo, {
        serverUrl: playback.serverUrl,
        accessToken: playback.accessToken,
        deviceId: playback.deviceId,
        userId: playback.userId,
        itemId,
        runtimeTicks: itemDetails?.RunTimeTicks,
        seriesId: context.seriesId,
        seasonId: context.seasonId,
        episodeIndex: context.episodeIndex ?? undefined
      }),
      title: buildJellyfinWindowTitle(itemDetails, itemDetails?.Name || "")
    };
  }
  function hasPlaybackContext(playback) {
    return Boolean(playback.serverUrl && playback.accessToken && playback.deviceId && playback.userId);
  }

  // src/adapters/iina/httpTransport.ts
  function createIinaHttpTransport(http) {
    return {
      async send(request) {
        const options = {
          params: {},
          headers: request.headers,
          data: request.body === undefined ? null : request.body
        };
        const response = await sendIinaRequest(http, request.method, request.url, options);
        return {
          status: response.statusCode || 0,
          statusText: response.reason || "",
          data: response.data,
          text: response.text
        };
      }
    };
  }
  function sendIinaRequest(http, method, url, options) {
    switch (method) {
      case "GET":
        return http.get(url, options);
      case "POST":
        return http.post(url, options);
      case "PUT":
        return http.put(url, options);
      case "PATCH":
        return http.patch(url, options);
      case "DELETE":
        return http.delete(url, options);
    }
  }

  // src/jellyfin/redact.ts
  function redactCredentials(text, secrets = []) {
    let result = text;
    for (const secret of secrets) {
      if (secret) {
        result = result.split(secret).join("[redacted]");
        result = result.split(encodeURIComponent(secret)).join("[redacted]");
      }
    }
    return result.replace(/([?&](?:api_?key|access_token|x-emby-token)=)[^&#\s"'<>]*/gi, "$1[redacted]").replace(/((?:Token|AccessToken|Pw|Password|X-Emby-Token|X-MediaBrowser-Token)"?\s*[:=]\s*")[^"]*"/gi, '$1[redacted]"').replace(/(\bBearer\s+)[^\s,"'<>]+/gi, "$1[redacted]");
  }

  // src/jellyfin/client.ts
  class JellyfinHttpError extends Error {
    status;
    endpoint;
    statusText;
    responseText;
    constructor(status, endpoint, statusText, responseText) {
      super(`Jellyfin request failed (${status}) for ${endpoint}.`);
      this.status = status;
      this.endpoint = endpoint;
      this.statusText = statusText;
      this.responseText = responseText;
      this.name = "JellyfinHttpError";
    }
  }

  class JellyfinJsonError extends Error {
    endpoint;
    snippet;
    constructor(endpoint, snippet) {
      super(`Jellyfin returned invalid JSON for ${endpoint}.`);
      this.endpoint = endpoint;
      this.snippet = snippet;
      this.name = "JellyfinJsonError";
    }
  }

  class JellyfinClient {
    transport;
    identity;
    constructor(transport, identity) {
      this.transport = transport;
      this.identity = identity;
    }
    async requestJson(connection, options) {
      const response = await this.send(connection, options);
      const secrets = getRequestSecrets(connection, options);
      if (response.data !== undefined && response.data !== null) {
        if (typeof response.data !== "string") {
          return response.data;
        }
        return this.parseJson(options.endpoint, response.data, secrets);
      }
      const responseText = response.text ? String(response.text).trim() : "";
      if (!responseText) {
        return null;
      }
      return this.parseJson(options.endpoint, responseText, secrets);
    }
    async send(connection, options) {
      const request = this.buildRequest(connection, options);
      const secrets = getRequestSecrets(connection, options);
      const response = await this.sendSafely(request, secrets);
      if (response.status < 200 || response.status >= 300) {
        throw new JellyfinHttpError(response.status, redactCredentials(options.endpoint, secrets), redactCredentials(response.statusText, secrets), redactCredentials(response.text ? String(response.text) : "", secrets));
      }
      return response;
    }
    async sendSafely(request, secrets) {
      try {
        return await this.transport.send(request);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(redactCredentials(message, secrets));
      }
    }
    buildRequest(connection, options) {
      const serverUrl = normalizeServerUrl(connection.serverUrl);
      if (!isHttpsUrl(serverUrl)) {
        throw new Error("Jellyfin server URL must start with https://");
      }
      const endpoint = options.endpoint.startsWith("/") ? options.endpoint : `/${options.endpoint}`;
      const queryString = buildQueryString2(options.query);
      const headers = {
        Authorization: buildMediaBrowserAuthorizationHeader({
          clientName: this.identity.clientName,
          deviceName: this.identity.deviceName,
          deviceId: connection.deviceId,
          version: this.identity.version,
          token: connection.accessToken
        }),
        ...options.headers || {}
      };
      if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      return {
        method: options.method,
        url: `${serverUrl}${endpoint}${queryString ? `?${queryString}` : ""}`,
        headers,
        ...options.body !== undefined ? { body: options.body } : {}
      };
    }
    parseJson(endpoint, responseText, secrets) {
      try {
        return JSON.parse(responseText);
      } catch (error) {
        throw new JellyfinJsonError(redactCredentials(endpoint, secrets), redactCredentials(responseText, secrets).slice(0, 200));
      }
    }
  }
  function getRequestSecrets(connection, options) {
    const body = options.body;
    const password = typeof body === "object" && body !== null && "Pw" in body ? body.Pw : undefined;
    return typeof password === "string" ? [connection.accessToken, password] : [connection.accessToken];
  }
  function buildQueryString2(query) {
    if (!query) {
      return "";
    }
    const parts = [];
    Object.keys(query).forEach((key) => {
      const value = query[key];
      if (value === undefined || value === null) {
        return;
      }
      const values = Array.isArray(value) ? value : [value];
      values.forEach((entry) => {
        parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(entry))}`);
      });
    });
    return parts.join("&");
  }

  // src/adapters/iina/apiClient.ts
  var { http } = iina;
  var client = new JellyfinClient(createIinaHttpTransport(http), {
    clientName: CLIENT_NAME,
    deviceName: DEVICE_NAME,
    version: CLIENT_VERSION
  });
  async function requestJson(context, options) {
    try {
      return await client.requestJson(context, options);
    } catch (error) {
      throw mapClientError(error);
    }
  }
  function mapClientError(error) {
    if (error instanceof JellyfinHttpError) {
      const detail = error.responseText ? ` - ${error.responseText.slice(0, 200)}` : "";
      return new Error(`HTTP ${error.status} ${error.statusText}${detail}`.trim());
    }
    if (error instanceof JellyfinJsonError) {
      return new Error(error.message);
    }
    return error;
  }

  // src/adapters/iina/segmentsApi.ts
  async function requestMediaSegments(playback) {
    if (!playback.isEpisode || !playback.itemId || !playback.serverUrl || !playback.accessToken || !playback.deviceId) {
      return [];
    }
    const result = await requestJson(playback, {
      method: "GET",
      endpoint: `/MediaSegments/${encodeURIComponent(playback.itemId)}` + "?includeSegmentTypes=Intro&includeSegmentTypes=Outro"
    });
    const segments = (result?.Items || []).map((segment) => ({
      Type: segment.Type,
      StartTicks: segment.StartTicks,
      EndTicks: segment.EndTicks
    }));
    return normalizeSegments(segments, playback.runtimeTicks, 0);
  }

  // src/adapters/iina/playbackApi.ts
  var resolveAutoplayNextEpisode = createAutoplayResolver({ requestJson });

  class IinaPlaybackApi {
    async reportStart(playback, positionTicks) {
      const context = playback;
      if (!hasHttpContext(context)) {
        return;
      }
      const body = {
        ItemId: context.itemId,
        MediaSourceId: context.mediaSourceId,
        PlaySessionId: context.playSessionId,
        PositionTicks: positionTicks,
        CanSeek: true,
        IsPaused: false,
        PlayMethod: context.playMethod,
        AudioStreamIndex: context.audioStreamIndex,
        SubtitleStreamIndex: context.subtitleStreamIndex
      };
      await requestJson(context, {
        method: "POST",
        endpoint: "/Sessions/Playing",
        body
      });
    }
    async reportProgress(playback, positionTicks, isPaused) {
      const context = playback;
      if (!hasHttpContext(context)) {
        return;
      }
      const body = {
        ItemId: context.itemId,
        MediaSourceId: context.mediaSourceId,
        PlaySessionId: context.playSessionId,
        PositionTicks: positionTicks,
        IsPaused: Boolean(isPaused),
        PlayMethod: context.playMethod,
        AudioStreamIndex: context.audioStreamIndex,
        SubtitleStreamIndex: context.subtitleStreamIndex
      };
      await requestJson(context, {
        method: "POST",
        endpoint: "/Sessions/Playing/Progress",
        body
      });
    }
    async reportStopped(playback, positionTicks) {
      const context = playback;
      if (!hasHttpContext(context)) {
        return;
      }
      const body = {
        ItemId: context.itemId,
        MediaSourceId: context.mediaSourceId,
        PlaySessionId: context.playSessionId,
        PositionTicks: positionTicks
      };
      await requestJson(context, {
        method: "POST",
        endpoint: "/Sessions/Playing/Stopped",
        body
      });
    }
    resolveNextEpisode(playback) {
      return resolveAutoplayNextEpisode(playback);
    }
    getSegments(playback) {
      return requestMediaSegments(playback);
    }
  }
  function hasHttpContext(playback) {
    return Boolean(playback.serverUrl && playback.accessToken && playback.deviceId);
  }

  // src/adapters/iina/utils.ts
  function logDebug(...args) {
    if (DEBUG_LOGS) {
      iina.console.log(...args);
    }
  }

  // src/adapters/iina/playbackRuntime.ts
  function initializePlaybackHandlers(options) {
    const logger = {
      debug: (...values) => logDebug(...values),
      error: (message) => iina.console.error(message)
    };
    const view = {
      hideSidebar: options.hideSidebar,
      showSidebar: options.showSidebar,
      refreshSidebar: options.refreshSidebar,
      showHttpsAlert: options.showHttpsAlert,
      showSkipButton,
      hideSkipButton,
      setSkipHandler: setSkipSegmentHandler,
      setActiveBackdropItem: options.setActiveBackdropItem,
      clearActiveBackdropItem: options.clearActiveBackdropItem
    };
    const controller = new PlaybackController({
      player: new IinaPlayer(logger),
      clock: new IinaClock,
      preferences: new IinaPlaybackPreferences(AUTOPLAY_NEXT_PREF_KEY, SKIP_SEGMENT_PREF_KEY),
      api: new IinaPlaybackApi,
      view,
      logger,
      config: {
        libraryTitle: options.libraryTitle,
        libraryHostUrl: options.libraryHostUrl,
        ticksPerSecond: TICKS_PER_SECOND,
        resumeSeekDelayMs: RESUME_SEEK_DELAY_MS,
        progressReportIntervalMs: PROGRESS_REPORT_INTERVAL_MS,
        playbackTickIntervalMs: PLAYBACK_TICK_INTERVAL_MS,
        eofWatchThresholdSeconds: EOF_WATCH_THRESHOLD_SECONDS,
        skipSegmentPollIntervalMs: SKIP_SEGMENT_POLL_INTERVAL_MS,
        isLibraryHost: options.isLibraryHost
      }
    });
    registerPlaybackLoadHook(controller);
    iina.event.on("mpv.file-loaded", () => controller.onFileLoaded());
    iina.event.on("mpv.end-file", () => controller.onEndFile());
    iina.event.on("mpv.pause.changed", () => controller.onPauseChanged());
    iina.event.on("mpv.aid.changed", () => controller.onTrackChanged());
    iina.event.on("mpv.sid.changed", () => controller.onTrackChanged());
    iina.event.on("iina.window-will-close", () => controller.onWindowClose());
    return controller;
  }
  function registerPlaybackLoadHook(controller) {
    iina.mpv.addHook("on_load", 50, async (next) => {
      const path = iina.mpv.getString("path") || "";
      await new Promise((resolve) => setTimeout(resolve, 0));
      try {
        controller.onStartFile(path);
      } finally {
        next?.();
      }
    });
  }

  // src/sidebar/launch.ts
  function shouldOpenJellyfinLibrary(state) {
    return !state.windowReady && (state.windowClosed || !state.windowLoaded && !state.mediaPath);
  }
  function shouldAutoOpenJellyfinOnLaunch(state) {
    return state.enabled && !state.windowReady && !state.windowClosed && !state.windowLoaded && !state.mediaPath;
  }

  // src/jellyfin/credentials.ts
  var CREDENTIAL_SERVICE = "jellyfin-session";
  var CREDENTIAL_ACCOUNT = "default";
  function matchesSession(left, right) {
    return normalizeServerUrl(left.serverUrl) === normalizeServerUrl(right.serverUrl) && left.accessToken === right.accessToken && left.userId === right.userId;
  }
  function parseStoredSession(value) {
    if (typeof value !== "object" || value === null) {
      return null;
    }
    const record = value;
    const required = ["serverUrl", "accessToken", "userId"];
    if (!required.every((key) => typeof record[key] === "string" && record[key])) {
      return null;
    }
    if (typeof record.serverName !== "string" || typeof record.username !== "string") {
      return null;
    }
    return {
      serverUrl: record.serverUrl,
      serverName: record.serverName,
      accessToken: record.accessToken,
      userId: record.userId,
      username: record.username
    };
  }

  // src/adapters/iina/credentials.ts
  function handleCredentialRequest(request, keychain) {
    try {
      const session = performCredentialOperation(request, keychain);
      return { requestId: request.requestId, ok: true, session };
    } catch {
      return {
        requestId: request.requestId,
        ok: false,
        error: "Unable to access saved Jellyfin credentials."
      };
    }
  }
  function performCredentialOperation(request, keychain) {
    switch (request.operation) {
      case "load":
        return loadSession(keychain);
      case "save": {
        const session = parseStoredSession(request.session);
        if (!session)
          throw new Error("Invalid session");
        writeSession(keychain, JSON.stringify(session));
        return null;
      }
      case "clear":
        clearSession(keychain, request.session);
        return null;
    }
  }
  function loadSession(keychain) {
    const value = keychain.keychainRead(CREDENTIAL_SERVICE, CREDENTIAL_ACCOUNT);
    if (value === false || value === "")
      return null;
    const session = parseStoredSession(JSON.parse(value));
    if (!session)
      throw new Error("Invalid stored session");
    return session;
  }
  function clearSession(keychain, expected) {
    const value = keychain.keychainRead(CREDENTIAL_SERVICE, CREDENTIAL_ACCOUNT);
    if (value === false)
      throw new Error("Keychain read failed");
    if (value === "")
      return;
    const current = parseStoredSession(JSON.parse(value));
    const session = parseStoredSession(expected);
    if (!current || !session)
      throw new Error("Invalid stored session");
    if (!matchesSession(current, session))
      return;
    writeSession(keychain, "");
  }
  function writeSession(keychain, value) {
    if (!keychain.keychainWrite(CREDENTIAL_SERVICE, CREDENTIAL_ACCOUNT, value)) {
      throw new Error("Keychain write failed");
    }
  }

  // src/adapters/iina/runtime.ts
  var { core, event: event2, menu, mpv, preferences, sidebar, utils } = iina;
  var SIDEBAR_VISIBILITY_POLL_MS = 200;
  logDebug("Jellyfin: Plugin loaded");
  var windowReady = false;
  var windowClosed = false;
  var pendingShowSidebar = false;
  var sidebarVisible = false;
  var backdropPreviewsEnabled = true;
  var activeBackdropItemId2 = "";
  var sidebarVisibilityTimer = null;
  var openOnLaunchTimer = null;
  function getSidebarVisibility() {
    const sidebarWithVisibility = sidebar;
    const trackedOpen = typeof sidebarWithVisibility.isVisible === "function" ? sidebarWithVisibility.isVisible() : sidebarVisible;
    return isJellyfinSidebarOpen(core.window.sidebar, trackedOpen);
  }
  function showSidebarWithNotification() {
    sidebar.show();
    sidebarVisible = true;
    syncBackdropEligibility();
  }
  function showSidebarWithDelay() {
    setTimeout(() => {
      showSidebarWithNotification();
    }, SHOW_SIDEBAR_DELAY_MS);
  }
  function hideSidebar() {
    sidebar.hide();
    sidebarVisible = false;
    syncBackdropEligibility();
  }
  function showHttpsAlert() {
    utils.ask("This plugin requires an https:// server URL. HTTP is not supported.");
  }
  function getPreferEpisodeImagesInNextUp() {
    const value = preferences.get(PREFER_EPISODE_IMAGES_IN_NEXT_UP_PREF_KEY);
    return Boolean(value);
  }
  function getBackdropPreviewsEnabled() {
    const value = preferences.get(BACKDROP_PREVIEWS_PREF_KEY);
    if (value === undefined || value === null) {
      return true;
    }
    return Boolean(value);
  }
  function getOpenOnLaunchEnabled() {
    return Boolean(preferences.get(OPEN_ON_LAUNCH_PREF_KEY));
  }
  function getCurrentLaunchState() {
    return {
      windowReady,
      windowClosed,
      windowLoaded: core.window.loaded,
      mediaPath: mpv.getString("path")
    };
  }
  function cancelOpenOnLaunch() {
    if (!openOnLaunchTimer) {
      return;
    }
    clearTimeout(openOnLaunchTimer);
    openOnLaunchTimer = null;
  }
  function openLibraryForLaunch() {
    if (!shouldAutoOpenJellyfinOnLaunch({
      enabled: getOpenOnLaunchEnabled(),
      ...getCurrentLaunchState()
    })) {
      return;
    }
    logDebug("Jellyfin: Opening library on launch");
    pendingShowSidebar = playbackController.openLibrary();
  }
  function scheduleOpenOnLaunch() {
    if (!getOpenOnLaunchEnabled()) {
      return;
    }
    openOnLaunchTimer = setTimeout(() => {
      openOnLaunchTimer = null;
      openLibraryForLaunch();
    }, OPEN_ON_LAUNCH_DELAY_MS);
  }
  function postSidebarPreferences() {
    sidebar.postMessage(MESSAGE_NAMES.SidebarPreferences, {
      backdropPreviewsEnabled,
      preferEpisodeImagesInNextUp: getPreferEpisodeImagesInNextUp()
    });
  }
  function syncBackdropEligibility() {
    if (!windowReady) {
      setBackdropPresentation("hidden", "");
      return;
    }
    const mode = resolveBackdropMode({
      playbackPaused: mpv.getFlag("pause"),
      jellyfinPlaybackActive: Boolean(activeBackdropItemId2),
      mediaPath: mpv.getString("path"),
      libraryHostUrl: JELLYFIN_LIBRARY_HOST_URL,
      jellyfinSidebarOpen: getSidebarVisibility(),
      previewsEnabled: backdropPreviewsEnabled
    });
    setBackdropPresentation(mode, mode === "paused" ? activeBackdropItemId2 : "");
  }
  function startSidebarVisibilityPolling() {
    if (sidebarVisibilityTimer) {
      return;
    }
    sidebarVisibilityTimer = setInterval(syncBackdropEligibility, SIDEBAR_VISIBILITY_POLL_MS);
  }
  function stopSidebarVisibilityPolling() {
    if (!sidebarVisibilityTimer) {
      return;
    }
    clearInterval(sidebarVisibilityTimer);
    sidebarVisibilityTimer = null;
  }
  function toggleSidebarFromHotkey() {
    cancelOpenOnLaunch();
    if (!windowReady) {
      if (shouldOpenJellyfinLibrary(getCurrentLaunchState())) {
        pendingShowSidebar = playbackController.openLibrary();
      } else {
        pendingShowSidebar = true;
      }
      return;
    }
    if (getSidebarVisibility()) {
      logDebug("Jellyfin: Sidebar already open, hiding it");
      hideSidebar();
      return;
    }
    showSidebarWithDelay();
  }
  menu.addItem(menu.item("Jellyfin", toggleSidebarFromHotkey, { keyBinding: "Shift+J" }));
  initializeMediaOverlay();
  event2.on("mpv.pause.changed", syncBackdropEligibility);
  event2.on("iina.window-will-close", () => {
    cancelOpenOnLaunch();
    stopSidebarVisibilityPolling();
    windowReady = false;
    windowClosed = true;
    sidebarVisible = false;
    syncBackdropEligibility();
  });
  var playbackController = initializePlaybackHandlers({
    libraryTitle: JELLYFIN_LIBRARY_TITLE,
    libraryHostUrl: JELLYFIN_LIBRARY_HOST_URL,
    hideSidebar,
    showSidebar: showSidebarWithNotification,
    refreshSidebar: () => {
      sidebar.postMessage(MESSAGE_NAMES.RefreshSidebar, {});
    },
    showHttpsAlert,
    setActiveBackdropItem: (itemId) => {
      activeBackdropItemId2 = itemId;
      syncBackdropEligibility();
    },
    clearActiveBackdropItem: () => {
      activeBackdropItemId2 = "";
      syncBackdropEligibility();
    },
    isLibraryHost: (path) => isJellyfinLibraryHost(path, JELLYFIN_LIBRARY_HOST_URL)
  });
  event2.on("iina.window-loaded", () => {
    logDebug("Jellyfin: Window loaded");
    cancelOpenOnLaunch();
    windowClosed = false;
    backdropPreviewsEnabled = getBackdropPreviewsEnabled();
    loadMediaOverlay();
    sidebar.loadFile("ui/sidebar.html");
    sidebar.onMessage(MESSAGE_NAMES.CredentialRequest, (request) => {
      sidebar.postMessage(MESSAGE_NAMES.CredentialResponse, handleCredentialRequest(request, utils));
    });
    sidebar.onMessage(MESSAGE_NAMES.PlayItem, (data) => {
      logDebug("Jellyfin: Received playItem");
      playbackController.play(data);
    });
    sidebar.onMessage(MESSAGE_NAMES.QueueItem, (data) => {
      logDebug("Jellyfin: Received queueItem");
      playbackController.queue(data);
    });
    sidebar.onMessage(MESSAGE_NAMES.BackdropContext, (data) => {
      setBackdropContext(data);
    });
    sidebar.onMessage(MESSAGE_NAMES.SidebarVisibilityChanged, (data) => {
      sidebarVisible = Boolean(data?.visible);
      setSidebarWidth(data?.viewportWidth);
      syncBackdropEligibility();
    });
    sidebar.onMessage(MESSAGE_NAMES.AuthUpdated, (data) => {
      if (!data || !data.serverUrl) {
        return;
      }
      const normalizedUrl = normalizeServerUrl(data.serverUrl);
      if (!isHttpsUrl(normalizedUrl)) {
        showHttpsAlert();
        return;
      }
      updateAuthState({
        ...data,
        serverUrl: normalizedUrl
      });
      refreshMediaOverlay();
      postSidebarPreferences();
    });
    sidebar.onMessage(MESSAGE_NAMES.AuthCleared, () => {
      playbackController.onAuthCleared();
      clearBackdropContext();
      clearAuthState();
    });
    windowReady = true;
    startSidebarVisibilityPolling();
    syncBackdropEligibility();
    if (pendingShowSidebar) {
      logDebug("Jellyfin: Showing sidebar (pending request)");
      showSidebarWithDelay();
      pendingShowSidebar = false;
    }
    logDebug("Jellyfin: Ready");
  });
  scheduleOpenOnLaunch();
})();
