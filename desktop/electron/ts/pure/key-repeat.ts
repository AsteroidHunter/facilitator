// a key held down sends keyDown again and again (isAutoRepeat true after the first).
// New Tab and Show or Hide Terminal are once-per-press: a held key makes one tab, or
// one flip. worked out here with no electron in it, so it is tested alone
const ONCE_PER_PRESS = new Set(["new-tab", "toggle"]);

// true for a held key's repeats of a command that is once per press: the first
// keyDown is not a repeat and goes on as it did
function isHeldRepeat(input: { type?: string; isAutoRepeat?: boolean } | null | undefined, name: string | null): boolean {
  return !!input && input.type === "keyDown" && input.isAutoRepeat === true && !!name && ONCE_PER_PRESS.has(name);
}

module.exports = { ONCE_PER_PRESS, isHeldRepeat } satisfies Api;
export type Api = { ONCE_PER_PRESS: typeof ONCE_PER_PRESS; isHeldRepeat: typeof isHeldRepeat };
