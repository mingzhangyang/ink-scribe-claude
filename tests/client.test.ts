import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clientHash, clientKey, networkOf } from "../worker/client.ts";
import type { Env } from "../worker/env.ts";

const from = (headers: Record<string, string>) => new Request("https://ink.example/", { headers });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("networkOf", () => {
  it("reduces every spelling of an IPv6 address to its /64", () => {
    for (const address of [
      "2001:db8:12:34::1",
      "2001:DB8:12:34:ffff:ffff:ffff:ffff",
      "2001:0db8:0012:0034:0000:0000:0000:0001",
      "2001:db8:12:34::192.0.2.1",
      " 2001:db8:12:34:a::%eth0 ",
    ]) {
      expect(networkOf(address), address).toBe("2001:db8:12:34::/64");
    }
    expect(networkOf("2001:db8:12:35::1")).toBe("2001:db8:12:35::/64");
    expect(networkOf("::1")).toBe("0:0:0:0::/64");
    expect(networkOf("fe80::")).toBe("fe80:0:0:0::/64");
  });

  it("keeps IPv4 addresses whole, including IPv4-mapped IPv6", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("::FFFF:cb00:7107")).toBe("203.0.113.7");
  });

  it("leaves malformed values as they are instead of merging them into one network", () => {
    for (const value of ["1:2:3", "1::2::3", "1:2:3:4:5:6:7:8:9", "g::1", "::ffff:300.1.1.1", "1:2:3:4:5:6:7::8"]) {
      expect(networkOf(value), value).toBe(value);
    }
  });
});

describe("clientKey", () => {
  it("prefers the address Cloudflare reports", () => {
    expect(clientKey(from({ "CF-Connecting-IP": "203.0.113.7", "X-Forwarded-For": "198.51.100.1" }))).toBe("203.0.113.7");
    expect(clientKey(from({ "X-Forwarded-For": "2001:db8::1, 198.51.100.1" }))).toBe("2001:db8:0:0::/64");
    expect(clientKey(from({}))).toBe("anonymous");
  });
});

describe("clientHash", () => {
  const request = from({ "CF-Connecting-IP": "203.0.113.7" });
  const unkeyed = createHash("sha256").update("anonymous-client:203.0.113.7").digest("hex");

  it("cannot be reproduced from the address alone once a secret is set", async () => {
    const first = await clientHash({ CLIENT_HASH_SECRET: "first secret" } as Env, request);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(unkeyed);
    expect(await clientHash({ CLIENT_HASH_SECRET: "first secret" } as Env, request)).toBe(first);
    expect(await clientHash({ CLIENT_HASH_SECRET: "second secret" } as Env, request)).not.toBe(first);
    expect(await clientHash({ CLIENT_HASH_SECRET: "first secret" } as Env, from({ "CF-Connecting-IP": "203.0.113.8" }))).not.toBe(first);
  });

  it("falls back to the unkeyed hash and warns once without naming the client", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await clientHash({} as Env, request)).toBe(unkeyed);
    expect(await clientHash({ CLIENT_HASH_SECRET: "  " } as Env, request)).toBe(unkeyed);
    expect(warn.mock.calls).toEqual([['{"event":"config.missing_client_hash_secret"}']]);
  });
});
