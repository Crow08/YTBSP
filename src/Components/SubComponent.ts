import $ from "jquery";
import Subscription from "../Model/Subscription";
import Video from "../Model/Video";
import configService from "../Services/ConfigService";
import dataService from "../Services/DataService";
import ytpl from "../ytpl";
import Component from "./Component";
import * as ComponentUtils from "./ComponentUtils";
import { Loader } from "./ComponentUtils";
import VideoComponent from "./VideoComponent";

const VIDEO_LIST_CONFIG_KEYS = ["maxVideosPerRow", "maxVideosPerSub", "hideOlderVideos", "videoDecomposeTime"];

// Delegated lookup map from .ytbsp-subscription element to its SubComponent instance.
export const subComponentByElement = new WeakMap<Element, SubComponent>();

export default class SubComponent extends Component {
    channelId: string;
    private eagerThumbs: boolean;
    private videoList: JQuery;
    private videoComponents: VideoComponent[] = [];
    private videoComponentMap: Map<string, VideoComponent> = new Map();
    private lastRenderedMaxPerRow = -1;
    private loader: Loader;

    private isExpanded: boolean;
    private expandButton: JQuery;
    private videosInitialized: boolean = false;

    private removeShorts: boolean = false;

    constructor(sub: Subscription, eagerThumbs = false) {
        super($("<li/>", {"class": "ytbsp-subscription"}));
        this.channelId = sub.channelId;
        this.eagerThumbs = eagerThumbs;
        const menuStrip = $("<div/>", {"class": "ytbsp-subMenuStrip"});
        this.expandButton = $("<button/>", {"class": "ytbsp-func ytbsp-subShowMore", "html": "Show more"});
        menuStrip.append($("<div/>", {"css": {"float": "right"}})
            .append($("<button/>", {"class": "ytbsp-func ytbsp-sortBtn ytbsp-suborderTop", "data-sort": "top", "html": "⭱"}))
            .append($("<button/>", {"class": "ytbsp-func ytbsp-sortBtn ytbsp-suborderTop", "data-sort": "up", "html": "⭡"}))
            .append($("<button/>", {"class": "ytbsp-func ytbsp-sortBtn ytbsp-suborderBottom", "data-sort": "down", "html": "⭣"}))
            .append($("<button/>", {"class": "ytbsp-func ytbsp-sortBtn ytbsp-suborderBottom", "data-sort": "bottom", "html": "⭳"}))
            .append($("<label/>", {
                "for": "ytbsp_shoShorts_" + this.channelId,
                "class": "ytbsp-func ytbsp-showShorts",
                "html": "Hide Shorts:"
            }))
            .append($("<input/>", {
                "id": "ytbsp_shoShorts_" + this.channelId,
                "class": "ytbsp-func ytbsp-showShorts",
                "type": "checkbox",
                "checked": configService.getConfig().hideShorts[this.channelId]
            }))
            .append($("<button/>", {"class": "ytbsp-func ytbsp-subRemoveAllVideos", "html": "Remove all"}))
            .append($("<button/>", {"class": "ytbsp-func ytbsp-subResetAllVideos", "html": "Reset all"}))
            .append(this.expandButton));
        this.loader = ComponentUtils.getLoader(`loader_${sub.channelId}`);
        menuStrip.append(this.loader.component);
        menuStrip.append($("<h3/>", {"class": "ytbsp-subTitle"}).append($("<a/>", {"href": sub.channelUrl}).append(sub.channelName)));
        this.component.append(menuStrip);
        this.videoList = $("<ul/>", {"class": "ytbsp-subVideos"});
        this.component.append(this.videoList);

        const rootEl = this.component.get(0);
        if (rootEl) {
            subComponentByElement.set(rootEl, this);
        }

        this.updateHiddenState();
    }

    private static moveVideoComponent(arr: VideoComponent[], oldIndex: number, newIndex: number): VideoComponent[] {
        if (newIndex >= arr.length) {
            let k = newIndex - arr.length + 1;
            while (k--) {
                arr.push(undefined);
            }
        }
        arr.splice(newIndex, 0, arr.splice(oldIndex, 1)[0]);
        return arr;
    }

    // Function to remove all videos.
    subRemoveAllVideos(): void {
        dataService.removeAllVideos(this.channelId);
    }

    // Function to reset all videos.
    subResetAllVideos(): void {
        dataService.resetAllVideos(this.channelId);
    }

    // Function to show more.
    subShowMore(): void {
        this.isExpanded = !this.isExpanded;
        if (this.isExpanded) {
            this.expandButton.text("Show less");
        } else {
            this.expandButton.text("Show more");
        }
        this.updateVideoList();
    }

    // Fetches and rebuilds subscription row based on updated videos.
    reloadSubVideos(prefetched?: Promise<Video[]>, waitBeforeRender?: Promise<void>): Promise<void> {
        if (!this.videosInitialized) {
            return this.initVideos(prefetched, waitBeforeRender);
        }
        this.loader.showLoader();
        const config = configService.getConfig();
        const request = prefetched ?? ytpl(dataService.getSubscription(this.channelId).playlistId, {
            limit: config.maxVideosPerSub,
            hideShorts: config.hideShorts[this.channelId]
        });
        return request
            .then(async (response) => {
                this.processRequestVideos(response);
                if (waitBeforeRender) {
                    await waitBeforeRender;
                }
                this.updateVideoList();
            })
            .finally(() => {
                this.loader.hideLoader();
            });
    }

