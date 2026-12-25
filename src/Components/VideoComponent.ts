import $ from "jquery";
import Video from "../Model/Video";
import configService from "../Services/ConfigService";
import dataService from "../Services/DataService";
import pageService from "../Services/PageService";
import playerService from "../Services/PlayerService";
import queueService from "../Services/QueueService";
import getStoryboard, { Storyboard } from "../ytsb";
import Component from "./Component";
import ClickEvent = JQuery.ClickEvent;
import Timeout = NodeJS.Timeout;

// Time between preview frames; the storyboard frames themselves are several
// seconds of video apart, so this flips through the video's content.
const PREVIEW_FRAME_MS = 400;

// At most one yt-action listener may be active at a time,
// otherwise every opened video leaks a permanent document-level listener.
let activeOnYTAction: (e: CustomEvent) => void = null;

export default class VideoComponent extends Component {
    videoId: string;
    private channelId: string;
    private thumbItem: JQuery;
    private closeItem: JQuery;
    private addToQueueItem: JQuery;
    private titleItem: JQuery;
    private clipItem: JQuery;
    private enlargeTimeout: Timeout = null;
    private previewPrefetchTimeout: Timeout = null;
    private previewTimeout: Timeout = null;
    private previewInterval: Timeout = null;
    private previewItem: JQuery = null;
    private previewGeneration = 0;
    private uploadItem: JQuery;
    private durationItem: JQuery;

    constructor(video: Video, channelId: string) {
        super($("<li/>", {"class": "ytbsp-video-item"}));
        this.videoId = video.id;
        this.channelId = channelId;
        this.clipItem = $("<a/>", {"href": `/watch?v=${video.id}`, "class": "ytbsp-clip"});
        this.closeItem = $("<div/>", {"class": "ytbsp-x", "html": "X"});
        this.thumbItem = $("<img/>", {
            "class": "ytbsp-thumb",
            "alt": ""
        }).attr({
            "width": "160",
            "height": "90",
            "decoding": "async"
        });
        this.durationItem = $("<span/>", {"class": "ytbsp-duration", "html": video.duration ? video.duration : ""});
        this.titleItem = $("<a/>", {
            "href": `/watch?v=${video.id}`,
            "class": "ytbsp-title",
            "title": video.title,
            "html": video.title
        });
        const dateHtml = video.premiere ? `Premieres ${this.humanReadableDate(video.premiere)}` : `Uploaded ${video.uploaded} ago`;
        this.uploadItem = $("<p/>", {"class": "ytbsp-uploaded", "html": dateHtml});
        this.addToQueueItem = $("<span/>", {
            "class": "ytbsp-seenMarker",
            "html": "add to queue"
        });

        this.clipItem.mouseover(() => {
            this.startEnlargeTimeout();
            this.startPreviewTimeout();
        });
        this.clipItem.mouseleave(() => {
            this.abortEnlargeTimeout();
            this.abortPreviewTimeout();
        });
        this.closeItem.mouseover(() => this.abortEnlargeTimeout());
        this.component.mouseleave(() => {
            this.stopPreview();
            this.resetThumbnail();
        });


        this.component.append(this.clipItem
            .append(this.closeItem)
            .append(this.thumbItem)
            .append(this.durationItem));
        this.component.append(this.titleItem);
        this.component.append(this.uploadItem);
        this.component.append(this.addToQueueItem);
        if (video.premiere) {
            this.component.addClass("ytbsp-premiere");
        }

        // Register some events from this thumb.
        this.closeItem.click(() => {
            dataService.upsertVideo(video.id, (video) => {
                video.removed = true;
                return video;
            }, false, this.channelId);
        });

        // This adds clicked video to a magical invisible YouTube playlist.
        this.addToQueueItem.click(() => {
            pageService.addToQueue(video.id);
            queueService.setStartVideoId(video.id);
            this.addToQueueItem.css("color", "green");
            this.addToQueueItem.html("ADDED &#10003;");
        });

        this.clipItem.add(this.titleItem).add(this.closeItem).click((event) => this.handleOpenVideo(event));

        pageService.observeInView(this.component.get(0), () => this.loadThumbnail());
    }

    // Stops the in-view observation; must be called when the component is discarded.
    dispose(): void {
        this.stopPreview();
        pageService.unobserveInView(this.component.get(0));
    }

