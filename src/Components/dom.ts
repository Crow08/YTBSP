export type ElementAttrs = Record<string, string | number | boolean | undefined | null>;

/**
 * Lightweight native DOM element builder (TrustedTypes-safe: never uses innerHTML).
 */
export function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs?: ElementAttrs | null,
    ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (attrs) {
        for (const [key, value] of Object.entries(attrs)) {
            if (value === undefined || value === null || value === false) {
                continue;
            }
            if (key === "class") {
                node.className = String(value);
            } else if (key === "checked" && node instanceof HTMLInputElement) {
                node.checked = Boolean(value);
            } else if (key === "value" && (node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLOptionElement)) {
                node.value = String(value);
            } else if (value === true) {
                node.setAttribute(key, "");
            } else {
                node.setAttribute(key, String(value));
            }
        }
    }
    for (const child of children) {
        if (child !== null && child !== undefined) {
            node.append(child);
        }
    }
    return node;
}
