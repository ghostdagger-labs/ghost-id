import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { PrototypeIcon } from "../src/prototype-icons.js";

describe("prototype icon adapter", () => {
  it("renders deterministic Lucide SVG that inherits the surrounding color", () => {
    const first = mount(PrototypeIcon, { props: { name: "success", size: 22 } });
    const second = mount(PrototypeIcon, { props: { name: "success", size: 22 } });

    expect(first.html()).toBe(second.html());
    expect(first.get("svg").attributes()).toMatchObject({
      "aria-hidden": "true",
      "data-workbench-icon": "success",
      fill: "none",
      focusable: "false",
      height: "22",
      stroke: "currentColor",
      width: "22"
    });
    expect(first.find("circle").exists()).toBe(true);
    expect(first.find("path").exists()).toBe(true);
  });

  it("forwards a headless part hook to the rendered SVG", () => {
    const host = mount(PrototypeIcon, {
      attrs: { "data-ghostid-part": "scan-icon", class: "consumer-icon" },
      props: { name: "scan" }
    });

    const icon = host.get('svg[data-ghostid-part="scan-icon"]');
    expect(icon.classes()).toContain("consumer-icon");
    expect(icon.attributes("data-workbench-icon")).toBe("scan");
    expect(icon.attributes("role")).toBeUndefined();
  });
});
