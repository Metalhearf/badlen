// unenv leaves these unimplemented; the language answers each of them directly.
const tag = (v) => Object.prototype.toString.call(v).slice(8, -1);
export const isTypedArray = (v) => ArrayBuffer.isView(v) && !(v instanceof DataView);
export const isArrayBufferView = (v) => ArrayBuffer.isView(v);
export const isUint8Array = (v) => v instanceof Uint8Array;
export const isArrayBuffer = (v) => v instanceof ArrayBuffer;
export const isAnyArrayBuffer = (v) => isArrayBuffer(v);
export const isSharedArrayBuffer = () => false;
export const isDataView = (v) => v instanceof DataView;
export const isDate = (v) => v instanceof Date;
export const isRegExp = (v) => v instanceof RegExp;
export const isMap = (v) => v instanceof Map;
export const isSet = (v) => v instanceof Set;
export const isWeakMap = (v) => v instanceof WeakMap;
export const isWeakSet = (v) => v instanceof WeakSet;
export const isPromise = (v) => v instanceof Promise;
export const isNativeError = (v) => v instanceof Error;
export const isProxy = () => false;
export const isExternal = () => false;
export const isModuleNamespaceObject = (v) => tag(v) === 'Module';
export const isBoxedPrimitive = (v) =>
  ['Number', 'String', 'Boolean', 'BigInt', 'Symbol'].includes(tag(v)) && typeof v === 'object';
export const isAsyncFunction = (v) => tag(v) === 'AsyncFunction';
export const isGeneratorFunction = (v) =>
  tag(v) === 'GeneratorFunction' || tag(v) === 'AsyncGeneratorFunction';
export const isGeneratorObject = (v) => tag(v) === 'Generator';
export const isArgumentsObject = (v) => tag(v) === 'Arguments';
export const isKeyObject = () => false;
export const isCryptoKey = (v) => tag(v) === 'CryptoKey';
export default {
  isTypedArray,
  isArrayBufferView,
  isUint8Array,
  isArrayBuffer,
  isAnyArrayBuffer,
  isSharedArrayBuffer,
  isDataView,
  isDate,
  isRegExp,
  isMap,
  isSet,
  isWeakMap,
  isWeakSet,
  isPromise,
  isNativeError,
  isProxy,
  isExternal,
  isModuleNamespaceObject,
  isBoxedPrimitive,
  isAsyncFunction,
  isGeneratorFunction,
  isGeneratorObject,
  isArgumentsObject,
  isKeyObject,
  isCryptoKey,
};