    private loadThumbnail(): void {
        const src = this.thumbItem.attr("src");
        if ("undefined" === typeof src || "" === src) {
            this.thumbItem.attr("src", dataService.getVideo(this.videoId, this.channelId).thumb);
        }
        // The thumbnail stays loaded, no need to keep observing.
        pageService.unobserveInView(this.component.get(0));
    }

    update(): void {
        const video = dataService.getVideo(this.videoId, this.channelId);
        this.durationItem.html(video.duration ? video.duration : "");
    }

    private handleOpenVideo(event: ClickEvent): void {
        event.preventDefault();
        if ((event.target as Element).classList.contains(this.closeItem.attr("class"))) {
            return;
        }
        this.stopPreview();

        function removeOnYTAction() {
            document.removeEventListener("yt-action", onYTAction);
            if (activeOnYTAction === onYTAction) {
                activeOnYTAction = null;
            }
        }

        function onYTAction(e: CustomEvent) {
            if ((e.detail["actionName"] === "yt-miniplayer-play-state-changed" && e.detail["args"][0] === true) ||
                (e.detail["actionName"] === "yt-deactivate-miniplayer-action")) {
                playerService.togglePictureInPicturePlayer(false);
                removeOnYTAction();
                window.scrollTo(0, 0);
            }

        }

        // The listener is only needed while the navigation to the video is in progress
        // (it cleans up an active miniplayer). Once the navigation has finished it must
        // be removed, otherwise it deactivates the miniplayer opened by the next
        // native/YTBSP page toggle, reverting the toggle.
        const onNavigateFinish = () => {
            window.removeEventListener("yt-navigate-finish", onNavigateFinish);
            removeOnYTAction();
        };

        if (activeOnYTAction) {
            document.removeEventListener("yt-action", activeOnYTAction);
        }
        activeOnYTAction = onYTAction;
        document.addEventListener("yt-action", onYTAction);
        window.addEventListener("yt-navigate-finish", onNavigateFinish);
        pageService.navigateToVideo(this.videoId);

    }

    // Enlarge thumbnail and load higher resolution image.
    private startEnlargeTimeout(): void {
        const enlargeFactor = configService.getConfig().enlargeFactor;
        if (1 >= enlargeFactor) {
            return;
        }
        if (this.closeItem.is(":hover")) {
            return;
        }

        if (null === this.enlargeTimeout) {
            this.enlargeTimeout = setTimeout(() => this.enlargeThumbnail(enlargeFactor), configService.getConfig().enlargeDelay);
        }
    }

    private enlargeThumbnail(enlargeFactor: number) {
        const info = $("p", this.component);
        this.thumbItem.attr("src", dataService.getVideo(this.videoId, this.channelId).thumbLarge);
        this.thumbItem.addClass("ytbsp-thumb-large");
        this.thumbItem.css("width", `${160 * enlargeFactor + 1}px`);
        this.thumbItem.css("height", `${90 * enlargeFactor + 1}px`);
        this.titleItem.addClass("ytbsp-title-large");
        this.titleItem.css("width", `${(160 * enlargeFactor) - 4}px`);
        this.titleItem.css("left", `${-(((160 * enlargeFactor) / 2) - 82)}px`);
        this.clipItem.addClass("ytbsp-clip-large");
        this.clipItem.css("width", `${(160 * enlargeFactor) + 4}px`);
        this.clipItem.css("height", `${(90 * enlargeFactor) + 4}px`);
        this.clipItem.css("left", `${-(((160 * enlargeFactor) / 2) - 82)}px`);
        info.hide();
    }

    // Reset thumbnail to original size
    private resetThumbnail(): void {
        if (1 >= configService.getConfig().enlargeFactor) {
            return;
        }
        this.abortEnlargeTimeout();

        const infos = $("p", this.component);
        this.thumbItem.removeClass("ytbsp-thumb-large");
        this.thumbItem.css("width", "");
        this.thumbItem.css("height", "");
        this.titleItem.removeClass("ytbsp-title-large");
        this.titleItem.css("width", "");
        this.titleItem.css("left", "");
        this.clipItem.removeClass("ytbsp-clip-large");
        this.clipItem.css("width", "");
        this.clipItem.css("height", "");
        this.clipItem.css("left", "");
        infos.show();
    }

    // Abort enlargement process if not already open.
    private abortEnlargeTimeout(): void {
        clearTimeout(this.enlargeTimeout);
        this.enlargeTimeout = null;
    }

