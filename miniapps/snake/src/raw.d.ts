/** `import text from './file.html?raw'` gives the file's contents as a string. */
declare module '*?raw' {
  const content: string;
  export default content;
}
