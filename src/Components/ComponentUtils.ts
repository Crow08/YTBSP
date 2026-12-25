import $ from "jquery";
import Component from "./Component";

export class Slider extends Component {
    private readonly input: JQuery;

    constructor(id: string, checked: boolean, onChange: (event: Event) => void) {
        super($("<label/>", {"class": "ytbsp-slider", "id": id}));
        this.input = $("<input/>", {
            "class": "ytbsp-slider-cb",
            "type": "checkbox",
            "checked": checked,
            "on": {"change": onChange}
        });
        this.component.append(this.input);
        this.component.append($("<div/>", {"class": "ytbsp-slider-rail"}));
        this.component.append($("<div/>", {"class": "ytbsp-slider-knob"}));
    }

    getValue(): boolean {
        return this.input.prop("checked") as boolean;
    }

    setValue(newValue: boolean): void {
        this.input.prop("checked", newValue);
    }
}

export class Loader extends Component {
    loader: JQuery;

    constructor(id: string) {
        super($("<div/>", {"class": "ytbsp-loaderDiv"}));
        this.loader = $("<div/>", {"class": "ytbsp-loader", "id": id});
        this.component.append(this.loader);
    }

    // Displays the Loader and starts its spin animation.
    showLoader(): void {
        this.component[0]?.classList.add("ytbsp-loader-active");
    }

    // Hides the Loader (display: none) so no compositor animations run while idle.
    hideLoader(): void {
        this.component[0]?.classList.remove("ytbsp-loader-active");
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
