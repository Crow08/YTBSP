// Fetches a video's storyboard (the seek-bar preview mosaics) by parsing
// ytInitialPlayerResponse out of the watch page HTML. The youtubei/v1/player
// endpoint would be the natural source but is gated behind bot attestation
// (PoToken), while the page HTML is served to any authenticated request.
export interface Storyboard {
    urlTemplate: string; // Signed page URL with a "$M" placeholder for the page number.
    frameCount: number;
    rows: number;
    cols: number;
}

const cache = new Map<string, Promise<Storyboard | null>>();

// Resolves to null for videos without a storyboard (e.g. live streams).
export default (videoId: string): Promise<Storyboard | null> => {
    let storyboard = cache.get(videoId);
    if ("undefined" === typeof storyboard) {
        storyboard = fetchStoryboard(videoId).catch((error) => {
            // Do not cache transient failures, allow a retry on the next hover.
            cache.delete(videoId);
            throw error;
        });
        cache.set(videoId, storyboard);
    }
    return storyboard;
};

const STORYBOARD_SPEC_REGEX = /"playerStoryboardSpecRenderer"\s*:\s*\{\s*"spec"\s*:\s*"((?:\\.|[^"\\])*)"/u;

async function fetchStoryboard(videoId: string): Promise<Storyboard | null> {
    const controller = new AbortController();
    const response = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
        signal: controller.signal
    });
    if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
    }
    const spec = await readStoryboardSpec(response, controller);
    if (!spec) {
        return null;
    }
    // Spec format: "<baseUrl>|<level 0>|<level 1>|..." with levels of ascending
    // resolution as "width#height#frameCount#rows#cols#intervalMs#name#signature".
    const parts = spec.split("|");
    if (2 > parts.length) {
        return null;
    }
    const level = parts[parts.length - 1].split("#");
    if (8 > level.length) {
        return null;
    }
    const urlTemplate = parts[0]
        .replace("$L", String(parts.length - 2))
        .replace("$N", level[6])
        .concat(`&sigh=${encodeURIComponent(level[7])}`);
    return {
        "urlTemplate": urlTemplate,
        "frameCount": Number(level[2]),
        "rows": Number(level[3]),
        "cols": Number(level[4])
    };
}

async function readStoryboardSpec(response: Response, controller: AbortController): Promise<string | null> {
    if (!response.body) {
        const html = await response.text();
        return extractSpecFromText(html);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                buffer += decoder.decode();
                return extractSpecFromText(buffer);
            }
            buffer += decoder.decode(value, { stream: true });
            const spec = extractSpecFromText(buffer);
            if (spec) {
                controller.abort();
                return spec;
            }
            // Keep a sliding tail large enough to catch a spec split across chunks.
            if (buffer.length > 200000) {
                buffer = buffer.slice(-50000);
            }
        }
    } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") {
            return null;
        }
        throw error;
    } finally {
        reader.releaseLock();
    }
}

function extractSpecFromText(text: string): string | null {
    const match = STORYBOARD_SPEC_REGEX.exec(text);
    if (!match) {
        return null;
    }
    return JSON.parse(`"${match[1]}"`) as string;
}
