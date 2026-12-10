// Validates the long URL a user wants to shorten.
// A URL shortener is a favourite tool for abuse, so we are strict:
//  - only http/https (no javascript:, data:, file:, ftp: ...)
//  - no internal addresses (localhost, private and link-local IPs)
//  - no links back to our own domain (redirect loops)
//  - no user:password@host tricks
//  - optional blocklist of domains
import { isIP } from 'node:net';
import { AppError } from './errors.js';

export const MAX_URL_LENGTH = 2048;

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa'];

function invalid(message) {
  return new AppError(400, 'INVALID_URL', message);
}

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, part) => acc * 256 + Number(part), 0);
}

const PRIVATE_V4_RANGES = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (includes the cloud metadata address)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved + broadcast
].map(([base, bits]) => [ipv4ToInt(base), bits]);

export function isPrivateIPv4(ip) {
  const value = ipv4ToInt(ip);
  return PRIVATE_V4_RANGES.some(([base, bits]) => {
    const size = 2 ** (32 - bits);
    return value >= base && value < base + size;
  });
}

export function isPrivateIPv6(ip) {
  const v = ip.toLowerCase();
  if (v === '::' || v === '::1') return true;
  // IPv4-mapped (::ffff:127.0.0.1 or ::ffff:7f00:1)
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  if (v.startsWith('::ffff:')) return true; // hex-form mapped addresses: be conservative
  const first = Number.parseInt(v.split(':')[0] || '0', 16);
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

function matchesDomain(hostname, domain) {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

/**
 * Validate and normalise a long URL.
 * @param {unknown} input
 * @param {object} [opts]
 * @param {string[]} [opts.ownHosts]  hostnames that belong to this service
 * @param {string[]} [opts.blocklist] blocked domains (subdomains included)
 * @returns {string} the normalised URL
 */
export function validateLongUrl(input, { ownHosts = [], blocklist = [] } = {}) {
  if (typeof input !== 'string' || input.trim() === '') throw invalid('long_url is required');
  const raw = input.trim();
  if (raw.length > MAX_URL_LENGTH) throw invalid(`long_url must be at most ${MAX_URL_LENGTH} characters`);

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw invalid('long_url is not a valid absolute URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw invalid('Only http and https links can be shortened');
  }
  if (url.username || url.password) {
    throw invalid('Links with embedded credentials (user:password@host) are not allowed');
  }

  // WHATWG URL already lower-cases the host and normalises odd IPv4 forms
  // such as http://2130706433/ or http://0x7f.1/ into 127.0.0.1.
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) throw invalid('long_url must include a host name');

  const ipVersion = isIP(hostname);
  if (ipVersion === 4 && isPrivateIPv4(hostname)) throw invalid('Links to private or internal addresses are not allowed');
  if (ipVersion === 6 && isPrivateIPv6(hostname)) throw invalid('Links to private or internal addresses are not allowed');

  if (ipVersion === 0) {
    if (hostname === 'localhost' || BLOCKED_SUFFIXES.some((s) => hostname.endsWith(s))) {
      throw invalid('Links to private or internal addresses are not allowed');
    }
    if (!hostname.includes('.')) throw invalid('long_url must use a fully qualified domain name');
  }

  const own = ownHosts.filter(Boolean).map((h) => h.toLowerCase());
  if (own.some((h) => matchesDomain(hostname, h))) {
    throw invalid('Links that point back to this service are not allowed (redirect loop)');
  }

  if (blocklist.some((d) => matchesDomain(hostname, d.toLowerCase()))) {
    throw new AppError(400, 'URL_BLOCKED', 'This destination domain is blocked');
  }

  return url.toString();
}
