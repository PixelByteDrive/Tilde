/** One plain address: no name, no list, and nothing that could end a header. */
const ADDRESS =
  /^[^\s\p{C}@"<>(),:;\\[\]]+@[^\s\p{C}@"<>(),:;\\[\]]+\.[^\s\p{C}@"<>(),:;\\[\].]+$/u;

export const isAddress = (text: string) => text.length <= 320 && ADDRESS.test(text);

/**
 * The addresses in text someone typed or pasted, such as `Ada <ada@example.org>, bob@example.org`.
 * `rest` is what could not be read as one.
 */
export function readAddresses(text: string) {
  const addresses = new Set<string>();
  const rest: string[] = [];
  // A quoted name may hold a comma.
  for (const entry of text.replace(/"[^"]*"/g, ' ').split(/[,;\n]/)) {
    const bracketed = [...entry.matchAll(/<([^<>]*)>/g)].map((match) => match[1]).join(' ');
    for (const word of (bracketed || entry).split(/\s+/).filter(Boolean)) {
      if (isAddress(word)) addresses.add(word.toLowerCase());
      else rest.push(word);
    }
  }
  return { addresses: [...addresses], rest: rest.join(' ') };
}
