import dataService from "../Services/DataService";
import persistenceService from "../Services/PersistenceService";
import Component from "./Component";
import { el } from "./dom";
import ModalComponent from "./ModalComponent";

export default class BackupModalComponent extends Component {

    private modal: ModalComponent;

    constructor(modal: ModalComponent) {
        super(el("div", {"id": "ytbsp-backup-content"}));
        this.modal = modal;

        this.component.append(
            el("h1", null, "Backup video information"),
            el("p", null,
                "This Feature allows you to save the data used in the script containing the information which videos you have removed.",
                el("br"),
                "This can be used to import the current state of the script data on another browser/computer or just to make sure you don't loose this information over night."
            ),
            el("h1", null, "How do I do this?"),
            el("p", null,
                "Just click export and save the video information as a json file on your computer.",
                el("br"),
                "To restore an saved state of all your videos click import and browse to a previously exported file.",
                el("br"),
                el("br"),
                "The save data from local and cloud storage are compatible and interchangeable.",
                el("br"),
                el("br")
            ),
            this.buildBottomControls()
        );
    }

    private buildBottomControls(): HTMLDivElement {
        const closeBtn = el("input", {"type": "submit", "class": "ytbsp-func", "value": "close"});
        closeBtn.addEventListener("click", () => this.modal.closeModal());

        const importBtn = el("input", {"type": "submit", "class": "ytbsp-func", "value": "import data"});
        importBtn.addEventListener("click", () => this.importData());

        const exportBtn = el("input", {"type": "submit", "class": "ytbsp-func", "value": "export data"});
        exportBtn.addEventListener("click", () => this.exportData());

        return el("div", {"id": "ytbsp-modal-end-div"}, closeBtn, importBtn, exportBtn);
    }

    private importData(): void {
        const input = document.createElement("input");
        input.type = "file";
        input.multiple = false;
        input.accept = ".json";
        input.onchange = async () => {
            const files = Array.from(input.files);
            if (files[0]) {
                persistenceService.addSaveListener((state) => {
                    if (state == "end") {
                        location.reload();
                    }
                });
                this.modal.closeModal();
                const importedData = await files[0].text();
                persistenceService.saveVideoInfo(() => importedData);
            }
        };
        input.click();
    }

    private exportData(): void {
        const link = document.createElement("a");
        link.download = "data.json";
        const blob = new Blob([dataService.exportVideoData()], {"type": "text/json"});
        const url = window.URL.createObjectURL(blob);
        link.href = url;
        link.click();
        setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    }
}
