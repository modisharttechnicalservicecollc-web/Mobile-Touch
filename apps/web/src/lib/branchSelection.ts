const OWNER_BRANCH_STORAGE_KEY = "mt_owner_selected_branch_v1";
const OWNER_LAST_SINGLE_BRANCH_KEY = "mt_owner_last_single_branch_v1";

export function readStoredOwnerBranch(): string {
  try {
    return sessionStorage.getItem(OWNER_BRANCH_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function writeStoredOwnerBranch(branchId: string): void {
  try {
    sessionStorage.setItem(OWNER_BRANCH_STORAGE_KEY, branchId);
    if (branchId) {
      sessionStorage.setItem(OWNER_LAST_SINGLE_BRANCH_KEY, branchId);
    }
  } catch {
    // Ignore storage errors
  }
}

export function readLastSingleBranch(): string {
  try {
    return sessionStorage.getItem(OWNER_LAST_SINGLE_BRANCH_KEY) || "";
  } catch {
    return "";
  }
}

export function resolveSingleBranchId<T extends { id: string }>(
  branches: T[],
  topBranchId?: string,
  currentBranchId?: string
): string {
  if (topBranchId && branches.some((b) => b.id === topBranchId)) {
    return topBranchId;
  }
  const remembered = readLastSingleBranch();
  if (remembered && branches.some((b) => b.id === remembered)) {
    return remembered;
  }
  if (currentBranchId && branches.some((b) => b.id === currentBranchId)) {
    return currentBranchId;
  }
  return branches[0]?.id || "";
}
