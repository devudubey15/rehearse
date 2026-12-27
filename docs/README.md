# Rehearse: docs

Rehearse is a Linux desktop app for practising interviews from your own notes.

| Folder | What it covers | When to read it |
| --- | --- | --- |
| [product/](product/README.md) | **What to build**: the product's purpose, user, features and their rules (PRD) | First. Every design and code decision starts here. |
| [api/](api/README.md) | **How the page and the backend talk**: every endpoint, with its request, reply, errors and requirement IDs (phase 2, draft) | Before changing the backend or the page's network code |
| [features.md](features.md) | **How far each feature is**: every requirement with its status (built, partly built, needs a real test, to do, dropped), a summary per feature, and one list of what is left | To see what to work on next |
| [database/](database/README.md) | **Where the data lives**: the layout of the data folder, the JSON shape of every item, and the write rules (phase 3, draft). There is no database server: data lives in files ([product/10-data.md](product/10-data.md#where-the-data-lives)). | Before changing what is saved |
The full plan is in [product/README.md](product/README.md).
