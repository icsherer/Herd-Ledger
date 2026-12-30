import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  APP_WEB_ORIGIN,
  getPasswordResetRedirectTo,
  urlIndicatesPasswordRecovery,
  capturePasswordRecoveryFromUrl,
  isPasswordRecoveryPending,
  markPasswordRecovery,
  clearPasswordRecovery,
} from "./passwordReset.js";

describe("getPasswordResetRedirectTo", () => {
  it("uses the current web origin so reset links return to the running app", () => {
    assert.equal(
      getPasswordResetRedirectTo({ native: false, origin: "https://app.herdledger.app" }),
      "https://app.herdledger.app",
    );
    assert.equal(
      getPasswordResetRedirectTo({ native: false, origin: "http://localhost:5173" }),
      "http://localhost:5173",
    );
  });

  it("sends native Capacitor requests to the public web origin", () => {
    assert.equal(
      getPasswordResetRedirectTo({ native: true, origin: "https://localhost" }),
      APP_WEB_ORIGIN,
    );
    assert.equal(
      getPasswordResetRedirectTo({ native: true, origin: "capacitor://localhost" }),
      APP_WEB_ORIGIN,
    );
  });

  it("falls back to the public web origin when no usable origin is available", () => {
    assert.equal(getPasswordResetRedirectTo({ native: false, origin: "" }), APP_WEB_ORIGIN);
    assert.equal(getPasswordResetRedirectTo({ native: false, origin: "localhost" }), APP_WEB_ORIGIN);
  });
});

describe("urlIndicatesPasswordRecovery", () => {
  it("detects implicit-flow recovery hashes used by the current supabase-js client", () => {
    assert.equal(
      urlIndicatesPasswordRecovery("https://app.herdledger.app/#access_token=tok&type=recovery"),
      true,
    );
    assert.equal(
      urlIndicatesPasswordRecovery("https://app.herdledger.app/#type=recovery&refresh_token=r"),
      true,
    );
  });

  it("detects type=recovery on the query string", () => {
    assert.equal(
      urlIndicatesPasswordRecovery("https://app.herdledger.app/?type=recovery&code=abc"),
      true,
    );
  });

  it("ignores ordinary app URLs and non-recovery auth callbacks", () => {
    assert.equal(urlIndicatesPasswordRecovery("https://app.herdledger.app/"), false);
    assert.equal(urlIndicatesPasswordRecovery("https://app.herdledger.app/#access_token=tok&type=signup"), false);
    assert.equal(urlIndicatesPasswordRecovery("https://herdledger.app/reset"), false);
    assert.equal(urlIndicatesPasswordRecovery(""), false);
  });
});

describe("password recovery session flag", () => {
  beforeEach(() => {
    clearPasswordRecovery();
  });

  it("captures recovery from the landing URL before the hash is consumed", () => {
    assert.equal(isPasswordRecoveryPending(), false);
    assert.equal(
      capturePasswordRecoveryFromUrl("https://app.herdledger.app/#access_token=tok&type=recovery"),
      true,
    );
    assert.equal(isPasswordRecoveryPending(), true);
  });

  it("stays pending after the recovery hash is gone, matching supabase-js URL cleanup", () => {
    capturePasswordRecoveryFromUrl("https://app.herdledger.app/#access_token=tok&type=recovery");
    assert.equal(urlIndicatesPasswordRecovery("https://app.herdledger.app/"), false);
    assert.equal(isPasswordRecoveryPending(), true);
  });

  it("clears after the new password is saved so the app can load normally", () => {
    markPasswordRecovery();
    clearPasswordRecovery();
    assert.equal(isPasswordRecoveryPending(), false);
  });
});
