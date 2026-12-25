import YTBSPComponent from "../Components/YTBSPComponent";
import "../Less/ytbsp-stylesheet.less";
import configService from "./ConfigService";
import Timeout = NodeJS.Timeout;

// YouTube selectors:
const YT_APP = "ytd-app";
const YT_HOTKEY_MANAGER = "ytd-app > yt-hotkey-manager";
const YT_HOMEPAGE_SKELETON = "#home-page-skeleton";
const YT_START_PAGE_BODY = "#page-manager.ytd-app, #page-manager.ytd-app.style-scope";
const YT_PLAYLIST_SIDEBAR = "ytd-playlist-sidebar-renderer";
const YT_CHANNEL_LINK = "#top-row > ytd-video-owner-renderer > #upload-info > #channel-name > #container > #text-container > #text > a";
const YT_CHANNEL_LINK_ALT = "#movie_player > div.ytp-ce-element.ytp-ce-channel.ytp-ce-channel-this.ytp-ce-bottom-right-quad.ytp-ce-size-640 > div.ytp-ce-expanding-overlay > div.ytp-ce-expanding-overlay-content > div > div > a";
const YT_HEADER_TRANSPARENCY = "#frosted-glass.with-chipbar.ytd-app.style-scope";
const YT_SIDEBAR_COLLAPSED = "ytd-mini-guide-renderer.ytd-app";
const YT_SIDEBAR = "ytd-app[frosted-glass-exp] tp-yt-app-drawer.ytd-app[persistent]";
const YT_CONTENT = "#content";
const YT_GUIDE = "#guide";

// Style rules depending on the loaded native page.
const bodyStyleLoading = `${YT_START_PAGE_BODY} { background: transparent; display:none; }`;
const bodyStyleStartPage = `${YT_START_PAGE_BODY} { margin-top: 0px; background: transparent; }
    ${YT_GUIDE} { z-index: 3000 !important; }
    ${YT_HEADER_TRANSPARENCY} { z-index: 2000; }
    ${YT_SIDEBAR}, ${YT_SIDEBAR_COLLAPSED} { top: calc(var(--ytd-masthead-height, var(--ytd-toolbar-height)) + 22px); }`;
const bodyStyleVideo = `${YT_START_PAGE_BODY} { background: transparent; margin-top: 0px; }
    ${YT_GUIDE} { z-index: 3000 !important; width: var(--app-drawer-width, 256px); }`;
const bodyStyleSearch = `${YT_START_PAGE_BODY} { background: transparent; margin-top: -20px; }
    ${YT_GUIDE} { z-index: 3000 !important; }`;
const bodyStyleDefault = `${YT_START_PAGE_BODY} { background: transparent; margin-top: -30px; }
    ${YT_GUIDE} { z-index: 3000 !important; }`;
const bodyStylePlaylist = `${YT_START_PAGE_BODY} { background: transparent; margin-top: -60px; }
    ${YT_GUIDE} { z-index: 3000 !important; }
    ${YT_START_PAGE_BODY} ${YT_PLAYLIST_SIDEBAR} {padding-top: 54px;}`;

export enum PageState {
    DEFAULT, LOADING, START_PAGE, VIDEO, SEARCH, PLAYLIST
}

const getStyleRulesForPageState = (pageState: PageState): string => {
    switch (pageState) {
    case PageState.LOADING:
        return bodyStyleLoading;
    case PageState.START_PAGE:
        return bodyStyleStartPage;
    case PageState.VIDEO:
        return bodyStyleVideo;
    case PageState.SEARCH:
        return bodyStyleSearch;
    case PageState.PLAYLIST:
        return bodyStylePlaylist;
    default:
        return bodyStyleDefault;
    }
};

