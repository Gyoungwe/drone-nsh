/**
 * Minimal PDF page payload contract retained after Plan A removal of RefinedTextView.
 */
export interface ReaderPdfPageData {
  readonly number: number;
  readonly html: string;
  readonly pages: number;
  readonly text?: string;
}
