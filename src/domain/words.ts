/** What may be kept of the words a service ended with: one line, with no address of a page and no name of a file. */
export const lastWords = (said: string) =>
  said
    .split('\n')[0]
    .replace(/(^|[\s(=:,])'[^']*'/g, '$1…')
    // Up to the last part with a slash, so that a folder with a space in its name goes whole.
    .replace(/[^\s"']*[\/\\][\w.-](?:.*[\/\\])?[^\s"']*/g, '…')
    .replace(/[^\s"'(…]+\.[A-Za-z]\w*/g, '…')
    .slice(0, 300);