export const getPageState = (): PageState => {
    if ((/^(\/?|((\/feed\/)(trending|subscriptions|history)\/?))?$/iu).test(location.pathname)) {
        return PageState.START_PAGE;
    } else if ((/^\/?watch$/u).test(location.pathname)) {
        return PageState.VIDEO;
    } else if ((/^\/?results$/u).test(location.pathname)) {
        return PageState.SEARCH;
    } else if ((/^\/?playlist$/u).test(location.pathname)) {
        return PageState.PLAYLIST;
    } else {
        return PageState.DEFAULT;
    }
};

interface YTHotKeyManager {
    toggleMiniplayer: () => void;
    isMiniplayerActive: () => boolean;
}

interface YTApp {
    handleNavigate: (data: unknown) => void;
    fire: (key: string, data: {
        endpoint?: {
            "commandMetadata": {
                "webCommandMetadata": {
                    "url": string,
                    "webPageType": string,
                    "rootVe": number
                }
            },
            watchEndpoint: {
                videoId: string
            }
        }
    } | {
        args: (Element | {
            commandMetadata: { webCommandMetadata: { url: string, sendPost: boolean } },
            signalServiceEndpoint: {
                signal: string,
                actions:
                    {
                        addToPlaylistCommand: {
                            openMiniplayer: boolean,
                            videoId: string,
                            listType: string,
                            onCreateListCommand: {
                                commandMetadata: {
                                    webCommandMetadata: {
                                        url: string,
                                        sendPost: boolean,
                                        apiUrl: string
                                    }
                                },
                                createPlaylistServiceEndpoint: {
                                    videoIds: string[],
                                    params: string
                                }
                            },
                            videoIds: string[]
                        }
                    }[]
            }
        })[],
        actionName: string,
        disableBroadcast: boolean,
        optionalAction: boolean,
        returnValue: any[]
    }) => void;
}

class PageService {

    isDocumentReady = false;
    navigateInterval: Timeout = null;
    private oldHref: string;
    private isFullscreen: boolean;
    private onPageChangeCallbackList: (() => void)[] = [];
    private onToggleFullscreenCallbackList: ((isFullscreen: boolean) => void)[] = [];
    private onDocumentReadyCallbackList: (() => void)[] = [];
    private inViewObserver: IntersectionObserver = null;
    private inViewCallbacks: Map<Element, () => void> = new Map();
    private injected = false;

    constructor() {
        this.oldHref = document.location.href;

        const onReady = () => {
            if (this.isDocumentReady) {
                return;
            }
            this.isDocumentReady = true;
            this.onDocumentReadyCallbackList.forEach(callback => {
                callback();
            });
            this.onDocumentReadyCallbackList = [];
            this.installDummyPopup();
        };

        if (document.readyState !== "loading") {
            onReady();
        } else {
            document.addEventListener("DOMContentLoaded", onReady, { once: true });
        }
    }

    startPageObserver() {
        // YouTube fires yt-navigate-finish after every SPA navigation; together with
        // popstate this covers all URL changes without observing DOM mutations.
        window.addEventListener("yt-navigate-finish", () => this.handlePageChange());
        window.addEventListener("popstate", () => this.handlePageChange());
        document.addEventListener("fullscreenchange", () => this.handleFullscreenChange());
    }

    injectYTBSP(ytbsp: YTBSPComponent) {
        if (this.injected) {
            return;
        }
        const tryInject = (): boolean => {
            const content = document.querySelector(YT_CONTENT);
            if (!content) {
                return false;
            }
            this.injected = true;
            content.prepend(ytbsp.component);
            this.observeSidebarMargin();
            return true;
        };
        if (tryInject()) {
            return;
        }
        const target = document.documentElement;
        if (!target) {
            setTimeout(() => this.injectYTBSP(ytbsp), 50);
            return;
        }
        const observer = new MutationObserver(() => {
            if (tryInject()) {
                observer.disconnect();
            }
        });
        observer.observe(target, { childList: true, subtree: true });
    }

