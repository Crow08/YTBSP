import $ from "jquery";
import Subscription from "../Model/Subscription";
import Video from "../Model/Video";
import configService from "../Services/ConfigService";
import dataService, { SortPosition } from "../Services/DataService";
import pageService from "../Services/PageService";
import queueService from "../Services/QueueService";
import ytpl, { getClientVersion } from "../ytpl";
import ytsub from "../ytsub";
import Component from "./Component";
import SubComponent, { subComponentByElement } from "./SubComponent";
import { videoComponentByElement } from "./VideoComponent";

const UNSUBSCRIBED_GRACE_DAYS = 7;
// Prefetch playlists for the top cached subscriptions in parallel with /feed/channels
// so above-the-fold rows render significantly earlier.
const PREFETCH_TOP_COUNT = 6;
// Render the first screenful of subscriptions strictly top-to-bottom to prevent CLS.
const ORDERED_INITIAL_ROWS = 8;

interface VideoLoadingJob {
    subComp: SubComponent;
    prefetched?: Promise<Video[]>;
    waitBeforeRender?: Promise<void>;
    onSettled?: () => void;
}

export default class SubListComponent extends Component {

    videoLoadingExecutions = 0;
    videoLoadingQueue: VideoLoadingJob[] = [];
    initializedSubscriptions = 0;
    private subList: JQuery;
    private toggleSortBtn: JQuery;
    private subComponents: SubComponent[] = [];
    private sortMode = false;
    private loadingProgress: JQuery<HTMLElement>;
    private prefetchedPlaylists = new Map<string, Promise<Video[]>>();

    constructor() {
        super($("<div/>", {"id": "ytbsp-subsWrapper"}));
        const strip = $("<div/>", {"id": "ytbsp-subsMenuStrip"});
        strip.append($("<button/>", {
            "id": "ytbsp-startQueue",
            "class": "ytbsp-func",
            "html": this.createChip("Start watching")
        }).click(() => this.startQueue()));
        strip.append($("<button/>", {
            "id": "ytbsp-removeAllVideos",
            "class": "ytbsp-func",
            "html": this.createChip("Remove all videos")
        }).click(() => this.removeAllVideos()));
        strip.append($("<button/>", {
            "id": "ytbsp-resetAllVideos",
            "class": "ytbsp-func",
            "html": this.createChip("Reset all videos")
        }).click(() => this.resetAllVideos()));
        this.toggleSortBtn = $("<button/>", {
            "id": "ytbsp-toggleSortMode",
            "class": "ytbsp-func",
            "html": this.createChip("Sort subscriptions")
        }).click(() => {
            this.toggleSortMode();
        });
        strip.append(this.toggleSortBtn);
        // Place loading counter at the right end so width changes and hiding never shift the buttons.
        this.loadingProgress = $("<div/>", {
            "id": "ytbsp-loadingProgress",
            "class": "ytbsp-func",
            "html": "(0/0)"
        });
        strip.append(this.loadingProgress);
        this.component.append(strip);
        this.subList = $("<ul/>", {"id": "ytbsp-subsList"});
        this.component.append(this.subList);
        this.installDelegatedListeners();

        this.prefetchTopCachedPlaylists();
        ytsub().then((result) => this.initSubs(result.subscriptions, result.complete)).catch((err) => console.error(err));

        dataService.addReorderListener((subs) => this.updateSubOrder(subs));
    }

    removeAllVideos(): void {
        this.subComponents.forEach(subComp => {
            subComp.subRemoveAllVideos();
        });
    }

    startQueue(): void {
        if (queueService.getStartVideoId() == null) {
            alert("Queue is empty, let me choose a video for you!");
            //get rolled boy!
            pageService.navigateToVideo("dQw4w9WgXcQ");
            return;
        }
        pageService.navigateToVideo(queueService.getStartVideoId());
        queueService.resetStartVideoId();
    }

    resetAllVideos(): void {
        this.subComponents.forEach(subComp => {
            subComp.subResetAllVideos();
        });
    }

    updateAllSubs(): Promise<void[]> {
        const subPromiseList = [];
        this.initializedSubscriptions = 0;

        this.subComponents.forEach((comp) => {
            subPromiseList.push(this.registerVideoLoadingJob({subComp: comp}));
        });
        return Promise.all<void>(subPromiseList);
    }

    updateLoadingProgress() {
        ++this.initializedSubscriptions;
        this.loadingProgress.html(`(${this.initializedSubscriptions}/${this.subComponents.length})`);
        if (this.initializedSubscriptions == this.subComponents.length) {
            this.loadingProgress.hide();
        }
    }

    private prefetchTopCachedPlaylists(): void {
        if (!getClientVersion()) {
            return;
        }
        const config = configService.getConfig();
        const cachedSubs = dataService.getSubscriptions();
        const count = Math.min(PREFETCH_TOP_COUNT, cachedSubs.length);
        for (let i = 0; i < count; i++) {
            const channelId = cachedSubs[i].channelId;
            if (!channelId) {
                continue;
            }
            const playlistId = channelId.replace(/^UC/u, "UU");
            const promise = ytpl(playlistId, {
                limit: config.maxVideosPerSub,
                hideShorts: config.hideShorts[channelId]
            });
            // Prevent unhandled rejection if channel turns out unsubscribed before initSubs consumes it.
            promise.catch(() => undefined);
            this.prefetchedPlaylists.set(channelId, promise);
        }
    }

