import { describe, expect, it } from "vitest";
import Configuration from "../src/Model/Configuration";

describe("Configuration.equals", () => {
    it("treats two configs with identical hideShorts maps as equal", () => {
        const a = new Configuration();
        const b = new Configuration();
        a.hideShorts = { UC1: true, UC2: false };
        b.hideShorts = { UC2: false, UC1: true };
        expect(a.equals(b)).toBe(true);
    });

    it("detects differing hideShorts values or keys", () => {
        const a = new Configuration();
        const b = new Configuration();
        a.hideShorts = { UC1: true };
        b.hideShorts = { UC1: false };
        expect(a.equals(b)).toBe(false);

        b.hideShorts = { UC1: true, UC2: true };
        expect(a.equals(b)).toBe(false);
    });
});
