import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  clearStoredOwnerBranches,
  isAssignedBranchForbidden,
  readLastSingleBranch,
  readStoredOwnerBranch,
  resolveSingleBranchId,
  writeStoredOwnerBranch,
} from "./branchSelection.ts";

function installMockSessionStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
  (globalThis as unknown as { sessionStorage: typeof mockStorage }).sessionStorage = mockStorage;
  return store;
}

describe("branchSelection helpers", () => {
  it("never leaks owner stored branch to non-owner roles (topBranchId === undefined)", () => {
    installMockSessionStorage();
    writeStoredOwnerBranch("br-2");
    assert.equal(readStoredOwnerBranch(), "br-2");
    assert.equal(readLastSingleBranch(), "br-2");

    const allBranches = [{ id: "br-1" }, { id: "br-2" }, { id: "br-3" }];
    // Owner with top bar on All Branches ("") uses remembered br-2
    assert.equal(resolveSingleBranchId(allBranches, "", "br-1"), "br-2");
    // Non-owner (topBranchId === undefined) ignores remembered br-2 and uses assigned br-1
    assert.equal(resolveSingleBranchId(allBranches, undefined, "br-1"), "br-1");
  });

  it("clearStoredOwnerBranches clears both owner branch keys on login/logout", () => {
    installMockSessionStorage();
    writeStoredOwnerBranch("br-2");
    clearStoredOwnerBranches();
    assert.equal(readStoredOwnerBranch(), "");
    assert.equal(readLastSingleBranch(), "");
  });

  it("isAssignedBranchForbidden detects 403 assigned-branch errors", () => {
    const err403 = Object.assign(new Error("Admin can only access the assigned branch."), {
      status: 403,
    });
    const errBilling403 = Object.assign(new Error("You can only bill for your assigned branch."), {
      status: 403,
    });
    const err500 = Object.assign(new Error("Admin can only access the assigned branch."), {
      status: 500,
    });
    assert.equal(isAssignedBranchForbidden(err403), true);
    assert.equal(isAssignedBranchForbidden(errBilling403), true);
    assert.equal(isAssignedBranchForbidden(err500), false);
  });
});
