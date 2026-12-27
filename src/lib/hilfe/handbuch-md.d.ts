/** `docs/handbuch/*.md`, umgewandelt von scripts/hilfe/handbuch-loader.mjs */
declare module '*.md' {
  const kapitel: import('./typen').HilfeKapitel
  export default kapitel
}
