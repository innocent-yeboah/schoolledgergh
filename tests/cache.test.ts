import { describe, expect, it } from "vitest";
import { clearOfflineLedgerStorage, prepareLedgerCacheForUser, type LedgerStorage } from "@/lib/data/cache";

class MemoryStorage implements LedgerStorage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.values.has(key) ? this.values.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("offline ledger cache", () => {
  it("clears ledger keys from local and session storage and leaves other keys", () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    local.setItem("slgh.cache.v1.user-a", "{\"students\":[]}");
    local.setItem("slgh.cache.last-user", "user-a");
    local.setItem("slgh.pending-school.v1", "keep");
    session.setItem("slgh.cache.v1.user-a", "{\"students\":[]}");
    session.setItem("other", "keep");

    clearOfflineLedgerStorage({ local, session });

    expect(local.getItem("slgh.cache.v1.user-a")).toBeNull();
    expect(local.getItem("slgh.cache.last-user")).toBeNull();
    expect(local.getItem("slgh.pending-school.v1")).toBe("keep");
    expect(session.getItem("slgh.cache.v1.user-a")).toBeNull();
    expect(session.getItem("other")).toBe("keep");
  });

  it("clears the previous school before a different user is loaded", () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    local.setItem("slgh.cache.v1.user-a", "{\"students\":[]}");
    local.setItem("slgh.cache.last-user", "user-a");
    session.setItem("slgh.cache.v1.user-a", "{\"students\":[]}");

    prepareLedgerCacheForUser("user-b", { local, session });

    expect(local.getItem("slgh.cache.v1.user-a")).toBeNull();
    expect(local.getItem("slgh.cache.last-user")).toBeNull();
    expect(session.getItem("slgh.cache.v1.user-a")).toBeNull();
  });

  it("keeps the same user's offline copy", () => {
    const local = new MemoryStorage();
    local.setItem("slgh.cache.v1.user-a", "{\"students\":[]}");
    local.setItem("slgh.cache.last-user", "user-a");

    prepareLedgerCacheForUser("user-a", { local, session: new MemoryStorage() });

    expect(local.getItem("slgh.cache.v1.user-a")).toBe("{\"students\":[]}");
    expect(local.getItem("slgh.cache.last-user")).toBe("user-a");
  });
});
