export declare function parseRepository(input: string): {
  owner: string;
  name: string;
  url: string;
};

export declare function safeExternalUrl(value: string): string | null;
