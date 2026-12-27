import { createContext, useContext } from 'react';

import { nightInk, type Ink } from '@/constants/ink';

const InkContext = createContext<Ink>(nightInk);

/** Home gives this the ink that is readable on the sky right now. */
export const InkProvider = InkContext.Provider;

export function useInk(): Ink {
  return useContext(InkContext);
}