    /**
     * Caches YouTube's sidebar margin (guide-persistent-and-visible vs mini-guide-visible)
     * in localStorage so #YTBSP starts at the right horizontal offset on future page loads
     * instead of jumping once ytd-app finishes booting.
     */
    private observeSidebarMargin(): void {
        const ytdApp = document.querySelector(YT_APP);
        if (!ytdApp) {
            return;
        }
        const recordMargin = (): boolean => {
            let margin: string | null = null;
            if (ytdApp.hasAttribute("guide-persistent-and-visible")) {
                margin = "240px";
            } else if (ytdApp.hasAttribute("mini-guide-visible")) {
                margin = "var(--ytd-mini-guide-width, 72px)";
            }
            if (!margin) {
                return false;
            }
            try {
                if (localStorage.getItem("YTBSP_sidebarMargin") !== margin) {
                    localStorage.setItem("YTBSP_sidebarMargin", margin);
                }
            } catch {
                // ignore storage errors
            }
            return true;
        };
        if (recordMargin()) {
            return;
        }
        const attrObserver = new MutationObserver(() => {
            if (recordMargin()) {
                attrObserver.disconnect();
            }
        });
        attrObserver.observe(ytdApp, { attributes: true, attributeFilter: ["guide-persistent-and-visible", "mini-guide-visible"] });
    }

    addPageChangeListener(callback: () => void): void {
        this.onPageChangeCallbackList.push(callback);
    }

    addToggleFullscreenListener(callback: (isFullscreen: boolean) => void): void {
        this.onToggleFullscreenCallbackList.push(callback);
    }

    addDocumentReadyListener(callback: () => void): void {
        if (this.isDocumentReady) {
            callback();
        } else {
            this.onDocumentReadyCallbackList.push(callback);
        }
    }

    /**
     * Calls onVisible whenever the element enters the viewport
     * (or comes within screenThreshold pixels of it).
     * Used for lazy-loading without scroll listeners and forced layouts.
     */
    observeInView(element: Element, onVisible: () => void): void {
        this.inViewCallbacks.set(element, onVisible);
        this.getInViewObserver().observe(element);
    }

    unobserveInView(element: Element): void {
        if (this.inViewObserver) {
            this.inViewObserver.unobserve(element);
        }
        this.inViewCallbacks.delete(element);
    }

    private setStyleElement(id: string, cssText: string): void {
        let css = document.getElementById(id) as HTMLStyleElement | null;
        if (!css) {
            css = document.createElement("style");
            css.id = id;
            (document.head || document.documentElement).appendChild(css);
        }
        if (css.textContent !== cssText) {
            css.textContent = cssText;
        }
    }

    updateNativeStyleRuleModifications(state?: PageState) {
        this.setStyleElement("ytbsp-yt-css", getStyleRulesForPageState(state ? state : getPageState()));
    }

    updateHideNativeStyle(hideNative: boolean) {
        const existing = document.getElementById("ytbsp-hideNative-css");
        if (hideNative) {
            this.setStyleElement(
                "ytbsp-hideNative-css",
                YT_START_PAGE_BODY + "{display: none!important;}" +
                YT_HOMEPAGE_SKELETON + "{display: none!important;}" +
                "body.lock-scrollbar{position: static!important; overflow: auto!important;}"
            );
        } else {
            existing?.remove();
            // TODO: Workaround: After a switch back to the native page thumbnails won't load.
            setTimeout(() => {
                window.dispatchEvent(new Event("resize"));
            }, 200);
        }
    }

    addThumbnailEnlargeCss() {
        const enlargeFactorNative = configService.getConfig().enlargeFactorNative;
        if (1 >= enlargeFactorNative) {
            return;
        }
        const altBorderColor = "#737373";
        const enlargeDelay = configService.getConfig().enlargeDelay;
        this.setStyleElement(
            "ytbsp-css-thumb",
            `ytd-thumbnail.ytd-grid-video-renderer:hover,
            ytd-thumbnail.ytd-compact-video-renderer:hover {
            transform: scale(${enlargeFactorNative});
            border: solid ${enlargeFactorNative / 2.0}px ${altBorderColor};
            padding: 0px; z-index: 2;
            transition-delay: ${enlargeDelay}ms;
        }
        ytd-thumbnail { padding: ${enlargeFactorNative / 2.0}px }
        #video-title { width: 200px; }
        #scroll-container.yt-horizontal-list-renderer { overflow: visible; }`
        );
    }

