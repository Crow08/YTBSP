import $ from "jquery";
import configService from "../Services/ConfigService";
import pageService from "../Services/PageService";
import persistenceService from "../Services/PersistenceService";
import playerService from "../Services/PlayerService";
import Component from "./Component";
import * as ComponentUtils from "./ComponentUtils";
import ModalComponent from "./ModalComponent";
import SettingsModalComponent from "./SettingsModalComponent";
import SubListComponent from "./SubListComponent";

export default class YTBSPComponent extends Component {
    private subList: SubListComponent = null;
    private dataReady = false;
    private loader: ComponentUtils.Loader;
    private refresh: JQuery;
    private toggleSlider: ComponentUtils.Slider;
    private isNative = document.location.pathname.length > 1;
    private toggleGuide = false;
    private modal: ModalComponent;

    constructor() {
        super($("<div/>", {"id": "YTBSP"}));
        this.loader = ComponentUtils.getLoader("ytbsp-main-loader");
        this.refresh = $("<button/>", {"id": "ytbsp-refresh", "class": "ytbsp-func", "html": "&#x27F3;"});
        this.refresh.click(() => {
            if (!this.subList) {
                return;
            }
            this.toggleLoaderRefresh(true);
            this.subList.updateAllSubs().finally(() => this.toggleLoaderRefresh(false));
        });
        const fixedBarChip = $("<div/>", {"id": "ytbsp-fixedChip"});
        this.toggleSlider = ComponentUtils.getSlider("ytbsp-togglePage", this.isNative, () => this.toggleNative());
        fixedBarChip.append(this.toggleSlider.component);
        fixedBarChip.append($("<div/>", {"id": "ytbsp-loaderSpan"})
            .append(this.loader.component)
            .append(this.refresh));
        const settingsButton = $("<button/>", {
            "id": "ytbsp-settings",
            "class": "ytbsp-func ytbsp-hideWhenNative",
            "html": "&#x2699;",
            "on": {"click": () => this.modal.openModal(new SettingsModalComponent(this.modal))}
        });
        fixedBarChip.append(settingsButton);
        const fixedBar = $("<div/>", {"id": "ytbsp-fixedBar"});
        fixedBar.append(fixedBarChip);
        this.component.append(fixedBar);
        this.modal = new ModalComponent();
        this.component.append(this.modal.component);

        const rootEl = this.component.get(0);
        if (rootEl) {
            // Apply cached sidebar margin immediately to prevent horizontal CLS before ytd-app boots.
            try {
                const cachedMargin = localStorage.getItem("YTBSP_sidebarMargin");
                if (cachedMargin) {
                    rootEl.style.setProperty("--ytbsp-initial-margin", cachedMargin);
                }
            } catch {
                // ignore storage errors
            }
            const applyEnlargeVar = () => {
                rootEl.style.setProperty("--ytbsp-enlarge", String(configService.getConfig().enlargeFactor));
            };
            applyEnlargeVar();
            configService.addChangeListener((_config, changedKeys) => {
                if (!changedKeys || changedKeys.has("enlargeFactor")) {
                    applyEnlargeVar();
                }
            });
        }

        pageService.addPageChangeListener(() => this.updateLocation());
        pageService.addDocumentReadyListener(() => {
            this.updateLocation();
            this.setTheme(pageService.isDarkModeEnabled());
        });

        pageService.addToggleFullscreenListener((isFullscreen) => {
            if (isFullscreen) {
                this.component.hide();
            } else {
                this.component.show();
            }
        });
        persistenceService.addSaveListener((state) => this.toggleLoaderRefresh(state === "start"));
    }

    setTheme(isDarkModeEnabled: boolean): void {
        this.component.removeClass(["ytbsp-dark-theme", "ytbsp-light-theme"]);
        const themeClass = isDarkModeEnabled ? "ytbsp-dark-theme" : "ytbsp-light-theme";
        this.component.addClass(themeClass);
    }

    toggleNative(): void {
        if (this.isNative) {
            this.hideNative();
        } else {
            this.showNative();
        }
        playerService.togglePictureInPicturePlayer(!this.isNative);
    }

    showNative(): void {
        pageService.showNative();
        this.subList?.component.hide();
        this.isNative = true;
        this.toggleSlider.setValue(this.isNative);
        if (this.toggleGuide) {
            pageService.toggleGuide();
        }
    }

    hideNative(): void {
        this.ensureSubListLoaded();
        pageService.hideNative();
        this.subList?.component.show();
        this.isNative = false;
        this.toggleSlider.setValue(this.isNative);
        if (this.toggleGuide) {
            pageService.toggleGuide();
        }
    }

    startLoading(): void {
        this.dataReady = true;
        // Defer subscription loading on non-start pages (e.g. /watch) until YTBSP is shown.
        if (!this.isNative) {
            this.ensureSubListLoaded();
        }
    }

    private ensureSubListLoaded(): void {
        if (this.subList || !this.dataReady) {
            return;
        }
        this.subList = new SubListComponent();
        this.component.append(this.subList.component);
    }

    private updateLocation(): void {
        const path = document.location.pathname;
        this.toggleGuide = false;
        if (1 < path.length) {
            this.showNative();
            if ((/^\/?watch$/u).test(path)) {
                this.toggleGuide = true;
            }
        } else {
            this.hideNative();
        }
    }

    private toggleLoaderRefresh(loading: boolean): void {
        if (loading) {
            this.loader.showLoader();
            this.refresh.hide();
        } else {
            this.loader.hideLoader();
            this.refresh.show();
        }
    }
}
