import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyAuthTransition } from "./authSessionTransition.ts";

describe("classifyAuthTransition", () => {
  it("does not trigger loading or screen reset on TOKEN_REFRESHED for the same user", () => {
    const result = classifyAuthTransition("TOKEN_REFRESHED", "user-1", "user-1");
    assert.deepEqual(result, { action: "refresh_only" });
  });

  it("does not trigger loading or screen reset on SIGNED_IN for the same user", () => {
    const result = classifyAuthTransition("SIGNED_IN", "user-1", "user-1");
    assert.deepEqual(result, { action: "refresh_only" });
  });

  it("triggers new_sign_in when there was no previous user or user id changed", () => {
    assert.deepEqual(classifyAuthTransition("SIGNED_IN", null, "user-1"), {
      action: "new_sign_in",
    });
    assert.deepEqual(classifyAuthTransition("SIGNED_IN", "user-1", "user-2"), {
      action: "new_sign_in",
    });
  });

  it("returns signed_out when next user is null", () => {
    assert.deepEqual(classifyAuthTransition("SIGNED_OUT", "user-1", null), {
      action: "signed_out",
    });
  });
});