    isDarkModeEnabled(): boolean {
        const color = getComputedStyle(document.documentElement).backgroundColor.match(/\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/ug);
        const dark = document.documentElement.getAttribute("dark");
        return dark !== null || (color && 384 > (parseInt(color[1], 10) + parseInt(color[2], 10) + parseInt(color[3], 10)));
    }

    showNative(): void {
        this.updateHideNativeStyle(false);
    }

    hideNative(): void {
        this.updateHideNativeStyle(true);
    }

    toggleGuide(): void {
        const ytdApp = document.querySelector(YT_APP) as unknown as YTApp;
        ytdApp["fire"]("yt-guide-toggle", {});
        // Workaround: Opening the overlay guide drawer on /watch locks body scrolling.
        setTimeout(() => {
            document.body.classList.remove("lock-scrollbar");
            document.body.style.removeProperty("top");
            document.body.style.overflow = "auto";
        }, 200);
    }

    addToQueue(id: string): void {
        const ytdApp = document.querySelector(YT_APP) as unknown as YTApp;
        const queueEventArg = {
            "commandMetadata": {"webCommandMetadata": {"url": "/service_ajax", "sendPost": true}},
            "signalServiceEndpoint": {
                "signal": "CLIENT_SIGNAL",
                "actions": [
                    {
                        "addToPlaylistCommand": {
                            "openMiniplayer": true,
                            "videoId": id,
                            "listType": "PLAYLIST_EDIT_LIST_TYPE_QUEUE",
                            "onCreateListCommand": {
                                "commandMetadata": {
                                    "webCommandMetadata": {
                                        "url": "/service_ajax",
                                        "sendPost": true,
                                        "apiUrl": "/youtubei/v1/playlist/create"
                                    }
                                },
                                "createPlaylistServiceEndpoint": {
                                    "videoIds": [id],
                                    "params": "CAQ%3D"
                                }
                            },
                            "videoIds": [id]
                        }
                    }
                ]
            }
        };
        const QueueEventRequest = {
            args: [document.querySelector("ytd-menu-service-item-renderer.style-scope.ytd-menu-popup-renderer"), queueEventArg],
            actionName: "yt-service-request",
            disableBroadcast: false,
            optionalAction: false,
            returnValue: []
        };
        ytdApp["fire"]("yt-action", QueueEventRequest);
    }

    navigateToVideo(id: string): void {
        // An active miniplayer competes with the navigation: its deactivation
        // triggers YouTube's own navigation back to the miniplayer video.
        // Close it before navigating to the new video.
        this.setMiniplayerActive(false);
        const endpointData = {
            "commandMetadata": {
                "webCommandMetadata": {
                    "url": `/watch?v=${id}`,
                    "webPageType": "WEB_PAGE_TYPE_WATCH",
                    "rootVe": 3832
                }
            },
            "watchEndpoint": {
                "videoId": id,
                "nofollow": true
            }
        };

        // TODO: retry is a workaround for navigation where only the player updates and the pages
        //       stays on another videos information.
        const tryNavigate = () => {
            const videoIdRegex = /v=([^&]{11})/u.exec(location.href);
            const videoId = videoIdRegex ? videoIdRegex[1] : null;
            if (videoId != id) {
                const ytdApp = document.querySelector(YT_APP) as unknown as YTApp | null;
                ytdApp?.handleNavigate({
                    "command": endpointData,
                    "type": 0
                });
            } else {
                if (this.navigateInterval) {
                    clearInterval(this.navigateInterval);
                    this.navigateInterval = null;
                }
            }
        };
        if (this.navigateInterval) {
            clearInterval(this.navigateInterval);
        }
        this.navigateInterval = setInterval(tryNavigate, 500);
    }

