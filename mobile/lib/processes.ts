import type { ProcessInfo } from '@/lib/api/types';

export type ProcessSort = 'cpu' | 'memory' | 'name';

/**
 * How many rows the task manager draws. A laptop runs 300+ processes, and drawing them all
 * froze the owner's phone (2026-12-22). Search still looks through every process.
 */
export const MAX_PROCESS_ROWS = 30;

/** Readable names for common Windows processes. Anything else just loses its ".exe". */
const KNOWN_NAMES: Record<string, string> = {
  'chrome.exe': 'Chrome',
  'code.exe': 'VS Code',
  'discord.exe': 'Discord',
  'explorer.exe': 'File Explorer',
  'firefox.exe': 'Firefox',
  'msedge.exe': 'Microsoft Edge',
  'notion.exe': 'Notion',
  'nvcontainer.exe': 'NVIDIA Container',
  'obs64.exe': 'OBS Studio',
  'ollama.exe': 'Ollama',
  'onedrive.exe': 'OneDrive',
  'python.exe': 'Python',
  'spotify.exe': 'Spotify',
  'steam.exe': 'Steam',
  'whatsapp.exe': 'WhatsApp',
  'windowsterminal.exe': 'Windows Terminal',
};

/** "msedge.exe" → "Microsoft Edge", "blender.exe" → "Blender". */
export function friendlyProcessName(processName: string): string {
  const known = KNOWN_NAMES[processName.toLowerCase()];
  if (known) return known;
  const base = processName.replace(/\.exe$/i, '');
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** Matches the readable name, the process name or the start of the PID. */
export function filterProcesses(processes: readonly ProcessInfo[], query: string): ProcessInfo[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...processes];
  return processes.filter(
    (process) =>
      friendlyProcessName(process.name).toLowerCase().includes(needle) ||
      process.name.toLowerCase().includes(needle) ||
      String(process.pid).startsWith(needle),
  );
}

/** Busiest first for CPU and memory; A–Z for name. Ties fall back to the other measure. */
export function sortProcesses(processes: readonly ProcessInfo[], sort: ProcessSort): ProcessInfo[] {
  const list = [...processes];
  switch (sort) {
    case 'cpu':
      return list.sort((a, b) => b.cpu_percent - a.cpu_percent || b.mem_mb - a.mem_mb);
    case 'memory':
      return list.sort((a, b) => b.mem_mb - a.mem_mb || b.cpu_percent - a.cpu_percent);
    case 'name':
      return list.sort(
        (a, b) =>
          friendlyProcessName(a.name).localeCompare(friendlyProcessName(b.name)) || a.pid - b.pid,
      );
  }
}
