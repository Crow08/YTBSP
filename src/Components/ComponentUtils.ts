import Component from "./Component";
import { el } from "./dom";

export class Slider extends Component {
    private readonly input: HTMLInputElement;

    constructor(id: string, checked: boolean, onChange?: (event: Event) => void) {
        const input = el("input", {
            "class": "ytbsp-slider-cb",
            "type": "checkbox",
            "checked": checked
        });
        if (onChange) {
            input.addEventListener("change", onChange);
        }
        const root = el("label", {"class": "ytbsp-slider", "id": id},
            input,
            el("div", {"class": "ytbsp-slider-rail"}),
            el("div", {"class": "ytbsp-slider-knob"})
        );
        super(root);
        this.input = input;
    }

    getValue(): boolean {
        return this.input.checked;
    }

    setValue(newValue: boolean): void {
        this.input.checked = newValue;
    }
}

export class Loader extends Component {
    loader: HTMLDivElement;

    constructor(id: string) {
        const loader = el("div", {"class": "ytbsp-loader", "id": id});
        super(el("div", {"class": "ytbsp-loaderDiv"}, loader));
        this.loader = loader;
    }

    // Displays the Loader and starts its spin animation.
    showLoader(): void {
        this.component.classList.add("ytbsp-loader-active");
    }

    // Hides the Loader (display: none) so no compositor animations run while idle.
    hideLoader(): void {
        this.component.classList.remove("ytbsp-loader-active");
    }
}

// Universal loader as resource.
const getLoader = (id: string): Loader => {
    return new Loader(id);
};

// Make slider as resource.
const getSlider = (id: string, checked: boolean, onChange?: (event: Event) => void): Slider => {
    return new Slider(id, checked, onChange);
};

export { getLoader, getSlider };
