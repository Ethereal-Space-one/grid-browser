# Grid Explore continuity candidate

This is an engineering candidate for the Explore line, not a release. It does not migrate or delete Grid Preview data.

- An exact round bookmark is a local pointer. Returning to an available round restores saved results/drafts without a search, model request, or navigation to the original website. If its retained results are gone, use the separately labelled online search action.
- Searches record when results were received in the app, separately from any date supplied by the search provider. An explicit refresh creates a new round; the earlier results, branch, and drafts stay available after failure. Results from older snapshots without a time are labelled as such.
- Directions use provider snippets as leads. None is represented as a verified claim from the original page. Manual search is still available with or without directions.
- Recovery leaves the original snapshot in place. An explicit Markdown export covers input drafts, not a full archive. It does not overwrite an existing file. Rereading when the app already holds work must not replace that work.
- The candidate reads workspace formats v1–v3 and writes v4 when necessary. The earlier Explore preview does not read v4 or the newer exact-round bookmark records. Preserve a separate copy before moving an important workspace between app generations.
- Keyboard/screen-reader behavior, live providers, signing and the exact distributable must be checked on the intended release platform. Demo fixtures use mock provider responses and isolated profiles.
