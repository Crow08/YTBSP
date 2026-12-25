import Component from "./Component";
import { el } from "./dom";

export default class ModalComponent extends Component {

    modalContent: HTMLDivElement;

    constructor() {
        const content = el("div", {"id": "ytbsp-modal-content"});
        super(el("div", {"id": "ytbsp-modal"}, content));
        this.modalContent = content;
    }

    // Show dialog modal.
    openModal(content: Component): void {
        this.modalContent.replaceChildren(content.component);
        this.component.style.display = "block";
        setTimeout(() => {
            this.component.style.opacity = "1";
        }, 0);
    }

    // Hide dialog modal.
    closeModal(): void {
        this.component.style.display = "none";
        this.component.style.opacity = "0";
        this.modalContent.replaceChildren();
    }
}
