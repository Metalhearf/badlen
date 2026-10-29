// `require('stream')` is the Stream class in Node, and jws inherits from it on load.
const { EventEmitter } = require('unenv/node/events');
const ns = require('unenv/node/stream');
class Stream extends EventEmitter {
  pipe(dest) {
    return dest;
  }
}
module.exports = Object.assign(Stream, ns, { Stream, default: Stream });