    private initSubs(newSubs: Subscription[], complete: boolean): void {
        const newSubsById = new Map<string, Subscription>();
        for (const sub of newSubs) {
            newSubsById.set(sub.channelId, sub);
        }

        const orderedSubs: Subscription[] = [];
        // Copy: handleMissingSubscription may remove entries from the underlying array while iterating.
        const cachedSubs = [...dataService.getSubscriptions()];
        cachedSubs.forEach(cachedSub => {
            const newSub = newSubsById.get(cachedSub.channelId);
            if ("undefined" === typeof newSub) {
                this.handleMissingSubscription(cachedSub, complete);
                return;
            }
            // Channel is (still) subscribed: end a running unsubscribe grace period.
            cachedSub.missingSince = undefined;
            newSub.updateSubscription(cachedSub);
            orderedSubs.push(newSub);
            newSubsById.delete(cachedSub.channelId);
        });
        // Only subs without cache left here:
        newSubsById.forEach(newSub => {
            orderedSubs.push(newSub);
        });

        const fragment = document.createDocumentFragment();
        const createdComponents: SubComponent[] = [];
        for (let i = 0; i < orderedSubs.length; i++) {
            const sub = orderedSubs[i];
            dataService.upsertSubscription(sub.channelId, () => sub, true);
            // Eagerly load thumbnails (with fetchpriority="high") for the top prefetched rows.
            const subComp = new SubComponent(sub, i < PREFETCH_TOP_COUNT);
            this.subComponents.push(subComp);
            createdComponents.push(subComp);
            const el = subComp.component.get(0);
            if (el) {
                fragment.appendChild(el);
            }
        }
        this.subList.get(0)?.appendChild(fragment);

        // Create top-to-bottom render barriers for the first few rows so above-the-fold
        // rows never jump downward when an earlier row finishes after a later one.
        const orderedCount = Math.min(ORDERED_INITIAL_ROWS, createdComponents.length);
        const rowDonePromises: Promise<void>[] = [];
        const rowDoneResolvers: (() => void)[] = [];
        for (let i = 0; i < orderedCount; i++) {
            rowDonePromises.push(new Promise<void>((resolve) => {
                rowDoneResolvers.push(resolve);
            }));
        }

        for (let i = 0; i < createdComponents.length; i++) {
            const subComp = createdComponents[i];
            const prefetched = this.prefetchedPlaylists.get(subComp.channelId);
            this.prefetchedPlaylists.delete(subComp.channelId);
            const waitBeforeRender = i > 0 && i < orderedCount ? rowDonePromises[i - 1] : undefined;
            const onSettled = i < orderedCount ? rowDoneResolvers[i] : undefined;
            void this.registerVideoLoadingJob({subComp, prefetched, waitBeforeRender, onSettled});
        }
        this.prefetchedPlaylists.clear();
    }

    /**
     * Handles a cached subscription missing from the subscription list response.
     * Once the channel has been missing for a whole grace period, it will be deleted.
     */
    private handleMissingSubscription(cachedSub: Subscription, complete: boolean): void {
        const channelDescription = `${cachedSub.channelId} (${cachedSub.channelName ?? "?"})`;
        if (!complete) {
            console.info(`Channel ${channelDescription} missing from partial subscription list response, keeping cached data.`);
            return;
        }
        if ("number" !== typeof cachedSub.missingSince) {
            console.info(`Channel ${channelDescription} missing from subscription list, keeping cached data for a grace period.`);
            dataService.upsertSubscription(cachedSub.channelId, () => {
                cachedSub.missingSince = Date.now();
                return cachedSub;
            });
            return;
        }
        if (Date.now() - cachedSub.missingSince > UNSUBSCRIBED_GRACE_DAYS * 24 * 60 * 60 * 1000) {
            console.info(`Channel ${channelDescription} missing from subscription list since ${new Date(cachedSub.missingSince).toISOString()}, deleting cached data.`);
            dataService.removeSubscription(cachedSub.channelId);
            return;
        }
        console.info(`Channel ${channelDescription} still in unsubscribe grace period, keeping cached data.`);
    }

    private updateSubOrder(subs: Subscription[]) {
        const byChannelId = new Map(this.subComponents.map(comp => [comp.channelId, comp]));
        const fragment = document.createDocumentFragment();
        for (const sub of subs) {
            const subComponent = byChannelId.get(sub.channelId);
            const el = subComponent?.component.get(0);
            if (el) {
                fragment.appendChild(el);
            }
        }
        this.subList.get(0)?.appendChild(fragment);
    }

