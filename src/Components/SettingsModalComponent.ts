import { Resolutions } from "../Model/Configuration";
import configService from "../Services/ConfigService";
import persistenceService from "../Services/PersistenceService";
import BackupModalComponent from "./BackupModalComponent";
import Component from "./Component";
import { getSlider, Slider } from "./ComponentUtils";
import { el } from "./dom";
import ModalComponent from "./ModalComponent";

export default class SettingsModalComponent extends Component {

    private modal: ModalComponent;

    private hideEmptySubsSlider: Slider;
    private hideOlderVideosSlider: Slider;
    private autoPauseVideoSlider: Slider;
    private hoverPreviewSlider: Slider;
    private previewDelayInput: HTMLInputElement;
    private playerQualitySelect: HTMLSelectElement;
    private maxSimSubLoadInput: HTMLInputElement;
    private maxVideosPerRowInput: HTMLInputElement;
    private maxVideosPerSubInput: HTMLInputElement;
    private timeToMarkAsSeenInput: HTMLInputElement;
    private enlargeDelayInput: HTMLInputElement;
    private enlargeFactorInput: HTMLInputElement;
    private enlargeFactorNativeInput: HTMLInputElement;
    private screenThresholdInput: HTMLInputElement;
    private deleteUserDataButton: HTMLInputElement;
    private backupButton: HTMLButtonElement;
    private videoDecomposeTimeInput: HTMLInputElement;

    constructor(modal: ModalComponent) {
        super(el("div"));
        this.modal = modal;
        const config = configService.getConfig();

        this.hideEmptySubsSlider = getSlider("ytbsp-settings-hideEmptySubs", config.hideEmptySubs);
        this.hideOlderVideosSlider = getSlider("ytbsp-settings-hideOlderVideos", config.hideOlderVideos);
        this.autoPauseVideoSlider = getSlider("ytbsp-settings-autoPauseVideo", config.autoPauseVideo);
        this.hoverPreviewSlider = getSlider("ytbsp-settings-hoverPreview", config.hoverPreview);
        this.previewDelayInput = el("input", {
            "type": "number",
            "min": "0",
            "id": "ytbsp-settings-previewDelay",
            "value": config.previewDelay
        });
        this.playerQualitySelect = this.getQualitySelect();
        this.maxSimSubLoadInput = el("input", {
            "type": "number",
            "min": "1",
            "max": "50",
            "id": "ytbsp-settings-maxSimSubLoad",
            "value": config.maxSimSubLoad
        });
        this.maxVideosPerRowInput = el("input", {
            "type": "number",
            "min": "1",
            "max": "50",
            "id": "ytbsp-settings-maxVideosPerRow",
            "value": config.maxVideosPerRow
        });
        this.maxVideosPerSubInput = el("input", {
            "type": "number",
            "min": "1",
            "max": "50",
            "id": "ytbsp-settings-maxVideosPerSub",
            "value": config.maxVideosPerSub
        });
        this.timeToMarkAsSeenInput = el("input", {
            "type": "number",
            "min": "0",
            "id": "ytbsp-settings-timeToMarkAsSeen",
            "value": config.timeToMarkAsSeen
        });
        this.enlargeDelayInput = el("input", {
            "type": "number",
            "min": "0",
            "id": "ytbsp-settings-enlargeDelay",
            "value": config.enlargeDelay
        });
        this.enlargeFactorInput = el("input", {
            "type": "number",
            "min": "1",
            "step": "0.01",
            "id": "ytbsp-settings-enlargeFactor",
            "value": config.enlargeFactor
        });
        this.enlargeFactorNativeInput = el("input", {
            "type": "number",
            "min": "1",
            "step": "0.01",
            "id": "ytbsp-settings-enlargeFactorNative",
            "value": config.enlargeFactorNative
        });
        this.screenThresholdInput = el("input", {
            "type": "number",
            "min": "0",
            "id": "ytbsp-settings-screenThreshold",
            "value": config.screenThreshold
        });
        this.backupButton = el("button", {
            "id": "ytbsp-backupBtn",
            "class": "ytbsp-func"
        }, "Import/Export video information");
        this.backupButton.addEventListener("click", () => this.modal.openModal(new BackupModalComponent(this.modal)));

        this.deleteUserDataButton = el("input", {
            "type": "button",
            "class": "ytbsp-func",
            "value": "Delete user data"
        });
        this.deleteUserDataButton.style.backgroundColor = "#bb3333";
        this.deleteUserDataButton.style.borderRadius = "2px";
        this.deleteUserDataButton.addEventListener("click", () => this.deleteUserData());

        this.videoDecomposeTimeInput = el("input", {
            "type": "number",
            "min": "0",
            "id": "ytbsp-settings-videoDecomposeTime",
            "value": config.videoDecomposeTime
        });

        this.component.append(
            el("h1", null, "Settings"),
            this.buildSettingsTable(),
            this.buildBottomControls()
        );
    }

