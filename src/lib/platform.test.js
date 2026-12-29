import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { isNativeApp } from "./platform.js";

const here = dirname(fileURLToPath(import.meta.url));

describe("isNativeApp", () => {
  it("is false on the website / Node (web platform)", () => {
    assert.equal(isNativeApp(), false);
  });

  it("is true when Capacitor is mocked as a native Android shell", () => {
    const result = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
          globalThis.CapacitorCustomPlatform = { name: "android" };
          const { isNativeApp } = await import(${JSON.stringify(join(here, "platform.js"))});
          if (isNativeApp() !== true) {
            console.error("expected native mock to return true, got", isNativeApp());
            process.exit(1);
          }
        `,
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });

  it("is true when Capacitor is mocked as a native iOS shell", () => {
    const result = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
          globalThis.CapacitorCustomPlatform = { name: "ios" };
          const { isNativeApp } = await import(${JSON.stringify(join(here, "platform.js"))});
          if (isNativeApp() !== true) {
            console.error("expected native mock to return true, got", isNativeApp());
            process.exit(1);
          }
        `,
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });
});