    private toggleSortMode() {
        this.sortMode = !this.sortMode;
        this.subList.get(0)?.classList.toggle("ytbsp-sortMode", this.sortMode);
        this.toggleSortBtn.html(this.createChip(this.sortMode ? "Finish sorting subscriptions" : "Sort subscriptions"));
    }

    /**
     * This will load Videos for a SubComponent with a limit on simultaneous requests.
     * A maximum of Config.maxSimSubLoad requests will be executed simultaneously.
     * The returned Promise of this function does not indicate if the queued SubComponent is loaded but rather
     * if the process of this request is still ongoing.
     * If a request is queued this functions Promise will immediately resolve, but the earlier requests that caused
     * the queueing will finish the job and resolve afterward.
     */
    private registerVideoLoadingJob(job: VideoLoadingJob): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            if (this.videoLoadingExecutions < configService.getConfig().maxSimSubLoad) {
                const loadingProcess = job.subComp.reloadSubVideos(job.prefetched, job.waitBeforeRender);
                ++this.videoLoadingExecutions;
                // Continue on failure as well: the slot must be freed and the
                // queue drained even if a single subscription fails to load.
                loadingProcess.catch(err => console.error(err)).then(() => {
                    job.onSettled?.();
                    --this.videoLoadingExecutions;
                    this.updateLoadingProgress();
                    if (this.videoLoadingQueue.length > 0) {
                        const nextJob = this.videoLoadingQueue.shift();
                        this.registerVideoLoadingJob(nextJob).then(resolve).catch(reject);
                    } else {
                        resolve();
                    }
                });
            } else {
                this.videoLoadingQueue.push(job);
                resolve();
            }
        });
    }

    private installDelegatedListeners(): void {
        const listEl = this.subList.get(0);
        if (!listEl) {
            return;
        }
        const sortMap: Record<string, SortPosition> = {
            top: SortPosition.TOP,
            up: SortPosition.UP,
            down: SortPosition.DOWN,
            bottom: SortPosition.BOTTOM
        };

        listEl.addEventListener("click", (event: MouseEvent) => {
            const target = event.target as Element | null;
            if (!target) {
                return;
            }
            const videoEl = target.closest(".ytbsp-video-item");
            if (videoEl) {
                const videoComp = videoComponentByElement.get(videoEl);
                if (!videoComp) {
                    return;
                }
                if (target.closest(".ytbsp-x")) {
                    event.preventDefault();
                    videoComp.onRemoveClick();
                } else if (target.closest(".ytbsp-seenMarker")) {
                    videoComp.onAddToQueueClick();
                } else if (target.closest(".ytbsp-clip, .ytbsp-title")) {
                    videoComp.onOpenVideoClick(event);
                }
                return;
            }
            const subEl = target.closest(".ytbsp-subscription");
            if (!subEl) {
                return;
            }
            const subComp = subComponentByElement.get(subEl);
            if (!subComp) {
                return;
            }
            const sortBtn = target.closest<HTMLElement>(".ytbsp-sortBtn");
            if (sortBtn) {
                const dir = sortMap[sortBtn.dataset.sort];
                if ("undefined" !== typeof dir) {
                    dataService.reorderSubscriptions(subComp.channelId, dir);
                }
                return;
            }
            if (target.closest(".ytbsp-subShowMore")) {
                subComp.subShowMore();
            } else if (target.closest(".ytbsp-subRemoveAllVideos")) {
                subComp.subRemoveAllVideos();
            } else if (target.closest(".ytbsp-subResetAllVideos")) {
                subComp.subResetAllVideos();
            } else if (target.matches("input.ytbsp-showShorts")) {
                subComp.toggleHideShorts();
            }
        });

        listEl.addEventListener("mouseover", (event: MouseEvent) => {
            const target = event.target as Element | null;
            const related = event.relatedTarget as Element | null;
            const videoEl = target?.closest(".ytbsp-video-item");
            if (!videoEl) {
                return;
            }
            const videoComp = videoComponentByElement.get(videoEl);
            if (!videoComp) {
                return;
            }
            if (target.closest(".ytbsp-x")) {
                videoComp.onHoverClose();
            } else {
                const clipEl = target.closest(".ytbsp-clip");
                if (clipEl && (!related || !clipEl.contains(related))) {
                    videoComp.onClipEnter();
                }
            }
        });

        listEl.addEventListener("mouseout", (event: MouseEvent) => {
            const target = event.target as Element | null;
            const related = event.relatedTarget as Element | null;
            const videoEl = target?.closest(".ytbsp-video-item");
            if (!videoEl) {
                return;
            }
            const videoComp = videoComponentByElement.get(videoEl);
            if (!videoComp) {
                return;
            }
            const clipEl = target.closest(".ytbsp-clip");
            if (clipEl && (!related || !clipEl.contains(related))) {
                videoComp.onClipLeave();
            }
            if (!related || !videoEl.contains(related)) {
                videoComp.onItemLeave();
            }
        });
    }

    private createChip(text: string) {
        return `<div class="ytbsp-chip-btn">
            ${text}
            </div>`;
    }
}
