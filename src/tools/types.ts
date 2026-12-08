/** A tool page. Each tool lives in src/tools/<id>/index.ts and exports one of these as default. */
export interface Tool {
  /** URL segment: the page is at #/<id> */
  id: string;
  /** Tab label */
  label: string;
  /** Page heading and document title */
  title: string;
  /** One line under the heading */
  intro: string;
  /** Render into `root` (already empty). May return a cleanup function, called when leaving the page. */
  mount(root: HTMLElement): void | (() => void);
}
