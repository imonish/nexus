import { PHONE_ID } from '@/lib/api/mock-data';
import { selectApiMode, useSession } from '@/lib/store/session';

/** The id of the device this app runs on: the one it was paired as, or the demo hub's phone. */
export function useOwnDeviceId(): string | null {
  const mode = useSession(selectApiMode);
  const pairedId = useSession((state) => state.deviceId);
  return mode === 'mock' ? PHONE_ID : pairedId;
}
