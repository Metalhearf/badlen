// Mail, quotes and PDF need the network or the file system: built freely, refused when used.
const refuse = () => Promise.reject(new Error('Not available in the demonstration'));
const offline = new Proxy(function () {}, {
  get: (_t, k) =>
    k === '__esModule' ? false : k === 'default' ? offline : k === 'then' ? undefined : refuse,
  construct: () => offline,
  apply: () => offline,
});
module.exports = offline;
