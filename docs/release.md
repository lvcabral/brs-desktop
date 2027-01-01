# How to Create a Release

## Process

- Checkout the `master` branch and run `git pull`
- Create a `release/vX.Y.Z` branch and bump the version with `npm version X.Y.Z --no-git-tag-version`
- Update the version badge in `README.md` and add the version changes to `CHANGELOG.md`
- Review the documentation in `docs/`, open a pull request and merge it
- Back on `master`, run `git pull`
- Create the annotated tag with the version: `git tag -a v1.x.x`
- Push the updates with the tag: `git push --follow-tags`
- The GitHub Actions workflow will be triggered and create a Draft release with installers.
- Attach any extra file the documentation links to: `gh release upload vX.Y.Z <file>`
- Add the release notes from `CHANGELOG.md` and publish the draft

**Note**: the [Mouse Controls](control-reference.md#mouse-controls) documentation links to `orb-hunt.zip` in the v2.7.1 release, so keep that file there. Later releases don't need it.

## Local Package Build

- Open `build/notarize.mac.js` and uncomment the line `require('dotenv').config();`
- Create a `.env` file in the root folder with the following variables:
- APPLE_ID=<your_apple_id>
- APPLE_TEAM_ID=<your_apple_team_id>
- APPLE_PASSWORD=<your_apple_password>
- CSC_NAME=<your_code_signing_certificate_name>
- Run `npm run release` to build the code
- Run `npm run dist` to create the installers and notarize the macOS app
- The installers will be created in the `dist` folder
- After the build, comment back the line in `build/notarize.mac.js` to avoid publishing it to the repository.

**Tip**: To list your code signing certificates, run `security find-identity -v -p codesigning`