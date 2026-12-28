export type SettingsFile = {
  path: string;
  read(): Promise<{ raw: unknown } | { none: true } | { broken: string }>;
};
