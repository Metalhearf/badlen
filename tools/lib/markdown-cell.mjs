/**
 * Text safe inside a Markdown table cell. A backslash is doubled only where it sits in
 * front of a pipe: doubling every one would turn the `\d` of a regular expression in a
 * code span into `\\d`.
 */
export const cell = (text) => text.replace(/(\\*)\|/g, '$1$1\\|');
