// Lets a screen say it holds unsaved work, so the router can ask first.
let guard: (() => boolean) | null = null;
export const setLeaveGuard = (fn: (() => boolean) | null) => { guard = fn; };
export const hasUnsavedWork = () => !!guard?.();
