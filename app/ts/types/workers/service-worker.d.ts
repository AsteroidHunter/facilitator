// the global scope of the board's two workers (sw.js, m-sw.js). each runs as a
// service worker, and the worker library types self only as a plain worker's: here
// it is the service worker's, with its clients, its registration and its events.
// workers only, global, types only
interface WorkerGlobalScope {
  readonly clients: Clients;
  readonly registration: ServiceWorkerRegistration;
  skipWaiting(): Promise<void>;
  addEventListener<K extends keyof ServiceWorkerGlobalScopeEventMap>(type: K, listener: (this: WorkerGlobalScope, ev: ServiceWorkerGlobalScopeEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
}

// the page's own parts that the down screen's source (m-sw.ts pageReload) reads, which the
// worker itself never has: the page reloads itself
interface WorkerLocation {
  reload(): void;
}
// the bytes of a page the worker holds or forwards: an array of its own, which a body takes
type Bytes = Uint8Array<ArrayBuffer>;
// a page as the board answered it, in hand whole, and the one held for the open that follows
interface PageAnswer {
  status: number;
  headers: Record<string, string>;
  bytes: Bytes;
}
interface HeldPage extends PageAnswer {
  url: string;
  timer: number;
}
