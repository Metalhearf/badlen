// The demonstration signs in without a password; nothing here protects anything.
exports.argon2id = 2;
exports.hash = async (p) => `demo$${p}`;
exports.verify = async (h, p) => h === `demo$${p}`;
