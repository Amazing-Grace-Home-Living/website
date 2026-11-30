# Browser Workspace maintenance

The Browser Workspace combines local notes, text statistics, and the precision-preserving JSON formatter. It is maintained in two repositories with the same five files:

- Nicholai.Online: `public/workspace/`
- Amazing Grace Home Living: `workspace/`

Keep `index.html`, `workspace.css`, `workspace.js`, `json-workbench.js`, and `text-stats.js` byte-identical when changing the shared tool. The site-specific entry links are maintained separately. Run the Amazing Grace `tests/workspace.spec.ts` browser tests and each site's normal checks; verify the exported static files and exercise both published paths after deployment.

Notes use `voj-study-notes-v1` to preserve the original Nicholai.Online workspace notes. Storage is scoped by browser and origin: the two sites do not sync. Import and download provide an explicit way to move or back up notes. JSON and analyzer input are not saved. Never send entered text, files, or credentials to a server or analytics. Keep the cross-tab conflict handling, storage-failure warning, and JSON token-preserving behavior when revising the tool.