    // Play a muted preview of the video after hovering the thumbnail for a while.
    private startPreviewTimeout(): void {
        const config = configService.getConfig();
        if (!config.hoverPreview) {
            return;
        }
        // Upcoming premieres have nothing to play yet.
        if (dataService.getVideo(this.videoId, this.channelId).premiere) {
            return;
        }
        if (null === this.previewTimeout && null === this.previewItem) {
            // Prefetch storyboard metadata slightly early so network latency overlaps the hover delay.
            const prefetchDelay = Math.min(config.enlargeDelay, config.previewDelay);
            if (prefetchDelay < config.previewDelay && null === this.previewPrefetchTimeout) {
                this.previewPrefetchTimeout = setTimeout(() => {
                    this.previewPrefetchTimeout = null;
                    void getStoryboard(this.videoId).catch(() => undefined);
                }, prefetchDelay);
            }
            this.previewTimeout = setTimeout(() => this.startPreview(), config.previewDelay);
        }
    }

    private async startPreview(): Promise<void> {
        if (null !== this.previewItem) {
            return;
        }
        const generation = this.previewGeneration;
        let storyboard: Storyboard;
        try {
            storyboard = await getStoryboard(this.videoId);
        } catch (error) {
            console.warn(`Could not load preview for ${this.videoId}:`, error);
            return;
        }
        // The mouse may have left while the storyboard was loading.
        if (null === storyboard || generation !== this.previewGeneration || null !== this.previewItem) {
            return;
        }
        this.previewItem = $("<div/>", {"class": "ytbsp-preview"});
        this.clipItem.append(this.previewItem);
        let frame = 0;
        this.renderPreviewFrame(storyboard, frame);
        this.previewInterval = setInterval(() => {
            frame = (frame + 1) % storyboard.frameCount;
            this.renderPreviewFrame(storyboard, frame);
        }, PREVIEW_FRAME_MS);
    }

    private renderPreviewFrame(storyboard: Storyboard, frame: number): void {
        const framesPerPage = storyboard.rows * storyboard.cols;
        const page = Math.floor(frame / framesPerPage);
        const index = frame % framesPerPage;
        const col = index % storyboard.cols;
        const row = Math.floor(index / storyboard.cols);
        this.previewItem.css({
            "background-image": `url("${storyboard.urlTemplate.replace("$M", String(page))}")`,
            "background-size": `${storyboard.cols * 100}% ${storyboard.rows * 100}%`,
            // With a sprite sheet of n tiles per axis, tile i sits at i/(n-1) in percent coordinates.
            "background-position": `${1 < storyboard.cols ? (col / (storyboard.cols - 1)) * 100 : 0}% ${1 < storyboard.rows ? (row / (storyboard.rows - 1)) * 100 : 0}%`
        });
        // Preload the next page so the page transition doesn't stall.
        if (index === framesPerPage - 1 && frame + 1 < storyboard.frameCount) {
            new Image().src = storyboard.urlTemplate.replace("$M", String(page + 1));
        }
    }

    private stopPreview(): void {
        this.previewGeneration++;
        this.abortPreviewTimeout();
        if (null !== this.previewInterval) {
            clearInterval(this.previewInterval);
            this.previewInterval = null;
        }
        if (null !== this.previewItem) {
            this.previewItem.remove();
            this.previewItem = null;
        }
    }

    private abortPreviewTimeout(): void {
        clearTimeout(this.previewPrefetchTimeout);
        this.previewPrefetchTimeout = null;
        clearTimeout(this.previewTimeout);
        this.previewTimeout = null;
    }

    private humanReadableDate(date: Date): string {
        const now = new Date();

        const startOfDay = (dt: Date) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
        const MS_PER_DAY = 24 * 60 * 60 * 1000;

        const diffDays = Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / MS_PER_DAY);

        const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const dateStr = date.toLocaleDateString();

        if (diffDays === 0) return `Today at ${time}`;
        if (diffDays === -1) return `Yesterday at ${time}`;
        if (diffDays === 1) return `Tomorrow at ${time}`;
        if (diffDays < 0 && diffDays > -7)
            return `Last ${date.toLocaleDateString(undefined, { weekday: "long" })} at ${time}`;
        if (diffDays > 0 && diffDays < 7)
            return `${date.toLocaleDateString(undefined, { weekday: "long" })} at ${time}`;

        return dateStr;
    }
      
}
