import type { Env } from "./env.ts";
import { sha256Hex, toHex } from "./store.ts";

/** 解析为 8 组 16 位数字；不是合法的 IPv6 地址时返回 null。 */
function ipv6Groups(address: string): number[] | null {
  let text = address.replace(/%.*$/, "");
  const embedded = text.match(/^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (embedded) {
    const [a, b, c, d] = embedded.slice(2).map(Number);
    if ([a, b, c, d].some((byte) => byte > 255)) return null;
    text = `${embedded[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const [head, tail] = [halves[0], halves[1] ?? ""].map((half) => (half ? half.split(":") : []));
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  return groups.every((group) => /^[0-9a-f]{1,4}$/.test(group)) ? groups.map((group) => parseInt(group, 16)) : null;
}

/**
 * 限流使用的网络标识。IPv6 用户通常至少分到一个 /64，可以在其中任意更换地址，因此只取前 64 位；
 * IPv4 与映射到 IPv6 的 IPv4 地址使用完整地址。
 */
export function networkOf(address: string): string {
  const ip = address.trim().toLowerCase();
  const groups = ip.includes(":") ? ipv6Groups(ip) : null;
  if (!groups) return ip;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".");
  }
  return `${groups.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
}

export function clientKey(request: Request): string {
  const address = request.headers.get("CF-Connecting-IP") ?? request.headers.get("X-Forwarded-For")?.split(",")[0];
  return address?.trim() ? networkOf(address) : "anonymous";
}

let warnedMissingSecret = false;

/**
 * 写入 D1 的客户端标识。IPv4 只有约 43 亿个，不带密钥的哈希可以逐个试算还原；
 * 配置 CLIENT_HASH_SECRET 后使用 HMAC，只拿到数据库无法还原。未配置时沿用不带密钥的哈希，免密钥发布不中断。
 * purpose 不同时，同一客户端的哈希也不同，用途之间无法互相关联。
 */
export async function clientHash(env: Env, request: Request, purpose = "anonymous-client"): Promise<string> {
  const subject = `${purpose}:${clientKey(request)}`;
  const secret = env.CLIENT_HASH_SECRET?.trim();
  if (!secret) {
    if (!warnedMissingSecret) console.warn(JSON.stringify({ event: "config.missing_client_hash_secret" }));
    warnedMissingSecret = true;
    return sha256Hex(subject);
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(subject)));
}
