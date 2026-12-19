export const sessionChannel = "moonlit-table-session";
export const sessionEventKey = "moonlit-table-session-changed";

export function notifySessionChange() {
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(sessionChannel);
    channel.postMessage("changed");
    channel.close();
  } else {
    try {
      localStorage.setItem(sessionEventKey, crypto.randomUUID());
    } catch {
      // Focus and page restoration still revalidate when storage is unavailable.
    }
  }
}
