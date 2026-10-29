// The tab has one client and no proxy in front of it: an empty list and a plain IP test do.
export * from 'unenv/node/net';
export class BlockList {
  addAddress() {}
  addSubnet() {}
  addRange() {}
  check() {
    return false;
  }
}
export const isIPv4 = (s) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s);
export const isIPv6 = (s) => s.includes(':');
export const isIP = (s) => (isIPv4(s) ? 4 : isIPv6(s) ? 6 : 0);
export default { BlockList, isIP, isIPv4, isIPv6 };
