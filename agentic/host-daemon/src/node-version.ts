/** What to tell the user when Node.js is older than `range` (`>=22.19.0`) asks for. */
export function refuseNode(range: string, version: string): string | undefined {
  const parts = (text: string) => text.match(/\d+/g)!.map(Number);
  const [major, minor] = parts(range);
  const [ownMajor, ownMinor] = parts(version);
  if (ownMajor > major || (ownMajor === major && ownMinor >= minor)) return undefined;
  return `Node.js ${major}.${minor} or newer is needed, this is ${version}. Install it from https://nodejs.org and run the command again.`;
}
