export function parseStartArgs(argv?: string[]): { port?: string; host?: string };
export function resolveListenPort(
  env?: Record<string, string | undefined>,
  options?: { cliPort?: string; portInUse?: boolean },
): string;
export function isPortOccupied(port: number | string, host?: string): Promise<boolean>;
export function startProductionServer(): Promise<void>;

