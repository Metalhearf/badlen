// 229 also catches Safari, which reports the confirming key after compositionend has fired.
export const composing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;
