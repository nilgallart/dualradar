# Private editorial prompts

DualRadar's Gemini prompt templates are intentionally excluded from this public repository. They are proprietary editorial material and are maintained separately from the public application code.

## Install the private module

1. Obtain the owner's separate `DualRadar_Private_Prompts.gs` companion file.
2. Open the Google Apps Script project used by DualRadar.
3. Add a new script file named `PromptsPrivats.gs`.
4. Copy the complete contents of the companion file into `PromptsPrivats.gs` and save.
5. Keep this file out of GitHub. The root `.gitignore` excludes `apps-script/src/PromptsPrivats.gs`; `apps-script/.claspignore` also excludes `src/PromptsPrivats.gs` from clasp pushes so a later public-source sync does not upload the private file.
6. Run the normal controlled test procedure before enabling production delivery.

The public ZIP does **not** contain the private companion file. A public clone therefore needs an owner-provided private module (or its own implementations of the same function contracts) before the full Apps Script workflow can run.

## Editing prompts without changing GitHub

Edit the relevant prompt text directly inside `PromptsPrivats.gs` in the Google Apps Script editor, then save the Apps Script project. These prompt-only edits do not require a commit, push, or GitHub release. Keep a separate private backup of the file before making substantial changes.

If the public application modules are updated from GitHub later, preserve `PromptsPrivats.gs`; do not replace it with public files.

## Required function contracts

The private file must define these global functions with the following signatures:

```javascript
function construirPromptEditorialPrivat(articles, historialRecent, instruccionsControlHistoria) {}
function construirPromptReparacioBilinguePrivat(problemesInicials, evidencies, data) {}
function construirPromptKeywordsPrivat(articlesSeleccionats) {}
function construirPromptMapaPrivat(evidencies) {}
function construirInstruccionsControlHistoria(directriu, historial) {}
```

Each prompt builder returns a string. The function names and arguments are integration contracts; the prompt text and editorial instructions are intentionally not reproduced here.

## Licensing boundary

The private prompt companion is not included in this repository and is not part of the MPL-covered source files. Keep it as a separate file and do not copy implementation code from MPL-covered files into it. Mozilla's MPL FAQ explains that separate files containing no MPL-covered code do not need to be made available under MPL, even when combined into a larger work; read the licence and obtain legal advice for your circumstances before distributing a combined application. MPL still allows copying and commercial reuse of the public files, subject to the licence conditions.
