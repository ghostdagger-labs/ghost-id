import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App.vue";
import { INSTALL_COMMAND } from "../src/content.js";
import { installScrollReveals } from "../src/composables/reveal.js";

vi.mock("../src/components/SeedLattice.vue", () => ({
  default: { name: "SeedLattice", template: '<div class="seed-lattice"></div>' }
}));

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

class ResizeObserverMock {
  static instances: ResizeObserverMock[] = [];
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
  readonly unobserve = vi.fn();

  constructor(readonly callback: ResizeObserverCallback) {
    ResizeObserverMock.instances.push(this);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  ResizeObserverMock.instances = [];
  vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  vi.stubGlobal("IntersectionObserver", undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) }
  });
  document.documentElement.setAttribute("data-gid-theme", "light");
  document.documentElement.setAttribute("data-gid-accent", "spruce");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  document.body.innerHTML = "";
  document.documentElement.style.removeProperty("--gid-header-offset");
});

describe("GhostID landing page", () => {
  it("renders the approved navigation, section copy, package copy, and prototype links", () => {
    const wrapper = mount(App);

    expect(wrapper.get("h1").text()).toBe("Your keys. Your device.No one in the middle.");
    expect(wrapper.findAll("main h2").map((heading) => heading.text())).toEqual([
      "Getting an identity onto a device",
      "Two devices, four words, no trusted middle",
      "Standards where they exist, no invention where they don't",
      "Headless UI. The flows are ours, the pixels are yours.",
      "Full ownership means full responsibility",
      "Install it, style it, ship an identity nobody can revoke."
    ]);
    expect(wrapper.text()).toContain("@ghostdagger/ghostid-theme-ghost");
    expect(wrapper.text()).toContain("browser and client only. No backend to trust.");
    expect(
      wrapper.findAll("a").filter((link) => link.attributes("href")?.endsWith("/prototype/"))
    ).toHaveLength(3);
    expect(wrapper.findAll('a[href^="#"]').map((link) => link.attributes("href"))).toEqual([
      "#how",
      "#linking",
      "#security",
      "#headless",
      "#how",
      "#how",
      "#headless"
    ]);
    wrapper.unmount();
  });

  it("copies the install command and synchronizes both labels for 1.6 seconds", async () => {
    const wrapper = mount(App);
    const buttons = wrapper.findAll<HTMLButtonElement>("[data-copy-install]");

    await buttons[0]!.trigger("click");
    await flushPromises();

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(INSTALL_COMMAND);
    expect(buttons[0]!.text()).toBe("Copied");
    expect(buttons[1]!.text()).toBe("Copied install command");
    expect(wrapper.get('[aria-live="polite"]').text()).toBe("Install command copied.");

    await vi.advanceTimersByTimeAsync(1600);
    expect(buttons[0]!.text()).toBe("Copy");
    expect(buttons[1]!.text()).toBe("Copy install command");
    wrapper.unmount();
  });

  it("keeps the visible copy unchanged and announces clipboard failures", async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error("denied"));
    const wrapper = mount(App);

    await wrapper.get("[data-copy-install]").trigger("click");
    await flushPromises();

    expect(wrapper.get("[data-copy-install]").text()).toBe("Copy");
    expect(wrapper.get('[aria-live="polite"]').text()).toBe(
      "Unable to copy the install command. Select the command and copy it manually."
    );
    wrapper.unmount();
  });

  it("switches the accessible code tabs by click and arrow key", async () => {
    const wrapper = mount(App, { attachTo: document.body });
    const vueTab = wrapper.get<HTMLButtonElement>("#code-tab-vue");
    const coreTab = wrapper.get<HTMLButtonElement>("#code-tab-core");

    expect(vueTab.attributes("aria-selected")).toBe("true");
    expect(wrapper.get('[role="tabpanel"]').text()).toContain("GhostIdExperience");

    await coreTab.trigger("click");
    expect(coreTab.attributes("aria-selected")).toBe("true");
    expect(wrapper.get('[role="tabpanel"]').text()).toContain("createGhostId");

    await coreTab.trigger("keydown", { key: "ArrowLeft" });
    expect(vueTab.attributes("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(vueTab.element);
    wrapper.unmount();
  });

  it("clears pending feedback and disconnects its header observer on unmount", async () => {
    const wrapper = mount(App);
    expect(ResizeObserverMock.instances).toHaveLength(1);
    expect(ResizeObserverMock.instances[0]!.observe).toHaveBeenCalledOnce();

    await wrapper.get("[data-copy-install]").trigger("click");
    await flushPromises();
    expect(vi.getTimerCount()).toBe(1);

    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(ResizeObserverMock.instances[0]!.disconnect).toHaveBeenCalledOnce();
  });
});

describe("scroll reveals", () => {
  it("leaves content visible when IntersectionObserver is unavailable", () => {
    const element = document.createElement("div");
    element.setAttribute("data-reveal", "");
    document.body.appendChild(element);

    const cleanup = installScrollReveals();
    expect(element.getAttribute("data-reveal")).toBe("");
    cleanup();
  });

  it("observes offscreen content, reveals intersections, and cleans up", () => {
    let callback: IntersectionObserverCallback | undefined;
    const observe = vi.fn();
    const unobserve = vi.fn();
    const disconnect = vi.fn();
    class IntersectionObserverMock {
      constructor(nextCallback: IntersectionObserverCallback) {
        callback = nextCallback;
      }
      observe = observe;
      unobserve = unobserve;
      disconnect = disconnect;
    }
    vi.stubGlobal("IntersectionObserver", IntersectionObserverMock);
    const element = document.createElement("div");
    element.setAttribute("data-reveal", "");
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 2000,
      top: 2000,
      right: 100,
      bottom: 2100,
      left: 0,
      width: 100,
      height: 100,
      toJSON: () => undefined
    });
    document.body.appendChild(element);

    const cleanup = installScrollReveals();
    expect(element.getAttribute("data-reveal")).toBe("out");
    expect(observe).toHaveBeenCalledWith(element);

    callback?.(
      [{ isIntersecting: true, target: element } as unknown as IntersectionObserverEntry],
      {} as IntersectionObserver
    );
    expect(element.getAttribute("data-reveal")).toBe("in");
    expect(unobserve).toHaveBeenCalledWith(element);

    cleanup();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
