export function isIPv6(s: string): boolean;
export function tokensFromHosts(hosts: readonly { name?: string; host?: string; user?: string }[] | undefined, profileName?: string): string[];
export function findRedactions(text: string, tokens?: readonly string[]): [number, number][];
