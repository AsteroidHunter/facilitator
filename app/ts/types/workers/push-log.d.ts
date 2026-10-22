// what the phone's worker keeps of each push and each tap on a notification, until
// the board has it (m-sw.js), and what it sends the board of each: fixed words, the
// card's id, the tap's id and bounded numbers. workers only, global, types only

// one kept record: a push received (no kind), a tap acted on (notifytap) or a tap's
// stage (notifytapready); id is the store's own key
interface PushLogRecord {
  id?: number;
  kind?: "notifytap" | "notifytapready";
  at: number;
  worker?: string;
  // a push
  ms?: number | null;
  status?: number;
  outcome?: string;
  reason?: string;
  // a tap
  tap?: string;
  box?: string;
  windows?: number;
  route?: string;
  focus?: string;
  opened?: string;
  age?: number;
  // a tap's stage
  stage?: string;
  visibility?: string;
  focused?: string;
}

// an indexeddb request whose success handler reads the request off its event's
// target, as every success event of a request is targeted at it
type TargetedRequest<T> = Omit<IDBRequest<T>, "onsuccess"> & {
  onsuccess: ((this: IDBRequest<T>, ev: Event & { readonly target: IDBRequest<T> }) => unknown) | null;
};
// the push record store as the worker's work on it reads it (pushLogRun)
type PushLogStore = Omit<IDBObjectStore, "getAll" | "getAllKeys"> & {
  getAll(): TargetedRequest<PushLogRecord[]>;
  getAllKeys(): TargetedRequest<IDBValidKey[]>;
};

// one record as the board is sent it (/clientlog)
interface PushLogReport {
  kind: string;
  box?: string;
  tap?: string;
  windows?: number;
  route?: string;
  focus?: string;
  opened?: string;
  ms?: number;
  age?: number;
  stage?: string;
  at?: number;
  worker?: string;
  visibility?: string;
  focused?: string;
  outcome?: string;
  reason?: string;
  status?: number;
  ago?: number;
  n?: number;
}