    /**
     * Whether YouTube's miniplayer is active. YouTube's hotkey manager used to
     * expose isMiniplayerActive(), but newer versions dropped it, so fall back
     * to the DOM state.
     */
    isMiniplayerActive(): boolean {
        const manager = this.getHotkeyManager() as unknown as Partial<YTHotKeyManager> | null;
        if (manager && typeof manager.isMiniplayerActive === "function") {
            return manager.isMiniplayerActive();
        }
        const miniplayer = document.querySelector("ytd-miniplayer");
        return miniplayer !== null &&
            (miniplayer.hasAttribute("active") || miniplayer.hasAttribute("miniplayer-active"));
    }

    setMiniplayerActive(on: boolean): void {
        if (this.isMiniplayerActive() === on) {
            return;
        }
        const manager = this.getHotkeyManager() as unknown as Partial<YTHotKeyManager> | null;
        if (manager && typeof manager.toggleMiniplayer === "function") {
            manager.toggleMiniplayer();
        }
    }

    getHotkeyManager(): Element | null {
        return document.querySelector(YT_HOTKEY_MANAGER);
    }

    getChannelId(): string | undefined {
        let channelId = this.getChannelIdFromLink(YT_CHANNEL_LINK);
        if (channelId == undefined) {
            channelId = this.getChannelIdFromLink(YT_CHANNEL_LINK_ALT);
        }
        return channelId;
    }

    /**
     * Installs a YouTube class popup element to use as a dummy reference when
     * executing events on the YouTube App class (#YT_APP).
     */
    private installDummyPopup() {
        const dummyContainer = document.createElement("div");
        dummyContainer.style.display = "none";
        dummyContainer.id = "ytbsp-popup-menu-dummy";
        const menuItem = document.createElement("ytd-menu-service-item-renderer");
        menuItem.className = "style-scope ytd-menu-popup-renderer";
        menuItem.setAttribute("role", "menuitem");
        menuItem.setAttribute("use-icons", "");
        menuItem.setAttribute("tabindex", "-1");
        menuItem.setAttribute("aria-selected", "false");
        const paperItem = document.createElement("paper-item");
        paperItem.className = "style-scope ytd-menu-service-item-renderer";
        paperItem.setAttribute("role", "option");
        paperItem.setAttribute("tabindex", "0");
        paperItem.setAttribute("aria-disabled", "false");
        menuItem.appendChild(paperItem);
        dummyContainer.appendChild(menuItem);
        document.body.appendChild(dummyContainer);
    }

    private getChannelIdFromLink(elementSelector: string): string | undefined {
        const link = document.querySelector(elementSelector);
        const href = link?.getAttribute("href");
        if (href) {
            const result = /\/channel\/([^&]*)/u.exec(href);
            return result != null ? result[1] : undefined;
        }
        return undefined;
    }

    // Created lazily so the screenThreshold config is loaded by the time it is needed.
    private getInViewObserver(): IntersectionObserver {
        if (!this.inViewObserver) {
            this.inViewObserver = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        const callback = this.inViewCallbacks.get(entry.target);
                        if (callback) {
                            callback();
                        }
                    }
                });
            }, {"rootMargin": `${configService.getConfig().screenThreshold}px 0px`});
        }
        return this.inViewObserver;
    }

    private handlePageChange() {
        const currentHref = document.location.href;
        if (this.oldHref !== currentHref) {
            this.oldHref = currentHref;
            this.onPageChangeCallbackList.forEach(callback => {
                callback();
            });
        }
    }

    private handleFullscreenChange() {
        const isFullscreenNow = null !== document.fullscreenElement;
        if (isFullscreenNow !== this.isFullscreen) {
            this.isFullscreen = isFullscreenNow;
            this.onToggleFullscreenCallbackList.forEach(callback => {
                callback(this.isFullscreen);
            });
        }
    }
}

const pageService = new PageService();
export default pageService;
