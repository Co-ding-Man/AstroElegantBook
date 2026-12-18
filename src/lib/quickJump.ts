export interface QuickJumpItem {
  /** Number or section code (e.g. "3.21", "5D", "5D-21") */
  n: string;
  /** Kind (theorem, definition, example, equation, section, chapter, exercises, exercise-item) */
  k: string;
  /** Short badge label */
  l: string;
  /** Plain title */
  t: string;
  /** Page / section context */
  p: string;
  /** Target URL */
  u: string;
}
