/** The same serialized UTF-8 workspace measure used for admission, not JS heap usage. */
export const workspaceLimits = { captures: 10, snapshots: 50, bytes: 8 * 1024 * 1024 } as const;

interface CaptureWorkspace {
  captures: readonly unknown[];
  frames: readonly unknown[];
  snapshots: readonly unknown[];
}

export function workspaceSerializedBytes(data: CaptureWorkspace): number {
  return new Blob([JSON.stringify(data)]).size;
}

function allowance(used: number, limit: number) {
  return { used, limit, remaining: Math.max(0, limit - used) };
}

export function workspaceUsage(data: CaptureWorkspace) {
  return {
    captures: allowance(data.captures.length, workspaceLimits.captures),
    snapshots: allowance(data.snapshots.length, workspaceLimits.snapshots),
    serialized: allowance(workspaceSerializedBytes(data), workspaceLimits.bytes),
    frames: data.frames.length,
  };
}
export type WorkspaceUsage = ReturnType<typeof workspaceUsage>;
