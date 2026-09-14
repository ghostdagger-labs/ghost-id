import { onBeforeUnmount, onMounted } from "vue";

type RevealElement = HTMLElement & { _gidRevealState?: "in" | "out" };

export function installScrollReveals(documentRoot: Document = document): () => void {
  const seen = new WeakSet<RevealElement>();
  let observer: IntersectionObserver | undefined;
  let scrollFrame = 0;

  const reveal = (element: RevealElement) => {
    element._gidRevealState = "in";
    element.setAttribute("data-reveal", "in");
    observer?.unobserve(element);
  };

  try {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) reveal(entry.target as RevealElement);
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.04 }
    );
  } catch {
    observer = undefined;
  }

  const scan = () => {
    const elements = documentRoot.querySelectorAll<RevealElement>("[data-reveal]");
    for (const element of elements) {
      if (seen.has(element)) {
        if (!element.getAttribute("data-reveal") && element._gidRevealState) {
          element.setAttribute("data-reveal", element._gidRevealState);
        }
        continue;
      }

      seen.add(element);
      if (!observer) continue;
      const bounds = element.getBoundingClientRect();
      if (bounds.top < window.innerHeight * 0.94 && bounds.bottom > 0) {
        reveal(element);
      } else {
        element._gidRevealState = "out";
        element.setAttribute("data-reveal", "out");
        observer.observe(element);
      }
    }
  };

  const onScroll = () => {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0;
      scan();
      for (const element of documentRoot.querySelectorAll<RevealElement>('[data-reveal="out"]')) {
        if (element.getBoundingClientRect().bottom < 0) reveal(element);
      }
    });
  };

  scan();
  window.addEventListener("scroll", onScroll, { passive: true });

  return () => {
    observer?.disconnect();
    window.removeEventListener("scroll", onScroll);
    if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
  };
}

export function useScrollReveals(): void {
  let cleanup: (() => void) | undefined;
  onMounted(() => {
    cleanup = installScrollReveals();
  });
  onBeforeUnmount(() => cleanup?.());
}
