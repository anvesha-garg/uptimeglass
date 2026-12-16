import "@testing-library/jest-dom/vitest";
import { FakeWebSocket } from "./fake-websocket";

// jsdom has no matchMedia, which Framer Motion uses to read "reduced motion".
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

// jsdom has no ResizeObserver, which chart libraries use to measure their container.
if (!("ResizeObserver" in window)) {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (
    window as unknown as { ResizeObserver: typeof ResizeObserverStub }
  ).ResizeObserver = ResizeObserverStub;
}

// jsdom's WebSocket would try a real network connection. Use the fake, which never
// connects until a test opens it. Assigned directly (not vi.stubGlobal) because many
// tests call vi.unstubAllGlobals() in afterEach.
(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWebSocket;
