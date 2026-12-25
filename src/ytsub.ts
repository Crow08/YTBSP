import Subscription from "./Model/Subscription";

export interface SubscriptionListResult {
    subscriptions: Subscription[];
    // indicates a partial of full fetch error
    complete: boolean;
}

export default async (): Promise<SubscriptionListResult> => {
    const body = await getSubPageBody();

    const contentJson = getContentJson(body)["contents"]["twoColumnBrowseResultsRenderer"]["tabs"][0]["tabRenderer"]["content"]["sectionListRenderer"];
    const cfgJson = getConfigurationJson(body);

    let allItems = contentJson["contents"][0]["itemSectionRenderer"]["contents"][0]["shelfRenderer"]["content"]["expandedShelfContentsRenderer"]["items"];
    let complete = true;

    if (contentJson["contents"].length > 1) {
        let continuation = contentJson["contents"][1];
        while (continuation) {
            try {
                const continuationToken = continuation["continuationItemRenderer"]["continuationEndpoint"]["continuationCommand"]["token"];
                const clickTrackingParams = continuation["continuationItemRenderer"]["continuationEndpoint"]["clickTrackingParams"];
                const continuationJson = await getSubContinuationJson(cfgJson, continuationToken, clickTrackingParams);
                const spfItems = continuationJson["onResponseReceivedActions"][0]["appendContinuationItemsAction"]["continuationItems"][0]["itemSectionRenderer"]["contents"][0]["shelfRenderer"]["content"]["expandedShelfContentsRenderer"]["items"];
                continuation = continuationJson["onResponseReceivedActions"][0]["appendContinuationItemsAction"]["continuationItems"][1];
                allItems = allItems.concat(spfItems);
            } catch (error) {
                console.error("Failed to load subscription list continuation, continuing with partial list.", error);
                complete = false;
                break;
            }
        }
    }

    const conversion = convertToSubscriptions(allItems);
    return {
        subscriptions: conversion.subscriptions,
        complete: complete && conversion.complete
    };
};

function getConfigurationJson(body: string): any {
    let startIdx = body.indexOf("window.ytplayer = {};ytcfg.set");
    let endIdx: number;
    if (startIdx !== -1) {
        startIdx += 31;
        endIdx = body.indexOf("ytcfg.set", startIdx);
    } else {
        startIdx = body.indexOf("window.ytplayer={};\nytcfg.set") + 30;
        endIdx = body.indexOf(";var setMessage=function(msg)", startIdx);
    }

    let jsonString = endIdx !== -1 ? body.substring(startIdx, endIdx) : body.substring(startIdx);
    const lastBrace = jsonString.lastIndexOf("}");
    if (lastBrace !== -1) {
        jsonString = jsonString.substring(0, lastBrace + 1);
    }
    return JSON.parse(jsonString.trim());
}

function getContentJson(body: string): any {
    let startIdx = body.indexOf("window[\"ytInitialData\"]");
    let endIdx: number;
    if (startIdx !== -1) {
        startIdx += 25;
        endIdx = body.indexOf("window[\"ytInitialPlayerResponse\"]", startIdx);
    } else {
        startIdx = body.indexOf("var ytInitialData = ") + 20;
        endIdx = body.indexOf(";</script>", startIdx);
    }

    let jsonString = endIdx !== -1 ? body.substring(startIdx, endIdx) : body.substring(startIdx);
    const lastBrace = jsonString.lastIndexOf("}");
    if (lastBrace !== -1) {
        jsonString = jsonString.substring(0, lastBrace + 1);
    }
    return JSON.parse(jsonString.trim());
}

async function getSubPageBody(): Promise<string> {
    try {
        const response = await fetch("https://www.youtube.com/feed/channels?disable_polymer=true&hl=en", {
            headers: {
                "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_13_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.117 Safari/537.36"
            }
        });
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        return await response.text();
    } catch (error) {
        console.error(error);
        // probably a capture to solve -> redirect
        location.href = "https://www.youtube.com/feed/channels?disable_polymer=true&hl=en";
        throw error;
    }
}

async function getSubContinuationJson(cfgJson: any, continuationToken: string, clickTrackingParams: string): Promise<any> {
    const user = cfgJson["DELEGATED_SESSION_ID"];
    const key = cfgJson["INNERTUBE_API_KEY"];
    const clientName = cfgJson["INNERTUBE_CONTEXT_CLIENT_NAME"];
    const clientVersion = cfgJson["INNERTUBE_CONTEXT_CLIENT_VERSION"];
    const payload = {
        "context": {
            "client": {
                "clientName": clientName,
                "clientVersion": clientVersion
            },
            "user": {
                "onBehalfOfUser": user
            },
            "clickTracking": {
                "clickTrackingParams": clickTrackingParams
            }
        },
        "continuation": continuationToken,
    };
    const headers = await getPOSTHeader(cfgJson);
    const response = await fetch(`https://www.youtube.com/youtubei/v1/browse?key=${key as string}&prettyPrint=false`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...headers
        },
        body: JSON.stringify(payload)
    });
    if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
    }
    return await response.json();
}

async function sha1Hash(text: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-1", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

async function getPOSTHeader(cfgJson): Promise<Record<string, string>> {
    const time = Date.now();
    const cookiePart = document.cookie.substring(document.cookie.search("__Secure-3PAPISID=") + 18);
    const sessionId = cookiePart.substring(0, cookiePart.search(";"));
    const rawAuth = `${time} ${sessionId} https://www.youtube.com`;
    const hashedAuth = await sha1Hash(rawAuth);

    const clientName = cfgJson["INNERTUBE_CONTEXT_CLIENT_NAME"];
    const clientVersion = cfgJson["INNERTUBE_CONTEXT_CLIENT_VERSION"];
    return {
        "authorization": `SAPISIDHASH ${time}_${hashedAuth}`,//"SAPISIDHASH {Timestamp}_{Hash{{Timestamp} {SessionID} {Domain}}}",
        "x-youtube-client-name": clientName,
        "x-youtube-client-version": clientVersion,
        "origin": "https://www.youtube.com"
    };
}

function convertToSubscriptions(items: any[]): { subscriptions: Subscription[], complete: boolean } {
    const subscriptions: Subscription[] = [];
    let complete = true;
    items.forEach(item => {
        try {
            const channelItem = item["channelRenderer"];
            const sub = new Subscription();
            sub.channelId = channelItem["channelId"];
            if ("string" !== typeof sub.channelId || "" === sub.channelId) {
                console.error(`Skipping subscription item without channelId:\n${JSON.stringify(item)}`);
                complete = false;
                return;
            }
            sub.channelName = channelItem["title"]["simpleText"];
            sub.playlistId = sub.channelId.replace(/^UC/u, "UU");
            sub.channelUrl = new URL("/channel/" + sub.channelId, document.baseURI);
            sub.iconUrl = channelItem["thumbnail"]["thumbnails"][0]["url"];
            subscriptions.push(sub);
        } catch (error) {
            console.error(`Skipping malformed subscription item:\n${JSON.stringify(item)}`, error);
            complete = false;
        }
    });
    return {subscriptions, complete};
}
