const test = require("node:test");
const assert = require("node:assert/strict");
const { createAuthMiddleware } = require("../middleware/authMiddleware");
const { createAccessToken } = require("../localAuthTokens");

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function createSupabaseMock({ user = null, userError = null, profile = null, profileError = null } = {}) {
  return {
    auth: {
      async getUser() {
        return { data: { user }, error: userError };
      },
    },
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async single() {
          return { data: profile, error: profileError };
        },
      };
    },
  };
}

test("rejects missing Authorization header with 401", async () => {
  const { authenticate } = createAuthMiddleware({
    supabaseAdmin: createSupabaseMock(),
    getNativeSession: async () => null,
  });

  const req = { headers: {} };
  const res = createMockRes();
  let nextCalled = false;

  await authenticate({ roles: ["owner"] })(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, {
    success: false,
    message: "Authentication required.",
    data: null,
  });
});

test("rejects invalid Supabase token with 401", async () => {
  const { authenticate } = createAuthMiddleware({
    supabaseAdmin: createSupabaseMock({ user: null, userError: new Error("bad jwt") }),
    getNativeSession: async () => null,
  });

  const req = { headers: { authorization: "Bearer bad-token" } };
  const res = createMockRes();
  let nextCalled = false;

  await authenticate({ roles: ["owner"] })(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
  assert.equal(res.body.data, null);
});

test("rejects inactive profile with 403", async () => {
  const { authenticate } = createAuthMiddleware({
    supabaseAdmin: createSupabaseMock({
      user: { id: "user-1", email: "a@b.com" },
      profile: { id: "user-1", full_name: "Test", role: "admin", branch_id: "b1", is_active: false },
    }),
    getNativeSession: async () => null,
  });

  const req = { headers: { authorization: "Bearer valid-jwt" } };
  const res = createMockRes();
  let nextCalled = false;

  await authenticate({ roles: ["owner", "admin"] })(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
});

test("rejects wrong role with 403", async () => {
  const { authenticate } = createAuthMiddleware({
    supabaseAdmin: createSupabaseMock({
      user: { id: "user-2", email: "staff@mobiletouch.local" },
      profile: { id: "user-2", full_name: "Staff", role: "staff", branch_id: "b1", is_active: true },
    }),
    getNativeSession: async () => null,
  });

  const req = { headers: { authorization: "Bearer valid-jwt" } };
  const res = createMockRes();
  let nextCalled = false;

  await authenticate({ roles: ["owner", "admin"] })(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
});

test("rejects mt1_ native token with 401 when allowNative is false", async () => {
  let nativeCalled = false;
  const { authenticate } = createAuthMiddleware({
    supabaseAdmin: createSupabaseMock(),
    getNativeSession: async () => {
      nativeCalled = true;
      return { id: "u1", email: "o@x.com", full_name: "Owner", role: "owner", branch_id: null, is_active: true };
    },
  });

  const req = { headers: { authorization: `Bearer ${createAccessToken()}` } };
  const res = createMockRes();
  let nextCalled = false;

  await authenticate({ roles: ["owner"] })(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nativeCalled, false);
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
});

test("accepts mt1_ native token when allowNative is true and sets req.user and req.profile", async () => {
  const { authenticate } = createAuthMiddleware({
    supabaseAdmin: createSupabaseMock(),
    getNativeSession: async () => ({
      id: "u1",
      email: "owner@shop.local",
      full_name: "Owner",
      role: "owner",
      branch_id: null,
      is_active: true,
    }),
  });

  const req = { headers: { authorization: `Bearer ${createAccessToken()}` } };
  const res = createMockRes();
  let nextCalled = false;

  await authenticate({ roles: ["owner"], allowNative: true })(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.authMode, "native");
  assert.equal(req.user.id, "u1");
  assert.equal(req.profile.role, "owner");
});
