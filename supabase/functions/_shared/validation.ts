export function parseRepository(input: string) {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Enter a GitHub repository URL, such as https://github.com/you/project.');
  }
  const match = url.pathname.match(/^\/([a-zA-Z0-9-]+)\/([a-zA-Z0-9_.-]+?)\/?$/);
  if (
    url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username ||
    url.password || url.search || url.hash || !match
  ) throw new Error('Use a direct https://github.com/owner/repository URL.');
  const owner = match[1];
  const name = match[2].replace(/\.git$/, '');
  if (!name || name === '.' || name === '..') throw new Error('Enter a valid repository name.');
  return { owner, name, url: `https://github.com/${owner}/${name}` };
}

export function safeExternalUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
