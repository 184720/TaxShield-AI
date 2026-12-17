import type { Industry, PrcLawCategory } from '@/modules/domain/types';

/** Local, structured policy reference grounded strictly in PRC laws and domestic standards. */
export interface PolicyArticle {
  id: string;
  title: string;
  documentNumber: string;
  issuer: string;
  effectiveDate: string;
  status: 'current' | 'review-required' | 'superseded';
  articleNumber: string;
  content: string;
  riskTypes: string[];
  industries: Industry[];
  lawCategory?: PrcLawCategory;
  scopeBoundary?: string;
}
