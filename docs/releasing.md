# Releasing

Versions are `vMAJOR.MINOR.PATCH`. Before 1.0, a minor version may need action from whoever runs
it; the changelog says what.

1. In a pull request: set `version` in the root `package.json` and `TILDE_VERSION` in
   `deploy/.env.example`, and in `CHANGELOG.md` rename "Unreleased" to `## 0.1.0 - 2027-01-01` (the version and today's date).
2. Merge it, and wait for CI to pass on `main`.
3. Tag that commit and push the tag:

   ```sh
   git checkout main && git pull
   git tag -a v0.1.0 -m v0.1.0 && git push origin v0.1.0
   ```

The release workflow checks the tag against `package.json`, `deploy/.env.example` and the
changelog, and releases nothing if any does not match. It then publishes the image
`ghcr.io/pixelbytedrive/tilde` (amd64 and arm64, tagged with the version and `latest`) and creates
the GitHub release with that version's changelog section and `tilde-deploy.tar.gz`.

## First release only

GitHub creates a new package as private. After the first run, open the package's settings on
GitHub and make it public, or nobody else can pull the image.
