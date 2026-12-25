import configService from "../Services/ConfigService";
import pageService from "../Services/PageService";
import persistenceService from "../Services/PersistenceService";
import playerService from "../Services/PlayerService";
import Component from "./Component";
import * as ComponentUtils from "./ComponentUtils";
import { el } from "./dom";
import ModalComponent from "./ModalComponent";
import SettingsModalComponent from "./SettingsModalComponent";
import SubListComponent from "./SubListComponent";

export default class YTBSPComponent extends Component {
    private subList: SubListComponent = null;
    private dataReady = false;
    private loader: ComponentUtils.Loader;
    private refresh: HTMLButtonElement;
    private toggleSlider: ComponentUtils.Slider;
    private isNative = document.location.pathname.length > 1;
    private toggleGuide = false;
    private modal: ModalComponent;

    constructor() {
        const loader = ComponentUtils.getLoader("ytbsp-main-loader");
        const refresh = el("button", {"id": "ytbsp-refresh", "class": "ytbsp-func"}, "\u27F3");
        const modal = new ModalComponent();
        const root = el("div", {"id": "YTBSP"});
        super(root);

        this.loader = loader;
        this.refresh = refresh;
        this.modal = modal;

        this.refresh.addEventListener("click", () => {
            if (!this.subList) {
                return;
            }
            this.toggleLoaderRefresh(true);
            this.subList.updateAllSubs().finally(() => this.toggleLoaderRefresh(false));
        });

        this.toggleSlider = ComponentUtils.getSlider("ytbsp-togglePage", this.isNative, () => this.toggleNative());
        const settingsButton = el("button", {
            "id": "ytbsp-settings",
            "class": "ytbsp-func ytbsp-hideWhenNative"
        }, "\u2699");
        settingsButton.addEventListener("click", () => this.modal.openModal(new SettingsModalComponent(this.modal)));

        const fixedBar = el("div", {"id": "ytbsp-fixedBar"},
            el("div", {"id": "ytbsp-fixedChip"},
                this.toggleSlider.component,
                el("div", {"id": "ytbsp-loaderSpan"}, this.loader.component, this.refresh),
                settingsButton
            )
        );
        this.component.append(fixedBar, this.modal.component);

        // Apply cached sidebar margin immediately to prevent horizontal CLS before ytd-app boots.
        try {
            const cachedMargin = localStorage.getItem("YTBSP_sidebarMargin");
            if (cachedMargin) {
                this.component.style.setProperty("--ytbsp-initial-margin", cachedMargin);
            }
        } catch {
            // ignore storage errors
        }
        const applyEnlargeVar = () => {
            this.component.style.setProperty("--ytbsp-enlarge", String(configService.getConfig().enlargeFactor));
        };
        applyEnlargeVar();
        configService.addChangeListener((_config, changedKeys) => {
            if (!changedKeys || changedKeys.has("enlargeFactor")) {
                applyEnlargeVar();
            }
        });

        pageService.addPageChangeListener(() => this.updateLocation());
        pageService.addDocumentReadyListener(() => {
            this.updateLocation();
            this.setTheme(pageService.isDarkModeEnabled());
        });

        pageService.addToggleFullscreenListener((isFullscreen) => {
            this.component.classList.toggle("ytbsp-hidden", isFullscreen);
        });
        persistenceService.addSaveListener((state) => this.toggleLoaderRefresh(state === "start"));
    }

    setTheme(isDarkModeEnabled: boolean): void {
        this.component.classList.remove("ytbsp-dark-theme", "ytbsp-light-theme");
        this.component.classList.add(isDarkModeEnabled ? "ytbsp-dark-theme" : "ytbsp-light-theme");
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
        this.subList?.component.classList.add("ytbsp-hidden");
        this.isNative = true;
        this.toggleSlider.setValue(this.isNative);
        if (this.toggleGuide) {
            pageService.toggleGuide();
        }
    }

    hideNative(): void {
        this.ensureSubListLoaded();
        pageService.hideNative();
        this.subList?.component.classList.remove("ytbsp-hidden");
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
            this.refresh.style.display = "none";
        } else {
            this.loader.hideLoader();
            this.refresh.style.display = "inline-block";
        }
    }
}
