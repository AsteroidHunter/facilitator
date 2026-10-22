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
