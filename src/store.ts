import { createDemoStore } from './domain';

// Keep the store outside React components so UI refreshes retain one subscription owner.
export const store = createDemoStore((() => {
  try { return window.localStorage; } catch { return null; }
})());
