/** Result pages are static files that load their data in the browser. */
export function NoScriptNote() {
  return (
    <noscript>
      <p className="wrap pt-10 text-lg font-semibold text-muted">Turn on JavaScript to load this result.</p>
    </noscript>
  );
}
