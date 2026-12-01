# Third-party attribution

`npm run bundle` generates `bundle/third_party/THIRD_PARTY_NOTICES.txt` and
`manifest.json` from the CLI, worker and embedded debug-UI build inputs. The npm
package includes both files. Original license, NOTICE and copyright texts are
preserved; the manifest records component versions and text hashes. External
optional packages distribute their own notices separately.

The build fails if a bundled component has no license text. `licenses.json`
contains reviewed, version-specific exceptions for packages whose npm tarballs
omit that text. Each exception identifies the upstream source; the corresponding
file in `licenses/` preserves the reviewed upstream text. Sources include
release licenses, exact published source commits, installed copyright headers
and official Creative Commons legal texts, as recorded in the registry. A
package upgrade requires checking its license again, rather than automatically
reusing an older version's exception. These upstream license texts are not
Gemmo-authored files and must not receive Gemmo copyright headers or formatting
changes.

Examples include `@xterm/headless@5.5.0`'s missing license, Protobuf's combined
Apache/BSD notices, and the SPDX data packages' Creative Commons terms and
attribution. `licenses.json` lists all current supplements. This inventory
documents bundled npm components; it does not grant rights to third-party
trademarks or separately downloaded model weights.