    private saveSettings(): void {
        configService.updateConfig({
            maxSimSubLoad: Number(this.maxSimSubLoadInput.value),
            maxVideosPerRow: Number(this.maxVideosPerRowInput.value),
            maxVideosPerSub: Number(this.maxVideosPerSubInput.value),
            enlargeDelay: Number(this.enlargeDelayInput.value),
            enlargeFactor: Number(this.enlargeFactorInput.value),
            enlargeFactorNative: Number(this.enlargeFactorNativeInput.value),
            timeToMarkAsSeen: Number(this.timeToMarkAsSeenInput.value),
            videoDecomposeTime: Number(this.videoDecomposeTimeInput.value),
            screenThreshold: Number(this.screenThresholdInput.value),
            playerQuality: this.playerQualitySelect.value,
            autoPauseVideo: this.autoPauseVideoSlider.getValue(),
            hoverPreview: this.hoverPreviewSlider.getValue(),
            previewDelay: Number(this.previewDelayInput.value),
            hideOlderVideos: this.hideOlderVideosSlider.getValue(),
            hideEmptySubs: this.hideEmptySubsSlider.getValue()
        });
        this.modal.closeModal();
        setTimeout(() => {
            location.reload();
        }, 3000);
    }

    private deleteUserData(): void {
        persistenceService.deleteUserData().finally(() => {
            this.modal.closeModal();
            setTimeout(() => {
                location.reload();
            }, 3000);
        });
    }

    private row(label: string, controls: (Node | string)[], desc: (Node | string)[]): HTMLTableRowElement {
        return el("tr", null,
            el("td", null, label),
            el("td", null, ...controls),
            el("td", null, ...desc)
        );
    }

    private buildSettingsTable(): HTMLTableElement {
        return el("table", {"id": "ytbsp-settings-table"},
            this.row("Hide empty subs", [this.hideEmptySubsSlider.component], ["Hide subscription without any Videos that are either removed or hidden.)"]),
            this.row("Hide older videos", [this.hideOlderVideosSlider.component], ["Hide videos that are older than the specified time.)"]),
            this.row("Hide Videos Older than - Time", [this.videoDecomposeTimeInput, " days"], ["Default: 30"]),
            this.row("Auto pause videos", [this.autoPauseVideoSlider.component], ["Open Videos in a paused state. (Does not effect playlists.)"]),
            this.row("Player Quality", [this.playerQualitySelect], ["Tries to set the player quality to the selected option."]),
            this.row("Max number of subscriptions loading simultaneously", [this.maxSimSubLoadInput], ["Default: 10 | Range: 1-50 | Higher numbers result in slower loading of single items but overall faster loading."]),
            this.row("Max number of videos per row", [this.maxVideosPerRowInput], ["Default: 9 | Range: 1-50"]),
            this.row("Max number of videos per subscription", [this.maxVideosPerSubInput], ["Default: 27 | Range: 1-50 | Should be dividable by videos per row."]),
            this.row("Watch time to remove video", [this.timeToMarkAsSeenInput, " s"], ["Default: 10 | Watched videos are removed from their subscription row."]),
            this.row("Video hover preview", [this.hoverPreviewSlider.component], ["Flip through a video's content while hovering its thumbnail."]),
            this.row("Delay for hover preview", [this.previewDelayInput, " ms"], ["Default: 1000 | Time to hover a thumbnail before the preview starts."]),
            this.row("Delay for thumbnail enlarge", [this.enlargeDelayInput, " ms"], ["Default: 500"]),
            this.row("Factor to enlarge thumbnail by", [this.enlargeFactorInput], ["Default: 2.8 | 1 : disable thumbnail enlarge"]),
            this.row("Factor to enlarge native thumbnail by", [this.enlargeFactorNativeInput], ["Default: 2.0 | 1 : disable thumbnail enlarge", el("br"), "(thumbnails outside the YTBSP list.)"]),
            this.row("Threshold to preload thumbnails", [this.screenThresholdInput, " px"], ["Default: 500 | Higher threshold results in slower loading and more network traffic. Lower threshold may cause thumbnails to not show up immediately."]),
            this.row("Video data", [this.backupButton], ["Can be use to transfer all removal information of videos between PCs or browsers."]),
            this.row("User data", [this.deleteUserDataButton], ["Be careful, this can not be undone!"])
        );
    }

    private getQualitySelect(): HTMLSelectElement {
        const select = el("select", {"id": "ytbsp-settings-playerQuality"});
        Object.keys(Resolutions).forEach((resolution) => {
            let resText = resolution;
            if (resolution[0] === "P") {
                resText = resolution.substring(1) + "p";
            }
            select.append(el("option", {"value": Resolutions[resolution] as string}, resText));
        });
        select.value = configService.getConfig().playerQuality;
        return select;
    }

    private getScriptVersionInfo(): string {
        let versionInformation = "";
        try {
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            versionInformation = GM_info && GM_info.script ? `script version:${GM_info.script.version as string}` : "";
        } catch {
            console.info("Tampermonkey variables not available.");
        }
        return versionInformation;
    }

    private buildBottomControls(): HTMLDivElement {
        const cancelBtn = el("input", {"type": "submit", "class": "ytbsp-func", "value": "Cancel"});
        cancelBtn.addEventListener("click", () => this.modal.closeModal());

        const saveBtn = el("input", {"type": "submit", "class": "ytbsp-func", "value": "Save"});
        saveBtn.addEventListener("click", () => this.saveSettings());

        return el("div", {"id": "ytbsp-modal-end-div"},
            el("a", {
                "href": "https://github.com/Crow08/YTBSP",
                "target": "_blank",
                "class": "ytbsp-func",
                "style": "font-size: 1rem;"
            }, "https://github.com/Crow08/YTBSP"),
            el("p", {
                "class": "ytbsp-func",
                "style": "font-size: 1rem;"
            }, this.getScriptVersionInfo()),
            cancelBtn,
            saveBtn
        );
    }
}
