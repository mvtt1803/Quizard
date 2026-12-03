# Project Rules — QuizLab

- Stack: Vite + Svelte 5 + TypeScript + Pico CSS + JSZip + idb-keyval. Local-first, no backend.
- Strictly use Svelte 5 runes (`$state`, `$derived`, `$props`, `$effect`) and standard DOM event attributes (`onclick`, `onchange`). Never generate Svelte 4 syntax (`export let`, `$:`, `on:click`).
- Always unwrap `$state` proxies using `$state.snapshot()` before writing to IndexedDB or passing state to `structuredClone`.
- Keep parsing logic inside pure, testable functions in `src/lib/parser.ts` with corresponding Vitest cases in `src/lib/parser.test.ts`.
- UI copy and error messages must be in natural Vietnamese.
- After code changes, verify with `npx vitest run` and `npm run build`.