    initVideos(prefetched?: Promise<Video[]>, waitBeforeRender?: Promise<void>): Promise<void> {
        this.videosInitialized = true;
        return this.reloadSubVideos(prefetched, waitBeforeRender).then(() => {
            configService.addChangeListener((_config, changedKeys) => {
                if (!changedKeys || VIDEO_LIST_CONFIG_KEYS.some(key => changedKeys.has(key))) {
                    this.updateVideoList();
                } else if (changedKeys.has("hideEmptySubs")) {
                    this.updateHiddenState();
                }
            });
            dataService.addSubscriptionChangeListener(this.channelId, () => this.updateVideoList());
        }).catch((error) => {
            console.error(`Failed to (re-)load playlist for channel: ${this.channelId}`, error);
        });
    }

    // (Re-)Build the list of videos.
    updateVideoList(): void {
        const config = configService.getConfig();
        const limit = this.isExpanded ? config.maxVideosPerSub : config.maxVideosPerRow;
        const maxPerRow = config.maxVideosPerRow;
        const videoListElement = this.videoList.get(0);
        if (!videoListElement) {
            return;
        }

        const now = Date.now();
        const newVideoComponents: VideoComponent[] = [];
        const videos = dataService.getSubscription(this.channelId).videos;

        for (let i = 0; i < videos.length && newVideoComponents.length < limit; i++) {
            const video = videos[i];
            if (video.title === undefined || video.removed || this.isVideoHidden(video, now, config.hideOlderVideos, config.videoDecomposeTime)) {
                continue;
            }
            let videoComponent = this.videoComponentMap.get(video.id);
            if ("undefined" === typeof videoComponent) {
                videoComponent = new VideoComponent(video, this.channelId, this.eagerThumbs && newVideoComponents.length < maxPerRow);
            } else {
                videoComponent.update(video);
            }
            newVideoComponents.push(videoComponent);
        }

        const sameLayout =
            this.lastRenderedMaxPerRow === maxPerRow &&
            newVideoComponents.length === this.videoComponents.length &&
            newVideoComponents.every((comp, idx) => comp === this.videoComponents[idx]);

        if (!sameLayout) {
            const fragment = document.createDocumentFragment();
            for (let i = 0; i < newVideoComponents.length; i++) {
                const element = newVideoComponents[i].component.get(0);
                if (!element) {
                    continue;
                }
                fragment.appendChild(element);
                if ((i + 1) % maxPerRow === 0) {
                    const br = document.createElement("br");
                    br.className = "ytbsp-row-break";
                    fragment.appendChild(br);
                }
            }

            videoListElement.replaceChildren(fragment);

            // Remove any unused components from the map.
            const newVideoComponentMap = new Map(newVideoComponents.map(component => [component.videoId, component]));
            this.videoComponentMap.forEach((component, videoId) => {
                if (!newVideoComponentMap.has(videoId)) {
                    component.dispose();
                }
            });
            this.videoComponentMap = newVideoComponentMap;
            this.videoComponents = newVideoComponents;
            this.lastRenderedMaxPerRow = maxPerRow;
        }

        this.updateHiddenState();
    }

    // Calculate how old the video is and if it's too old.
    isVideoOld(pubdate: Date, now = Date.now(), decomposeDays = configService.getConfig().videoDecomposeTime): boolean {
        if (pubdate === undefined || pubdate === null) {
            return false;
        }
        return ((now - pubdate.getTime()) / (1000 * 3600 * 24)) > decomposeDays;
    }

    private isVideoHidden(video: Video, now: number, hideOlderVideos: boolean, decomposeDays: number): boolean {
        return hideOlderVideos && this.isVideoOld(video.pubDate, now, decomposeDays);
    }

    // Hides subscription if needed via CSS class to avoid getComputedStyle forced reflows.
    private updateHiddenState(): void {
        const shouldHide = this.videoComponents.length === 0 && configService.getConfig().hideEmptySubs;
        this.component[0]?.classList.toggle("ytbsp-hidden", shouldHide);
    }

    private processRequestVideos(response: Video[]): void {
        dataService.markSubscriptionFetched(this.channelId);
        dataService.applyRemovedBoundary(this.channelId, response);
        if (this.removeShorts === true) {
            this.removeShorts = false;
            // Find removed shorts videos:
            dataService.getVideos(this.channelId).forEach((oldVideo) => {
                const foundIndex = response.findIndex((vid) => vid.id === oldVideo.id);
                if (foundIndex === -1) {
                    console.log("found:" + oldVideo.title);
                    dataService.upsertVideo(oldVideo.id, video => {
                        video.removed = true;
                        return video;
                    }, false, this.channelId);
                }
            });
        }
        dataService.mergeFetchedVideos(this.channelId, response);
        dataService.pruneStaleVideos(this.channelId, response.map((responseItem) => responseItem.id));
        dataService.compactRemovedVideos(this.channelId, response);
    }

    toggleHideShorts() {
        const hideShorts = {...configService.getConfig().hideShorts};
        const hideShort = hideShorts[this.channelId];
        hideShorts[this.channelId] = !hideShort;
        configService.updateConfig({hideShorts: hideShorts});
        this.removeShorts = !hideShort;
        this.reloadSubVideos().catch(console.error);
    }
}
