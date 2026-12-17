import { PRC_LAW_LIBRARY, prcLawToPolicyArticle } from './prc-laws';
import type { PolicyArticle } from './types';

// Local structured PRC four-law policy store (excludes conditional state-audit entries from generic un-gated fallback).
export const POLICY_LIBRARY: PolicyArticle[] = PRC_LAW_LIBRARY.map(prcLawToPolicyArticle);
