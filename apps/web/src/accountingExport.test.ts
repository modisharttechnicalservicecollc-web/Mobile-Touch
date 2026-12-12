import test from "node:test";
import assert from "node:assert/strict";
import { accountingFilterLabel } from "./accountingExport.ts";

test("accountingFilterLabel formats branch name and code or All branches", () => {
  assert.equal(accountingFilterLabel("", ""), "All branches");
  assert.equal(accountingFilterLabel("Main Shop", "BR-001"), "Main Shop (BR-001)");
});
