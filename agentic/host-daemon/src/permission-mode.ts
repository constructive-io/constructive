import type { PermissionMode } from './contracts.js';
import { isPermissionMode, PERMISSION_MODES } from './contracts.js';

export function assertPermissionMode(value: unknown): asserts value is PermissionMode {
  if (!isPermissionMode(value)) {
    throw Object.assign(
      new Error(
        `permissionMode must be one of ${PERMISSION_MODES.join(', ')} (got ${String(value)})`,
      ),
      { status: 400 },
    );
  }
}
