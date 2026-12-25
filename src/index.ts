import YTBSPComponent from "./Components/YTBSPComponent";
import Subscription from "./Model/Subscription";
import configService from "./Services/ConfigService";
import dataService from "./Services/DataService";
import markAsSeenService from "./Services/MarkAsSeenService";
import pageService, { getPageState, PageState } from "./Services/PageService";
import persistenceService from "./Services/PersistenceService";

console.log("script start");

if (getPageState() !== PageState.START_PAGE && "requestIdleCallback" in window) {
    requestIdleCallback(startup, { timeout: 5000 });
} else {
    startup();
}

function startup() {
    pageService.updateNativeStyleRuleModifications(PageState.LOADING);

    const ytbspComponent = new YTBSPComponent();
    // Inject as soon as #content appears in DOM instead of waiting for DOMContentLoaded.
    pageService.injectYTBSP(ytbspComponent);

    const atDocumentReady = () => {
        console.log("document ready");
        pageService.injectYTBSP(ytbspComponent);
        pageService.startPageObserver();
        markAsSeenService.checkPage();

        pageService.updateNativeStyleRuleModifications();
        pageService.addPageChangeListener(() => {
            pageService.updateNativeStyleRuleModifications();
        });
    };

    pageService.addDocumentReadyListener(atDocumentReady);

    try {
        const config = persistenceService.loadConfigSync();
        configService.setConfig(config);
        pageService.addThumbnailEnlargeCss();

        const subs = persistenceService.loadVideoInfoSync();
        if (null === subs) {
            console.error("Error parsing video cache!");
        } else {
            subs.forEach((subDTO) => {
                try {
                    if (!subDTO || "string" !== typeof subDTO.channelId || "" === subDTO.channelId) {
                        console.error("Skipping invalid video cache entry:", subDTO);
                        return;
                    }
                    const sub = new Subscription();
                    sub.updateSubscription(subDTO);
                    dataService.upsertSubscription(sub.channelId, () => sub, true);
                } catch (error) {
                    console.error("Failed to restore subscription from video cache:", subDTO, error);
                }
            });
        }
        console.log("script data loaded");
        ytbspComponent.startLoading();
    } catch (e) {
        console.error(e);
    }
}
