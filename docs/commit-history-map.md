# Commit history map

On 2026-12-27 the messages of some commits were rewritten to remove automatic co-author lines. Every later commit got a new hash too. Files, authors, dates and the order of commits did not change, so test results for an original commit also hold for its current one.

The verification logs, GitHub Actions runs and pull requests #3 to #6 still name the original commits. Everything else in the repository uses the current hashes. Commits that are not listed kept their hash.

| Original | Current | Commit |
|---|---|---|
| `56bd743` | `9c6fac1` | docs(docs): record canvas creation CI results |
| `817d3e1` | `27a2c65` | fix(infra): install curl in Java 25 API runtime image |
| `fd46905` | `f4474f6` | docs(docs): mark canvas creation complete |
| `0c313b9` | `562bdf5` | feat: merge canvas creation and presets (#3) |
| `f3a3a60` | `f2c4586` | refactor(frontend): group modules by feature and domain |
| `118254f` | `a39a4b7` | refactor(tests): split test fakes by responsibility |
| `b026ce6` | `ce1a4f7` | refactor(frontend): split the drawing engine by responsibility |
| `5fb5216` | `05ac774` | refactor(frontend): split canvas creation and presets |
| `be1c43c` | `7ae5a96` | docs(frontend): shorten service comments |
| `dfcd864` | `fa423c9` | refactor(frontend): split app shell, studio and session |
| `efffa39` | `656ee97` | refactor(tests): group engine tests by subject |
| `5bb01f7` | `0e8a977` | style(rust): apply rustfmt |
| `d3a0f1e` | `1a8291f` | refactor(rust): separate dabs, grain and blending |
| `f1b8c9e` | `c34db7e` | docs: map the reorganized codebase |
| `8306e5f` | `96c04de` | docs: add code organization and readability rules |
| `aee980d` | `549482e` | docs(infra): shorten configuration comments |
| `d3a2ae9` | `636d195` | refactor(backend): improve readability and shorten comments |
| `490432e` | `71ba61e` | refactor(frontend): use descriptive names in gallery and dropdown |
| `a18efbc` | `9733b27` | docs(backend): restore notes on keeping secrets out of logs |
| `7b6de39` | `073a1d6` | docs(docs): record codebase organization verification |
| `f6a3e9a` | `9cd5fc0` | docs(docs): record the layout shift test race |
| `4bb3b59` | `8e0e83c` | test(frontend): stabilize editor layout measurement timing |
| `4e278a2` | `9dea9c6` | docs(docs): record the layout measurement fix |
| `dae1373` | `0887649` | refactor: merge codebase organization (#4) |
| `890099d` | `22bdec4` | docs(f004): specify native project format and local persistence |
| `bd1c47a` | `1d61675` | docs(docs): record project storage baseline |
| `ef3da9a` | `b805ac7` | test(frontend): add earlier and damaged project files |
| `de7c4d5` | `71d9798` | feat(frontend): let a document continue as a copy and check decoded layer sizes |
| `19b5311` | `d7bf717` | feat(frontend): protect stored projects and check project files |
| `ff1180d` | `313041f` | style(frontend): show the reload and conflict controls as buttons |
| `ea0d4d8` | `f73fa54` | test(frontend): cover project files and storage across browsers |
| `bef15b4` | `88c0fbf` | test(frontend): measure library startup stages |
| `c02c36e` | `92965fd` | docs(docs): describe project files and local storage |
| `a1c70a5` | `87b740e` | fix(frontend): ask again about moved projects and show an incomplete library |
| `62d94a6` | `45f7d68` | test(frontend): check reloading and one file read per action |
| `ca5ce12` | `80a6925` | docs(docs): record local verification of project storage |
| `f3230bd` | `50b61f8` | fix(frontend): keep new canvas settings when the user stays |
| `161d964` | `657b8b3` | fix(frontend): limit only storage reads and drop questions of cancelled switches |
| `2f6a884` | `0666ef9` | docs(docs): record project storage CI results and completion |
| `0a99fb4` | `876be39` | docs(docs): record the resize dialog follow-up |
| `dd5e34a` | `66b3054` | feat: merge native project format and local persistence (#5) |
| `0606913` | `6dbb9a2` | docs(f005): specify project library and management |
| `b89d9cb` | `e5db085` | docs(docs): record project library baseline |
| `6d2a58b` | `4f93654` | feat(frontend): add rules for finding and naming projects |
| `2a47929` | `a754a51` | fix(frontend): keep the canvas shape in previews |
| `05b9e43` | `640eb82` | feat(frontend): run project changes in steps that can be cancelled |
| `91c17f4` | `2f3b27c` | feat(frontend): manage stored projects in the library |
| `8240b2d` | `2849547` | test(frontend): cover the project library in the browser |
| `8cd22a8` | `9905d6c` | docs(docs): describe the project library |
| `dc19dfd` | `8eb587e` | test(frontend): add Linux library screenshots and fix a race |
| `be533fd` | `8aa44f5` | docs(docs): record project library verification |
| `4036fbc` | `bd84219` | fix(frontend): keep project actions to what the user saw |
| `89cafd2` | `16228c3` | docs(docs): record independent review and remote checks |
| `6eb0bce` | `9bd9cf9` | feat: merge project library and management (#6) |
| `c3f0c33` | `c73275d` | docs(docs): record project library merge and completion |
| `5f5ca9e` | `e34f2e0` | docs(f006): specify multi-document workspace |
